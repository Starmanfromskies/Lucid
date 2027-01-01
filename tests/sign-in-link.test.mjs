import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createSignInLink, scheme, signInCode } from '../desktop/sign-in-link.cjs'

const code = 'aZ09_-'.repeat(7) + 'x'
const link = 'lucid://signin?code=' + code

test('only an exact sign-in link gives a code', () => {
  assert.equal(signInCode(['Lucid.exe', link]), code)
  assert.equal(signInCode(['Lucid.exe', 'lucid://signin/?code=' + code]), code)
  for (const wrong of [
    link + 'x',
    link.slice(0, -1),
    link + '&next=https://example.org',
    link + '\n',
    'lucid://other?code=' + code,
    'https://signin?code=' + code,
    'x' + link,
    '--hidden',
    undefined,
  ])
    assert.equal(signInCode(['Lucid.exe', wrong]), '', String(wrong))
})

test('a code is handed out once, expires, and leaves with a sign-in or sign-out', () => {
  let time = 0
  const links = createSignInLink(() => time)
  assert.equal(links.take(), '')
  assert.equal(links.offer(['Lucid.exe', '--hidden']), false)
  assert.equal(links.offer(['Lucid.exe', link]), true)
  assert.equal(links.take(), code)
  assert.equal(links.take(), '')
  links.offer([link])
  time = 15 * 60000
  assert.equal(links.take(), '')
  links.offer([link])
  links.drop()
  assert.equal(links.take(), '')
})

test('the packages and the uninstaller know the link scheme', () => {
  const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
  assert.deepEqual(JSON.parse(read('package.json')).build.protocols, [{ name: 'Lucid', schemes: [scheme] }])
  assert.match(read('build/installer.nsh'), /DeleteRegKey HKCU "Software\\Classes\\lucid"/)
})
