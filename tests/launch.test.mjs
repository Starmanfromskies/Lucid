import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { normal, destination, cards, cardRegion, splashOptions } from '../desktop/launch.cjs'
import { cardOrigin } from '../desktop/launch-updater.cjs'
import { phrases, shufflePhrases } from '../src/launchPhrases.ts'

test('the opening phrases include the three originals and 50 distinct short alternatives', () => {
  const shuffled = shufflePhrases()
  assert.equal(new Set(shuffled).size, 53)
  assert.deepEqual(new Set(shuffled), new Set(phrases))
  for (const phrase of ['Lucid Dreams', 'Lucid Games', 'Chat in lucidity'])
    assert.ok(shuffled.includes(phrase))
  assert.ok(shuffled.every((s) => s.length <= 36))
})

test('the expanded window stays centered and fits the current work area, including negative origins', () => {
  assert.deepEqual(
    destination({ x: 750, y: 365, width: 420, height: 310 }, { x: 0, y: 0, width: 1920, height: 1040 }),
    {
      x: 330,
      y: 108,
      width: 1260,
      height: 824,
    },
  )
  const small = { x: -960, y: -120, width: 960, height: 620 }
  assert.deepEqual(destination({ x: -425, y: 60, width: 420, height: 310 }, small), small)
})

test('the opening layer is transparent with no native border or shadow', () => {
  const options = splashOptions(normal)
  assert.equal(options.transparent, true)
  assert.equal(options.backgroundColor, '#00000000')
  for (const key of ['show', 'frame', 'thickFrame', 'hasShadow', 'resizable', 'maximizable'])
    assert.equal(options[key], false)
})
test('the normal window keeps its bounds after a centered reveal', () => {
  const bounds = { ...normal, x: 200, y: 90 }
  assert.deepEqual(destination(bounds, { x: 0, y: 0, width: 1920, height: 1080 }), bounds)
  assert.deepEqual(cardOrigin(bounds), { x: 620, y: 347 })
})

test('the loading window takes clicks only where its card is', () => {
  const window = { x: -900, y: 40, ...normal }
  assert.deepEqual(cardRegion(window, 'hidden'), { x: 420, y: 257, width: 420, height: 310 })
  // While the card changes its size, the region holds the larger one of both.
  assert.deepEqual(cardRegion(window, 'open', 'offer'), cardRegion(window, 'open'))
  assert.deepEqual(cardRegion({ width: 400, height: 300 }, 'open'), { x: 0, y: 0, width: 400, height: 300 })
  // An odd window puts the card on half a pixel, so the region reaches out to the next whole one.
  assert.deepEqual(cardRegion({ width: 1001, height: 701 }, 'hidden'), {
    x: 290,
    y: 195,
    width: 421,
    height: 311,
  })
})
test('the card has the same sizes in the window code and in the styles', () => {
  const css = readFileSync(new URL('../src/launch.css', import.meta.url), 'utf8')
  const size = { ...cards.hidden }
  for (const [name, selector] of [
    ['hidden', '.launch {'],
    ['offer', ".launch[data-support='offer'] {"],
    ['open', ".launch[data-support='open'] {"],
  ]) {
    const rule = css.slice(css.indexOf('\n' + selector) + 1).split('}')[0]
    const found = { ...size }
    for (const [, key, value] of rule.matchAll(/--launch-(width|height): (\d+)px/g))
      found[key] = Number(value)
    assert.deepEqual(found, cards[name])
  }
})
