import { generateLevel } from './generator'

self.onmessage = (e: MessageEvent<{ seed: number; n: number; id: string }>) => {
  const { seed, n, id } = e.data
  const level = generateLevel(seed, n, id)
  self.postMessage(level)
}
