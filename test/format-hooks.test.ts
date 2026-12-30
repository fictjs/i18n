// @vitest-environment jsdom
import { it, expect, vi } from 'vitest'
import { jsx } from 'fict/jsx-runtime'
import { render } from 'fict'
import { createI18n, I18nProvider } from '@fictjs/i18n'
import { useFormatter, useNow, type Formatter } from '@fictjs/i18n/format'

it('keeps formatter closures live and cleans up optional clocks', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  try {
    const instance = createI18n({ locale: 'en', locales: ['en', 'de'], now: 123 })
    let format!: Formatter
    let read!: () => number
    function View() {
      format = useFormatter()
      read = useNow(100)
      return jsx('span', { children: read() })
    }
    const host = document.createElement('div')
    const stop = render(() => jsx(I18nProvider, { value: instance, children: jsx(View, {}) }), host)
    expect(host.textContent).toContain('123')
    expect(format.number(1.5)).toBe('1.5')
    expect(format.currency(12, 'USD')).toBe('$12.00')
    expect(format.list(['a', 'b'])).toBe('a and b')
    expect(format.percent(0.42)).toBe('42%')
    expect(format.plural(1)).toBe('one')
    expect(format.relativeTime(1, 'day')).toBe('in 1 day')
    expect(format.displayName('DE', { type: 'region' })).toBe('Germany')
    expect(format.compare('a', 'b')).toBeLessThan(0)
    expect(format.dateTime(0, { year: 'numeric' })).toBe('1970')
    instance.setTimeZone('America/Los_Angeles')
    expect(format.dateTime(0, { year: 'numeric' })).toBe('1969')
    await instance.setLocale('de')
    expect(format.number(1.5)).toBe('1,5')
    vi.advanceTimersByTime(100)
    expect(read()).toBe(Date.now())
    stop()
    const last = read()
    vi.advanceTimersByTime(500)
    expect(read()).toBe(last)
  } finally {
    vi.useRealTimers()
  }
})
