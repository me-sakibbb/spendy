import { randomUUID } from 'node:crypto'

import { createSupabaseLedger } from '@spendy/app/data'
import {
  dayKey,
  FIAT_CURRENCIES,
  noteKeywords,
  parseSmsAiOutput,
  SMS_IMPORT_KINDS,
  smsParsePrompt,
  smsParseRequestSchema,
  summarizeLoan,
  summarizeReceivable,
  toTypedAmount,
  type AccountType,
  type SmsConfirmedExample,
  type SmsImportKind,
  type SmsParseResponse,
  type SmsRecentHistoryEntry,
} from '@spendy/core'
import { createSpendyClient } from '@spendy/supabase'

import { flushPostHogLogsAfterResponse, logPostHogInfo } from '@/lib/posthog-logs'
import { captureAiGeneration, captureServerEvent } from '@/lib/posthog-server'
import { supabaseEnv } from '@/lib/supabase/env'

/**
 * Transactional SMS parsing (F51, system-design 9). Uses Gemini primary (user's saved API key
 * or env GEMINI_API_KEY) with Groq fallback (`qwen/qwen3.8-27b` / `llama-3.3-70b-versatile`) to
 * extract amount, fee, kind (expense/income/transfer/loan/loan_repayment/receivable_receipt/
 * disbursement), clean title, entity links, confidence, and reasoning.
 * Enforces `cloud_ai_enabled` (T7) and 200/day per-user quota (T3); clients fall back to
 * `parseSmsRegex` when disabled, limited, offline, or unavailable.
 */

const DAILY_LIMIT = 200
const AI_TIMEOUT_MS = 15_000
const AI_MAX_TOKENS = 1024
const AI_RETRY_DELAY_MS = 800
const AI_MAX_RETRY_DELAY_MS = 5_000
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash'
const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions'
const DEFAULT_GROQ_MODEL = 'qwen/qwen3.8-27b'
const FALLBACK_GROQ_MODEL = 'llama-3.3-70b-versatile'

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
    return Math.min(Math.round(seconds * 1000), AI_MAX_RETRY_DELAY_MS)
  }
  return AI_RETRY_DELAY_MS
}

