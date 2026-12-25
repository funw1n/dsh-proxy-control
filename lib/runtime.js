/**
 * Runtime network proxy controller for DeepSeek Harness.
 *
 * The host already installs one transport policy at boot from the launch
 * environment. `installProxyFromEnvironment` may be layered: installing a
 * second policy replaces undici's global dispatcher, and disposing it restores
 * the outer one. This runtime uses that layering to switch between:
 *
 *   direct  - no proxy for this process
 *   env     - the policy installed by the launcher (HTTP(S)_PROXY / ALL_PROXY)
 *   custom  - one explicit http:// or https:// proxy
 *
 * It also watches the configured proxy's TCP endpoint. When the proxy is down
 * and `autoFallback` is on, traffic is moved to a direct dispatcher; when the
 * port returns, the configured proxy is restored.
 */

import net from 'node:net'

/** URL used only to ask the installed dispatcher how it would route a request. */
export const ROUTE_PROBE_URL = 'https://api.deepseek.com/anthropic'

/** Endpoints used by the explicit connectivity test. Any HTTP response counts as reachable. */
export const TEST_TARGETS = [
  { id: 'deepseek', label: 'DeepSeek API', url: 'https://api.deepseek.com/anthropic' },
  { id: 'aliyun', label: '阿里云百炼', url: 'https://token-plan.cn-beijing.maas.aliyuncs.com/apps/anthropic' },
]

const DEFAULT_CHECK_INTERVAL_MS = 3000
const DEFAULT_CHECK_TIMEOUT_MS = 1200
const DEFAULT_TEST_TIMEOUT_MS = 6500

/** Names that make a spawned child use the proxy policy, including Node's env-proxy switch. */
export const PROC_ENV_PROXY_NAMES = [
  'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY',
  'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy',
  'NODE_USE_ENV_PROXY',
]

/**
 * Build the minimal EnvLookup shape required by dsh-http-proxy's resolver.
 * @param {Record<string, string>} values variable name to value.
 * @returns {{get(name: string): {value: string} | undefined}} lookup object.
 */
export function lookupFrom(values) {
  return {
    get(name) {
      const value = values[name]
      return value === undefined || value === '' ? undefined : { value }
    },
  }
}

/**
 * Remove credentials from a proxy URL before showing it in the UI or logs.
 * @param {string | undefined | null} value raw proxy URL.
 * @returns {string | null} a display-safe URL, or null when absent.
 */
export function redactProxy(value) {
  if (typeof value !== 'string' || value.trim() === '') return null
  try {
    const url = new URL(value)
    if (url.username !== '' || url.password !== '') {
      url.username = url.username === '' ? '' : '***'
      url.password = url.password === '' ? '' : '***'
    }
    return url.href.replace(/\/$/, '')
  } catch {
    return value.replace(/\/\/[^/@]*@/, '//***@')
  }
}

/**
 * Validate a user-supplied proxy URL. Only HTTP(S) proxy URLs are supported by
 * dsh-http-proxy; SOCKS/PAC are rejected explicitly rather than silently ignored.
 * @param {unknown} raw user input.
 * @returns {{ok: true, url: string, host: string, port: number} | {ok: false, message: string}} validation result.
 */
export function validateCustomProxy(raw) {
  const value = typeof raw === 'string' ? raw.trim() : ''
  if (value === '') {
    return { ok: false, message: '请填写代理地址，例如 http://127.0.0.1:7877' }
  }
  let url
  try {
    url = new URL(value)
  } catch {
    return { ok: false, message: '代理地址格式无效，例如应为 http://127.0.0.1:7877' }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, message: '仅支持 http:// 或 https:// 代理（不支持 SOCKS、PAC 或系统代理探测）' }
  }
  if (url.hostname === '') {
    return { ok: false, message: '代理地址缺少主机名' }
  }
  const port = url.port === '' ? (url.protocol === 'https:' ? 443 : 80) : Number(url.port)
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    return { ok: false, message: '代理端口无效' }
  }
  return {
    ok: true,
    url: value,
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port,
  }
}

