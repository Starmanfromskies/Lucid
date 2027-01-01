const normal = { width: 1260, height: 824 }
const minimum = { width: 1000, height: 660 }

function destination(from, area) {
  const bounds = {}
  for (const [axis, size] of [
    ['x', 'width'],
    ['y', 'height'],
  ]) {
    bounds[size] = Math.min(normal[size], area[size])
    const centered = from[axis] + Math.round((from[size] - bounds[size]) / 2)
    bounds[axis] = Math.max(area[axis], Math.min(centered, area[axis] + area[size] - bounds[size]))
  }
  return bounds
}

// The sizes of the card in src/launch.css: loading, with the help button, and with the support details.
const cards = {
  hidden: { width: 420, height: 310 },
  offer: { width: 420, height: 420 },
  open: { width: 460, height: 426 },
}

// The loading window already has the size of Lucid, so the card can grow without a resize. Windows gives a
// transparent window every click inside its bounds, so its region has to end where the card ends.
function cardRegion(bounds, ...names) {
  const width = Math.min(bounds.width, Math.max(...names.map((name) => cards[name].width)))
  const height = Math.min(bounds.height, Math.max(...names.map((name) => cards[name].height)))
  const x = Math.floor((bounds.width - width) / 2)
  const y = Math.floor((bounds.height - height) / 2)
  return { x, y, width: bounds.width - 2 * x, height: bounds.height - 2 * y }
}

function splashOptions(bounds) {
  return {
    ...bounds,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    thickFrame: false,
    hasShadow: false,
    resizable: false,
    maximizable: false,
  }
}

module.exports = { normal, minimum, destination, cards, cardRegion, splashOptions }
