import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const CORE_FILES = [
  'addons.mts',
  'admin.mjs',
  'callGuard.mts',
  'customization.mjs',
  'diagnostics.mjs',
  'encryption.mts',
  'entitlements.mts',
  'features.mjs',
  'fleet.mjs',
  'index.mjs',
  'limits.mts',
  'livekit.mjs',
  'mail.mts',
  'mailPage.mts',
  'node.mjs',
  'pictureLimits.mts',
  'pictures.mts',
  'portal.mjs',
  'relay.mjs',
  'store.mjs',
  'subscriptions.mts',
  'traffic.mjs',
  'updateSync.mjs',
  'version.mjs',
]

export function coreVersion(serverDir = import.meta.dirname) {
  try {
    const pkg = JSON.parse(readFileSync(join(serverDir, 'package.json'), 'utf8'))
    if (typeof pkg?.version === 'string' && pkg.version.trim()) return pkg.version.trim()
  } catch {}
  return '1.0.40'
}

export function coreBundleHash(serverDir = import.meta.dirname) {
  const hash = createHash('sha256')
  const sorted = [...CORE_FILES].sort()
  for (const file of sorted) {
    let raw
    try {
      raw = readFileSync(join(serverDir, file), 'utf8')
    } catch {
      continue
    }
    const normalized = raw.replace(/\r\n/g, '\n')
    hash.update(file + '\n' + normalized + '\n')
  }
  return hash.digest('hex')
}
