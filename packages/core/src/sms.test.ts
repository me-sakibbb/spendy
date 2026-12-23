import { describe, expect, it } from 'vitest'

import type { CategoryCandidate } from './categorize'
import {
  chunkSmsHashes,
  computeIdleSenderCatchupMs,
  isLikelyOtpOrNonTransactional,
  normalizePackageName,
  normalizeSmsSender,
  notificationDedupeInput,
  parseSmsAiOutput,
  parseSmsRegex,
  readSmsInboxPaginated,
  senderScanSinceMs,
  SMS_IDLE_WATERMARK_MARGIN_MS,
  SMS_IDLE_WATERMARK_STALE_MS,
  SMS_OVERLAP_MS,
  smsDedupeInput,
  smsParsePrompt,
  smsParseRequestSchema,
  smsSenderMatches,
  suggestNotificationAppForAccount,
  suggestSmsSenderForAccount,
} from './sms'

const SAMPLE_CATEGORIES: CategoryCandidate[] = [
  {
    id: 'cat-food',
    parentId: null,
    kind: 'expense',
    name: 'Food & Dining',
    systemKey: null,
    archived: false,
  },
  {
    id: 'cat-groceries',
    parentId: 'cat-food',
    kind: 'expense',
    name: 'Groceries',
    systemKey: null,
    archived: false,
  },
  {
    id: 'cat-other',
    parentId: null,
    kind: 'expense',
    name: 'Other',
    systemKey: 'other',
    archived: false,
  },
  {
    id: 'cat-salary',
    parentId: null,
    kind: 'income',
    name: 'Salary',
    systemKey: null,
    archived: false,
  },
  {
    id: 'cat-inc-other',
    parentId: null,
    kind: 'income',
    name: 'Other',
    systemKey: 'income_other',
    archived: false,
  },
]

describe('SMS sender normalization & matching', () => {
  it('normalizes alphanumeric and BD phone senders', () => {
    expect(normalizeSmsSender('  bKash  ')).toBe('bkash')
    expect(normalizeSmsSender('City Bank')).toBe('city bank')
    expect(normalizeSmsSender('+8801712-345678')).toBe('01712345678')
    expect(normalizeSmsSender('8801812345678')).toBe('01812345678')
    expect(normalizeSmsSender('16247')).toBe('16247')
  })

  it('matches normalized senders', () => {
    expect(smsSenderMatches('bKash', 'bkash')).toBe(true)
    expect(smsSenderMatches('+8801712345678', '01712345678')).toBe(true)
    expect(smsSenderMatches('Nagad', 'bkash')).toBe(false)
  })

  it('builds deterministic dedupe input', () => {
    expect(smsDedupeInput('bkash', 1732500000000, '  Paid   Tk 500  ')).toBe(
      'bkash|1732500000000|Paid Tk 500',
    )
  })
})

describe('OTP & non-transactional pre-filter', () => {
  it('filters OTPs and no-amount messages', () => {
    expect(
      isLikelyOtpOrNonTransactional('Your bKash verification code is 482910. Do not share.'),
    ).toBe(true)
    expect(isLikelyOtpOrNonTransactional('Your OTP for City Bank login is 123456')).toBe(true)
    expect(isLikelyOtpOrNonTransactional('Thank you for banking with us.')).toBe(true)
  })

  it('allows real transaction messages and bank abbreviations through', () => {
    expect(
      isLikelyOtpOrNonTransactional(
        'Payment of Tk 1,250.00 to Shwapno is successful. Balance Tk 4,000.00.',
      ),
    ).toBe(false)
    expect(
      isLikelyOtpOrNonTransactional('A/C ****1234 Dr. BDT 2,500.00 at Unimart. Bal BDT 15,000.00.'),
    ).toBe(false)
    expect(isLikelyOtpOrNonTransactional('Your A/C has been deducted Tk 500.00 for IBFT.')).toBe(
      false,
    )
  })
})

