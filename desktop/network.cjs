const https = require('node:https')
const tls = require('node:tls')
const net = require('node:net')
const fs = require('node:fs')
const path = require('node:path')
const { X509Certificate } = require('node:crypto')
const transport = require('./transport.cjs')

// Only tests and development choose other servers. The installed app lives in app.asar.
const hostDir = (!__dirname.includes('app.asar') && process.env.LUCID_HOST_DIR) || __dirname
const hostConfig = JSON.parse(fs.readFileSync(path.join(hostDir, 'host.json'), 'utf8'))
const host = hostConfig.host
const pin = typeof hostConfig.pin === 'string' ? hostConfig.pin.toUpperCase() : ''
const corePort = Number.isInteger(hostConfig.port) && hostConfig.port >= 1 && hostConfig.port <= 65535 ? hostConfig.port : 443
const core = {
  host,
  port: corePort,
  pin,
  ca: fs.readFileSync(path.join(hostDir, 'server.crt')),
  name: typeof hostConfig.name === 'string' && hostConfig.name ? hostConfig.name : 'Primary Core',
  priority: 0,
  updates: false,
  primary: true,
}
const staticUpdateHost = typeof hostConfig.updateHost === 'string' ? hostConfig.updateHost : ''

const HOST_RE = /^[a-z0-9][a-z0-9.-]{0,252}$/

function sameEndpoint(a, b) {
  return !!a && !!b && a.host === b.host && (a.port || 443) === (b.port || 443)
}

function endpointKey(ep) {
  return ep.host + ':' + (ep.port || 443)
}

function parse(list) {
  if (!Array.isArray(list) || list.length > 24) throw Error('Invalid server list')
  return list.map(({ host: nodeHost, cert, updates }) => {
    if (!HOST_RE.test(nodeHost) || typeof cert !== 'string') throw Error('Invalid server')
    const ca = new X509Certificate(cert)
    if (!(net.isIP(nodeHost) ? ca.checkIP(nodeHost) : ca.checkHost(nodeHost)))
      throw Error('Wrong server certificate')
    // The existing core already distributes the exact certificate. Old nodes lack a URI SAN.
    const uri = ca.subjectAltName?.split(', ').find((s) => s.startsWith('URI:https://' + nodeHost + ':'))
    const port = uri ? Number(uri.slice(uri.lastIndexOf(':') + 1)) : 443
    if (!Number.isInteger(port) || (port !== 443 && (port < 18000 || port >= 30000)))
      throw Error('Invalid gateway port')
    if (nodeHost === core.host && port === (core.port || 443)) throw Error('Invalid server')
    return { host: nodeHost, port, ca: ca.toString(), pin: ca.fingerprint256, updates: !!updates }
  })
}

function parseCores(list) {
  if (!Array.isArray(list) || list.length > 24) throw Error('Invalid core list')
  return list.map(({ host: cHost, port: cPort, cert, pin: cPin, name, region, priority, updates, primary }) => {
    if (!HOST_RE.test(cHost) || typeof cert !== 'string') throw Error('Invalid core server')
    const ca = new X509Certificate(cert)
    if (!(net.isIP(cHost) ? ca.checkIP(cHost) : ca.checkHost(cHost)))
      throw Error('Wrong core certificate')
    if (cPin && cPin !== ca.fingerprint256) throw Error('Core certificate pin mismatch')
    let port = cPort
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      const uri = ca.subjectAltName?.split(', ').find((s) => s.startsWith('URI:https://' + cHost + ':'))
      port = uri ? Number(uri.slice(uri.lastIndexOf(':') + 1)) : 443
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid core port')
    return {
      host: cHost,
      port,
      ca: ca.toString(),
      pin: ca.fingerprint256,
      name: typeof name === 'string' ? name : '',
      region: typeof region === 'string' ? region : '',
      priority: Number.isFinite(Number(priority)) ? Number(priority) : 10,
      updates: !!updates,
      primary: !!primary,
    }
  })
}

