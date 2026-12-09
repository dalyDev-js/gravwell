import {
  WORLD_W, WORLD_H, DT, MAX_SPEED, COMET_R, DUST_R,
  bodyPos, newFlight, step, simulate,
  type Level, type FlightState, type Vec,
} from './physics'
import { play, buzz, unlockAudio } from './audio'
import { PAL, glow, drawBody, drawWormhole, drawDiamond, starfield, fillDisc } from './draw'

export interface FlightStats {
  dust: number
  nearMisses: number
  slingshots: number
  score: number
}

export interface EngineEvents {
  onShot(shots: number): void
  onDust(collected: number): void
  onScore(flightScore: number): void
  onEnd(result: 'win' | 'crash' | 'lost', stats: FlightStats): void
}

type Phase = 'intro' | 'aim' | 'fly' | 'absorb' | 'dead' | 'won'

interface Spark { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; len: number }
interface Popup { x: number; y: number; text: string; color: string; life: number; big: boolean }

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)')

export const SCORE = {
  dust: [250, 500, 750],
  nearMiss: 150,
  slingshot: 300,
  base: 1000,
  shotBonus: [0, 1000, 500, 250],
}

export class Engine {
  private ctx: CanvasRenderingContext2D
  private level: Level | null = null
  private phase: Phase = 'aim'
  private flight: FlightState | null = null
  private acc = 0
  private last = 0
  private raf = 0
  private time = 0
  private scale = 1
  private ox = 0
  private oy = 0
  private dpr = 1
  private stars: ReturnType<typeof starfield> = []
  private trail: Vec[] = []
  private sparks: Spark[] = []
  private popups: Popup[] = []
  private collected = new Set<number>()
  private drag: { id: number; sx: number; sy: number; x: number; y: number } | null = null
  private aimV: Vec | null = null
  private lastAimV: Vec | null = null
  private preview: Vec[] = []
  private ghost: Vec[] = []
  private shots = 0
  private deadTimer = 0
  private shake = 0
  private flash = 0
  private flashColor: string = PAL.white
  private hitstop = 0
  private timeScale = 1
  private introT = 0
  private absorbT = 0
  private holePulse = 0
  private ro: ResizeObserver
  private gridPts: Float32Array = new Float32Array(0)
  private stats: FlightStats = { dust: 0, nearMisses: 0, slingshots: 0, score: 0 }
  private nearDone = new Set<number>()
  private swept: number[] = []
  private lastAng: number[] = []
  private slingDone = new Set<number>()
  private prevPower = 0
  public insets = { top: 64, bottom: 36 }

  constructor(private canvas: HTMLCanvasElement, private ev: EngineEvents) {
    this.ctx = canvas.getContext('2d', { alpha: false })!
    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(canvas)
    this.resize()
    canvas.addEventListener('pointerdown', this.down)
    canvas.addEventListener('pointermove', this.move)
    canvas.addEventListener('pointerup', this.up)
    canvas.addEventListener('pointercancel', this.cancel)
    this.raf = requestAnimationFrame(this.frame)
  }

  destroy() {
    cancelAnimationFrame(this.raf)
    this.ro.disconnect()
    this.canvas.removeEventListener('pointerdown', this.down)
    this.canvas.removeEventListener('pointermove', this.move)
    this.canvas.removeEventListener('pointerup', this.up)
    this.canvas.removeEventListener('pointercancel', this.cancel)
  }

  load(level: Level) {
    this.level = level
    this.shots = 0
    this.lastAimV = null
    this.ghost = []
    this.reset(true)
    this.phase = 'intro'
    this.introT = 0
  }

  reset(silent = false) {
    if (!silent && this.phase === 'aim') return
    this.phase = 'aim'
    this.flight = null
    this.trail = []
    this.collected.clear()
    this.drag = null
    this.aimV = null
    this.preview = []
    this.timeScale = 1
    this.stats = { dust: 0, nearMisses: 0, slingshots: 0, score: 0 }
    this.ev.onDust(0)
    this.ev.onScore(0)
    if (!silent) play('reset', { volume: 0.6 })
  }

