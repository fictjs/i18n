import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { onTestFinished } from 'vitest'
import type { Config } from '../packages/tools/src'

export async function fixture() {
  const base = resolve('.cache')
  await mkdir(base, { recursive: true })
  const root = await mkdtemp(join(base, 'fict-i18n-'))
  onTestFinished(() => rm(root, { force: true, recursive: true }))
  async function put(file: string, data: unknown) {
    const path = join(root, file)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, typeof data === 'string' ? data : JSON.stringify(data))
    return path
  }
  const config: Config = {
    sourceLocale: 'en',
    locales: ['en', 'fr'],
    bundles: { main: ['common', 'nav'] },
  }
  await put('locales/en/common.json', {
    hello: 'Hello {name}',
    more: 'Only in English',
    unused: 'Never used',
  })
  await put('locales/fr/common.json', { hello: 'Bonjour {name}', more: 'Encore', unused: 'Jamais' })
  await put('locales/en/nav.json', { home: 'Home' })
  await put('locales/fr/nav.json', { home: 'Accueil' })
  await put(
    'src/page.ts',
    `import { useI18n } from '@fictjs/i18n'
  const { t } = useI18n()
  t('hello', {name:'Lin'})
  useI18n('nav').t('home')
  `,
  )
  return { root, put, config }
}
