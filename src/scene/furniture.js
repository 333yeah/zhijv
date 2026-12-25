import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { objects } from '../../shared/layouts/layout.js'

// Batch the parts of each piece into a single draw call. Coordinates in the
// builders are (plan x, plan y, elevation), with elevation at the bottom.
export function assembly() {
  const parts = []
  function add(shape, color, x, y, z, angle = 0, tilt = 0) {
    const geo = shape.index ? shape.toNonIndexed() : shape
    geo.deleteAttribute('uv')
    const rgb = new T.Color(color)
    const colors = new Float32Array(geo.attributes.position.count * 3)
    for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i)
    geo.setAttribute('color', new T.BufferAttribute(colors, 3))
    geo.rotateX(tilt).rotateY(-angle).translate(x, z, y)
    parts.push(geo)
  }
  function box(x, y, z, w, d, h, c, r = 0, angle = 0, tilt = 0) {
    add(
      r ? new RoundedBoxGeometry(w, h, d, 1, r) : new T.BoxGeometry(w, h, d),
      c,
      x,
      y,
      z + h / 2,
      angle,
      tilt,
    )
  }
  function disk(x, y, z, r, h, c, top = r) {
    add(new T.CylinderGeometry(top, r, h, 20), c, x, y, z + h / 2)
  }
  function oval(x, y, z, w, d, h, c, angle = 0) {
    add(new T.SphereGeometry(1, 16, 10).scale(w / 2, h / 2, d / 2), c, x, y, z + h / 2, angle)
  }
  function finish() {
    const g = mergeGeometries(parts)
    for (const p of parts) p.dispose()
    return g
  }
  return { box, disk, oval, finish }
}

const oak = 0xdeaf7c,
  walnut = 0x996a48,
  birch = 0xf3d1a2,
  linen = 0xfff8eb,
  metal = 0x46525b,
  leaf = 0x639171
