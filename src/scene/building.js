import * as T from 'three'
import { roomBounds } from '../../shared/planning/decision.js'
import { assembly } from './furniture.js'
import { wallRuns } from './model.js'

export function canvasMap(canvas) {
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.generateMipmaps = false
  map.minFilter = T.LinearFilter
  return map
}

export function surface(w, d, material, y = 0) {
  const mesh = new T.Mesh(new T.PlaneGeometry(w, d), material)
  mesh.rotation.x = -Math.PI / 2
  mesh.position.set(w / 2, y, d / 2)
  return mesh
}

function flooring(plan) {
  const { width, height } = plan
  const scale = Math.min(0.16, 2048 / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(scale * width)
  canvas.height = Math.ceil(scale * height)
  const ctx = canvas.getContext('2d')
  ctx.scale(canvas.width / width, canvas.height / height)
  function tiles(l, t, r, b, wood = false, bath = false) {
    const dx = wood ? 1550 : bath ? 278 : 570,
      dy = wood ? 195 : dx
    ctx.save()
    ctx.beginPath()
    ctx.rect(l, t, r - l, b - t)
    ctx.clip()
    ctx.fillStyle = wood ? '#caa982' : bath ? '#edf1f0' : '#d4ccbe'
    ctx.fillRect(l, t, r - l, b - t)
    let row = 0
    for (let y = t; y < b; y += dy, row++) {
      for (let x = l - (wood ? (row % 3) * 490 : 0); x < r; x += dx) {
        ctx.fillStyle = wood
          ? ['#e5bf93', '#edcda3', '#e5c39d', '#e9c9a0'][(row + Math.floor((x - l + dx) / dx) * 3) % 4]
          : bath
            ? '#afcdd1'
            : '#ece4d7'
        ctx.fillRect(x, y, dx - 8, dy - 8)
        if (wood) {
          ctx.fillStyle = 'rgba(155,92,40,.065)'
          for (let j = 1; j <= 5; j++) ctx.fillRect(x + 80 * j, y + 27 * j, dx - 100 * j, 6)
        }
      }
    }
    ctx.restore()
  }
  tiles(0, 0, width, height)
  for (const room of plan.rooms) {
    const bath = /卫|浴|bath|toilet/i.test(room.name)
    if (bath || /卧|书房|儿童房|老人房|bedroom|study/i.test(room.name))
      tiles(...roomBounds(plan, room), !bath, bath)
  }
  // Soft occlusion at wall junctions, independent of camera and lighting.
  ctx.shadowColor = '#39280e66'
  ctx.shadowBlur = scale * 190
  ctx.fillStyle = '#69594b'
  for (const wall of plan.walls) {
    ctx.beginPath()
    for (const [x, y] of wall) ctx.lineTo(x, y)
    ctx.fill()
  }
  return canvasMap(canvas)
}

export function buildShell(plan, sample) {
  const { width: w, height: d } = plan
  const root = new T.Group()
  const floor = surface(w, d, new T.MeshStandardMaterial({ map: flooring(plan) }))
  floor.receiveShadow = true
  root.add(floor)
  const outer = Math.max(
    ...wallRuns(plan)
      .filter((r) => r.edge)
      .map((r) => r.thickness),
    100,
  )
  const slab = new T.Mesh(
    new T.BoxGeometry(w + outer, 236, d + outer),
    new T.MeshStandardMaterial({ color: 0xcdbfae }),
  )
  slab.position.set(w / 2, -122, d / 2)
  slab.castShadow = true
  root.add(slab)
  const walls = []
  const groups = new Map()
  for (const run of wallRuns(plan)) {
    const { axis, vertical, edge, mid, length, thickness, window } = run
    const id = edge ? (vertical ? 'v' : 'h') + edge : 'inside'
    if (!groups.has(id)) groups.set(id, { ...assembly(), edge, vertical })
    const { box } = groups.get(id)
    const h = edge ? 1250 : 895
    const segment = (along, z, len, depth, height, color) => {
      const [x, y, a, b] = vertical ? [axis, mid + along, depth, len] : [mid + along, axis, len, depth]
      box(x, y, z, a, b, height, color)
    }
    if (window) {
      segment(0, 0, length, thickness, 560, 0xeee3d0)
      segment(0, 554, length, thickness + 50, 48, 0xfdf5e4)
      segment(0, 602, length, 24, h - 602, 0xa1c5cf)
      for (const i of [-1, 0, 1]) segment((i * (length - 43)) / 2, 602, 43, 78, h - 602, 0x7d776d)
      segment(0, h, length, 85, 49, 0xf8eedb)
    } else {
      segment(0, 0, length, thickness, h, 0xf9f1e2)
      segment(0, h, length, thickness, 27, edge ? 0x675f59 : 0xc4b7a7)
      segment(0, 0, length, thickness + 28, 91, 0xe7d0b3)
    }
  }
  for (const { finish, edge, vertical } of groups.values()) {
    const mesh = new T.Mesh(finish(), new T.MeshStandardMaterial({ vertexColors: true }))
    mesh.castShadow = mesh.receiveShadow = true
    root.add(mesh)
    const rim = new T.LineSegments(
      new T.EdgesGeometry(mesh.geometry),
      new T.LineBasicMaterial({ color: 0x97ecff, transparent: true, opacity: 0, depthWrite: false }),
    )
    rim.renderOrder = 3
    mesh.add(rim)
    walls.push({ mesh, edge, vertical, rim })
  }
  if (sample) {
    const { box, finish } = assembly()
    box(11375, 4150, 10, 950, 50, 970, 0xd5ad7f, 12)
    const door = new T.Mesh(finish(), new T.MeshStandardMaterial({ vertexColors: true }))
    door.castShadow = true
    root.add(door)
  }
  return { root, floor, slab, walls }
}

export function doorMesh({ x, y, length, sign, angle }) {
  const { box, finish } = assembly()
  box(length / 2, 0, 0, length, 50, 850, angle < 90 ? 0xe08560 : 0xe4bc8f, 10)
  box(length - 91, 0, 490, 72, 108, 40, 0x81593e, 14)
  const mesh = new T.Mesh(finish(), new T.MeshStandardMaterial({ vertexColors: true }))
  mesh.position.set(x, 4, y)
  mesh.rotation.y = (-sign * angle * Math.PI) / 180
  mesh.castShadow = true
  return mesh
}
