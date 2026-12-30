import { defineConfig } from '@fictjs/i18n-tools'
export default defineConfig({
  sourceLocale: 'en',
  locales: ['en', 'zh-CN', 'ar'],
  compiler: { treeShaking: true },
  bundles: { store: ['common', 'cart'] },
})