/**
 * TCP-connect to a proxy endpoint, bypassing every proxy dispatcher.
 * @param {string} proxyUrl proxy URL to probe.
 * @param {number} timeoutMs connect timeout.
 * @returns {Promise<boolean>} true when a TCP connection was established.
 */
export function tcpReachable(proxyUrl, timeoutMs = DEFAULT_CHECK_TIMEOUT_MS) {
  return new Promise((resolve) => {
    let parsed
    try {
      parsed = new URL(proxyUrl)
    } catch {
      resolve(false)
      return
    }
    const host = parsed.hostname.replace(/^\[|\]$/g, '')
    const port = parsed.port === '' ? (parsed.protocol === 'https:' ? 443 : 80) : Number(parsed.port)
    if (!host || !Number.isInteger(port) || port <= 0 || port > 65535) {
      resolve(false)
      return
    }
    let settled = false
    const socket = net.connect({ host, port })
    const finish = (ok) => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(ok)
    }
    socket.setTimeout(timeoutMs, () => finish(false))
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
  })
}

function errorText(error) {
  if (!error) return '未知错误'
  if (error.name === 'AbortError' || error.name === 'TimeoutError') return '请求超时'
  const code = error.cause && error.cause.code ? error.cause.code : error.code
  return code ? String(code) : `${error.name || 'Error'}: ${error.message || String(error)}`
}

/**
 * Serialized proxy policy manager.
 */
export class ProxyRuntime {
  /**
   * @param {object} deps dependencies, injected so the runtime is unit-testable.
   * @param {(env: {get(name: string): {value: string} | undefined}, report: (message: string) => void) => Promise<() => Promise<void>>} deps.install
   * @param {(url: URL) => {proxied: boolean, proxy?: string}} deps.routeFor
   * @param {(level: string, message: string) => void} [deps.log]
   * @param {() => {mode: string, proxyUrl: string, noProxy: string, autoFallback: boolean}} deps.readConfig
   * @param {typeof fetch} [deps.fetchImpl]
   * @param {number} [deps.checkIntervalMs]
   * @param {number} [deps.checkTimeoutMs]
   * @param {number} [deps.testTimeoutMs]
   */
  constructor(deps) {
    this.install = deps.install
    this.routeFor = deps.routeFor
    this.log = deps.log || (() => {})
    this.readConfigRaw = deps.readConfig
    this.fetchImpl = deps.fetchImpl || globalThis.fetch.bind(globalThis)
    this.checkIntervalMs = deps.checkIntervalMs ?? DEFAULT_CHECK_INTERVAL_MS
    this.checkTimeoutMs = deps.checkTimeoutMs ?? DEFAULT_CHECK_TIMEOUT_MS
    this.testTimeoutMs = deps.testTimeoutMs ?? DEFAULT_TEST_TIMEOUT_MS

    this.queue = Promise.resolve()
    this.timer = undefined
    this.closed = false
    this.disposePromise = undefined

    this.nestedDispose = undefined
    this.nestedKey = null
    this.target = 'env'
    this.current = undefined
    this.fallback = false
    this.proxyAlive = null
    this.error = null
    this.lastCheckAt = null
    this.lastTest = null

    // Captured before this plugin ever layers a policy: the launcher's policy.
    let baseline = { proxied: false }
    try {
      baseline = this.routeFor(new URL(ROUTE_PROBE_URL))
    } catch (error) {
      this.log('warn', `dsh-proxy-control: could not read launch proxy policy: ${errorText(error)}`)
    }
    this.baselineProxy = baseline.proxied && typeof baseline.proxy === 'string' ? baseline.proxy : undefined
  }

  /** Run tasks one at a time so install/dispose never interleave. */
  enqueue(task) {
    const run = this.queue.then(() => task())
    this.queue = run.then(() => {}, () => {})
    return run
  }

