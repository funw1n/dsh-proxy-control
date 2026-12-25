/**
 * Run with:
 *   node --test dsh-proxy-control/test/runtime.test.mjs
 * The environment must provide DSH_INSTALL_DIR (set by DSH for tool children)
 * or pass the path to the installed @deepseek-ai/dsh package as PROXY_TEST_DSH_DIR.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

import {
  PROC_ENV_PROXY_NAMES,
  ProxyRuntime,
  ROUTE_PROBE_URL,
  lookupFrom,
  redactProxy,
  validateCustomProxy,
} from '../lib/runtime.js'

const installDir = process.env.DSH_INSTALL_DIR
assert.ok(installDir, 'DSH_INSTALL_DIR must point at .../@deepseek-ai/dsh')
const official = await import(pathToFileURL(join(dirname(installDir), 'dsh-http-proxy', 'lib', 'index.js')).href)

function clearProxyEnv() {
  for (const name of PROC_ENV_PROXY_NAMES) Reflect.deleteProperty(process.env, name)
}

function listen(port = 0) {
  return new Promise((resolve, reject) => {
    const server = net.createServer((socket) => socket.end())
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve({ server, port: server.address().port }))
  })
}

function close(server) {
  return new Promise((resolve) => server.close(() => resolve()))
}

async function waitFor(predicate, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return true
    await new Promise(resolve => setTimeout(resolve, 30))
  }
  return predicate()
}

async function closedPort() {
  const { server, port } = await listen()
  await close(server)
  return port
}

const probe = new URL(ROUTE_PROBE_URL)

test('validates custom URLs and redacts credentials', () => {
  assert.equal(validateCustomProxy('http://127.0.0.1:7877').ok, true)
  assert.equal(validateCustomProxy('https://proxy.example:8443').port, 8443)
  assert.equal(validateCustomProxy('socks5://127.0.0.1:1080').ok, false)
  assert.equal(validateCustomProxy('').ok, false)
  assert.equal(validateCustomProxy('not a url').ok, false)
  assert.equal(redactProxy('http://user:secret@127.0.0.1:7877'), 'http://***:***@127.0.0.1:7877')
})

test('switches policies live over a proxied launch environment', async () => {
  const outer = await listen()
  const custom = await listen()
  const deadPort = await closedPort()
  const outerUrl = `http://127.0.0.1:${outer.port}`
  const customUrl = `http://127.0.0.1:${custom.port}`
  const deadUrl = `http://127.0.0.1:${deadPort}`

  clearProxyEnv()
  for (const name of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY']) process.env[name] = outerUrl
  process.env.NO_PROXY = 'localhost,127.0.0.1,::1'

  const disposeOuter = await official.installProxyFromEnvironment(
    lookupFrom({ HTTP_PROXY: outerUrl, HTTPS_PROXY: outerUrl, NO_PROXY: 'localhost,127.0.0.1,::1' }),
    () => {},
  )
  let runtime
  try {
    assert.equal(official.proxyRouteFor(probe).proxied, true)
    assert.equal(official.proxyRouteFor(probe).proxy, outerUrl)

    let config = { mode: 'direct', proxyUrl: customUrl, noProxy: '', autoFallback: true }
    runtime = new ProxyRuntime({
      install: official.installProxyFromEnvironment,
      routeFor: official.proxyRouteFor,
      readConfig: () => config,
      fetchImpl: async () => ({ status: 401, body: null }),
      checkTimeoutMs: 400,
      checkIntervalMs: 100,
    })

    // direct over a proxied launch environment: in-process route is direct,
    // and the proxy variables are cleared for spawned tools too.
    await runtime.start()
    assert.equal(runtime.status().activeMode, 'direct')
    assert.equal(official.proxyRouteFor(probe).proxied, false)
    assert.equal(process.env.HTTP_PROXY, undefined)
    assert.equal(process.env.HTTPS_PROXY, undefined)
    assert.deepEqual(official.proxyEnvironmentForChild(), {})

    // env: disposing the nested direct policy restores the launcher's proxy.
    config = { ...config, mode: 'env' }
    await runtime.refresh()
    assert.equal(runtime.status().activeMode, 'env')
    assert.equal(official.proxyRouteFor(probe).proxied, true)
    assert.equal(official.proxyRouteFor(probe).proxy, outerUrl)
    assert.equal(process.env.HTTP_PROXY, outerUrl)

    // custom: its own URL wins over the launch environment.
    config = { ...config, mode: 'custom', proxyUrl: customUrl }
    await runtime.refresh()
    assert.equal(runtime.status().activeMode, 'custom')
    assert.equal(runtime.status().activeRoute.proxy, customUrl)
    assert.equal(official.proxyRouteFor(probe).proxied, true)
    assert.equal(official.proxyRouteFor(probe).proxy, customUrl)
    assert.equal(process.env.HTTPS_PROXY, customUrl)

    // custom credentials never leak through status()
    config = { ...config, proxyUrl: `http://alice:topsecret@127.0.0.1:${custom.port}` }
    await runtime.refresh()
    const redacted = runtime.status().activeRoute.proxy
    assert.match(redacted, /\*\*\*/)
    assert.equal(redacted.includes('alice'), false)
    assert.equal(redacted.includes('topsecret'), false)

    // dead custom proxy with autoFallback: direct, marked as fallback.
    config = { ...config, proxyUrl: deadUrl, autoFallback: true }
    await runtime.refresh()
    assert.equal(runtime.status().activeMode, 'fallback')
    assert.equal(runtime.status().fallback, true)
    assert.equal(runtime.status().proxyAlive, false)
    assert.equal(official.proxyRouteFor(probe).proxied, false)
    assert.equal(process.env.HTTPS_PROXY, undefined)

    // dead custom proxy without autoFallback: keep the custom policy.
    config = { ...config, autoFallback: false }
    await runtime.refresh()
    assert.equal(runtime.status().activeMode, 'custom')
    assert.equal(runtime.status().fallback, false)
    assert.equal(runtime.status().proxyAlive, false)
    assert.equal(official.proxyRouteFor(probe).proxy, deadUrl)

    // returning to autoFallback immediately protects the process.
    config = { ...config, autoFallback: true }
    await runtime.refresh()
    assert.equal(runtime.status().activeMode, 'fallback')
    assert.equal(official.proxyRouteFor(probe).proxied, false)

    // invalid custom URL is rejected and never silently inherits env proxy.
    config = { ...config, proxyUrl: 'socks5://127.0.0.1:1080' }
    await runtime.refresh()
    assert.equal(runtime.status().activeMode, 'fallback')
    assert.match(runtime.status().error, /仅支持/)
    assert.equal(official.proxyRouteFor(probe).proxied, false)

    // explicit health-check action exercises the same dispatcher state.
    const result = await runtime.runTest()
    assert.equal(result.results.length, 2)
    assert.equal(result.results.every(row => row.reachable && row.httpStatus === 401), true)

    // direct again
    config = { ...config, mode: 'direct', proxyUrl: customUrl, autoFallback: true }
    await runtime.refresh()
    assert.equal(runtime.status().activeMode, 'direct')
    assert.equal(official.proxyRouteFor(probe).proxied, false)
    assert.equal(process.env.HTTPS_PROXY, undefined)
  } finally {
    if (runtime) await runtime.dispose()
    // disposing our nested policies restores the launcher's proxy
    assert.equal(official.proxyRouteFor(probe).proxied, true)
    assert.equal(official.proxyRouteFor(probe).proxy, outerUrl)
    await disposeOuter()
    clearProxyEnv()
    await close(outer.server)
    await close(custom.server)
  }
})

