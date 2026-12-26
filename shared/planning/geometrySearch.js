import { editPlan } from '../layouts/placement.js'
import { spatialScene, observe } from '../layouts/relations.js'
import { compareValues, preferenceValues, improves } from './exploration.js'

const sides = ['left', 'right', 'above', 'below']
const movable = [...sides, 'distance', 'shiftX', 'shiftY']

// Generate offsets in world mm. Exact edge distances and same-room requirements
// are checked against the real footprint after placement, not the bounding box.
function offsets(scene, goals) {
  const id = goals[0].id
  const a = scene.items.find((f) => f.id === id)
  const points = new Map()
  const x = goals.find((g) => g.relation === 'shiftX')?.value
  const y = goals.find((g) => g.relation === 'shiftY')?.value
  function add(delta) {
    const dx = x ?? Math.round(delta[0]),
      dy = y ?? Math.round(delta[1])
    if (dx || dy) points.set([dx, dy].join(), { op: 'move', id, dx, dy })
  }
  if (x != null || y != null) add([0, 0])
  const side = goals.find((g) => sides.includes(g.relation))
  const reference = side || goals.find((g) => g.relation === 'distance')
  if (!reference) return [...points.values()]
  const b = scene.items.find((f) => f.id === reference.target)
  const distances = goals.filter((g) => g.relation === 'distance' && g.target === b.id)
  const gaps = new Set(distances.map((g) => g.value))
  for (const d of distances) {
    if (d.op === 'min') gaps.add(d.value + 300)
    if (d.op === 'max') gaps.add(Math.max(0, d.value - 300))
  }
  if (side) for (const gap of [150, 450, 750, 1050, 1350, 1500, 0]) gaps.add(gap)
  for (const k of side ? [sides.indexOf(side.relation)] : [0, 1, 2, 3]) {
    const axis = k < 2 ? 0 : 1,
      j = 1 - axis
    const center = b.point[j] - a.point[j]
    const cross = new Set([
      0,
      center,
      center - 350,
      center + 350,
      b.box[j] - a.box[j],
      b.box[j + 2] - a.box[j + 2],
    ])
    for (const gap of gaps)
      for (const offset of cross) {
        const delta = [0, 0]
        delta[axis] = k % 2 ? b.box[axis + 2] - a.box[axis] + gap : b.box[axis] - a.box[axis + 2] - gap
        delta[j] = offset
        add(delta)
      }
  }
  return [...points.values()]
}

function tryEdit(plan, step, custom) {
  try {
    return editPlan(plan, step, custom).plan
  } catch (error) {
    if (error instanceof TypeError || error instanceof ReferenceError) throw error
    return null // collision, room boundary or unsupported placement
  }
}

// Prefer a clear side-by-side relationship over contact at a corner.
// This tie-break never changes a hard distance or outranks a stated preference.
export function sidePenalty(scene, goals) {
  let penalty = 0
  for (const g of goals) {
    const side = sides.indexOf(g.relation)
    if (side < 0 || !g.expected) continue
    const axis = side < 2 ? 1 : 0
    const spanOf = (id) => {
      const box = scene.items.find((f) => f.id === id).box
      return box[axis + 2] - box[axis]
    }
    const { span, gap } = observe(scene, g)
    if (span * 2 < Math.min(spanOf(g.id), spanOf(g.target))) penalty += 2
    if (gap === 0) penalty++
  }
  return penalty
}

// Cheap placement pass only. Every retained set still goes through runAgentPlan,
// including locks, inherited constraints, collision checks and route simulation.
export async function geometrySearch({ base, task, custom, prefs, current, signal }) {
  const goals = task.goals.filter((g) => g.relation !== 'lock')
  if (goals.some((g) => !g.expected || (!movable.includes(g.relation) && g.relation !== 'facing'))) return []
  const moves = goals.filter((g) => movable.includes(g.relation))
  const turns = goals.filter((g) => g.relation === 'facing')
  if (new Set(moves.map((g) => g.id)).size > 1 || new Set(turns.map((g) => g.id)).size > 1) return []
  const poses = turns.length ? [0, 90, 180, 270] : [0]
  const candidates = []
  let checked = 0
  for (const angle of poses) {
    const rotate = angle ? { op: 'rotate', id: turns[0].id, angle } : null
    const plan = rotate ? tryEdit(base, rotate, custom) : base
    if (!plan) continue
    const scene = spatialScene(plan)
    if (
      turns.some(
        (g) => g.id !== moves[0]?.id && g.target !== moves[0]?.id && observe(scene, g).actual !== true,
      )
    )
      continue
    const proposals = moves.length ? offsets(scene, moves) : []
    if (rotate && !moves.some((g) => g.relation.startsWith('shift'))) proposals.unshift(null)
    for (const move of proposals) {
      if (++checked % 12 === 0) await new Promise((resolve) => setTimeout(resolve, 0))
      signal?.throwIfAborted()
      const next = move ? tryEdit(plan, move, custom) : plan
      if (!next) continue
      const placed = move ? spatialScene(next) : scene
      if (goals.some((g) => !g.relation.startsWith('shift') && observe(placed, g).actual !== true)) continue
      const values = preferenceValues(placed, prefs)
      if (current.passed && !improves(prefs, values)) continue
      const dx = move?.dx || 0,
        dy = move?.dy || 0
      candidates.push({
        steps: [rotate, move].filter(Boolean),
        values,
        angle,
        dx,
        dy,
        penalty: sidePenalty(placed, goals),
        effort: Math.hypot(dx, dy),
      })
    }
  }
  candidates.sort((a, b) => compareValues(a.values, b.values) || a.penalty - b.penalty || a.effort - b.effort)
  // Put distinct placements first but keep close neighbours as backups if
  // the best ones block circulation.
  const diverse = [],
    backup = []
  for (const c of candidates) {
    const separated = diverse.every((r) => r.angle !== c.angle || Math.hypot(r.dx - c.dx, r.dy - c.dy) >= 300)
    if (separated) diverse.push(c)
    else backup.push(c)
    if (diverse.length === 9) break
  }
  return [...diverse, ...backup].slice(0, 9).map((c) => c.steps)
}