  readConfigSafely() {
    let raw
    try {
      raw = this.readConfigRaw() || {}
    } catch {
      raw = {}
    }
    const mode = raw.mode === 'env' || raw.mode === 'custom' || raw.mode === 'direct' ? raw.mode : 'direct'
    return {
      mode,
      proxyUrl: typeof raw.proxyUrl === 'string' ? raw.proxyUrl.trim() : '',
      noProxy: typeof raw.noProxy === 'string' ? raw.noProxy.trim() : '',
      autoFallback: raw.autoFallback !== false,
    }
  }

  /** The proxy the desired configuration would use, if any. */
  desiredProxy(cfg) {
    if (cfg.mode === 'env') return { proxy: this.baselineProxy, error: null }
    if (cfg.mode === 'custom') {
      const validation = validateCustomProxy(cfg.proxyUrl)
      if (!validation.ok) return { proxy: undefined, error: validation.message }
      return { proxy: validation.url, error: null }
    }
    return { proxy: undefined, error: null }
  }

  async removeNested() {
    if (this.nestedDispose === undefined) return
    const dispose = this.nestedDispose
    this.nestedDispose = undefined
    this.nestedKey = null
    try {
      await dispose()
    } catch (error) {
      this.log('warn', `dsh-proxy-control: restoring previous proxy policy failed: ${errorText(error)}`)
    }
  }

  async applyNested(key, envValues, clearForChildren) {
    if ((this.nestedKey ?? null) === key) return
    await this.removeNested()
    if (key === null) return
    const diagnostics = []
    try {
      const dispose = await this.install(lookupFrom(envValues), (message) => {
        diagnostics.push(message)
        this.log('warn', `dsh-proxy-control: ${message}`)
      })
      this.nestedDispose = dispose
      this.nestedKey = key
    } catch (error) {
      this.error = `应用代理策略失败：${errorText(error)}`
      this.log('error', `dsh-proxy-control: ${this.error}`)
      return
    }
    if (diagnostics.length > 0) {
      this.error = diagnostics.join('；')
    }
    if (clearForChildren) {
      // With a direct nested policy over a proxied launch environment the
      // library restores the inherited variables. Clear them here so tools
      // spawned by the harness also stop using the dead proxy.
      for (const name of PROC_ENV_PROXY_NAMES) Reflect.deleteProperty(process.env, name)
    }
  }

  async reconcile() {
    if (this.closed) return
    const cfg = this.readConfigSafely()
    this.current = cfg
    this.error = null

    const desired = this.desiredProxy(cfg)
    this.proxyAlive = desired.proxy ? await tcpReachable(desired.proxy, this.checkTimeoutMs) : null
    this.lastCheckAt = new Date().toISOString()

    let target
    this.fallback = false
    if (cfg.mode === 'direct') {
      target = 'direct'
    } else if (desired.error) {
      // A misconfigured custom proxy must never silently inherit the launch
      // environment proxy. Keep this process direct until the config is fixed.
      target = 'direct'
      this.fallback = true
      this.error = desired.error
    } else if (desired.proxy && cfg.autoFallback && this.proxyAlive === false) {
      target = 'direct'
      this.fallback = true
    } else if (cfg.mode === 'env') {
      target = 'env'
    } else {
      target = 'custom'
    }

    if (target === 'env') {
      await this.applyNested(null, {}, false)
      this.target = 'env'
    } else if (target === 'direct') {
      if (this.baselineProxy !== undefined) {
        await this.applyNested('direct', {}, true)
      } else {
        await this.applyNested(null, {}, true)
      }
      this.target = 'direct'
    } else {
      const envValues = {
        HTTP_PROXY: desired.proxy,
        HTTPS_PROXY: desired.proxy,
        ...(cfg.noProxy === '' ? {} : { NO_PROXY: cfg.noProxy }),
      }
      await this.applyNested(`custom|${desired.proxy}|${cfg.noProxy}`, envValues, false)
      this.target = 'custom'
    }
  }

