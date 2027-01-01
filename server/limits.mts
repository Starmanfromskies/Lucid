// Keeps one member or one address from flooding the core. The counters live in memory
// and a restart clears them.

/** Up to `burst` actions at once. The allowance refills evenly over `ms`. */
export type Rule = { burst: number; ms: number }

export const RULES = {
  /** New messages of one member. */
  send: { burst: 30, ms: 10000 },
  /** Edits, pins, reactions and deletions of one member. */
  message: { burst: 60, ms: 10000 },
  /** Searches read the whole conversation. */
  search: { burst: 20, ms: 10000 },
  /** Pictures, attachments, pages of messages and call tokens. */
  read: { burst: 600, ms: 10000 },
  /** Reads of the whole state. Every announced change causes one per client. */
  state: { burst: 300, ms: 10000 },
  /** Everything that makes other clients read their state again. */
  change: { burst: 60, ms: 20000 },
  createServer: { burst: 10, ms: 3600000 },
  /** Frames on all chat sockets of one member. */
  frame: { burst: 200, ms: 10000 },
  // Mobile carriers in Iran put many members behind one address.
  signIn: { burst: 120, ms: 60000 },
  register: { burst: 60, ms: 3600000 },
} satisfies Record<string, Rule>
export type RuleName = keyof typeof RULES

export const MAX_OWNED_SERVERS = 20
export const MAX_SERVER_CHANNELS = 200

/** Chat sockets of one member. The oldest one makes room. */
export const MAX_SOCKETS = 12
/** Chat sockets of one address that have not signed in yet. */
export const MAX_WAITING_SOCKETS = 200
/** Large uploads of one member at the same time. */
export const MAX_UPLOADS = 4
/** Answers with a picture or a file that one member receives at the same time. Others wait. */
export const MAX_FILE_ANSWERS = 8
/** Request bodies that are still arriving, in memory. */
export const MEMBER_BODY_BYTES = 40 * 1024 * 1024
export const ALL_BODY_BYTES = 384 * 1024 * 1024
/** A transfer that moves less than this in a minute has stalled. Slow mobile connections are far above. */
export const STALL = { ms: 60000, bytes: 16384 }

const MAX_KEYS = 20000

/** Ends a transfer that has stalled. Call `seen` for its bytes and `stop` at the end. */
export function watchStall(end: () => void, { ms, bytes } = STALL) {
  let moved = 0
  const timer = setInterval(() => {
    if (moved < bytes) end()
    moved = 0
  }, ms)
  timer.unref()
  return {
    seen(n: number) {
      moved += n
    },
    stop: () => clearInterval(timer),
  }
}

/** Lets `size` jobs of one member run. The next ones wait for their turn. */
export function createLanes(size: number) {
  const lanes = new Map<number, { running: number; waiting: (() => void)[] }>()
  return async function enter(who: number): Promise<() => void> {
    let lane = lanes.get(who)
    if (!lane) lanes.set(who, (lane = { running: 0, waiting: [] }))
    if (lane.running < size) lane.running++
    else await new Promise<void>((resolve) => lane.waiting.push(resolve))
    let left = false
    return () => {
      if (left) return
      left = true
      const next = lane.waiting.shift()
      if (next) next()
      else if (!--lane.running) lanes.delete(who)
    }
  }
}

export function createLimits(rules: Record<RuleName, Rule> = RULES) {
  const buckets = new Map<string, { left: number; at: number; rule: Rule }>()

  function sweep(now = Date.now()) {
    for (const [key, b] of buckets)
      if (b.left + ((now - b.at) * b.rule.burst) / b.rule.ms >= b.rule.burst) buckets.delete(key)
  }

  /** Counts one action. False means it must be refused. */
  function take(name: RuleName, who: string | number, now = Date.now()) {
    const rule = rules[name]
    const key = name + ':' + who
    let bucket = buckets.get(key)
    if (!bucket) {
      if (buckets.size >= MAX_KEYS) {
        sweep(now)
        while (buckets.size >= MAX_KEYS) buckets.delete(buckets.keys().next().value!)
      }
      buckets.set(key, (bucket = { left: rule.burst, at: now, rule }))
    }
    const passed = Math.max(0, now - bucket.at)
    bucket.left = Math.min(rule.burst, bucket.left + (passed * rule.burst) / rule.ms)
    bucket.at = now
    if (bucket.left < 1) return false
    bucket.left--
    return true
  }

  return { take, sweep }
}
