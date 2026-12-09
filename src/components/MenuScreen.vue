<script setup vapor lang="ts">
import { computed } from 'vue'
import { progress, unlockedUpTo, totalStars } from '../store'
import { LEVEL_COUNT, dailyNumber } from '../game/generator'
import { unlockAudio } from '../game/audio'
import type { Mode } from '../App.vue'

const emit = defineEmits<{ play: [Mode] }>()
const unlocked = computed(() => unlockedUpTo(LEVEL_COUNT))
const stars = computed(() => totalStars())
const day = dailyNumber()
const dailyDone = computed(() => progress.stars[`D${day}`] !== undefined)
const levels = Array.from({ length: LEVEL_COUNT }, (_, i) => i + 1)

function play(m: Mode) {
  unlockAudio()
  emit('play', m)
}
function toggleSound() {
  progress.sound = !progress.sound
  if (progress.sound) unlockAudio()
}
</script>

<template>
  <section class="menu">
    <header class="hero">
      <div class="logo" aria-hidden="true"><span class="orb"></span></div>
      <h1>Gravwell</h1>
      <p class="tag">Pull back. Let go. Let gravity do the rest.</p>
    </header>

    <div class="cta">
      <button class="btn primary" @click="play({ kind: 'campaign', n: unlocked })">
        {{ unlocked === 1 && !progress.stars.L1 ? 'Start' : 'Continue' }} · Level {{ unlocked }}
      </button>
      <button class="btn daily" @click="play({ kind: 'daily' })">
        <span>Daily Orbit #{{ day }}</span>
        <small>{{ dailyDone ? `★ ${progress.stars[`D${day}`]} · ${progress.shots[`D${day}`]} shots` : 'new sky every day' }}</small>
      </button>
    </div>

    <div class="levels-head">
      <h2>Sectors</h2>
      <span class="total">★ {{ stars }} / {{ LEVEL_COUNT * 3 }}</span>
    </div>
    <ol class="levels">
      <li v-for="n in levels" :key="n">
        <button
          class="lvl"
          :class="{ done: progress.stars[`L${n}`] !== undefined, locked: n > unlocked }"
          :disabled="n > unlocked"
          :aria-label="`Level ${n}`"
          @click="play({ kind: 'campaign', n })"
        >
          <b>{{ n }}</b>
          <i>{{ n > unlocked ? '🔒' : '★'.repeat(progress.stars[`L${n}`] ?? 0) + '·'.repeat(3 - (progress.stars[`L${n}`] ?? 0)) }}</i>
        </button>
      </li>
    </ol>

    <details class="how">
      <summary>How to play</summary>
      <ul>
        <li>Press anywhere, drag back like a slingshot, release to launch the comet.</li>
        <li>Planets pull, <span class="teal">teal pulsars</span> push, black holes pull hard. Don't touch any of them.</li>
        <li>Reach the wormhole. Grab all three ✦ stardust in one flight for three stars.</li>
        <li>The dotted preview gets shorter in later sectors. Your last shot leaves a faint ghost.</li>
        <li>Keyboard: arrows aim, Space launches, R resets.</li>
      </ul>
    </details>

    <button class="sound" :aria-pressed="progress.sound" @click="toggleSound">
      {{ progress.sound ? '🔊 Sound & haptics on' : '🔇 Sound & haptics off' }}
    </button>
  </section>
</template>
