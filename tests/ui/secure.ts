// The encryption part of the local stand-in server. It knows the key of member 1, so a UI test can look
// at what was sent. The real core cannot do this, see tests/encryption.test.mjs.
import {
  decryptFile,
  decryptJson,
  formatSecret,
  fromBase64,
  identityFrom,
  messageKey,
  sha256,
  toBase64,
  unseal,
  utf8,
} from '../../src/secure/crypto'
import { lockSecret } from '../../src/secure/password'

const secret = new Uint8Array(19).fill(4)
const mine = identityFrom(secret, 1)
export const fixtureKey = formatSecret(secret)
const published = new Map<number, any>()
// The general tests are about other things, so their member has saved the key already.
if (!['?unsaved', '?recovery', '?unlinked'].includes(location.search))
  void mine.then(({ keyId }) => localStorage.setItem('lucid:recovery-saved:1', keyId))
// Mina has the new version too. Everybody else still has an old one.
const mina = async (n = 9) => {
  const { keyId, bundle } = await identityFrom(new Uint8Array(19).fill(n * 4), 2)
  return { userId: 2, keyId, bundle, current: true }
}
;(window as any).__changeMinaKey = async () => void published.set(2, await mina(10))
const epochs: any[] = []
let vault: { keyId: string; vault: string } | null = null
// A test can take the key away from this PC with ?recovery.
export const encryptionKey = {
  load: async () => ({
    secret: location.search === '?recovery' ? '' : fixtureKey,
    locked: false,
  }),
  save: async () => true,
  derive: async (_username: string, password: string) => ({
    proof: toBase64(await sha256(utf8('proof' + password))),
    wrap: toBase64(await sha256(utf8('wrap' + password))),
  }),
  export: async () => true,
}

export async function secureAction(action: string, body: any, state: any): Promise<any> {
  const key = (userId: number) => published.get(userId)
  if (!key(1)) {
    const { keyId, bundle } = await mine
    published.set(1, { userId: 1, keyId, bundle, current: true })
    published.set(2, await mina())
  }
  if (action === 'vault') {
    // ?unlinked is an account that was signed in before the update.
    if (!vault && location.search !== '?unlinked') {
      const { wrap } = await encryptionKey.derive('', 'blue horse lamp')
      vault = { keyId: key(1).keyId, vault: await lockSecret(wrap, secret, 1) }
    }
    return { legacy: location.search === '?unlinked', vault }
  }
  if (action === 'vaultSet') {
    vault = { keyId: body.keyId, vault: body.vault }
    return {}
  }
  if (action === 'identitySet' || action === 'epochShare' || action === 'epochUnreadable') return {}
  if (action === 'identities') return { keys: (body.userIds ?? [1]).map(key).filter(Boolean) }
  if (action === 'epochPending') return { pending: [] }
  const view = ({ record, signature, shares, id }: any) => ({
    id,
    record,
    signature,
    shares: shares
      .filter((s: any) => s.userId === 1)
      .map((s: any) => ({ keyId: key(1).keyId, sealed: s.sealed })),
  })
  if (action === 'channelKeys') {
    if (body.epochIds) return { epochs: epochs.filter((e) => body.epochIds.includes(e.id)).map(view) }
    const dm = state.dms.find((d: any) => d.channelId === body.channelId)
    const ids = dm
      ? [1, dm.userId]
      : state.servers
          .find((s: any) => s.channels.some((c: any) => c.id === body.channelId))
          .members.map((m: any) => m.userId)
    const latest = epochs.findLast((e) => e.channelId === body.channelId)
    return {
      epochs: latest ? [view(latest)] : [],
      members: ids.map((userId: number) => ({ userId, keyId: key(userId)?.keyId ?? null })),
    }
  }
  if (action === 'epochCreate') {
    epochs.push({ ...body, id: JSON.parse(body.record).id })
    return {}
  }
}

/** What an encrypted request says, in the shape of an open one. */
export async function openRequest(body: any, channelId = body.channelId) {
  const { e, k, c } = JSON.parse(body.enc)
  const epoch = epochs.find((one) => one.id === e)
  const sealed = epoch.shares.find((s: any) => s.userId === 1).sealed
  const raw = await unseal((await mine).kemSecret, sealed, 'epoch\n' + e + '\n' + k)
  const context = ['message', channelId, e, 1, k].join('\n')
  const { t, r, f } = (await decryptJson(await messageKey(raw), c, context)) as any
  const data = f && body.file && toBase64(await decryptFile(fromBase64(body.file.data), fromBase64(f.k)))
  return { ...body, text: t, replyTo: r ?? undefined, file: f ? { name: f.n, data, size: f.s } : undefined }
}
