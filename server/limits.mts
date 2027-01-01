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
  /** Reads of the whole state. Every announced change causes one per client. */
  state: { burst: 300, ms: 10000 },
  /** Everything that makes other clients read their state again. */
  change: { burst: 60, ms: 20000 },
  createServer: { burst: 10, ms: 3600000 },
  /** Frames on one chat socket. */
  frame: { burst: 200, ms: 10000 },
  // Mobile carriers in Iran put many members behind one address.
  signIn: { burst: 120, ms: 60000 },
  register: { burst: 60, ms: 3600000 },
} satisfies Record<string, Rule>
export type RuleName = keyof typeof RULES

export const MAX_OWNED_SERVERS = 20
export const MAX_SERVER_CHANNELS = 200

const MAX_KEYS = 20000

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
