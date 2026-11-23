import { randomUUID } from 'node:crypto'

import { createSupabaseLedger } from '@spendy/app/data'
import {
  categorizePrompt,
  categorizeRequestSchema,
  noteKeywords,
  parseCategorizeOutput,
  type CategorizeResponse,
} from '@spendy/core'
import { createSpendyClient } from '@spendy/supabase'

import { flushPostHogLogsAfterResponse, logPostHogInfo } from '@/lib/posthog-logs'
import { captureAiGeneration, captureServerEvent } from '@/lib/posthog-server'
import { supabaseEnv } from '@/lib/supabase/env'

/**
 * Cloud AI auto-categorization (F15, system-design 9). Uses Groq's free tier (leaving Gemini for
 * heavier AI tasks like insights). The client sends only the transaction note and kind
 * (`expense` | `income`). The route reads the caller's live categories and matching learned
 * correction hints via RLS, asks Groq to pick the best category (preferring specific subcategories
 * when clear), and enforces a per-user daily quota (T3) and `cloud_ai_enabled` (T7).
 */

const DAILY_LIMIT = 200
const GROQ_TIMEOUT_MS = 8_000
const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions'
const DEFAULT_GROQ_MODEL = 'qwen/qwen3.8-27b'

function json(body: CategorizeResponse | { error: string }, status = 200) {
  return Response.json(body, { status })
}

async function classify(model: string, apiKey: string, system: string, user: string) {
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
      max_completion_tokens: 256,
      response_format: { type: 'json_object' },
    }),
    signal: AbortSignal.timeout(GROQ_TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`Groq responded ${response.status}`)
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
  const parsed = categorizeRequestSchema.safeParse(rawBody)
  if (!parsed.success) return json({ error: 'invalid request' }, 400)
  const { note, kind } = parsed.data

  const profile = await supabase
    .from('profiles')
    .select('cloud_ai_enabled')
    .eq('id', userId)
    .maybeSingle()
  if (profile.error) return json({ status: 'unavailable' })
  if (!profile.data?.cloud_ai_enabled) return json({ status: 'disabled' })

  const apiKey = process.env.GROQ_API_KEY
  const model = process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL
  if (!apiKey) return json({ status: 'unavailable' })

  try {
    const ledger = createSupabaseLedger(supabase)
    const keywords = noteKeywords(note)
    const [categories, rules] = await Promise.all([
      ledger.listCategories(),
      keywords.length > 0 ? ledger.findCategoryRules(keywords) : Promise.resolve([]),
    ])

    const prompt = categorizePrompt({ note, kind, categories, rules })
    if (!prompt) return json({ status: 'unavailable' })
    if (prompt.indexToId.size === 1) {
      const only = prompt.indexToId.values().next().value
      return only ? json({ status: 'ok', categoryId: only }) : json({ status: 'unavailable' })
    }

    const quota = await supabase.rpc('use_ai_quota', {
      p_kind: 'categorize',
      p_daily_limit: DAILY_LIMIT,
    })
    if (quota.error) throw quota.error
    if (!quota.data) return json({ status: 'limited' })

    const traceId = randomUUID()
    const startedAt = performance.now()
    const generation = await classify(model, apiKey, prompt.system, prompt.user)
    await captureAiGeneration(userId, {
      $ai_trace_id: traceId,
      $ai_session_id: null,
      $ai_span_id: randomUUID(),
      $ai_span_name: 'transaction_categorization',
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
      $ai_max_tokens: 256,
    })
    const categoryId = parseCategorizeOutput(generation.text, prompt.indexToId)
    if (!categoryId) return json({ status: 'unavailable' })

    await captureServerEvent(userId, 'ai_transaction_categorized', { transaction_kind: kind })
    logPostHogInfo('transaction categorized by AI', { provider: 'groq', transaction_kind: kind })
    flushPostHogLogsAfterResponse()
    return json({ status: 'ok', categoryId })
  } catch (error) {
    console.error('categorize failed', error instanceof Error ? error.message : error)
    return json({ status: 'unavailable' })
  }
}
