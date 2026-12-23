// Compares the server modules a core reports with the ones packaged in this panel.
const parse = (v) => /^(\d+)\.(\d+)\.(\d+)/.exec(String(v ?? ''))?.slice(1).map(Number)

function newer(a, b) {
  const x = parse(a),
    y = parse(b)
  if (!x) return false
  if (!y) return true
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}

// A different hash alone is not enough. A core that is ahead of this panel must stay as it is.
function outdated(core, bundled) {
  if (!core?.coreHash) return true
  if (!bundled?.hash || core.coreHash === bundled.hash) return false
  return !newer(core.coreVersion, bundled.version)
}

module.exports = { newer, outdated }
