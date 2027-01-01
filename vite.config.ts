import react from '@vitejs/plugin-react'
import { cpSync, existsSync } from 'node:fs'
import path from 'node:path'
import { defineConfig, loadEnv, type Plugin } from 'vite'

/** Serves the API from the dev server, so development is one process on one port. */
const api = (): Plugin => ({
  name: 'void-api',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (!req.url?.startsWith('/api/')) return next()
      server.ssrLoadModule('/server/node-adapter.ts').then((m) => m.serveApi(req, res)).catch(next)
    })
  },
})

/** Keeps MediaPipe's runtime local, so recognition works without a CDN. */
const mediapipe = (): Plugin => ({
  name: 'void-mediapipe',
  buildStart() {
    const to = 'public/mediapipe'
    if (['vision_wasm_internal.wasm', 'vision_wasm_module_internal.wasm'].every((f) => existsSync(`${to}/${f}`))) return
    // One build for the page and one for the worker, because neither can load the other's.
    cpSync('node_modules/@mediapipe/tasks-vision/wasm', to, { recursive: true, filter: (f) => !/nosimd/.test(path.basename(f)) })
  },
})

export default defineConfig(({ mode }) => {
  Object.assign(process.env, { ...loadEnv(mode, process.cwd(), ['GEMINI_', 'ANTHROPIC_', 'CLAUDE_', 'VISION_']), ...process.env })
  return {
    // GitHub Pages serves a project from a folder with its name.
    base: mode === 'pages' ? `${process.env.PAGES_BASE ?? '/V.O.I.D'}/` : '/',
    plugins: [react(), api(), mediapipe()],
    server: { port: Number(process.env.PORT || 5173) },
    worker: { format: 'es' },
    build: { target: 'es2023', chunkSizeWarningLimit: 700 },
    test: { include: ['tests/**/*.test.ts'] },
  } as any
})
