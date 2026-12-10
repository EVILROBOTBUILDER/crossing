import './style.css'
import { Sfx } from './audio'

/* CROSSING — original-code arcade crossing homage.
   Canvas 2D, delta-time, no assets. Every shape is drawn from paths below. */

const W = 960
const H = 720
const FIELD_TOP = 94
const FIELD_BOTTOM = 706
const ROWS = 12
const COLS = 13
const ROW_H = (FIELD_BOTTOM - FIELD_TOP) / ROWS
const CELL = W / COLS
const START_X = W / 2
const EDGE_PAD = CELL * 2
const SPAN = W + EDGE_PAD * 2
const BAYS = [1, 3, 6, 9, 11]
const ROAD_ROWS = [1, 2, 3, 4, 5]
const RIVER_ROWS = [7, 8, 9, 10]

type Phase = 'title' | 'playing' | 'death' | 'level-clear' | 'game-over'
type EntityKind = 'car' | 'truck' | 'log' | 'turtle'
type DeathKind = 'squash' | 'splash' | 'timeout' | 'hedge'

interface Entity {
  x: number
  len: number
  kind: EntityKind
  color: string
  variant: number
}

interface Lane {
  row: number
  kind: 'road' | 'river'
  speed: number
  dir: 1 | -1
  entities: Entity[]
}

interface Hop {
  fromX: number
  toX: number
  fromRow: number
  toRow: number
  t: number
  dur: number
}

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  size: number
  color: string
  gravity: number
}

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id)
  if (!el) throw new Error(`#${id} missing`)
  return el as T
}

const rowY = (row: number): number => FIELD_BOTTOM - (row + 0.5) * ROW_H
const screenX = (x: number): number => x - EDGE_PAD
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v))
const rand = (a: number, b: number): number => a + Math.random() * (b - a)

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

class Game {
  private ctx: CanvasRenderingContext2D
  private sfx = new Sfx()
  private phase: Phase = 'title'
  private paused = false
  private score = 0
  private best = Number(localStorage.getItem('crossing-best') ?? 0)
  private lives = 3
  private level = 1
  private timeLeft = 48
  private bays = [false, false, false, false, false]
  private flyBay = -1
  private bestRow = 0
  private invuln = 0
  private deathTimer = 0
  private deathKind: DeathKind = 'squash'
  private clearTimer = 0
  private bannerTimer = 0
  private elapsed = 0
  private lastFrame = performance.now()
  private buffered: { dx: number; dy: number } | null = null

  private player = { x: START_X, row: 0, hop: null as Hop | null }
  private lanes: Lane[] = []
  private particles: Particle[] = []
  private pointer: { x: number; y: number } | null = null

  constructor() {
    const canvas = $<HTMLCanvasElement>('game-canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D unavailable')
    this.ctx = ctx

    this.sfx.enabled = localStorage.getItem('crossing-sound') !== 'off'
    this.syncSoundButton()
    this.setupLevel()
    this.player.x = START_X
    this.player.row = 0

    this.bindInput()
    $<HTMLElement>('best-title').textContent = String(this.best)
    this.updateHud()
    this.exposeDebug()
    requestAnimationFrame((t) => this.frame(t))
  }

  /* ---------------- setup ---------------- */

  private laneSpeed(base: number): number {
    return base * (1 + 0.13 * (this.level - 1))
  }

  private makeLane(row: number, kind: 'road' | 'river', baseSpeed: number, dir: 1 | -1, entityKind: EntityKind, spacing: number, colors: string[]): Lane {
    const count = Math.max(3, Math.round(SPAN / spacing))
    const len = entityKind === 'truck' ? CELL * 2.15 : entityKind === 'log' ? CELL * 2.5 : entityKind === 'turtle' ? CELL * 1.55 : CELL * 1.25
    const entities: Entity[] = []
    for (let i = 0; i < count; i++) {
      entities.push({
        x: (i * SPAN) / count + (kind === 'road' ? (i % 2) * 14 : (i % 3) * 9),
        len,
        kind: entityKind,
        color: colors[i % colors.length],
        variant: i % 3,
      })
    }
    return { row, kind, speed: this.laneSpeed(baseSpeed), dir, entities }
  }