async function extractWithGemini(model: string, apiKey: string, system: string, user: string) {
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
            generationConfig: {
              temperature: 0.1,
              maxOutputTokens: AI_MAX_TOKENS,
              responseMimeType: 'application/json',
            },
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
        text: parts
          .filter((p) => !p.thought)
          .map((p) => p.text ?? '')
          .join(''),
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

async function extractWithGroq(model: string, apiKey: string, system: string, user: string) {
  let lastError: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const payload: Record<string, unknown> = {
        model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        temperature: 0.1,
        max_completion_tokens: AI_MAX_TOKENS,
        response_format: { type: 'json_object' },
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
        text: body.choices?.[0]?.message?.content ?? '',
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

  const rawBody: unknown = await request.json().catch(() => null)
  const parsed = smsParseRequestSchema.safeParse(rawBody)
  if (!parsed.success) return json({ error: 'invalid request' }, 400)
  const { sender, body, accountId, accountName, accountAsset, source, receivedAt } = parsed.data

  const [profile, aiSettings] = await Promise.all([
    supabase
      .from('profiles')
      .select('cloud_ai_enabled, sms_parse_mode')
      .eq('id', userId)
      .maybeSingle(),
    supabase.from('user_ai_settings').select('gemini_api_key').eq('user_id', userId).maybeSingle(),
  ])
  if (profile.error) return json({ status: 'unavailable' })
  if (!profile.data?.cloud_ai_enabled || profile.data?.sms_parse_mode !== 'ai') {
    return json({ status: 'disabled' })
  }

  const geminiApiKey =
    aiSettings.data?.gemini_api_key?.trim() || process.env.GEMINI_API_KEY?.trim() || null
  const geminiModel = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL
  const groqApiKey = process.env.GROQ_API_KEY?.trim() || null
  const groqModel = process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL
  if (!geminiApiKey && !groqApiKey) return json({ status: 'unavailable' })

  try {
    const ledger = createSupabaseLedger(supabase)
    const keywords = noteKeywords(body)
    const [
      categories,
      rules,
      accountsRes,
      contacts,
      loans,
      receivables,
      recurringRules,
      smsSenders,
      notificationApps,
      recentTxPage,
      confirmedImportsRes,
    ] = await Promise.all([
      ledger.listCategories(),
      keywords.length > 0 ? ledger.findCategoryRules(keywords) : Promise.resolve([]),
      supabase
        .from('accounts')
        .select('id, name, type, asset')
        .is('deleted_at', null)
        .is('archived_at', null)
        .order('sort_order'),
      ledger.listContacts(),
      ledger.listLoans(),
      ledger.listReceivables(),
      ledger.listRecurringRules(),
      ledger.listSmsSenders().catch(() => []),
      ledger.listNotificationApps().catch(() => []),
      ledger
        .listTransactions(
          {
            start: new Date(Date.now() - 30 * 86_400_000).toISOString(),
            end: new Date(Date.now() + 60_000).toISOString(),
          },
          null,
        )
        .catch(() => ({ items: [], next: null })),
      supabase
        .from('sms_imports')
        .select(
          'sender_address, raw_body, kind, title, category_id, peer_account_id, contact_id, receivable_id, disbursement_item_id',
        )
        .eq('status', 'confirmed')
        .is('deleted_at', null)
        .order('received_at', { ascending: false })
        .limit(30),
    ])

    const aliasesByAccountId = new Map<string, Set<string>>()
    const addAlias = (acctId: string, alias: string | null | undefined) => {
      const trimmed = alias?.trim()
      if (!trimmed) return
      let set = aliasesByAccountId.get(acctId)
      if (!set) {
        set = new Set()
        aliasesByAccountId.set(acctId, set)
      }
      set.add(trimmed)
    }
    for (const s of smsSenders) {
      if (!s.enabled) continue
      addAlias(s.accountId, s.senderAddress)
      addAlias(s.accountId, s.label)
    }
    for (const a of notificationApps) {
      if (!a.enabled) continue
      addAlias(a.accountId, a.appName)
      addAlias(a.accountId, a.label)
    }

    const liveAccounts = (accountsRes.data ?? []).map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type as AccountType,
      asset: a.asset,
      aliases: Array.from(aliasesByAccountId.get(a.id) ?? []),
    }))
    const accountNameById = new Map(liveAccounts.map((a) => [a.id, a.name]))
    const categoryNameById = new Map(categories.map((c) => [c.id, c.name]))
    const liveContacts = contacts.filter((c) => !c.deleted)
    const contactNameById = new Map(contacts.map((c) => [c.id, c.name]))
    const scaleForAsset = (asset: string) =>
      asset === 'USD' ? FIAT_CURRENCIES.USD.scale : FIAT_CURRENCIES.BDT.scale

    const openLoans = loans
      .map((l) => {
        const summary = summarizeLoan(
          l.principal,
          l.repayments.map((r) => r.loanAmount),
          l.writeOffs.map((w) => w.loanAmount),
        )
        return {
          id: l.id,
          contactId: l.contactId,
          contactName: contactNameById.get(l.contactId) ?? 'Unknown',
          direction: l.direction,
          asset: l.asset,
          remaining: summary.remaining,
          principal: l.principal,
          openedAt: l.openedAt,
          dueAt: l.dueAt,
          isSplitBill: Boolean(l.splitExpenseId),
          scale: scaleForAsset(l.asset),
          note: l.note,
        }
      })
      .filter((l) => l.remaining > 0n)

    const receivableById = new Map(receivables.map((r) => [r.id, r]))
    const openReceivables = receivables
      .map((r) => {
        const summary = summarizeReceivable({
          expectedAmount: r.expectedAmount,
          settledAt: r.settledAt,
          plannedDisbursements: r.items.map((it) => it.plannedAmount),
          receiptIncomes: r.receipts.map((rc) => rc.incomeAmount),
          receiptHolds: r.receipts.map((rc) => rc.holdAmount),
          disbursementsOut: r.disbursements.map((d) => d.amount),
        })
        const disbursedByItem = new Map<string, bigint>()
        for (const d of r.disbursements) {
          if (!d.disbursementItemId) continue
          const abs = d.amount < 0n ? -d.amount : d.amount
          disbursedByItem.set(
            d.disbursementItemId,
            (disbursedByItem.get(d.disbursementItemId) ?? 0n) + abs,
          )
        }
        const disbursementItems = r.items
          .map((it) => {
            const paid = disbursedByItem.get(it.id) ?? 0n
            const remaining = it.plannedAmount > paid ? it.plannedAmount - paid : 0n
            return {
              id: it.id,
              recipientName: it.recipientName,
              contactId: it.contactId,
              remaining,
              dueAt: it.dueAt,
              note: it.note,
            }
          })
          .filter((it) => it.remaining > 0n)

        return {
          id: r.id,
          title: r.title,
          payerName:
            r.payerName ?? (r.contactId ? (contactNameById.get(r.contactId) ?? null) : null),
          contactId: r.contactId,
          asset: r.asset,
          remaining: summary.remainingToReceive,
          remainingToDisburse: summary.remainingToDisburse,
          disbursementItems,
          scale: scaleForAsset(r.asset),
        }
      })
      .filter((r) => r.remaining > 0n || r.remainingToDisburse > 0n)

    const activeRecurring = recurringRules
      .filter((r) => !r.pausedAt)
      .map((r) => ({
        id: r.id,
        kind: r.kind,
        note: r.note,
        accountId: r.accountId,
        asset: r.asset,
        amount: r.amount,
        scale: scaleForAsset(r.asset),
        nextDueDate: r.nextDueDate,
      }))

    const loanContactById = new Map(
      loans.map((l) => [l.id, contactNameById.get(l.contactId) ?? null]),
    )
    const recentHistory: SmsRecentHistoryEntry[] = recentTxPage.items.slice(0, 20).map((t) => {
      const absAmount = t.amount < 0n ? -t.amount : t.amount
      const scale = scaleForAsset(t.asset)
      const target =
        (t.categoryId && categoryNameById.get(t.categoryId)) ||
        (t.peer?.accountId && accountNameById.get(t.peer.accountId)) ||
        (t.loanId && loanContactById.get(t.loanId)) ||
        (t.receivableId && receivableById.get(t.receivableId)?.title) ||
        null
      return {
        date: dayKey(t.occurredAt),
        kind: t.kind,
        accountName: accountNameById.get(t.accountId) ?? 'Account',
        amount: toTypedAmount(absAmount, scale),
        asset: t.asset,
        note: t.note,
        ...(target ? { target } : {}),
      }
    })

    const keywordSet = new Set(keywords)
    const senderLower = sender.trim().toLowerCase()
    const confirmedExamples: SmsConfirmedExample[] = (confirmedImportsRes.data ?? [])
      .filter(
        (row) =>
          Boolean(row.raw_body) &&
          typeof row.kind === 'string' &&
          (SMS_IMPORT_KINDS as readonly string[]).includes(row.kind),
      )
      .map((row) => {
        const snippet = row.raw_body ?? ''
        const sameSender = row.sender_address.trim().toLowerCase() === senderLower ? 3 : 0
        const overlap = noteKeywords(snippet).filter((k) => keywordSet.has(k)).length
        const kind = row.kind as SmsImportKind
        const rec = row.receivable_id ? receivableById.get(row.receivable_id) : undefined
        const disbItem =
          rec && row.disbursement_item_id
            ? rec.items.find((it) => it.id === row.disbursement_item_id)
            : undefined
        const target =
          (row.category_id ? categoryNameById.get(row.category_id) : null) ??
          (row.peer_account_id ? accountNameById.get(row.peer_account_id) : null) ??
          (row.contact_id ? contactNameById.get(row.contact_id) : null) ??
          (rec ? (disbItem ? `${rec.title} > ${disbItem.recipientName}` : rec.title) : null) ??
          null
        return {
          score: sameSender + overlap,
          example: {
            sender: row.sender_address,
            snippet,
            kind,
            title: row.title ?? row.sender_address,
            ...(target ? { target } : {}),
          },
        }
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 12)
      .map((x) => x.example)

    const prompt = smsParsePrompt({
      sender,
      body,
      accountName,
      accountAsset,
      categories,
      rules,
      source,
      receivedAt,
      accounts: liveAccounts,
      currentAccountId: accountId,
      contacts: liveContacts,
      openLoans,
      receivables: openReceivables,
      recurringRules: activeRecurring,
      recentHistory,
      confirmedExamples,
    })

    const quota = await supabase.rpc('use_ai_quota', {
      p_kind: 'parse',
      p_daily_limit: DAILY_LIMIT,
    })
    if (quota.error) throw quota.error
    if (!quota.data) return json({ status: 'limited' })

    const outputMaps = {
      accountIndexToId: prompt.accountIndexToId,
      loanIndexToId: prompt.loanIndexToId,
      contactIndexToId: prompt.contactIndexToId,
      receivableIndexToId: prompt.receivableIndexToId,
      disbursementItemIndexToId: prompt.disbursementItemIndexToId,
      disbursementItemReceivableById: prompt.disbursementItemReceivableById,
      recurringIndexToId: prompt.recurringIndexToId,
      recurringKindById: prompt.recurringKindById,
    }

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

    let result: ReturnType<typeof parseSmsAiOutput> = null
    let usedProvider: 'gemini' | 'groq' = 'gemini'

    for (const candidate of candidates) {
      try {
        const traceId = randomUUID()
        const startedAt = performance.now()
        const generation =
          candidate.provider === 'gemini'
            ? await extractWithGemini(candidate.model, candidate.apiKey, prompt.system, prompt.user)
            : await extractWithGroq(candidate.model, candidate.apiKey, prompt.system, prompt.user)
        await captureAiGeneration(userId, {
          $ai_trace_id: traceId,
          $ai_session_id: null,
          $ai_span_id: randomUUID(),
          $ai_span_name: 'sms_transaction_parsing',
          $ai_model: candidate.model,
          $ai_provider: candidate.provider,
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
          $ai_max_tokens: AI_MAX_TOKENS,
        })
        result = parseSmsAiOutput(
          generation.text,
          prompt.expenseIndexToId,
          prompt.incomeIndexToId,
          accountAsset,
          outputMaps,
        )
        if (result) {
          usedProvider = candidate.provider
          break
        }
        console.warn(`parseSmsAiOutput returned null for ${candidate.provider}/${candidate.model}`)
      } catch (err) {
        console.warn(
          `${candidate.provider} extract failed for ${candidate.model}:`,
          err instanceof Error ? err.message : err,
        )
      }
    }
    if (!result) return json({ status: 'unavailable' })

    await captureServerEvent(userId, 'ai_sms_parsed', {
      is_transactional: result.isTransactional,
      transaction_kind: result.isTransactional ? result.kind : 'none',
      confidence: result.isTransactional ? (result.aiConfidence ?? 'medium') : 'none',
      source: source ?? 'sms',
    })
    logPostHogInfo('SMS parsed by AI', {
      provider: usedProvider,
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
        peerAccountId: result.peerAccountId ?? null,
        loanId: result.loanId ?? null,
        contactId: result.contactId ?? null,
        loanDirection: result.loanDirection ?? null,
        receivableId: result.receivableId ?? null,
        disbursementItemId: result.disbursementItemId ?? null,
        recurringRuleId: result.recurringRuleId ?? null,
        aiConfidence: result.aiConfidence ?? 'medium',
        aiReason: result.aiReason ?? null,
      },
    })
  } catch (error) {
    console.error('parse-sms failed', error instanceof Error ? error.message : error)
    return json({ status: 'unavailable' })
  }
}