function parseUpdateOrigin(value, knownNodes, knownCores) {
  if (!value || typeof value !== 'object') return null
  const uHost = value.host
  if (typeof uHost !== 'string' || !HOST_RE.test(uHost)) return null
  const uPort = Number.isInteger(value.port) && value.port >= 1 && value.port <= 65535 ? value.port : undefined
  if (typeof value.cert === 'string') {
    try {
      const ca = new X509Certificate(value.cert)
      if (!(net.isIP(uHost) ? ca.checkIP(uHost) : ca.checkHost(uHost))) return null
      if (value.pin && value.pin !== ca.fingerprint256) return null
      let port = uPort
      if (!port) {
        const uri = ca.subjectAltName?.split(', ').find((s) => s.startsWith('URI:https://' + uHost + ':'))
        port = uri ? Number(uri.slice(uri.lastIndexOf(':') + 1)) : 443
      }
      if (!Number.isInteger(port) || port < 1 || port > 65535) return null
      return {
        kind: value.kind === 'core' ? 'core' : 'node',
        host: uHost,
        port,
        ca: ca.toString(),
        pin: ca.fingerprint256,
        name: typeof value.name === 'string' ? value.name : '',
      }
    } catch {
      return null
    }
  }
  const match = (ep) =>
    ep.host === uHost && (!uPort || (ep.port || 443) === uPort) && (!value.pin || ep.pin === value.pin)
  const found =
    (value.kind === 'core' ? knownCores.find(match) : knownNodes.find(match)) ||
    knownNodes.find(match) ||
    knownCores.find(match)
  if (!found) return null
  return {
    kind: value.kind === 'core' ? 'core' : 'node',
    host: found.host,
    port: found.port || 443,
    ca: found.ca,
    pin: found.pin,
    name: typeof value.name === 'string' && value.name ? value.name : found.name || '',
  }
}

let staticCores = []
try {
  if (Array.isArray(hostConfig.cores)) {
    staticCores = parseCores(hostConfig.cores).filter((c) => !sameEndpoint(c, core))
  }
} catch {}

let nodes = [],
  secondaryCores = [...staticCores],
  currentCore = core,
  updateOrigin = null,
  trafficPriority = 'preferred-first',
  cache,
  pending,
  last = 0,
  edge,
  checking,
  misses = 0,
  listener,
  notify = () => {},
  sample = {},
  checked = 0,
  verified = false,
  lastWritten = '',
  lastStatus = ''

const nodeLatencies = new Map()
const coreLatencies = new Map()

function allCores() {
  const seen = new Set([endpointKey(core)])
  const list = [core]
  const sorted = secondaryCores
    .slice()
    .sort((a, b) => (a.priority ?? 10) - (b.priority ?? 10))
  for (const c of sorted) {
    const key = endpointKey(c)
    if (seen.has(key)) continue
    seen.add(key)
    list.push(c)
  }
  if (currentCore && !seen.has(endpointKey(currentCore))) {
    seen.add(endpointKey(currentCore))
    list.push(currentCore)
  }
  return list
}

function activeCore() {
  return currentCore
}

function trustedCorePin(fingerprint) {
  if (typeof fingerprint !== 'string' || !fingerprint) return false
  return allCores().some((c) => c.pin === fingerprint)
}

function trustedCoreCas() {
  return allCores().map((c) => c.ca)
}

function mergeCores(parsedList) {
  const byKey = new Map()
  for (const c of staticCores) byKey.set(endpointKey(c), { ...c })
  for (const c of parsedList) {
    if (sameEndpoint(c, core)) {
      core.updates = !!c.updates
      if (c.name) core.name = c.name
      continue
    }
    byKey.set(endpointKey(c), { ...c, primary: false })
  }
  secondaryCores = Array.from(byKey.values()).sort((a, b) => (a.priority ?? 10) - (b.priority ?? 10))
  if (!sameEndpoint(currentCore, core)) {
    const updated = secondaryCores.find((c) => sameEndpoint(c, currentCore))
    if (updated) currentCore = updated
  }
}

