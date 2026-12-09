import {
  WORLD_W, WORLD_H, DT, MAX_SPEED, COMET_R, DUST_R,
  bodyPos, newFlight, step, simulate,
  type Level, type FlightState, type Vec,
} from './physics'
import { sfx, buzz, unlockAudio } from './audio'

export interface EngineEvents {
  onShot(shots: number): void
  onDust(collected: number): void
  onEnd(result: 'win' | 'crash' | 'lost', dust: number): void
}

type Phase = 'aim' | 'fly' | 'dead' | 'won'

interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; hue: number }

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)')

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
  private stars: { x: number; y: number; z: number; tw: number }[] = []
  private trail: Vec[] = []
  private particles: Particle[] = []
  private collected = new Set<number>()
  private drag: { id: number; sx: number; sy: number; x: number; y: number } | null = null
  private aimV: Vec | null = null
  private lastAimV: Vec | null = null
  private preview: Vec[] = []
  private shots = 0
  private deadTimer = 0
  private shake = 0
  private flash = 0
  private ro: ResizeObserver
  private gridPts: Float32Array = new Float32Array(0)
  public insets = { top: 64, bottom: 36 }

  constructor(private canvas: HTMLCanvasElement, private ev: EngineEvents) {
    this.ctx = canvas.getContext('2d')!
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
    this.reset()
  }

  /** Put the comet back on the pad, keep the shot counter. */
  reset() {
    this.phase = 'aim'
    this.flight = null
    this.trail = []
    this.collected.clear()
    this.drag = null
    this.aimV = null
    this.preview = []
    this.ev.onDust(0)
  }

  get canAim() { return this.phase === 'aim' }

  // ---------- layout ----------
  private resize() {
    const r = this.canvas.getBoundingClientRect()
    this.dpr = Math.min(devicePixelRatio || 1, 2.5)
    this.canvas.width = Math.max(1, Math.round(r.width * this.dpr))
    this.canvas.height = Math.max(1, Math.round(r.height * this.dpr))
    const availH = r.height - this.insets.top - this.insets.bottom
    this.scale = Math.min(r.width / (WORLD_W + 40), availH / (WORLD_H + 20))
    this.ox = (r.width - WORLD_W * this.scale) / 2
    this.oy = this.insets.top + (availH - WORLD_H * this.scale) / 2
    const count = Math.round((r.width * r.height) / 2600)
    const seedRand = mulberryLite(42)
    this.stars = Array.from({ length: count }, () => ({
      x: seedRand() * r.width, y: seedRand() * r.height, z: 0.3 + seedRand() * 0.7, tw: seedRand() * 6.28,
    }))
  }

  private toWorld(cx: number, cy: number): Vec {
    const r = this.canvas.getBoundingClientRect()
    return { x: (cx - r.left - this.ox) / this.scale, y: (cy - r.top - this.oy) / this.scale }
  }

  // ---------- input ----------
  private down = (e: PointerEvent) => {
    unlockAudio()
    if (this.phase !== 'aim' || this.drag) return
    this.canvas.setPointerCapture(e.pointerId)
    this.drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY }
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

  private prevPower = 0
  private updateAim() {
    if (!this.drag || !this.level) return
    const dx = this.drag.sx - this.drag.x
    const dy = this.drag.sy - this.drag.y
    const len = Math.hypot(dx, dy)
    if (len < 12) { this.aimV = null; this.preview = []; return }
    const p = Math.min(1, len / this.maxDrag())
    const power = 0.18 + 0.82 * p
    this.aimV = { x: (dx / len) * MAX_SPEED * power, y: (dy / len) * MAX_SPEED * power }
    const tick = Math.floor(power * 12)
    if (tick !== this.prevPower) { this.prevPower = tick; sfx.tick() }
    this.computePreview()
  }

  /** Nudge the aim from the keyboard (accessibility + desktop precision). */
  nudge(dAngle: number, dPower: number) {
    if (this.phase !== 'aim' || !this.level) return
    const base = this.aimV ?? this.lastAimV ?? { x: 0, y: -MAX_SPEED * 0.6 }
    let ang = Math.atan2(base.y, base.x) + dAngle
    let pow = Math.hypot(base.x, base.y) / MAX_SPEED + dPower
    pow = Math.max(0.18, Math.min(1, pow))
    this.aimV = { x: Math.cos(ang) * MAX_SPEED * pow, y: Math.sin(ang) * MAX_SPEED * pow }
    ang = 0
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
    this.flight = newFlight(this.level, v.x, v.y)
    this.trail = []
    this.collected.clear()
    this.ev.onDust(0)
    this.phase = 'fly'
    this.aimV = null
    this.preview = []
    this.shots++
    this.ev.onShot(this.shots)
    this.acc = 0
    sfx.launch()
    buzz(15)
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

  private update(dt: number) {
    const lvl = this.level
    if (lvl && this.phase === 'fly' && this.flight) {
      this.acc += dt
      while (this.acc >= DT && this.phase === 'fly') {
        this.acc -= DT
        const r = step(lvl, this.flight)
        if (this.flight.step % 2 === 0) {
          this.trail.push({ x: this.flight.x, y: this.flight.y })
          if (this.trail.length > 70) this.trail.shift()
        }
        lvl.dust.forEach((d, i) => {
          if (this.collected.has(i) || !this.flight) return
          if (Math.hypot(d.x - this.flight.x, d.y - this.flight.y) < DUST_R) {
            this.collected.add(i)
            this.ev.onDust(this.collected.size)
            this.burst(d.x, d.y, 50, 14, 0.6)
            sfx.dust(this.collected.size - 1)
            buzz(8)
          }
        })
        if (r !== 'fly') this.end(r)
      }
    }
    if (this.phase === 'dead') {
      this.deadTimer -= dt
      if (this.deadTimer <= 0) this.reset()
    }
    for (const p of this.particles) {
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.vx *= 0.98
      p.vy *= 0.98
      p.life -= dt
    }
    this.particles = this.particles.filter((p) => p.life > 0)
    this.shake = Math.max(0, this.shake - dt * 30)
    this.flash = Math.max(0, this.flash - dt * 2)
  }

  private end(r: 'win' | 'crash' | 'lost') {
    const f = this.flight!
    if (r === 'win') {
      this.phase = 'won'
      this.flash = 1
      this.burst(this.level!.hole.x, this.level!.hole.y, 280, 60, 1.2)
      sfx.win()
      buzz([20, 40, 20, 40, 60])
    } else {
      this.phase = 'dead'
      this.deadTimer = r === 'crash' ? 0.9 : 0.5
      if (r === 'crash') {
        this.burst(f.x, f.y, 20, 40, 0.9)
        if (!reduceMotion.matches) this.shake = 10
        sfx.crash()
        buzz(60)
      } else sfx.lost()
    }
    this.ev.onEnd(r, this.collected.size)
  }

  private burst(x: number, y: number, hue: number, n: number, life: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2
      const s = 40 + Math.random() * 220
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: life * (0.5 + Math.random() * 0.5), max: life, hue: hue + Math.random() * 40 - 20 })
    }
  }

  // ---------- render ----------
  private render() {
    const { ctx, dpr } = this
    const w = this.canvas.width / dpr
    const h = this.canvas.height / dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const bg = ctx.createRadialGradient(w / 2, h * 0.3, 0, w / 2, h * 0.3, Math.max(w, h))
    bg.addColorStop(0, '#120f2e')
    bg.addColorStop(0.6, '#07061a')
    bg.addColorStop(1, '#030210')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, w, h)
    const still = reduceMotion.matches
    for (const s of this.stars) {
      const a = still ? 0.6 * s.z : (0.35 + 0.35 * Math.sin(this.time * 1.5 + s.tw)) * s.z
      ctx.fillStyle = `rgba(220,225,255,${a})`
      ctx.fillRect(s.x, s.y, s.z * 1.6, s.z * 1.6)
    }
    const lvl = this.level
    if (!lvl) return

    const sx = this.shake ? (Math.random() - 0.5) * this.shake : 0
    const sy = this.shake ? (Math.random() - 0.5) * this.shake : 0
    ctx.setTransform(dpr * this.scale, 0, 0, dpr * this.scale, dpr * (this.ox + sx), dpr * (this.oy + sy))

    const t = this.flight && this.phase !== 'aim' ? this.flight.t : 0
    const pos = lvl.bodies.map((_, i) => bodyPos(lvl, i, t, { x: 0, y: 0 }))

    this.drawGrid(lvl, pos)
    this.drawHole(lvl)
    // moon orbit guides
    lvl.bodies.forEach((b) => {
      if (!b.orbit) return
      const c = lvl.bodies[b.orbit.around]
      ctx.strokeStyle = 'rgba(255,220,160,0.12)'
      ctx.setLineDash([4, 8])
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.arc(c.x, c.y, b.orbit.radius, 0, Math.PI * 2)
      ctx.stroke()
      ctx.setLineDash([])
    })
    lvl.bodies.forEach((b, i) => this.drawBody(b, pos[i]))
    this.drawDust(lvl)
    this.drawLaunchPad(lvl)
    this.drawPreview()
    this.drawComet()
    for (const p of this.particles) {
      const a = Math.max(0, p.life / p.max)
      ctx.fillStyle = `hsla(${p.hue},100%,70%,${a})`
      ctx.beginPath()
      ctx.arc(p.x, p.y, 2 + 2 * a, 0, Math.PI * 2)
      ctx.fill()
    }
    if (this.flash > 0) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.fillStyle = `rgba(200,180,255,${this.flash * 0.25})`
      ctx.fillRect(0, 0, w, h)
    }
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
        lvl.bodies.forEach((b, k) => {
          const px = pos[k].x - x
          const py = pos[k].y - y
          const d2 = px * px + py * py
          const d = Math.sqrt(d2) + 1e-3
          // warp toward attractors, away from repulsors
          const pull = Math.min(d * 0.85, (b.gm / 1e5) * 30 / (d + 40))
          dx += (px / d) * pull * Math.sign(b.gm) * (b.gm < 0 ? 0.6 : 1)
          dy += (py / d) * pull * Math.sign(b.gm) * (b.gm < 0 ? 0.6 : 1)
        })
        const o = (j * cols + i) * 2
        // pin the sector frame so the warp reads as spacetime, not a wobbling box
        const edge = Math.min(i, j, cols - 1 - i, rows - 1 - j)
        const k = Math.min(1, edge / 3)
        dx *= k
        dy *= k
        g[o] = x + Math.max(-S * 1.4, Math.min(S * 1.4, dx))
        g[o + 1] = y + Math.max(-S * 1.4, Math.min(S * 1.4, dy))
      }
    }
    ctx.lineWidth = 1
    ctx.strokeStyle = 'rgba(130,120,255,0.13)'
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
    ctx.strokeStyle = 'rgba(160,150,255,0.25)'
    ctx.strokeRect(0, 0, WORLD_W, WORLD_H)
  }

  private drawBody(b: Level['bodies'][number], p: Vec) {
    const { ctx } = this
    if (b.kind === 'blackhole') {
      const glow = ctx.createRadialGradient(p.x, p.y, b.r, p.x, p.y, b.r * 5)
      glow.addColorStop(0, 'rgba(170,90,255,0.55)')
      glow.addColorStop(1, 'rgba(170,90,255,0)')
      ctx.fillStyle = glow
      ctx.beginPath(); ctx.arc(p.x, p.y, b.r * 5, 0, Math.PI * 2); ctx.fill()
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(this.time * 1.4)
      ctx.strokeStyle = 'rgba(255,190,120,0.8)'
      ctx.lineWidth = 2.5
      ctx.beginPath(); ctx.ellipse(0, 0, b.r * 2.4, b.r * 0.8, 0, 0, Math.PI * 2); ctx.stroke()
      ctx.restore()
      ctx.fillStyle = '#000'
      ctx.beginPath(); ctx.arc(p.x, p.y, b.r, 0, Math.PI * 2); ctx.fill()
      return
    }
    if (b.kind === 'repulsor') {
      const pulse = 1 + 0.15 * Math.sin(this.time * 4)
      for (let k = 0; k < 3; k++) {
        const rr = b.r * (1.4 + ((this.time * 0.8 + k / 3) % 1) * 2.6)
        ctx.strokeStyle = `rgba(80,255,220,${0.5 * (1 - (rr / b.r - 1.4) / 2.6)})`
        ctx.lineWidth = 2
        ctx.beginPath(); ctx.arc(p.x, p.y, rr, 0, Math.PI * 2); ctx.stroke()
      }
      const g = ctx.createRadialGradient(p.x - b.r * 0.3, p.y - b.r * 0.3, 1, p.x, p.y, b.r * pulse)
      g.addColorStop(0, '#eafffb')
      g.addColorStop(0.5, '#3cf2d0')
      g.addColorStop(1, '#0b6d6a')
      ctx.fillStyle = g
      ctx.beginPath(); ctx.arc(p.x, p.y, b.r, 0, Math.PI * 2); ctx.fill()
      return
    }
    const glow = ctx.createRadialGradient(p.x, p.y, b.r * 0.8, p.x, p.y, b.r * 1.9)
    glow.addColorStop(0, `hsla(${b.hue},90%,60%,0.35)`)
    glow.addColorStop(1, `hsla(${b.hue},90%,60%,0)`)
    ctx.fillStyle = glow
    ctx.beginPath(); ctx.arc(p.x, p.y, b.r * 1.9, 0, Math.PI * 2); ctx.fill()
    if (b.ring) this.ring(b, p, true)
    const g = ctx.createRadialGradient(p.x - b.r * 0.4, p.y - b.r * 0.45, b.r * 0.1, p.x, p.y, b.r)
    g.addColorStop(0, `hsl(${b.hue},85%,78%)`)
    g.addColorStop(0.55, `hsl(${b.hue},70%,50%)`)
    g.addColorStop(1, `hsl(${b.hue + 20},70%,18%)`)
    ctx.fillStyle = g
    ctx.beginPath(); ctx.arc(p.x, p.y, b.r, 0, Math.PI * 2); ctx.fill()
    if (b.kind !== 'moon') {
      // bands
      ctx.save()
      ctx.beginPath(); ctx.arc(p.x, p.y, b.r, 0, Math.PI * 2); ctx.clip()
      ctx.strokeStyle = `hsla(${b.hue + 30},80%,85%,0.13)`
      ctx.lineWidth = b.r * 0.16
      for (let k = -2; k <= 2; k++) {
        ctx.beginPath()
        ctx.ellipse(p.x, p.y + k * b.r * 0.38, b.r * 1.1, b.r * 0.12, 0.15, 0, Math.PI * 2)
        ctx.stroke()
      }
      ctx.restore()
    }
    if (b.ring) this.ring(b, p, false)
  }

  private ring(b: Level['bodies'][number], p: Vec, back: boolean) {
    const { ctx } = this
    ctx.save()
    ctx.translate(p.x, p.y)
    ctx.rotate(-0.35)
    ctx.strokeStyle = `hsla(${b.hue + 40},70%,80%,0.55)`
    ctx.lineWidth = b.r * 0.14
    ctx.beginPath()
    ctx.ellipse(0, 0, b.r * 1.7, b.r * 0.45, 0, back ? Math.PI : 0, back ? Math.PI * 2 : Math.PI)
    ctx.stroke()
    ctx.restore()
  }

  private drawHole(lvl: Level) {
    const { ctx } = this
    const { x, y, r } = lvl.hole
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.4)
    g.addColorStop(0, 'rgba(255,255,255,0.9)')
    g.addColorStop(0.2, 'rgba(190,120,255,0.7)')
    g.addColorStop(1, 'rgba(90,40,255,0)')
    ctx.fillStyle = g
    ctx.beginPath(); ctx.arc(x, y, r * 2.4, 0, Math.PI * 2); ctx.fill()
    ctx.save()
    ctx.translate(x, y)
    for (let k = 0; k < 4; k++) {
      ctx.rotate(Math.PI / 2)
      ctx.strokeStyle = `hsla(${270 + k * 15},100%,80%,0.7)`
      ctx.lineWidth = 2.2
      ctx.beginPath()
      for (let s = 0; s <= 30; s++) {
        const a = s * 0.16 - this.time * 2.2
        const rr = r * (1.25 - s / 30)
        const px = Math.cos(a) * rr
        const py = Math.sin(a) * rr
        if (s === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.stroke()
    }
    ctx.restore()
  }

  private drawDust(lvl: Level) {
    const { ctx } = this
    lvl.dust.forEach((d, i) => {
      if (this.collected.has(i)) return
      const bob = Math.sin(this.time * 3 + i) * 2.5
      ctx.save()
      ctx.translate(d.x, d.y + bob)
      ctx.rotate(this.time * 0.8 + i)
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 20)
      g.addColorStop(0, 'rgba(255,230,140,0.55)')
      g.addColorStop(1, 'rgba(255,200,80,0)')
      ctx.fillStyle = g
      ctx.beginPath(); ctx.arc(0, 0, 20, 0, Math.PI * 2); ctx.fill()
      ctx.fillStyle = '#ffe38a'
      ctx.beginPath()
      for (let k = 0; k < 8; k++) {
        const rr = k % 2 ? 4 : 10
        const a = (k * Math.PI) / 4
        ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr)
      }
      ctx.closePath()
      ctx.fill()
      ctx.restore()
    })
  }

  private drawLaunchPad(lvl: Level) {
    const { ctx } = this
    const { x, y } = lvl.start
    ctx.strokeStyle = 'rgba(140,200,255,0.35)'
    ctx.lineWidth = 2
    ctx.setLineDash([3, 6])
    ctx.beginPath(); ctx.arc(x, y, 26 + Math.sin(this.time * 2) * 2, 0, Math.PI * 2); ctx.stroke()
    ctx.setLineDash([])
    if (this.phase === 'aim' && !this.drag && !this.aimV) {
      ctx.fillStyle = 'rgba(200,220,255,0.55)'
      ctx.font = '600 15px ui-sans-serif, system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText('drag anywhere · pull back · release', Math.min(WORLD_W - 150, Math.max(150, x)), y + 58)
    }
  }

  private drawPreview() {
    const { ctx } = this
    if (this.phase !== 'aim') return
    const lvl = this.level!
    // last shot ghost
    if (this.lastAimV && !this.aimV) {
      const ghost = simulate(lvl, this.lastAimV.x, this.lastAimV.y, true, 4).path.slice(0, 55)
      ctx.strokeStyle = 'rgba(255,255,255,0.12)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ghost.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
      ctx.stroke()
    }
    if (this.aimV && this.drag) {
      const sc = this.scale
      const len = Math.hypot(this.drag.sx - this.drag.x, this.drag.sy - this.drag.y) / sc
      const power = Math.min(1, Math.hypot(this.aimV.x, this.aimV.y) / MAX_SPEED)
      ctx.strokeStyle = `hsla(${200 - power * 170},100%,65%,0.8)`
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(lvl.start.x, lvl.start.y)
      const ux = -this.aimV.x / Math.hypot(this.aimV.x, this.aimV.y)
      const uy = -this.aimV.y / Math.hypot(this.aimV.x, this.aimV.y)
      const l = Math.min(len, this.maxDrag() / sc)
      ctx.lineTo(lvl.start.x + ux * l * 0.5, lvl.start.y + uy * l * 0.5)
      ctx.stroke()
    }
    const n = this.preview.length
    this.preview.forEach((p, i) => {
      const a = 0.9 * (1 - i / (n + 2))
      ctx.fillStyle = `rgba(160,220,255,${a})`
      ctx.beginPath()
      ctx.arc(p.x, p.y, 3.2 - (2 * i) / (n + 1), 0, Math.PI * 2)
      ctx.fill()
    })
  }

  private drawComet() {
    const { ctx } = this
    const lvl = this.level!
    const f = this.flight
    const p = this.phase === 'aim' || !f ? lvl.start : f
    if (this.phase === 'dead' && f?.hit !== -1) return
    if (this.phase === 'won') return
    // trail
    const tr = this.trail
    for (let i = 1; i < tr.length; i++) {
      const a = i / tr.length
      ctx.strokeStyle = `hsla(${190 + a * 30},100%,${60 + a * 20}%,${a * 0.8})`
      ctx.lineWidth = COMET_R * 1.6 * a
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(tr[i - 1].x, tr[i - 1].y)
      ctx.lineTo(tr[i].x, tr[i].y)
      ctx.stroke()
    }
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, COMET_R * 3.2)
    g.addColorStop(0, 'rgba(255,255,255,1)')
    g.addColorStop(0.3, 'rgba(150,230,255,0.9)')
    g.addColorStop(1, 'rgba(80,160,255,0)')
    ctx.fillStyle = g
    ctx.beginPath(); ctx.arc(p.x, p.y, COMET_R * 3.2, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.beginPath(); ctx.arc(p.x, p.y, COMET_R * 0.8, 0, Math.PI * 2); ctx.fill()
  }
}

function mulberryLite(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
