import * as T from 'three'
import { HEAT_TRAVEL, STEP, colors } from '../../shared/simulation/simulation.js'
import { crowd } from '../../shared/simulation/crowd.js'
import { rasterRenderer } from '../simulation/flowRaster.js'
import { between } from './model.js'
import { canvasMap, surface } from './building.js'

function person() {
  const root = new T.Group(),
    limbs = []
  const white = new T.MeshStandardMaterial({ color: 0xf4fcff, emissive: 0x526678 })
  const shirt = white.clone()
  function part(x, y, z, r, h, mat = white) {
    const mesh = new T.Mesh(new T.CapsuleGeometry(r, h, 4, 10), mat)
    mesh.position.set(x, y, z)
    root.add(mesh)
    return mesh
  }
  part(0, 1410, 14, 144, 50)
  part(0, 987, 0, 188, 284, shirt).scale.set(1, 0.99, 0.72)
  for (const s of [-1, 1]) {
    const arm = part(s * 218, 1160, 0, 58, 440)
    arm.geometry.translate(0, -220, 0)
    const leg = part(s * 93, 740, 0, 79, 552)
    leg.geometry.translate(0, -367, 0)
    limbs.push({ s, arm, leg })
  }
  const halo = new T.Mesh(new T.RingGeometry(201, 239, 32), new T.MeshBasicMaterial())
  halo.rotation.x = -Math.PI / 2
  halo.position.y = 21
  root.add(halo)
  // A reduced figurine height keeps the corridor visible in a cutaway.
  root.scale.set(0.83, 0.72, 0.83)
  let previous,
    phase = 0
  function pose(xy, color) {
    if (!xy) {
      root.visible = false
      previous = null
      return
    }
    root.visible = true
    const [x, y] = xy
    const dx = x - (previous?.[0] ?? x),
      dy = y - (previous?.[1] ?? y)
    const step = Math.hypot(dx, dy)
    if (step > 0.01) {
      root.rotation.y = Math.atan2(dx, dy)
      phase += (step * Math.PI) / 525
    }
    const swing = step > 0.01 ? Math.sin(phase) * 0.42 : 0
    for (const { arm, leg, s } of limbs) {
      arm.rotation.x = s * swing
      leg.rotation.x = -s * swing
    }
    root.position.set(x, 6, y)
    halo.material.color.set(color)
    shirt.color.set(color).lerp(white.color, 0.42)
    previous = xy
  }
  return { root, pose }
}