function init(folder) {
  cache = path.join(folder, 'media-nodes.json')
  nodes = []
  secondaryCores = [...staticCores]
  currentCore = core
  updateOrigin = null
  trafficPriority = 'preferred-first'
  edge = undefined
  misses = 0
  sample = {}
  checked = 0
  verified = false
  last = 0
  lastWritten = ''
  lastStatus = ''
  nodeLatencies.clear()
  coreLatencies.clear()
  try {
    const raw = JSON.parse(fs.readFileSync(cache, 'utf8'))
    if (Array.isArray(raw)) {
      nodes = parse(raw)
    } else if (raw && typeof raw === 'object') {
      if (Array.isArray(raw.nodes)) nodes = parse(raw.nodes)
      if (Array.isArray(raw.cores)) mergeCores(parseCores(raw.cores))
      if (raw.updateOrigin) updateOrigin = parseUpdateOrigin(raw.updateOrigin, nodes, allCores())
      if (typeof raw.trafficPriority === 'string') trafficPriority = raw.trafficPriority
    }
  } catch {}
}

function request(endpoint, resource, body, token, timeout = 10000) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : undefined
    const opts = {
      hostname: endpoint.host,
      port: endpoint.port ?? 443,
      ca: endpoint.ca,
      agent: endpoint.agent ?? false,
      path: resource,
      method: data ? 'POST' : 'GET',
      signal: AbortSignal.timeout(timeout),
      headers: data
        ? { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }
        : {},
    }
    if (endpoint.pin && !endpoint.agent) {
      opts.checkServerIdentity = (servername, cert) => {
        const err = tls.checkServerIdentity(servername, cert)
        if (err) return err
        return cert.fingerprint256 === endpoint.pin ? undefined : Error('Certificate pin mismatch')
      }
    }
    const req = https.request(opts, (res) => {
      let raw = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => {
        raw += chunk
        if (raw.length > 16 * 1024 * 1024) res.destroy(Error('Response too large'))
      })
      res.on('error', reject)
      res.on('end', () => {
        try {
          const value = JSON.parse(raw)
          if (res.statusCode !== 200) throw Error(value.error || 'Server unavailable')
          resolve(value)
        } catch (e) {
          reject(e)
        }
      })
    })
    req.on('error', reject)
    req.end(data)
  })
}

function routed() {
  return edge ? { ...currentCore, agent: transport.agent(currentCore, edge) } : currentCore
}

function remember(dir) {
  const isArray = Array.isArray(dir)
  const rawNodes = isArray ? dir : Array.isArray(dir?.nodes) ? dir.nodes : []
  const parsedNodes = parse(rawNodes)
  nodes = parsedNodes
  let rawCores = []
  if (!isArray && Array.isArray(dir?.cores)) {
    try {
      const parsedCores = parseCores(dir.cores)
      if (parsedCores.length) {
        mergeCores(parsedCores)
        rawCores = dir.cores
      }
    } catch {}
  }
  if (!isArray && dir && 'updateOrigin' in dir) {
    updateOrigin = dir.updateOrigin ? parseUpdateOrigin(dir.updateOrigin, nodes, allCores()) : null
  }
  if (!isArray && typeof dir?.trafficPriority === 'string') {
    trafficPriority = dir.trafficPriority
  }
  last = Date.now()
  if (cache)
    try {
      const stored = {
        nodes: rawNodes,
        cores: rawCores.length
          ? rawCores
          : secondaryCores.map((c) => ({
              host: c.host,
              port: c.port,
              cert: typeof c.ca === 'string' ? c.ca : c.ca.toString(),
              name: c.name,
              region: c.region,
              priority: c.priority,
              updates: c.updates ? 1 : 0,
              primary: false,
            })),
        updateOrigin: updateOrigin
          ? {
              kind: updateOrigin.kind,
              host: updateOrigin.host,
              port: updateOrigin.port,
              cert: typeof updateOrigin.ca === 'string' ? updateOrigin.ca : updateOrigin.ca.toString(),
              pin: updateOrigin.pin,
              name: updateOrigin.name,
            }
          : null,
        trafficPriority,
      }
      const serialized = JSON.stringify(stored)
      if (serialized !== lastWritten) {
        fs.writeFileSync(cache, serialized)
        lastWritten = serialized
      }
    } catch {}
}

