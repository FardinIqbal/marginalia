// Apple's scroll deceleration rate, per millisecond.
const DECAY = 0.998

type Velocity = { x: number; y: number }

export function startPan(event: PointerEvent, scroller: HTMLElement) {
  if ((event.pointerType !== "mouse" && event.pointerType !== "pen") || event.button !== 0) return
  event.preventDefault()
  let last = { x: event.clientX, y: event.clientY, t: event.timeStamp }
  let velocity: Velocity = { x: 0, y: 0 }
  document.body.dataset.panning = ""

  const move = (e: PointerEvent) => {
    const dx = e.clientX - last.x
    const dy = e.clientY - last.y
    const dt = Math.max(1, e.timeStamp - last.t)
    scroller.scrollBy({ left: -dx, top: -dy, behavior: "instant" })
    velocity = { x: dx / dt, y: dy / dt }
    last = { x: e.clientX, y: e.clientY, t: e.timeStamp }
  }

  const end = (e: PointerEvent) => {
    window.removeEventListener("pointermove", move)
    window.removeEventListener("pointerup", end)
    window.removeEventListener("pointercancel", end)
    delete document.body.dataset.panning
    const still = e.timeStamp - last.t > 60
    if (e.type === "pointercancel" || still || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return
    glide(scroller, velocity)
  }

  window.addEventListener("pointermove", move)
  window.addEventListener("pointerup", end)
  window.addEventListener("pointercancel", end)
}

function glide(scroller: HTMLElement, start: Velocity) {
  let velocity = start
  let previous = performance.now()
  let frame = 0
  const stop = () => cancelAnimationFrame(frame)
  scroller.addEventListener("wheel", stop, { once: true, passive: true })
  scroller.addEventListener("pointerdown", stop, { once: true })

  const step = (now: number) => {
    const dt = now - previous
    previous = now
    const keep = DECAY ** dt
    velocity = { x: velocity.x * keep, y: velocity.y * keep }
    if (Math.hypot(velocity.x, velocity.y) < 0.02) return
    scroller.scrollBy({ left: -velocity.x * dt, top: -velocity.y * dt, behavior: "instant" })
    frame = requestAnimationFrame(step)
  }
  frame = requestAnimationFrame(step)
}
