/**
 * Vector-arcade drawing kit. Everything is line art on black, drawn in three passes
 * (wide/dim, mid, thin/bright) with additive blending to fake phosphor bloom without
 * shadowBlur, which is slow on mobile.
 */
import type { Body } from './physics'

export const PAL = {
  bg: '#05040d',
  cyan: '#5ef2ff',
  magenta: '#ff4fd8',
  amber: '#ffb347',
  lime: '#9dff5c',
  violet: '#8f7bff',
  red: '#ff4a5a',
  white: '#f4f1ff',
} as const

const PLANET_COLORS = [PAL.amber, PAL.cyan, PAL.violet, PAL.magenta]

export function bodyColor(b: Body): string {
  if (b.kind === 'repulsor') return PAL.lime
  if (b.kind === 'blackhole') return PAL.violet
  if (b.kind === 'moon') return PAL.white
  return PLANET_COLORS[Math.abs(Math.round(b.hue)) % PLANET_COLORS.length]
}

export function glow(ctx: CanvasRenderingContext2D, color: string, width: number, draw: () => void, strength = 1) {
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.strokeStyle = color
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.globalAlpha = 0.1 * strength
  ctx.lineWidth = width * 5
  ctx.beginPath(); draw(); ctx.stroke()
  ctx.globalAlpha = 0.28 * strength
  ctx.lineWidth = width * 2.2
  ctx.beginPath(); draw(); ctx.stroke()
  ctx.globalAlpha = Math.min(1, strength)
  ctx.lineWidth = width
  ctx.beginPath(); draw(); ctx.stroke()
  ctx.restore()
}

export function fillDisc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string = PAL.bg) {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
}

/** Rotating wireframe globe: outline, latitudes and spinning meridians. */
export function wireGlobe(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, t: number, tilt = -0.35, detail = 3) {
  fillDisc(ctx, x, y, r)
  const spin = t * 0.5
  glow(ctx, color, 1.2, () => {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(tilt)
    for (let i = 1; i <= detail; i++) {
      const k = i / (detail + 1)
      const yy = (k * 2 - 1) * r
      const rx = Math.sqrt(Math.max(0, r * r - yy * yy))
      ctx.moveTo(rx, yy)
      ctx.ellipse(0, yy, rx, rx * 0.22, 0, 0, Math.PI * 2)
    }
    for (let i = 0; i < detail; i++) {
      const a = spin + (i * Math.PI) / detail
      const rx = Math.abs(Math.cos(a)) * r
      ctx.moveTo(0, -r)
      ctx.ellipse(0, 0, Math.max(0.5, rx), r, 0, -Math.PI / 2, Math.PI / 2, Math.sin(a) < 0)
    }
    ctx.restore()
  }, 0.55)
  glow(ctx, color, 2, () => {
    ctx.moveTo(x + r, y)
    ctx.arc(x, y, r, 0, Math.PI * 2)
  })
}

export function ringHalf(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, back: boolean) {
  glow(ctx, color, 1.6, () => {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(-0.35)
    ctx.ellipse(0, 0, r * 1.75, r * 0.42, 0, back ? Math.PI : 0, back ? Math.PI * 2 : Math.PI)
    ctx.moveTo(r * 1.45, 0)
    ctx.ellipse(0, 0, r * 1.45, r * 0.33, 0, back ? Math.PI : 0, back ? Math.PI * 2 : Math.PI)
    ctx.restore()
  }, back ? 0.5 : 1)
}

