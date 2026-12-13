import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { publicBrief } from './brief.mjs'
import { readWeekly } from './weekly.mjs'
import { createSnapshot } from './scanner.mjs'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const dist = path.join(root, 'dist')
const host = '127.0.0.1'
const port = Number(process.env.WORK_PANTRY_PORT || process.env.KEEPSTATE_PORT || 4174)
const mime = new Map([['.html', 'text/html; charset=utf-8'], ['.js', 'text/javascript; charset=utf-8'], ['.css', 'text/css; charset=utf-8'], ['.json', 'application/json; charset=utf-8'], ['.svg', 'image/svg+xml'], ['.png', 'image/png']])
let cached = null
let cachedAt = 0

async function snapshot(force = false) {
  if (!force && cached && Date.now() - cachedAt < 30_000) return cached
  cached = await createSnapshot()
  cachedAt = Date.now()
  return cached
}

function json(response, status, payload) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
  response.end(JSON.stringify(payload))
}

async function staticFile(response, urlPath) {
  const requested = urlPath === '/' ? 'index.html' : urlPath.replace(/^\//, '')
  const target = path.resolve(dist, requested)
  if (!target.startsWith(`${dist}${path.sep}`) && target !== path.join(dist, 'index.html')) return false
  try {
    const info = await stat(target)
    if (!info.isFile()) return false
    response.writeHead(200, { 'content-type': mime.get(path.extname(target)) || 'application/octet-stream', 'x-content-type-options': 'nosniff' })
    response.end(await readFile(target))
    return true
  } catch { return false }
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url || '/', `http://${host}:${port}`)
  if (request.headers.host !== host+':'+port && request.headers.host !== 'localhost:'+port) return json(response,403,{error:'仅限本机'})
  if (request.method !== 'GET' && request.method !== 'HEAD') return json(response,405,{error:'只读'})
  if (url.pathname === '/api/weekly') return json(response,200,await readWeekly())
  if (url.pathname === '/api/brief') {
    try {
      response.setHeader('content-disposition','attachment; filename="work-pantry-brief.json"')
      return json(response,200,publicBrief(await snapshot(),await readWeekly()))
    } catch { return json(response,500,{error:'扫描失败'}) }
  }
  if (url.pathname === '/api/health') return json(response, 200, { ok: true, mode: 'local-read-only', version: '0.3.0' })
  if (url.pathname === '/api/snapshot') {
    try { return json(response, 200, await snapshot(url.searchParams.get('refresh') === '1')) }
    catch (error) { return json(response, 500, { error: error instanceof Error ? error.message : 'scan failed' }) }
  }
  if (await staticFile(response, url.pathname)) return
  try {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    response.end(await readFile(path.join(dist, 'index.html')))
  } catch {
    json(response, 404, { error: 'Work Pantry frontend is not built. Run npm run build.' })
  }
})

server.listen(port, host, () => {
  console.log(`Work Pantry local read-only scanner: http://${host}:${port}`)
})
