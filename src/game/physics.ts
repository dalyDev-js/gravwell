export const WORLD_W = 720
export const WORLD_H = 1200
export const DT = 1 / 120
export const MAX_FLIGHT_STEPS = 120 * 9
export const MAX_SPEED = 560
export const COMET_R = 7
export const DUST_R = 22
export const OUT_MARGIN = 0

export type BodyKind = 'planet' | 'giant' | 'blackhole' | 'repulsor' | 'moon'

export interface Body {
  kind: BodyKind
  x: number
  y: number
  r: number
  gm: number
  hue: number
  ring?: boolean
  /** moons orbit another body */
  orbit?: { around: number; radius: number; speed: number; phase: number }
}

export interface Level {
  id: string
  seed: number
  bodies: Body[]
  start: { x: number; y: number }
  hole: { x: number; y: number; r: number }
  dust: { x: number; y: number }[]
  previewSteps: number
  name: string
}

export interface Vec { x: number; y: number }

/** Position of a body at flight time t (moons move only while the comet flies). */
export function bodyPos(level: Level, i: number, t: number, out: Vec): Vec {
  const b = level.bodies[i]
  if (!b.orbit) {
    out.x = b.x
    out.y = b.y
    return out
  }
  const c = level.bodies[b.orbit.around]
  const a = b.orbit.phase + b.orbit.speed * t
  out.x = c.x + Math.cos(a) * b.orbit.radius
  out.y = c.y + Math.sin(a) * b.orbit.radius
  return out
}

const tmp: Vec = { x: 0, y: 0 }

export type StepResult = 'fly' | 'win' | 'crash' | 'lost'

export interface FlightState {
  x: number
  y: number
  vx: number
  vy: number
  t: number
  step: number
  hit: number // index of body crashed into, -1 otherwise
}

export function newFlight(level: Level, vx: number, vy: number): FlightState {
  return { x: level.start.x, y: level.start.y, vx, vy, t: 0, step: 0, hit: -1 }
}

function accel(level: Level, x: number, y: number, t: number, out: Vec) {
  let ax = 0
  let ay = 0
  for (let i = 0; i < level.bodies.length; i++) {
    const b = level.bodies[i]
    bodyPos(level, i, t, tmp)
    const dx = tmp.x - x
    const dy = tmp.y - y
    const d2 = dx * dx + dy * dy + 60
    const inv = b.gm / (d2 * Math.sqrt(d2))
    ax += dx * inv
    ay += dy * inv
  }
  out.x = ax
  out.y = ay
}

const acc: Vec = { x: 0, y: 0 }

/** Advance one fixed step (velocity Verlet). Deterministic: game and solver share it. */
export function step(level: Level, s: FlightState): StepResult {
  accel(level, s.x, s.y, s.t, acc)
  const hvx = s.vx + acc.x * DT * 0.5
  const hvy = s.vy + acc.y * DT * 0.5
  s.x += hvx * DT
  s.y += hvy * DT
  s.t += DT
  s.step++
  accel(level, s.x, s.y, s.t, acc)
  s.vx = hvx + acc.x * DT * 0.5
  s.vy = hvy + acc.y * DT * 0.5

  for (let i = 0; i < level.bodies.length; i++) {
    const b = level.bodies[i]
    bodyPos(level, i, s.t, tmp)
    const dx = tmp.x - s.x
    const dy = tmp.y - s.y
    const rr = b.r + COMET_R * 0.6
    if (dx * dx + dy * dy < rr * rr) {
      s.hit = i
      return 'crash'
    }
  }
  const h = level.hole
  const hx = h.x - s.x
  const hy = h.y - s.y
  if (hx * hx + hy * hy < (h.r * 0.75) ** 2) return 'win'
  if (
    s.x < -OUT_MARGIN || s.x > WORLD_W + OUT_MARGIN ||
    s.y < -OUT_MARGIN || s.y > WORLD_H + OUT_MARGIN ||
    s.step >= MAX_FLIGHT_STEPS
  ) return 'lost'
  return 'fly'
}

export interface SimResult {
  result: Exclude<StepResult, 'fly'>
  path: Vec[]
}

export function simulate(level: Level, vx: number, vy: number, record = false, every = 3): SimResult {
  const s = newFlight(level, vx, vy)
  const path: Vec[] = []
  let r: StepResult = 'fly'
  while (r === 'fly') {
    r = step(level, s)
    if (record && s.step % every === 0) path.push({ x: s.x, y: s.y })
  }
  return { result: r as SimResult['result'], path }
}
