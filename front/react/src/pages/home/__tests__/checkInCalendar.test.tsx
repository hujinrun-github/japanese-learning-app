import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { MonthlyCheckIns } from '@/api/checkins'
import zh from '@/i18n/locales/zh'
import { calendarDates, shiftMonth } from '../calendarMonth'
import { CheckInCalendarView } from '../CheckInCalendar'

describe('月度打卡日期', () => {
  it.each([
    ['2026-12', 31, 1],
    ['2026-02', 28, 6],
    ['2024-02', 29, 3],
    ['2026-06', 30, 0],
    ['2026-08', 31, 5],
  ])('%s 按周一开始对齐并展示整月', (month, count, offset) => {
    const dates = calendarDates(month)
    expect(dates.slice(0, offset)).toEqual(Array(offset).fill(null))
    expect(dates.filter(Boolean)).toHaveLength(count)
    expect(dates[offset]).toBe(`${month}-01`)
    expect(dates[offset + count - 1]).toBe(`${month}-${count}`)
    expect(dates.length % 7).toBe(0)
  })

  it.each([
    ['2026-12', 1, '2027-01'],
    ['2026-01', -1, '2025-12'],
    ['2024-03', -1, '2024-02'],
  ])('切换 %s 的月份偏移 %s', (month, delta, expected) => {
    expect(shiftMonth(month, delta)).toBe(expected)
  })
})

const data: MonthlyCheckIns = {
  month: '2026-12', timezone: 'Asia/Shanghai', today: '2026-12-08', checked_in_days: 2,
  days: [
    { date: '2026-12-02', checked_in: true, completed_count: 3 },
    { date: '2026-12-08', checked_in: true, completed_count: 1 },
  ],
}

function render(overrides: Partial<Parameters<typeof CheckInCalendarView>[0]> = {}) {
  const i18n = createInstance()
  void i18n.init({ lng: 'zh', resources: { zh: { translation: zh } }, initAsync: false })
  return renderToStaticMarkup(<I18nextProvider i18n={i18n}>
    <CheckInCalendarView month="2026-12" data={data} loading={false} error={false} onMonthChange={() => {}} onRetry={() => {}} {...overrides} />
  </I18nextProvider>)
}

describe('月度打卡展示', () => {
  it('用实际记录标记对应日期，展示本月累计与今天', () => {
    const html = render()
    expect(html).toContain('2026年12月')
    expect(html).toContain('本月打卡 2 天')
    expect(html).toContain('2026-12-02：已打卡')
    expect(html).toContain('2026-12-01：未打卡')
    expect(html).toContain('2026-12-09：未到日期')
    expect(html).toContain('aria-current="date"')
    expect(html).toContain('上一月')
    expect(html).toContain('下一月')
    expect(html).toContain('回到本月')
  })

  it.each([
    { loading: true, error: false, text: '正在读取打卡记录' },
    { loading: false, error: true, text: '打卡记录读取失败' },
  ])('加载与失败不能显示旧月份打卡数据：$text', ({ loading, error, text }) => {
    const html = render({ month: '2026-11', data: null, loading, error })
    expect(html).toContain(text)
    expect(html).not.toContain('2026-12-02')
    expect(html).not.toContain('本月打卡 0 天')
  })

  it('空月份显示0天，未来月份不允许继续向后切换', () => {
    const html = render({ data: { ...data, checked_in_days: 0, days: [] } })
    expect(html).toContain('本月打卡 0 天')
    expect(html).toMatch(/disabled=""[^>]*aria-label="下一月"/)
  })
})
