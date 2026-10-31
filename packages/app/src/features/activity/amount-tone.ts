export type AmountTone = 'expense' | 'income' | 'neutral'

/** Amount color: income green, expense red, other kinds (adjustments) muted. */
export const AMOUNT_TONE_CLASS: Record<AmountTone, string> = {
  income: 'text-income',
  expense: 'text-expense',
  neutral: 'text-muted-foreground',
}
