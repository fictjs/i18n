import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { readFile } from 'node:fs/promises'
import { it, expect } from 'vitest'
import { fixture } from './fixture'

it('runs the built executable through init, checks, extraction, typegen, pseudo and static builds', async () => {
  const { root, put } = await fixture()
  const app = join(root, 'app')
  const cli = (...args: string[]) => {
    const result = spawnSync(
      process.execPath,
      [resolve('packages/tools/bin/fict-i18n.mjs'), ...args, '--root', app, '--json'],
      { encoding: 'utf8' },
    )
    expect(result.error).toBeUndefined()
    expect(result.stdout, result.stderr).toBeTruthy()
    return { status: result.status, data: JSON.parse(result.stdout) }
  }
  expect(cli('init').status).toBe(0)
  expect(cli('init').status).toBe(1)
  await put(
    'app/src/page.ts',
    `import { useTranslations } from '@fictjs/i18n'
    const t=useTranslations()
    t('welcome',{name:'Sam'})`,
  )
  expect(cli('check')).toMatchObject({
    status: 0,
    data: { messages: 2, warnings: 1, references: 1 },
  })
  expect(cli('check', '--strict').status).toBe(1)
  expect(cli('extract').data.catalogs.common.items.args).toEqual({ count: 'number' })
  expect(cli('pseudo', '--locale', 'ar-XB').data.common.welcome).toContain('{name}')
  expect(cli('typegen').data.written).toBeGreaterThan(0)
  const js = join(app, 'src/i18n.generated/catalogs.js')
  await expect(readFile(js)).rejects.toMatchObject({ code: 'ENOENT' })
  expect(cli('compile', '--locale', 'zh-CN').status).toBe(0)
  expect(await readFile(js, 'utf8')).toContain('欢迎')
  await put('app/locales/zh-CN/common.json', { welcome: '{unexpected}' })
  expect(cli('compile')).toMatchObject({ status: 1, data: { written: 0 } })
  expect(await readFile(js, 'utf8')).toContain('欢迎')
}, 20000)
