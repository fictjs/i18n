import { defineConfig } from 'vite'
import fict from '@fictjs/vite-plugin'
import i18n from '@fictjs/i18n-tools/vite'

export default defineConfig(({ mode }) => ({
  plugins: [
    i18n(
      mode === 'static'
        ? { compiler: { mode: 'static', locale: process.env.LOCALE ?? 'zh-CN' } }
        : {},
    ),
    fict({ strictGuarantee: true }),
  ],
  build: { outDir: mode === 'static' ? 'dist/static' : 'dist/app' },
}))
