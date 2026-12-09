import { mulberry32, range, pick, type Rng } from './rng'
import {
  WORLD_W, WORLD_H, MAX_SPEED, simulate,
  type Body, type Level, type Vec,
} from './physics'

const A = ['Kepler', 'Lagrange', 'Halley', 'Vega', 'Lyra', 'Orion', 'Cygnus', 'Draco', 'Hydra', 'Rigel', 'Sirius', 'Altair', 'Nova', 'Tycho', 'Herschel', 'Lumen']
const B = ['Fold', 'Drift', 'Gate', 'Reach', 'Spiral', 'Hollow', 'Crossing', 'Veil', 'Arc', 'Loop', 'Rift', 'Tide', 'Well', 'Bend', 'Knot', 'Wake']

export const LEVEL_COUNT = 30

function nameFor(seed: number) {
  const r = mulberry32(Math.imul(seed ^ 0x5bd1e995, 0x27d4eb2d))
  r()
  return `${pick(r, A)} ${pick(r, B)}`
}

interface Spec {
  planets: number
  giants: number
  moons: number
  repulsors: number
  blackholes: number
  preview: number
  minF: number
  maxF: number
}

function specFor(n: number, r: Rng): Spec {
  return {
    planets: Math.min(1 + Math.floor((n + 1) / 4), 4),
    giants: n >= 4 ? (r() < 0.25 + n * 0.02 ? 1 : 0) : 0,
    moons: n >= 6 ? (n >= 15 ? 2 : 1) : 0,
    repulsors: n >= 9 ? (n >= 20 ? 2 : 1) : 0,
    blackholes: n >= 12 && r() < 0.5 ? 1 : 0,
    preview: Math.max(60, Math.round(380 - n * 11)),
    minF: 0.002,
    maxF: n <= 2 ? 0.22 : Math.max(0.015, 0.14 - n * 0.0045),
  }
}

function far(p: Vec, items: { x: number; y: number; r: number }[], pad: number) {
  return items.every((o) => Math.hypot(o.x - p.x, o.y - p.y) > o.r + pad)
}

function build(seed: number, n: number, id: string): Level {
  const r = mulberry32(seed)
  const spec = specFor(n, r)
  const start = { x: range(r, 150, WORLD_W - 150), y: WORLD_H - 130 }
  const hole = { x: range(r, 110, WORLD_W - 110), y: range(r, 130, 380), r: 34 }
  const bodies: Body[] = []
  const occupied = [
    { x: start.x, y: start.y, r: 70 },
    { x: hole.x, y: hole.y, r: 60 },
  ]

  const place = (rad: number, pad: number, bias?: Vec): Vec | null => {
    for (let i = 0; i < 80; i++) {
      const p = bias && i < 30
        ? { x: bias.x + range(r, -90, 90), y: bias.y + range(r, -90, 90) }
        : { x: range(r, rad + 20, WORLD_W - rad - 20), y: range(r, 200, WORLD_H - 260) }
      if (p.x < rad || p.x > WORLD_W - rad) continue
      if (far(p, occupied, rad + pad)) return p
    }
    return null
  }

  const add = (b: Omit<Body, 'x' | 'y'>, pad: number, bias?: Vec) => {
    const p = place(b.r, pad, bias)
    if (!p) return -1
    bodies.push({ ...b, x: p.x, y: p.y })
    occupied.push({ x: p.x, y: p.y, r: b.r + (b.orbit ? 0 : 0) })
    return bodies.length - 1
  }

  // First body blocks the straight line from launch to wormhole.
  const mid = { x: (start.x + hole.x) / 2, y: (start.y + hole.y) / 2 }
  for (let i = 0; i < spec.giants; i++) {
    const rad = range(r, 62, 78)
    add({ kind: 'giant', r: rad, gm: 7600 * rad * rad, hue: range(r, 20, 60), ring: true }, 40, i === 0 ? mid : undefined)
  }
  for (let i = 0; i < spec.planets; i++) {
    const rad = range(r, 30, 54)
    add(
      { kind: 'planet', r: rad, gm: 9500 * rad * rad, hue: pick(r, [200, 220, 30, 280, 330, 15]), ring: r() < 0.2 },
      36,
      bodies.length === 0 ? mid : undefined,
    )
  }
  for (let i = 0; i < spec.blackholes; i++) {
    add({ kind: 'blackhole', r: 13, gm: 3.0e7, hue: 270 }, 80)
  }
  for (let i = 0; i < spec.repulsors; i++) {
    const rad = range(r, 20, 26)
    add({ kind: 'repulsor', r: rad, gm: -1.5e7, hue: 175 }, 50)
  }
  const anchors = bodies.map((b, i) => ({ b, i })).filter(({ b }) => b.kind === 'planet' || b.kind === 'giant')
  for (let i = 0; i < spec.moons && anchors.length; i++) {
    const { b, i: idx } = anchors[i % anchors.length]
    const rad = range(r, 11, 15)
    bodies.push({
      kind: 'moon', x: b.x, y: b.y, r: rad, gm: 2.2e6, hue: 40,
      orbit: { around: idx, radius: b.r + range(r, 45, 75), speed: (r() < 0.5 ? -1 : 1) * range(r, 0.55, 1.1), phase: range(r, 0, Math.PI * 2) },
    })
  }

  return { id, seed, bodies, start, hole, dust: [], previewSteps: spec.preview, name: nameFor(seed) }
}