describe('parseSmsRegex', () => {
  it('parses a bKash merchant payment as expense', () => {
    const res = parseSmsRegex({
      sender: 'bKash',
      body: 'Payment of Tk 1,250.50 to Shwapno is successful. TrxID 9AB12CD. Balance Tk 3,400.00.',
      defaultAsset: 'BDT',
    })
    expect(res).toEqual({
      isTransactional: true,
      kind: 'expense',
      transferDirection: null,
      amount: 125050n,
      fee: 0n,
      asset: 'BDT',
      title: 'Shwapno',
      categoryId: null,
    })
  })

  it('parses a bKash cash out with fee as transfer out', () => {
    const res = parseSmsRegex({
      sender: 'bKash',
      body: 'Cash Out Tk 5,000.00 from 01700000000 successful. Fee Tk 92.50. Balance Tk 1,200.00. TrxID XYZ.',
      defaultAsset: 'BDT',
    })
    expect(res).toEqual({
      isTransactional: true,
      kind: 'transfer',
      transferDirection: 'out',
      amount: 500000n,
      fee: 9250n,
      asset: 'BDT',
      title: '01700000000',
      categoryId: null,
    })
  })

  it('parses a bank salary credit as income', () => {
    const res = parseSmsRegex({
      sender: 'BRACBANK',
      body: 'Your A/C is credited with BDT 85,000.00 for Monthly Salary. Available Balance BDT 90,000.00.',
      defaultAsset: 'BDT',
    })
    expect(res.isTransactional).toBe(true)
    if (res.isTransactional) {
      expect(res.kind).toBe('income')
      expect(res.amount).toBe(8500000n)
      expect(res.asset).toBe('BDT')
    }
  })

  it('parses USD card spend', () => {
    const res = parseSmsRegex({
      sender: 'CityBank',
      body: 'Your Card ending 1234 was charged USD 14.99 at NETFLIX.COM. Available limit USD 500.00.',
      defaultAsset: 'BDT',
    })
    expect(res).toEqual({
      isTransactional: true,
      kind: 'expense',
      transferDirection: null,
      amount: 1499n,
      fee: 0n,
      asset: 'USD',
      title: 'NETFLIX.COM',
      categoryId: null,
    })
  })

  it('parses BD bank Dr./Cr. abbreviations', () => {
    const dr = parseSmsRegex({
      sender: 'BRAC-BANK',
      body: 'A/C ****1234 Dr. BDT 2,500.00 at Unimart. Avl Bal BDT 15,000.00.',
      defaultAsset: 'BDT',
    })
    expect(dr.isTransactional).toBe(true)
    if (dr.isTransactional) {
      expect(dr.kind).toBe('expense')
      expect(dr.amount).toBe(250000n)
      expect(dr.title).toBe('Unimart')
    }

    const cr = parseSmsRegex({
      sender: 'BRAC-BANK',
      body: 'A/C ****1234 Cr. BDT 10,000.00 from Freelance. Avl Bal BDT 25,000.00.',
      defaultAsset: 'BDT',
    })
    expect(cr.isTransactional).toBe(true)
    if (cr.isTransactional) {
      expect(cr.kind).toBe('income')
      expect(cr.amount).toBe(1000000n)
    }
  })

  it('strips dates and card tails from BD bank POS titles and ignores generic account pronouns', () => {
    const pos = parseSmsRegex({
      sender: 'BRAC-BANK',
      body: 'TK 530.00 transacted at TABAQ COFFEE DHANMONDI on 27-11-26 @04:29 PM using card#***8632. Balance TK 2,17,876.39. BRAC Bank.',
      defaultAsset: 'BDT',
    })
    expect(pos.isTransactional).toBe(true)
    if (pos.isTransactional) {
      expect(pos.kind).toBe('expense')
      expect(pos.amount).toBe(53000n)
      expect(pos.title).toBe('TABAQ COFFEE DHANMONDI')
    }

    const npsb = parseSmsRegex({
      sender: 'BRAC-BANK',
      body: 'Tk 60,010.00 (incl. charges) has been debited from your BBL A/C: 1**0001 to A/C: 1**6310 for NPSB transfer. Available balance: Tk. 219,501.39.',
      defaultAsset: 'BDT',
    })
    expect(npsb.isTransactional).toBe(true)
    if (npsb.isTransactional) {
      expect(npsb.kind).toBe('transfer')
      expect(npsb.title).toBe('BRAC-BANK Cash Out')
    }
  })

  it('ignores OTP and declined SMS', () => {
    expect(
      parseSmsRegex({
        sender: 'bKash',
        body: 'Your bKash OTP is 991122. Do not share with anyone.',
        defaultAsset: 'BDT',
      }),
    ).toEqual({ isTransactional: false })

    expect(
      parseSmsRegex({
        sender: 'CityBank',
        body: 'Transaction of BDT 500.00 at Unimart declined due to insufficient funds.',
        defaultAsset: 'BDT',
      }),
    ).toEqual({ isTransactional: false })
  })
})

