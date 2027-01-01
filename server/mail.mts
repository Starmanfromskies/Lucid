// Codes of six digits by email: for a new account, a forgotten password or a new address. The codes live in memory and a
// restart forgets them. Mail goes out over SMTP with TLS from the start (port 465), which every mail
// service offers, so the core needs no further package.
import { createHash, randomInt, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { connect } from 'node:tls'
import { mailPage, welcomePage, type MailKind } from './mailPage.mts'

export type MailConfig = {
  MAIL_HOST?: string
  MAIL_PORT?: string | number
  MAIL_USER?: string
  MAIL_PASS?: string
  /** The sender, for example no-reply@lucidapp.ir. */
  MAIL_FROM?: string
  /** A certificate to trust, for tests. */
  MAIL_CA?: string
}
type Need = (test: unknown, message?: string, status?: number) => void

// No spaces, brackets or line breaks, so an address cannot add a command or a header to the mail.
const ADDRESS = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.)+[A-Za-z0-9-]{2,63}$/
export const isAddress = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 254 && ADDRESS.test(value)

const CODE_MS = 10 * 60000
const HOUR = 3600000
const DAY = 24 * HOUR
const AGAIN_MS = 60000
const TRIES = 5
/** Mails to one address in an hour and a day, and to all together in an hour. */
const PER_ADDRESS = 5
const PER_DAY = 10
const PER_HOUR = 300

const base64 = (text: string) => Buffer.from(text).toString('base64')
/** One part of a mail: its headers, an empty line and the content in base64. */
const part = (type: string, content: string) => [
  'Content-Type: ' + type,
  'Content-Transfer-Encoding: base64',
  '',
  ...(base64(content).match(/.{1,76}/g) ?? []),
]
const digest = (key: string, code: string) =>
  createHash('sha256')
    .update(key + '\n' + code)
    .digest('hex')

/** What a code is good for. One for a new address also names its account, so it changes no other. */
type Purpose = { kind: MailKind; username?: string }
const keyOf = (address: string, { kind, username = '' }: Purpose) =>
  [kind, username, address].join('\n').toLowerCase()

type Mail = { subject: string; text: string; html: string }

