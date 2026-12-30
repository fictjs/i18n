// @vitest-environment jsdom
import { it, expect } from 'vitest'
import { reactive } from 'fict/advanced'
import { jsx } from 'fict/jsx-runtime'
import { render, type FictNode } from 'fict'
import { createI18n, I18nProvider } from '@fictjs/i18n'
import { Trans } from '@fictjs/i18n/rich'
import { compileCatalog } from '@fictjs/i18n-tools'

it('keeps a keyed component in translated text, with no wrapper or HTML evaluation', async () => {
  const instance = createI18n({
    locale: 'en',
    messages: {
      en: compileCatalog({ read: '{name}, read <link>the terms</link>' }),
      zh: compileCatalog({ read: '<link>条款</link>，{name}' }),
    },
  })
  const host = document.createElement('div')
  document.body.append(host)
  const Link = (props: { children: FictNode }) =>
    jsx('a', {
      href: '/terms',
      // This fixture is plain JS. A compiled <a>{props.children}</a> emits the binding.
      children: reactive(() => props.children),
    })
  const stop = render(
    () =>
      jsx(I18nProvider, {
        value: instance,
        children: jsx(Trans, {
          id: 'read',
          values: { name: '<b>user</b>' },
          components: { link: Link },
        }),
      }),
    host,
  )
  try {
    const anchor = host.querySelector('a')!
    expect(host.textContent).toBe('<b>user</b>, read the terms')
    expect(host.querySelector('b')).toBeNull()
    anchor.focus()
    await instance.setLocale('zh')
    await Promise.resolve()
    expect(host.textContent).toBe('条款，<b>user</b>')
    expect(host.querySelector('a')).toBe(anchor)
    expect(document.activeElement).toBe(anchor)
  } finally {
    stop()
    host.remove()
  }
})
