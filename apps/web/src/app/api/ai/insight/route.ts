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
  currentMonth,
  dayKey,
  insightPrompt,
  isMonth,
  monthDate,
  monthRange,
  shiftMonth,
  type InsightResponse,
  type ReportKind,
} from '@spendy/core'
import { createSpendyClient } from '@spendy/supabase'

import { flushPostHogLogsAfterResponse, logPostHogInfo } from '@/lib/posthog-logs'
import { captureAiGeneration, captureServerEvent } from '@/lib/posthog-server'
import { supabaseEnv } from '@/lib/supabase/env'

/**
 * Monthly summary insight (F23, system-design 9). The client sends only the month; the numbers
 * are read here as the caller (RLS), so nothing the client sends reaches the prompt. The answer
 * is cached per month in `report_insights` and regenerated only when the numbers change (at
 * most every 6 hours for the month in progress), within a daily per-user limit (T3).
 */

const DAILY_LIMIT = 20
const REFRESH_MS = 6 * 60 * 60 * 1000
const GEMINI_TIMEOUT_MS = 10_000
/** Transactions read for the "largest rows" context: two list pages. */
const TRANSACTION_PAGES = 2

function json(body: InsightResponse | { error: string }, status = 200) {
  return Response.json(body, { status })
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
    },
  ]
}

function okFrom(row: { text: string; updated_at: string }, stale: boolean): InsightResponse {
  return { status: 'ok', text: row.text, generatedAt: row.updated_at, stale }
}

async function generate(model: string, apiKey: string, system: string, user: string) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { temperature: 0.4, maxOutputTokens: 1024 },
      }),
      signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
    },
  )
  if (!response.ok) throw new Error(`Gemini responded ${response.status}`)
  const body = (await response.json()) as {
    candidates?: {
      content?: { parts?: { text?: string; thought?: boolean }[] }
      finishReason?: string
    }[]
    usageMetadata?: { candidatesTokenCount?: number; promptTokenCount?: number }
  }
  const parts = body.candidates?.[0]?.content?.parts ?? []
  return {
    text: cleanInsight(
      parts
        .filter((p) => !p.thought)
        .map((p) => p.text ?? '')
        .join(' '),
    ),
    inputTokens: body.usageMetadata?.promptTokenCount,
    outputTokens: body.usageMetadata?.candidatesTokenCount,
    stopReason: body.candidates?.[0]?.finishReason,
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

  const body = (await request.json().catch(() => null)) as { month?: unknown } | null
  const month = body?.month
  const now = new Date()
  const thisMonth = currentMonth(now)
  if (!isMonth(month) || month > thisMonth) return json({ error: 'invalid month' }, 400)

  const profile = await supabase
    .from('profiles')
    .select('cloud_ai_enabled')
    .eq('id', userId)
    .maybeSingle()
  if (profile.error) return json({ status: 'unavailable' })
  if (!profile.data?.cloud_ai_enabled) return json({ status: 'disabled' })

  const apiKey = process.env.GEMINI_API_KEY
  const model = process.env.GEMINI_MODEL
  if (!apiKey || !model) return json({ status: 'unavailable' })

  try {
    const ledger = createSupabaseLedger(supabase)
    const today = dayKey(now)
    const window = comparisonWindow(month, today)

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

    const [totals, days, categories, budgets, transactions] = await Promise.all([
      ledger.listMonthTotals(shiftMonth(month, -1), month),
      window.partial ? ledger.listDayTotals(window.previousFrom, window.previousTo) : [],
      ledger.listCategories(),
      ledger.listBudgets(month),
      listMonthRows(),
    ])

    const input = buildInsightInput({
      month,
      today,
      totals,
      days,
      categories,
      budgets: budgets.map((b) => ({ categoryId: b.categoryId, limit: budgetLimit(b) })),
      transactions: transactions.flatMap(insightRow),
    })
    if (input.flow.income === 0n && input.flow.spending === 0n) return json({ status: 'empty' })

    const { system, user } = insightPrompt(input)
    const hash = createHash('sha256').update(`${model}\n${system}\n${user}`).digest('hex')

    const cached = await supabase
      .from('report_insights')
      .select('text, context_hash, updated_at')
      .eq('month', monthDate(month))
      .maybeSingle()
    if (cached.error) throw cached.error
    const previous = cached.data
    /** The last insight (marked stale) when a new one can't be made, else `fallback`. */
    const reuse = (fallback: InsightResponse) => json(previous ? okFrom(previous, true) : fallback)

    if (previous) {
      if (previous.context_hash === hash) return json(okFrom(previous, false))
      const age = now.getTime() - new Date(previous.updated_at).getTime()
      // The month in progress changes with every expense; refresh it at most every 6 hours.
      if (month === thisMonth && age < REFRESH_MS) return json(okFrom(previous, true))
    }

    const quota = await supabase.rpc('use_ai_quota', {
      p_kind: 'insight',
      p_daily_limit: DAILY_LIMIT,
    })
    if (quota.error) throw quota.error
    if (!quota.data) return reuse({ status: 'limited' })

    const traceId = randomUUID()
    const startedAt = performance.now()
    const generation = await generate(model, apiKey, system, user)
    await captureAiGeneration(userId, {
      $ai_trace_id: traceId,
      $ai_session_id: null,
      $ai_span_id: randomUUID(),
      $ai_span_name: 'financial_insight_generation',
      $ai_model: model,
      $ai_provider: 'gemini',
      $ai_input: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      $ai_output_choices: [{ role: 'assistant', content: generation.text ?? '' }],
      $ai_input_tokens: generation.inputTokens,
      $ai_output_tokens: generation.outputTokens,
      $ai_latency: (performance.now() - startedAt) / 1000,
      $ai_http_status: 200,
      $ai_stop_reason: generation.stopReason,
      $ai_temperature: 0.4,
      $ai_max_tokens: 1024,
    })
    const text = generation.text
    if (!text) return reuse({ status: 'unavailable' })

    const generatedAt = new Date().toISOString()
    const saved = await supabase.from('report_insights').upsert(
      {
        user_id: userId,
        month: monthDate(month),
        text,
        context_hash: hash,
        model,
        updated_at: generatedAt,
      },
      { onConflict: 'user_id,month' },
    )
    if (saved.error) console.error('report_insights upsert failed', saved.error.message)
    await captureServerEvent(userId, 'financial_insight_generated')
    logPostHogInfo('financial insight generated', { provider: 'gemini' })
    flushPostHogLogsAfterResponse()
    return json({ status: 'ok', text, generatedAt, stale: false })
  } catch (error) {
    console.error('insight failed', error instanceof Error ? error.message : error)
    return json({ status: 'unavailable' })
  }
}