export function playback(plan) {
  const root = new T.Group(),
    actors = []
  const canvas = document.createElement('canvas'),
    ctx = canvas.getContext('2d')
  const raster = document.createElement('canvas')
  const texture = canvasMap(canvas)
  const overlay = surface(
    plan.width,
    plan.height,
    new T.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
    10,
  )
  overlay.renderOrder = 1
  root.add(overlay)
  const scale = Math.min(0.115, 1536 / Math.max(plan.width, plan.height))
  canvas.width = Math.ceil(plan.width * scale)
  canvas.height = Math.ceil(plan.height * scale)
  ctx.scale(canvas.width / plan.width, canvas.height / plan.height)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  function stroke(points, t = 1, color = '#6cfaff', width = 40) {
    if (!points?.length || !t) return
    const end = (points.length - 1) * t
    ctx.beginPath()
    ctx.moveTo(...points[0])
    // Ease the grid corners without changing positions used for playback.
    const stride = Math.max(
      1,
      Math.floor(175 / (Math.hypot(points[1]?.[0] - points[0][0], points[1]?.[1] - points[0][1]) || 100)),
    )
    for (let i = stride; i + stride <= end; i += stride) {
      const [x, y] = points[i],
        [u, v] = points[i + stride]
      ctx.quadraticCurveTo(x, y, (x + u) / 2, (y + v) / 2)
    }
    ctx.lineTo(...between(points, end))
    ctx.strokeStyle = color
    ctx.shadowColor = color
    ctx.shadowBlur = 13
    ctx.globalAlpha = 0.2
    ctx.lineWidth = width * 5
    ctx.stroke()
    ctx.globalAlpha = 1
    ctx.lineWidth = width
    ctx.stroke()
    ctx.shadowBlur = 0
    ctx.lineWidth = width * 0.42
    ctx.strokeStyle = '#e2ffff'
    ctx.stroke()
  }
  function problem(route) {
    for (const xy of route.pinch ? [[route.pinch.x, route.pinch.y]] : route.ends || []) {
      if (!xy) continue
      ctx.beginPath()
      ctx.arc(...xy, 140, 0, 2 * Math.PI)
      ctx.fillStyle = '#ff604f'
      ctx.fill()
      ctx.fillStyle = 'white'
      ctx.textAlign = 'center'
      ctx.font = 'bold 224px sans-serif'
      ctx.fillText('×', xy[0], xy[1] + 72)
    }
  }
  let last,
    paint,
    lastT,
    lastFocus,
    lastPaths = [],
    elapsed = 0,
    lastReplay
  function draw({ result, progress = 1, focus = -1, motion, frame, replay }, dt) {
    if (frame) progress = 1
    const r = frame ? frame.heat : result
    const view = r?.view
    const reset = last !== r || lastReplay !== replay || progress < lastT
    if (reset) {
      elapsed = 0
      paint = null
      if (view === 'heat' || view === 'stress') {
        raster.width = r.grid.cols
        raster.height = r.grid.length / r.grid.cols
        paint = rasterRenderer(raster, r, progress < 1)
      }
    }
    const group = view === 'crowd' ? crowd(r) : null
    const paths = frame?.dots.map((p) => p.path) || []
    const routes = r?.routes.filter((_, i) => focus < 0 || focus === i) || []
    overlay.visible = !!r || paths.some(Boolean)
    if (
      reset ||
      lastT !== progress ||
      lastFocus !== focus ||
      paths.length !== lastPaths.length ||
      paths.some((p, i) => p !== lastPaths[i])
    ) {
      ctx.clearRect(0, 0, plan.width, plan.height)
      if (paint) {
        paint(progress)
        ctx.drawImage(raster, -STEP / 2, -STEP / 2, raster.width * STEP, raster.height * STEP)
      }
      if (view === 'quality')
        r.zones.forEach(({ poly, hits }, i) => {
          ctx.globalAlpha = Math.max(0, Math.min(1, progress * 3 - (i * 2) / r.zones.length))
          ctx.beginPath()
          for (const p of poly) ctx.lineTo(...p)
          ctx.closePath()
          ctx.fillStyle = hits.length ? '#ff804cc4' : '#17d3a297'
          ctx.fill()
          ctx.globalAlpha = 1
        })
      if (view === 'routes' || focus >= 0 || view === 'stress')
        for (const route of routes) {
          if (route.reason) problem(route)
          else if (view !== 'stress' || focus >= 0) stroke(route.points, progress)
        }
      group?.walkers.forEach((w, i) => stroke(w.frames, 1, colors[i], 20))
      frame?.dots.forEach((p) => stroke(p.path, 1, p.color))
      texture.needsUpdate = true
    }
    last = r
    lastReplay = replay
    lastT = progress
    lastFocus = focus
    lastPaths = paths
    let count = 0
    function show(xy, color = '#73eeff') {
      if (!actors[count]) {
        const actor = person()
        actors.push(actor)
        root.add(actor.root)
      }
      actors[count++].pose(xy, color)
    }
    if (frame) frame.dots.forEach((p) => show(p.xy, p.color))
    else if (group) {
      const tick = (elapsed / 100) % (Math.round(group.seconds * 10) + 10)
      group.walkers.forEach((w, i) => show(between(w.frames, tick - w.start), colors[i]))
    } else if (view === 'routes' || (view === 'heat' && progress < HEAT_TRAVEL)) {
      for (const route of routes) {
        if (!route.points?.length || route.reason || (view === 'heat' && !route.count)) continue
        const t =
          view === 'heat'
            ? progress / HEAT_TRAVEL
            : progress < 1
              ? progress
              : r.speed
                ? (((elapsed / 1000) * r.speed) / Math.max(0.25, route.meters)) % 1
                : 1
        show(between(route.points, t * (route.points.length - 1)))
      }
    }
    for (let i = count; i < actors.length; i++) actors[i].pose(null)
    if (motion && progress === 1) elapsed += dt
    return motion && count > 0 && (view === 'routes' || view === 'crowd')
  }
  return { root, draw }
}