const sides = [-1, 1]
export function furniture(key) {
  const { box, disk, oval, finish } = assembly()
  const [, , w, d] = objects[key] || [null, null, 1000, 600]
  function feet(width, depth, h, x = 0, y = 0, size = 52) {
    for (const a of sides)
      for (const b of sides)
        disk(x + (a * width) / 2, y + (b * depth) / 2, 0, size * 0.38, h, walnut, size * 0.55)
  }
  function vase(x, y, z) {
    disk(x, y, z, 75, 142, linen, 94)
    for (let k = 0; k < 8; k++) {
      const a = k * 2.4
      oval(
        x + Math.cos(a) * 68,
        y + Math.sin(a) * 68,
        z + 97 + k * 12,
        165,
        75,
        83,
        k % 2 ? leaf : 0x90ae73,
        a,
      )
    }
  }
  function chair(x, y, s, office = false) {
    const c = office ? 0x798b91 : oak
    if (office) {
      disk(x, y, 0, 270, 39, metal, 110)
      disk(x, y, 35, 46, 375, metal)
      for (const a of sides) box(x + a * 278, y, 430, 40, 370, 184, metal, 18)
    } else feet(330, 337, 415, x, y, 44)
    box(x, y, 397, office ? 530 : 430, 420, 83, c, 38)
    box(x, y, 467, office ? 506 : 400, 388, 46, office ? c : linen, 22)
    for (let k = -2; k <= 2; k++) disk(x + k * 81, y + s * 187, 430, 16, 323, c)
    box(x, y + s * 184, office ? 532 : 735, 425, 73, office ? 388 : 100, c, 32)
  }
  switch (key) {
    case 'bed':
    case 'smallBed':
    case 'single': {
      const n = key === 'single' ? 1 : 2
      feet(w - 180, d - 180, 146)
      box(0, 0, 108, w, d, 209, oak, 43)
      box(0, -d / 2 + 51, 118, w, 102, 770, 0xc59b74, 48)
      box(0, 43, 312, w - 26, d - 102, 238, linen, 80)
      box(0, 311, 450, w, d - 635, 184, 0xf2e5d2, 79)
      box(0, -d / 2 + 754, 565, w - 8, 218, 100, linen, 48)
      box(0, d / 2 - 389, 592, w - 8, 514, 81, key === 'single' ? 0xe1ae78 : 0xa9c2c2, 39)
      for (const s of sides) box(0, d / 2 - 389 + s * 207, 671, w - 92, 13, 4, linen)
      for (let i = 0; i < n; i++) {
        const x = ((i - (n - 1) / 2) * w) / n
        box(x, -d / 2 + 373, 527, w / n - 69, 449, 188, linen, 91, 0, 0.16)
        box(x, -d / 2 + 541, 609, (w / n) * 0.53, 191, 165, i ? 0xb5baa7 : 0xd4946b, 68, 0.1, 0.39)
      }
      break
    }
    case 'night':
      box(0, 0, 38, w, d, 440, oak, 22)
      for (let i = 0; i < 2; i++) {
        box(0, 197, 63 + i * 202, 412, 16, 190, birch, 7)
        box(0, 211, 148 + i * 202, 83, 22, 19, walnut, 6)
      }
      disk(0, 0, 478, 95, 22, walnut)
      disk(0, 0, 500, 16, 178, walnut)
      disk(0, 0, 615, 146, 146, 0xffe7bb, 97)
      break
    case 'sofa':
    case 'armchair':
    case 'couch': {
      const corner = key === 'sofa',
        n = corner ? 3 : key === 'armchair' ? 1 : 2
      const back = -d / 2,
        seat = (w - 233) / n
      box(0, back + 420, 63, w - 12, 810, 213, 0x63847c, 57)
      box(0, back + 108, 180, w, 216, 591, 0x70988a, 85)
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * seat
        box(x, back + 530, 251, seat - 13, 638, 206, 0x9bbbb0, 88)
        box(x, back + 219, 402, seat - 12, 240, 393, 0x8cb2a3, 97, 0, -0.19)
      }
      box(w / 2 - 72, back + 500, 142, 144, 689, 459, 0x80a594, 67)
      box(-w / 2 + 81, back + d / 2, 116, 162, d - 26, 537, 0x80a594, 74)
      if (corner) {
        box(-864, 410, 60, 852, 966, 231, 0x698d80, 65)
        box(-772, 417, 262, 684, 940, 201, 0x9bbbb0, 85)
        box(-1073, 416, 400, 239, 884, 380, 0x8cb2a3, 95)
      }
      if (n > 1) {
        box(-w / 2 + 418, back + 438, 426, 381, 293, 301, linen, 108, 0.54, 0.26)
        box(w / 2 - 410, back + 480, 432, 324, 218, 325, 0xd98556, 98, -0.26, 0.38)
      }
      break
    }
    case 'chair':
    case 'office':
      chair(0, 0, -1, key === 'office')
      break
    case 'dining':
    case 'table':
    case 'coffee':
    case 'desk':
    case 'largeDesk': {
      const dining = key === 'dining' || key === 'table',
        h = key === 'coffee' ? 401 : 744
      const width = dining ? 1800 : w,
        depth = dining ? 900 : d
      feet(width - 190, depth - 160, h - 33, 0, 0, 72)
      box(0, 0, h - 77, width - 156, depth - 114, 52, walnut, 12)
      box(0, 0, h - 53, width, depth, 53, oak, 24)
      if (key === 'dining') for (const s of sides) for (const x of [-600, 0, 600]) chair(x, s * 728, s)
      if (dining) {
        box(0, 0, h, 340, 874, 6, 0xeadbc2)
        vase(0, 0, h + 6)
      } else if (key !== 'coffee') {
        box(0, -110, h, 244, 177, 26, metal, 9)
        box(0, -130, h, 56, 49, 260, metal)
        box(0, -142, h + 153, 560, 42, 327, metal, 18)
        box(0, -119, h + 173, 526, 6, 288, 0x8faebe)
        box(0, 131, h, 392, 142, 16, linen, 6)
        vase(-w / 2 + 165, -96, h)
      } else vase(0, 0, h)
      break
    }
    case 'shelf':
      box(0, -155, 0, w, 40, 1220, walnut)
      for (const s of sides) box(s * (w / 2 - 20), 0, 0, 40, d, 1220, oak)
      for (let i = 0; i < 4; i++) {
        box(0, 0, 395 * i, w, d, 35, oak)
        if (i < 3)
          for (let k = 0; k < 23; k++) {
            if ((k + i * 7) % 13 < 3) continue
            box(
              -711 + 64 * k,
              0,
              395 * i + 35,
              57,
              262,
              218 + ((k * 31) % 113),
              [0x597986, 0xf1daba, 0xb87a53, 0xb7b89c][(k + i) % 4],
            )
          }
      }
      vase(-539, 0, 1220)
      break
    case 'wardrobe':
    case 'closet':
    case 'fridge': {
      const fridge = key === 'fridge',
        n = fridge ? 1 : 3,
        height = fridge ? 1530 : 1350
      box(0, 0, 0, w, d - 36, height, fridge ? 0xc3ccca : oak, 17)
      for (let i = 0; i < n; i++) {
        const x = w * ((i + 0.5) / n - 0.5)
        box(x, d / 2 - 19, 27, w / n - 11, 38, height - 49, fridge ? linen : birch, 11)
        box(x - (w / n) * 0.33, d / 2 + 7, 565, 21, 23, 338, walnut, 7)
      }
      if (fridge) box(0, d / 2, 525, w, 12, 16, metal)
      break
    }
    case 'bathtub':
    case 'washbasin':
      box(0, 0, 0, w, d, 513, linen, 80)
      box(0, 0, 492, w - 110, d - 111, 42, 0xb9d4d7, 21)
      oval(0, 0, 516, w - 158, d - 121, 35, 0xe3eeec)
      disk(-w * 0.32, 0, 550, 26, 6, metal)
      disk(w * 0.32, -d * 0.39, 510, 18, 126, metal)
      box(w * 0.32, -d * 0.28, 612, 31, d * 0.26, 30, metal, 9)
      break
    case 'toilet':
      box(0, -242, 0, 377, 209, 728, linen, 48)
      oval(0, 74, 5, 344, 516, 455, linen)
      oval(0, 74, 373, 356, 514, 82, 0xdee4e2)
      oval(0, 74, 410, 314, 482, 62, linen)
      break
    case 'kitchen':
      box(0, 0, 0, 2400, 578, 807, oak)
      box(0, 0, 795, 2400, 600, 58, linen, 14)
      box(-623, 0, 849, 795, 428, 19, 0x98a7a9, 9)
      box(-760, 0, 863, 431, 373, 11, 0x64797e, 5)
      disk(-761, 244, 841, 24, 236, metal)
      box(-761, 153, 1053, 36, 196, 33, metal, 13)
      box(545, 0, 849, 714, 498, 18, metal)
      for (const s of sides) for (const t of sides) disk(545 + 168 * s, t * 118, 866, 89, 9, 0x909aa1)
      break
    default:
      box(0, 0, 0, w, d, 580, 0xb3aaa1, 22)
  }
  return finish()
}

export function scaleFor(p) {
  const [w, d] =
    p.key === 'table'
      ? [1800, 900]
      : p.key === 'kitchen'
        ? [2400, 600]
        : objects[p.key]?.slice(2, 4) || [1000, 600]
  return [p.w / w, 1, p.d / d]
}
