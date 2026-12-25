/**
 * dsh-proxy-control host plugin.
 *
 * Adds a runtime-configurable outbound proxy policy to a DSH profile and a
 * loopback-only owner API used by the bundled settings panel. Configuration is
 * declared as volatile so edits made in the UI are persisted by DSH's own
 * config editor and hot-applied through `loader/volatile-update`.
 */

import { existsSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

import { ProxyRuntime } from './runtime.js'

/**
 * Locate the `@deepseek-ai` package scope that belongs to the running DSH
 * installation.
 *
 * `DSH_INSTALL_DIR` is available to DSH tool children, but the desktop host
 * itself does not set it. The host does, however, execute its entry from
 * `...\resources\app\dsh\node_modules\...` and passes the `...\app\dsh`
 * directory in `process.argv`; `process.execPath` also points at the desktop
 * executable. Try all of these so the plugin loads both under the desktop host
 * and under a CLI started with or without the variable.
 * @returns {string[]} candidate scope directories, in priority order.
 */
function officialScopeCandidates() {
  const seen = new Set()
  const add = (directory) => {
    if (typeof directory !== 'string' || directory === '') return
    const normalized = directory.replace(/[\\/]+$/, '')
    const key = process.platform === 'win32' ? normalized.toLowerCase() : normalized
    if (seen.has(key)) return
    seen.add(key)
    candidates.push(normalized)
  }
  const candidates = []

  // CLI/test surface (and tool children): points at .../@deepseek-ai/dsh.
  if (process.env.DSH_INSTALL_DIR) add(dirname(process.env.DSH_INSTALL_DIR))

  // Desktop host sets DSH_PRIMARY_RUNTIME to .../resources/runtime/primary-runtime.
  if (process.env.DSH_PRIMARY_RUNTIME) {
    const resources = dirname(dirname(process.env.DSH_PRIMARY_RUNTIME))
    add(join(resources, 'app', 'dsh', 'node_modules', '@deepseek-ai'))
  }
  if (process.resourcesPath) add(join(process.resourcesPath, 'app', 'dsh', 'node_modules', '@deepseek-ai'))

  // Electron executable: <install>/DeepSeek Harness.exe -> <install>/resources/app/dsh.
  add(join(dirname(process.execPath), 'resources', 'app', 'dsh', 'node_modules', '@deepseek-ai'))

  // The desktop host is launched as <app>/dsh/node_modules/@deepseek-ai/.../lib/index.js
  // with <app>/dsh and the profile directory as positional arguments.
  const marker = `${sep}node_modules${sep}`
  for (const arg of process.argv) {
    if (typeof arg !== 'string' || arg === '') continue
    let fromIndex = 0
    let found = -1
    // A single argv entry normally has at most one node_modules segment; the loop
    // keeps the last one if a nested path ever contains another.
    for (;;) {
      const index = arg.indexOf(marker, fromIndex)
      if (index === -1) break
      found = index
      fromIndex = index + marker.length
    }
    if (found !== -1) {
      const dshRoot = arg.slice(0, found)
      const scope = join(dshRoot, 'node_modules', '@deepseek-ai')
      if (existsSync(join(scope, 'dsh-http-proxy', 'lib', 'index.js'))) add(scope)
    }
    if (existsSync(join(arg, 'node_modules', '@deepseek-ai', 'dsh-http-proxy', 'lib', 'index.js'))) {
      add(join(arg, 'node_modules', '@deepseek-ai'))
    }
  }
  return candidates
}

function resolveOfficialScope() {
  const candidates = officialScopeCandidates()
  for (const scope of candidates) {
    if (existsSync(join(scope, 'schemastery', 'lib', 'index.mjs'))
      && existsSync(join(scope, 'dsh-http-proxy', 'lib', 'index.js'))) return scope
  }
  throw new Error(
    'dsh-proxy-control: cannot locate the DSH runtime packages (schemastery, dsh-http-proxy). '
    + `Installation directories tried: ${candidates.length > 0 ? candidates.join('; ') : '(none)'}`,
  )
}

const OFFICIAL_SCOPE = resolveOfficialScope()
const { default: Schema } = await import(pathToFileURL(join(OFFICIAL_SCOPE, 'schemastery', 'lib', 'index.mjs')).href)
const { installProxyFromEnvironment, proxyRouteFor } = await import(
  pathToFileURL(join(OFFICIAL_SCOPE, 'dsh-http-proxy', 'lib', 'index.js')).href
)

export const name = 'proxy-control'

export const Config = Schema.object({
  mode: Schema.union(['direct', 'env', 'custom']).default('direct').volatile(),
  proxyUrl: Schema.string().default('').volatile(),
  noProxy: Schema.string().default('').volatile(),
  autoFallback: Schema.boolean().default(true).volatile(),
})

const API_PATH = '/proxy-control/api'
const MAX_BODY_BYTES = 16 * 1024

function sendJson(res, status, payload) {
  const text = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  })
  res.end(text)
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > MAX_BODY_BYTES) throw new Error('request body too large')
    chunks.push(buffer)
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  if (raw === '') return {}
  const value = JSON.parse(raw)
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('JSON object expected')
  return value
}

