// Endless decorations (frames, animated names, badges, scenes, the Status Line, speaking waves) share this
// clock. Left alone, Chromium redraws each of them at the refresh rate of the display, so one name and one
// frame kept more than a whole CPU core busy on a 300 Hz monitor. The clock moves all of them together 30 times
// a second, and the quick ones 60 times. Transitions and animations that end keep the full rate.
//
// CSS stays in charge of what runs: an animation that a rule pauses (unfocused, hidden, off screen, a chat
// row without the pointer) is skipped here and continues from the same place later.
const CALM = 1000 / 30
const QUICK = 1000 / 60
// A cycle shorter than this looks uneven at the calm rate: speaking waves, spinners, an urgent Status Line.
const QUICK_CYCLE = 1000
// While everything rests the clock only looks whether a style change let something run again.
const REST = 250

const paces = new WeakMap<Animation, number>()
// Every endless animation with the length of its cycle and the live style of the element it belongs to.
const owned = new Map<CSSAnimation, { cycle: number; style: CSSStyleDeclaration }>()
// Pictures that move by being drawn again, with the live style that lets them run.
const drawn = new Map<Element, { draw: (now: number) => void; style: CSSStyleDeclaration }>()
let fresh = false
let resting = true
let timer: number | undefined
let last = 0
// Time that the calm animations still have to catch up on.
let owed = 0

/** How fast an endless animation runs, as a multiple of its CSS duration. Its position does not jump. */
export function setPace(animation: Animation, pace: number) {
  paces.set(animation, pace)
  wakeMotion()
}

/** Calls `draw` at the calm rate for as long as the styles of the element let its animations run. */
export function drive(element: Element, draw: (now: number) => void) {
  drawn.set(element, { draw, style: getComputedStyle(element) })
  wakeMotion()
  return () => void drawn.delete(element)
}

// The clock holds every animation paused and moves it by hand. A paused animation keeps its exact time and asks
// for no frames. (A playback rate of 0 also asks for none, but Chromium then draws one frame of the start
// whenever the styles pause the animation.)
function adopt() {
  fresh = false
  for (const animation of document.getAnimations()) {
    if (!(animation instanceof CSSAnimation) || owned.has(animation)) continue
    const effect = animation.effect
    if (!(effect instanceof KeyframeEffect) || !effect.target) continue
    const timing = effect.getComputedTiming()
    if (timing.iterations !== Infinity) continue
    animation.pause()
    owned.set(animation, {
      cycle: Number(timing.duration) || 0,
      style: getComputedStyle(effect.target, effect.pseudoElement),
    })
  }
}

// The styles still decide what moves. Their play state no longer reaches an animation paused from script.
function mayRun(animation: CSSAnimation, style: CSSStyleDeclaration) {
  const states = style.animationPlayState.split(', ')
  if (states.length === 1) return states[0] === 'running'
  const at = style.animationName.split(', ').indexOf(animation.animationName)
  return at >= 0 && states[at % states.length] === 'running'
}

function step() {
  timer = undefined
  if (fresh) adopt()
  if (document.hidden) {
    resting = true
    return
  }
  const now = performance.now()
  // Nothing moved while the clock rested, so that time does not count.
  const passed = resting ? 0 : Math.min(now - last, 4 * CALM)
  last = now
  owed = resting ? 0 : owed + passed
  // Timers are a little early or late. A calm step is due once most of its time has gone by.
  const due = owed > CALM - QUICK / 2
  // Read everything before the first write, so a step costs one style update.
  const moves: [CSSAnimation, number][] = []
  let quick = false
  resting = true
  for (const [animation, { cycle, style }] of owned) {
    if (animation.playState === 'idle') {
      owned.delete(animation)
      continue
    }
    if (!mayRun(animation, style)) continue
    resting = false
    const pace = paces.get(animation) ?? 1
    const fast = cycle / pace < QUICK_CYCLE
    quick ||= fast
    const time = fast ? passed : due ? owed : 0
    if (time > 0) moves.push([animation, Number(animation.currentTime ?? 0) + time * pace])
  }
  const draws: ((now: number) => void)[] = []
  for (const { draw, style } of drawn.values()) {
    if (style.animationPlayState !== 'running') continue
    resting = false
    if (due) draws.push(draw)
  }
  for (const [animation, time] of moves) animation.currentTime = time
  for (const draw of draws) draw(now)
  if (due) owed = 0
  if (!owned.size && !drawn.size) return
  const wait = resting ? REST : quick ? QUICK : CALM
  timer = window.setTimeout(step, Math.max(4, wait - (performance.now() - now)))
}

/** Call after anything that may let a resting animation run again. */
export function wakeMotion() {
  if (timer !== undefined) {
    if (!resting) return
    window.clearTimeout(timer)
  }
  timer = window.setTimeout(step, 0)
}

export function startMotionClock() {
  const started = () => {
    fresh = true
    wakeMotion()
  }
  document.addEventListener('animationstart', started, true)
  // Chat rows and menus animate their decorations under the pointer or the keyboard focus.
  for (const name of ['pointerover', 'focusin']) document.addEventListener(name, wakeMotion, true)
  window.addEventListener('focus', wakeMotion)
  document.addEventListener('visibilitychange', wakeMotion)
  new MutationObserver(wakeMotion).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-inactive', 'data-art-paused'],
  })
}
