import { defineConfig } from 'vite'
import { mockApi } from './mock/server.ts'

// `npm run dev` proxies /api to the backend on :3000.
// `npm run dev:mock` answers /api from mock/server.ts instead. The mock only runs
// inside the dev server (Node), so it can never end up in the production bundle.
export default defineConfig({
  plugins: process.env.MOCK ? [mockApi()] : [],
  server: {
    proxy: process.env.MOCK ? undefined : { '/api': 'http://localhost:3000' },
  },
})