describe('smsParsePrompt & parseSmsAiOutput', () => {
  it('builds indexed prompt and parses valid AI JSON', () => {
    const prompt = smsParsePrompt({
      sender: 'bKash',
      body: 'Payment of Tk 450.00 to Agora Superstore successful.',
      accountName: 'bKash',
      accountAsset: 'BDT',
      categories: SAMPLE_CATEGORIES,
    })

    // Index 2 is Food & Dining > Groceries
    const parsed = parseSmsAiOutput(
      JSON.stringify({
        isTransactional: true,
        kind: 'expense',
        transferDirection: null,
        amount: '450.00',
        fee: '0',
        currency: 'BDT',
        title: 'Agora Groceries',
        categoryId: 2,
      }),
      prompt.expenseIndexToId,
      prompt.incomeIndexToId,
      'BDT',
    )

    expect(parsed).toEqual({
      isTransactional: true,
      kind: 'expense',
      transferDirection: null,
      amount: 45000n,
      fee: 0n,
      asset: 'BDT',
      title: 'Agora Groceries',
      categoryId: 'cat-groceries',
    })
  })

  it('returns non-transactional when AI flags false and null on malformed output', () => {
    const prompt = smsParsePrompt({
      sender: 'bKash',
      body: 'OTP 1234',
      accountName: 'bKash',
      accountAsset: 'BDT',
      categories: SAMPLE_CATEGORIES,
    })
    expect(JSON.parse(prompt.user).userTitleStyleExamples).toBeUndefined()
    expect(
      parseSmsAiOutput(
        '{"isTransactional":false}',
        prompt.expenseIndexToId,
        prompt.incomeIndexToId,
        'BDT',
      ),
    ).toEqual({ isTransactional: false })
    expect(
      parseSmsAiOutput('not json', prompt.expenseIndexToId, prompt.incomeIndexToId, 'BDT'),
    ).toBeNull()
  })

  it('instructs two-step title-then-category generation without sending past transaction history', () => {
    const prompt = smsParsePrompt({
      sender: 'BRAC-BANK',
      body: 'TK 530.00 transacted at TABAQ COFFEE DHANMONDI on 27-11-26 @04:29 PM using card#***8632.',
      accountName: 'BRAC Bank',
      accountAsset: 'BDT',
      categories: SAMPLE_CATEGORIES,
    })
    const payload = JSON.parse(prompt.user) as Record<string, unknown>
    expect(payload.userTitleStyleExamples).toBeUndefined()
    expect(payload.mealForRestaurant).toBeUndefined()
    expect(prompt.system).toContain('"reasoning"')
    expect(prompt.system).toContain('"title"')
    expect(prompt.system).toContain('"categoryId"')
    expect(prompt.system).toContain('Coffee at')
  })
})

describe('suggestSmsSenderForAccount', () => {
  it('auto-suggests matching sender for bKash, Rocket, and Nagad wallets', () => {
    const bkash = suggestSmsSenderForAccount({
      accountName: 'bKash',
      accountType: 'mobile_wallet',
    })
    expect(bkash.defaultSender).toBe('bKash')
    expect(bkash.askFromList).toBe(false)

    const rocket = suggestSmsSenderForAccount({
      accountName: 'Rocket',
      accountType: 'mobile_wallet',
    })
    expect(rocket.defaultSender).toBe('Rocket')
    expect(rocket.askFromList).toBe(false)

    const nagad = suggestSmsSenderForAccount({
      accountName: 'Nagad Personal',
      accountType: 'mobile_wallet',
      recentSenders: ['GP', 'NAGAD'],
    })
    expect(nagad.defaultSender).toBe('NAGAD')
    expect(nagad.askFromList).toBe(false)
  })

  it('asks from the list for bank accounts and prioritizes matching senders', () => {
    const bankWithInbox = suggestSmsSenderForAccount({
      accountName: 'City Bank',
      accountType: 'bank',
      recentSenders: ['bKash', 'CityBank', 'GP'],
    })
    expect(bankWithInbox.defaultSender).toBeNull()
    expect(bankWithInbox.askFromList).toBe(true)
    expect(bankWithInbox.suggestions[0]).toBe('CityBank')

    const bankEmptyInbox = suggestSmsSenderForAccount({
      accountName: 'BRAC Bank',
      accountType: 'bank',
      recentSenders: [],
    })
    expect(bankEmptyInbox.defaultSender).toBeNull()
    expect(bankEmptyInbox.askFromList).toBe(true)
    expect(bankEmptyInbox.suggestions[0]).toBe('BRAC BANK')
  })
})