interface Scan { f: number; best: { vx: number; vy: number } | null }

function velocity(angleDeg: number, power: number) {
  const a = (angleDeg * Math.PI) / 180
  return { vx: Math.cos(a) * MAX_SPEED * power, vy: Math.sin(a) * MAX_SPEED * power }
}

/** Coarse scan of the launch space; returns the share of winning shots and a robust one. */
function scan(level: Level): Scan {
  const ANG = 120
  const POW = 9
  const grid: boolean[][] = []
  let wins = 0
  for (let p = 0; p < POW; p++) {
    grid[p] = []
    const power = 0.3 + (0.7 * p) / (POW - 1)
    for (let a = 0; a < ANG; a++) {
      const { vx, vy } = velocity((a * 360) / ANG, power)
      const ok = simulate(level, vx, vy).result === 'win'
      grid[p][a] = ok
      if (ok) wins++
    }
  }
  // robust = a win whose angular neighbours also win (forgiving to aim)
  let best: Scan['best'] = null
  let bestScore = -1
  for (let p = 0; p < POW; p++) {
    for (let a = 0; a < ANG; a++) {
      if (!grid[p][a]) continue
      const score = (grid[p][(a + 1) % ANG] ? 1 : 0) + (grid[p][(a + ANG - 1) % ANG] ? 1 : 0) +
        (grid[p + 1]?.[a] ? 1 : 0) + (grid[p - 1]?.[a] ? 1 : 0)
      if (score > bestScore) {
        bestScore = score
        best = velocity((a * 360) / ANG, 0.3 + (0.7 * p) / (POW - 1))
      }
    }
  }
  return { f: wins / (ANG * POW), best }
}

function placeDust(level: Level, v: { vx: number; vy: number }) {
  const { path } = simulate(level, v.vx, v.vy, true, 1)
  const lens = [0]
  for (let i = 1; i < path.length; i++) lens.push(lens[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y))
  const total = lens[lens.length - 1]
  level.dust = [0.3, 0.55, 0.8].map((q) => {
    const target = total * q
    const i = lens.findIndex((l) => l >= target)
    // keep stardust fully on screen; the 22px pickup radius still covers the path
    return { x: Math.min(WORLD_W - 16, Math.max(16, path[i].x)), y: Math.min(WORLD_H - 16, Math.max(16, path[i].y)) }
  })
}

export function generateLevel(seed: number, n: number, id: string): Level {
  let fallback: { level: Level; v: { vx: number; vy: number }; f: number } | null = null
  const spec = specFor(n, mulberry32(seed))
  for (let attempt = 0; attempt < 40; attempt++) {
    const level = build(seed + attempt * 7919, n, id)
    const { f, best } = scan(level)
    if (!best) continue
    if (f >= spec.minF && f <= spec.maxF) {
      placeDust(level, best)
      return level
    }
    if (!fallback || Math.abs(f - spec.maxF) < Math.abs(fallback.f - spec.maxF)) fallback = { level, v: best, f }
  }
  if (fallback) {
    placeDust(fallback.level, fallback.v)
    return fallback.level
  }
  // Extremely unlikely: an empty sky with a single gentle planet.
  const level = build(seed, 1, id)
  const s = scan(level)
  if (s.best) placeDust(level, s.best)
  return level
}

export function campaignSeed(n: number) {
  return 0x9e3779b1 ^ (n * 2654435761)
}

export const DAILY_EPOCH = Date.UTC(2026, 11, 9)

export function dailyNumber(now = new Date()) {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.floor((today - DAILY_EPOCH) / 86400000) + 1
}
