<script setup vapor lang="ts">
import { ref, computed } from 'vue'
import AttractCanvas from './AttractCanvas.vue'
import { progress, unlockedUpTo, totalStars, hiScore } from '../store'
import { LEVEL_COUNT, dailyNumber } from '../game/generator'
import { unlockAudio, play } from '../game/audio'
import type { Mode } from '../App.vue'

const emit = defineEmits<{ play: [Mode] }>()
const unlocked = computed(() => unlockedUpTo(LEVEL_COUNT))
const stars = computed(() => totalStars())
const hi = computed(() => String(hiScore()).padStart(6, '0'))
const day = dailyNumber()
const dailyBest = computed(() => progress.scores[`D${day}`])
const levels = Array.from({ length: LEVEL_COUNT }, (_, i) => i + 1)
const panel = ref<null | 'sectors' | 'how' | 'credits'>(null)

function start(m: Mode) {
  unlockAudio()
  play('start', { volume: 0.7 })
  emit('play', m)
}
function open(p: typeof panel.value) {
  unlockAudio()
  play('select', { volume: 0.6 })
  panel.value = p
}
function hover() { play('move', { volume: 0.5 }) }
function toggle(key: 'music' | 'sfx') {
  unlockAudio()
  progress[key] = !progress[key]
  play('select', { volume: 0.6 })
}
</script>

<template>
  <section class="menu">
    <AttractCanvas />
    <div class="crt-top">
      <span>HI-SCORE <b>{{ hi }}</b></span>
      <span class="gold">★ {{ stars }}/{{ LEVEL_COUNT * 3 }}</span>
    </div>

    <header class="logo">
      <h1 data-text="GRAVWELL">GRAVWELL</h1>
      <p>A GRAVITY SLINGSHOT ARCADE</p>
    </header>

    <nav class="menu-list" aria-label="Main menu">
      <button class="arc primary" @pointerenter="hover" @focus="hover" @click="start({ kind: 'campaign', n: unlocked })">
        <span class="caret">▶</span> {{ unlocked === 1 && !progress.stars.L1 ? 'PLAY' : 'CONTINUE' }}
        <small>SECTOR {{ String(unlocked).padStart(2, '0') }}</small>
      </button>
      <button class="arc daily" @pointerenter="hover" @focus="hover" @click="start({ kind: 'daily' })">
        <span class="caret">▶</span> DAILY ORBIT #{{ day }}
        <small>{{ dailyBest ? `BEST ${dailyBest}` : 'NEW SKY TODAY' }}</small>
      </button>
      <button class="arc" @pointerenter="hover" @focus="hover" @click="open('sectors')"><span class="caret">▶</span> SECTOR MAP</button>
      <button class="arc" @pointerenter="hover" @focus="hover" @click="open('how')"><span class="caret">▶</span> HOW TO PLAY</button>
      <div class="toggles">
        <button class="chip" :aria-pressed="progress.music" @click="toggle('music')">MUSIC {{ progress.music ? 'ON' : 'OFF' }}</button>
        <button class="chip" :aria-pressed="progress.sfx" @click="toggle('sfx')">SFX {{ progress.sfx ? 'ON' : 'OFF' }}</button>
        <button class="chip" @click="open('credits')">CREDITS</button>
      </div>
    </nav>

    <div v-if="panel" class="panel-wrap" @click.self="panel = null">
      <div class="panel" role="dialog" aria-modal="true">
        <button class="close" aria-label="Close" @click="panel = null">✕</button>

        <template v-if="panel === 'sectors'">
          <h2>SECTOR MAP</h2>
          <ol class="grid">
            <li v-for="n in levels" :key="n">
              <button
                class="cell"
                :class="{ done: progress.stars[`L${n}`] !== undefined, locked: n > unlocked, next: n === unlocked }"
                :disabled="n > unlocked"
                :aria-label="`Sector ${n}`"
                @pointerenter="hover"
                @click="start({ kind: 'campaign', n })"
              >
                <b>{{ String(n).padStart(2, '0') }}</b>
                <i>{{ n > unlocked ? '--' : '★'.repeat(progress.stars[`L${n}`] ?? 0) + '·'.repeat(3 - (progress.stars[`L${n}`] ?? 0)) }}</i>
              </button>
            </li>
          </ol>
        </template>

        <template v-else-if="panel === 'how'">
          <h2>HOW TO PLAY</h2>
          <ul class="how">
            <li><b class="c">AIM</b> Press anywhere, drag back, let go. Further back, more power.</li>
            <li><b class="m">GOAL</b> Drop the comet into the wormhole. Don't touch anything, don't leave the sector.</li>
            <li><b class="a">STARDUST</b> Grab all three ◆ in one flight for three stars.</li>
            <li><b class="l">PULSARS</b> Green spiky stars push you away. Black holes pull hard.</li>
            <li><b class="c">SCORE</b> Close calls, slingshots around planets and few shots all pay. Hole in one: +1000.</li>
            <li><b class="v">KEYS</b> Arrows aim, Shift fine-tunes, Space launches, R resets.</li>
          </ul>
        </template>

        <template v-else>
          <h2>CREDITS</h2>
          <ul class="how">
            <li><b class="c">GAME</b> Design and code by eldaly.me</li>
            <li><b class="m">MUSIC</b> "Moonlit Lullaby for the Lost" and "The Winged Forest" by Tsorthan Grove, "Celestial Harmony" by vitalezzz, "Beautiful Forest" by nene. All CC0.</li>
            <li><b class="a">SFX</b> MouseBYTE, Spring Spring, Almitory, NenadSimic, JaggedStone, Someoneman, PWL, Fupi, railkill. All CC0 via OpenGameArt.</li>
            <li><b class="l">TYPE</b> Silkscreen by Jason Kottke, Space Mono by Colophon, SIL OFL</li>
          </ul>
        </template>
      </div>
    </div>
  </section>
</template>