describe('App notification helpers & RedotPay parsing', () => {
  it('normalizes package names and builds deterministic notification dedupe input', () => {
    expect(normalizePackageName('  Com.RedotPay.App  ')).toBe('com.redotpay.app')
    expect(notificationDedupeInput('Com.RedotPay.App', 1732500000123.4, '  Paid   $15.99  ')).toBe(
      'notif|com.redotpay.app|1732500000123|Paid $15.99',
    )
  })

  it('suggests matching installed apps for an account', () => {
    const res = suggestNotificationAppForAccount({
      accountName: 'RedotPay USD',
      installedApps: [
        { packageName: 'com.bkash.customerapp', appName: 'bKash' },
        { packageName: 'com.redotpay.app', appName: 'RedotPay' },
        { packageName: 'com.binance.dev', appName: 'Binance' },
      ],
    })
    expect(res.defaultApp?.packageName).toBe('com.redotpay.app')
    expect(res.sortedApps[0]?.packageName).toBe('com.redotpay.app')
  })

  it('parses RedotPay USD/USDT push notifications and ignores declined/OTP alerts', () => {
    const res = parseSmsRegex({
      sender: 'RedotPay',
      body: 'Payment Successful: You spent $45.00 USD at Starbucks (Card ending 8832). Deducted: 45.00 USDT.',
      defaultAsset: 'USD',
    })
    expect(res.isTransactional).toBe(true)
    if (res.isTransactional) {
      expect(res.kind).toBe('expense')
      expect(res.asset).toBe('USD')
      expect(res.amount).toBe(4500n)
    }

    const usdtOnly = parseSmsRegex({
      sender: 'RedotPay',
      body: 'Card Payment: Deducted 19.99 USDT at OpenAI.',
      defaultAsset: 'USD',
    })
    expect(usdtOnly.isTransactional).toBe(true)
    if (usdtOnly.isTransactional) {
      expect(usdtOnly.asset).toBe('USD')
      expect(usdtOnly.amount).toBe(1999n)
    }

    const declined = parseSmsRegex({
      sender: 'RedotPay',
      body: 'Payment declined: $20.00 USD at Uber due to insufficient balance.',
      defaultAsset: 'USD',
    })
    expect(declined).toEqual({ isTransactional: false })

    const fourDecimals = parseSmsRegex({
      sender: 'RedotPay',
      body: 'Card ****1234 transaction successful. Amount: 10.0000 USDT',
      defaultAsset: 'USD',
    })
    expect(fourDecimals.isTransactional).toBe(true)
    if (fourDecimals.isTransactional) {
      expect(fourDecimals.kind).toBe('expense')
      expect(fourDecimals.asset).toBe('USD')
      expect(fourDecimals.amount).toBe(1000n)
    }

    const roundedUsdt = parseSmsRegex({
      sender: 'RedotPay',
      body: 'Card Payment: 4.1256 USDT at OpenAI',
      defaultAsset: 'USD',
    })
    expect(roundedUsdt.isTransactional).toBe(true)
    if (roundedUsdt.isTransactional) {
      expect(roundedUsdt.kind).toBe('expense')
      expect(roundedUsdt.asset).toBe('USD')
      expect(roundedUsdt.amount).toBe(413n)
    }

    const foodpandaBdt = parseSmsRegex({
      sender: 'RedotPay',
      body: 'Transaction successful: Card 4665 trabnsaction successful Foodpanda Bangladesh Limi 309.00 BDT',
      defaultAsset: 'USD',
    })
    expect(foodpandaBdt.isTransactional).toBe(true)
    if (foodpandaBdt.isTransactional) {
      expect(foodpandaBdt.kind).toBe('expense')
      expect(foodpandaBdt.asset).toBe('BDT')
      expect(foodpandaBdt.amount).toBe(30900n)
    }

    const attachedBdt = parseSmsRegex({
      sender: 'RedotPay',
      body: 'Transaction successful: Card 4665 transaction successful\nFoodpanda Bangladesh Limi 309.00BDT',
      defaultAsset: 'USD',
    })
    expect(attachedBdt.isTransactional).toBe(true)
    if (attachedBdt.isTransactional) {
      expect(attachedBdt.kind).toBe('expense')
      expect(attachedBdt.asset).toBe('BDT')
      expect(attachedBdt.amount).toBe(30900n)
    }

    const attachedIntBdt = parseSmsRegex({
      sender: 'RedotPay',
      body: 'Transaction successful: Card 4665 transaction successful\nFoodpanda Bangladesh Limi 309BDT',
      defaultAsset: 'USD',
    })
    expect(attachedIntBdt.isTransactional).toBe(true)
    if (attachedIntBdt.isTransactional) {
      expect(attachedIntBdt.kind).toBe('expense')
      expect(attachedIntBdt.asset).toBe('BDT')
      expect(attachedIntBdt.amount).toBe(30900n)
    }

    const attachedUsdt = parseSmsRegex({
      sender: 'RedotPay',
      body: 'Paid 15.50USDT at OpenAI',
      defaultAsset: 'BDT',
    })
    expect(attachedUsdt.isTransactional).toBe(true)
    if (attachedUsdt.isTransactional) {
      expect(attachedUsdt.kind).toBe('expense')
      expect(attachedUsdt.asset).toBe('USD')
      expect(attachedUsdt.amount).toBe(1550n)
    }
  })

  it('rounds AI output amounts and fees with >2 decimal places to USD cents', () => {
    const prompt = smsParsePrompt({
      sender: 'RedotPay',
      body: 'Card ****1234 transaction successful. Amount: 10.0000 USDT',
      accountName: 'RedotPay',
      accountAsset: 'USD',
      categories: SAMPLE_CATEGORIES,
      source: 'notification',
    })
    const parsed = parseSmsAiOutput(
      '{"isTransactional":true,"kind":"expense","transferDirection":null,"amount":"10.0000","fee":"0.015","currency":"USD","title":"OpenAI","categoryId":null}',
      prompt.expenseIndexToId,
      prompt.incomeIndexToId,
      'USD',
    )
    expect(parsed).toEqual({
      isTransactional: true,
      kind: 'expense',
      transferDirection: null,
      amount: 1000n,
      fee: 2n,
      asset: 'USD',
      title: 'OpenAI',
      categoryId: null,
    })
  })

  it('accepts notification source in smsParseRequestSchema and smsParsePrompt', () => {
    const parsed = smsParseRequestSchema.safeParse({
      sender: 'RedotPay',
      body: 'Paid $12.50 at Spotify',
      accountName: 'RedotPay',
      accountAsset: 'USD',
      source: 'notification',
    })
    expect(parsed.success).toBe(true)

    const prompt = smsParsePrompt({
      sender: 'RedotPay',
      body: 'Paid $12.50 at Spotify',
      accountName: 'RedotPay',
      accountAsset: 'USD',
      categories: SAMPLE_CATEGORIES,
      source: 'notification',
    })
    expect(JSON.parse(prompt.user).source).toBe('notification')
  })
})