  private setupLevel(): void {
    this.lanes = [
      this.makeLane(1, 'road', 86, 1, 'car', 236, ['#fb7185', '#fbbf24', '#a78bfa']),
      this.makeLane(2, 'road', 118, -1, 'car', 258, ['#38bdf8', '#f472b6', '#facc15']),
      this.makeLane(3, 'road', 72, 1, 'truck', 330, ['#94a3b8', '#22d3ee', '#f59e0b']),
      this.makeLane(4, 'road', 142, -1, 'car', 246, ['#34d399', '#fb923c', '#c084fc']),
      this.makeLane(5, 'road', 96, 1, 'truck', 350, ['#60a5fa', '#e879f9', '#fbbf24']),
      this.makeLane(7, 'river', 78, -1, 'log', 292, ['#96502c', '#8b451f', '#a45a34']),
      this.makeLane(8, 'river', 108, 1, 'turtle', 244, ['#4ade80', '#34d399', '#65a30d']),
      this.makeLane(9, 'river', 128, -1, 'log', 314, ['#a0542c', '#87451f', '#9a552f']),
      this.makeLane(10, 'river', 92, 1, 'turtle', 268, ['#22c55e', '#4ade80', '#16a34a']),
    ]
    this.bays = [false, false, false, false, false]
    this.flyBay = Math.floor(Math.random() * BAYS.length)
    this.timeLeft = Math.max(28, 48 - 3 * (this.level - 1))
    this.bestRow = 0
    this.player.x = START_X
    this.player.row = 0
    this.player.hop = null
    this.invuln = 0
    this.buffered = null
    this.particles = []
    this.updateHud()
  }

  /* ---------------- input ---------------- */

