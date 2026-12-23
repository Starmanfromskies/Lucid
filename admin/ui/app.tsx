import { Connection } from './Connection'
import { AppControl, NewRoleModal } from './AppControl'
import type { AccountSubscription } from './Subscriptions'
import {
  TrafficTab,
  type TrafficRange,
  type TrafficReport,
  type TrafficResetTarget,
} from './TrafficTab'
import { PortalTab, type PortalAdminState } from './PortalTab'
import { createRoot } from 'react-dom/client'
import { useState, useEffect, type FormEvent } from 'react'
import {
  Users,
  Server,
  Layers,
  History,
  RefreshCw,
  LogOut,
  Download,
  ShieldCheck,
  ArrowRight,
  Plus,
  Search,
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  Radio,
  Check,
  Copy,
  LockKeyhole,
  ChevronRight,
  SlidersHorizontal,
  Stethoscope,
  Fingerprint,
  Globe,
  AlertTriangle,
  Settings2,
  BarChart3,
  Sparkles,
} from 'lucide-react'
import { Clearwave } from '../../src/Clearwave'
import { RoleBadge } from '../../src/RoleBadge'
import {
  DEFAULT_ROLE_ID,
  type AppRole,
  type FeatureKey,
  type FeatureState,
  type RoleBadgeInfo,
} from '../../server/features.mjs'
import '@fontsource-variable/inter/index.css'
import './app.css'
type Data = Record<string, unknown>
declare global {
  interface Window {
    panel: { run: (name: string, body?: Data) => Promise<any>; status: (fn: (text: string) => void) => void }
  }
}
type AuthInfo = {
  hasSavedLogin: boolean
  username: string
  helloEnabled: boolean
  helloAvailable: boolean
  encryptionAvailable: boolean
  savedAt?: number
}
type Account = {
  id: number
  username: string
  displayName: string
  online: boolean
  suspended: number
  status: string
  sessions: number
  joined: number
  vip: number
  passUntil?: number
  bytes: number
  voice?: { voiceId: number }
  roleId?: string
  permanentRoleId?: string
  subscriptions?: AccountSubscription[]
  role?: RoleBadgeInfo | null
  featureOverrides?: Partial<Record<FeatureKey, FeatureState>>
}
type Group = {
  id: number
  owner: number
  name: string
  invite: string
  nodeId: number
  members: { userId: number; role: string; boosts: number }[]
  channels: { id: number; name: string; type: string }[]
}
type SyncStatus = {
  originHost?: string
  lastSyncAt?: number
  syncing?: boolean
  syncedVersion?: string
  error?: string
}
type MachineStats = {
  rx: number
  tx: number
  memory: number
  ram: number
  disk: number
  free: number
  load: number
  cores: number
  uptime: number
}
type Machine = {
  id: number
  host?: string
  name: string
  online: boolean
  calls: number
  relay?: boolean
  turn?: boolean
  connections?: number
  updates: boolean
  enabled: number
  region?: string
  syncHost?: string
  syncPort?: number
  sync?: SyncStatus
  stats?: MachineStats
}
type CoreMachine = {
  id: number
  name: string
  host: string
  port?: number
  syncHost?: string
  syncPort?: number
  region?: string
  priority?: number
  enabled: number | boolean
  updates: boolean
  primary: boolean
  online: boolean
  ms?: number
  coreVersion?: string
  coreHash?: string
  sync?: SyncStatus
  calls?: number
  stats?: MachineStats
}
type UpdateOrigin = {
  kind: 'core' | 'node'
  id: number
  host?: string
  port?: number
  name?: string
}
type UpgradeOutdated = {
  id: number
  name: string
  host: string
  currentVersion: string
  targetVersion: string
  primary: boolean
}
type UpgradeAlert = {
  needed: boolean
  bundledVersion: string
  bundledHash: string
  outdated: UpgradeOutdated[]
}
type DiagSummary = {
  id: number
  userId: number
  username?: string
  displayName?: string
  createdAt: number
  version: string
  platform: string
  trigger: string
  severity: 'healthy' | 'warning' | 'critical'
  summary: string
  findings: { code: string; severity: string; category?: string; title: string; detail: string }[]
  size?: number
}
type Dashboard = {
  owner: number
  legacy?: boolean
  coreVersion?: string
  coreHash?: string
  coreName?: string
  coreSync?: SyncStatus
  cores?: CoreMachine[]
  updateOrigin?: UpdateOrigin
  trafficPriority?: 'preferred-first' | 'nearest'
  upgradeAlert?: UpgradeAlert
  users: Account[]
  servers: Group[]
  nodes: Machine[]
  roles?: AppRole[]
  // Missing on cores before 1.0.50.
  subscriptions?: boolean
  diagnostics?: DiagSummary[]
  log: { id: number; at: number; actor: number; operation: string; target: string }[]
}
type RenameTarget = { kind: 'core' | 'node'; id: number; name: string }
type ConfigTarget = {
  kind: 'core' | 'node'
  id: number
  name: string
  region: string
  syncHost: string
  syncPort?: number
  priority?: number
}
type ProbeResult = {
  host: string
  port: number
  cert: string
  fingerprint: string
  health: { ok?: boolean; coreVersion?: string; coreName?: string; role?: string } | null
  healthError?: string
}
const bridge = window.panel
const pages = ['Accounts', 'Communities', 'Servers', 'Traffic', 'APP', 'Portal', 'Lucid Diagnostic', 'Activity']
const icons = [Users, Layers, Server, BarChart3, SlidersHorizontal, Sparkles, Stethoscope, History]
const bytes = (v: number) =>
  v == null ? '—' : v >= 1e9 ? (v / 1e9).toFixed(2) + ' GB' : (v / 1e6).toFixed(1) + ' MB'
const date = (v: number) =>
  v ? new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'
