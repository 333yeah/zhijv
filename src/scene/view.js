import * as T from 'three'
import { buildShell, doorMesh } from './building.js'
import { furniture, scaleFor } from './furniture.js'
import { playback } from './playback.js'
import { compare } from './model.js'
import { STEP, traffic } from '../../shared/simulation/simulation.js'

const clamp = T.MathUtils.clamp,
  mix = T.MathUtils.lerp
const ease = (t) => T.MathUtils.smoothstep(t, 0, 1)
const rad = Math.PI / 180
function dispose(node) {
  node.traverse((m) => {
    m.geometry?.dispose()
    m.material?.map?.dispose()
    m.material?.dispose()
  })
}

export function createView(canvas, plan, sample, report) {
  const { width: w, height: d } = plan
  const extent = Math.max(w, d)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 10, 110000)
  const sky = new T.HemisphereLight(0xfff8ed, 0xd1bcb0, 2.06)
  const sun = new T.DirectionalLight(0xfff2dd, 1.49)
  sun.target.position.set(w / 2, 0, d / 2)
  sun.position.set(w / 2 - 5400, 14300, d / 2 + 3150)
  sun.castShadow = true
  const range = extent * 0.86 + 1400
  Object.assign(sun.shadow.camera, {
    left: -range,
    right: range,
    top: range,
    bottom: -range,
    near: 100,
    far: 42000,
  })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.bias = -0.00028
  sun.shadow.normalBias = 9
  sun.shadow.radius = 7
  const shell = buildShell(plan, sample)
  const flow = playback(plan),
    pieces = new T.Group(),
    doors = new T.Group()
  const ground = new T.Mesh(
    new T.PlaneGeometry(extent * 5, extent * 5),
    new T.ShadowMaterial({ opacity: 0.16 }),
  )
  ground.rotation.x = -Math.PI / 2
  ground.position.set(w / 2, -247, d / 2)
  ground.receiveShadow = true
  scene.add(sky, sun, sun.target, ground, shell.root, flow.root, pieces, doors)
  const models = new Map()
  const nightMix = { value: 0 }
  // Retain the lightness of each material while muting wood and fabric in
  // analysis mode. A single shared uniform avoids rebuilding the meshes.
  function twinMaterial(shader) {
    shader.uniforms.nightMix = nightMix
    shader.fragmentShader =
      'uniform float nightMix;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
       float tone=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
       diffuseColor.rgb=mix(diffuseColor.rgb,vec3(tone)*vec3(.79,.97,1.13),nightMix*.92);`,
      )
  }
  let meshes = [],
    data,
    story,
    storyTime = 0,
    storyPath,
    drag,
    frame,
    last = 0,
    dirty = true,
    disposed = false
  let azimuth = 0,
    pitch = 56,
    zoom = 1,
    panX = 0,
    panY = 0,
    wide = 1,
    tall = 1
  let intro = reduced ? 1 : 0,
    night = 0,
    lastPhase = ''
  function reset() {
    azimuth = 0
    pitch = 56
    panX = panY = 0
    zoom = 1
    dirty = true
    invalidate()
  }
  function setZoom(factor) {
    zoom = clamp(zoom * factor, 0.52, 4)
    invalidate()
  }
  function buildPieces() {
    for (const m of meshes) m.material.dispose()
    meshes = []
    pieces.clear()
    const all = data.model.pieces.concat(story?.removed || [])
    if (sample)
      all.push({ id: null, key: 'kitchen', w: 2400, d: 600, x: 6450, y: 8550, angle: 0, fixed: true })
    for (const p of all) {
      if (!models.has(p.key)) models.set(p.key, furniture(p.key))
      const mesh = new T.Mesh(models.get(p.key), new T.MeshStandardMaterial({ vertexColors: true }))
      mesh.material.onBeforeCompile = twinMaterial
      mesh.castShadow = mesh.receiveShadow = true
      mesh.userData = {
        p,
        scale: scaleFor(p),
        old: story?.original.get(p.id),
        removed: story?.removed.includes(p),
      }
      meshes.push(mesh)
      pieces.add(mesh)
    }
    dispose(doors)
    doors.clear()
    data.model.doors.forEach((door) => doors.add(doorMesh(door)))
    dirty = true
  }
  function startStory() {
    storyTime = reduced ? 6000 : 0
    storyPath = null
    lastPhase = null
    reset()
  }
  function update(next) {
    const prev = data
    data = next
    if (drag && (prev?.placing !== data.placing || prev?.editable !== data.editable)) cancel()
    if (next.model !== prev?.model || next.review !== prev?.review) {
      cancel()
      const r = next.review
      story = r ? compare(r.before, next.model, r.oldResult, r.result) : null
      if (story) startStory()
      else if (prev?.review) reset()
      buildPieces()
    }
    invalidate()
  }
  function resize() {
    wide = canvas.clientWidth
    tall = canvas.clientHeight
    if (wide && tall) renderer.setSize(wide, tall, false)
    invalidate()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  const light = new T.Color(),
    dark = new T.Color()
  const tint = (object, a, b) => object.copy(light.set(a)).lerp(dark.set(b), night)
  function styleScene() {
    tint(sky.color, 0xfff8ef, 0xbadbff)
    tint(sun.color, 0xfff3e0, 0xaddefa)
    tint(shell.floor.material.color, 0xffffff, 0x304b60)
    tint(shell.slab.material.color, 0xcdbfae, 0x274a63)
    for (const { mesh, rim } of shell.walls) {
      rim.visible = night > 0
      rim.material.opacity = night * 0.47
      const mat = mesh.material
      tint(mat.color, 0xffffff, 0x7ab7da)
      mat.emissive.set(0x275c76).multiplyScalar(night)
      mat.opacity = 1 - 0.61 * night
      if (mat.transparent !== night > 0) {
        mat.transparent = night > 0
        mat.depthWrite = !mat.transparent
        mat.needsUpdate = true
      }
      mesh.renderOrder = 2
    }
    for (const m of doors.children) tint(m.material.color, 0xffffff, 0x82afca)
    ground.material.opacity = 0.085 * (1 - night)
  }
  function render(now) {
    frame = 0
    if (!data || !wide || !tall || disposed) return
    const dt = Math.min(200, last ? now - last : 16)
    last = now
    if (story) storyTime += dt
    const animateStory = story && storyTime < 5700
    const move = story ? ease((storyTime - 1600) / 1350) : 1
    const stage = story ? (storyTime < 1600 ? '调整前' : move < 1 ? '调整中' : '调整后') : ''
    if (stage !== lastPhase) {
      report(stage, story?.label)
      lastPhase = stage
    }
    // The clock affects illumination only, never heat values or route timing.
    const hour = data.frame?.hour
    const daylight = hour == null ? 0 : ease((hour - 5) / 3) * (1 - ease((hour - 17) / 3))
    sun.intensity = 1.49 + daylight * 0.85
    sky.intensity = 2.06 + daylight * 0.45
    const targetNight = data.result || data.frame ? 1 : 0
    const nextNight = reduced ? targetNight : night + clamp(targetNight - night, -dt / 650, dt / 650)
    if (nextNight !== night || intro < 1) dirty = true
    night = nextNight
    nightMix.value = night
    intro = Math.min(1, intro + dt / 800)
    const lift = ease(intro)
    const angle = azimuth * rad,
      elev = mix(89.9, pitch, lift) * rad
    const s = Math.sin(angle),
      c = Math.cos(angle)
    const focus = story?.focus
    const emphasis = focus && !reduced ? ease(storyTime / 900) * (1 - ease((storyTime - 2650) / 1150)) : 0
    const cx = mix(w / 2, focus?.x ?? 0, emphasis * 0.65) + panX
    const cy = mix(d / 2, focus?.y ?? 0, emphasis * 0.65) + panY
    camera.position.set(
      cx + 50000 * s * Math.cos(elev),
      470 + 50000 * Math.sin(elev),
      cy + 50000 * c * Math.cos(elev),
    )
    camera.lookAt(cx, 470, cy)
    const innerW = Math.abs(w * c) + Math.abs(d * s) + 540
    const innerH = (Math.abs(w * s) + Math.abs(d * c) + 540) * Math.sin(elev) + 1840 * Math.cos(elev)
    const unit = (Math.max(innerW / wide, innerH / tall) * 1.065) / (zoom * (1 + emphasis * 0.48))
    Object.assign(camera, {
      left: (-wide * unit) / 2,
      right: (wide * unit) / 2,
      top: (tall * unit) / 2,
      bottom: (-tall * unit) / 2,
    })
    camera.updateProjectionMatrix()
    if (dirty) styleScene()
    for (const { mesh, edge, vertical } of shell.walls) {
      const facing = edge * (vertical ? s : c)
      mesh.scale.y = Math.max(0.02, lift * (1 - 0.84 * ease((facing - 0.12) / 0.6)))
    }
    for (const [i, m] of doors.children.entries()) {
      m.scale.y = Math.max(0.02, lift)
      const door = data.model.doors[i],
        old = data.review?.before.doors[i]
      if (old) m.rotation.y = -door.sign * mix(old.angle, door.angle, move) * rad
    }
    for (const mesh of meshes) {
      const { p, old, scale, removed } = mesh.userData
      const moving = drag?.mesh === mesh && drag.moved
      const fraction = story && p.id !== null ? (removed ? 1 - move : !old ? move : 1) : 1
      mesh.visible = fraction > 0.001
      mesh.scale.set(scale[0] * fraction, Math.max(0.01, lift) * fraction, scale[2] * fraction)
      const start = old || p
      mesh.position.set(
        moving ? drag.x : mix(start.x, p.x, move),
        moving ? 65 : 0,
        moving ? drag.y : mix(start.y, p.y, move),
      )
      mesh.rotation.y = -(start.angle + (((p.angle - start.angle + 540) % 360) - 180) * move) * rad
      const marked = story?.changed.has(p.id) || removed
      const color =
        moving && drag.error
          ? 0xb42114
          : moving || p.id === data.selected
            ? 0x095cc9
            : marked
              ? move < 0.5
                ? 0xad4c08
                : 0x14775b
              : 0
      mesh.material.emissive.set(color).multiplyScalar(0.65)
      tint(mesh.material.color, 0xffffff, 0xacc7da)
    }
    let running
    if (story && (!data.result || animateStory)) {
      const before = storyTime < 1600
      const route = before ? story.old : story.route
      if (storyPath?.route !== route)
        storyPath = { route, result: { view: 'routes', routes: route ? [route] : [] } }
      flow.root.visible = before || move === 1
      running = flow.draw(
        {
          result: storyPath?.result,
          progress: before ? Math.min(1, storyTime / 1450) : clamp((storyTime - 2950) / 2600, 0, 1),
        },
        dt,
      )
    } else {
      flow.root.visible = true
      running = flow.draw(data, dt)
    }
    if (dirty || (animateStory && storyTime > 1500 && storyTime < 3100) || drag?.moved)
      renderer.shadowMap.needsUpdate = true
    dirty = false
    renderer.render(scene, camera)
    if (animateStory || running || intro < 1 || night !== targetNight) invalidate()
    else last = 0
  }
  function invalidate() {
    if (!disposed && !frame) frame = requestAnimationFrame(render)
  }

  const ray = new T.Raycaster(),
    plane = new T.Plane(new T.Vector3(0, 1, 0), 0)
  function point(e) {
    const rect = canvas.getBoundingClientRect()
    ray.setFromCamera(
      { x: ((e.clientX - rect.left) / wide) * 2 - 1, y: 1 - ((e.clientY - rect.top) / tall) * 2 },
      camera,
    )
    return ray.ray.intersectPlane(plane, new T.Vector3())
  }
  function down(e) {
    if (!e.isPrimary || e.button > 2 || drag) return
    const origin = point(e)
    if (!origin) return
    const hit = ray.intersectObjects(meshes, false).find((h) => h.object.visible)?.object
    const pan = e.button !== 0 || e.shiftKey
    const mesh = !pan && data.editable && !data.placing && !hit?.userData.p.fixed ? hit : null
    drag = {
      id: e.pointerId,
      cx: e.clientX,
      cy: e.clientY,
      azimuth,
      pitch,
      pan,
      panX,
      panY,
      origin,
      hit,
      mesh,
    }
    canvas.setPointerCapture(e.pointerId)
  }
  function movePointer(e) {
    if (!drag || drag.id !== e.pointerId) return
    const dx = e.clientX - drag.cx,
      dy = e.clientY - drag.cy
    if (!drag.moved && Math.hypot(dx, dy) < 4) return
    drag.moved = true
    if (drag.mesh) {
      const loc = point(e)
      if (!loc) return
      const { p } = drag.mesh.userData
      drag.x = Math.round(p.x + loc.x - drag.origin.x)
      drag.y = Math.round(p.y + loc.z - drag.origin.z)
      drag.error = data.validate(p.id, drag.x, drag.y)
    } else if (drag.pan) {
      const scale = (camera.right * 2) / wide,
        angle = azimuth * rad
      const u = dx * scale,
        v = (dy * scale) / Math.sin(pitch * rad)
      panX = drag.panX - u * Math.cos(angle) - v * Math.sin(angle)
      panY = drag.panY + u * Math.sin(angle) - v * Math.cos(angle)
    } else {
      azimuth = drag.azimuth - dx * 0.34
      pitch = clamp(drag.pitch + dy * 0.28, 22, 88)
    }
    dirty = true
    invalidate()
  }
  function cancel() {
    if (!drag) return
    const id = drag.id
    drag = null
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
    dirty = true
    invalidate()
  }
  function up(e) {
    if (!drag || drag.id !== e.pointerId) return
    movePointer(e)
    const a = drag,
      loc = point(e)
    cancel()
    if (a.mesh && a.moved) data.place(a.mesh.userData.p.id, a.x, a.y)
    else if (!a.moved && !a.pan && loc)
      data.click(a.hit?.userData.p.id || '', Math.round(loc.x), Math.round(loc.z))
  }
  function drop(e) {
    const loc = point(e)
    if (loc) data.drop(e, Math.round(loc.x), Math.round(loc.z))
  }
  function probe(e) {
    const r = data?.frame?.heat || data?.result
    if (!r || r.view !== 'heat' || drag || (!data.frame && data.progress < 1)) return null
    const p = point(e)
    if (!p || p.x < 0 || p.x > w || p.z < 0 || p.z > d) return null
    const i = Math.round(p.z / STEP) * r.grid.cols + Math.round(p.x / STEP)
    return r.grid[i] > 1 ? Math.round(traffic(r).field[i] * 10) / 10 : null
  }
  function destroy() {
    disposed = true
    observer.disconnect()
    cancelAnimationFrame(frame)
    dispose(scene)
    for (const geo of models.values()) geo.dispose()
    sun.shadow.dispose()
    renderer.dispose()
  }
  return { update, down, movePointer, up, drop, cancel, probe, reset, setZoom, destroy, startStory }
}
