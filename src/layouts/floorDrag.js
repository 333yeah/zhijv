import { onUnmounted, watch } from 'vue'
import { catalog } from '../../shared/layouts/layout.js'
import { moveInPlan } from '../../shared/layouts/external.js'
import { placeRectangle } from '../../shared/layouts/customPlan.js'
import { envelope } from '../../shared/layouts/geometry.js'

// Paint a detached copy. Only release changes the reactive plan, undo stack or simulation.
export function useFloorDrag({
  canvas,
  preview,
  original,
  angle,
  asset,
  busy,
  trial,
  simulating,
  commit,
  error,
}) {
  let drag,
    frame,
    ignoreClick = false
  function cancel() {
    if (!drag) return
    cancelAnimationFrame(frame)
    frame = 0
    const { target, id, source } = drag
    drag = null
    source?.classList.remove('origin')
    preview.value?.replaceChildren()
    canvas.value?.classList.remove('moving')
    if (target.hasPointerCapture(id)) target.releasePointerCapture(id)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', finish)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('blur', cancel)
    window.removeEventListener('keydown', escape)
    target.removeEventListener('lostpointercapture', cancel)
  }
  const escape = (e) => {
    if (e.key === 'Escape') cancel()
  }
  function start(e, f, key) {
    if (
      !e.isPrimary ||
      e.button !== 0 ||
      drag ||
      busy.value ||
      trial.value ||
      simulating.value ||
      f?.fixed ||
      (f && asset.value)
    )
      return
    const target = e.currentTarget
    const matrix = canvas.value.getScreenCTM().inverse()
    const origin = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix)
    const d = { target, id: e.pointerId, matrix, origin, start: e, f, key }
    if (f) {
      d.source = target
      const [l, t, r, b] = envelope(f.parts)
      d.x = (l + r) / 2
      d.y = (t + b) / 2
      d.ghost = target.cloneNode(true)
    } else {
      const [name, , w, h] = catalog[key]
      const a = key === asset.value ? angle.value : 0
      d.size = { name, width: a % 180 ? h : w, depth: a % 180 ? w : h, angle: a }
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g')
      g.setAttribute('transform', 'rotate(' + a + ')')
      g.append(target.querySelector('svg g').cloneNode(true))
      d.ghost = document.createElementNS(g.namespaceURI, 'g')
      d.ghost.setAttribute('class', key)
      d.ghost.append(g)
    }
    drag = d
    target.setPointerCapture(d.id)
    target.addEventListener('lostpointercapture', cancel)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', cancel)
    window.addEventListener('keydown', escape)
  }
  function move(e) {
    if (e.pointerId !== drag?.id) return
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.start.clientX, e.clientY - drag.start.clientY) < 3) return
      drag.moved = true
      drag.source?.classList.add('origin')
      canvas.value.classList.add('moving')
      preview.value.replaceChildren(drag.ghost)
    }
    drag.event = e
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0
        if (drag) paint(drag.event)
      })
  }
  function paint(e) {
    const d = drag
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(d.matrix)
    const dx = Math.round(p.x - (d.f ? d.origin.x : 0)),
      dy = Math.round(p.y - (d.f ? d.origin.y : 0))
    d.ghost.setAttribute('transform', 'translate(' + dx + ' ' + dy + ')')
    try {
      d.next = d.f
        ? moveInPlan(original.value, d.f.id, d.x + dx, d.y + dy)
        : placeRectangle(original.value, { ...d.size, x: dx, y: dy })
      d.problem = ''
    } catch (err) {
      d.next = null
      d.problem = err.message
    }
    preview.value.classList.toggle('invalid', !d.next)
  }
  function finish(e) {
    if (e.pointerId !== drag?.id) return
    const d = drag
    if (d.moved) {
      paint(e)
      ignoreClick = true
      setTimeout(() => {
        ignoreClick = false
      }, 0)
    }
    cancel()
    if (!d.moved) return
    if (d.next) commit(d.next)
    else error.value = d.problem
  }
  function guard(e) {
    if (ignoreClick) {
      e.preventDefault()
      e.stopPropagation()
    }
  }
  watch([simulating, busy, trial, original], cancel)
  onUnmounted(cancel)
  return { start, guard }
}