function fields(e: FormEvent<HTMLFormElement>) {
  e.preventDefault()
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
}
function Brand() {
  return (
    <div className="brand">
      <Clearwave size={34} />
      lucid <small>Admin</small>
    </div>
  )
}
function Input({
  label,
  name,
  type = 'text',
  value = '',
  optional = false,
  hint = '',
}: {
  label: string
  name: string
  type?: string
  value?: string | number
  optional?: boolean
  hint?: string
}) {
  return (
    <label>
      {label}
      <input
        required={!optional}
        autoComplete="off"
        type={type}
        name={name}
        defaultValue={value}
        placeholder={hint}
      />
    </label>
  )
}
function Meter({ label, value, total }: { label: string; value: number; total: number }) {
  return (
    <div className="meter">
      <div>
        {label}
        <b>
          {bytes(value)} / {bytes(total)}
        </b>
      </div>
      <progress value={value} max={total} />
    </div>
  )
}
function syncLabel(isOrigin: boolean, sync?: SyncStatus) {
  if (isOrigin) {
    return sync?.syncedVersion ? { text: 'Serving v' + sync.syncedVersion, cls: 'sync-origin' } : null
  }
  if (!sync) return null
  if (sync.syncing) return { text: 'Syncing…', cls: 'sync-busy' }
  if (sync.error) return { text: 'Sync error: ' + sync.error, cls: 'sync-err' }
  if (sync.syncedVersion)
    return {
      text: 'Synced v' + sync.syncedVersion + (sync.originHost ? ' from ' + sync.originHost : ''),
      cls: 'sync-ok',
    }
  return null
}
function App() {
  const [info, about] = useState({ version: '', core: '', activeCore: '' }),
    [data, load] = useState<Dashboard>(),
    [page, go] = useState(0),
    [chosen, pick] = useState(0)
  const [authInfo, setAuthInfo] = useState<AuthInfo>({
    hasSavedLogin: false,
    username: '',
    helloEnabled: false,
    helloAvailable: false,
    encryptionAvailable: false,
  })
  const [usePasswordForm, setUsePasswordForm] = useState(false)
  const [rememberCreds, setRememberCreds] = useState(true)
  const [enableHello, setEnableHello] = useState(true)
  const [upgradeSnoozed, setUpgradeSnoozed] = useState(false)
  const [sshTargetHost, setSshTargetHost] = useState('')
  const [renameTarget, setRenameTarget] = useState<RenameTarget | null>(null)
  const [configTarget, setConfigTarget] = useState<ConfigTarget | null>(null)
  const [coreForm, setCoreForm] = useState({
    name: '',
    host: '',
    port: '443',
    region: 'Foreign (Unlimited)',
    priority: '100',
    syncHost: '',
    syncPort: '',
    cert: '',
  })
  const [probeResult, setProbeResult] = useState<ProbeResult | null>(null)
  const [probeBusy, setProbeBusy] = useState(false)
  const [probeErr, setProbeErr] = useState('')
  const [query, search] = useState(''),
    [filter, show] = useState('All'),
    [modal, open] = useState(''),
    [error, fail] = useState(''),
    [busy, wait] = useState(''),
    [update, offer] = useState<{ version: string; size: number }>(),
    [notice, tell] = useState('')
  const [confirm, ask] = useState<{ title: string; body: Data; name: string }>()
  const [appFocusUser, setAppFocusUser] = useState<number>()
  const [diagDetail, setDiagDetail] = useState<any>(null)
  const [diagCopied, setDiagCopied] = useState(false)
  const [trafficReport, setTrafficReport] = useState<TrafficReport | null>(null)
  const [trafficRange, setTrafficRange] = useState<TrafficRange>('30d')
  const [trafficBusy, setTrafficBusy] = useState(false)
  const [trafficUnsupported, setTrafficUnsupported] = useState(false)
  const [portalState, setPortalState] = useState<PortalAdminState | null>(null)
  const [portalBusy, setPortalBusy] = useState(false)
  const [portalUnsupported, setPortalUnsupported] = useState(false)
  const [diagFilter, setDiagFilter] = useState<'all' | 'app' | 'network' | 'hardware'>('all')
  async function loadPortal(background = false) {
    if (!background) {
      setPortalBusy(true)
      fail('')
    }
    try {
      const reply = (await bridge.run('manage', { op: 'portalGet' })) as PortalAdminState
      setPortalUnsupported(false)
      if (reply && typeof reply === 'object' && 'launch' in reply && Array.isArray(reply.items)) {
        setPortalState(reply)
      }
    } catch (e) {
      const message = (e as Error).message.split('Error: ').at(-1) ?? 'Failed to load Lucid Portal.'
      if (/Unknown operation/i.test(message)) {
        setPortalUnsupported(true)
        setPortalState(null)
      } else if (/Please sign in again|current Lucid owner/.test(message)) {
        load(undefined)
        open('')
        ask(undefined)
      } else if (!background) {
        fail(message)
      }
    } finally {
      if (!background) setPortalBusy(false)
    }
  }
  async function runPortalOp(op: string, body: Data = {}, successMessage?: string) {
    setPortalBusy(true)
    fail('')
    tell('')
    try {
      const reply = await bridge.run('manage', { op, ...body })
      if (reply && typeof reply === 'object' && 'launch' in reply && Array.isArray(reply.items)) {
        setPortalState(reply as PortalAdminState)
        setPortalUnsupported(false)
      }
      if (successMessage) tell(successMessage)
      return reply
    } catch (e) {
      const message = (e as Error).message.split('Error: ').at(-1) ?? 'Portal operation failed.'
      if (/Unknown operation/i.test(message)) {
        setPortalUnsupported(true)
        setPortalState(null)
      } else if (/Please sign in again|current Lucid owner/.test(message)) {
        load(undefined)
        open('')
        ask(undefined)
      } else {
        fail(message)
      }
      return null
    } finally {
      setPortalBusy(false)
    }
  }
  // An operation that answers with data of its own instead of the dashboard.
  async function fetchData(op: string, body: Data = {}) {
    const quiet = op === 'codesList'
    if (!quiet) {
      if (busy) return null
      wait('Working…')
      fail('')
      tell('')
    }
    try {
      return await bridge.run('manage', { op, ...body })
    } catch (e) {
      const message = (e as Error).message.split('Error: ').at(-1) ?? 'Operation failed.'
      if (/Please sign in again|current Lucid owner/.test(message)) load(undefined)
      fail(message)
      return null
    } finally {
      if (!quiet) wait('')
    }
  }
  function confirmPortalOp(title: string, op: string, body: Data = {}) {
    ask({ title, name: 'manage', body: { op, ...body } })
  }
  async function loadTraffic(range: TrafficRange = trafficRange, background = false) {
    if (!background) {
      setTrafficBusy(true)
      fail('')
    }
    try {
      const reply = (await bridge.run('manage', { op: 'traffic', range })) as TrafficReport
      setTrafficUnsupported(false)
      if (reply && typeof reply === 'object' && Array.isArray(reply.servers)) {
        setTrafficReport(reply)
      }
    } catch (e) {
      const message = (e as Error).message.split('Error: ').at(-1) ?? 'Failed to load traffic.'
      if (/Unknown operation/i.test(message)) {
        setTrafficUnsupported(true)
        setTrafficReport(null)
      } else if (/Please sign in again|current Lucid owner/.test(message)) {
        load(undefined)
        open('')
        ask(undefined)
      } else if (!background) {
        fail(message)
      }
    } finally {
      if (!background) setTrafficBusy(false)
    }
  }
  function handleTrafficReset(target: TrafficResetTarget) {
    const title =
      target.kind === 'all'
        ? 'Reset persistent traffic counters for all servers and users? Stored daily and lifetime totals will be cleared.'
        : 'Reset persistent traffic counters for ' + target.label + '?'
    ask({
      title,
      name: 'manage',
      body: {
        op: 'trafficReset',
        kind: target.kind,
        ...(target.id != null ? { id: target.id } : {}),
        range: trafficRange,
      },
    })
  }
  function refreshAuthInfo() {
    void bridge
      .run('authInfo')
      .then((res) => {
        if (!res) return
        setAuthInfo(res)
        if (!res.hasSavedLogin) setUsePasswordForm(false)
      })
      .catch(() => {})
  }
  async function run(name: string, body?: Data, background = false) {
    if (busy) return
    if (!background) {
      wait('Working…')
      fail('')
      tell('')
    }
    try {
      const reply = await bridge.run(name, body)
      if (name === 'check') {
        offer(reply ?? undefined)
        if (!reply && !background) tell('Up to date.')
        return
      }
      if (name === 'manage' && body?.op === 'trafficReset') {
        if (reply && typeof reply === 'object' && Array.isArray(reply.servers)) {
          setTrafficReport(reply as TrafficReport)
          setTrafficUnsupported(false)
        }
        if (!background) {
          open('')
          ask(undefined)
          tell('Traffic counters reset.')
        }
        return
      }
      if (name === 'manage' && typeof body?.op === 'string' && body.op.startsWith('portal')) {
        if (reply && typeof reply === 'object' && 'launch' in reply && Array.isArray(reply.items)) {
          setPortalState(reply as PortalAdminState)
          setPortalUnsupported(false)
        }
        if (!background) {
          open('')
          ask(undefined)
          tell('Portal updated.')
        }
        return
      }
      if (reply?.upgraded) {
        load(undefined)
        setTrafficReport(null)
        setTrafficUnsupported(false)
        setPortalState(null)
        setPortalUnsupported(false)
        setUpgradeSnoozed(false)
        tell('Core updated. Sign in again.')
      } else if (name === 'logout' || !reply) {
        load(undefined)
        setTrafficReport(null)
        setTrafficUnsupported(false)
        setPortalState(null)
        setPortalUnsupported(false)
        setUpgradeSnoozed(false)
        refreshAuthInfo()
      } else {
        load(reply)
        if (['login', 'helloLogin', 'savedLogin'].includes(name)) {
          setUpgradeSnoozed(false)
          refreshAuthInfo()
        }
      }
      if (!background) {
        open('')
        ask(undefined)
        if (['manage', 'remote'].includes(name) && !reply?.upgraded) {
          tell(body?.op === 'syncUpdatesNow' ? 'Update sync triggered.' : 'Changes saved.')
        }
      }
    } catch (e) {
      const message = (e as Error).message.split('Error: ').at(-1) ?? 'Operation failed.'
      if (/Please sign in again|current Lucid owner/.test(message)) {
        load(undefined)
        open('')
        ask(undefined)
      }
      if (!background || name !== 'check') fail(message)
    } finally {
      if (!background) wait('')
    }
  }
  useEffect(() => {
    bridge.status((value) => {
      if (/^Downloading \d+%$/.test(value)) wait(value)
      else window.dispatchEvent(new CustomEvent('lucid-progress', { detail: value }))
    })
    void bridge.run('info').then(about)
    refreshAuthInfo()
    void run('check', undefined, true)
  }, [])
  const signedIn = Boolean(data && !data.legacy)
  useEffect(() => {
    if (!signedIn || page !== 3) return
    void loadTraffic(trafficRange, false)
  }, [signedIn, page, trafficRange])
  useEffect(() => {
    if (!signedIn || page !== 5) return
    void loadPortal(false)
  }, [signedIn, page])
  useEffect(() => {
    if (!data || data.legacy || busy || modal || confirm) return
    const timer = setInterval(() => {
      void run('refresh', undefined, true).then(() => {
        if (page === 3) void loadTraffic(trafficRange, true)
      })
    }, 20000)
    return () => clearInterval(timer)
  }, [data, busy, modal, confirm, page, trafficRange])
  async function forgetSavedLogin() {
    fail('')
    try {
      const next = await bridge.run('forgetLogin')
      if (next) setAuthInfo(next)
      setUsePasswordForm(false)
      tell('Saved credentials removed from this PC.')
    } catch (e) {
      fail((e as Error).message)
    }
  }
  function openAddCore() {
    setCoreForm({
      name: '',
      host: '',
      port: '443',
      region: 'Foreign (Unlimited)',
      priority: '100',
      syncHost: '',
      syncPort: '',
      cert: '',
    })
    setProbeResult(null)
    setProbeErr('')
    add('Add Core')
  }
  async function fetchCoreCert() {
    const host = coreForm.host.trim()
    const port = Number(coreForm.port) || 443
    if (!host) {
      setProbeErr('Enter the Core host first.')
      return
    }
    setProbeBusy(true)
    setProbeErr('')
    try {
      const res: ProbeResult = await bridge.run('probeCore', { host, port })
      setProbeResult(res)
      setCoreForm((prev) => ({
        ...prev,
        cert: res.cert,
        name: prev.name || res.health?.coreName || '',
      }))
    } catch (e) {
      setProbeResult(null)
      setProbeErr((e as Error).message.split('Error: ').at(-1) ?? 'Could not fetch TLS certificate.')
    } finally {
      setProbeBusy(false)
    }
  }
  function change(op: string, b: Data = {}, title?: string) {
    if (title) ask({ title, body: { op, ...b }, name: 'manage' })
    else void run('manage', { op, ...b })
  }
  function reset(index: number) {
    go(index)
    pick(0)
    setAppFocusUser(undefined)
    setDiagDetail(null)
    search('')
    show('All')
    fail('')
    tell('')
  }
  const status = (
    <>
      {(busy || error || notice) && (
        <div className={error ? 'alert' : 'notice'} role="status">
          {busy || error || notice}
        </div>
      )}
    </>
  )
  const version = (
    <button
      className="version"
      disabled={!!busy}
      onClick={() =>
        update
          ? ask({
              title:
                'Download ' +
                bytes(update.size) +
                ' for version ' +
                update.version +
                ' and restart Lucid Admin?',
              name: 'install',
              body: {},
            })
          : run('check')
      }
    >
      {update ? <Download /> : <RefreshCw />}
      {update ? 'Install ' + update.version + ' · ' + bytes(update.size) : 'Version ' + info.version}
    </button>
  )
  const users = data?.users ?? [],
    groups = data?.servers ?? [],
    nodes = data?.nodes ?? [],
    roles = data?.roles ?? []
  const primaryNode = nodes.find((n) => n.id === 0)
  const coreList: CoreMachine[] =
    Array.isArray(data?.cores) && data.cores.length > 0
      ? data.cores.map((c) =>
          c.id === 0 && primaryNode
            ? {
                ...c,
                stats: c.stats ?? primaryNode.stats,
                calls: c.calls ?? primaryNode.calls,
                sync: c.sync ?? data.coreSync ?? primaryNode.sync,
              }
            : c,
        )
      : primaryNode
        ? [
            {
              id: 0,
              name: data?.coreName || primaryNode.name || 'Core',
              host: primaryNode.host || info.core,
              port: 443,
              region: primaryNode.region,
              syncHost: primaryNode.syncHost,
              syncPort: primaryNode.syncPort,
              priority: 0,
              enabled: 1,
              updates: primaryNode.updates,
              primary: true,
              online: primaryNode.online,
              coreVersion: data?.coreVersion,
              coreHash: data?.coreHash,
              sync: data?.coreSync ?? primaryNode.sync,
              calls: primaryNode.calls,
              stats: primaryNode.stats,
            },
          ]
        : []
  const mediaNodes = nodes.filter((n) => n.id !== 0)
  const activeOrigin: UpdateOrigin =
    data?.updateOrigin ??
    (() => {
      const originCore = coreList.find((c) => c.updates)
      if (originCore)
        return {
          kind: 'core' as const,
          id: originCore.id,
          host: originCore.host,
          port: originCore.port ?? 443,
          name: originCore.name,
        }
      const originNode = mediaNodes.find((n) => n.updates)
      if (originNode)
        return {
          kind: 'node' as const,
          id: originNode.id,
          host: originNode.host,
          name: originNode.name,
        }
      return { kind: 'core' as const, id: 0, host: info.core, name: coreList[0]?.name || 'Core' }
    })()
  const isOriginServer = (kind: 'core' | 'node', id: number, flag?: boolean) =>
    data?.updateOrigin ? data.updateOrigin.kind === kind && data.updateOrigin.id === id : Boolean(flag)
  const trafficPriority = data?.trafficPriority ?? 'preferred-first'
  const name = (id: number) => users.find((u) => u.id === id)?.username ?? '#' + id
  const vip = (u: Account) => !!u.vip || u.id === data?.owner
  const list = users.filter(
    (u) =>
      (u.username + ' ' + u.displayName + ' ' + u.id).toLowerCase().includes(query.toLowerCase()) &&
      (filter === 'All' ||
        (filter === 'Online' && u.online) ||
        (filter === 'VIP' && (vip(u) || u.passUntil)) ||
        (filter === 'Suspended' && u.suspended)),
  )
  const u = list.find((a) => a.id === chosen) ?? list[0],
    g = groups.find((a) => a.id === chosen) ?? groups[0]
  const uid = u?.id,
    me = data?.owner === uid
  const groupOptions = groups.map((s) => (
    <option key={s.id} value={s.id}>
      {s.name}
    </option>
  ))
  const add = (title: string) => {
    fail('')
    tell('')
    open(title)
  }
  function account() {
    if (!u) return <div className="empty">No matching accounts</div>
    const user = { userId: uid }
    const actions = (op: string, title: string, body: Data = {}) =>
      change(op, { ...user, ...body }, title + ' @' + u.username + '?')
    const other = groups.filter((s) => !s.members.some((m) => m.userId === uid))
    return (
      <section className="detail" key={uid}>
        <div className="identity">
          <div className="avatar">{u.displayName.slice(0, 1)}</div>
          <div>
            <h2>{u.displayName}</h2>
            <small>
              @{u.username} · ID {uid}
            </small>
          </div>
          {u.role && <RoleBadge role={u.role} compact forceShow />}
          {me && <em>Owner</em>}
        </div>
        <div className="facts">
          {[
            ['Joined', date(u.joined)],
            ['Sessions', u.sessions],
            ['Large files', bytes(u.bytes)],
          ].map(([a, b]) => (
            <div key={a}>
              {a}
              <strong>{b}</strong>
            </div>
          ))}
        </div>
        <form onSubmit={(e) => change('profile', { ...user, ...fields(e) })}>
          <Input name="displayName" label="Display name" value={u.displayName} />
          <Input name="status" label="Status" value={u.status} optional />
          <div className="row">
            <button className="primary">
              <Check />
              Save
            </button>
            <button type="button" onClick={() => actions('clearProfile', 'Reset all profiles for')}>
              Reset profiles
            </button>
          </div>
        </form>
        <h3>Access & benefits</h3>
        {u.passUntil && <p>VIP pass until {date(u.passUntil)}</p>}
        {roles.length > 0 && (
          <div className="row app-inline-role">
            <label>
              App role
              <select
                aria-label="Account role"
                disabled={!!busy}
                value={u.permanentRoleId ?? u.roleId ?? DEFAULT_ROLE_ID}
                onChange={(e) => change('userRole', { ...user, roleId: e.target.value })}
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.badgeEmoji ? r.badgeEmoji + ' ' : ''}
                    {r.name}
                    {r.isDefault ? ' (Default)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => {
                setAppFocusUser(uid)
                go(4)
              }}
            >
              <SlidersHorizontal />
              Manage APP features
            </button>
          </div>
        )}
        <div className="row">
          {!me && (
            <button
              onClick={() =>
                actions('vip', u.vip ? 'Revoke VIP from' : 'Grant permanent VIP to', { vip: !u.vip })
              }
            >
              {u.vip ? 'Remove VIP' : 'Grant VIP'}
            </button>
          )}
          {!vip(u) && (
            <button
              onClick={() =>
                actions('pass', u.passUntil ? 'Revoke pass for' : 'Give a 14-day pass to', {
                  revoke: !!u.passUntil,
                })
              }
            >
              {u.passUntil ? 'Revoke pass' : '14-day pass'}
            </button>
          )}
          <button onClick={() => actions('unlock', 'Clear login lockout for')}>Unlock login</button>
          {u.voice && (
            <button onClick={() => actions('disconnect', 'Disconnect from voice for')}>End call</button>
          )}
          {!me && <button onClick={() => add('Reset password')}>Reset password</button>}
          <button onClick={() => actions('logout', 'End all sessions for', { self: data?.owner })}>
            Sign out all
          </button>
          {!me && (
            <button
              className="danger"
              onClick={() =>
                actions(
                  u.suspended ? 'resume' : 'suspend',
                  u.suspended ? 'Restore access for' : 'Suspend and sign out',
                )
              }
            >
              {u.suspended ? 'Restore' : 'Suspend'}
            </button>
          )}
        </div>
        <h3>Memberships</h3>
        {groups.map((s) => {
          const m = s.members.find((m) => m.userId === uid)
          if (!m) return null
          const b = { serverId: s.id },
            admin = m.role === 'admin'
          return (
            <div key={s.id} className="membership">
              <b>{s.name}</b> · {m.role} · {m.boosts} boosts
              <div className="row">
                {m.role !== 'owner' && (
                  <>
                    <button
                      onClick={() =>
                        actions('role', admin ? 'Demote' : 'Promote to admin', {
                          ...b,
                          role: admin ? 'member' : 'admin',
                        })
                      }
                    >
                      {admin ? 'Demote' : 'Promote'}
                    </button>
                    <button
                      onClick={() =>
                        actions(
                          'transfer',
                          'Transfer ownership of ' +
                            s.name +
                            (s.id === groups[0].id ? ' and Lucid Admin' : '') +
                            ' to',
                          b,
                        )
                      }
                    >
                      Transfer
                    </button>
                    <button
                      className="danger"
                      onClick={() => actions('kick', 'Kick from ' + s.name + ' and rotate invite for', b)}
                    >
                      Kick
                    </button>
                  </>
                )}
                <button onClick={() => actions('boost', 'Add boost to ' + s.name + ' from', b)}>Boost</button>
                {!!m.boosts && (
                  <button onClick={() => actions('boost', 'Remove boost from', { ...b, remove: true })}>
                    Unboost
                  </button>
                )}
                <button onClick={() => actions('clearProfile', 'Reset ' + s.name + ' profile for', b)}>
                  Reset look
                </button>
              </div>
            </div>
          )
        })}
        {!!other.length && (
          <form
            className="row"
            onSubmit={(e) =>
              actions('addMember', 'Add to community', { serverId: Number(fields(e).serverId) })
            }
          >
            <select aria-label="Community" name="serverId">
              {other.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button>Add member</button>
          </form>
        )}
      </section>
    )
  }
  function community() {
    if (!g) return null
    const b = { serverId: g.id }
    return (
      <section className="detail" key={g.id}>
        <h2>{g.name}</h2>
        <p>
          Owned by @{name(g.owner)} · {g.members.length} members
        </p>
        <form
          onSubmit={(e) => {
            const f = fields(e)
            change('editServer', { ...b, name: f.name, nodeId: Number(f.nodeId) })
          }}
        >
          <Input label="Community name" name="name" value={g.name} />
          <label>
            Preferred call server
            <select name="nodeId" defaultValue={g.nodeId}>
              <option value={-1}>Automatic</option>
              {nodes
                .filter((n) => !n.id || n.enabled)
                .map((n) => (
                  <option value={n.id} key={n.id}>
                    {n.name}
                  </option>
                ))}
            </select>
          </label>
          <button className="primary">Save changes</button>
        </form>
        <h3>Invitation</h3>
        <div className="row">
          <input aria-label="Invite code" readOnly value={g.invite} />
          <button onClick={() => change('invite', b, 'Invalidate this invite and create a new code?')}>
            Rotate
          </button>
        </div>
        <h3>Channels</h3>
        {g.channels.map((c) => (
          <div className="line" key={c.id}>
            {c.type === 'voice' ? <Radio /> : '#'} {c.name}
            <button
              className="danger"
              onClick={() =>
                change(
                  'deleteChannel',
                  { ...b, channelId: c.id },
                  'Delete ' + c.name + ' and all messages and files?',
                )
              }
            >
              Delete
            </button>
          </div>
        ))}
        <form className="row" onSubmit={(e) => change('createChannel', { ...b, ...fields(e) })}>
          <input aria-label="Channel name" required name="name" placeholder="Channel name" />
          <select name="type">
            <option>text</option>
            <option>voice</option>
          </select>
          <button>Add</button>
        </form>
        {groups[0].id !== g.id && (
          <button
            className="danger"
            onClick={() =>
              change(
                'deleteServer',
                b,
                'Permanently delete ' + g.name + ' and all channels, messages and attachments?',
              )
            }
          >
            Delete community
          </button>
        )}
      </section>
    )
  }
  function coreCard(c: CoreMachine) {
    const isPrimary = Boolean(c.primary || c.id === 0)
    const isOrigin = isOriginServer('core', c.id, c.updates)
    const enabled = c.enabled !== 0 && c.enabled !== false
    const sync = syncLabel(isOrigin, c.sync)
    const s = c.stats
    return (
      <section className="machine" key={'core-' + c.id} data-core-id={c.id}>
        <div className="line">
          <div className="nodeIcon">
            <Server />
          </div>
          <div>
            <h2>{c.name}</h2>
            <small>
              {c.host}
              {c.port && c.port !== 443 ? ':' + c.port : ''}
              {c.ms ? ' · ' + c.ms + ' ms' : ''}
            </small>
          </div>
          <span className={c.online && enabled ? 'good' : ''}>
            ● {!isPrimary && !enabled ? 'Disabled' : c.online ? 'Online' : 'Offline'}
          </span>
        </div>
        <div className="row badges">
          <em>{isPrimary ? 'Primary core' : 'Failover core'}</em>
          {isOrigin && <em className="badge-origin">Update &amp; traffic origin</em>}
          {c.region && <em className="badge-region">{c.region}</em>}
          {c.coreVersion && <em className="badge-ver">v{c.coreVersion}</em>}
          {!isPrimary && <small>Priority {c.priority ?? 100}</small>}
          {sync && <em className={sync.cls}>{sync.text}</em>}
          {typeof c.calls === 'number' && <small>{c.calls} active rooms</small>}
        </div>
        {c.syncHost && (
          <small className="sync-meta">
            Internal sync: {c.syncHost}
            {c.syncPort ? ':' + c.syncPort : ''}
          </small>
        )}
        {s && (
          <>
            <div className="traffic">
              <div>
                <ArrowDownLeft /> Received<strong>{bytes(s.rx)}</strong>
              </div>
              <div>
                <ArrowUpRight /> Sent<strong>{bytes(s.tx)}</strong>
              </div>
            </div>
            <Meter label="Memory" value={s.memory} total={s.ram} />
            <Meter label="Disk" value={s.disk - s.free} total={s.disk} />
            <p>
              Load {s.load.toFixed(2)} · {s.cores} CPUs · Up {Math.floor(s.uptime / 3600)}h
            </p>
          </>
        )}
        <div className="row">
          <button
            onClick={() => {
              setRenameTarget({ kind: 'core', id: c.id, name: c.name })
              add('Rename server')
            }}
          >
            Rename
          </button>
          <button
            onClick={() => {
              setSshTargetHost(c.host || info.core)
              add('Upgrade core')
            }}
          >
            Upgrade core
          </button>
          <button
            onClick={() => {
              setSshTargetHost(c.host || info.core)
              add('Publish update')
            }}
          >
            Publish update
          </button>
          {!isOrigin && c.online && enabled && (
            <button
              onClick={() =>
                change(
                  'setUpdateOrigin',
                  { kind: 'core', id: c.id, trafficPriority },
                  'Use ' + c.name + ' as the preferred update & traffic origin?',
                )
              }
            >
              Use for updates &amp; traffic
            </button>
          )}
          <button
            onClick={() => {
              setConfigTarget({
                kind: 'core',
                id: c.id,
                name: c.name,
                region: c.region || '',
                syncHost: c.syncHost || '',
                syncPort: c.syncPort,
                priority: c.priority ?? (isPrimary ? 0 : 100),
              })
              add('Configure server')
            }}
          >
            <Settings2 />
            Configure
          </button>
          {!isPrimary && (
            <>
              <button
                disabled={isOrigin}
                onClick={() =>
                  change('coreToggle', { coreId: c.id }, (enabled ? 'Disable ' : 'Enable ') + c.name + '?')
                }
              >
                {enabled ? 'Disable' : 'Enable'}
              </button>
              <button
                disabled={isOrigin}
                className="danger"
                onClick={() =>
                  change(
                    'coreRemove',
                    { coreId: c.id },
                    'Remove failover core ' + c.name + ' from Lucid? Its services will stay installed.',
                  )
                }
              >
                Remove
              </button>
            </>
          )}
        </div>
      </section>
    )
  }
  function machine(n: Machine) {
    const s = n.stats,
      b = { nodeId: n.id }
    const isOrigin = isOriginServer('node', n.id, n.updates)
    const sync = syncLabel(isOrigin, n.sync)
    return (
      <section className="machine" key={n.id} data-node-id={n.id}>
        <div className="line">
          <div className="nodeIcon">
            <Server />
          </div>
          <div>
            <h2>{n.name}</h2>
            <small>{n.host ?? info.core}</small>
          </div>
          <span className={n.online ? 'good' : ''}>
            ● {n.id && !n.enabled ? 'Disabled' : n.online ? 'Online' : 'Offline'}
          </span>
        </div>
        <div className="row badges">
          {isOrigin && <em className="badge-origin">Update &amp; traffic origin</em>}
          {n.region && <em className="badge-region">{n.region}</em>}
          {!!n.id && n.relay && (
            <em>
              {n.turn ? 'Chat + media relay' : 'Chat relay'} · {n.connections ?? 0} links
            </em>
          )}
          {sync && <em className={sync.cls}>{sync.text}</em>}
          <small>{n.calls} active rooms</small>
        </div>
        {n.syncHost && (
          <small className="sync-meta">
            Internal sync: {n.syncHost}
            {n.syncPort ? ':' + n.syncPort : ''}
          </small>
        )}
        {s ? (
          <>
            <div className="traffic">
              <div>
                <ArrowDownLeft /> Received<strong>{bytes(s.rx)}</strong>
              </div>
              <div>
                <ArrowUpRight /> Sent<strong>{bytes(s.tx)}</strong>
              </div>
            </div>
            <Meter label="Memory" value={s.memory} total={s.ram} />
            <Meter label="Disk" value={s.disk - s.free} total={s.disk} />
            <p>
              Load {s.load.toFixed(2)} · {s.cores} CPUs · Up {Math.floor(s.uptime / 3600)}h
            </p>
          </>
        ) : (
          <p className="empty">Waiting for the server to report.</p>
        )}
        <div className="row">
          <button
            onClick={() => {
              pick(n.id)
              setSshTargetHost(n.host ?? info.core)
              add('Publish update')
            }}
          >
            Publish update
          </button>
          <button
            onClick={() => {
              pick(n.id)
              setSshTargetHost(n.host ?? info.core)
              add('Upgrade relay')
            }}
          >
            Upgrade relay
          </button>
          {!isOrigin && n.online && !!n.enabled && (
            <button
              onClick={() =>
                change(
                  'setUpdateOrigin',
                  { kind: 'node', id: n.id, trafficPriority },
                  'Use ' + n.name + ' as the preferred update & traffic origin?',
                )
              }
            >
              Use for updates &amp; traffic
            </button>
          )}
          <button
            onClick={() => {
              setConfigTarget({
                kind: 'node',
                id: n.id,
                name: n.name,
                region: n.region || '',
                syncHost: n.syncHost || '',
                syncPort: n.syncPort,
              })
              add('Configure server')
            }}
          >
            <Settings2 />
            Configure
          </button>
          <button
            onClick={() => {
              pick(n.id)
              setRenameTarget({ kind: 'node', id: n.id, name: n.name })
              add('Rename server')
            }}
          >
            Rename
          </button>
          <button
            disabled={isOrigin}
            onClick={() => change('nodeToggle', b, (n.enabled ? 'Disable ' : 'Enable ') + n.name + '?')}
          >
            {n.enabled ? 'Disable' : 'Enable'}
          </button>
          <button
            disabled={isOrigin}
            className="danger"
            onClick={() =>
              change(
                'nodeRemove',
                b,
                'Remove ' + n.name + ' from Lucid? Its services will stay installed.',
              )
            }
          >
            Remove
          </button>
        </div>
      </section>
    )
  }
  const boot = !!data?.legacy
  const showUpgradePopup = Boolean(
    data && !boot && data.upgradeAlert?.needed && !upgradeSnoozed && !modal && !confirm,
  )
  const form = modal || boot
  const publishing = modal === 'Publish update'
  const gateway = modal === 'Upgrade relay'
  const upgrade = boot || modal === 'Upgrade core'
  const ssh = modal === 'Add server' || upgrade || publishing || gateway
  const overlay = confirm || form || showUpgradePopup
  const originRegion =
    activeOrigin.kind === 'core'
      ? coreList.find((c) => c.id === activeOrigin.id)?.region
      : mediaNodes.find((n) => n.id === activeOrigin.id)?.region
  const syncTargets = [
    ...coreList.filter((c) => !isOriginServer('core', c.id, c.updates)),
    ...mediaNodes.filter((n) => !isOriginServer('node', n.id, n.updates)),
  ]
  const syncedCount = syncTargets.filter((t) => Boolean(t.sync?.syncedVersion && !t.sync?.error)).length
  const syncingCount = syncTargets.filter((t) => Boolean(t.sync?.syncing)).length
  const syncErrorCount = syncTargets.filter((t) => Boolean(t.sync?.error)).length
  return (
    <>
      {!data || boot ? (
        <main className="welcome">
          <div className="welcomeArt">
            <Brand />
            <div>
              <Clearwave size={155} />
              <h1>Lucid Admin</h1>
              <p>Accounts, communities and call servers.</p>
            </div>
            {version}
          </div>
          {!boot &&
            (authInfo.hasSavedLogin && !usePasswordForm ? (
              <div className="saved-login-card">
                <ShieldCheck size={32} />
                <h1>Welcome back</h1>
                <p>
                  Signed in previously as <strong>@{authInfo.username}</strong>
                </p>
                {!overlay && status}
                {authInfo.helloEnabled && authInfo.helloAvailable ? (
                  <button
                    type="button"
                    className="primary"
                    disabled={!!busy}
                    onClick={() => run('helloLogin')}
                  >
                    <Fingerprint />
                    Sign in with Windows Hello
                  </button>
                ) : !authInfo.helloEnabled ? (
                  <button
                    type="button"
                    className="primary"
                    disabled={!!busy}
                    onClick={() => run('savedLogin')}
                  >
                    Sign in as {authInfo.username} <ArrowRight />
                  </button>
                ) : (
                  <div className="notice">
                    Windows Hello is currently unavailable on this PC. Sign in with your password instead.
                  </div>
                )}
                <div className="saved-login-links">
                  <button type="button" disabled={!!busy} onClick={() => setUsePasswordForm(true)}>
                    Use password instead
                  </button>
                  <button type="button" disabled={!!busy} onClick={forgetSavedLogin}>
                    Forget saved credentials
                  </button>
                </div>
                <small>
                  <LockKeyhole />
                  {info.activeCore || info.core}
                </small>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  const f = fields(e)
                  void run('login', {
                    ...f,
                    remember: authInfo.encryptionAvailable && rememberCreds,
                    enableHello:
                      authInfo.encryptionAvailable && rememberCreds && authInfo.helloAvailable && enableHello,
                  })
                }}
              >
                <ShieldCheck size={32} />
                <h1>Owner sign-in</h1>
                <p>Use the account that owns your first Lucid community.</p>
                <Input label="Username" name="username" value={authInfo.username} />
                <Input label="Password" name="password" type="password" />
                {authInfo.encryptionAvailable && (
                  <div className="auth-remember">
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={rememberCreds}
                        onChange={(e) => setRememberCreds(e.target.checked)}
                      />
                      Save credentials on this PC
                    </label>
                    {rememberCreds && authInfo.helloAvailable && (
                      <label className="check nested-check">
                        <input
                          type="checkbox"
                          checked={enableHello}
                          onChange={(e) => setEnableHello(e.target.checked)}
                        />
                        Require Windows Hello (PIN)
                      </label>
                    )}
                  </div>
                )}
                {!overlay && status}
                <button className="primary" disabled={!!busy}>
                  Sign in <ArrowRight />
                </button>
                {authInfo.hasSavedLogin && (
                  <button type="button" disabled={!!busy} onClick={() => setUsePasswordForm(false)}>
                    Back to saved account
                  </button>
                )}
                <small>
                  <LockKeyhole />
                  {info.activeCore || info.core}
                </small>
              </form>
            ))}
        </main>
      ) : (
        <div className="shell">
          <aside>
            <Brand />
            <nav>
              {pages.map((title, i) => {
                const Icon = icons[i]
                return (
                  <button key={title} className={i === page ? 'active' : ''} onClick={() => reset(i)}>
                    <Icon />
                    {title}
                  </button>
                )
              })}
            </nav>
            <div className="bottom">
              {version}
              <button onClick={() => run('logout')}>
                <LogOut /> Sign out
              </button>
              <small>
                <ShieldCheck />@{name(data.owner)}
              </small>
            </div>
          </aside>
          <main>
            <header>
              <div>
                <small>Lucid / Administration</small>
                <h1>{pages[page]}</h1>
              </div>
              <button
                disabled={!!busy || (page === 3 && trafficBusy) || (page === 5 && portalBusy)}
                onClick={() => {
                  if (page === 3) void run('refresh').then(() => loadTraffic(trafficRange))
                  else if (page === 5) void loadPortal(false)
                  else void run('refresh')
                }}
              >
                <RefreshCw />
                Refresh
              </button>
              {page === 2 && (
                <>
                  <button disabled={!!busy} onClick={() => change('syncUpdatesNow')}>
                    <RefreshCw />
                    Sync updates now
                  </button>
                  <button disabled={!!busy} onClick={openAddCore}>
                    <Plus />
                    Add Core
                  </button>
                </>
              )}
              {page < 3 && (
                <button
                  className="primary"
                  onClick={() => {
                    if (page === 2) setSshTargetHost('')
                    add(['New account', 'New community', 'Add server'][page])
                  }}
                >
                  <Plus />
                  {['New account', 'New community', 'Add server'][page]}
                </button>
              )}
            </header>
            {!overlay && status}
            {page === 0 && (
              <div className="summary">
                {[
                  [Users, 'Accounts', users.length],
                  [Activity, 'Online', users.filter((u) => u.online).length],
                  [Radio, 'In voice', users.filter((u) => u.voice).length],
                  [
                    Server,
                    'Servers online',
                    nodes.filter((n) => n.online).length + coreList.filter((c) => !c.primary && c.online).length,
                  ],
                ].map(([Icon, label, n]: any) => (
                  <section key={label}>
                    <Icon />
                    <div>
                      {label}
                      <strong>{n}</strong>
                    </div>
                  </section>
                ))}
              </div>
            )}
            {page === 0 && (
              <div className="split">
                <section className="list">
                  <div className="tools">
                    <Search />
                    <input
                      placeholder="Search name or ID"
                      value={query}
                      onChange={(e) => search(e.target.value)}
                    />
                    <select aria-label="Filter users" value={filter} onChange={(e) => show(e.target.value)}>
                      {['All', 'Online', 'VIP', 'Suspended'].map((f) => (
                        <option key={f}>{f}</option>
                      ))}
                    </select>
                  </div>
                  {list.map((a) => (
                    <button
                      key={a.id}
                      onClick={() => {
                        pick(a.id)
                        tell('')
                        fail('')
                      }}
                      className={uid === a.id ? 'selected' : ''}
                    >
                      <div className="avatar">{a.displayName.slice(0, 1)}</div>
                      <div>
                        <b>{a.displayName}</b>
                        <small>@{a.username}</small>
                      </div>
                      {a.role && a.role.badgePlacement !== 'hidden' ? (
                        <RoleBadge role={a.role} compact forceShow />
                      ) : (
                        (vip(a) || a.passUntil) && <em>VIP</em>
                      )}
                      <span className={a.online ? 'good' : ''}>
                        {a.suspended ? 'Suspended' : a.online ? '● Online' : 'Offline'}
                      </span>
                      <ChevronRight />
                    </button>
                  ))}
                </section>
                {account()}
              </div>
            )}
            {page === 1 && (
              <div className="split">
                <section className="list">
                  {groups.map((s) => (
                    <button key={s.id} onClick={() => pick(s.id)} className={s.id === g.id ? 'selected' : ''}>
                      <Layers />
                      {s.name}
                      <span>{s.members.length} members</span>
                    </button>
                  ))}
                </section>
                {community()}
              </div>
            )}
            {page === 2 && (
              <>
                <section className="origin-summary">
                  <div className="origin-summary-main">
                    <div className="nodeIcon">
                      <Globe />
                    </div>
                    <div>
                      <small>Preferred Update &amp; Traffic Origin</small>
                      <h2>
                        {activeOrigin.name || activeOrigin.host || 'Primary Core'}
                        {originRegion ? ' (' + originRegion + ')' : ''}
                      </h2>
                      <small>
                        {activeOrigin.host || info.core} ·{' '}
                        {trafficPriority === 'nearest'
                          ? 'Nearest healthy server'
                          : 'Preferred server first → Iran/Bridge fallback'}
                      </small>
                    </div>
                  </div>
                  <div className="origin-summary-meta">
                    <label>
                      Traffic policy
                      <select
                        aria-label="Traffic priority"
                        value={trafficPriority}
                        disabled={!!busy}
                        onChange={(e) =>
                          change('setUpdateOrigin', {
                            kind: activeOrigin.kind,
                            id: activeOrigin.id,
                            trafficPriority: e.target.value,
                          })
                        }
                      >
                        <option value="preferred-first">Preferred server first → Iran/Bridge fallback</option>
                        <option value="nearest">Nearest healthy server</option>
                      </select>
                    </label>
                    <div className="origin-sync-pill">
                      {syncTargets.length === 0
                        ? 'Single server active'
                        : syncingCount > 0
                          ? `Syncing ${syncingCount} server(s)…`
                          : syncErrorCount > 0
                            ? `${syncedCount}/${syncTargets.length} synced · ${syncErrorCount} error(s)`
                            : `${syncedCount}/${syncTargets.length} servers synced`}
                    </div>
                  </div>
                </section>
                <p>
                  Traffic covers all network interfaces except loopback since boot. Usage refreshes every 20
                  seconds.
                </p>
                <h3 className="servers-section-title">Core servers</h3>
                <div className="grid">{coreList.map(coreCard)}</div>
                <h3 className="servers-section-title">Media &amp; bridge servers</h3>
                {mediaNodes.length > 0 ? (
                  <div className="grid">{mediaNodes.map(machine)}</div>
                ) : (
                  <p className="empty">No media or bridge servers added yet.</p>
                )}
              </>
            )}
            {page === 3 && (
              <TrafficTab
                report={trafficReport}
                range={trafficRange}
                busy={trafficBusy || !!busy}
                unsupported={trafficUnsupported}
                onRangeChange={(next) => setTrafficRange(next)}
                onRefresh={() => void loadTraffic(trafficRange, false)}
                onReset={handleTrafficReset}
                onUpgradeCore={() => {
                  setSshTargetHost(info.core)
                  go(2)
                  add('Upgrade core')
                }}
              />
            )}
            {page === 4 && (
              <AppControl
                roles={roles}
                supported={Array.isArray(data?.roles)}
                users={users}
                busy={busy}
                initialUserId={appFocusUser}
                onAction={(op, b, title) => change(op, b, title)}
                onQuery={fetchData}
                subscriptionsSupported={!!data?.subscriptions}
                onOpenNewRole={() => add('New role')}
                onUpgradeCore={() => {
                  setSshTargetHost(info.core)
                  go(2)
                  add('Upgrade core')
                }}
              />
            )}
            {page === 5 && (
              <PortalTab
                state={portalState}
                busy={portalBusy || !!busy}
                unsupported={portalUnsupported}
                onRefresh={() => void loadPortal(false)}
                onPortalOp={runPortalOp}
                onConfirmPortalOp={confirmPortalOp}
                onUpgradeCore={() => {
                  setSshTargetHost(info.core)
                  go(2)
                  add('Upgrade core')
                }}
              />
            )}
            {page === 6 && (() => {
              const catOf = (f: { code: string; category?: string }) =>
                f.category ||
                (f.code.startsWith('transport.') ||
                f.code.startsWith('viewer.') ||
                f.code === 'stream.bwe_bottleneck' ||
                f.code === 'stream.pli_storm' ||
                f.code === 'stream.sfu_paused'
                  ? 'network'
                  : f.code === 'stream.gpu_encode_disabled'
                    ? 'hardware'
                    : 'app')
              const catLabel = (cat: string) =>
                cat === 'network' ? 'Network / ISP' : cat === 'hardware' ? 'Hardware' : 'App'
              const allDiags = data.diagnostics ?? []
              const diagList =
                diagFilter === 'all'
                  ? allDiags
                  : allDiags.filter((d) => (d.findings ?? []).some((f) => catOf(f) === diagFilter))
              const selectedDiag = diagList.find((d) => d.id === chosen) ?? diagList[0]
              async function inspectDiag(reportId: number) {
                pick(reportId)
                setDiagDetail(null)
                try {
                  const res = await bridge.run('diagReport', { reportId })
                  setDiagDetail(res)
                } catch (e) {
                  fail((e as Error).message)
                }
              }
              return (
                <div className="split">
                  <section className="list">
                    <div className="diag-head">
                      <span>
                        {diagList.length} / {allDiags.length} reports
                      </span>
                      {allDiags.length > 0 && (
                        <button
                          type="button"
                          onClick={() => change('diagnosticsClear', {}, 'Clear all Lucid Diagnostic reports?')}
                        >
                          Clear all
                        </button>
                      )}
                    </div>
                    <div className="diag-filters" role="group" aria-label="Filter reports by category">
                      {(
                        [
                          ['all', 'All'],
                          ['app', 'App Issues'],
                          ['network', 'Network / ISP'],
                          ['hardware', 'Hardware'],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          className={diagFilter === key ? 'active' : ''}
                          onClick={() => setDiagFilter(key)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {diagList.map((d) => (
                      <button
                        key={d.id}
                        className={selectedDiag?.id === d.id ? 'selected' : ''}
                        onClick={() => void inspectDiag(d.id)}
                      >
                        <span className={'diag-dot ' + d.severity} />
                        <div>
                          <b>
                            #{d.id} · {d.displayName || d.username || 'User ' + d.userId}
                          </b>
                          <small>{d.summary}</small>
                        </div>
                        <small>{d.version}</small>
                        <ChevronRight />
                      </button>
                    ))}
                    {!diagList.length && (
                      <p className="diag-empty">
                        {allDiags.length
                          ? 'No Lucid Diagnostic reports match this category filter.'
                          : 'No Lucid Diagnostic reports yet. Reports sent from Lucid Settings → About (or auto-reported stream/voice issues) appear here.'}
                      </p>
                    )}
                  </section>
                  {selectedDiag && (
                    <section className="detail diag-detail">
                      <div className="diag-top">
                        <div>
                          <h2>
                            Report #{selectedDiag.id}{' '}
                            <span className={'diag-badge ' + selectedDiag.severity}>{selectedDiag.severity}</span>
                          </h2>
                          <small>
                            @{selectedDiag.username || selectedDiag.userId} · v{selectedDiag.version} ·{' '}
                            {selectedDiag.platform} · {selectedDiag.trigger} ·{' '}
                            {new Date(selectedDiag.createdAt).toLocaleString()}
                          </small>
                        </div>
                        <div className="diag-btns">
                          {diagDetail?.id !== selectedDiag.id && (
                            <button type="button" onClick={() => void inspectDiag(selectedDiag.id)}>
                              Load full telemetry
                            </button>
                          )}
                          <button
                            type="button"
                            className="primary"
                            onClick={async () => {
                              const full =
                                diagDetail?.id === selectedDiag.id
                                  ? diagDetail
                                  : await bridge.run('diagReport', { reportId: selectedDiag.id }).catch(() => selectedDiag)
                              if (full) setDiagDetail(full)
                              await navigator.clipboard?.writeText(JSON.stringify(full, null, 2)).catch(() => {})
                              setDiagCopied(true)
                              window.setTimeout(() => setDiagCopied(false), 1800)
                            }}
                          >
                            {diagCopied ? <Check /> : <Copy />}
                            {diagCopied ? 'Copied' : 'Copy JSON'}
                          </button>
                        </div>
                      </div>
                      <p>{selectedDiag.summary}</p>
                      {diagDetail?.id === selectedDiag.id && diagDetail.report?.env?.gpu?.vendor && (
                        <p className="diag-gpu">
                          GPU: {diagDetail.report.env.gpu.model || diagDetail.report.env.gpu.vendor}
                          {diagDetail.report.env.gpu.videoEncode
                            ? ` · Video encode: ${diagDetail.report.env.gpu.videoEncode}`
                            : ''}
                        </p>
                      )}
                      {selectedDiag.findings?.length > 0 && (
                        <div className="diag-findings">
                          {selectedDiag.findings.map((f, i) => {
                            const cat = catOf(f)
                            return (
                              <div key={f.code + i} className={'diag-finding ' + f.severity}>
                                <div className="diag-finding-head">
                                  <b>{f.title}</b>
                                  <span className={'diag-cat ' + cat}>{catLabel(cat)}</span>
                                </div>
                                <span>{f.detail}</span>
                              </div>
                            )
                          })}
                        </div>
                      )}
                      {diagDetail?.id === selectedDiag.id && (
                        <pre className="diag-json">{JSON.stringify(diagDetail.report, null, 2)}</pre>
                      )}
                    </section>
                  )}
                </div>
              )
            })()}
            {page === 7 && (
              <section className="log">
                <h2>Recent changes</h2>
                {data.log.map((r) => (
                  <div key={r.id}>
                    <small>{new Date(r.at).toLocaleString()}</small>
                    <b>@{name(r.actor)}</b>
                    <span>{r.operation}</span>
                    {r.target}
                  </div>
                ))}
                {!data.log.length && <p>No administrative changes yet.</p>}
              </section>
            )}
          </main>
        </div>
      )}
      {overlay && (
        <div className="overlay">
          <section
            role="dialog"
            aria-modal="true"
            key={modal || (showUpgradePopup ? 'upgrade-popup' : 'confirm')}
            className={
              ssh
                ? 'ssh'
                : modal === 'New role' || modal === 'Add Core'
                  ? 'app-modal'
                  : showUpgradePopup
                    ? 'upgrade-modal'
                    : ''
            }
          >
            {ssh ? (
              <Connection
                boot={upgrade}
                gateway={gateway}
                publishing={publishing}
                initial={
                  upgrade
                    ? sshTargetHost || info.core
                    : publishing || gateway
                      ? sshTargetHost || nodes.find((n) => n.id === chosen)?.host || info.core
                      : ''
                }
                close={() => (boot ? run('logout') : open(''))}
                complete={(value) => {
                  if (!value || value.upgraded) {
                    load(undefined)
                    setUpgradeSnoozed(false)
                    refreshAuthInfo()
                  } else {
                    load(value)
                  }
                  open('')
                  fail('')
                  tell(value?.upgraded ? 'Core updated. Sign in again.' : '')
                }}
              />
            ) : confirm ? (
              <>
                <h2>{confirm.title}</h2>
                {status}
                <div className="row">
                  <button
                    disabled={!!busy}
                    onClick={() => {
                      ask(undefined)
                      fail('')
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    disabled={!!busy}
                    className="primary"
                    onClick={() => run(confirm.name, confirm.body)}
                  >
                    Confirm
                  </button>
                </div>
              </>
            ) : showUpgradePopup && data?.upgradeAlert ? (
              <div className="upgrade-alert-box">
                <div className="upgrade-alert-head">
                  <AlertTriangle size={24} />
                  <h2>Core server upgrade recommended</h2>
                </div>
                <p>
                  One or more Core servers are running an older build than the server bundle included in Lucid
                  Admin (v{data.upgradeAlert.bundledVersion}).
                </p>
                <div className="upgrade-alert-list">
                  {data.upgradeAlert.outdated.map((item) => (
                    <div key={item.id + '-' + item.host} className="upgrade-alert-item">
                      <div>
                        <strong>{item.name}</strong>
                        <small>{item.host}</small>
                      </div>
                      <span>
                        {/^\d/.test(item.currentVersion) ? 'v' + item.currentVersion : item.currentVersion} → v
                        {item.targetVersion}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="row">
                  <button type="button" onClick={() => setUpgradeSnoozed(true)}>
                    Remind me later
                  </button>
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      const first = data.upgradeAlert!.outdated[0]
                      setUpgradeSnoozed(true)
                      setSshTargetHost(first?.host || info.core)
                      go(2)
                      add('Upgrade core')
                    }}
                  >
                    Upgrade Core
                  </button>
                </div>
              </div>
            ) : modal === 'New role' ? (
              <>
                <NewRoleModal
                  roles={roles}
                  busy={busy}
                  onCancel={() => open('')}
                  onCreate={(payload) => change('roleCreate', payload)}
                />
                {status}
              </>
            ) : modal === 'Add Core' ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  change('coreAdd', {
                    name: coreForm.name.trim(),
                    host: coreForm.host.trim(),
                    port: Number(coreForm.port) || 443,
                    cert: coreForm.cert.trim(),
                    region: coreForm.region.trim(),
                    priority: Number(coreForm.priority) || 100,
                    ...(coreForm.syncHost.trim() ? { syncHost: coreForm.syncHost.trim() } : {}),
                    ...(coreForm.syncPort.trim() ? { syncPort: Number(coreForm.syncPort) } : {}),
                  })
                }}
              >
                <h2>Add Core server</h2>
                <p>Register a secondary / failover Core server and verify its TLS fingerprint.</p>
                <div className="pair">
                  <label>
                    Core host
                    <input
                      required
                      value={coreForm.host}
                      onChange={(e) => setCoreForm((p) => ({ ...p, host: e.target.value }))}
                      placeholder="eu-core.example.org"
                    />
                  </label>
                  <label>
                    Port
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      required
                      value={coreForm.port}
                      onChange={(e) => setCoreForm((p) => ({ ...p, port: e.target.value }))}
                    />
                  </label>
                </div>
                <div className="row probe-action-row">
                  <button type="button" disabled={probeBusy || !!busy} onClick={fetchCoreCert}>
                    <ShieldCheck />
                    {probeBusy ? 'Fetching…' : 'Fetch TLS Certificate'}
                  </button>
                </div>
                {probeErr && <div className="alert">{probeErr}</div>}
                {probeResult && (
                  <div className="probe-card">
                    <small>SHA-256 fingerprint</small>
                    <code>{probeResult.fingerprint}</code>
                    <small>
                      Health:{' '}
                      {probeResult.health?.ok
                        ? 'OK' +
                          (probeResult.health.coreVersion ? ' · v' + probeResult.health.coreVersion : '') +
                          (probeResult.health.coreName ? ' · ' + probeResult.health.coreName : '')
                        : probeResult.healthError || 'Unavailable'}
                    </small>
                  </div>
                )}
                <div className="columns">
                  <label>
                    Core name
                    <input
                      required
                      value={coreForm.name}
                      onChange={(e) => setCoreForm((p) => ({ ...p, name: e.target.value }))}
                      placeholder="Frankfurt Core"
                    />
                  </label>
                  <label>
                    Region
                    <input
                      list="lucid-regions"
                      value={coreForm.region}
                      onChange={(e) => setCoreForm((p) => ({ ...p, region: e.target.value }))}
                      placeholder="Foreign (Unlimited)"
                    />
                  </label>
                </div>
                <datalist id="lucid-regions">
                  <option value="Foreign (Unlimited)" />
                  <option value="Iran (Bridge)" />
                </datalist>
                <div className="pair">
                  <label>
                    Internal / Pasargad sync host (optional)
                    <input
                      value={coreForm.syncHost}
                      onChange={(e) => setCoreForm((p) => ({ ...p, syncHost: e.target.value }))}
                      placeholder="10.0.0.2"
                    />
                  </label>
                  <label>
                    Sync port
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      value={coreForm.syncPort}
                      onChange={(e) => setCoreForm((p) => ({ ...p, syncPort: e.target.value }))}
                      placeholder="443"
                    />
                  </label>
                </div>
                <label>
                  Priority
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    value={coreForm.priority}
                    onChange={(e) => setCoreForm((p) => ({ ...p, priority: e.target.value }))}
                  />
                </label>
                <label>
                  TLS Certificate (PEM)
                  <textarea
                    required
                    rows={3}
                    className="cert-textarea"
                    value={coreForm.cert}
                    onChange={(e) => setCoreForm((p) => ({ ...p, cert: e.target.value }))}
                    placeholder="-----BEGIN CERTIFICATE-----"
                  />
                </label>
                {status}
                <div className="row">
                  <button type="button" onClick={() => open('')}>
                    Cancel
                  </button>
                  <button className="primary" disabled={!!busy}>
                    Add Core
                  </button>
                </div>
              </form>
            ) : modal === 'Configure server' && configTarget ? (
              <form
                onSubmit={(e) => {
                  const f = fields(e)
                  if (configTarget.kind === 'core' && configTarget.id > 0) {
                    change('coreUpdate', {
                      coreId: configTarget.id,
                      region: (f.region || '').trim(),
                      priority: Number(f.priority) || 100,
                      syncHost: (f.syncHost || '').trim(),
                      syncPort: f.syncPort?.trim() ? Number(f.syncPort) : 0,
                    })
                  } else {
                    change('setServerMeta', {
                      kind: configTarget.kind,
                      id: configTarget.id,
                      region: (f.region || '').trim(),
                      syncHost: (f.syncHost || '').trim(),
                      syncPort: f.syncPort?.trim() ? Number(f.syncPort) : 0,
                    })
                  }
                }}
              >
                <h2>Configure {configTarget.name}</h2>
                <label>
                  Region
                  <input
                    name="region"
                    list="lucid-regions-cfg"
                    defaultValue={configTarget.region}
                    placeholder="Foreign (Unlimited) or Iran (Bridge)"
                  />
                </label>
                <datalist id="lucid-regions-cfg">
                  <option value="Foreign (Unlimited)" />
                  <option value="Iran (Bridge)" />
                </datalist>
                <div className="pair">
                  <Input
                    name="syncHost"
                    label="Internal / Pasargad sync host"
                    value={configTarget.syncHost}
                    optional
                    hint="Optional internal IP or hostname"
                  />
                  <Input
                    name="syncPort"
                    type="number"
                    label="Sync port"
                    value={configTarget.syncPort ?? ''}
                    optional
                    hint="443"
                  />
                </div>
                {configTarget.kind === 'core' && configTarget.id > 0 && (
                  <Input
                    name="priority"
                    type="number"
                    label="Priority"
                    value={configTarget.priority ?? 100}
                  />
                )}
                {status}
                <div className="row">
                  <button type="button" onClick={() => open('')}>
                    Cancel
                  </button>
                  <button className="primary" disabled={!!busy}>
                    Save
                  </button>
                </div>
              </form>
            ) : (
              <form
                onSubmit={(e) => {
                  const f = fields(e)
                  if (modal === 'New account') change('create', { ...f, serverId: Number(f.serverId) })
                  if (modal === 'New community') change('community', { ...f, userId: Number(f.userId) })
                  if (modal === 'Rename server') {
                    if (renameTarget?.kind === 'core' && renameTarget.id > 0)
                      change('coreRename', { ...f, coreId: renameTarget.id })
                    else change('nodeRename', { ...f, nodeId: renameTarget ? renameTarget.id : chosen })
                  }
                  if (modal === 'Reset password')
                    change(
                      'password',
                      { ...f, userId: uid },
                      'Reset the password and sign out @' + u.username + '?',
                    )
                }}
              >
                <h2>{boot ? 'Upgrade the Lucid core' : modal}</h2>
                {modal === 'New account' ? (
                  <>
                    <Input name="username" label="Username" />
                    <Input type="password" name="password" label="Initial password · 8+ characters" />
                    <label>
                      Community<select name="serverId">{groupOptions}</select>
                    </label>
                  </>
                ) : modal === 'Reset password' ? (
                  <Input name="password" type="password" label="New password · 8+ characters" />
                ) : (
                  <>
                    <Input
                      name="name"
                      label="Name"
                      value={modal === 'Rename server' && renameTarget ? renameTarget.name : ''}
                    />
                    {modal === 'New community' && (
                      <label>
                        Owner
                        <select name="userId">
                          {users
                            .filter((a) => !a.suspended)
                            .map((a) => (
                              <option value={a.id} key={a.id}>
                                {a.username}
                              </option>
                            ))}
                        </select>
                      </label>
                    )}
                  </>
                )}
                {status}
                <div className="row">
                  <button type="button" onClick={() => (boot ? run('logout') : open(''))}>
                    Cancel
                  </button>
                  <button className="primary" disabled={!!busy}>
                    Save
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
