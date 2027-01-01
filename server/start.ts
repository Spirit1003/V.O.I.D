import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import { pathIn, serveApi } from './node-adapter.ts'

if (existsSync('.env')) process.loadEnvFile('.env')

const root = path.resolve(process.env.DIST || 'dist')
const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 5173)
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.wasm': 'application/wasm', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
}

if (!existsSync(path.join(root, 'index.html'))) {
  console.error('No build found. Run "npm run build" first.')
  process.exit(1)
}

createServer((req, res) => {
  if (req.url?.startsWith('/api/')) {
    serveApi(req, res).catch((error) => {
      console.error(error)
      if (!res.headersSent) res.writeHead(500)
      res.end()
    })
    return
  }
  const asked = pathIn(req.url)
  if (asked === null) return void res.writeHead(400).end()
  const wanted = path.normalize(path.join(root, asked))
  const inside = wanted.startsWith(root + path.sep) && existsSync(wanted) && statSync(wanted).isFile()
  const file = inside ? wanted : path.join(root, 'index.html')
  const immutable = file.includes(`${path.sep}assets${path.sep}`)
  res.writeHead(200, {
    'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
    'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
  })
  createReadStream(file).pipe(res)
}).listen(port, host, () => console.log(`V.O.I.D is running at http://localhost:${port}`))
