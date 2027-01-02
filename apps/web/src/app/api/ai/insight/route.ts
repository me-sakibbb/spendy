import { createHash, randomUUID } from 'node:crypto'

import {
  createSupabaseLedger,
  type LedgerTransaction,
  type TransactionCursor,
  type TransactionFilter,
  type TransactionPage,
} from '@spendy/app/data'
import {
  budgetLimit,
  buildInsightInput,
  cleanInsight,
  comparisonWindow,
  convertMinor,
  currentMonth,
  dayKey,
  daysInMonth,
  FIAT_CURRENCIES,
  insightPrompt,
  isMonth,
  monthDate,
  monthRange,
  shiftDay,
  shiftMonth,
  summarizeLoan,
  type DayKey,
  type InsightResponse,
  type ReportKind,
} from '@spendy/core'
import { createSpendyClient } from '@spendy/supabase'

import { flushPostHogLogsAfterResponse, logPostHogInfo } from '@/lib/posthog-logs'
import { captureAiGeneration, captureServerEvent } from '@/lib/posthog-server'
import { supabaseEnv } from '@/lib/supabase/env'

/**
 * Monthly summary insight (F23, system-design 9). The client sends only the month (and optional
 * `force: true` for manual refresh); the numbers are read here as the caller (RLS), so nothing
 * the client sends reaches the prompt. Uses Gemini primary (user's saved API key or env
 * GEMINI_API_KEY) with Groq fallback (`qwen/qwen3.8-27b` / `llama-3.3-70b-versatile`). Cached
 * per month in `report_insights`: auto-generated at most once per Dhaka day when context
 * changes, or regenerated on demand via `force: true`, within a daily per-user limit (T3).
 */

const DAILY_LIMIT = 20
const AI_TIMEOUT_MS = 12_000
const AI_MAX_TOKENS = 1024
const AI_RETRY_DELAY_MS = 800
const AI_MAX_RETRY_DELAY_MS = 5_000
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash'
const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions'
const DEFAULT_GROQ_MODEL = 'qwen/qwen3.8-27b'
const FALLBACK_GROQ_MODEL = 'llama-3.3-70b-versatile'
const PROMPT_VERSION = 'v2'
/** Transactions read for the "largest rows" and "frequent spending" context: two list pages. */
const TRANSACTION_PAGES = 2

function json(body: InsightResponse | { error: string }, status = 200) {
  return Response.json(body, { status })
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms))
}

function retryDelayMs(response: Response): number {
  const raw = response.headers.get('retry-after')
  const seconds = raw ? Number(raw) : NaN
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(Math.round(seconds * 1000), AI_MAX_RETRY_DELAY_MS)
  }
  return AI_RETRY_DELAY_MS
}

/** Expense, fee and income rows as unsigned insight rows; everything else is left out. */
function insightRow(t: LedgerTransaction) {
  const kind: ReportKind | null =
    t.kind === 'income' ? 'income' : t.kind === 'expense' || t.kind === 'fee' ? 'expense' : null
  if (!kind) return []
  return [
    {
      day: dayKey(t.occurredAt),
      kind,
      categoryId: t.categoryId,
      note: t.note,
      amount: t.baseAmount < 0n ? -t.baseAmount : t.baseAmount,
      isFee: t.kind === 'fee',
    },
  ]
}

function okFrom(row: { text: string; updated_at: string }, stale: boolean): InsightResponse {
  return { status: 'ok', text: row.text, generatedAt: row.updated_at, stale }
}