test('nested custom policy also reaches child processes when launched direct', async () => {
  const custom = await listen()
  const deadPort = await closedPort()
  const customUrl = `http://127.0.0.1:${custom.port}`
  const deadUrl = `http://127.0.0.1:${deadPort}`

  // Simulates the provided launcher: no proxy variables in the launch env.
  clearProxyEnv()
  const disposeOuter = await official.installProxyFromEnvironment(lookupFrom({}), () => {})
  let runtime
  try {
    assert.equal(official.proxyRouteFor(probe).proxied, false)
    let config = { mode: 'direct', proxyUrl: customUrl, noProxy: 'internal.test, .corp.example', autoFallback: true }
    runtime = new ProxyRuntime({
      install: official.installProxyFromEnvironment,
      routeFor: official.proxyRouteFor,
      readConfig: () => config,
      fetchImpl: async () => ({ status: 401, body: null }),
      checkTimeoutMs: 400,
    })
    await runtime.start()
    assert.equal(runtime.status().activeMode, 'direct')
    assert.equal(runtime.status().launchProxy, null)
    assert.deepEqual(official.proxyEnvironmentForChild(), {})

    config = { ...config, mode: 'custom' }
    await runtime.refresh()
    assert.equal(runtime.status().activeMode, 'custom')
    assert.equal(runtime.status().activeRoute.proxy, customUrl)
    assert.equal(official.proxyRouteFor(probe).proxy, customUrl)
    assert.equal(process.env.HTTPS_PROXY, customUrl)
    const child = official.proxyEnvironmentForChild()
    assert.equal(child.HTTP_PROXY, customUrl)
    assert.equal(child.HTTPS_PROXY, customUrl)
    assert.equal(child.NODE_USE_ENV_PROXY, '1')
    assert.match(child.NO_PROXY, /internal\.test/)

    config = { ...config, proxyUrl: deadUrl }
    await runtime.refresh()
    assert.equal(runtime.status().activeMode, 'fallback')
    assert.equal(runtime.status().proxyAlive, false)
    assert.equal(official.proxyRouteFor(probe).proxied, false)
    assert.deepEqual(official.proxyEnvironmentForChild(), {})
    assert.equal(process.env.HTTP_PROXY, undefined)
    assert.equal(process.env.HTTPS_PROXY, undefined)

    config = { ...config, mode: 'env' }
    await runtime.refresh()
    assert.equal(runtime.status().activeMode, 'env')
    assert.equal(runtime.status().activeRoute.proxied, false)
    assert.equal(runtime.status().launchProxy, null)
    assert.deepEqual(official.proxyEnvironmentForChild(), {})
  } finally {
    if (runtime) await runtime.dispose()
    await disposeOuter()
    clearProxyEnv()
    await close(custom.server)
  }
})

