import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Default tests exercise the distributed entry points. Instrument sources for coverage.
  resolve: {
    alias: process.argv.includes('--coverage')
      ? [
          { find: /^@fictjs\/i18n$/, replacement: resolve('packages/i18n/src/index.ts') },
          { find: /^@fictjs\/i18n\/(.+)$/, replacement: resolve('packages/i18n/src/$1.ts') },
          { find: /^@fictjs\/i18n-tools$/, replacement: resolve('packages/tools/src/index.ts') },
        ]
      : [],
  },
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts'],
      reporter: ['text', 'html'],
      thresholds: {
        statements: 92,
        lines: 94,
        branches: 86,
        functions: 93,
        'packages/i18n/src/**': {
          statements: 94,
          lines: 96,
          branches: 88,
          functions: 95,
        },
      },
    },
  },
})
