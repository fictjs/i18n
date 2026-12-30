import { expect, it, vi } from 'vitest'
import { join } from 'node:path'
import { runCli } from '../packages/tools/src/commands'
import { fixture } from './fixture'
it('turns bad flags and initialization conflicts into structured errors', async () => {
  const { root, put } = await fixture()
  const io = { log: vi.fn(), error: vi.fn() }
  expect(await runCli(['--help'], io)).toBe(0)
  expect(io.log).toHaveBeenLastCalledWith(expect.stringContaining('watch'))
  expect(await runCli(['bad-command'], io)).toBe(1)
  expect(io.error).toHaveBeenLastCalledWith(expect.stringContaining('Unknown command'))
  expect(await runCli(['init', '--root', root, '--json'], io)).toBe(1)
  expect(JSON.parse(io.log.mock.lastCall![0]).errors).toBe(1)
  const empty = join(root, 'new')
  expect(await runCli(['init', '--root', empty], io)).toBe(0)
  await put('separate/fict-i18n.config.mjs', 'export default {}')
  expect(await runCli(['init', '--root', join(root, 'separate')], io)).toBe(1)
})
it('keeps strict builds side-effect free when warnings are present', async () => {
  const { root, put, config } = await fixture()
  const io = { log: vi.fn(), error: vi.fn() }
  const run = (...args: string[]) =>
    runCli([...args, '--root', root, '--config', 'settings.mjs'], io)
  await put('settings.mjs', 'export default ' + JSON.stringify(config))
  expect(await run('compile', '--strict', '--json')).toBe(1)
  expect(JSON.parse(io.log.mock.lastCall![0])).toMatchObject({ written: 0, warnings: 2 })
  expect(await run('extract')).toBe(0)
  expect(JSON.parse(io.log.mock.lastCall![0]).catalogs.common.hello.args.name).toBe('string')
  expect(await run('pseudo', '--locale', 'ar-XB')).toBe(0)
  expect(JSON.parse(io.log.mock.lastCall![0]).common.hello).toContain('{name}')
  expect(await run('pseudo', '--locale', 'xx')).toBe(1)
  expect(await run('typegen')).toBe(0)
  expect(await run('check')).toBe(0)
  expect(io.error).toHaveBeenCalledWith(expect.stringContaining('unused-key'))
})
