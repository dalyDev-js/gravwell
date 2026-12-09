import type { Level } from './game/physics'
import { campaignSeed, dailyNumber } from './game/generator'
import { hashString } from './game/rng'
import GenWorker from './game/worker?worker'

const cache = new Map<string, Promise<Level>>()
let worker: Worker | null = null
const pending = new Map<string, (l: Level) => void>()

function getWorker() {
  if (!worker) {
    worker = new GenWorker()
    worker.onmessage = (e: MessageEvent<Level>) => {
      const res = pending.get(e.data.id)
      pending.delete(e.data.id)
      res?.(e.data)
    }
  }
  return worker
}

function request(id: string, seed: number, n: number): Promise<Level> {
  let p = cache.get(id)
  if (!p) {
    p = new Promise<Level>((resolve) => {
      pending.set(id, resolve)
      getWorker().postMessage({ id, seed, n })
    })
    cache.set(id, p)
  }
  return p
}

export function campaignLevel(n: number) {
  return request(`L${n}`, campaignSeed(n), n)
}

export function dailyLevel() {
  const d = dailyNumber()
  // difficulty swings through the week, mid-campaign range
  const diff = 8 + ((d * 5) % 13)
  return { number: d, level: request(`D${d}`, hashString(`gravwell-daily-${d}`), diff) }
}

export function prefetch(n: number) {
  void campaignLevel(n)
}
