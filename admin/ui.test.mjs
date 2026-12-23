import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { DEFAULT_ROLES } from '../server/features.mjs'
const executablePath = [
  process.env.DRIFTCALL_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => p && existsSync(p))
const browser = await chromium.launch({ executablePath, args: ['--allow-file-access-from-files'] })
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 790 } })
  page.setDefaultTimeout(4000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route(/^https?:/, (route) => route.abort())
  await page.addInitScript((defaultRoles) => {
    const roles = structuredClone(defaultRoles).map((r, i) => ({
      ...r,
      memberCount: r.id === 'founder' ? 1 : r.id === 'vip' ? 1 : r.id === 'user' ? 4 : 0,
      updatedAt: Date.now() + i,
    }))
    const badgeOf = (id) => {
      const r = roles.find((x) => x.id === id) || roles.find((x) => x.id === 'user')
      return {
        id: r.id,
        name: r.name,
        badgeStyle: r.badgeStyle,
        badgeEmoji: r.badgeEmoji,
        badgeText: r.badgeText,
        badgePlacement: r.badgePlacement,
        badgeSize: r.badgeSize,
      }
    }
    const users = ['Alex', 'Nika', 'Sam', 'Dani', 'Chris', 'Mina'].map((displayName, i) => {
      const roleId = i === 0 ? 'founder' : i === 1 ? 'vip' : 'user'
      return {
        displayName,
        id: i + 1,
        username: displayName.toLowerCase(),
        sessions: i + 1,
        online: i < 3,
        status: '',
        bytes: 4800000,
        joined: Date.now(),
        vip: i === 1,
        roleId,
        permanentRoleId: roleId,
        subscriptions: [],
        role: badgeOf(roleId),
        featureOverrides: {},
        voice: i === 1 ? { voiceId: 1 } : null,
      }
    })
    const activation = []
    const stats = {
      rx: 43e9,
      tx: 58e9,
      ram: 8e9,
      memory: 2.1e9,
      disk: 100e9,
      free: 45e9,
      load: 1.55,
      cores: 4,
      uptime: 43000,
    }
    const authState = {
      hasSavedLogin: true,
      username: 'alex',
      helloEnabled: true,
      helloAvailable: true,
      encryptionAvailable: true,
      savedAt: Date.now(),
    }
    const savedSshMap = {
      'core.example.org': {
        host: 'core.example.org',
        port: 22,
        username: 'root',
        method: 'password',
        hasPassword: true,
        hasSudo: false,
        savedAt: Date.now(),
      },
    }
    const dashboard = {
      users,
      owner: 1,
      coreName: 'Core',
      coreVersion: '1.0.38',
      coreHash: 'old-hash-1038',
      trafficPriority: 'preferred-first',
      updateOrigin: {
        kind: 'core',
        id: 0,
        host: 'core.example.org',
        port: 443,
        name: 'Core',
      },
      upgradeAlert: {
        needed: true,
        bundledVersion: '1.0.40',
        bundledHash: 'new-hash-1040',
        outdated: [
          {
            id: 0,
            name: 'Core',
            host: 'core.example.org',
            currentVersion: '1.0.38',
            targetVersion: '1.0.40',
            primary: true,
          },
        ],
      },
      cores: [
        {
          id: 0,
          primary: true,
          name: 'Core',
          host: 'core.example.org',
          port: 443,
          priority: 0,
          region: 'Iran (Bridge)',
          syncHost: '',
          syncPort: 0,
          enabled: 1,
          updates: true,
          online: true,
          ms: 0,
          coreVersion: '1.0.38',
          coreHash: 'old-hash-1038',
          calls: 1,
          stats,
        },
      ],
      servers: [
        {
          id: 1,
          name: 'The Hangout',
          owner: 1,
          members: users.map((u) => ({ userId: u.id, role: u.id === 1 ? 'owner' : 'member', boosts: 0 })),
          invite: 'test',
          nodeId: -1,
          channels: [{ id: 1, name: 'General', type: 'text' }],
        },
      ],
      nodes: [
        { name: 'Core', id: 0, host: 'core.example.org', online: true, stats, updates: true, calls: 1, enabled: 1 },
        {
          id: 1,
          name: 'Frankfurt',
          host: 'media.example.org',
          region: 'Foreign (Unlimited)',
          enabled: 1,
          online: true,
          updates: false,
          stats,
          calls: 2,
          sync: { syncedVersion: '1.0.38', originHost: 'core.example.org' },
        },
      ],
      roles,
      subscriptions: true,
      diagnostics: [
        {
          id: 7,
          userId: 2,
          username: 'nika',
          displayName: 'Nika',
          createdAt: Date.now(),
          version: '1.0.35',
          platform: 'win32',
          trigger: 'auto-stream-issue',
          severity: 'warning',
          summary: 'Screen share dropped below 15 FPS',
          findings: [
            {
              code: 'stream.low_fps',
              severity: 'warning',
              title: 'Screen share dropped below 15 FPS',
              detail: 'Avg 11 FPS — bandwidth-limited.',
            },
          ],
        },
      ],
      log: [],
    }
    const zeroBucket = () => ({
      rx: 0,
      tx: 0,
      total: 0,
      chatRx: 0,
      chatTx: 0,
      filesRx: 0,
      filesTx: 0,
      updatesRx: 0,
      updatesTx: 0,
      relayRx: 0,
      relayTx: 0,
      mediaRx: 0,
      mediaTx: 0,
      hostRx: 0,
      hostTx: 0,
    })
    const scaleBucket = (b, mult) => {
      const out = {}
      for (const k of Object.keys(b)) out[k] = Math.round(b[k] * mult)
      return out
    }
    const addBuckets = (list) => {
      const acc = zeroBucket()
      for (const b of list) {
        for (const k of Object.keys(acc)) acc[k] += b[k] || 0
      }
      return acc
    }
    const trafficState = {
      servers: {
        'core:0': {
          kind: 'core',
          id: 0,
          key: 'core:0',
          name: 'Core',
          host: 'core.example.org',
          region: 'Iran (Bridge)',
          online: true,
          primary: true,
          base: {
            rx: 18e9,
            tx: 42e9,
            total: 60e9,
            chatRx: 1.5e9,
            chatTx: 3.5e9,
            filesRx: 4e9,
            filesTx: 8e9,
            updatesRx: 1e9,
            updatesTx: 14e9,
            relayRx: 2.5e9,
            relayTx: 3.5e9,
            mediaRx: 9e9,
            mediaTx: 13e9,
            hostRx: 22e9,
            hostTx: 49e9,
          },
          lifetime: {
            rx: 95e9,
            tx: 215e9,
            total: 310e9,
            chatRx: 8e9,
            chatTx: 16e9,
            filesRx: 20e9,
            filesTx: 45e9,
            updatesRx: 5e9,
            updatesTx: 65e9,
            relayRx: 12e9,
            relayTx: 19e9,
            mediaRx: 50e9,
            mediaTx: 70e9,
            hostRx: 120e9,
            hostTx: 260e9,
          },
          updatedAt: Date.now(),
          resetAt: 0,
        },
        'node:1': {
          kind: 'node',
          id: 1,
          key: 'node:1',
          name: 'Frankfurt',
          host: 'media.example.org',
          region: 'Foreign (Unlimited)',
          online: true,
          primary: false,
          base: {
            rx: 25e9,
            tx: 55e9,
            total: 80e9,
            chatRx: 0.5e9,
            chatTx: 1.5e9,
            filesRx: 1e9,
            filesTx: 2e9,
            updatesRx: 3e9,
            updatesTx: 9e9,
            relayRx: 3.5e9,
            relayTx: 4.5e9,
            mediaRx: 17e9,
            mediaTx: 38e9,
            hostRx: 30e9,
            hostTx: 64e9,
          },
          lifetime: {
            rx: 140e9,
            tx: 320e9,
            total: 460e9,
            chatRx: 3e9,
            chatTx: 7e9,
            filesRx: 6e9,
            filesTx: 14e9,
            updatesRx: 15e9,
            updatesTx: 45e9,
            relayRx: 16e9,
            relayTx: 24e9,
            mediaRx: 100e9,
            mediaTx: 230e9,
            hostRx: 175e9,
            hostTx: 380e9,
          },
          updatedAt: Date.now(),
          resetAt: 0,
        },
      },
      users: [
        {
          userId: 1,
          username: 'alex',
          displayName: 'Alex',
          roleId: 'founder',
          rx: 3.2e9,
          tx: 11.8e9,
          total: 15e9,
          chatRx: 0.2e9,
          chatTx: 0.8e9,
          filesRx: 1e9,
          filesTx: 3e9,
          mediaRx: 2e9,
          mediaTx: 8e9,
          updatedAt: Date.now(),
        },
        {
          userId: 2,
          username: 'nika',
          displayName: 'Nika',
          roleId: 'vip',
          rx: 5.5e9,
          tx: 18.5e9,
          total: 24e9,
          chatRx: 0.4e9,
          chatTx: 1.1e9,
          filesRx: 1.6e9,
          filesTx: 4.4e9,
          mediaRx: 3.5e9,
          mediaTx: 13e9,
          updatedAt: Date.now(),
        },
        {
          userId: 3,
          username: 'sam',
          displayName: 'Sam',
          roleId: 'user',
          rx: 0.9e9,
          tx: 2.6e9,
          total: 3.5e9,
          chatRx: 0.1e9,
          chatTx: 0.4e9,
          filesRx: 0.3e9,
          filesTx: 0.7e9,
          mediaRx: 0.5e9,
          mediaTx: 1.5e9,
          updatedAt: Date.now(),
        },
      ],
      clearedAll: false,
    }
    const buildTrafficReport = (range = '30d') => {
      const mult = range === 'today' ? 0.2 : range === '7d' ? 0.5 : range === 'month' ? 0.85 : range === 'all' ? 1 : 1
      const serverList = Object.values(trafficState.servers).map((s) => {
        const coreMatch = s.kind === 'core' ? dashboard.cores.find((c) => c.id === s.id) : null
        const nodeMatch = s.kind === 'node' ? dashboard.nodes.find((n) => n.id === s.id) : null
        const period = range === 'all' ? structuredClone(s.lifetime) : scaleBucket(s.base, mult)
        return {
          kind: s.kind,
          id: s.id,
          key: s.key,
          name: coreMatch?.name || nodeMatch?.name || s.name,
          host: s.host,
          region: coreMatch?.region || nodeMatch?.region || s.region,
          online: s.online,
          primary: s.primary,
          period,
          lifetime: structuredClone(s.lifetime),
          updatedAt: s.updatedAt,
          resetAt: s.resetAt,
        }
      })
      const totals = addBuckets(serverList.map((s) => s.period))
      const dayKeys = range === 'today' ? ['2026-12-19'] : ['2026-12-17', '2026-12-18', '2026-12-19']
      const weights = range === 'today' ? [1] : [0.25, 0.35, 0.4]
      const daily = trafficState.clearedAll
        ? []
        : dayKeys.map((day, idx) => {
            const w = weights[idx]
            const byServer = {}
            for (const s of serverList) {
              const p = s.period
              byServer[s.key] = {
                rx: Math.round(p.rx * w),
                tx: Math.round(p.tx * w),
                total: Math.round(p.total * w),
                chat: Math.round((p.chatRx + p.chatTx) * w),
                files: Math.round((p.filesRx + p.filesTx) * w),
                updates: Math.round((p.updatesRx + p.updatesTx) * w),
                relay: Math.round((p.relayRx + p.relayTx) * w),
                media: Math.round((p.mediaRx + p.mediaTx) * w),
                hostRx: Math.round(p.hostRx * w),
                hostTx: Math.round(p.hostTx * w),
              }
            }
            const agg = { rx: 0, tx: 0, total: 0, chat: 0, files: 0, updates: 0, relay: 0, media: 0, hostRx: 0, hostTx: 0 }
            for (const v of Object.values(byServer)) {
              for (const k of Object.keys(agg)) agg[k] += v[k]
            }
            return { day, ...agg, byServer }
          })
      const userList = trafficState.clearedAll
        ? []
        : trafficState.users.map((u) => ({
            ...u,
            rx: Math.round(u.rx * mult),
            tx: Math.round(u.tx * mult),
            total: Math.round(u.total * mult),
            chatRx: Math.round(u.chatRx * mult),
            chatTx: Math.round(u.chatTx * mult),
            filesRx: Math.round(u.filesRx * mult),
            filesTx: Math.round(u.filesTx * mult),
            mediaRx: Math.round(u.mediaRx * mult),
            mediaTx: Math.round(u.mediaTx * mult),
          }))
      return {
        range,
        generatedAt: Date.now(),
        totals,
        servers: serverList,
        daily,
        users: userList,
      }
    }
    const calls = []
    window.__panelCalls = calls
    let trafficUnsupported = false
    window.__setTrafficUnsupported = (v) => {
      trafficUnsupported = Boolean(v)
    }
    let portalUnsupported = false
    window.__setPortalUnsupported = (v) => {
      portalUnsupported = Boolean(v)
    }
    let nextPortalPhraseSeq = 10
    let nextPortalItemSeq = 1
    let nextPortalAssetSeq = 1
    const nowPortal = Date.now()
    const portalState = {
      revision: 1,
      updatedAt: nowPortal,
      launch: {
        mode: 'random',
        intervalMs: 1700,
        phrases: [
          {
            id: 'phrase-1',
            text: 'Lucid Dreams',
            weight: 10,
            sortOrder: 0,
            enabled: true,
            isNew: false,
            createdAt: nowPortal,
            updatedAt: nowPortal,
          },
          {
            id: 'phrase-2',
            text: 'Lucid Nights',
            weight: 10,
            sortOrder: 1,
            enabled: true,
            isNew: false,
            createdAt: nowPortal,
            updatedAt: nowPortal,
          },
          {
            id: 'phrase-3',
            text: 'Chat in lucidity',
            weight: 20,
            sortOrder: 2,
            enabled: true,
            isNew: true,
            createdAt: nowPortal,
            updatedAt: nowPortal,
          },
        ],
      },
      items: [],
      assets: [],
    }
    let report,
      attempt = 0,
      nextCoreId = 1
    window.panel = {
      status: (fn) => {
        report = fn
      },
      run: async (name, body) => {
        calls.push({ name, op: body?.op, body })
        if (name === 'info') return { version: '1.0.9', core: 'core.example.org', activeCore: 'core.example.org' }
        if (name === 'authInfo') return structuredClone(authState)
        if (name === 'forgetLogin') {
          authState.hasSavedLogin = false
          authState.username = ''
          authState.helloEnabled = false
          return structuredClone(authState)
        }
        if (name === 'sshSaved') {
          const entry = body?.host ? savedSshMap[String(body.host).toLowerCase()] ?? null : null
          return { entry: entry ? structuredClone(entry) : null, all: structuredClone(savedSshMap) }
        }
        if (name === 'sshForget') {
          if (body?.host) delete savedSshMap[String(body.host).toLowerCase()]
          return { entry: null, all: structuredClone(savedSshMap) }
        }
        if (name === 'probeCore') {
          return {
            host: body.host,
            port: Number(body.port) || 443,
            cert: '-----BEGIN CERTIFICATE-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA\n-----END CERTIFICATE-----',
            fingerprint: 'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99',
            health: { ok: true, coreVersion: '1.0.40', coreName: 'Frankfurt Core', role: 'core' },
            healthError: '',
          }
        }
        if (name === 'check') return null
        if (name === 'diagReport') {
          return {
            ...dashboard.diagnostics[0],
            report: { version: '1.0.35', metrics: { outAvgFps: 11, avgRttMs: 230 } },
          }
        }
        if (name === 'createKey') return { filename: 'test_key', publicKey: 'ssh-ed25519 TEST-ONLY' }
        if (name === 'remote') {
          report('Checking the SSH host fingerprint')
          if (!attempt++) throw Error('SSH authentication failed. Try the SSH key guide or a sudo user.')
          report('Downloading the private Node.js runtime')
          report('Downloading LiveKit')
          report('Public TCP 18000 and 7881 · UDP 7882 · local signaling 7880 (keep private)')
          report('Automatic recovery enabled')
          return structuredClone(dashboard)
        }
        if (body?.op === 'traffic') {
          if (trafficUnsupported) throw Error('Unknown operation.')
          return buildTrafficReport(body.range || '30d')
        }
        if (body?.op === 'portalGet') {
          if (portalUnsupported) throw Error('Unknown operation.')
          return structuredClone(portalState)
        }
        if (body?.op === 'portalLaunchSettings') {
          portalState.launch.mode = body.mode === 'sequential' ? 'sequential' : 'random'
          portalState.launch.intervalMs = Number(body.intervalMs) || 1700
          portalState.revision++
          portalState.updatedAt = Date.now()
          return structuredClone(portalState)
        }
        if (body?.op === 'portalPhraseSave') {
          const ts = Date.now()
          const existing = body.id ? portalState.launch.phrases.find((p) => p.id === body.id) : null
          if (existing) {
            existing.text = String(body.text)
            existing.weight = Number(body.weight) || 10
            existing.enabled = body.enabled !== false
            existing.isNew = Boolean(body.isNew)
            if (body.sortOrder != null) existing.sortOrder = Number(body.sortOrder)
            existing.updatedAt = ts
          } else {
            portalState.launch.phrases.push({
              id: 'phrase-' + nextPortalPhraseSeq++,
              text: String(body.text),
              weight: Number(body.weight) || 10,
              sortOrder: portalState.launch.phrases.length,
              enabled: body.enabled !== false,
              isNew: Boolean(body.isNew),
              createdAt: ts,
              updatedAt: ts,
            })
          }
          portalState.revision++
          portalState.updatedAt = ts
          return structuredClone(portalState)
        }
        if (body?.op === 'portalPhraseDelete') {
          portalState.launch.phrases = portalState.launch.phrases.filter((p) => p.id !== body.id)
          portalState.revision++
          portalState.updatedAt = Date.now()
          return structuredClone(portalState)
        }
        if (body?.op === 'portalPhraseReorder') {
          const order = Array.isArray(body.order) ? body.order : []
          order.forEach((id, idx) => {
            const found = portalState.launch.phrases.find((p) => p.id === id)
            if (found) found.sortOrder = idx
          })
          portalState.launch.phrases.sort((a, b) => a.sortOrder - b.sortOrder)
          portalState.revision++
          portalState.updatedAt = Date.now()
          return structuredClone(portalState)
        }
        if (body?.op === 'portalPhraseResetDefaults') {
          portalState.revision++
          portalState.updatedAt = Date.now()
          return structuredClone(portalState)
        }
        if (body?.op === 'portalItemSave') {
          const ts = Date.now()
          const existing = body.id ? portalState.items.find((it) => it.id === body.id) : null
          if (existing) {
            existing.section = String(body.section)
            existing.label = String(body.label)
            existing.group = String(body.groupName || 'Portal')
            existing.config = body.config || {}
            if (body.assetId !== undefined) existing.assetId = body.assetId
            existing.vip = Boolean(body.vip)
            existing.enabled = body.enabled !== false
            existing.isNew = Boolean(body.isNew)
            existing.newUntil = Number(body.newUntil) || 0
            existing.updatedAt = ts
          } else {
            portalState.items.push({
              id: 'item-' + nextPortalItemSeq++,
              section: String(body.section),
              label: String(body.label),
              group: String(body.groupName || 'Portal'),
              config: body.config || {},
              assetId: body.assetId,
              assetUrl: body.assetId ? '/api/portal/asset/' + body.assetId : undefined,
              vip: Boolean(body.vip),
              enabled: body.enabled !== false,
              isNew: Boolean(body.isNew),
              newUntil: Number(body.newUntil) || 0,
              sortOrder: portalState.items.length,
              createdAt: ts,
              updatedAt: ts,
            })
          }
          portalState.revision++
          portalState.updatedAt = ts
          return structuredClone(portalState)
        }
        if (body?.op === 'portalItemDelete') {
          portalState.items = portalState.items.filter((it) => it.id !== body.id)
          portalState.revision++
          portalState.updatedAt = Date.now()
          return structuredClone(portalState)
        }
        if (body?.op === 'portalItemToggleNew') {
          const target = portalState.items.find((it) => it.id === body.id)
          if (target) {
            target.isNew = Boolean(body.isNew)
            target.newUntil = Number(body.newUntil) || 0
            target.updatedAt = Date.now()
          }
          portalState.revision++
          portalState.updatedAt = Date.now()
          return structuredClone(portalState)
        }
        if (body?.op === 'portalAssetUpload') {
          const id = 'asset-' + nextPortalAssetSeq++
          const row = {
            id,
            mime: String(body.mime || 'image/png'),
            size: String(body.data || '').length,
            sha256: 'deadbeef' + id,
            createdAt: Date.now(),
          }
          portalState.assets.push(row)
          return { ...row, assetUrl: '/api/portal/asset/' + id }
        }
        if (body?.op === 'portalAssetDelete') {
          portalState.assets = portalState.assets.filter((a) => a.id !== body.id)
          portalState.revision++
          portalState.updatedAt = Date.now()
          return structuredClone(portalState)
        }
        if (body?.op === 'trafficReset') {
          const now = Date.now()
          if (!body.kind || body.kind === 'all') {
            trafficState.clearedAll = true
            for (const s of Object.values(trafficState.servers)) {
              s.base = zeroBucket()
              s.lifetime = zeroBucket()
              s.resetAt = now
            }
          } else {
            const key = `${body.kind}:${body.id}`
            const target = trafficState.servers[key]
            if (target) {
              target.base = zeroBucket()
              target.lifetime = zeroBucket()
              target.resetAt = now
            }
          }
          return buildTrafficReport(body.range || '30d')
        }
        if (body?.op === 'suspend') users[body.userId - 1].suspended = true
        if (body?.op === 'nodeRename') {
          if (body.nodeId === 0) {
            dashboard.coreName = body.name
            dashboard.cores[0].name = body.name
            dashboard.nodes[0].name = body.name
            if (dashboard.updateOrigin.kind === 'core' && dashboard.updateOrigin.id === 0) {
              dashboard.updateOrigin.name = body.name
            }
          } else {
            const node = dashboard.nodes.find((n) => n.id === body.nodeId)
            if (node) node.name = body.name
          }
        }
        if (body?.op === 'coreAdd') {
          dashboard.cores.push({
            id: nextCoreId++,
            primary: false,
            name: body.name,
            host: body.host,
            port: body.port || 443,
            region: body.region || '',
            priority: body.priority || 100,
            syncHost: body.syncHost || '',
            syncPort: body.syncPort || 0,
            enabled: 1,
            updates: false,
            online: true,
            ms: 42,
            coreVersion: '1.0.40',
            coreHash: 'new-hash-1040',
          })
        }
        if (body?.op === 'setServerMeta') {
          if (body.kind === 'core' && body.id === 0) {
            dashboard.cores[0].region = body.region || ''
            dashboard.cores[0].syncHost = body.syncHost || ''
            dashboard.cores[0].syncPort = body.syncPort || 0
            dashboard.nodes[0].region = body.region || ''
            dashboard.nodes[0].syncHost = body.syncHost || ''
            dashboard.nodes[0].syncPort = body.syncPort || 0
          } else if (body.kind === 'node') {
            const node = dashboard.nodes.find((n) => n.id === body.id)
            if (node) {
              node.region = body.region || ''
              node.syncHost = body.syncHost || ''
              node.syncPort = body.syncPort || 0
            }
          }
        }
        if (body?.op === 'setUpdateOrigin') {
          const target =
            body.kind === 'core'
              ? dashboard.cores.find((c) => c.id === body.id)
              : dashboard.nodes.find((n) => n.id === body.id)
          dashboard.cores.forEach((c) => (c.updates = body.kind === 'core' && c.id === body.id))
          dashboard.nodes.forEach((n) => (n.updates = body.kind === 'node' && n.id === body.id))
          if (body.trafficPriority) dashboard.trafficPriority = body.trafficPriority
          if (target) {
            dashboard.updateOrigin = {
              kind: body.kind,
              id: body.id,
              host: target.host,
              port: target.port || 443,
              name: target.name,
            }
          }
        }
        if (body?.op === 'updates') dashboard.nodes.forEach((n) => (n.updates = n.id === body.nodeId))
        if (body?.op === 'syncUpdatesNow') {
          dashboard.cores[0].sync = { syncedVersion: '1.0.40', originHost: dashboard.updateOrigin.host }
        }
        if (body?.op === 'roleCreate') {
          const created = {
            id: body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
            name: body.name,
            description: body.description || '',
            priority: body.priority ?? 20,
            isDefault: false,
            badgeStyle: body.badgeStyle || 'titanium-crest',
            badgeEmoji: body.badgeEmoji || '✨',
            badgeText: body.badgeText || body.name,
            badgePlacement: body.badgePlacement || 'profile',
            badgeSize: body.badgeSize || 'standard',
            features: body.features || { ...roles[0].features },
            memberCount: 0,
            updatedAt: Date.now(),
          }
          roles.push(created)
        }
        if (body?.op === 'roleUpdate') {
          const target = roles.find((r) => r.id === body.roleId)
          if (target) Object.assign(target, body, { updatedAt: Date.now() })
        }
        if (body?.op === 'codesList') return structuredClone({ codes: activation })
        if (body?.op === 'codesCreate') {
          const made = Array.from({ length: body.count }, (_, i) => 'LUCID-TEST0-TEST0-TEST0-TEST' + (i + 1))
          for (const code of made)
            activation.unshift({
              id: activation.length + 1,
              hint: code.slice(-5),
              roleId: body.roleId,
              days: body.days,
              note: body.note,
              created: Date.now(),
              usedAt: null,
              revokedAt: null,
              usedBy: null,
              username: null,
            })
          return { codes: made }
        }
        if (body?.op === 'codeRevoke') activation.find((c) => c.id === body.codeId).revokedAt = Date.now()
        if (body?.op === 'subscriptionGrant') {
          const target = users.find((u) => u.id === body.userId)
          target.subscriptions = [
            {
              roleId: body.roleId,
              starts: Date.now(),
              expires: Date.now() + body.days * 864e5,
              source: 'admin',
            },
          ]
          target.roleId = body.roleId
          target.role = badgeOf(body.roleId)
        }
        if (body?.op === 'subscriptionEnd') {
          const target = users.find((u) => u.id === body.userId)
          target.subscriptions = []
          target.roleId = target.permanentRoleId
          target.role = badgeOf(target.permanentRoleId)
        }
        if (body?.op === 'roleDelete') {
          const idx = roles.findIndex((r) => r.id === body.roleId)
          if (idx >= 0) roles.splice(idx, 1)
          for (const u of users)
            if (u.roleId === body.roleId) {
              u.roleId = 'user'
              u.role = badgeOf('user')
            }
        }
        if (body?.op === 'userRole') {
          const target = users.find((u) => u.id === body.userId)
          if (target) {
            target.permanentRoleId = body.roleId
            target.roleId = body.roleId
            target.role = badgeOf(body.roleId)
          }
        }
        if (body?.op === 'userFeatureOverride') {
          const target = users.find((u) => u.id === body.userId)
          if (target) {
            if (body.state === 'inherit') delete target.featureOverrides[body.feature]
            else target.featureOverrides[body.feature] = body.state
          }
        }
        return structuredClone(dashboard)
      },
    }
  }, DEFAULT_ROLES)
  await page.goto(pathToFileURL(resolve('dist/index.html')).href)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const shot = async (name) => {
    if (process.env.DRIFTCALL_SCREENSHOTS)
      await page.screenshot({ path: resolve(process.env.DRIFTCALL_SCREENSHOTS, name + '.png') })
  }

  // 1. Saved owner credentials & Windows Hello sign-in flow
  await button('Sign in with Windows Hello').waitFor()
  await shot('login-hello')
  await button('Use password instead').click()
  await page.getByLabel('Save credentials on this PC').waitFor()
  await page.getByLabel('Require Windows Hello (PIN)').waitFor()
  await shot('login')
  await button('Back to saved account').click()
  await button('Sign in with Windows Hello').click()

  // 2. Automatic Core upgrade alert popup + Saved SSH password notice
  await page.getByRole('heading', { name: 'Core server upgrade recommended' }).waitFor()
  await page.getByText('v1.0.38 → v1.0.40').waitFor()
  await shot('upgrade-alert')
  await button('Upgrade Core').click()
  await page.getByRole('heading', { name: 'Upgrade the Lucid core' }).waitFor()
  await page.getByText('Saved SSH password ready').waitFor()
  await button('Forget saved SSH').waitFor()
  await shot('ssh-saved')
  await button('Cancel').click()

  // 3. Accounts & Communities tabs
  await button('Accounts').click()
  await page.getByText('Nika', { exact: true }).click()
  await shot('accounts')
  await button('Suspend').click()
  await button('Confirm').click()
  await button('Restore').waitFor()
  await button('Manage APP features').click()
  await page.locator('.app-control').waitFor()
  await button('Communities').click()
  await page.getByLabel('Preferred call server').selectOption('1')

  // 4. Servers tab: rename Primary Core, add Secondary Core, configure server, switch origin, sync updates
  await button('Servers').click()
  await shot('servers')

  // Rename Primary Core (id: 0)
  const primaryCoreCard = page.locator('[data-core-id="0"]')
  await primaryCoreCard.getByRole('button', { name: 'Rename', exact: true }).click()
  const renameDialog = page.getByRole('dialog')
  await renameDialog.getByLabel('Name').fill('Tehran Bridge Core')
  await renameDialog.getByRole('button', { name: 'Save', exact: true }).click()
  await primaryCoreCard.getByRole('heading', { name: 'Tehran Bridge Core' }).waitFor()

  // Configure Primary Core region & internal sync host
  await primaryCoreCard.getByRole('button', { name: 'Configure', exact: true }).click()
  const cfgDialog = page.getByRole('dialog')
  await cfgDialog.getByLabel('Internal / Pasargad sync host').fill('10.20.0.1')
  await cfgDialog.getByRole('button', { name: 'Save', exact: true }).click()
  await primaryCoreCard.getByText('Internal sync: 10.20.0.1').waitFor()

  // Add Secondary Core with TLS certificate probe
  await button('Add Core').click()
  const addCoreDialog = page.getByRole('dialog')
  await addCoreDialog.getByLabel('Core host').fill('eu-core.example.org')
  await addCoreDialog.getByRole('button', { name: 'Fetch TLS Certificate', exact: true }).click()
  await addCoreDialog.locator('.probe-card').getByText('AA:BB:CC:DD').waitFor()
  assert.equal(await addCoreDialog.getByLabel('Core name').inputValue(), 'Frankfurt Core')
  await shot('add-core')
  await addCoreDialog.getByRole('button', { name: 'Add Core', exact: true }).click()
  await page.locator('[data-core-id="1"]').getByRole('heading', { name: 'Frankfurt Core' }).waitFor()

  // Switch Preferred Update & Traffic Origin to Frankfurt media server
  const mediaCard = page.locator('[data-node-id="1"]')
  await mediaCard.getByRole('button', { name: 'Use for updates & traffic', exact: true }).click()
  await button('Confirm').click()
  await page.locator('.origin-summary').getByRole('heading', { name: /Frankfurt/ }).waitFor()
  await mediaCard.getByText('Update & traffic origin').waitFor()

  // Trigger manual update sync
  await button('Sync updates now').click()
  await page.getByText('Update sync triggered.').waitFor()

  // Add media server via SSH + key guide
  await button('Add server').click()
  await page.getByLabel('SSH host').fill('node.example.org')
  await shot('ssh')
  await page.getByLabel('Location name').fill('Amsterdam')
  await page.getByLabel('SSH password').fill('test-only')
  await button('Continue').click()
  await button('Confirm').click()
  await page.getByText('SSH authentication failed.', { exact: false }).waitFor()
  await page.getByLabel('New key passphrase').fill('testing-key-123')
  await button('Create key file').click()
  assert.match(await page.getByLabel('Public key command').inputValue(), /ssh-ed25519 TEST-ONLY/)
  await shot('key-guide')
  await button('Continue').click()
  await button('Confirm').click()
  await page.getByText('Automatic recovery enabled').waitFor()
  await page.getByRole('log').getByText('Downloading LiveKit').waitFor()
  await page.getByRole('log').getByText('Downloading the private Node.js runtime').waitFor()
  await shot('ports')
  await button('Done').click()
  assert.ok(await button('Add server').isEnabled())

  // 5. Dedicated Traffic tab: KPI cards, SVG daily bar chart, range switch, server filter, users table, reset flow
  await button('Traffic').click()
  const trafficTab = page.locator('.traffic-tab')
  await trafficTab.getByRole('heading', { name: 'Server & User Traffic' }).waitFor()
  assert.equal(await trafficTab.locator('[data-traffic-kpi]').count(), 5)
  await trafficTab.locator('[data-traffic-kpi="total"]').getByText('140.00 GB').waitFor()
  await trafficTab.locator('.traffic-chart-svg').waitFor()
  assert.equal(await trafficTab.locator('[data-traffic-day]').count(), 3)
  await trafficTab.locator('[data-traffic-day="2026-12-17"]').click()
  await trafficTab.locator('[data-testid="traffic-day-readout"]').getByText('2026-12-17').waitFor()
  await trafficTab.locator('[data-traffic-server="core:0"]').getByText('All-time: 310.00 GB').waitFor()
  await trafficTab.locator('[data-traffic-server="node:1"]').getByText('All-time: 460.00 GB').waitFor()
  await shot('traffic')

  // Range switching: Today -> All time
  await trafficTab.getByRole('button', { name: 'Today', exact: true }).click()
  await trafficTab.locator('[data-traffic-kpi="total"]').getByText('28.00 GB').waitFor()
  await trafficTab.getByRole('button', { name: 'All time', exact: true }).click()
  await trafficTab.locator('[data-traffic-kpi="total"]').getByText('770.00 GB').waitFor()

  // Server filter via clicking server card & scope select
  await trafficTab.locator('[data-traffic-server="node:1"]').click()
  await trafficTab.getByText('Daily Traffic Breakdown · Frankfurt').waitFor()
  await trafficTab.locator('[data-traffic-kpi="total"]').getByText('460.00 GB').waitFor()
  await trafficTab.getByLabel('Server scope').selectOption('all')
  await trafficTab.locator('[data-traffic-kpi="total"]').getByText('770.00 GB').waitFor()

  // Top Users table & search
  await trafficTab.getByText('↓ Downloaded').waitFor()
  await trafficTab.getByText('↑ Uploaded').waitFor()
  assert.equal(await trafficTab.locator('[data-traffic-user]').count(), 3)
  await trafficTab.getByLabel('Search traffic users').fill('nika')
  assert.equal(await trafficTab.locator('[data-traffic-user]').count(), 1)
  await trafficTab.locator('[data-traffic-user="nika"]').waitFor()
  await trafficTab.getByLabel('Search traffic users').fill('')

  // Single-server reset confirmation flow
  await trafficTab.locator('[data-traffic-server="node:1"]').getByRole('button', { name: 'Reset', exact: true }).click()
  await page.getByRole('dialog').getByText(/Reset persistent traffic counters for Frankfurt/).waitFor()
  await button('Confirm').click()
  await page.getByText('Traffic counters reset.').waitFor()
  await trafficTab.locator('[data-traffic-server="node:1"]').getByText('All-time: 0 B').waitFor()

  // Reset all confirmation flow
  await trafficTab.getByRole('button', { name: 'Reset all', exact: true }).click()
  await page.getByRole('dialog').getByText(/Reset persistent traffic counters for all servers/).waitFor()
  await button('Confirm').click()
  await trafficTab.getByText('No daily traffic recorded for this period yet.').waitFor()

  // Graceful upgrade banner when connected to an older Core server
  await page.evaluate(() => window.__setTrafficUnsupported(true))
  await trafficTab.getByRole('button', { name: 'Refresh', exact: true }).click()
  await trafficTab.getByRole('heading', { name: 'Core server upgrade required for persistent traffic analytics' }).waitFor()
  await trafficTab.getByRole('button', { name: 'Upgrade Core', exact: true }).click()
  await page.getByRole('heading', { name: 'Upgrade the Lucid core' }).waitFor()
  await button('Cancel').click()
  await page.evaluate(() => window.__setTrafficUnsupported(false))

  // 6. APP roles, 20 badges & per-user access
  await button('APP').click()
  assert.equal(await page.locator('.app-role-list > button').count(), 7)
  assert.equal(await page.locator('.app-badge-gallery .app-style-card').count(), 20)
  await page.locator('.app-badge-gallery .app-style-card').nth(4).click()
  await page
    .locator('[data-feature-key="stream.uhd4k"]')
    .getByRole('button', { name: 'Locked', exact: true })
    .click()
  await button('Save role').click()
  await shot('app-roles')
  await button('New role').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Role name').fill('Partner')
  await dialog.getByRole('button', { name: 'Create role', exact: true }).click()
  await page.locator('.app-role-list').getByText('Partner').waitFor()
  await page.locator('.app-role-list > button').filter({ hasText: 'Partner' }).click()
  await button('Delete').click()
  await button('Confirm').click()
  await page.getByRole('tab', { name: /Per-User Access/ }).click()
  await page.getByLabel('Assigned role').selectOption('pro')
  await shot('app-users')

  // Subscriptions: time for one account, then activation codes
  await page.locator('.app-role-list > button').filter({ hasText: '@sam' }).click()
  const addTime = page.getByRole('form', { name: 'Add subscription' })
  assert.deepEqual(
    await addTime.getByLabel('Role').locator('option').evaluateAll((all) => all.map((o) => o.value)),
    ['co-founder', 'vip', 'pro', 'plus', 'beta-tester'],
    'Founder and User are never sold',
  )
  await addTime.getByLabel('Role').selectOption('plus')
  await addTime.getByLabel('Days').fill('45')
  await addTime.getByRole('button', { name: 'Add time' }).click()
  await page.getByRole('button', { name: 'End Plus for @sam' }).waitFor()
  assert.equal(
    await page.getByLabel('Assigned role').inputValue(),
    'user',
    'A subscription does not change the permanent role',
  )
  await shot('app-user-subscription')
  await page.getByRole('tab', { name: 'Subscriptions & Codes' }).click()
  await page.getByText('Sam · Plus').waitFor()
  await page.getByText('No codes yet.').waitFor()
  await page.getByLabel('Number of codes').fill('2')
  await page.getByLabel('Note').fill('Test sale')
  await button('Create codes').click()
  assert.equal(
    await page.getByLabel('New codes').inputValue(),
    'LUCID-TEST0-TEST0-TEST0-TEST1\nLUCID-TEST0-TEST0-TEST0-TEST2',
  )
  await page.getByText('…TEST2 · Pro, 30 days').waitFor()
  await shot('app-codes')
  await button('Done').click()
  assert.equal(await page.getByLabel('New codes').count(), 0)
  await button('Cancel code TEST2').click()
  await button('Confirm').click()
  await page.getByText(/Cancelled on .* Test sale/).waitFor()
  assert.equal(await button('Cancel code TEST2').count(), 0)
  await button('End Plus for @sam').click()
  await button('Confirm').click()
  await page.getByText('Nobody has a subscription yet.').waitFor()
  // 7. Lucid Portal tab: launch phrases (add, weight, reorder), avatar frames, banners, animated names & upgrade banner
  await button('Portal').click()
  const portalTab = page.locator('.portal-tab')
  await portalTab.getByRole('heading', { name: 'Lucid Portal' }).waitFor()
  await portalTab.locator('[data-testid="portal-revision"]').getByText('Rev #1').waitFor()
  await shot('portal-launch')

  // Playback settings (sequential + custom interval)
  await portalTab.getByRole('button', { name: 'Sequential Order', exact: true }).click()
  await portalTab.getByLabel('Rotation interval ms').fill('2200')
  await portalTab.getByRole('button', { name: 'Save playback settings', exact: true }).click()
  await portalTab.locator('[data-testid="portal-revision"]').getByText('Rev #2').waitFor()

  // Add a Launch Phrase (Persian text + custom weight)
  await portalTab.getByLabel('New phrase text').fill('شب‌های لوسید')
  await portalTab.getByLabel('New phrase weight', { exact: true }).fill('40')
  await portalTab.locator('[data-testid="new-phrase-chance"]').getByText('Chance: 50.0%').waitFor()
  await portalTab.getByRole('button', { name: 'Add phrase', exact: true }).click()
  await portalTab.locator('.portal-phrase-list').getByText('شب‌های لوسید').waitFor()

  // Adjust weight on existing phrase
  const phraseOneWeight = portalTab.getByLabel('Weight for Lucid Dreams')
  await phraseOneWeight.fill('30')
  await phraseOneWeight.press('Enter')

  // Reorder phrase (move second phrase up)
  await portalTab.getByRole('button', { name: 'Move up Lucid Nights', exact: true }).click()
  const firstPhraseText = await portalTab.locator('.portal-phrase-row').first().innerText()
  assert.match(firstPhraseText, /Lucid Nights/)

  // Avatar Frames sub-tab: create with NEW badge, then toggle NEW badge off
  await portalTab.getByRole('tab', { name: /Avatar Frames/ }).click()
  await portalTab.getByLabel('Frame label').fill('Solar Halo')
  await portalTab.getByLabel('Frame template').selectOption('prism-halo')
  await portalTab.getByRole('button', { name: 'Publish frame', exact: true }).click()
  const frameCard = portalTab.locator('.portal-item-card', { hasText: 'Solar Halo' })
  await frameCard.waitFor()
  await shot('portal-frames')
  const newToggleBtn = frameCard.locator('.portal-new-toggle')
  assert.equal(await newToggleBtn.getAttribute('aria-pressed'), 'true')
  await newToggleBtn.click()
  await frameCard.locator('.portal-new-toggle', { hasText: '+ NEW' }).waitFor()

  // Animated Banners sub-tab: create banner
  await portalTab.getByRole('tab', { name: /Animated Banners/ }).click()
  await portalTab.getByLabel('Banner label').fill('Cyber Dusk')
  await portalTab.getByLabel('Banner template').selectOption('cyber-grid')
  await portalTab.getByRole('button', { name: 'Publish banner', exact: true }).click()
  await portalTab.locator('.portal-item-card', { hasText: 'Cyber Dusk' }).waitFor()
  await shot('portal-banners')

  // Animated Names sub-tab: verify English + Persian preview & create style
  await portalTab.getByRole('tab', { name: /Animated Names/ }).click()
  await portalTab.getByText('Lucid Player').first().waitFor()
  await portalTab.getByText('سروش').first().waitFor()
  await portalTab.getByLabel('Name style label').fill('Neon Prism')
  await portalTab.getByLabel('Name animation', { exact: true }).selectOption('rainbow')
  await portalTab.getByRole('button', { name: 'Publish name style', exact: true }).click()
  await portalTab.locator('.portal-item-card', { hasText: 'Neon Prism' }).waitFor()
  await shot('portal-names')

  // Smoke-check remaining Portal sub-tabs
  await portalTab.getByRole('tab', { name: /Banner Effects/ }).click()
  await portalTab.getByLabel('Effect label').waitFor()
  await portalTab.getByRole('tab', { name: /Themes & Camera/ }).click()
  await portalTab.getByLabel('Theme or background label').waitFor()
  await portalTab.getByRole('tab', { name: /Content & Extras/ }).click()
  await portalTab.getByLabel('Announcement title').waitFor()

  // Graceful Core upgrade banner when portalGet returns Unknown operation.
  await page.evaluate(() => window.__setPortalUnsupported(true))
  await portalTab.getByRole('button', { name: 'Refresh', exact: true }).click()
  await portalTab.getByRole('heading', { name: 'Core server upgrade required for Lucid Portal' }).waitFor()
  await portalTab.getByRole('button', { name: 'Upgrade Core', exact: true }).click()
  await page.getByRole('heading', { name: 'Upgrade the Lucid core' }).waitFor()
  await button('Cancel').click()
  await page.evaluate(() => window.__setPortalUnsupported(false))

  // 8. Lucid Diagnostic & Activity
  await button('Lucid Diagnostic').click()
  await page.getByText('Screen share dropped below 15 FPS').first().waitFor()
  await button('Load full telemetry').click()
  await page.locator('.diag-json').waitFor()
  await button('Activity').click()
  await page.getByText('Recent changes').waitFor()

  // Verify key IPC actions were called
  const calls = await page.evaluate(() => window.__panelCalls)
  assert.ok(calls.some((c) => c.name === 'helloLogin'), 'Expected helloLogin call')
  assert.ok(calls.some((c) => c.name === 'sshSaved' && c.body?.host === 'core.example.org'), 'Expected sshSaved call')
  assert.ok(calls.some((c) => c.op === 'nodeRename' && c.body?.nodeId === 0), 'Expected Primary Core rename call')
  assert.ok(calls.some((c) => c.name === 'probeCore' && c.body?.host === 'eu-core.example.org'), 'Expected probeCore call')
  assert.ok(calls.some((c) => c.op === 'coreAdd' && c.body?.host === 'eu-core.example.org'), 'Expected coreAdd call')
  assert.ok(calls.some((c) => c.op === 'setUpdateOrigin' && c.body?.kind === 'node' && c.body?.id === 1), 'Expected setUpdateOrigin call')
  assert.ok(calls.some((c) => c.op === 'syncUpdatesNow'), 'Expected syncUpdatesNow call')
  assert.ok(calls.some((c) => c.op === 'traffic' && c.body?.range === 'today'), 'Expected traffic today call')
  assert.ok(calls.some((c) => c.op === 'traffic' && c.body?.range === 'all'), 'Expected traffic all call')
  assert.ok(calls.some((c) => c.op === 'trafficReset' && c.body?.kind === 'node' && c.body?.id === 1), 'Expected single-server trafficReset call')
  assert.ok(calls.some((c) => c.op === 'trafficReset' && c.body?.kind === 'all'), 'Expected all-server trafficReset call')
  assert.ok(calls.some((c) => c.op === 'portalGet'), 'Expected portalGet call')
  assert.ok(calls.some((c) => c.op === 'portalLaunchSettings' && c.body?.mode === 'sequential'), 'Expected portalLaunchSettings call')
  assert.ok(calls.some((c) => c.op === 'portalPhraseSave' && c.body?.text === 'شب‌های لوسید'), 'Expected portalPhraseSave add call')
  assert.ok(calls.some((c) => c.op === 'portalPhraseSave' && c.body?.id === 'phrase-1' && c.body?.weight === 30), 'Expected portalPhraseSave weight call')
  assert.ok(calls.some((c) => c.op === 'portalPhraseReorder'), 'Expected portalPhraseReorder call')
  assert.ok(calls.some((c) => c.op === 'portalItemSave' && c.body?.section === 'frame' && c.body?.label === 'Solar Halo' && c.body?.isNew === true), 'Expected portalItemSave frame call')
  assert.ok(calls.some((c) => c.op === 'portalItemToggleNew' && c.body?.isNew === false), 'Expected portalItemToggleNew call')
  assert.ok(calls.some((c) => c.op === 'portalItemSave' && c.body?.section === 'scene' && c.body?.label === 'Cyber Dusk'), 'Expected portalItemSave banner call')
  assert.ok(calls.some((c) => c.op === 'portalItemSave' && c.body?.section === 'nameStyle' && c.body?.label === 'Neon Prism'), 'Expected portalItemSave nameStyle call')
  assert.deepEqual(errors, [])
  console.log(
    'Windows Hello sign-in, upgrade alert, saved SSH, multi-core, primary rename, update origin, Traffic tab, APP roles/badges, Lucid Portal CMS, Diagnostics, Activity and SSH form passed on local fixture.',
  )
} finally {
  await browser.close()
}
