import { z } from 'zod'

import { dayKey, shiftDay } from './month'

export const SPLIT_MODES = ['equal', 'custom'] as const
export type SplitMode = (typeof SPLIT_MODES)[number]

export const DEFAULT_SPLIT_REMINDER_DAYS = 7

/**
 * Splits `totalMinor` equally across `participantCount` people (including you).
 * Any indivisible remainder minor units are assigned to `myShare` so the sum always equals `totalMinor`.
 */
export function computeEqualSplit(
  totalMinor: bigint,
  participantCount: number,
): { myShare: bigint; perFriend: bigint } {
  if (totalMinor <= 0n || participantCount <= 1) {
    return { myShare: totalMinor > 0n ? totalMinor : 0n, perFriend: 0n }
  }
  const n = BigInt(participantCount)
  const perFriend = totalMinor / n
  const remainder = totalMinor % n
  return {
    myShare: perFriend + remainder,
    perFriend,
  }
}

/**
 * Validates that a custom split is non-negative and sums to `totalMinor`.
 */
export function validateCustomSplit(
  totalMinor: bigint,
  myShare: bigint,
  friendShares: readonly bigint[],
): { valid: boolean; sum: bigint; diff: bigint } {
  if (totalMinor <= 0n || myShare < 0n || friendShares.some((s) => s <= 0n)) {
    const sum = myShare + friendShares.reduce((a, b) => a + b, 0n)
    return { valid: false, sum, diff: totalMinor - sum }
  }
  const sum = myShare + friendShares.reduce((a, b) => a + b, 0n)
  return {
    valid: sum === totalMinor,
    sum,
    diff: totalMinor - sum,
  }
}

/**
 * Computes the default payback reminder timestamp in `Asia/Dhaka` (+7 days at 10:00 Dhaka time).
 */
export function defaultSplitDueDate(occurredAt: Date, days = DEFAULT_SPLIT_REMINDER_DAYS): Date {
  const targetDay = shiftDay(dayKey(occurredAt), days)
  const [y = 2026, m = 1, d = 1] = targetDay.split('-').map(Number)
  // 10:00 Asia/Dhaka (UTC+6) = 04:00 UTC
  return new Date(Date.UTC(y, m - 1, d, 4, 0, 0, 0))
}

export const splitParticipantSchema = z.object({
  contactId: z.guid(),
  amount: z.bigint().positive(),
})

export type SplitParticipantInput = z.infer<typeof splitParticipantSchema>
