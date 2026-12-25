import { dayCheck } from './family.js'
import { buildGrid } from '../../shared/simulation/simulation.js'
import { doorStates } from '../../shared/simulation/spatial.js'
import { externalGrid } from '../../shared/layouts/external.js'
import { distinctive } from '../../shared/planning/optimizationReport.js'

// Keep the event identities in the worker. Neither the household nor the
// individual results need to be sent to the server or saved with the preview.
export function dayRanking(routine, { items, plan, doorAngles }, progress = () => {}) {
  if (!routine) return
  const measure = (row, grid) => {
    grid ??= row.plan ? externalGrid(row.plan) : buildGrid(row.items, doorStates(row.items, doorAngles))
    return dayCheck(routine, grid, row.items, row.plan)
  }
  const { failed, ...original } = measure({ items, plan })
  const summary = { width: routine.width, speed: routine.speed, original, checked: 0, rejected: 0 }
  return {
    summary,
    accept(row, grid) {
      const { failed: next, ...stats } = measure(row, grid)
      progress(++summary.checked)
      // A newly missed activity cannot be offset by unblocking another member.
      if (next.some((id) => !failed.includes(id))) {
        summary.rejected++
        return false
      }
      row.day = stats
      return true
    },
    compare(a, b) {
      return a.day.blocked - b.day.blocked || a.day.seconds - b.day.seconds
    },
  }
}

export const dayBlocked = '候选方案都会让原本能完成的家庭活动受阻，已保留原图。'

export function rankSample(run, items, routine, progress) {
  const ranking = dayRanking(routine, { items, doorAngles: run.settings.doorAngles }, progress)
  // Input order already includes target clearances and the original spatial
  // ranking. Stable sorting preserves it when family outcomes are tied.
  const eligible = run.alternatives.filter((row) => ranking.accept(row)).sort(ranking.compare)
  const alternatives = []
  for (const row of eligible) {
    if (!alternatives.every((prev) => distinctive(prev, row))) continue
    alternatives.push({ ...row, name: alternatives.length ? '备选 ' + alternatives.length : '推荐方案' })
    if (alternatives.length === 3) break
  }
  return { ...run, alternatives, day: ranking.summary, blocked: alternatives.length ? undefined : dayBlocked }
}
