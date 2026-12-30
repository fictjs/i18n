import { expect, it, onTestFinished, vi } from 'vitest'
import { watchProject, type BuildResult } from '../packages/tools/src'
import { fixture } from './fixture'

it('watches real edits and newly added files, keeps the last good output, and shuts down', async () => {
  const { root, config, put } = await fixture()
  const results: (BuildResult | Error)[] = []
  const close = await watchProject({ root, config }, (update) => results.push(update))
  onTestFinished(close)
  expect(results.at(-1)).toMatchObject({ ok: true })
  await put('locales/en/nav.json', '{')
  await vi.waitFor(() => expect(results.at(-1)).toMatchObject({ ok: false, written: [] }), {
    timeout: 4000,
  })
  await put('locales/en/nav.json', { home: 'Start' })
  await vi.waitFor(() => expect(results.at(-1)).toMatchObject({ ok: true }), { timeout: 4000 })
  await put('src/new.ts', "import {useTranslations} from '@fictjs/i18n'; useTranslations()('new')")
  await vi.waitFor(() => expect(results.at(-1)).toMatchObject({ ok: false }), { timeout: 4000 })
  expect(results.some((result) => result instanceof Error)).toBe(false)
  expect(results.length).toBeLessThan(9)
}, 15000)