async function generateWithGemini(model: string, apiKey: string, system: string, user: string) {
  let lastError: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: 'user', parts: [{ text: user }] }],
            generationConfig: { temperature: 0.4, maxOutputTokens: AI_MAX_TOKENS },
          }),
          signal: AbortSignal.timeout(AI_TIMEOUT_MS),
        },
      )
      if (!response.ok) {
        const errBody = await response.text().catch(() => '')
        console.warn(`Gemini ${model} HTTP ${response.status}: ${errBody.slice(0, 200)}`)
        const retryable = response.status === 429 || response.status >= 500
        if (retryable && attempt === 0) {
          await sleep(retryDelayMs(response))
          continue
        }
        throw new Error(`Gemini responded ${response.status}`)
      }
      const body = (await response.json()) as {
        candidates?: {
          content?: { parts?: { text?: string; thought?: boolean }[] }
          finishReason?: string
        }[]
        usageMetadata?: { candidatesTokenCount?: number; promptTokenCount?: number }
      }
      const parts = body.candidates?.[0]?.content?.parts ?? []
      return {
        rawText: parts
          .filter((p) => !p.thought)
          .map((p) => p.text ?? '')
          .join(' '),
        inputTokens: body.usageMetadata?.promptTokenCount,
        outputTokens: body.usageMetadata?.candidatesTokenCount,
        stopReason: body.candidates?.[0]?.finishReason,
      }
    } catch (err) {
      lastError = err
      if (attempt === 0) {
        await sleep(AI_RETRY_DELAY_MS)
        continue
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Gemini request failed')
}

async function generateWithGroq(model: string, apiKey: string, system: string, user: string) {
  let lastError: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const payload: Record<string, unknown> = {
        model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        temperature: 0.4,
        max_completion_tokens: AI_MAX_TOKENS,
      }
      if (/^qwen\//i.test(model)) {
        payload.reasoning_effort = 'none'
      }
      const response = await fetch(GROQ_ENDPOINT, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(AI_TIMEOUT_MS),
      })
      if (!response.ok) {
        const errBody = await response.text().catch(() => '')
        console.warn(`Groq ${model} HTTP ${response.status}: ${errBody.slice(0, 200)}`)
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
        rawText: body.choices?.[0]?.message?.content ?? '',
        inputTokens: body.usage?.prompt_tokens,
        outputTokens: body.usage?.completion_tokens,
        stopReason: body.choices?.[0]?.finish_reason ?? undefined,
      }
    } catch (err) {
      lastError = err
      if (attempt === 0) {
        await sleep(AI_RETRY_DELAY_MS)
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

  const body = (await request.json().catch(() => null)) as {
    month?: unknown
    force?: unknown
  } | null
  const month = body?.month
  const force = body?.force === true
  const now = new Date()
  const thisMonth = currentMonth(now)
  if (!isMonth(month) || month > thisMonth) return json({ error: 'invalid month' }, 400)

  const [profile, aiSettings] = await Promise.all([
    supabase.from('profiles').select('cloud_ai_enabled').eq('id', userId).maybeSingle(),
    supabase.from('user_ai_settings').select('gemini_api_key').eq('user_id', userId).maybeSingle(),
  ])
  if (profile.error) return json({ status: 'unavailable' })
  if (!profile.data?.cloud_ai_enabled) return json({ status: 'disabled' })

  const geminiApiKey =
    aiSettings.data?.gemini_api_key?.trim() || process.env.GEMINI_API_KEY?.trim() || null
  const geminiModel = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL
  const groqApiKey = process.env.GROQ_API_KEY?.trim() || null
  const groqModel = process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL
  if (!geminiApiKey && !groqApiKey) return json({ status: 'unavailable' })

  try {
    const ledger = createSupabaseLedger(supabase)
    const today = dayKey(now)
    const window = comparisonWindow(month, today)
    const monthStartDay = `${month}-01` as DayKey
    const monthEndDay = `${month}-${String(daysInMonth(month)).padStart(2, '0')}` as DayKey
    const nwEndDay = month < thisMonth ? monthEndDay : today

    const listMonthRows = async () => {
      const filter: TransactionFilter = {
        ...monthRange(month),
        kinds: ['expense', 'fee', 'income'],
      }
      const rows: LedgerTransaction[] = []
      let cursor: TransactionCursor | null = null
      for (let page = 0; page < TRANSACTION_PAGES; page++) {
        const result: TransactionPage = await ledger.listTransactions(filter, cursor)
        rows.push(...result.items)
        cursor = result.next
        if (!cursor) break
      }
      return rows
    }

    const [
      totals,
      comparisonDays,
      monthDays,
      categories,
      budgets,
      transactions,
      netWorthSnapshots,
      loans,
      usdRateRes,
    ] = await Promise.all([
      ledger.listMonthTotals(shiftMonth(month, -5), month),
      window.partial ? ledger.listDayTotals(window.previousFrom, window.previousTo) : [],
      ledger.listDayTotals(monthStartDay, monthEndDay).catch(() => []),
      ledger.listCategories(),
      ledger.listBudgets(month),
      listMonthRows(),
      ledger.listNetWorthSnapshots(shiftDay(nwEndDay, -29), nwEndDay).catch(() => []),
      ledger.listLoans().catch(() => []),
      supabase
        .from('fx_rates')
        .select('rate')
        .eq('base', 'USD')
        .eq('quote', 'BDT')
        .order('fetched_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ])

    const usdRate = usdRateRes.data?.rate ? String(usdRateRes.data.rate) : null
    let lentRemaining = 0n
    let borrowedRemaining = 0n
    let overdueCount = 0
    for (const loan of loans) {
      const summary = summarizeLoan(
        loan.principal,
        loan.repayments.map((r) => r.loanAmount),
        loan.writeOffs.map((w) => w.loanAmount),
      )
      if (summary.remaining <= 0n) continue
      if (loan.dueAt && dayKey(loan.dueAt) < today) overdueCount += 1
      let remainingBase = 0n
      if (loan.asset === 'BDT') {
        remainingBase = summary.remaining
      } else if (loan.asset === 'USD' && usdRate) {
        remainingBase = convertMinor(
          summary.remaining,
          FIAT_CURRENCIES.USD.scale,
          usdRate,
          FIAT_CURRENCIES.BDT.scale,
        )
      }
      if (loan.direction === 'lent') lentRemaining += remainingBase
      else borrowedRemaining += remainingBase
    }

    const input = buildInsightInput({
      month,
      today,
      totals,
      days: comparisonDays,
      monthDays,
      categories,
      budgets: budgets.map((b) => ({ categoryId: b.categoryId, limit: budgetLimit(b) })),
      transactions: transactions.flatMap(insightRow),
      netWorthSnapshots,
      openLoans: { lentRemaining, borrowedRemaining, overdueCount },
    })
    if (input.flow.income === 0n && input.flow.spending === 0n) return json({ status: 'empty' })

    const { system, user } = insightPrompt(input)
    const hash = createHash('sha256').update(`${PROMPT_VERSION}\n${system}\n${user}`).digest('hex')

    const cached = await supabase
      .from('report_insights')
      .select('text, context_hash, updated_at')
      .eq('month', monthDate(month))
      .maybeSingle()
    if (cached.error) throw cached.error
    const previous = cached.data
    /** The last insight (marked stale) when a new one can't be made, else `fallback`. */
    const reuse = (fallback: InsightResponse) => json(previous ? okFrom(previous, true) : fallback)

    if (previous && !force) {
      if (previous.context_hash === hash) return json(okFrom(previous, false))
      // Auto-generate at most once per Dhaka day; explicit refresh (`force: true`) regenerates on demand.
      if (dayKey(previous.updated_at) === today) return json(okFrom(previous, true))
    }

    const quota = await supabase.rpc('use_ai_quota', {
      p_kind: 'insight',
      p_daily_limit: DAILY_LIMIT,
    })
    if (quota.error) throw quota.error
    if (!quota.data) return reuse({ status: 'limited' })

    type CandidateProvider = { provider: 'gemini' | 'groq'; model: string; apiKey: string }
    const candidates: CandidateProvider[] = []
    if (geminiApiKey) {
      candidates.push({ provider: 'gemini', model: geminiModel, apiKey: geminiApiKey })
    }
    if (groqApiKey) {
      candidates.push({ provider: 'groq', model: groqModel, apiKey: groqApiKey })
      if (groqModel !== FALLBACK_GROQ_MODEL) {
        candidates.push({ provider: 'groq', model: FALLBACK_GROQ_MODEL, apiKey: groqApiKey })
      }
    }

    let text: string | null = null
    let usedProvider: 'gemini' | 'groq' = 'gemini'
    let usedModel = geminiModel

    for (const candidate of candidates) {
      try {
        const traceId = randomUUID()
        const startedAt = performance.now()
        const generation =
          candidate.provider === 'gemini'
            ? await generateWithGemini(candidate.model, candidate.apiKey, system, user)
            : await generateWithGroq(candidate.model, candidate.apiKey, system, user)
        const cleaned = cleanInsight(generation.rawText)
        await captureAiGeneration(userId, {
          $ai_trace_id: traceId,
          $ai_session_id: null,
          $ai_span_id: randomUUID(),
          $ai_span_name: 'financial_insight_generation',
          $ai_model: candidate.model,
          $ai_provider: candidate.provider,
          $ai_input: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          $ai_output_choices: [{ role: 'assistant', content: cleaned ?? '' }],
          $ai_input_tokens: generation.inputTokens,
          $ai_output_tokens: generation.outputTokens,
          $ai_latency: (performance.now() - startedAt) / 1000,
          $ai_http_status: 200,
          $ai_stop_reason: generation.stopReason,
          $ai_temperature: 0.4,
          $ai_max_tokens: AI_MAX_TOKENS,
        })
        if (cleaned) {
          text = cleaned
          usedProvider = candidate.provider
          usedModel = candidate.model
          break
        }
        console.warn(`cleanInsight returned null for ${candidate.provider}/${candidate.model}`)
      } catch (err) {
        console.warn(
          `${candidate.provider} insight failed for ${candidate.model}:`,
          err instanceof Error ? err.message : err,
        )
      }
    }
    if (!text) return reuse({ status: 'unavailable' })

    const generatedAt = new Date().toISOString()
    const saved = await supabase.from('report_insights').upsert(
      {
        user_id: userId,
        month: monthDate(month),
        text,
        context_hash: hash,
        model: usedModel,
        updated_at: generatedAt,
      },
      { onConflict: 'user_id,month' },
    )
    if (saved.error) console.error('report_insights upsert failed', saved.error.message)
    await captureServerEvent(userId, 'financial_insight_generated', {
      provider: usedProvider,
      model: usedModel,
    })
    logPostHogInfo('financial insight generated', { provider: usedProvider, model: usedModel })
    flushPostHogLogsAfterResponse()
    return json({ status: 'ok', text, generatedAt, stale: false })
  } catch (error) {
    console.error('insight failed', error instanceof Error ? error.message : error)
    return json({ status: 'unavailable' })
  }
}
