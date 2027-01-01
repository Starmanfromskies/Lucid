// Runs every UI test, three at a time. Each has its own server port and browser.
// `node tests/ui/all.mjs chat encryption` runs only those.
import { spawn } from 'node:child_process'
import { optimizeDeps, resolveConfig } from 'vite'

const all = ['run', 'themes', 'chat', 'panes', 'gifs', 'motion', 'addons', 'encryption', 'callMedia']
const queue = process.argv.length > 2 ? process.argv.slice(2) : all
let failed = 0
const one = (name) =>
  new Promise((resolve) => {
    const began = Date.now()
    const child = spawn(process.execPath, [
      new URL(name + '.mjs', import.meta.url).pathname.replace(/^\/(?=\w:)/, ''),
    ])
    let output = ''
    child.stdout.on('data', (d) => (output += d))
    child.stderr.on('data', (d) => (output += d))
    child.on('close', (code) => {
      if (code) failed++
      console.log(`${code ? 'FAILED' : 'passed'} ${name} in ${Math.round((Date.now() - began) / 1000)} s`)
      if (code) console.log(output.slice(-4000))
      resolve()
    })
  })
const lane = async () => {
  while (queue.length) await one(queue.shift())
}
// All tests share one cache of prepared packages. Fill it first: a test that replaces it breaks the others.
await optimizeDeps(await resolveConfig({ logLevel: 'error' }, 'serve'))
await Promise.all([lane(), lane(), lane()])
process.exitCode = failed ? 1 : 0
