import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ProgressBar } from './ProgressBar'

describe('ProgressBar', () => {
  it.each([
    { props: { label: '掌握度', value: 120 }, name: '掌握度', value: 100, visible: true },
    { props: { ariaLabel: '单词复习', value: 42 }, name: '单词复习', value: 42, visible: false },
  ])('exposes the name and bounded value for $name', ({ props, name, value, visible }) => {
    const html = renderToStaticMarkup(<ProgressBar {...props} />)
    expect(html).toContain(`aria-label="${name}"`)
    expect(html).toContain(`aria-valuenow="${value}"`)
    expect(html.includes(`>${name}<`)).toBe(visible)
  })
})
