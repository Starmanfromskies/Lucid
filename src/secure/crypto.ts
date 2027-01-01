// The cryptography of Lucid's end-to-end encryption. Nothing here talks to the network or keeps state,
// so the tests run the same code in Node. Only well-known parts are combined:
//   X-Wing (X25519 with ML-KEM-768) to hand a key to a member, Ed25519 to sign, AES-256-GCM to encrypt.
// X-Wing stays safe as long as either half does, so a later quantum computer cannot open it alone.
import { ml_kem768_x25519 as xwing } from '@noble/post-quantum/hybrid.js'

export type PublicBundle = { v: 1; sign: string; kem: string; sig: string }
export type Identity = {
  userId: number
  keyId: string
  signKey: CryptoKey
  kemSecret: Uint8Array
  bundle: PublicBundle
}
export type Peer = { userId: number; keyId: string; verifyKey: CryptoKey; kem: Uint8Array }

const { subtle } = crypto
const encoder = new TextEncoder()
// WebCrypto types want bytes that are not shared between threads. Ours never are.
const own = (bytes: Uint8Array) => bytes as Uint8Array<ArrayBuffer>
export const utf8 = (text: string) => encoder.encode(text)
export const fromUtf8 = (bytes: Uint8Array) => new TextDecoder('utf-8', { fatal: true }).decode(bytes)
export const randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n))

export function toBase64(bytes: Uint8Array) {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}
export function fromBase64(text: string) {
  const raw = atob(text)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}
export const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
export async function sha256(...parts: Uint8Array[]) {
  return new Uint8Array(await subtle.digest('SHA-256', own(join(...parts))))
}
function join(...parts: Uint8Array[]) {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }
  return all
}

/** Derives independent keys from one secret. `purpose` keeps them apart. */
async function derive(secret: Uint8Array, purpose: string, length = 32) {
  const base = await subtle.importKey('raw', own(secret), 'HKDF', false, ['deriveBits'])
  return new Uint8Array(
    await subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: utf8(purpose) },
      base,
      length * 8,
    ),
  )
}
const aesKey = (raw: Uint8Array) =>
  subtle.importKey('raw', own(raw), 'AES-GCM', false, ['encrypt', 'decrypt'])

// ---- The recovery key. It is the whole identity of an account: 150 random bits in 30 characters. ----

const KEY_LENGTH = 30
// Crockford's alphabet has no I, L, O or U.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
/** 150 random bits in 19 bytes. The last two bits stay 0, so 30 letters hold all of it. */
export function newSecret() {
  const secret = randomBytes(19)
  secret[18] &= 0xfc
  return secret
}

export function formatSecret(secret: Uint8Array) {
  let bits = ''
  for (const byte of secret) bits += byte.toString(2).padStart(8, '0')
  return bits
    .match(/.{5}/g)!
    .map((five) => ALPHABET[parseInt(five, 2)])
    .join('')
}
/** Accepts spaces, dashes, small letters and the usual mix-ups. Returns null for anything else. */
export function parseSecret(text: string): Uint8Array | null {
  const clean = text.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  if (clean.length !== KEY_LENGTH || [...clean].some((letter) => !ALPHABET.includes(letter))) return null
  const bits = [...clean].map((letter) => ALPHABET.indexOf(letter).toString(2).padStart(5, '0')).join('')
  return Uint8Array.from((bits + '00').match(/.{8}/g)!, (eight) => parseInt(eight, 2))
}

// ---- Identities ----

const PKCS8 = fromBase64('MC4CAQAwBQYDK2VwBCIEIA==')
const bundleText = (userId: number, sign: string, kem: string) => [userId, sign, kem].join('\n')

export async function identityFrom(secret: Uint8Array, userId: number): Promise<Identity> {
  const seed = join(PKCS8, await derive(secret, 'lucid-identity-sign-v1'))
  const pair = await subtle.importKey('pkcs8', own(seed), 'Ed25519', true, ['sign'])
  const { x } = await subtle.exportKey('jwk', pair)
  const signKey = await subtle.importKey('pkcs8', own(seed), 'Ed25519', false, ['sign'])
  const sign = toBase64(fromBase64(x!.replace(/-/g, '+').replace(/_/g, '/')))
  const { publicKey, secretKey } = xwing.keygen(await derive(secret, 'lucid-identity-kem-v1'))
  const kem = toBase64(publicKey)
  const identity = { userId, keyId: await keyIdOf(userId, sign, kem), signKey, kemSecret: secretKey }
  const sig = await signText(identity, 'identity', bundleText(userId, sign, kem))
  return { ...identity, bundle: { v: 1, sign, kem, sig } }
}
const keyIdOf = async (userId: number, sign: string, kem: string) =>
  toHex(await sha256(utf8('lucid-key-id-v1\n' + bundleText(userId, sign, kem))))

/** Checks that a public identity is complete and belongs to this member. Throws if not. */
export async function readBundle(userId: number, bundle: unknown): Promise<Peer> {
  const { v, sign, kem, sig } = (bundle ?? {}) as PublicBundle
  if (v !== 1 || typeof sign !== 'string' || typeof kem !== 'string' || typeof sig !== 'string')
    throw Error('Unknown kind of encryption key.')
  const [raw, kemKey] = [fromBase64(sign), fromBase64(kem)]
  // Another spelling of the same bytes would give the same keys a second ID.
  if (
    raw.length !== 32 ||
    kemKey.length !== xwing.lengths.publicKey ||
    toBase64(raw) !== sign ||
    toBase64(kemKey) !== kem
  )
    throw Error('Damaged encryption key.')
  const verifyKey = await subtle.importKey('raw', own(raw), 'Ed25519', false, ['verify'])
  const peer = { userId, keyId: await keyIdOf(userId, sign, kem), verifyKey, kem: kemKey }
  if (!(await verifyText(peer, 'identity', bundleText(userId, sign, kem), sig)))
    throw Error('Damaged encryption key.')
  return peer
}

