import test from 'node:test'
import assert from 'node:assert/strict'
import {
  appThemes,
  contrast,
  defaultTheme,
  fullHex,
  mix,
  profileThemes,
  readableBase,
  retiredThemes,
  savedTheme,
} from '../src/themes.ts'

const hex = /^#[0-9a-f]{6}$/

test('The collection has twenty distinct themes beside the default', () => {
  assert.equal(appThemes.length, 21)
  assert.equal(appThemes[0], defaultTheme)
  for (const key of ['id', 'name', 'accent', 'base'])
    assert.equal(new Set(appThemes.map((t) => t[key])).size, 21, 'Repeated ' + key)
  for (const theme of appThemes) {
    assert.match(theme.id, /^[a-z]+(-[a-z]+)*$/)
    for (const key of ['accent', 'base', 'glow']) assert.match(theme[key], hex)
  }
  assert.deepEqual(
    profileThemes.slice(1).map(([name]) => name),
    appThemes.slice(1).map((t) => t.name),
  )
  for (const [name, accent, card] of profileThemes) {
    assert.match(accent + card, /^(#[0-9a-f]{6}){2}$/)
    assert.ok(contrast(accent, card) >= 4.5, name + ' profile accent')
    assert.ok(contrast('#ffffff', card) >= 7, name + ' profile text')
  }
})

test('Every theme keeps its text and buttons readable', () => {
  for (const { name, accent, base } of appThemes) {
    assert.ok(contrast('#f1f2f5', mix('#ffffff', base, 0.14)) >= 7, name + ' text')
    assert.ok(contrast('#a3a5af', mix('#ffffff', base, 0.09)) >= 4.5, name + ' secondary text')
    assert.ok(contrast(accent, base) >= 4.5, name + ' accent')
    assert.ok(contrast(accent, mix(accent, base, 0.16)) >= 4.5, name + ' selected row')
    assert.ok(contrast('#192111', accent) >= 4.5, name + ' button label')
    assert.equal(readableBase(base), base)
  }
})

test('Saved choices survive the new collection', () => {
  assert.equal(retiredThemes.length, 24)
  retiredThemes.forEach((id, i) => {
    assert.equal(savedTheme(String(i)), id)
    assert.equal(savedTheme(id), id)
  })
  assert.equal(savedTheme('0'), 'lucid')
  assert.equal(savedTheme('portal:emerald-dusk'), 'portal:emerald-dusk')
  for (const value of [undefined, null, '', '24', '-1', '1.5', 'portal:', 'missing', 'toString'])
    assert.equal(savedTheme(value), 'lucid', String(value))
})

test('Portal and custom colors are normalized and stay readable', () => {
  assert.equal(fullHex('#3Af'), '#33aaff')
  assert.equal(fullHex('#3afc'), '#33aaff')
  assert.equal(fullHex('#33AAFFCC'), '#33aaff')
  for (const base of ['#ffffff', '#ffff00', '#808080', '#3355ff']) {
    const dark = readableBase(base)
    assert.match(dark, hex)
    assert.ok(contrast('#a3a5af', mix('#ffffff', dark, 0.09)) >= 4.5, base + ' became ' + dark)
  }
})
