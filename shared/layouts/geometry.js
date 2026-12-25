// Coordinates in world mm. A footprint is a union of convex polygons.
// Treat touching as zero clearance, not penetration.
const EPS = 1e-7
const dot = ([x, y], [u, v]) => x * u + y * v
const sub = ([x, y], [u, v]) => [x - u, y - v]
export const rect = (l, t, r, b) => [
  [l, t],
  [r, t],
  [r, b],
  [l, b],
]

export function transform(parts, { x, y, angle }) {
  const a = (angle * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a)
  return parts.map((poly) => poly.map(([u, v]) => [x + u * c - v * s, y + u * s + v * c]))
}

export function envelope(parts) {
  const points = parts.flat(),
    xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

function separated(a, b) {
  return a.some(([x, y], i) => {
    const [u, v] = a[(i + 1) % a.length]
    const axis = [y - v, u - x],
      tolerance = EPS * Math.hypot(...axis)
    const aa = a.map((p) => dot(p, axis)),
      bb = b.map((p) => dot(p, axis))
    return Math.max(...aa) <= Math.min(...bb) + tolerance || Math.max(...bb) <= Math.min(...aa) + tolerance
  })
}

// Separating axis test on both polygons' edge normals, preceded by a cheap box check.
export function overlap(A, B) {
  const [l, t, r, b] = envelope(A),
    [x, y, u, v] = envelope(B)
  if (l >= u - EPS || t >= v - EPS || r <= x + EPS || b <= y + EPS) return false
  return A.some((a) => B.some((b) => !separated(a, b) && !separated(b, a)))
}

// For disjoint polygons a shortest segment has a vertex on at least one end.
// B may also consist of wall segments outside A.
export function clearance(A, B) {
  if (B[0].length > 2 && overlap(A, B)) return { mm: 0, collision: true }
  let best = { mm: Infinity, collision: false }
  function project(vertices, edges, reverse) {
    for (const p of vertices)
      for (let i = 0; i < edges.length; i++) {
        const q = edges[i],
          d = sub(edges[(i + 1) % edges.length], q)
        const t = Math.max(0, Math.min(1, dot(sub(p, q), d) / dot(d, d)))
        const foot = [q[0] + d[0] * t, q[1] + d[1] * t]
        const mm = Math.hypot(...sub(p, foot))
        if (mm < best.mm - EPS)
          best = { mm: mm < EPS ? 0 : mm, collision: false, from: reverse ? foot : p, to: reverse ? p : foot }
      }
  }
  for (const a of A)
    for (const b of B) {
      project(a, b, false)
      project(b, a, true)
    }
  return best
}