test('health monitor falls back when the proxy dies and restores it when it returns', async () => {
  const listening = await listen()
  const port = listening.port
  const customUrl = `http://127.0.0.1:${port}`
  clearProxyEnv()
  const disposeOuter = await official.installProxyFromEnvironment(lookupFrom({}), () => {})
  let runtime
  let restored
  try {
    const config = { mode: 'custom', proxyUrl: customUrl, noProxy: '', autoFallback: true }
    runtime = new ProxyRuntime({
      install: official.installProxyFromEnvironment,
      routeFor: official.proxyRouteFor,
      readConfig: () => config,
      fetchImpl: async () => ({ status: 401, body: null }),
      checkIntervalMs: 80,
      checkTimeoutMs: 200,
    })
    await runtime.start()
    assert.equal(runtime.status().activeMode, 'custom')
    assert.equal(runtime.status().proxyAlive, true)
    assert.equal(official.proxyRouteFor(probe).proxy, customUrl)

    // Clash exits: the listening socket disappears.
    await close(listening.server)
    assert.equal(await waitFor(() => runtime.status().activeMode === 'fallback'), true)
    assert.equal(runtime.status().proxyAlive, false)
    assert.equal(runtime.status().fallback, true)
    assert.equal(official.proxyRouteFor(probe).proxied, false)
    assert.equal(process.env.HTTPS_PROXY, undefined)

    // Clash returns on the same mixed port.
    restored = await listen(port)
    assert.equal(await waitFor(() => runtime.status().activeMode === 'custom'), true)
    assert.equal(runtime.status().proxyAlive, true)
    assert.equal(runtime.status().fallback, false)
    assert.equal(official.proxyRouteFor(probe).proxy, customUrl)
    assert.equal(process.env.HTTPS_PROXY, customUrl)
  } finally {
    if (runtime) await runtime.dispose()
    await disposeOuter()
    clearProxyEnv()
    if (restored) await close(restored.server)
    else await close(listening.server)
  }
})
