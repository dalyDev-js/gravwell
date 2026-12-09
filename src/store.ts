import { reactive, watch } from 'vue'
import { sound, applySoundSettings } from './game/audio'

interface Saved {
  stars: Record<string, number>
  shots: Record<string, number>
  scores: Record<string, number>
  sfx: boolean
  music: boolean
}

const KEY = 'gravwell:v2'

function load(): Saved {
  const base: Saved = { stars: {}, shots: {}, scores: {}, sfx: true, music: true }
  try {
    const raw = localStorage.getItem(KEY) ?? localStorage.getItem('gravwell:v1')
    if (raw) {
      const v = JSON.parse(raw)
      if (typeof v.sound === 'boolean') { v.sfx = v.sound; v.music = v.sound; delete v.sound }
      return { ...base, ...v }
    }
  } catch { /* private mode */ }
  return base
}

export const progress = reactive(load())
sound.sfx = progress.sfx
sound.music = progress.music

watch(progress, (v) => {
  sound.sfx = v.sfx
  sound.music = v.music
  applySoundSettings()
  try { localStorage.setItem(KEY, JSON.stringify(v)) } catch { /* ignore */ }
}, { deep: true })

/** Saves a cleared level; returns whether the score is a new personal best. */
export function record(id: string, stars: number, shots: number, score: number) {
  const best = progress.scores[id] ?? 0
  progress.stars[id] = Math.max(progress.stars[id] ?? 0, stars)
  const prev = progress.shots[id]
  progress.shots[id] = prev ? Math.min(prev, shots) : shots
  progress.scores[id] = Math.max(best, score)
  return score > best
}

export function unlockedUpTo(count: number) {
  let n = 1
  while (n < count && progress.stars[`L${n}`] !== undefined) n++
  return n
}

export function totalStars() {
  return Object.entries(progress.stars).filter(([k]) => k.startsWith('L')).reduce((a, [, v]) => a + v, 0)
}

export function hiScore() {
  return Object.entries(progress.scores).filter(([k]) => k.startsWith('L')).reduce((a, [, v]) => a + v, 0)
}
