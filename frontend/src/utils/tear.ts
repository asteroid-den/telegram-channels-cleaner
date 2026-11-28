/** One stub to tear off: its element and where it hangs (the bottom of its card, in the stack's coordinates). */
export interface Stub {
  el: HTMLElement
  /** how far down from the card's top the stub starts */
  top: number
}

const TEAR = 280 // ms for the tear to run along the perforation
const FALL = 420 // ms of falling before it is gone
const GAP = 35 // ms between one stub and the next
const G = 3600 // px/s², a fall that reads in under half a second
const RAD = Math.PI / 180
// each its own swing while tearing (degrees) and a little sideways push (px/s)
const LOOKS = [
  [9, 20],
  [7, -30],
  [11, 40],
  [8, -45],
  [10, 10],
] as const

export const TEAR_MS = (n: number) => GAP * Math.max(0, n - 1) + TEAR + FALL

/**
 * Tears the stubs off, one after another: the tear runs along the perforation from left to right while the loose
 * part hinges down at the tear's front; once it reaches the right edge the stub is free and falls, spinning on as the
 * swing left it. `released(i)` is called as each one comes free.
 */
export function tear(stubs: Stub[], width: number, released: (i: number) => void): Promise<void> {
  const state = stubs.map((s, i) => {
    const [deg, push] = LOOKS[i % LOOKS.length]!
    return { ...s, h: s.el.offsetHeight, max: deg * RAD, push, free: false }
  })
  const total = TEAR_MS(stubs.length)
  const start = performance.now()

  return new Promise((resolve) => {
    function frame(now: number) {
      const t = Math.min(now - start, total)
      state.forEach((s, i) => {
        const tt = t - i * GAP
        let pose = ''
        if (tt <= 0) pose = ''
        else if (tt < TEAR) {
          // the tear speeds up as it goes; the hanging part swings down about the tear's front
          const e = (tt / TEAR) ** 1.4
          const front = e * width
          const angle = s.max * e ** 2
          pose = `translate(${front}px,0) rotate(${-angle}rad) translate(${-front}px,0)`
        } else {
          if (!s.free) {
            s.free = true
            released(i)
          }
          // free: its centre keeps the speed the swing gave it about the top right corner, gravity on top
          const ft = (tt - TEAR) / 1000
          const spin = (2.8 * s.max) / (TEAR / 1000) // dθ/dt at release: θ = max·(t/T)^2.8
          const cx = width / 2
          const cy = s.h / 2
          const cos = Math.cos(-s.max)
          const sin = Math.sin(-s.max)
          const rx = (cx - width) * cos - cy * sin
          const ry = (cx - width) * sin + cy * cos
          const vx = spin * ry + s.push
          const vy = -spin * rx
          const px = width + rx + vx * ft
          const py = ry + vy * ft + (G * ft * ft) / 2
          const angle = s.max + (spin * (1 - Math.exp(-2 * ft))) / 2 // the air slows the spin a little
          pose = `translate(${px}px,${py}px) rotate(${-angle}rad) translate(${-cx}px,${-cy}px)`
          s.el.style.opacity = String(Math.max(0, Math.min(1, (1 - (tt - TEAR) / FALL) * 2.2)))
        }
        s.el.style.transform = `translateY(${s.top}px) ${pose}`
      })
      if (t < total) requestAnimationFrame(frame)
      else resolve()
    }
    requestAnimationFrame(frame)
  })
}