async function discover() {
  const first = routed()
  try {
    const res = await request(first, '/routes', null, null, 2400)
    remember(res)
    return
  } catch {}
  // Try every other known Core directly before falling back to the public mirror.
  for (const c of allCores()) {
    if (!first.agent && sameEndpoint(c, first)) continue
    try {
      const res = await request(c, '/routes', null, null, 2400)
      remember(res)
      return
    } catch {}
  }
  // Only consult the public mirror if all authoritative paths are unavailable.
  // A mirror cannot introduce a host without a fresh core signature.
  try {
    const res = await request(
      { host: 'raw.githubusercontent.com' },
      '/Starmanfromskies/Lucid/lucid-routes/routes.json',
      null,
      null,
      3000,
    )
    remember(transport.signedDirectoryV2(res, trustedCoreCas()))
  } catch {}
}

function refresh(force = false) {
  if (pending) return pending
  if (!force && Date.now() - last < 20000) return Promise.resolve()
  pending = discover().finally(() => {
    pending = null
  })
  return pending
}

function status() {
  const active = currentCore
  const activeHost = edge?.host ?? active.host
  return {
    via: edge?.host,
    core: active.host,
    coreName: active.name || 'Core',
    failover: !sameEndpoint(active, core),
    ms:
      sample[activeHost] ??
      coreLatencies.get(endpointKey(active)) ??
      coreLatencies.get(active.host) ??
      nodeLatencies.get(activeHost),
    reachable: verified,
  }
}

async function probeCoreHealth(c, timeout = 2400) {
  const start = performance.now()
  let health
  try {
    health = await request(c, '/health', null, null, timeout)
  } catch (error) {
    if (!(process.env.HTTPS_PROXY || process.env.https_proxy)) throw error
    const proxied = {
      ...c,
      agent: new https.Agent({
        proxyEnv: process.env,
        keepAlive: false,
        ca: c.ca,
        checkServerIdentity: (servername, cert) => {
          const err = tls.checkServerIdentity(servername, cert)
          if (err) return err
          return cert.fingerprint256 === c.pin ? undefined : Error('Certificate pin mismatch')
        },
      }),
    }
    health = await request(proxied, '/health', null, null, Math.max(timeout, 3500))
  }
  if (!health?.ok) throw Error('Core unhealthy')
  const ms = Math.max(1, Math.round(performance.now() - start))
  return ms
}