export function drawBody(ctx: CanvasRenderingContext2D, b: Body, x: number, y: number, t: number) {
  const color = bodyColor(b)
  switch (b.kind) {
    case 'blackhole': {
      // accretion disc dashes swirling in
      ctx.save()
      ctx.translate(x, y)
      for (let k = 0; k < 3; k++) {
        const rr = b.r * (2.6 - k * 0.55)
        const rot = t * (1.2 + k * 0.6)
        glow(ctx, k === 0 ? PAL.magenta : PAL.violet, 1.4, () => {
          for (let s = 0; s < 10; s++) {
            const a0 = rot + (s / 10) * Math.PI * 2
            ctx.moveTo(Math.cos(a0) * rr, Math.sin(a0) * rr * 0.45)
            ctx.ellipse(0, 0, rr, rr * 0.45, 0, a0, a0 + 0.35)
          }
        }, 0.8)
      }
      ctx.restore()
      fillDisc(ctx, x, y, b.r, '#000')
      glow(ctx, PAL.white, 1.6, () => { ctx.moveTo(x + b.r, y); ctx.arc(x, y, b.r, 0, Math.PI * 2) })
      return
    }
    case 'repulsor': {
      for (let k = 0; k < 3; k++) {
        const p = (t * 0.7 + k / 3) % 1
        const rr = b.r * (1.3 + p * 2.8)
        glow(ctx, color, 1, () => { ctx.moveTo(x + rr, y); ctx.arc(x, y, rr, 0, Math.PI * 2) }, (1 - p) * 0.7)
      }
      fillDisc(ctx, x, y, b.r)
      const spikes = 8
      const rot = t * 1.5
      glow(ctx, color, 2, () => {
        for (let i = 0; i <= spikes * 2; i++) {
          const a = rot + (i / (spikes * 2)) * Math.PI * 2
          const rr = i % 2 ? b.r * 0.55 : b.r * (1.05 + 0.08 * Math.sin(t * 6))
          const px = x + Math.cos(a) * rr
          const py = y + Math.sin(a) * rr
          if (i === 0) ctx.moveTo(px, py)
          else ctx.lineTo(px, py)
        }
      })
      return
    }
    case 'moon': {
      fillDisc(ctx, x, y, b.r)
      glow(ctx, color, 1.4, () => {
        ctx.moveTo(x + b.r, y)
        ctx.arc(x, y, b.r, 0, Math.PI * 2)
        ctx.moveTo(x - b.r * 0.5, y - b.r * 0.2)
        ctx.arc(x - b.r * 0.2, y - b.r * 0.2, b.r * 0.3, Math.PI, Math.PI * 3)
      })
      return
    }
    default: {
      if (b.ring) ringHalf(ctx, x, y, b.r, color, true)
      wireGlobe(ctx, x, y, b.r, color, t + b.hue, -0.35, b.kind === 'giant' ? 4 : 3)
      if (b.ring) ringHalf(ctx, x, y, b.r, color, false)
    }
  }
}

export function drawWormhole(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, t: number, pulse = 0) {
  const n = 5
  for (let k = 0; k < n; k++) {
    const p = ((t * 0.45 + k / n) % 1)
    const rr = r * (1.55 - p * 1.3) * (1 + pulse * 0.4)
    const rot = t * (k % 2 ? 0.9 : -0.7) + k
    glow(ctx, k % 2 ? PAL.magenta : PAL.violet, 1.6, () => {
      for (let i = 0; i <= 6; i++) {
        const a = rot + (i / 6) * Math.PI * 2
        const px = x + Math.cos(a) * rr
        const py = y + Math.sin(a) * rr
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
    }, 0.25 + 0.75 * Math.sin(p * Math.PI))
  }
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 0.9)
  g.addColorStop(0, 'rgba(255,255,255,0.9)')
  g.addColorStop(0.25, 'rgba(255,79,216,0.35)')
  g.addColorStop(1, 'rgba(255,79,216,0)')
  ctx.fillStyle = g
  ctx.beginPath(); ctx.arc(x, y, r * 0.9, 0, Math.PI * 2); ctx.fill()
  ctx.restore()
}

export function drawDiamond(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, rot: number, color: string) {
  glow(ctx, color, 2, () => {
    for (let i = 0; i <= 4; i++) {
      const a = rot + (i * Math.PI) / 2
      const px = x + Math.cos(a) * s
      const py = y + Math.sin(a) * s * 1.35
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.moveTo(x - s * 0.35, y)
    ctx.lineTo(x + s * 0.35, y)
  })
}

export function starfield(seed: number, count: number, w: number, h: number) {
  let a = seed | 0
  const rnd = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return Array.from({ length: count }, () => ({ x: rnd() * w, y: rnd() * h, z: 0.25 + rnd() * 0.75, tw: rnd() * 6.28 }))
}