const signed = (domain: string, text: string) => utf8('lucid-' + domain + '-v1\n' + text)
export async function signText(identity: Pick<Identity, 'signKey'>, domain: string, text: string) {
  return toBase64(new Uint8Array(await subtle.sign('Ed25519', identity.signKey, signed(domain, text))))
}
export async function verifyText(
  peer: Pick<Peer, 'verifyKey'>,
  domain: string,
  text: string,
  signature: string,
) {
  try {
    return await subtle.verify('Ed25519', peer.verifyKey, fromBase64(signature), signed(domain, text))
  } catch {
    return false
  }
}

// ---- Handing a key to one member ----

export function kemPair(): { publicKey: Uint8Array; secretKey: Uint8Array } {
  return xwing.keygen(randomBytes(32))
}
const sealKey = async (shared: Uint8Array, context: string) =>
  aesKey(await derive(shared, 'lucid-seal-v1\n' + context))

/** Only the holder of the secret key can open the result, and only with the same context. */
export async function seal(publicKey: Uint8Array, plain: Uint8Array, context: string) {
  const { cipherText, sharedSecret } = xwing.encapsulate(publicKey)
  // Every call has a fresh AES key, so the fixed nonce is never used twice with one key.
  const key = await sealKey(sharedSecret, context)
  const body = await subtle.encrypt({ name: 'AES-GCM', iv: new Uint8Array(12) }, key, own(plain))
  return toBase64(join(cipherText, new Uint8Array(body)))
}
export async function unseal(secretKey: Uint8Array, sealed: string, context: string) {
  const bytes = fromBase64(sealed)
  const length = xwing.lengths.cipherText!
  if (bytes.length < length + 16) throw Error('Damaged key.')
  const key = await sealKey(xwing.decapsulate(bytes.slice(0, length), secretKey), context)
  const iv = new Uint8Array(12)
  return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv }, key, own(bytes.slice(length))))
}

// ---- Messages ----

export type MessageKey = CryptoKey
export const messageKey = async (raw: Uint8Array): Promise<MessageKey> =>
  aesKey(await derive(raw, 'lucid-message-key-v1'))

// JSON may end in spaces. Filling up to a full block hides the exact length of a message.
const BLOCK = 128
export async function encryptJson(key: MessageKey, value: unknown, context: string) {
  const plain = utf8(JSON.stringify(value))
  const padded = new Uint8Array(Math.ceil(plain.length / BLOCK) * BLOCK).fill(32)
  padded.set(plain)
  const iv = randomBytes(12)
  const body = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(context) }, key, padded)
  return toBase64(join(iv, new Uint8Array(body)))
}
export async function decryptJson(key: MessageKey, text: string, context: string): Promise<unknown> {
  const bytes = fromBase64(text)
  const plain = await subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: utf8(context) },
    key,
    own(bytes.slice(12)),
  )
  return JSON.parse(fromUtf8(new Uint8Array(plain)))
}

// ---- Files ----
// A file has its own random key and is encrypted in pieces of 1 MiB, so 1 GB never has to fit in
// memory. The nonce holds the number of the piece and marks the last one. A piece that is missing,
// repeated, moved or cut off at the end fails. desktop/download.cjs reads the same format.

export const PIECE = 1024 * 1024
const TAG = 16
export const encryptedSize = (size: number) => size + TAG * Math.max(1, Math.ceil(size / PIECE))
function pieceNonce(index: number, last: boolean) {
  const iv = new Uint8Array(12)
  new DataView(iv.buffer).setUint32(7, index)
  iv[11] = last ? 1 : 0
  return iv
}
export async function encryptFile(file: Blob, rawKey: Uint8Array): Promise<Blob> {
  const key = await aesKey(rawKey)
  const count = Math.max(1, Math.ceil(file.size / PIECE))
  // Chromium moves large Blobs to the disk, so only one piece at a time is in memory.
  const parts: Blob[] = []
  for (let i = 0; i < count; i++) {
    const piece = await file.slice(i * PIECE, (i + 1) * PIECE).arrayBuffer()
    parts.push(
      new Blob([await subtle.encrypt({ name: 'AES-GCM', iv: pieceNonce(i, i === count - 1) }, key, piece)]),
    )
  }
  return new Blob(parts)
}
export async function decryptFile(bytes: Uint8Array, rawKey: Uint8Array): Promise<Uint8Array> {
  const key = await aesKey(rawKey)
  const step = PIECE + TAG
  const count = Math.max(1, Math.ceil(bytes.length / step))
  const plain = new Uint8Array(Math.max(0, bytes.length - count * TAG))
  for (let i = 0; i < count; i++) {
    const piece = own(bytes.subarray(i * step, (i + 1) * step))
    const iv = pieceNonce(i, i === count - 1)
    plain.set(new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv }, key, piece)), i * PIECE)
  }
  return plain
}

/** Sixty digits that two people compare. Both see the same ones, whoever looks. */
export async function safetyNumber(a: string, b: string) {
  const hash = await sha256(utf8('lucid-safety-number-v1\n' + [a, b].sort().join('\n')))
  const more = await sha256(hash)
  const view = new DataView(join(hash, more).buffer)
  return Array.from({ length: 12 }, (_, i) =>
    String(Number(view.getBigUint64(i * 5) >> 24n) % 100000).padStart(5, '0'),
  )
}
