/** Minimal transactional IndexedDB fake for this adapter's API surface. */
type Row = Record<string, unknown>
type Range = { lower: unknown[]; upper: unknown[] }
type FakeRequest = { result?: unknown; onupgradeneeded?: () => void; onsuccess?: () => void }

export function memoryIndexedDB() {
  const stores = new Map<string, Map<string, Row>>()
  let opened = false
  let failNext = false
  const keyOf = (name: string, value: Row) => name === 'sessions'
    ? (value.header as { id: string }).id : [value.sessionId, value.index]
  const matches = (key: string, range: Range) => {
    const [id, index] = JSON.parse(key) as [string, number]
    return id === range.lower[0] && index >= Number(range.lower[1]) && index <= Number(range.upper[1])
  }
  const db = {
    close() {},
    createObjectStore(name: string) { stores.set(name, new Map()) },
    transaction() {
      const operations: (() => void)[] = []
      let draft = new Map<string, Map<string, Row>>()
      const tx = {
        oncomplete: undefined as (() => void) | undefined,
        onabort: undefined as (() => void) | undefined,
        onerror: undefined as (() => void) | undefined,
        error: new DOMException('Full', 'QuotaExceededError'),
        objectStore(name: string) {
          const values = () => draft.get(name)!
          return {
            put(value: Row) { operations.push(() => values().set(JSON.stringify(keyOf(name, value)), structuredClone(value))) },
            get(key: unknown) {
              const req: FakeRequest = {}
              operations.push(() => { req.result = structuredClone(values().get(JSON.stringify(key))) })
              return req
            },
            getAll(range?: Range) {
              const req: FakeRequest = {}
              operations.push(() => {
                req.result = [...values()].filter(([key]) => !range || matches(key, range))
                  .map(([, value]) => structuredClone(value))
                  .sort((a, b) => Number(a.index ?? 0) - Number(b.index ?? 0))
              })
              return req
            },
            delete(key: unknown) {
              operations.push(() => {
                if (typeof key === 'object' && key && 'lower' in key) {
                  for (const k of values().keys()) if (matches(k, key as Range)) values().delete(k)
                } else values().delete(JSON.stringify(key))
              })
            },
          }
        },
      }
      // Promise microtasks let callers attach transaction handlers synchronously.
      void Promise.resolve().then(() => {
        if (failNext) { failNext = false; tx.onabort?.(); return }
        draft = new Map([...stores].map(([name, values]) => [name, new Map(values)]))
        for (const operation of operations) operation()
        for (const [name, values] of draft) stores.set(name, values)
        tx.oncomplete?.()
      })
      return tx
    },
  }
  return {
    factory: {
      open() {
        const request: FakeRequest = { result: db }
        void Promise.resolve().then(() => {
          if (!opened) { opened = true; request.onupgradeneeded?.() }
          request.onsuccess?.()
        })
        return request
      },
    },
    keyRange: { bound: (lower: unknown[], upper: unknown[]) => ({ lower, upper }) },
    failNextTransaction() { failNext = true },
    stores,
  }
}