describe('SMS pagination, chunking & watermark catch-up helpers', () => {
  it('deduplicates and chunks hashes safely for PostgREST .in() queries', () => {
    expect(chunkSmsHashes([])).toEqual([])
    expect(chunkSmsHashes(['a', '', 'b', 'a', 'c'], 2)).toEqual([['a', 'b'], ['c']])
    expect(chunkSmsHashes(['a', 'b', 'c', 'd'], 2)).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ])

    const many = Array.from({ length: 160 }, (_, i) => `hash-${i}`)
    const chunks = chunkSmsHashes(many)
    expect(chunks.map((c) => c.length)).toEqual([50, 50, 50, 10])
    expect(chunks.flat()).toEqual(many)
  })

  it('computes per-sender lower bounds with clock skew and overlap', () => {
    const createdAt = '2026-12-01T10:00:00.000Z'
    const createdMs = Date.parse(createdAt)
    expect(senderScanSinceMs({ createdAt, watermarkMs: createdMs })).toBe(createdMs - 5_000)

    const advanced = createdMs + 2 * 60 * 60_000
    expect(senderScanSinceMs({ createdAt, watermarkMs: advanced })).toBe(advanced - SMS_OVERLAP_MS)

    const invalid = senderScanSinceMs({ createdAt: 'not-a-date', watermarkMs: advanced })
    expect(invalid).toBe(advanced - 5_000)
  })

  it('computes idle sender catch-up watermarks safely', () => {
    const now = 1_800_000_000_000
    const staleWm = now - SMS_IDLE_WATERMARK_STALE_MS - SMS_IDLE_WATERMARK_MARGIN_MS - 1_000
    expect(
      computeIdleSenderCatchupMs({
        currentWatermarkMs: staleWm,
        scanStartedAtMs: now,
        reachedInboxEnd: true,
        lastScannedSmsDateMs: now - 10_000,
        minSinceMs: staleWm,
      }),
    ).toBe(now - SMS_IDLE_WATERMARK_MARGIN_MS)

    const recentWm = now - 60_000
    expect(
      computeIdleSenderCatchupMs({
        currentWatermarkMs: recentWm,
        scanStartedAtMs: now,
        reachedInboxEnd: true,
        lastScannedSmsDateMs: now - 10_000,
        minSinceMs: recentWm,
      }),
    ).toBeNull()

    const pageEnd = staleWm + 500_000
    expect(
      computeIdleSenderCatchupMs({
        currentWatermarkMs: staleWm,
        scanStartedAtMs: now,
        reachedInboxEnd: false,
        lastScannedSmsDateMs: pageEnd,
        minSinceMs: staleWm,
      }),
    ).toBe(pageEnd - SMS_OVERLAP_MS)

    expect(
      computeIdleSenderCatchupMs({
        currentWatermarkMs: staleWm,
        scanStartedAtMs: now,
        reachedInboxEnd: false,
        lastScannedSmsDateMs: staleWm,
        minSinceMs: staleWm,
      }),
    ).toBeNull()
  })

  it('reads ascending inbox pages past 500 items and deduplicates boundary timestamps', async () => {
    const empty = await readSmsInboxPaginated(async () => [], 1000)
    expect(empty).toEqual({ messages: [], reachedEnd: true, lastDateMs: null })

    const partial = await readSmsInboxPaginated(
      async () => [
        { id: '1', date: 1000 },
        { id: '2', date: 2000 },
      ],
      1000,
      { pageSize: 5 },
    )
    expect(partial).toEqual({
      messages: [
        { id: '1', date: 1000 },
        { id: '2', date: 2000 },
      ],
      reachedEnd: true,
      lastDateMs: 2000,
    })

    // Multi-page inbox with overlapping boundary timestamp at 1002.
    const inbox = [
      { id: '1', date: 1000 },
      { id: '2', date: 1001 },
      { id: '3', date: 1002 },
      { id: '4', date: 1002 },
      { id: '5', date: 1003 },
      { id: '6', date: 1004 },
      { id: '7', date: 1005 },
    ]
    const seenCursors: number[] = []
    const multi = await readSmsInboxPaginated(
      async (since, limit) => {
        seenCursors.push(since)
        return inbox.filter((m) => m.date >= since).slice(0, limit)
      },
      1000,
      { pageSize: 3, maxPages: 5 },
    )
    expect(seenCursors).toEqual([1000, 1002, 1003, 1005])
    expect(multi.reachedEnd).toBe(true)
    expect(multi.lastDateMs).toBe(1005)
    expect(multi.messages.map((m) => m.id)).toEqual(['1', '2', '3', '4', '5', '6', '7'])

    // Same-timestamp page advances cursor by +1ms to avoid infinite loops.
    const sameTsCursors: number[] = []
    const sameTs = await readSmsInboxPaginated(
      async (since, limit) => {
        sameTsCursors.push(since)
        if (since === 5000) {
          return [
            { id: 'a', date: 5000 },
            { id: 'b', date: 5000 },
          ].slice(0, limit)
        }
        return []
      },
      5000,
      { pageSize: 2, maxPages: 5 },
    )
    expect(sameTsCursors).toEqual([5000, 5001])
    expect(sameTs.reachedEnd).toBe(true)
    expect(sameTs.lastDateMs).toBe(5000)
    expect(sameTs.messages.map((m) => m.id)).toEqual(['a', 'b'])

    // Hitting maxPages returns reachedEnd: false.
    const capped = await readSmsInboxPaginated(
      async (since) => [
        { id: `m-${since}`, date: since + 1 },
        { id: `m-${since}-b`, date: since + 2 },
      ],
      1000,
      { pageSize: 2, maxPages: 2 },
    )
    expect(capped.reachedEnd).toBe(false)
    expect(capped.lastDateMs).toBe(1004)
    expect(capped.messages).toHaveLength(4)
  })
})