  /** Start the initial policy and the health monitor. */
  async start() {
    try {
      await this.enqueue(() => this.reconcile())
    } catch (error) {
      this.error = `初始化代理失败：${errorText(error)}`
      this.log('error', `dsh-proxy-control: ${this.error}`)
    }
    if (this.closed) return
    this.timer = setInterval(() => {
      if (this.closed) return
      void this.enqueue(async () => {
        if (this.closed) return
        const cfg = this.current || this.readConfigSafely()
        const desired = this.desiredProxy(cfg)
        if (!desired.proxy) return
        const alive = await tcpReachable(desired.proxy, this.checkTimeoutMs)
        if (alive === this.proxyAlive) return
        this.proxyAlive = alive
        this.lastCheckAt = new Date().toISOString()
        await this.reconcile()
      }).catch((error) => {
        this.log('warn', `dsh-proxy-control: health check failed: ${errorText(error)}`)
      })
    }, this.checkIntervalMs)
    if (typeof this.timer.unref === 'function') this.timer.unref()
  }

  /** Re-read volatile config immediately. */
  refresh() {
    return this.enqueue(() => this.reconcile())
  }

  /** Snapshot for the settings page. Never includes proxy credentials. */
  status() {
    const cfg = this.current || this.readConfigSafely()
    let route = { proxied: false }
    try {
      route = this.routeFor(new URL(ROUTE_PROBE_URL))
    } catch {
      route = { proxied: false }
    }
    return {
      requestedMode: cfg.mode,
      activeMode: this.target === 'direct' ? (this.fallback ? 'fallback' : 'direct') : this.target,
      activeRoute: {
        proxied: Boolean(route.proxied),
        proxy: route.proxied && typeof route.proxy === 'string' ? redactProxy(route.proxy) : null,
      },
      launchProxy: this.baselineProxy ? redactProxy(this.baselineProxy) : null,
      fallback: this.fallback,
      proxyAlive: this.proxyAlive,
      autoFallback: cfg.autoFallback,
      error: this.error,
      lastCheckAt: this.lastCheckAt,
      lastTest: this.lastTest,
      checkIntervalMs: this.checkIntervalMs,
    }
  }

  /**
   * Send bounded HEAD requests to the configured model endpoints through the
   * currently active dispatcher. Any HTTP status proves the transport worked.
   */
  async runTest() {
    return this.enqueue(async () => {
      const startedAt = Date.now()
      let route = { proxied: false }
      try {
        route = this.routeFor(new URL(ROUTE_PROBE_URL))
      } catch {
        route = { proxied: false }
      }
      const results = []
      for (const target of TEST_TARGETS) {
        const started = Date.now()
        let reachable = false
        let httpStatus = null
        let error = null
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), this.testTimeoutMs)
        try {
          const response = await this.fetchImpl(target.url, {
            method: 'HEAD',
            redirect: 'manual',
            signal: controller.signal,
          })
          reachable = true
          httpStatus = response.status
          try {
            if (response.body) await response.body.cancel()
          } catch {}
        } catch (caught) {
          error = errorText(caught)
        } finally {
          clearTimeout(timer)
        }
        results.push({
          id: target.id,
          label: target.label,
          url: target.url,
          reachable,
          httpStatus,
          durationMs: Date.now() - started,
          error,
        })
      }
      this.lastTest = {
        at: new Date().toISOString(),
        durationMs: Date.now() - startedAt,
        route: {
          proxied: Boolean(route.proxied),
          proxy: route.proxied && typeof route.proxy === 'string' ? redactProxy(route.proxy) : null,
        },
        results,
      }
      return this.lastTest
    })
  }

  /** Stop monitoring and restore the launcher's policy. */
  dispose() {
    if (this.disposePromise) return this.disposePromise
    this.closed = true
    if (this.timer !== undefined) {
      clearInterval(this.timer)
      this.timer = undefined
    }
    this.disposePromise = this.enqueue(() => this.removeNested())
    return this.disposePromise
  }
}
