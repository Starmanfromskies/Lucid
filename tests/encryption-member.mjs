// One member of the encryption test: the real app modules in a thread of their own, because each of
// them holds the state of one signed-in account. Only the network and the desktop bridge are replaced.
import { createRequire, registerHooks } from 'node:module'
import { parentPort, workerData } from 'node:worker_threads'

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'
process.removeAllListeners('warning')
process.on('warning', () => {})
registerHooks({
  resolve(specifier, context, next) {
    if (/(^|\/)api(\.ts)?$/.test(specifier)) return { url: 'lucid:api', shortCircuit: true }
    if (/(^|\/)transfers(\.ts)?$/.test(specifier)) return { url: 'lucid:transfers', shortCircuit: true }
    return next(specifier, context)
  },
  load(url, context, next) {
    if (url === 'lucid:api')
      return {
        format: 'module',
        shortCircuit: true,
        source:
          'export const api = (...a) => globalThis.net.api(...a); export const downloadBytes = (...a) => globalThis.net.download(...a); export const setToken = () => {}',
      }
    if (url === 'lucid:transfers')
      return {
        format: 'module',
        shortCircuit: true,
        source: 'export const sendLarge = (...a) => globalThis.net.upload(...a)',
      }
    return next(url, context)
  },
})

const passwordKey = createRequire(import.meta.url)('../desktop/passwordKey.cjs')
const { origin } = workerData
let token = ''
let tamper = null
// Everything that left this PC, to look for what must not.
const sent = []
const disk = new Map()
const storage = new Map()
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
}
globalThis.window = new EventTarget()
window.drift = {
  encryptionKey: {
    load: async (id) => ({ secret: disk.get(id) ?? '', locked: false }),
    save: async (id, secret) => !!disk.set(id, secret),
    derive: passwordKey,
  },
}
globalThis.FileReader = class {
  async readAsDataURL(blob) {
    this.result = 'data:;base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64')
    this.onload()
  }
}
async function post(action, body, headers) {
  const res = await fetch(origin + '/api/' + action, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token, ...headers },
    body,
  })
  if (!res.ok) throw Error((await res.json()).error)
  return res
}
globalThis.net = {
  async api(action, payload = {}) {
    sent.push(JSON.stringify(payload))
    const answer = await (await post(action, JSON.stringify(payload))).json()
    // Stands for a server that lies to this member.
    return tamper ? new Function('action', 'answer', tamper)(action, answer) || answer : answer
  },
  download: async (messageId) =>
    new Uint8Array(await (await post('download', JSON.stringify({ messageId }))).arrayBuffer()),
  async upload(file, payload) {
    const meta = Buffer.from(JSON.stringify({ ...payload, name: file.name })).toString('base64')
    return (
      await post('upload', file, { 'content-type': 'application/octet-stream', 'x-drift-meta': meta })
    ).json()
  },
}

const crypto_ = await import('../src/secure/crypto.ts')
const identity = await import('../src/secure/identity.ts')
const passwords = await import('../src/secure/password.ts')
const conversation = await import('../src/secure/conversation.ts')
const messages = await import('../src/secure/messages.ts')
let state
conversation.showMembers((channelId) => {
  const dm = state.dms.find((d) => d.channelId === channelId)
  if (dm) return [state.me, dm.userId]
  return state.servers.find((s) => s.channels.some((c) => c.id === channelId))?.members.map((m) => m.userId)
})
const refresh = async () => (state = await net.api('state'))
const event = (detail) => window.dispatchEvent(Object.assign(new Event('drift-event'), { detail }))

const actions = {
  // Like the app. `old` stands for a version from before, which sends the password itself.
  // `link` stands for a sign-in link from the website, where the app never sees the password.
  async signIn({ username, register, old, link, password = 'pass word ' + username }) {
    token = old
      ? (await net.api(register ? 'register' : 'login', { username, password })).token
      : await passwords.signIn({ username, password }, register)
    if (link) passwords.forgetPassword()
    await refresh()
    return { id: state.me }
  },
  sent: () => sent,
  async unlock() {
    void identity.startEncryption(state.me, state.users.find((u) => u.id === state.me).username)
    while (identity.encryptionStatus().step === 'starting') await new Promise((r) => setTimeout(r, 5))
    // The link to the password follows right after.
    for (let i = 0; i < 40 && identity.encryptionStatus().unlinked; i++)
      await new Promise((r) => setTimeout(r, 5))
    return identity.encryptionStatus()
  },
  forget() {
    identity.stopEncryption()
    conversation.forgetConversations()
    messages.forgetSearches()
  },
  wipe: () => disk.clear(),
  recovery: () => identity.recoveryKey(),
  enter: (key) => identity.enterRecoveryKey(key),
  replace: (password) => identity.replaceIdentity(password),
  password: (password) => identity.enterPassword(password),
  change: ({ current, next }) => identity.changePassword(current, next),
  status: () => identity.encryptionStatus(),
  refresh,
  call: ({ action, ...body }) => net.api(action, body),
  keys: () => conversation.keysAnnounced(),
  share: () => conversation.shareWithWaiting(),
  read: (page) => messages.loadMessages(page),
  async send({ bytes, name, ...draft }) {
    const file = bytes && new File([bytes], name)
    return messages.sendMessage({ ...draft, file }, () => {})
  },
  edit: ({ channelId, message, text }) => messages.editMessage(channelId, message, text),
  file: async (message) => Buffer.from(await messages.attachmentBytes(message.id, message.file)),
  event,
  contact: (id) => identity.contact(id),
  verify: (id) => identity.setVerified(id, true),
  accept: (id) => identity.acceptChangedKey(id),
  digits: (id) => identity.safetyNumberWith(id),
  tamper: (source) => void (tamper = source),
}
parentPort.on('message', async ({ n, name, arg }) => {
  try {
    parentPort.postMessage({ n, result: await actions[name](arg) })
  } catch (error) {
    parentPort.postMessage({ n, error: error.message })
  }
})
parentPort.postMessage({ ready: !!crypto_ })