/**
 * Mount the runtime policy controller and, when the host has a web server,
 * its authenticated API route.
 * @param {import('@deepseek-ai/cordis').Context} ctx host plugin context.
 * @param {any} config volatile Config proxy set.
 */
export async function apply(ctx, config) {
  const log = (level, message) => {
    try {
      const logger = ctx.logger
      if (logger && typeof logger[level] === 'function') logger[level](message)
    } catch {}
  }

  const runtime = new ProxyRuntime({
    install: installProxyFromEnvironment,
    routeFor: proxyRouteFor,
    log,
    fetchImpl: (...args) => globalThis.fetch(...args),
    readConfig: () => ({
      mode: config.mode.get(),
      proxyUrl: config.proxyUrl.get(),
      noProxy: config.noProxy.get(),
      autoFallback: config.autoFallback.get(),
    }),
  })

  ctx.effect(() => () => runtime.dispose(), 'proxy-control: runtime policy')
  ctx.on('loader/volatile-update', () => {
    void runtime.refresh().catch((error) => {
      log('warn', `dsh-proxy-control: applying updated configuration failed: ${error && error.message ? error.message : String(error)}`)
    })
  })

  ctx.inject(['webServer'], (scope) => {
    scope.effect(() => scope.webServer.register({
      kind: 'exact',
      path: API_PATH,
      auth: 'required',
      handler: async (req, res, peer) => {
        if (!peer || peer.principal.kind !== 'owner') {
          sendJson(res, 403, { ok: false, error: 'owner access required' })
          return
        }
        try {
          if (req.method === 'GET') {
            sendJson(res, 200, { ok: true, status: runtime.status() })
            return
          }
          if (req.method !== 'POST') {
            res.setHeader('allow', 'GET, POST')
            sendJson(res, 405, { ok: false, error: 'GET or POST only' })
            return
          }
          const body = await readJsonBody(req)
          if (body.action === 'test') {
            const test = await runtime.runTest()
            sendJson(res, 200, { ok: true, test, status: runtime.status() })
            return
          }
          if (body.action === 'refresh') {
            await runtime.refresh()
            sendJson(res, 200, { ok: true, status: runtime.status() })
            return
          }
          sendJson(res, 400, { ok: false, error: 'unknown action' })
        } catch (error) {
          const message = error && error.message ? error.message : String(error)
          sendJson(res, 400, { ok: false, error: message })
        }
      },
    }), `proxy-control: ${API_PATH}`)
  })

  await runtime.start()
  log('info', `dsh-proxy-control: started (${runtime.status().summary || runtime.status().activeMode})`)
}
