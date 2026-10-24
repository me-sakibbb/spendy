import base from '@spendy/config/eslint'
import nextVitals from 'eslint-config-next/core-web-vitals'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  ...nextVitals,
  // Last so typescript-eslint's parser wins over Next's for TS files
  ...base,
  globalIgnores(['.next/**', 'out/**', 'build/**', 'next-env.d.ts', '*.config.js']),
])