  private bindInput(): void {
    const canvas = $<HTMLCanvasElement>('game-canvas')
    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase()
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault()
      if (k === 'p') { this.togglePause(); return }
      if (k === 'm') { this.toggleSound(); return }
      if (k === 'enter') {
        if (this.phase === 'title' || this.phase === 'game-over') this.startGame()
        return
      }
      if (this.paused) return
      if (k === 'arrowup' || k === 'w') this.tryMove(0, 1)
      else if (k === 'arrowdown' || k === 's') this.tryMove(0, -1)
      else if (k === 'arrowleft' || k === 'a') this.tryMove(-1, 0)
      else if (k === 'arrowright' || k === 'd') this.tryMove(1, 0)
    })

    canvas.addEventListener('pointerdown', (e) => {
      this.pointer = { x: e.clientX, y: e.clientY }
    })
    canvas.addEventListener('pointerup', (e) => {
      if (!this.pointer) return
      const dx = e.clientX - this.pointer.x
      const dy = e.clientY - this.pointer.y
      this.pointer = null
      if (Math.hypot(dx, dy) < 24) return
      if (Math.abs(dx) > Math.abs(dy)) this.tryMove(Math.sign(dx), 0)
      else this.tryMove(0, -Math.sign(dy))
    })
    canvas.addEventListener('pointercancel', () => { this.pointer = null })

    $<HTMLButtonElement>('btn-play').addEventListener('click', () => this.startGame())
    $<HTMLButtonElement>('btn-restart').addEventListener('click', () => this.startGame())
    $<HTMLButtonElement>('btn-resume').addEventListener('click', () => this.togglePause())
    $<HTMLButtonElement>('btn-pause').addEventListener('click', () => this.togglePause())
    $<HTMLButtonElement>('btn-sound').addEventListener('click', () => this.toggleSound())
  }

  private toggleSound(): void {
    this.sfx.unlock()
    this.sfx.setEnabled(!this.sfx.enabled)
    localStorage.setItem('crossing-sound', this.sfx.enabled ? 'on' : 'off')
    this.syncSoundButton()
  }

  private syncSoundButton(): void {
    const btn = $<HTMLButtonElement>('btn-sound')
    btn.setAttribute('aria-pressed', String(this.sfx.enabled))
    btn.classList.toggle('muted', !this.sfx.enabled)
    btn.textContent = this.sfx.enabled ? '♪' : '✕'
  }

  private togglePause(): void {
    if (this.phase !== 'playing' && this.phase !== 'death') return
    this.paused = !this.paused
    $<HTMLElement>('screen-pause').classList.toggle('hidden', !this.paused)
    $<HTMLButtonElement>('btn-pause').setAttribute('aria-pressed', String(this.paused))
    this.sfx.click()
  }

  /* ---------------- flow ---------------- */

  private startGame(): void {
    this.sfx.unlock()
    this.sfx.click()
    this.score = 0
    this.lives = 3
    this.level = 1
    this.paused = false
    this.phase = 'playing'
    this.setupLevel()
    $<HTMLElement>('screen-title').classList.add('hidden')
    $<HTMLElement>('screen-over').classList.add('hidden')
    $<HTMLElement>('screen-pause').classList.add('hidden')
    $<HTMLElement>('hud').classList.remove('hidden')
    this.setBanner('', '', false)
    this.sfx.roundStart()
    this.updateHud()
  }

  private gameOver(): void {
    this.phase = 'game-over'
    this.setBanner('', '', false)
    if (this.score > this.best) {
      this.best = this.score
      localStorage.setItem('crossing-best', String(this.best))
    }
    $<HTMLElement>('final-score').textContent = String(this.score)
    $<HTMLElement>('final-level').textContent = String(this.level)
    $<HTMLElement>('final-best').textContent = String(this.best)
    $<HTMLElement>('best-title').textContent = String(this.best)
    $<HTMLElement>('screen-over').classList.remove('hidden')
    $<HTMLElement>('hud').classList.add('hidden')
    this.sfx.gameOver()
  }

  private setBanner(title: string, sub: string, show: boolean, seconds = 1.2): void {
    $<HTMLElement>('banner-title').textContent = title
    $<HTMLElement>('banner-sub').textContent = sub
    $<HTMLElement>('banner').classList.toggle('hidden', !show)
    this.bannerTimer = show ? seconds : 0
  }

  private updateHud(): void {
    $<HTMLElement>('hud-score').textContent = String(this.score)
    $<HTMLElement>('hud-level').textContent = String(this.level)
    const bays = this.bays.filter(Boolean).length
    $<HTMLElement>('hud-bays').textContent = `BAYS ${bays} / ${BAYS.length}`
    const maxTime = Math.max(28, 48 - 3 * (this.level - 1))
    $<HTMLElement>('hud-time-fill').style.width = `${clamp(this.timeLeft / maxTime, 0, 1) * 100}%`
    $<HTMLElement>('hud-time-text').textContent = `${Math.max(0, Math.ceil(this.timeLeft))}s`
    const lives = $<HTMLElement>('hud-lives')
    if (lives.childElementCount !== this.lives) {
      lives.innerHTML = ''
      for (let i = 0; i < this.lives; i++) {
        const dot = document.createElement('span')
        dot.className = 'life-dot'
        lives.appendChild(dot)
      }
    }
  }

  /* ---------------- movement & collisions ---------------- */

  private tryMove(dx: number, dy: number): void {
    if (this.phase !== 'playing' || this.paused || this.player.hop) {
      if (this.phase === 'playing' && this.player.hop) this.buffered = { dx, dy }
      return
    }
    const p = this.player
    const targetRow = p.row + dy
    if (targetRow >= ROWS || targetRow < 0) return

    if (dy > 0 && targetRow === ROWS - 1) {
      if (!BAYS.some((col) => Math.abs((col + 0.5) * CELL - p.x) < CELL * 0.46)) {
        this.sfx.bump()
        return
      }
    }
    const targetX = p.x + dx * CELL
    if (targetX < CELL * 0.42 || targetX > W - CELL * 0.42) {
      this.sfx.bump()
      return
    }
    p.hop = {
      fromX: p.x,
      toX: targetX,
      fromRow: p.row,
      toRow: targetRow,
      t: 0,
      dur: dy === 0 ? 0.14 : 0.17,
    }
    this.sfx.hop()
  }

  private laneAt(row: number): Lane | undefined {
    return this.lanes.find((l) => l.row === row)
  }

  private platformAt(lane: Lane, x: number): Entity | undefined {
    return lane.entities.find((e) => {
      const sx = screenX(e.x)
      return x + 15 > sx && x - 15 < sx + e.len
    })
  }

  private vehicleAt(lane: Lane, x: number): Entity | undefined {
    return lane.entities.find((e) => {
      const sx = screenX(e.x)
      return x + 15 > sx + 5 && x - 15 < sx + e.len - 5
    })
  }

  private carry(dx: number): void {
    this.player.x += dx
    if (this.player.hop) {
      this.player.hop.fromX += dx
      this.player.hop.toX += dx
    }
  }

  private land(): void {
    const p = this.player
    if (p.hop) {
      p.row = p.hop.toRow
      p.x = p.hop.toX
      p.hop = null
    }
    this.sfx.land()

    if (p.row === ROWS - 1) {
      this.fillBay(p.x)
      return
    }
    if (p.row > this.bestRow) {
      this.score += 10 * (p.row - this.bestRow)
      this.bestRow = p.row
      this.updateHud()
    }
    const lane = this.laneAt(p.row)
    if (lane?.kind === 'river' && !this.platformAt(lane, p.x)) {
      this.die('splash')
    } else if (lane?.kind === 'road' && this.invuln <= 0 && this.vehicleAt(lane, p.x)) {
      this.die('squash')
    }
  }

  private fillBay(x: number): void {
    let idx = -1
    let bestDist = Infinity
    BAYS.forEach((col, i) => {
      const d = Math.abs((col + 0.5) * CELL - x)
      if (d < bestDist) { bestDist = d; idx = i }
    })
    if (idx < 0 || bestDist > CELL * 0.5 || this.bays[idx]) {
      this.sfx.bump()
      this.resetToStart()
      return
    }
    this.bays[idx] = true
    this.score += 50
    this.burst((idx === -1 ? 0 : (BAYS[idx] + 0.5) * CELL), rowY(ROWS - 1), '#4ff0c1', 18, 2.4)
    this.sfx.bay()
    if (this.flyBay === idx) {
      this.score += 100
      this.flyBay = -1
      this.sfx.bonus()
      this.setBanner('FLY BONUS', '+100', true, 0.9)
    } else {
      this.setBanner('BAY FILLED', '+50', true, 0.7)
    }
    this.updateHud()
    if (this.bays.every(Boolean)) {
      this.clearLevel()
      return
    }
    this.resetToStart()
  }

  private clearLevel(): void {
    const bonus = 100 * this.level + Math.floor(this.timeLeft) * 2
    this.score += bonus
    this.phase = 'level-clear'
    this.clearTimer = 2.2
    this.setBanner('LEVEL CLEAR', `BONUS +${bonus}`, true, 2.2)
    this.sfx.jingle()
    this.burst(W / 2, H / 2, '#fbbf24', 46, 4)
    this.updateHud()
  }

  private nextLevel(): void {
    this.level++
    this.setupLevel()
    this.phase = 'playing'
    this.setBanner(`LEVEL ${this.level}`, 'LANES ARE FASTER NOW', true, 1.4)
    this.sfx.roundStart()
    this.updateHud()
  }

  private resetToStart(): void {
    this.player.x = START_X
    this.player.row = 0
    this.player.hop = null
    this.bestRow = 0
    this.invuln = 1.2
    this.buffered = null
  }

  private die(kind: DeathKind): void {
    if (this.phase !== 'playing') return
    this.phase = 'death'
    this.player.hop = null
    this.deathKind = kind
    this.deathTimer = 0.85
    this.lives--
    this.buffered = null
    const color = kind === 'splash' ? '#7dd3fc' : kind === 'hedge' ? '#4ade80' : '#fb7185'
    this.burst(this.player.x, rowY(this.player.row), color, 26, 3.4)
    if (kind === 'splash') this.sfx.splash()
    else if (kind === 'timeout') this.sfx.timeout()
    else this.sfx.squash()
    if (typeof navigator.vibrate === 'function') navigator.vibrate(110)
    this.updateHud()
  }

  private afterDeath(): void {
    if (this.lives <= 0) {
      this.gameOver()
      return
    }
    this.resetToStart()
    this.timeLeft = Math.max(28, 48 - 3 * (this.level - 1))
    this.phase = 'playing'
    this.sfx.roundStart()
  }

  private burst(x: number, y: number, color: string, count: number, speed: number): void {
    for (let i = 0; i < count; i++) {
      const angle = rand(0, Math.PI * 2)
      const mag = rand(speed * 0.3, speed)
      this.particles.push({
        x, y,
        vx: Math.cos(angle) * mag,
        vy: Math.sin(angle) * mag - 30,
        life: rand(0.35, 0.8),
        maxLife: 0.8,
        size: rand(2, 5),
        color,
        gravity: 170,
      })
    }
  }

  /* ---------------- simulation ---------------- */

  private update(dt: number): void {
    this.elapsed += dt
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt
      if (this.bannerTimer <= 0) $<HTMLElement>('banner').classList.add('hidden')
    }

    if (this.phase === 'title' || this.phase === 'game-over') {
      for (const lane of this.lanes) this.moveLane(lane, dt)
      this.updateParticles(dt)
      return
    }
    if (this.paused) return

    for (const lane of this.lanes) this.moveLane(lane, dt)
    this.updateParticles(dt)
    if (this.invuln > 0) this.invuln -= dt

    if (this.phase === 'death') {
      this.deathTimer -= dt
      if (this.deathTimer <= 0) this.afterDeath()
      return
    }
    if (this.phase === 'level-clear') {
      this.clearTimer -= dt
      if (this.clearTimer <= 0) this.nextLevel()
      return
    }

    this.timeLeft -= dt
    if (this.timeLeft <= 0) {
      this.timeLeft = 0
      this.die('timeout')
      return
    }

    const p = this.player
    const current = this.laneAt(p.row)
    if (current?.kind === 'river') {
      const platform = this.platformAt(current, p.x)
      if (platform) this.carry(current.speed * current.dir * dt)
    }
    if (p.x < CELL * 0.1 || p.x > W - CELL * 0.1) {
      this.die('splash')
      return
    }

    if (p.hop) {
      p.hop.t += dt / p.hop.dur
      if (p.hop.t >= 1) {
        this.land()
        const buffered = this.buffered
        this.buffered = null
        if (buffered && this.phase === 'playing') this.tryMove(buffered.dx, buffered.dy)
      }
    } else if (current?.kind === 'river' && !this.platformAt(current, p.x)) {
      this.die('splash')
      return
    } else if (current?.kind === 'road' && this.invuln <= 0 && this.vehicleAt(current, p.x)) {
      this.die('squash')
      return
    }

    this.updateHud()
  }

  private moveLane(lane: Lane, dt: number): void {
    for (const e of lane.entities) {
      e.x = (e.x + lane.speed * lane.dir * dt + SPAN * 8) % SPAN
    }
  }

  private updateParticles(dt: number): void {
    for (const p of this.particles) {
      p.life -= dt
      p.vy += p.gravity * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
    }
    this.particles = this.particles.filter((p) => p.life > 0)
  }

  private frame(now: number): void {
    const dt = Math.min(0.05, Math.max(0, (now - this.lastFrame) / 1000))
    this.lastFrame = now
    this.update(dt)
    this.draw()
    requestAnimationFrame((t) => this.frame(t))
  }

  /* ---------------- rendering ---------------- */

  private draw(): void {
    const ctx = this.ctx
    ctx.clearRect(0, 0, W, H)
    this.drawField()
    this.drawEntities()
    this.drawBays()
    this.drawParticles()
    this.drawPlayer()
    this.drawVignette()
  }

  private drawField(): void {
    const ctx = this.ctx
    ctx.fillStyle = '#06111a'
    ctx.fillRect(0, 0, W, H)

    for (let row = 0; row < ROWS; row++) {
      const y = rowY(row) - ROW_H / 2
      if (row === 0 || row === 6) {
        const grad = ctx.createLinearGradient(0, y, 0, y + ROW_H)
        grad.addColorStop(0, row === 0 ? '#1d5a41' : '#1f6648')
        grad.addColorStop(1, '#12402f')
        ctx.fillStyle = grad
        ctx.fillRect(0, y, W, ROW_H)
        ctx.fillStyle = 'rgba(129, 230, 170, 0.13)'
        for (let x = 12; x < W; x += 38) {
          const dy = ((x * 7 + row * 31) % 23) - 11
          ctx.fillRect(x, y + ROW_H / 2 + dy, 4, 2)
        }
      } else if (row === ROWS - 1) {
        ctx.fillStyle = '#0d3529'
        ctx.fillRect(0, y, W, ROW_H)
        ctx.fillStyle = '#164c35'
        for (let x = 0; x < W; x += 24) {
          ctx.beginPath()
          ctx.arc(x + 8, y + 9 + ((x / 24) % 2) * 5, 7, 0, Math.PI * 2)
          ctx.fill()
        }
      } else if (ROAD_ROWS.includes(row)) {
        const grad = ctx.createLinearGradient(0, y, 0, y + ROW_H)
        grad.addColorStop(0, '#1b2430')
        grad.addColorStop(0.5, '#253140')
        grad.addColorStop(1, '#18222d')
        ctx.fillStyle = grad
        ctx.fillRect(0, y, W, ROW_H)
        ctx.strokeStyle = 'rgba(226, 240, 245, 0.22)'
        ctx.lineWidth = 2
        ctx.setLineDash([26, 25])
        ctx.beginPath()
        ctx.moveTo(0, y + ROW_H / 2)
        ctx.lineTo(W, y + ROW_H / 2)
        ctx.stroke()
        ctx.setLineDash([])
      } else {
        const grad = ctx.createLinearGradient(0, y, 0, y + ROW_H)
        grad.addColorStop(0, '#0a3d58')
        grad.addColorStop(0.5, '#0b5375')
        grad.addColorStop(1, '#08384f')
        ctx.fillStyle = grad
        ctx.fillRect(0, y, W, ROW_H)
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.16)'
        ctx.lineWidth = 2
        for (let x = -40; x < W + 40; x += 64) {
          const shift = (this.elapsed * (row % 2 ? 22 : -18) + x * 0.3) % 64
          ctx.beginPath()
          ctx.moveTo(x + shift, y + ROW_H * 0.34)
          ctx.quadraticCurveTo(x + 16 + shift, y + ROW_H * 0.24, x + 32 + shift, y + ROW_H * 0.34)
          ctx.stroke()
          ctx.beginPath()
          ctx.moveTo(x + shift + 12, y + ROW_H * 0.7)
          ctx.quadraticCurveTo(x + 28 + shift, y + ROW_H * 0.6, x + 44 + shift, y + ROW_H * 0.7)
          ctx.stroke()
        }
      }
      ctx.fillStyle = 'rgba(0, 0, 0, 0.25)'
      ctx.fillRect(0, y + ROW_H - 2, W, 2)
    }

    // Board edge markers: readable boundaries at the left/right.
    ctx.fillStyle = 'rgba(255,255,255,0.06)'
    ctx.fillRect(0, FIELD_TOP, 3, FIELD_BOTTOM - FIELD_TOP)
    ctx.fillRect(W - 3, FIELD_TOP, 3, FIELD_BOTTOM - FIELD_TOP)
  }

  private drawEntities(): void {
    for (const lane of this.lanes) {
      for (const e of lane.entities) {
        const x = screenX(e.x)
        if (x > W + 40 || x + e.len < -40) continue
        const y = rowY(lane.row)
        if (lane.kind === 'river') {
          if (e.kind === 'log') this.drawLog(x, y, e)
          else this.drawTurtle(x, y, e, lane.dir)
        } else {
          this.drawVehicle(x, y, e, lane.dir)
        }
      }
    }
  }

  private drawVehicle(x: number, y: number, e: Entity, dir: 1 | -1): void {
    const ctx = this.ctx
    const h = e.kind === 'truck' ? ROW_H * 0.76 : ROW_H * 0.66
    const top = y - h / 2
    ctx.save()
    ctx.fillStyle = 'rgba(0,0,0,0.32)'
    roundedRect(ctx, x + 3, top + h * 0.68, e.len, h * 0.4, 8)
    ctx.fill()

    const grad = ctx.createLinearGradient(0, top, 0, top + h)
    grad.addColorStop(0, '#ffffff55')
    grad.addColorStop(0.22, e.color)
    grad.addColorStop(1, '#00000055')
    ctx.fillStyle = grad
    roundedRect(ctx, x, top, e.len, h, 8)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255,255,255,0.3)'
    ctx.lineWidth = 1.4
    ctx.stroke()

    const cabW = e.kind === 'truck' ? e.len * 0.27 : e.len * 0.43
    const cabX = dir === 1 ? x + e.len - cabW - 5 : x + 5
    ctx.fillStyle = '#bde9f5'
    roundedRect(ctx, cabX, top + h * 0.18, cabW, h * 0.48, 5)
    ctx.fill()
    ctx.fillStyle = 'rgba(20,50,70,0.7)'
    roundedRect(ctx, cabX + 3, top + h * 0.23, cabW - 6, h * 0.34, 3)
    ctx.fill()

    if (e.kind === 'truck') {
      const boxX = dir === 1 ? x + 5 : x + cabW + 9
      ctx.fillStyle = 'rgba(255,255,255,0.17)'
      roundedRect(ctx, boxX + 4, top + h * 0.16, e.len * 0.6, h * 0.12, 3)
      ctx.fill()
      ctx.fillStyle = 'rgba(0,0,0,0.18)'
      ctx.fillRect(boxX + 5, top + h * 0.46, e.len * 0.58, 2)
      ctx.fillRect(boxX + 5, top + h * 0.66, e.len * 0.58, 2)
    }

    ctx.fillStyle = '#fff7c2'
    const lampX = dir === 1 ? x + e.len - 6 : x + 1
    ctx.fillRect(lampX, top + h * 0.22, 6, h * 0.14)
    ctx.fillRect(lampX, top + h * 0.64, 6, h * 0.14)
    ctx.fillStyle = '#0b1118'
    for (let i = 0; i < 2; i++) {
      const wx = x + e.len * (i === 0 ? 0.22 : 0.72)
      ctx.beginPath()
      ctx.ellipse(wx, top + h - 1, e.len * 0.09, 4, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  private drawLog(x: number, y: number, e: Entity): void {
    const ctx = this.ctx
    const h = ROW_H * 0.66
    const top = y - h / 2
    ctx.save()
    ctx.fillStyle = 'rgba(0,0,0,0.25)'
    roundedRect(ctx, x + 3, top + h * 0.7, e.len, h * 0.4, 14)
    ctx.fill()
    const grad = ctx.createLinearGradient(0, top, 0, top + h)
    grad.addColorStop(0, '#d08a52')
    grad.addColorStop(0.3, e.color)
    grad.addColorStop(1, '#5a2d15')
    ctx.fillStyle = grad
    roundedRect(ctx, x, top, e.len, h, h / 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(55,24,9,0.45)'
    ctx.lineWidth = 2
    for (let i = 1; i <= 3; i++) {
      const bx = x + (e.len * i) / 4
      ctx.beginPath()
      ctx.moveTo(bx, top + 5)
      ctx.quadraticCurveTo(bx + 8, y, bx, top + h - 5)
      ctx.stroke()
    }
    ctx.strokeStyle = 'rgba(255,220,170,0.5)'
    ctx.beginPath()
    ctx.moveTo(x + 14, top + h * 0.28)
    ctx.lineTo(x + e.len - 14, top + h * 0.28)
    ctx.stroke()
    ctx.fillStyle = '#c98a54'
    ctx.beginPath()
    ctx.ellipse(x + 8, y, 7, h * 0.36, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#7a3d1f'
    ctx.beginPath()
    ctx.ellipse(x + 8, y, 3.5, h * 0.21, 0, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  private drawTurtle(x: number, y: number, e: Entity, dir: 1 | -1): void {
    const ctx = this.ctx
    const h = ROW_H * 0.7
    ctx.save()
    const headX = dir === 1 ? x + e.len - 8 : x + 8
    ctx.fillStyle = '#86efac'
    ctx.beginPath()
    ctx.ellipse(headX, y + 2, 10, 7, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#14532d'
    ctx.beginPath()
    ctx.arc(headX + dir * 4, y, 2, 0, Math.PI * 2)
    ctx.fill()

    const grad = ctx.createLinearGradient(0, y - h / 2, 0, y + h / 2)
    grad.addColorStop(0, '#bbf7d0')
    grad.addColorStop(0.4, e.color)
    grad.addColorStop(1, '#166534')
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.ellipse(x + e.len / 2, y, e.len / 2, h / 2, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(6,50,24,0.7)'
    ctx.lineWidth = 2
    for (let i = -1; i <= 1; i++) {
      const sx = x + e.len / 2 + i * e.len * 0.22
      ctx.beginPath()
      ctx.moveTo(sx, y - h * 0.34)
      ctx.lineTo(sx, y + h * 0.34)
      ctx.stroke()
    }
    ctx.strokeStyle = 'rgba(220,255,230,0.45)'
    ctx.beginPath()
    ctx.ellipse(x + e.len / 2, y, e.len * 0.4, h * 0.32, 0, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  private drawBays(): void {
    const ctx = this.ctx
    const y = rowY(ROWS - 1)
    BAYS.forEach((col, i) => {
      const cx = (col + 0.5) * CELL
      const w = CELL * 0.82
      const h = ROW_H * 0.78
      const filled = this.bays[i]
      ctx.save()
      if (filled) {
        ctx.shadowColor = '#4ff0c1'
        ctx.shadowBlur = 18
      }
      const grad = ctx.createLinearGradient(cx - w / 2, y - h / 2, cx + w / 2, y + h / 2)
      grad.addColorStop(0, filled ? '#9effdf' : '#194b3a')
      grad.addColorStop(1, filled ? '#16a37d' : '#0a2a22')
      ctx.fillStyle = grad
      roundedRect(ctx, cx - w / 2, y - h / 2, w, h, 9)
      ctx.fill()
      ctx.restore()
      ctx.strokeStyle = filled ? '#d8fff3' : 'rgba(134, 239, 172, 0.5)'
      ctx.lineWidth = 2
      roundedRect(ctx, cx - w / 2, y - h / 2, w, h, 9)
      ctx.stroke()
      ctx.fillStyle = filled ? '#064e3b' : 'rgba(190, 242, 220, 0.55)'
      ctx.font = 'bold 16px ui-monospace, monospace'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(filled ? '✓' : String(i + 1), cx, y + 1)

      if (this.flyBay === i && !filled) {
        const fx = cx + Math.sin(this.elapsed * 3 + i) * 7
        const fy = y - h * 0.62 + Math.cos(this.elapsed * 5 + i) * 3
        ctx.fillStyle = '#fde68a'
        ctx.shadowColor = '#fbbf24'
        ctx.shadowBlur = 12
        ctx.beginPath()
        ctx.ellipse(fx, fy, 4, 6, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#fffbeb'
        ctx.beginPath()
        ctx.ellipse(fx - 4, fy - 2, 4, 3, -0.5, 0, Math.PI * 2)
        ctx.ellipse(fx + 4, fy - 2, 4, 3, 0.5, 0, Math.PI * 2)
        ctx.fill()
        ctx.shadowBlur = 0
      }
    })
  }

  private drawParticles(): void {
    const ctx = this.ctx
    for (const p of this.particles) {
      ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1)
      ctx.fillStyle = p.color
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }

  private drawPlayer(): void {
    if (this.phase === 'death' && (this.deathKind === 'splash' || this.deathKind === 'timeout')) return
    const ctx = this.ctx
    const p = this.player
    let x = p.x
    let y = rowY(p.row)
    let stretch = 1
    let lift = 0
    if (p.hop) {
      const t = clamp(p.hop.t, 0, 1)
      x = p.hop.fromX + (p.hop.toX - p.hop.fromX) * t
      y = rowY(p.hop.fromRow + (p.hop.toRow - p.hop.fromRow) * t)
      lift = Math.sin(Math.PI * t) * 30
      stretch = 1 + Math.sin(Math.PI * t) * 0.2
    }
    const squashed = this.phase === 'death'
    const sx = squashed ? 1.35 : 1 / Math.sqrt(stretch)
    const sy = squashed ? 0.45 : stretch

    ctx.save()
    ctx.fillStyle = 'rgba(0,0,0,0.3)'
    ctx.beginPath()
    ctx.ellipse(x, rowY(p.row) + 14, 18, 6, 0, 0, Math.PI * 2)
    ctx.fill()

    ctx.translate(x, y - lift)
    ctx.scale(sx, sy)
    if (this.invuln > 0 && Math.floor(this.elapsed * 12) % 2 === 0) ctx.globalAlpha = 0.45

    // Ears — two little leaf shapes, original silhouette.
    ctx.fillStyle = '#2dd4bf'
    ctx.beginPath()
    ctx.ellipse(-12, -19, 6, 11, -0.35, 0, Math.PI * 2)
    ctx.ellipse(12, -19, 6, 11, 0.35, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#fbbf24'
    ctx.beginPath()
    ctx.ellipse(-12, -19, 2.5, 5, -0.35, 0, Math.PI * 2)
    ctx.ellipse(12, -19, 2.5, 5, 0.35, 0, Math.PI * 2)
    ctx.fill()

    const grad = ctx.createLinearGradient(0, -17, 0, 17)
    grad.addColorStop(0, '#b8fff0')
    grad.addColorStop(0.45, '#4ff0c1')
    grad.addColorStop(1, '#0b9b7a')
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.ellipse(0, 0, 18, 16, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#064e3b'
    ctx.lineWidth = 2
    ctx.stroke()

    // Face
    ctx.fillStyle = '#f8fffd'
    ctx.beginPath()
    ctx.ellipse(-7, -3, 5, 6, 0, 0, Math.PI * 2)
    ctx.ellipse(7, -3, 5, 6, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#062b24'
    ctx.beginPath()
    ctx.arc(-6, -2, 2.4, 0, Math.PI * 2)
    ctx.arc(6, -2, 2.4, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#064e3b'
    ctx.lineWidth = 1.8
    ctx.beginPath()
    ctx.arc(0, 4, 5, 0.2, Math.PI - 0.2)
    ctx.stroke()

    // Scarf — the sign-off detail.
    ctx.fillStyle = '#fb7185'
    roundedRect(ctx, -13, 9, 26, 5, 2.5)
    ctx.fill()
    ctx.fillStyle = '#e11d48'
    ctx.beginPath()
    ctx.moveTo(7, 11)
    ctx.lineTo(16, 19)
    ctx.lineTo(9, 16)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }

  private drawVignette(): void {
    const ctx = this.ctx
    const grad = ctx.createRadialGradient(W / 2, H / 2, H * 0.32, W / 2, H / 2, H * 0.85)
    grad.addColorStop(0, 'rgba(0,0,0,0)')
    grad.addColorStop(1, 'rgba(0,0,0,0.35)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, W, H)
  }

  private exposeDebug(): void {
    Object.assign(window, {
      __CROSSING_DEBUG__: {
        start: (): void => this.startGame(),
        snapshot: () => ({ phase: this.phase, score: this.score, lives: this.lives, row: this.player.row, x: Math.round(this.player.x), bays: this.bays.slice() }),
        river: (row = 8): void => {
          if (this.phase !== 'playing') this.startGame()
          const lane = this.laneAt(RIVER_ROWS.includes(row) ? row : 8)
          if (!lane) return
          this.phase = 'playing'
          this.paused = false
          const e = lane.entities[2 % lane.entities.length]
          this.player.row = lane.row
          this.player.x = screenX(e.x) + e.len / 2
          this.player.hop = null
          this.invuln = 2
          this.bestRow = lane.row
          this.score += 10 * lane.row
          $<HTMLElement>('screen-pause').classList.add('hidden')
          this.updateHud()
        },
      },
    })
  }
}

new Game()
