<script setup vapor lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { PAL, glow, wireGlobe, ringHalf, drawWormhole, starfield, fillDisc } from '../game/draw'

// Title-screen "attract mode": a comet looping a ringed planet, all in vector line art.
const el = ref<HTMLCanvasElement>()
let raf = 0
let ro: ResizeObserver | null = null

onMounted(() => {
  const c = el.value!
  const ctx = c.getContext('2d')!
  let w = 0, h = 0, dpr = 1
  let stars = starfield(3, 1, 1, 1)
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const resize = () => {
    const r = c.getBoundingClientRect()
    dpr = Math.min(devicePixelRatio || 1, 2)
    w = r.width; h = r.height
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr)
    stars = starfield(3, Math.round((w * h) / 1800), w, h)
  }
  ro = new ResizeObserver(resize)
  ro.observe(c)
  resize()
  const trail: { x: number; y: number }[] = []
  const t0 = performance.now()
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame)
    const t = still ? 2 : (now - t0) / 1000
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = PAL.bg
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#cfd6ff'
    for (const s of stars) {
      ctx.globalAlpha = (0.3 + 0.35 * Math.sin(t * 1.3 + s.tw)) * s.z
      ctx.fillRect(Math.round(s.x), Math.round(s.y), s.z > 0.85 ? 2 : 1, s.z > 0.85 ? 2 : 1)
    }
    ctx.globalAlpha = 1
    const cx = w / 2
    const R = Math.min(w * 0.13, h * 0.085)
    const cy = Math.max(70 + R * 1.2, h * 0.2)
    // perspective floor grid
    ctx.save()
    ctx.strokeStyle = 'rgba(143,123,255,0.22)'
    ctx.lineWidth = 1
    ctx.beginPath()
    const horizon = h * 0.62
    for (let i = -12; i <= 12; i++) { ctx.moveTo(cx + i * 18, horizon); ctx.lineTo(cx + i * 140, h) }
    for (let j = 0; j < 9; j++) {
      const k = ((j + (t * 0.6) % 1) / 9) ** 2
      const y = horizon + k * (h - horizon)
      ctx.moveTo(0, y); ctx.lineTo(w, y)
    }
    ctx.stroke()
    ctx.restore()
    drawWormhole(ctx, cx + R * 2.9, cy + R * 0.2, R * 0.38, t)
    // comet on a tilted ellipse around the planet
    const a = t * 1.6
    const ex = Math.cos(a) * R * 2.4
    const ey = Math.sin(a) * R * 0.9
    const px = cx + ex * Math.cos(-0.35) - ey * Math.sin(-0.35)
    const py = cy + ex * Math.sin(-0.35) + ey * Math.cos(-0.35)
    trail.push({ x: px, y: py })
    if (trail.length > 40) trail.shift()
    const behind = Math.sin(a) < 0
    const drawComet = () => {
      for (let i = 1; i < trail.length; i++) {
        const k = i / trail.length
        glow(ctx, k > 0.7 ? PAL.white : PAL.cyan, 1 + k * 2.5, () => { ctx.moveTo(trail[i - 1].x, trail[i - 1].y); ctx.lineTo(trail[i].x, trail[i].y) }, k)
      }
      fillDisc(ctx, px, py, 4, PAL.white)
    }
    if (behind) drawComet()
    ringHalf(ctx, cx, cy, R, PAL.amber, true)
    wireGlobe(ctx, cx, cy, R, PAL.amber, t, -0.35, 4)
    ringHalf(ctx, cx, cy, R, PAL.amber, false)
    if (!behind) drawComet()
  }
  raf = requestAnimationFrame(frame)
})

onBeforeUnmount(() => { cancelAnimationFrame(raf); ro?.disconnect() })
</script>

<template>
  <canvas ref="el" class="attract" aria-hidden="true"></canvas>
</template>
