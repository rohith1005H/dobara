import { defineConfig } from 'vitest/config'

// Tests share one Postgres database (docker compose), so files run one at a time.
export default defineConfig({
  test: {
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://ndr:ndr@localhost:5433/ndr_test',
      EVAL_HOOKS: '1',
      ADMIN_PASSWORD: 'test-password',
      TMS_API_KEY: 'test-pilot-key',
      ANTHROPIC_API_KEY: '',
    },
    fileParallelism: false,
  },
})
