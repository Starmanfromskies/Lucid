import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startFakeMail } from '../tests/fakeMail.mjs'
import { createEmailCodes, isAddress } from './mail.mts'
import { mailPage, welcomePage } from './mailPage.mts'

const need = (ok, message, status = 400) => {
  if (!ok) throw Object.assign(Error(message), { status })
}

test('email codes: the mail, the tries and the limits', { timeout: 30000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lucid-mail-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const [key, cert] = [join(dir, 'key.pem'), join(dir, 'cert.pem')]
  const openssl = 'C:/Program Files/Git/usr/bin/openssl.exe'
  const args = ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost']
  execFileSync(
    existsSync(openssl) ? openssl : 'openssl',
    [...args, '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', key, '-out', cert],
    { stdio: 'pipe' },
  )
  const { server, mails, answers, port } = await startFakeMail(readFileSync(key), readFileSync(cert))
  t.after(() => server.close())
  t.mock.method(console, 'error', () => {})
  const config = {
    MAIL_HOST: '127.0.0.1',
    MAIL_PORT: port,
    MAIL_USER: 'user',
    MAIL_PASS: 'secret',
    MAIL_FROM: 'no-reply@lucidapp.ir',
    MAIL_CA: cert,
  }
  let now = 1_800_000_000_000
  t.mock.method(Date, 'now', () => now)

  for (const bad of [
    '',
    'a',
    'a@b',
    'a b@c.de',
    'a@c.de\r\nRCPT TO:<x@y.zz>',
    '<a@c.de>',
    'نام@c.de',
    null,
    {},
  ])
    assert.equal(isAddress(bad), false, String(bad))
  assert.ok(isAddress('first.last+game@mail.example.com'))

  const codes = createEmailCodes(config, need)
  await codes.send('Nima@example.com', 'fa')
  const [mail] = mails
  assert.deepEqual(mail.commands.slice(1), [
    'AUTH PLAIN ' + Buffer.from('\0user\0secret').toString('base64'),
    'MAIL FROM:<no-reply@lucidapp.ir>',
    'RCPT TO:<Nima@example.com>',
    'DATA',
  ])
  assert.ok(mail.head.includes('To: <Nima@example.com>'))
  assert.match(mail.text, /کد ساخت حساب/)
  // The page shows the same code, loads nothing and has no attachment.
  assert.ok(mail.html.includes(`>${mail.code}</div>`) && mail.html.includes('dir="rtl"'))
  assert.ok(!/src=|url\(|@import|<link|<script/.test(mail.html))
  const wrong = mail.code === '000000' ? '000001' : '000000'
  const refused = { status: 403 }

  // The address counts in any case, a right code stays until an account used it, and then it is gone.
  codes.check('nima@EXAMPLE.com', mail.code)
  codes.check('nima@example.com', mail.code)
  assert.throws(() => codes.check('other@example.com', mail.code), refused)
  codes.use('nima@example.com')
  assert.throws(() => codes.use('nima@example.com'), refused)
  assert.throws(() => codes.check('nima@example.com', mail.code), refused)

  // One mail a minute and five an hour for an address.
  await assert.rejects(codes.send('nima@example.com', 'fa'), { status: 429 })
  for (let i = 0; i < 4; i++) {
    now += 61000
    await codes.send('nima@example.com', 'en')
  }
  assert.match(mails.at(-1).text, /Your code for a new account/)
  now += 61000
  await assert.rejects(codes.send('nima@example.com', 'fa'), { status: 429 })
  now += 3600000

  // Ten in a day, also for somebody who waits.
  for (let i = 0; i < 10; i++) {
    await codes.send('often@example.com', 'fa')
    now += 3600000
  }
  await assert.rejects(codes.send('often@example.com', 'fa'), { status: 429 })
  now += 24 * 3600000

  // A code is good for one purpose and, with a username, for one account.
  const reset = { kind: 'reset', username: 'Nima' }
  await codes.send('two@example.com', 'fa', reset)
  const { code: resetCode, text: resetText } = mails.at(-1)
  assert.match(resetText, /کلید بازیابی/)
  assert.throws(() => codes.check('two@example.com', resetCode), refused)
  assert.throws(() => codes.check('two@example.com', resetCode, { kind: 'email', username: 'nima' }), refused)
  assert.throws(() => codes.check('two@example.com', resetCode, { kind: 'reset', username: 'sara' }), refused)
  codes.check('two@example.com', resetCode, { kind: 'reset', username: 'nima' })
  codes.use('two@example.com', reset)
  // An unknown account gets the same limits and no mail.
  const count = mails.length
  await codes.send('nobody@example.com', 'fa', reset, { known: false, later: true })
  await assert.rejects(codes.send('nobody@example.com', 'fa', reset, { known: false }), { status: 429 })
  assert.equal(mails.length, count)

  // Five wrong tries end a code, and so do ten minutes.
  await codes.send('nima@example.com', 'fa')
  for (let i = 0; i < 5; i++) assert.throws(() => codes.check('nima@example.com', wrong), refused)
  assert.throws(() => codes.check('nima@example.com', mails.at(-1).code), refused)
  await codes.send('late@example.com', 'fa')
  now += 10 * 60000
  assert.throws(() => codes.check('late@example.com', mails.at(-1).code), refused)

  // A refused mail gives no code, and its address is not in the log.
  const before = mails.length
  answers.RCPT = '550 no such user gone@example.com'
  await assert.rejects(codes.send('gone@example.com', 'fa'), { status: 502 })
  assert.equal(mails.length, before)
  const logged = console.error.mock.calls.map((call) => call.arguments.join(' ')).join('\n')
  assert.match(logged, /answered 550/)
  assert.ok(!/gone@|secret/.test(logged))
  await assert.rejects(createEmailCodes({}, need).send('nima@example.com', 'fa'), { status: 503 })
})

test('the mail for a forgotten password names the recovery key, the one for a new account does not', () => {
  for (const [lang, key] of [
    ['fa', 'کلید بازیابی'],
    ['en', 'recovery key'],
  ]) {
    const reset = mailPage(lang, '012345', 'reset')
    assert.equal(reset.subject, '012345 is your Lucid password reset code')
    for (const body of [reset.text, reset.html]) assert.ok(body.includes('012345') && body.includes(key))
    assert.ok(!mailPage(lang, '012345').html.includes(key))
  }
})

test('phones can find the code: an English sentence has it in one piece, in every language', () => {
  for (const lang of ['fa', 'en']) {
    const { subject, text, html } = mailPage(lang, '012345')
    assert.equal(subject, '012345 is your Lucid verification code')
    assert.ok(text.startsWith('Your Lucid verification code is 012345.\n'))
    // The preview of the mail begins with it, before anything else in the page.
    assert.match(html, /<body[^>]*>\s*<div[^>]*>Your Lucid verification code is 012345\. /)
  }
})

test('the welcome mail names the account, links only to lucidapp.ir and has no code', () => {
  for (const [lang, title] of [
    ['fa', 'خوش آمدید'],
    ['en', 'Welcome'],
  ]) {
    const { subject, text, html } = welcomePage(lang, 'nima_1')
    assert.ok(subject.includes(title))
    for (const body of [text, html]) assert.ok(body.includes('nima_1') && body.includes('/forgot'))
    assert.ok(!/\d{6}/.test(text) && !/src=|url\(|@import|<link|<script/.test(html))
    for (const [, url] of html.matchAll(/href="([^"]+)"/g)) assert.match(url, /^https:\/\/lucidapp\.ir/)
  }
})
