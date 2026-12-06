import { randomUUID } from 'node:crypto'

import { createSupabaseLedger } from '@spendy/app/data'
import {
  noteKeywords,
  parseSmsAiOutput,
  smsParsePrompt,
  smsParseRequestSchema,
  type SmsParseResponse,
} from '@spendy/core'
import { createSpendyClient } from '@spendy/supabase'

import { flushPostHogLogsAfterResponse, logPostHogInfo } from '@/lib/posthog-logs'
import { captureAiGeneration, captureServerEvent } from '@/lib/posthog-server'
import { supabaseEnv } from '@/lib/supabase/env'

/**
 * Transactional SMS parsing (F51, system-design 9). Uses Groq (`qwen/qwen3.8-27b`) to extract
 * amount, fee, kind (expense/income/transfer), clean title, and auto-category from a single SMS.
 * Enforces `cloud_ai_enabled` (T7) and 200/day per-user quota (T3); clients fall back to
 * `parseSmsRegex` when disabled, limited, offline, or unavailable.
 */

const DAILY_LIMIT = 200
const GROQ_TIMEOUT_MS = 15_000
const GROQ_MAX_TOKENS = 640
const GROQ_RETRY_DELAY_MS = 800
const GROQ_MAX_RETRY_DELAY_MS = 3_000
const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions'
const DEFAULT_GROQ_MODEL = 'qwen/qwen3.8-27b'

function json(body: SmsParseResponse | { error: string }, status = 200) {
  return Response.json(body, { status })
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms))
}

function retryDelayMs(response: Response): number {
  const raw = response.headers.get('retry-after')
  const seconds = raw ? Number(raw) : NaN
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(Math.round(seconds * 1000), GROQ_MAX_RETRY_DELAY_MS)
  }
  return GROQ_RETRY_DELAY_MS
}

async function extract(model: string, apiKey: string, system: string, user: string) {
  let lastError: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(GROQ_ENDPOINT, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          temperature: 0.1,
          max_completion_tokens: GROQ_MAX_TOKENS,
          response_format: { type: 'json_object' },
        }),
        signal: AbortSignal.timeout(GROQ_TIMEOUT_MS),
      })
      if (!response.ok) {
        const retryable = response.status === 429 || response.status >= 500
        if (retryable && attempt === 0) {
          await sleep(retryDelayMs(response))
          continue
        }
        throw new Error(`Groq responded ${response.status}`)
      }
      const body = (await response.json()) as {
        choices?: { finish_reason?: string | null; message?: { content?: string | null } }[]
        usage?: { completion_tokens?: number; prompt_tokens?: number }
      }
      return {
        text: body.choices?.[0]?.message?.content ?? '',
        inputTokens: body.usage?.prompt_tokens,
        outputTokens: body.usage?.completion_tokens,
        stopReason: body.choices?.[0]?.finish_reason ?? undefined,
      }
    } catch (err) {
      lastError = err
      if (attempt === 0) {
        await sleep(GROQ_RETRY_DELAY_MS)
        continue
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Groq request failed')
}

export async function POST(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1]
  if (!token) return json({ error: 'unauthorized' }, 401)

  const supabase = createSpendyClient(supabaseEnv.url, supabaseEnv.anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  const { data: claims } = await supabase.auth.getClaims(token)
  const userId = claims?.claims.sub
  if (!userId) return json({ error: 'unauthorized' }, 401)

  const rawBody: unknown = await request.json().catch(() => null)
  const parsed = smsParseRequestSchema.safeParse(rawBody)
  if (!parsed.success) return json({ error: 'invalid request' }, 400)
  const { sender, body, accountName, accountAsset, source } = parsed.data

  const profile = await supabase
    .from('profiles')
    .select('cloud_ai_enabled, sms_parse_mode')
    .eq('id', userId)
    .maybeSingle()
  if (profile.error) return json({ status: 'unavailable' })
  if (!profile.data?.cloud_ai_enabled || profile.data?.sms_parse_mode !== 'ai') {
    return json({ status: 'disabled' })
  }

  const apiKey = process.env.GROQ_API_KEY
  const model = process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL
  if (!apiKey) return json({ status: 'unavailable' })

  try {
    const ledger = createSupabaseLedger(supabase)
    const keywords = noteKeywords(body)
    const [categories, rules] = await Promise.all([
      ledger.listCategories(),
      keywords.length > 0 ? ledger.findCategoryRules(keywords) : Promise.resolve([]),
    ])

    const prompt = smsParsePrompt({
      sender,
      body,
      accountName,
      accountAsset,
      categories,
      rules,
      source,
    })

    const quota = await supabase.rpc('use_ai_quota', {
      p_kind: 'parse',
      p_daily_limit: DAILY_LIMIT,
    })
    if (quota.error) throw quota.error
    if (!quota.data) return json({ status: 'limited' })

    const traceId = randomUUID()
    const startedAt = performance.now()
    const generation = await extract(model, apiKey, prompt.system, prompt.user)
    await captureAiGeneration(userId, {
      $ai_trace_id: traceId,
      $ai_session_id: null,
      $ai_span_id: randomUUID(),
      $ai_span_name: 'sms_transaction_parsing',
      $ai_model: model,
      $ai_provider: 'groq',
      $ai_input: [
        { role: 'system', content: prompt.system },
        { role: 'user', content: prompt.user },
      ],
      $ai_output_choices: [{ role: 'assistant', content: generation.text }],
      $ai_input_tokens: generation.inputTokens,
      $ai_output_tokens: generation.outputTokens,
      $ai_latency: (performance.now() - startedAt) / 1000,
      $ai_http_status: 200,
      $ai_stop_reason: generation.stopReason,
      $ai_temperature: 0.1,
      $ai_max_tokens: GROQ_MAX_TOKENS,
    })

    const result = parseSmsAiOutput(
      generation.text,
      prompt.expenseIndexToId,
      prompt.incomeIndexToId,
      accountAsset,
    )
    if (!result) return json({ status: 'unavailable' })

    await captureServerEvent(userId, 'ai_sms_parsed', {
      is_transactional: result.isTransactional,
      transaction_kind: result.isTransactional ? result.kind : 'none',
      source: source ?? 'sms',
    })
    logPostHogInfo('SMS parsed by AI', {
      provider: 'groq',
      is_transactional: result.isTransactional,
    })
    flushPostHogLogsAfterResponse()

    if (!result.isTransactional) {
      return json({ status: 'ok', result: { isTransactional: false } })
    }

    return json({
      status: 'ok',
      result: {
        isTransactional: true,
        kind: result.kind,
        transferDirection: result.transferDirection,
        amount: result.amount.toString(),
        fee: result.fee.toString(),
        asset: result.asset,
        title: result.title,
        categoryId: result.categoryId,
      },
    })
  } catch (error) {
    console.error('parse-sms failed', error instanceof Error ? error.message : error)
    return json({ status: 'unavailable' })
  }
}
