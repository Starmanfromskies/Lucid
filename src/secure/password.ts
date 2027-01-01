// The password of an account opens its chats on every PC, and the server never gets it. The main
// process turns it into a proof for the server and a key for the locked copy of the account secret,
// see desktop/passwordKey.cjs.
import { api, setToken } from '../api.ts'
import { decryptJson, encryptJson, fromBase64, messageKey, toBase64 } from './crypto.ts'

export type PasswordKey = { username: string; proof: string; wrap: string }
/** From the last sign-in, until the account secret is open and locked with it. Never stored. */
let held: PasswordKey | null = null

export const heldPassword = (username: string) =>
  held?.username.toLowerCase() === username.toLowerCase() ? held : null
export const forgetPassword = () => void (held = null)

export async function derivePassword(username: string, password: string): Promise<PasswordKey> {
  const name = username.trim()
  const made = await window.drift.encryptionKey!.derive(name, password)
  return { username: name, ...made }
}

const COMMON =
  /^(?:(?:password|passw0rd|qwerty|asdf|zxcv|iloveyou|letmein|welcome|admin|lucid|abc|123)[\w!@#$.]{0,6})+$/i
/** Why this password is too easy to guess. Only the app can check, because the server never sees it. */
export function passwordProblem(username: string, password: string) {
  if (password.length < 10) return 'Use at least 10 characters. Your password protects your chats.'
  if (password.length > 256) return 'Use at most 256 characters.'
  const name = username.trim().toLowerCase()
  if (
    new Set(password.toLowerCase()).size < 5 ||
    /^\d+$/.test(password) ||
    COMMON.test(password) ||
    (name.length > 2 && password.toLowerCase().replace(name, '').length < 6)
  )
    return 'This password is easy to guess. Try three or four random words.'
  return ''
}

/** Signs in or creates an account. An account from an older version sends its password one last time. */
export async function signIn(
  fields: { username: string; password: string; invite?: string },
  create: boolean,
): Promise<string> {
  const { username, password, invite } = fields
  const problem = create && passwordProblem(username, password)
  if (problem) throw Error(problem)
  const key = await derivePassword(username, password)
  const body = { username: key.username, proof: key.proof, ...(invite ? { invite } : {}) }
  let answer: { token: string }
  try {
    answer = await api(create ? 'register' : 'login', body)
  } catch (error) {
    if (create || !(error instanceof Error) || !error.message.includes('needs its password once')) throw error
    answer = await api('login', { ...body, password })
  }
  held = key
  return answer.token
}

/** Exchanges the code of a sign-in link from the website. The account has no password here yet. */
export const openSignInLink = (code: string) => api<{ token: string; username: string }>('login', { code })

/** Ends a session that nobody wanted. */
export async function refuseSession(token: string) {
  setToken(token)
  try {
    await api('logout')
  } catch {
    // It ends by itself.
  } finally {
    setToken('')
  }
}

const context = (userId: number) => 'vault\n' + userId
export async function lockSecret(wrap: string, secret: Uint8Array, userId: number) {
  const key = await messageKey(fromBase64(wrap))
  return encryptJson(key, { v: 1, s: toBase64(secret) }, context(userId))
}
/** Null when the copy was locked with another password. */
export async function openSecret(wrap: string, vault: string, userId: number) {
  try {
    const key = await messageKey(fromBase64(wrap))
    const { s } = (await decryptJson(key, vault, context(userId))) as { s: string }
    return fromBase64(s)
  } catch {
    return null
  }
}
