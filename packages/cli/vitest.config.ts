import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  define: {
    __DIFF_COV_VERSION__: JSON.stringify('0.0.0-test'),
  },
  resolve: {
    alias: {
      '@diff-cov/core': fileURLToPath(new URL('../core/src/index.ts', import.meta.url)),
      '@diff-cov/eslint': fileURLToPath(new URL('../eslint/src/index.ts', import.meta.url)),
      '@diff-cov/oxlint': fileURLToPath(new URL('../oxlint/src/index.ts', import.meta.url)),
      '@diff-cov/stylelint': fileURLToPath(new URL('../stylelint/src/index.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
  },
})