async function choose(force = false, avoid, retry = false) {
  if (checking) return checking
  if (!force && verified && Date.now() - checked < 15000) return sample
  checking = (async () => {
    const initial = !checked
    const readings = {}
    const tested = new Set()
    const options = []
    async function measure(n) {
      const key = n.host + '|' + n.pin
      if (tested.has(key)) return
      tested.add(key)
      const start = performance.now()
      try {
        let health
        try {
          health = await request(n, '/health', null, null, 2400)
        } catch (error) {
          // A configured HTTPS proxy may reach a gateway even when the
          // direct TLS handshake resets. Keep the gateway CA and NO_PROXY.
          if (n === core || !(process.env.HTTPS_PROXY || process.env.https_proxy)) throw error
          n = { ...n, agent: new https.Agent({ proxyEnv: process.env, keepAlive: false }) }
          health = await request(n, '/health', null, null, 3500)
          if (health.relay !== true) return
        }
        const ms = Math.max(1, Math.round(performance.now() - start))
        if (health.ok || health.relay) {
          readings[n.host] = ms
          if (n === core) {
            coreLatencies.set(n.host, ms)
            coreLatencies.set(endpointKey(n), ms)
          } else {
            nodeLatencies.set(n.host, ms)
            nodeLatencies.set(endpointKey(n), ms)
          }
        }
        if (n === core ? health.ok : health.relay === true)
          options.push({ host: n.host, ms, edge: n === core ? undefined : n })
      } catch {}
    }

    let seeds = []
    if (initial && !nodes.length) {
      try {
        const seedsFile = path.join(hostDir, 'seeds.json')
        if (fs.existsSync(seedsFile)) seeds = parse(JSON.parse(fs.readFileSync(seedsFile, 'utf8')))
      } catch {}
    }
    const discovery = refresh()
    await Promise.all([measure(core), ...[...nodes, ...seeds].map(measure)])
    // A cached gateway can bootstrap without waiting on the mirror.
    if (!options.length || options.some((o) => !o.edge) || !initial) await discovery
    await Promise.all(nodes.map(measure))

    const permitted = options.filter(
      (o) => !o.edge || !last || nodes.some((n) => n.pin === o.edge.pin && n.host === o.host),
    )
    const onPrimary = sameEndpoint(currentCore, core)
    const current = edge?.host ?? currentCore.host
    const sorted = transport.rank(permitted, verified && onPrimary ? (edge?.host ?? host) : undefined)
    if (verified && onPrimary) sorted.sort((a, b) => Number(b.host === current) - Number(a.host === current))
    if (avoid) sorted.sort((a, b) => Number(a.host === avoid) - Number(b.host === avoid))

    let selected
    for (const candidate of sorted.slice(0, 4)) {
      if (candidate.edge) {
        // A responding gateway alone is insufficient. Verify the inner TLS
        // handshake and a complete request to the authoritative service.
        try {
          const dir = await request(
            { ...core, agent: transport.agent(core, candidate.edge) },
            '/routes',
            null,
            null,
            4600,
          )
          if (
            !Array.isArray(dir.nodes) ||
            !dir.nodes.some((n) => {
              if (n.host !== candidate.host || typeof n.cert !== 'string') return false
              try {
                return new X509Certificate(n.cert).fingerprint256 === candidate.edge.pin
              } catch {
                return false
              }
            })
          )
            continue
          remember(dir)
        } catch {
          continue
        }
      }
      selected = candidate
      break
    }

    if (selected) {
      // Primary core is reachable (directly or via verified relay).
      if (!onPrimary) {
        let keepFailover = false
        if (!force && !retry && avoid !== currentCore.host) {
          try {
            const ms = await probeCoreHealth(currentCore, 2400)
            readings[currentCore.host] = ms
            coreLatencies.set(currentCore.host, ms)
            coreLatencies.set(endpointKey(currentCore), ms)
            keepFailover = true
          } catch {}
        }
        if (!keepFailover) {
          currentCore = core
          edge = selected.edge
          verified = true
          misses = 0
        }
      } else {
        const allowed = !edge || !last || nodes.some((n) => n.host === edge.host && n.pin === edge.pin)
        misses = transport.misses(verified && allowed, current, selected.host, misses, retry ? current : avoid)
        if (!misses || misses >= 3) {
          edge = selected.edge
          verified = true
          misses = 0
        }
      }
    } else {
      // Phase 2: Multi-Core Failover. Primary Core is unreachable directly and via all relays.
      const healthyCores = []
      if (secondaryCores.length) {
        await Promise.all(
          secondaryCores.map(async (c) => {
            try {
              const ms = await probeCoreHealth(c, 2400)
              readings[c.host] = ms
              coreLatencies.set(c.host, ms)
              coreLatencies.set(endpointKey(c), ms)
              healthyCores.push({ core: c, ms })
            } catch {}
          }),
        )
      }
      if (healthyCores.length) {
        healthyCores.sort((a, b) => {
          const avoidA = avoid && a.core.host === avoid ? 1 : 0
          const avoidB = avoid && b.core.host === avoid ? 1 : 0
          if (avoidA !== avoidB) return avoidA - avoidB
          const prioDiff = (a.core.priority ?? 10) - (b.core.priority ?? 10)
          if (prioDiff !== 0) return prioDiff
          return a.ms - b.ms
        })
        const winner = healthyCores[0].core
        try {
          const dir = await request(winner, '/routes', null, null, 3500)
          remember(dir)
        } catch {}
        currentCore = secondaryCores.find((c) => sameEndpoint(c, winner)) || winner
        edge = undefined
        verified = true
        misses = 0
      } else {
        const allowed = !edge || !last || nodes.some((n) => n.host === edge.host && n.pin === edge.pin)
        misses = transport.misses(verified && allowed, current, undefined, misses, retry ? current : avoid)
        if (!misses || misses >= 3) {
          if (!allowed || !verified || force || misses >= 3) edge = undefined
          verified = false
          misses = 0
        }
      }
    }

    checked = Date.now()
    sample = readings
    const next = status()
    const nextKey = JSON.stringify(next)
    if (nextKey !== lastStatus) {
      lastStatus = nextKey
      notify(next)
    }
    return sample
  })().finally(() => {
    checking = null
  })
  return checking
}

