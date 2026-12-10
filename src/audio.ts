/** Procedural WebAudio SFX for CROSSING — synthesized live, no audio files. */
export class Sfx {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  enabled = true

  /** Must be called from a user gesture. Safe to call repeatedly. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume()
      return
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    this.ctx = new AC()
    this.master = this.ctx.createGain()
    this.master.gain.value = this.enabled ? 0.45 : 0
    this.master.connect(this.ctx.destination)
  }

  setEnabled(on: boolean): void {
    this.enabled = on
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(on ? 0.45 : 0, this.ctx.currentTime, 0.02)
  }

  private tone(type: OscillatorType, from: number, to: number, dur: number, vol: number, delay = 0): void {
    if (!this.ctx || !this.master || !this.enabled) return
    const t0 = this.ctx.currentTime + delay
    const osc = this.ctx.createOscillator()
    const gain = this.ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(from, t0)
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t0 + dur)
    gain.gain.setValueAtTime(vol, t0)
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    osc.connect(gain).connect(this.master)
    osc.start(t0)
    osc.stop(t0 + dur + 0.02)
  }

  private noise(dur: number, vol: number, cutoff: number, delay = 0): void {
    if (!this.ctx || !this.master || !this.enabled) return
    const t0 = this.ctx.currentTime + delay
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur))
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len)
    const src = this.ctx.createBufferSource()
    src.buffer = buffer
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = cutoff
    const gain = this.ctx.createGain()
    gain.gain.setValueAtTime(vol, t0)
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    src.connect(filter).connect(gain).connect(this.master)
    src.start(t0)
  }

  hop(): void { this.tone('sine', 360, 690, 0.12, 0.2) }
  land(): void { this.noise(0.07, 0.16, 800); this.tone('sine', 180, 100, 0.07, 0.12) }
  splash(): void { this.noise(0.42, 0.3, 1800); this.tone('sine', 420, 70, 0.5, 0.16) }
  squash(): void { this.noise(0.24, 0.34, 500); this.tone('sawtooth', 250, 55, 0.34, 0.24) }
  bay(): void {
    this.tone('triangle', 660, 660, 0.12, 0.2)
    this.tone('triangle', 880, 880, 0.14, 0.18, 0.09)
    this.tone('triangle', 1175, 1175, 0.2, 0.16, 0.18)
  }
  bonus(): void { this.tone('square', 1046, 1568, 0.1, 0.12); this.tone('sine', 2093, 2093, 0.12, 0.09, 0.07) }
  bump(): void { this.tone('square', 180, 120, 0.09, 0.1) }
  timeout(): void { this.tone('sawtooth', 520, 90, 0.55, 0.2) }
  roundStart(): void {
    const notes = [392, 523, 659]
    notes.forEach((n, i) => this.tone('triangle', n, n, 0.13, 0.17, i * 0.08))
  }
  jingle(): void {
    const notes = [523, 659, 784, 1047, 784, 1047, 1319]
    notes.forEach((n, i) => this.tone('triangle', n, n, 0.17, 0.2, i * 0.09))
    this.noise(0.4, 0.05, 4200, 0.25)
  }
  gameOver(): void {
    const notes = [392, 330, 262, 196]
    notes.forEach((n, i) => this.tone('triangle', n, n, 0.26, 0.2, i * 0.16))
  }
  click(): void { this.tone('square', 700, 900, 0.05, 0.08) }
}
