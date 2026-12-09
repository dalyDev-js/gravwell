import { reactive, watch } from 'vue'
import { sound } from './game/audio'

interface Saved {
  stars: Record<string, number>
  shots: Record<string, number>
  sound: boolean
}

const KEY = 'gravwell:v1'

function load(): Saved {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return { stars: {}, shots: {}, sound: true, ...JSON.parse(raw) }
  } catch { /* private mode */ }
  return { stars: {}, shots: {}, sound: true }
}

export const progress = reactive(load())
sound.enabled = progress.sound

watch(progress, (v) => {
  sound.enabled = v.sound
  try { localStorage.setItem(KEY, JSON.stringify(v)) } catch { /* ignore */ }
}, { deep: true })

export function record(id: string, stars: number, shots: number) {
  progress.stars[id] = Math.max(progress.stars[id] ?? 0, stars)
  const prev = progress.shots[id]
  progress.shots[id] = prev ? Math.min(prev, shots) : shots
}

export function unlockedUpTo(count: number) {
  let n = 1
  while (n < count && progress.stars[`L${n}`] !== undefined) n++
  return n
}

export function totalStars() {
  return Object.entries(progress.stars).filter(([k]) => k.startsWith('L')).reduce((a, [, v]) => a + v, 0)
}