async function boot(ses, changed) {
  notify = changed
  listener = await transport.bridge(core, async () => {
    const originalEdge = edge
    const originalCore = currentCore
    const dial = (targetCore, targetEdge) =>
      targetEdge ? transport.tunnel(targetEdge) : transport.direct(targetCore)
    try {
      return await dial(originalCore, originalEdge)
    } catch (error) {
      // CONNECT has not succeeded yet, so no client bytes have been sent.
      if (edge === originalEdge && currentCore === originalCore)
        await choose(true, originalEdge?.host ?? originalCore.host)
      if ((edge === originalEdge && currentCore === originalCore) || !verified) throw error
      return dial(currentCore, edge)
    }
  })
  // Install once. Chromium keeps its pools, chat WSS and media signalling
  // intact while only new core sockets consult the latest route.
  const pac =
    'function FindProxyForURL(url,host){return host===' +
    JSON.stringify(host) +
    '?"PROXY 127.0.0.1:' +
    listener.address().port +
    '":"DIRECT"}'
  await ses.setProxy({
    mode: 'pac_script',
    pacScript: 'data:application/x-ns-proxy-autoconfig;base64,' + Buffer.from(pac).toString('base64'),
  })
  await choose(true)
  const timer = setInterval(() => choose().catch(() => {}), 30000)
  timer.unref()
}

function lookup(h) {
  if (h === host) return currentCore
  return secondaryCores.find((c) => c.host === h) || nodes.find((n) => n.host === h)
}

function mediaUrl(h) {
  const endpoint = lookup(h)
  if (!endpoint) throw Error('Refresh the server list and retry the call.')
  return 'wss://' + endpoint.host + ((endpoint.port ?? 443) === 443 ? '' : ':' + endpoint.port)
}

function preferredUpdateOrigin() {
  if (updateOrigin && updateOrigin.ca && updateOrigin.pin) return updateOrigin
  if (staticUpdateHost) {
    const matchedNode = nodes.find((n) => n.host === staticUpdateHost)
    if (matchedNode) return matchedNode
    const matchedCore = allCores().find((c) => c.host === staticUpdateHost)
    if (matchedCore) return matchedCore
  }
  const updateNode = nodes.find((n) => n.updates)
  if (updateNode) return updateNode
  const updateCore = allCores().find((c) => c.updates)
  if (updateCore) return updateCore
  return null
}

function origins() {
  const list = []
  const seen = new Set()
  function add(ep) {
    if (!ep || !ep.host) return
    const key = ep.host + ':' + (ep.port || 443) + ':' + (ep.agent ? 'relayed' : 'direct')
    if (seen.has(key)) return
    seen.add(key)
    list.push(ep)
  }

  // 1. Preferred Update / Traffic Server FIRST (e.g. foreign unlimited server)
  const preferred = preferredUpdateOrigin()
  if (preferred) add(preferred)

  // 2. Active Routed Core
  add(routed())

  // 3. All other Media / Bridge Nodes sorted by lowest measured latency
  const sortedNodes = nodes.slice().sort((a, b) => {
    const la = nodeLatencies.get(endpointKey(a)) ?? nodeLatencies.get(a.host) ?? Infinity
    const lb = nodeLatencies.get(endpointKey(b)) ?? nodeLatencies.get(b.host) ?? Infinity
    return la - lb
  })
  for (const n of sortedNodes) add(n)

  // 4. All other Cores (secondary & primary fallback) sorted by priority & latency
  const sortedCores = allCores().sort((a, b) => {
    const prio = (a.priority ?? 10) - (b.priority ?? 10)
    if (prio !== 0) return prio
    const la = coreLatencies.get(endpointKey(a)) ?? coreLatencies.get(a.host) ?? Infinity
    const lb = coreLatencies.get(endpointKey(b)) ?? coreLatencies.get(b.host) ?? Infinity
    return la - lb
  })
  for (const c of sortedCores) add(c)

  return list
}

async function probe() {
  return choose()
}

module.exports = {
  core,
  init,
  request,
  lookup,
  mediaUrl,
  origins,
  refresh,
  probe,
  parse,
  parseCores,
  boot,
  choose,
  routed,
  status,
  activeCore,
  allCores,
  trustedCorePin,
  preferredUpdateOrigin,
  peers: () => nodes.slice(),
}
