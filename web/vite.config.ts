import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// `npm run dev` serves the app on :5173 and forwards /api to the ASP.NET Core API on :5080.
// `npm run build` writes the app into the API's wwwroot, so the API serves everything on :5080.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:5080' },
  },
  build: {
    outDir: '../server/BeurIPS.Api/wwwroot',
    emptyOutDir: true,
  },
})