  // ---------- layout ----------
  private resize() {
    const r = this.canvas.getBoundingClientRect()
    this.dpr = Math.min(devicePixelRatio || 1, 2)
    this.canvas.width = Math.max(1, Math.round(r.width * this.dpr))
    this.canvas.height = Math.max(1, Math.round(r.height * this.dpr))
    const availH = r.height - this.insets.top - this.insets.bottom
    this.scale = Math.min(r.width / (WORLD_W + 24), availH / (WORLD_H + 16))
    this.ox = (r.width - WORLD_W * this.scale) / 2
    this.oy = this.insets.top + (availH - WORLD_H * this.scale) / 2
    this.stars = starfield(7, Math.round((r.width * r.height) / 2200), r.width, r.height)
  }

  // ---------- input ----------
  private down = (e: PointerEvent) => {
    unlockAudio()
    if (this.phase === 'intro') this.phase = 'aim'
    if (this.phase !== 'aim' || this.drag) return
    this.canvas.setPointerCapture(e.pointerId)
    this.drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY }
    this.prevPower = 0
    this.updateAim()
  }

  private move = (e: PointerEvent) => {
    if (!this.drag || e.pointerId !== this.drag.id) return
    this.drag.x = e.clientX
    this.drag.y = e.clientY
    this.updateAim()
  }

  private up = (e: PointerEvent) => {
    if (!this.drag || e.pointerId !== this.drag.id) return
    this.drag.x = e.clientX
    this.drag.y = e.clientY
    this.updateAim()
    const v = this.aimV
    this.drag = null
    if (v) this.launch(v)
    else { this.aimV = null; this.preview = [] }
  }

  private cancel = () => { this.drag = null; this.aimV = null; this.preview = [] }

  private maxDrag() {
    const r = this.canvas.getBoundingClientRect()
    return Math.min(170, Math.min(r.width, r.height) * 0.32)
  }

  private updateAim() {
    if (!this.drag || !this.level) return
    const dx = this.drag.sx - this.drag.x
    const dy = this.drag.sy - this.drag.y
    const len = Math.hypot(dx, dy)
    if (len < 12) { this.aimV = null; this.preview = []; return }
    const p = Math.min(1, len / this.maxDrag())
    const power = 0.18 + 0.82 * p
    this.aimV = { x: (dx / len) * MAX_SPEED * power, y: (dy / len) * MAX_SPEED * power }
    const notch = Math.floor(power * 10)
    if (notch !== this.prevPower) {
      this.prevPower = notch
      play('aim', { rate: 0.8 + power * 0.9, volume: 0.35 })
      if (notch === 10) buzz(6)
    }
    this.computePreview()
  }

  nudge(dAngle: number, dPower: number) {
    if (this.phase === 'intro') this.phase = 'aim'
    if (this.phase !== 'aim' || !this.level) return
    const b = this.aimV ?? this.lastAimV ?? { x: 0, y: -MAX_SPEED * 0.6 }
    const ang = Math.atan2(b.y, b.x) + dAngle
    const pow = Math.max(0.18, Math.min(1, Math.hypot(b.x, b.y) / MAX_SPEED + dPower))
    this.aimV = { x: Math.cos(ang) * MAX_SPEED * pow, y: Math.sin(ang) * MAX_SPEED * pow }
    play('aim', { rate: 0.8 + pow * 0.9, volume: 0.3 })
    this.computePreview()
  }

  fireKeyboard() {
    unlockAudio()
    if (this.phase === 'aim' && this.aimV) this.launch(this.aimV)
  }

  private computePreview() {
    if (!this.level || !this.aimV) return
    const lvl = this.level
    const s = newFlight(lvl, this.aimV.x, this.aimV.y)
    const pts: Vec[] = []
    for (let i = 0; i < lvl.previewSteps; i++) {
      const r = step(lvl, s)
      if (i % 5 === 0) pts.push({ x: s.x, y: s.y })
      if (r !== 'fly') break
    }
    this.preview = pts
  }

  private launch(v: Vec) {
    if (!this.level) return
    this.lastAimV = v
    this.ghost = simulate(this.level, v.x, v.y, true, 4).path.slice(0, 60)
    this.flight = newFlight(this.level, v.x, v.y)
    this.trail = []
    this.collected.clear()
    this.stats = { dust: 0, nearMisses: 0, slingshots: 0, score: 0 }
    this.nearDone.clear()
    this.slingDone.clear()
    this.swept = this.level.bodies.map(() => 0)
    this.lastAng = this.level.bodies.map(() => NaN)
    this.ev.onDust(0)
    this.ev.onScore(0)
    this.phase = 'fly'
    this.aimV = null
    this.preview = []
    this.shots++
    this.ev.onShot(this.shots)
    this.acc = 0
    const power = Math.hypot(v.x, v.y) / MAX_SPEED
    play('launch', { rate: 0.85 + power * 0.35 })
    buzz(12)
    const { x, y } = this.level.start
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2
      this.sparks.push({ x, y, vx: Math.cos(a) * 160, vy: Math.sin(a) * 160, life: 0.35, max: 0.35, color: PAL.cyan, len: 6 })
    }
  }

  private addScore(points: number, text: string, x: number, y: number, color: string, big = false) {
    this.stats.score += points
    this.ev.onScore(this.stats.score)
    this.popups.push({ x, y, text: `${text} +${points}`, color, life: 1.1, big })
  }

  // ---------- loop ----------
  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame)
    const dt = Math.min(0.05, this.last ? (now - this.last) / 1000 : 0)
    this.last = now
    this.time += dt
    this.update(dt)
    this.render()
  }

  private update(rawDt: number) {
    const lvl = this.level
    if (this.phase === 'intro') {
      this.introT += rawDt
      if (this.introT > 1.6) this.phase = 'aim'
    }
    this.tickEffects(rawDt)
    if (this.hitstop > 0) { this.hitstop -= rawDt; return }
    const dt = rawDt * this.timeScale
    if (lvl && this.phase === 'fly' && this.flight) {
      const f = this.flight
      const dh = Math.hypot(lvl.hole.x - f.x, lvl.hole.y - f.y)
      const toward = (lvl.hole.x - f.x) * f.vx + (lvl.hole.y - f.y) * f.vy > 0
      const target = !reduceMotion.matches && dh < 130 && toward ? 0.35 : 1
      this.timeScale += (target - this.timeScale) * Math.min(1, rawDt * 10)
      this.acc += dt
      while (this.acc >= DT && this.phase === 'fly') {
        this.acc -= DT
        const r = step(lvl, f)
        if (f.step % 2 === 0) {
          this.trail.push({ x: f.x, y: f.y })
          if (this.trail.length > 80) this.trail.shift()
        }
        this.checkTricks(lvl, f)
        lvl.dust.forEach((d, i) => {
          if (this.collected.has(i)) return
          if (Math.hypot(d.x - f.x, d.y - f.y) < DUST_R) {
            this.collected.add(i)
            const n = this.collected.size
            this.stats.dust = n
            this.ev.onDust(n)
            this.burst(d.x, d.y, PAL.amber, 16, 0.5)
            this.addScore(SCORE.dust[n - 1], n === 3 ? 'ALL STARDUST' : 'STARDUST', d.x, d.y - 18, PAL.amber, n === 3)
            play('dust', { rate: [1, 1.19, 1.41][n - 1] })
            buzz(8)
            if (!reduceMotion.matches) this.hitstop = 0.045
          }
        })
        if (r !== 'fly') this.end(r)
      }
    } else {
      this.timeScale = 1
    }
    if (this.phase === 'absorb' && this.flight && lvl) {
      this.absorbT += rawDt
      const k = Math.min(1, this.absorbT / 0.7)
      const a = this.absorbT * 14
      const rr = (1 - k) * 30
      this.flight.x = lvl.hole.x + Math.cos(a) * rr
      this.flight.y = lvl.hole.y + Math.sin(a) * rr
      this.trail.push({ x: this.flight.x, y: this.flight.y })
      if (this.trail.length > 80) this.trail.shift()
      if (k >= 1) this.win()
    }
    if (this.phase === 'dead') {
      this.deadTimer -= rawDt
      if (this.deadTimer <= 0) this.reset(true)
    }
  }

  private tickEffects(dt: number) {
    for (const p of this.sparks) {
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.vx *= 0.97
      p.vy *= 0.97
      p.life -= dt
    }
    this.sparks = this.sparks.filter((p) => p.life > 0)
    for (const p of this.popups) { p.life -= dt; p.y -= dt * 36 }
    this.popups = this.popups.filter((p) => p.life > 0)
    this.shake = Math.max(0, this.shake - dt * 30)
    this.flash = Math.max(0, this.flash - dt * 2.5)
    this.holePulse = Math.max(0, this.holePulse - dt * 1.5)
  }

  /** Close calls and slingshots: the skill moves that score extra. */
  private checkTricks(lvl: Level, f: FlightState) {
    const p = { x: 0, y: 0 }
    lvl.bodies.forEach((b, i) => {
      bodyPos(lvl, i, f.t, p)
      const dx = f.x - p.x
      const dy = f.y - p.y
      const d = Math.hypot(dx, dy)
      if (!this.nearDone.has(i) && b.gm > 0 && d < b.r + 20 && d > b.r) {
        this.nearDone.add(i)
        this.stats.nearMisses++
        this.addScore(SCORE.nearMiss, 'CLOSE CALL', f.x, f.y - 16, PAL.cyan)
        play('nearmiss', { volume: 0.7 })
      }
      if (b.gm > 0 && d < b.r * 3.2) {
        const ang = Math.atan2(dy, dx)
        if (!Number.isNaN(this.lastAng[i])) {
          let da = ang - this.lastAng[i]
          if (da > Math.PI) da -= Math.PI * 2
          if (da < -Math.PI) da += Math.PI * 2
          this.swept[i] += da
          if (!this.slingDone.has(i) && Math.abs(this.swept[i]) > Math.PI * 0.85) {
            this.slingDone.add(i)
            this.stats.slingshots++
            this.addScore(SCORE.slingshot, 'SLINGSHOT', f.x, f.y - 16, PAL.lime)
            play('nearmiss', { rate: 1.5, volume: 0.8 })
          }
        }
        this.lastAng[i] = ang
      } else {
        this.lastAng[i] = NaN
        this.swept[i] = 0
      }
    })
  }

  private end(r: 'win' | 'crash' | 'lost') {
    const f = this.flight!
    if (r === 'win') {
      this.phase = 'absorb'
      this.absorbT = 0
      this.timeScale = 1
      play('portal')
      buzz([15, 30, 15])
      return
    }
    this.phase = 'dead'
    this.deadTimer = r === 'crash' ? 1 : 0.6
    if (r === 'crash') {
      const color = this.level!.bodies[f.hit]?.kind === 'repulsor' ? PAL.lime : PAL.red
      this.burst(f.x, f.y, color, 34, 0.9)
      this.burst(f.x, f.y, PAL.white, 10, 0.5)
      if (!reduceMotion.matches) { this.shake = 12; this.flash = 0.6; this.flashColor = PAL.red }
      play('crash', { volume: 0.9 })
      buzz(70)
      this.popups.push({ x: f.x, y: f.y - 20, text: 'IMPACT', color: PAL.red, life: 1, big: true })
    } else {
      play('lost', { volume: 0.7 })
      const cx = Math.min(WORLD_W - 110, Math.max(110, f.x))
      const cy = Math.min(WORLD_H - 30, Math.max(30, f.y))
      this.popups.push({ x: cx, y: cy, text: 'LOST SIGNAL', color: PAL.violet, life: 1, big: true })
    }
    this.ev.onEnd(r, { ...this.stats })
  }

  private win() {
    const lvl = this.level!
    this.phase = 'won'
    this.flash = 1
    this.flashColor = PAL.magenta
    this.holePulse = 1
    this.burst(lvl.hole.x, lvl.hole.y, PAL.magenta, 50, 1.3)
    this.burst(lvl.hole.x, lvl.hole.y, PAL.cyan, 30, 1)
    this.ev.onEnd('win', { ...this.stats })
  }

  private burst(x: number, y: number, color: string, n: number, life: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2
      const s = 60 + Math.random() * 260
      this.sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: life * (0.5 + Math.random() * 0.5), max: life, color, len: 4 + Math.random() * 10 })
    }
  }

  // ---------- render ----------
  private render() {
    const { ctx, dpr } = this
    const w = this.canvas.width / dpr
    const h = this.canvas.height / dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = PAL.bg
    ctx.fillRect(0, 0, w, h)
    const still = reduceMotion.matches
    ctx.fillStyle = '#cfd6ff'
    for (const s of this.stars) {
      ctx.globalAlpha = still ? 0.5 * s.z : (0.3 + 0.35 * Math.sin(this.time * 1.3 + s.tw)) * s.z
      const sz = s.z > 0.85 ? 2 : 1
      ctx.fillRect(Math.round(s.x), Math.round(s.y), sz, sz)
    }
    ctx.globalAlpha = 1
    const lvl = this.level
    if (!lvl) return

    const sx = this.shake ? (Math.random() - 0.5) * this.shake : 0
    const sy = this.shake ? (Math.random() - 0.5) * this.shake : 0
    ctx.setTransform(dpr * this.scale, 0, 0, dpr * this.scale, dpr * (this.ox + sx), dpr * (this.oy + sy))

    const flying = this.flight && this.phase !== 'aim' && this.phase !== 'intro'
    const t = flying ? this.flight!.t : 0
    const pos = lvl.bodies.map((_, i) => bodyPos(lvl, i, t, { x: 0, y: 0 }))

    this.drawGrid(lvl, pos)
    this.drawFrame()
    drawWormhole(ctx, lvl.hole.x, lvl.hole.y, lvl.hole.r, this.time, this.holePulse)
    lvl.bodies.forEach((b) => {
      if (!b.orbit) return
      const c = lvl.bodies[b.orbit.around]
      const R = b.orbit.radius
      ctx.save()
      ctx.setLineDash([2, 10])
      glow(ctx, PAL.white, 1, () => { ctx.moveTo(c.x + R, c.y); ctx.arc(c.x, c.y, R, 0, Math.PI * 2) }, 0.25)
      ctx.restore()
    })
    lvl.bodies.forEach((b, i) => drawBody(ctx, b, pos[i].x, pos[i].y, this.time))
    lvl.dust.forEach((d, i) => {
      if (this.collected.has(i)) return
      drawDiamond(ctx, d.x, d.y + Math.sin(this.time * 3 + i) * 2.5, 9, this.time * 1.4 + i, PAL.amber)
    })
    this.drawPad(lvl)
    this.drawAim(lvl)
    this.drawComet(lvl)
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.lineWidth = 2
    for (const p of this.sparks) {
      ctx.globalAlpha = Math.max(0, p.life / p.max)
      ctx.strokeStyle = p.color
      const sp = Math.hypot(p.vx, p.vy) || 1
      ctx.beginPath()
      ctx.moveTo(p.x, p.y)
      ctx.lineTo(p.x - (p.vx / sp) * p.len, p.y - (p.vy / sp) * p.len)
      ctx.stroke()
    }
    ctx.restore()
    for (const p of this.popups) this.text(p.text, p.x, p.y, p.big ? 22 : 15, p.color, Math.min(1, p.life * 2), 'center')
    if (this.phase === 'intro') this.drawIntro(lvl)

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    if (this.flash > 0) {
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = this.flash * 0.3
      ctx.fillStyle = this.flashColor
      ctx.fillRect(0, 0, w, h)
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'
    }
    if (this.timeScale < 0.9) {
      const k = (1 - this.timeScale) / 0.65
      ctx.fillStyle = `rgba(0,0,0,${0.7 * k})`
      ctx.fillRect(0, 0, w, 28 * k)
      ctx.fillRect(0, h - 28 * k, w, 28 * k)
    }
  }

  private drawFrame() {
    const { ctx } = this
    const c = 22
    glow(ctx, PAL.violet, 1.5, () => {
      for (const [x, y, dx, dy] of [[0, 0, 1, 1], [WORLD_W, 0, -1, 1], [0, WORLD_H, 1, -1], [WORLD_W, WORLD_H, -1, -1]]) {
        ctx.moveTo(x + dx * c, y)
        ctx.lineTo(x, y)
        ctx.lineTo(x, y + dy * c)
      }
    }, 0.9)
    ctx.strokeStyle = 'rgba(143,123,255,0.18)'
    ctx.lineWidth = 1
    ctx.strokeRect(0, 0, WORLD_W, WORLD_H)
  }

  private drawGrid(lvl: Level, pos: Vec[]) {
    const { ctx } = this
    const S = 40
    const cols = WORLD_W / S + 1
    const rows = WORLD_H / S + 1
    if (this.gridPts.length !== cols * rows * 2) this.gridPts = new Float32Array(cols * rows * 2)
    const g = this.gridPts
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const x = i * S
        const y = j * S
        let dx = 0
        let dy = 0
        for (let k = 0; k < lvl.bodies.length; k++) {
          const b = lvl.bodies[k]
          const px = pos[k].x - x
          const py = pos[k].y - y
          const d = Math.sqrt(px * px + py * py) + 1e-3
          const pull = Math.min(d * 0.85, (Math.abs(b.gm) / 1e5) * 30 / (d + 40)) * (b.gm < 0 ? -0.6 : 1)
          dx += (px / d) * pull
          dy += (py / d) * pull
        }
        // pin the sector frame so the warp reads as spacetime, not a wobbling box
        const k = Math.min(1, Math.min(i, j, cols - 1 - i, rows - 1 - j) / 3)
        const o = (j * cols + i) * 2
        g[o] = x + Math.max(-S * 1.4, Math.min(S * 1.4, dx * k))
        g[o + 1] = y + Math.max(-S * 1.4, Math.min(S * 1.4, dy * k))
      }
    }
    ctx.save()
    ctx.lineWidth = 1
    ctx.strokeStyle = 'rgba(143,123,255,0.15)'
    ctx.beginPath()
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const o = (j * cols + i) * 2
        if (i === 0) ctx.moveTo(g[o], g[o + 1])
        else ctx.lineTo(g[o], g[o + 1])
      }
    }
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const o = (j * cols + i) * 2
        if (j === 0) ctx.moveTo(g[o], g[o + 1])
        else ctx.lineTo(g[o], g[o + 1])
      }
    }
    ctx.stroke()
    ctx.fillStyle = 'rgba(160,140,255,0.4)'
    for (let o = 0; o < g.length; o += 2) ctx.fillRect(g[o] - 1, g[o + 1] - 1, 2, 2)
    ctx.restore()
  }

  private drawPad(lvl: Level) {
    const { ctx } = this
    const { x, y } = lvl.start
    const rot = this.time * 0.6
    glow(ctx, PAL.cyan, 1.4, () => {
      for (let i = 0; i <= 6; i++) {
        const a = rot + (i / 6) * Math.PI * 2
        const px = x + Math.cos(a) * 24
        const py = y + Math.sin(a) * 24
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
    }, 0.6)
    if (this.phase === 'aim' && !this.drag && !this.aimV && this.shots === 0) {
      const k = (this.time * 1.2) % 1
      const yy = y + 40 + k * 30
      glow(ctx, PAL.cyan, 2, () => {
        ctx.moveTo(x - 12, yy - 8)
        ctx.lineTo(x, yy)
        ctx.lineTo(x + 12, yy - 8)
      }, 1 - k)
      this.text('PULL BACK & RELEASE', Math.min(WORLD_W - 170, Math.max(170, x)), y + 96, 16, PAL.cyan, 0.85, 'center')
    }
  }

  private drawAim(lvl: Level) {
    const { ctx } = this
    if (this.phase !== 'aim') return
    if (this.ghost.length && !this.aimV) {
      ctx.save()
      ctx.setLineDash([3, 7])
      glow(ctx, PAL.white, 1, () => this.ghost.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))), 0.2)
      ctx.restore()
    }
    if (!this.aimV) return
    const speed = Math.hypot(this.aimV.x, this.aimV.y)
    const power = Math.min(1, speed / MAX_SPEED)
    const { x, y } = lvl.start
    const segs = 12
    const lit = Math.round(power * segs)
    for (let i = 0; i < segs; i++) {
      const a0 = Math.PI * 0.75 + (i / segs) * Math.PI * 1.5
      const a1 = a0 + (Math.PI * 1.5) / segs - 0.06
      const on = i < lit
      const color = on ? (i > 8 ? PAL.red : i > 5 ? PAL.amber : PAL.cyan) : PAL.violet
      glow(ctx, color, 3, () => { ctx.moveTo(x + Math.cos(a0) * 38, y + Math.sin(a0) * 38); ctx.arc(x, y, 38, a0, a1) }, on ? 1 : 0.2)
    }
    const ux = this.aimV.x / speed
    const uy = this.aimV.y / speed
    const pull = 20 + power * 70
    glow(ctx, PAL.white, 1.4, () => {
      ctx.moveTo(x - uy * 24, y + ux * 24)
      ctx.lineTo(x - ux * pull, y - uy * pull)
      ctx.lineTo(x + uy * 24, y - ux * 24)
    }, 0.7)
    const n = this.preview.length
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.fillStyle = PAL.cyan
    this.preview.forEach((p, i) => {
      ctx.globalAlpha = 1 - i / (n + 2)
      const s = 4 - (2 * i) / (n + 1)
      ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s)
    })
    ctx.restore()
  }

  private drawComet(lvl: Level) {
    const { ctx } = this
    const f = this.flight
    if (this.phase === 'won') return
    if (this.phase === 'dead' && f && f.hit !== -1) return
    const p = this.phase === 'aim' || this.phase === 'intro' || !f ? lvl.start : f
    const tr = this.trail
    for (let i = 1; i < tr.length; i++) {
      const a = i / tr.length
      glow(ctx, a > 0.7 ? PAL.white : PAL.cyan, 1 + a * 2.5, () => { ctx.moveTo(tr[i - 1].x, tr[i - 1].y); ctx.lineTo(tr[i].x, tr[i].y) }, a)
    }
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, COMET_R * 3.5)
    g.addColorStop(0, 'rgba(255,255,255,1)')
    g.addColorStop(0.3, 'rgba(94,242,255,0.8)')
    g.addColorStop(1, 'rgba(94,242,255,0)')
    ctx.fillStyle = g
    ctx.beginPath(); ctx.arc(p.x, p.y, COMET_R * 3.5, 0, Math.PI * 2); ctx.fill()
    ctx.restore()
    fillDisc(ctx, p.x, p.y, COMET_R * 0.75, PAL.white)
  }

  private drawIntro(lvl: Level) {
    const k = this.introT
    const a = k < 1.2 ? 1 : Math.max(0, 1 - (k - 1.2) / 0.4)
    const chars = Math.floor(k * 30)
    const label = lvl.id.startsWith('D') ? 'DAILY ORBIT' : `SECTOR ${lvl.id.slice(1).padStart(2, '0')}`
    this.text(label.slice(0, chars), WORLD_W / 2, WORLD_H / 2 - 20, 40, PAL.white, a, 'center')
    this.text(lvl.name.toUpperCase().slice(0, Math.max(0, chars - label.length)), WORLD_W / 2, WORLD_H / 2 + 26, 20, PAL.magenta, a, 'center')
  }

  private text(s: string, x: number, y: number, size: number, color: string, alpha: number, align: CanvasTextAlign) {
    const { ctx } = this
    ctx.save()
    ctx.font = `${size}px Silkscreen, monospace`
    ctx.textAlign = align
    ctx.textBaseline = 'middle'
    ctx.globalCompositeOperation = 'lighter'
    ctx.fillStyle = color
    ctx.globalAlpha = alpha * 0.35
    ctx.fillText(s, x + 1.5, y + 1.5)
    ctx.globalAlpha = alpha
    ctx.fillText(s, x, y)
    ctx.restore()
  }
}
