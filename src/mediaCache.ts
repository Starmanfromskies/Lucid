// Immutable media kept as Blobs in IndexedDB across restarts and shown through object URLs. Profile
// pictures, chat attachments and Tenor GIFs each have their own database and limits. If IndexedDB is
// unavailable a cache works in memory only.
type Entry = {
  blob?: Blob
  url?: string
  size: number
  // Mounted components showing this item. Their URL is never revoked.
  users: number
  used: number
  loading?: Promise<string>
}
type Options = {
  database: string
  diskBudget: number
  memoryBudget: number
}

const caches = new Set<(budget?: number) => void>()

// Release unmounted media promptly when hidden in the tray so idle RAM stays low.
if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  const releaseHidden = () => {
    if (document.hidden || document.documentElement.hasAttribute('data-art-paused'))
      for (const trim of caches) trim(0)
  }
  document.addEventListener('visibilitychange', releaseHidden)
  new MutationObserver(releaseHidden).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-art-paused'],
  })
}

export function createMediaCache({ database: databaseName, diskBudget, memoryBudget }: Options) {
  const entries = new Map<string, Entry>()
  let memoryBytes = 0
  let clock = 0
  let trimTimer: ReturnType<typeof setTimeout> | undefined

  function entry(id: string) {
    let found = entries.get(id)
    if (!found) {
      found = { size: 0, users: 0, used: 0 }
      entries.set(id, found)
    }
    return found
  }

  function remember(found: Entry, blob: Blob) {
    if (!found.url) {
      found.blob = blob
      found.url = URL.createObjectURL(blob)
      found.size = blob.size
      memoryBytes += blob.size
    }
    found.used = ++clock
    scheduleTrim()
    return found.url
  }

  function forget(id: string, found: Entry) {
    if (found.url) {
      URL.revokeObjectURL(found.url)
      memoryBytes -= found.size
    }
    entries.delete(id)
  }

  // Runs after the current React commit, so an item released by one component and taken by another in
  // the same commit keeps its URL.
  function scheduleTrim() {
    trimTimer ??= setTimeout(() => {
      trimTimer = undefined
      trimMemory()
    }, 0)
  }

  function trimMemory(budget = memoryBudget) {
    for (const [id, found] of entries) {
      if (!found.url && !found.loading && !found.users) entries.delete(id)
    }
    if (memoryBytes <= budget) return
    const idle = [...entries]
      .filter(([, e]) => e.url && !e.users && !e.loading)
      .sort((a, b) => a[1].used - b[1].used)
    for (const [id, found] of idle) {
      if (memoryBytes <= budget) break
      forget(id, found)
    }
  }
  caches.add(trimMemory)

  // 'blobs' holds the bytes, 'meta' holds { id, size, used } for LRU eviction, so recording a use never
  // rewrites a Blob.
  let database: Promise<IDBDatabase | null> | undefined
  function disk() {
    database ??= new Promise<IDBDatabase | null>((resolve) => {
      try {
        const request = indexedDB.open(databaseName, 1)
        request.onupgradeneeded = () => {
          const db = request.result
          db.createObjectStore('blobs')
          db.createObjectStore('meta', { keyPath: 'id' }).createIndex('used', 'used')
        }
        request.onsuccess = () => {
          const db = request.result
          db.onversionchange = () => db.close()
          db.onclose = () => {
            database = undefined
          }
          resolve(db)
        }
        request.onerror = request.onblocked = () => resolve(null)
      } catch {
        resolve(null)
      }
    })
    return database
  }

  function transaction<T>(stores: string[], mode: IDBTransactionMode, work: (tx: IDBTransaction) => () => T) {
    return disk().then(
      (db) =>
        new Promise<T | undefined>((resolve) => {
          if (!db) return resolve(undefined)
          try {
            const tx = db.transaction(stores, mode)
            const result = work(tx)
            tx.oncomplete = () => resolve(result())
            tx.onerror = tx.onabort = () => resolve(undefined)
          } catch {
            resolve(undefined)
          }
        }),
    )
  }

  function readDisk(id: string) {
    return transaction(['blobs'], 'readonly', (tx) => {
      const request = tx.objectStore('blobs').get(id)
      return () => (request.result instanceof Blob ? request.result : undefined)
    }).then((blob) => {
      if (blob) touch(id)
      return blob
    })
  }

  let diskTimer: ReturnType<typeof setTimeout> | undefined
  function writeDisk(id: string, blob: Blob) {
    clearTimeout(diskTimer)
    diskTimer = setTimeout(trimDisk, 10_000)
    return transaction(['blobs', 'meta'], 'readwrite', (tx) => {
      tx.objectStore('blobs').put(blob, id)
      tx.objectStore('meta').put({ id, size: blob.size, used: Date.now() })
      return () => undefined
    })
  }

  // Recording uses is batched. Eviction order only needs to be roughly right.
  const touched = new Set<string>()
  let touchTimer: ReturnType<typeof setTimeout> | undefined
  function touch(id: string) {
    touched.add(id)
    touchTimer ??= setTimeout(() => {
      touchTimer = undefined
      const ids = [...touched]
      touched.clear()
      const now = Date.now()
      void transaction(['meta'], 'readwrite', (tx) => {
        const meta = tx.objectStore('meta')
        for (const key of ids) {
          const request = meta.get(key)
          request.onsuccess = () => {
            if (request.result) meta.put({ ...request.result, used: now })
          }
        }
        return () => undefined
      })
    }, 5000)
  }

  function trimDisk() {
    void transaction(['blobs', 'meta'], 'readwrite', (tx) => {
      const meta = tx.objectStore('meta')
      const blobs = tx.objectStore('blobs')
      const request = meta.index('used').getAll()
      request.onsuccess = () => {
        const records = request.result as { id: string; size: number }[]
        let total = records.reduce((sum, r) => sum + r.size, 0)
        for (const record of records) {
          if (total <= diskBudget) break
          meta.delete(record.id)
          blobs.delete(record.id)
          total -= record.size
        }
      }
      return () => undefined
    })
  }

  // Counts sign-outs and other wipes, so a transfer that finishes afterwards is not stored again.
  let generation = 0

  return {
    /** The object URL if the item is ready in memory. */
    peek(id: string) {
      const found = entries.get(id)
      if (found?.url) found.used = ++clock
      return found?.url
    },
    /** Keeps the item's URL alive until the returned function runs. */
    hold(id: string) {
      const found = entry(id)
      found.users++
      let held = true
      return () => {
        if (!held) return
        held = false
        found.users--
        scheduleTrim()
      }
    },
    /** Memory first, then this PC, then `fetcher`. Simultaneous callers share one transfer. */
    load(id: string, fetcher: () => Promise<Blob>) {
      const found = entry(id)
      if (found.url) {
        found.used = ++clock
        return Promise.resolve(found.url)
      }
      found.loading ??= (async () => {
        const started = generation
        try {
          let blob = await readDisk(id)
          const fetched = !blob
          blob ??= await fetcher()
          if (started !== generation) throw Error('This file is no longer available.')
          if (fetched) void writeDisk(id, blob)
          return remember(found, blob)
        } finally {
          found.loading = undefined
          scheduleTrim()
        }
      })()
      return found.loading
    },
    /** The bytes if they are already on this PC. */
    async read(id: string) {
      return entries.get(id)?.blob ?? (await readDisk(id))
    },
    async has(id: string) {
      if (entries.get(id)?.url) return true
      const stored = await transaction(['meta'], 'readonly', (tx) => {
        const request = tx.objectStore('meta').getKey(id)
        return () => request.result !== undefined
      })
      return stored === true
    },
    put(id: string, blob: Blob) {
      remember(entry(id), blob)
      void writeDisk(id, blob)
    },
    /** Stores bytes on this PC without keeping them in memory. */
    store(id: string, blob: Blob) {
      return writeDisk(id, blob)
    },
    /** Removes the item from this PC. A component that still shows it keeps its URL until it unmounts. */
    drop(id: string) {
      const found = entries.get(id)
      if (found && !found.users && !found.loading) forget(id, found)
      void transaction(['blobs', 'meta'], 'readwrite', (tx) => {
        tx.objectStore('blobs').delete(id)
        tx.objectStore('meta').delete(id)
        return () => undefined
      })
    },
    clear() {
      generation++
      touched.clear()
      for (const [id, found] of entries) forget(id, found)
      return transaction(['blobs', 'meta'], 'readwrite', (tx) => {
        tx.objectStore('blobs').clear()
        tx.objectStore('meta').clear()
        return () => undefined
      })
    },
  }
}
