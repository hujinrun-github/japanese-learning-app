// Calendar dates stay in UTC here; the API resolves the learner's local month.
export function calendarDates(month: string): (string | null)[] {
  const first = new Date(`${month}-01T00:00:00Z`)
  const offset = (first.getUTCDay() + 6) % 7
  const next = new Date(first)
  next.setUTCMonth(next.getUTCMonth() + 1)
  next.setUTCDate(0)
  const count = next.getUTCDate()
  return Array.from({ length: Math.ceil((offset + count) / 7) * 7 }, (_, index) => {
    const day = index - offset + 1
    return day > 0 && day <= count ? `${month}-${String(day).padStart(2, '0')}` : null
  })
}

export function shiftMonth(month: string, delta: number): string {
  const date = new Date(`${month}-01T00:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() + delta)
  return date.toISOString().slice(0, 7)
}