/** Sends one mail as plain text and as a page. Rejects unless the mail service accepted it. */
export function sendMail(config: MailConfig, to: string, { subject, text, html }: Mail): Promise<void> {
  const from = config.MAIL_FROM ?? ''
  const border = randomUUID()
  const message = [
    `From: Lucid <${from}>`,
    `To: <${to}>`,
    `Subject: =?utf-8?B?${base64(subject)}?=`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${randomUUID()}@${from.split('@')[1]}>`,
    'MIME-Version: 1.0',
    'Auto-Submitted: auto-generated',
    `Content-Type: multipart/alternative; boundary="${border}"`,
    '',
    '--' + border,
    ...part('text/plain; charset=utf-8', text),
    '--' + border,
    ...part('text/html; charset=utf-8', html),
    `--${border}--`,
    '.',
  ].join('\r\n')
  // What to say, and the answer that has to come before it.
  const steps: [expected: string, say: string][] = [
    ['220', 'EHLO lucidapp.ir'],
    ['250', 'AUTH PLAIN ' + base64(`\0${config.MAIL_USER}\0${config.MAIL_PASS}`)],
    ['235', `MAIL FROM:<${from}>`],
    ['250', `RCPT TO:<${to}>`],
    ['250', 'DATA'],
    ['354', message],
    ['250', 'QUIT'],
  ]
  return new Promise((resolve, reject) => {
    const socket = connect({
      host: config.MAIL_HOST,
      port: Number(config.MAIL_PORT) || 465,
      ...(config.MAIL_CA && { ca: readFileSync(config.MAIL_CA) }),
    })
    let heard = ''
    let step = 0
    const late = setTimeout(() => socket.destroy(Error('The mail service did not answer.')), 15000)
    socket.setEncoding('utf8')
    socket.on('data', (part: string) => {
      heard += part
      if (heard.length > 20000) return socket.destroy(Error('The mail service said too much.'))
      for (let end = heard.indexOf('\n'); end >= 0; end = heard.indexOf('\n')) {
        const line = heard.slice(0, end)
        heard = heard.slice(end + 1)
        // "250-" announces more lines of the same answer.
        if (line[3] === '-' || step >= steps.length) continue
        const [expected, say] = steps[step++]
        // The answer can repeat an address, so only its number is reported.
        if (!line.startsWith(expected))
          return socket.destroy(Error(`The mail service answered ${line.slice(0, 3)} at step ${step}.`))
        socket.write(say + '\r\n')
        if (step === steps.length) {
          socket.end()
          resolve()
        }
      }
    })
    socket.on('error', reject)
    socket.on('close', () => {
      clearTimeout(late)
      reject(Error('The mail service closed the connection.'))
    })
  })
}

export function createEmailCodes(config: MailConfig, requireValue: Need) {
  const ready = !!(config.MAIL_HOST && config.MAIL_USER && config.MAIL_PASS && isAddress(config.MAIL_FROM))
  const codes = new Map<string, { hash: string; until: number; tries: number }>()
  const sent = new Map<string, number[]>()
  let all: number[] = []

  /**
   * Counts a request and mails the code. With `known` false nothing is mailed, but the limits and the answer
   * are the same. `later` answers before the mail is on its way, so that the time tells nothing either.
   */
  async function send(
    address: unknown,
    lang: unknown,
    purpose: Purpose = { kind: 'signup' },
    { known = true, later = false } = {},
  ) {
    requireValue(isAddress(address), 'Enter a valid email address.')
    requireValue(ready, 'Email is not available right now.', 503)
    const email = (address as string).toLowerCase()
    const now = Date.now()
    for (const [key, one] of codes) if (one.until <= now) codes.delete(key)
    for (const [key, times] of sent) if (times[times.length - 1] <= now - DAY) sent.delete(key)
    all = all.filter((time) => time > now - HOUR)
    const times = (sent.get(email) ?? []).filter((time) => time > now - DAY)
    requireValue(
      times.length < PER_DAY &&
        times.filter((time) => time > now - HOUR).length < PER_ADDRESS &&
        !(now - times[times.length - 1] < AGAIN_MS) &&
        all.length < PER_HOUR,
      'Wait a little before you ask for another code.',
      429,
    )
    sent.set(email, [...times, now])
    if (!known) return
    all.push(now)
    const key = keyOf(email, purpose)
    const code = String(randomInt(1000000)).padStart(6, '0')
    const entry = { hash: digest(key, code), until: now + CODE_MS, tries: 0 }
    const mailed = sendMail(config, address as string, mailPage(lang, code, purpose.kind)).then(
      () => !!codes.set(key, entry),
      (error: Error) => {
        console.error('Email code: ' + error.message)
        return false
      },
    )
    if (!later) requireValue(await mailed, 'The email could not be sent.', 502)
  }

  /** Throws for a wrong code. The code stays usable until `use`, in case the username is taken. */
  function check(address: string, code: unknown, purpose: Purpose = { kind: 'signup' }) {
    const key = keyOf(address, purpose)
    const entry = codes.get(key)
    const fits =
      entry &&
      entry.until > Date.now() &&
      ++entry.tries <= TRIES &&
      typeof code === 'string' &&
      digest(key, code) === entry.hash
    requireValue(fits, 'This code is wrong or has expired.', 403)
    entry!.tries--
  }
  /** Each code works once, also when two requests arrive together. */
  function use(address: string, purpose: Purpose = { kind: 'signup' }) {
    requireValue(codes.delete(keyOf(address, purpose)), 'This code is wrong or has expired.', 403)
  }
  /** Greets a new member. The account exists already, so nothing waits for this mail. */
  function greet(address: string, username: string, lang: unknown) {
    if (!ready) return
    void sendMail(config, address, welcomePage(lang, username)).catch((error: Error) =>
      console.error('Welcome email: ' + error.message),
    )
  }
  return { send, check, use, greet }
}
