import { solveLayout } from './solveLayout.js'
import { verifyRequirements, verificationText } from '../../shared/layouts/validator.js'
import { furnish, regroup, optimizeLayout } from './furnish.js'
import { optimizeFloor } from '../../shared/simulation/floorSimulation.js'
import { dayRanking, dayBlocked, rankSample } from '../simulation/dayRanking.js'

self.onmessage = ({ data }) => {
  try {
    const { plan, settings, limits, routine, pool, items } = data
    const progress = (checked) => self.postMessage({ checked })
    if (pool) {
      self.postMessage({ result: rankSample(pool, items, routine, progress) })
      return
    }
    const day = dayRanking(routine, { plan }, progress)
    // Reject hard constraint failures before ranking and deduplication, so
    // an invalid top three cannot hide the next valid layout.
    let rejected = ''
    const ranking = {
      summary: { rejected: 0 },
      compare: (a, b) => day?.compare(a, b) || 0,
      accept(row, grid) {
        const result = verifyRequirements(plan, row.plan, data.rules || [], settings)
        if (!result.passed) {
          rejected = verificationText({ checks: result.checks.filter((c) => !c.soft && c.status !== 'pass') })
          this.summary.rejected++
          return false
        }
        if (!day || day.accept(row, grid)) return true
        this.summary.rejected++
        return false
      },
    }
    const report = (tested, tradeoff) => self.postMessage({ tested, retry: !!tradeoff })
    const search = limits.action === 'solve_layout' ? solveLayout : limits.action === 'regroup' ? regroup : data.custom ? optimizeLayout : optimizeFloor
    const result =
      limits.action === 'furnish'
        ? furnish(plan, settings, limits, report, ranking, data.request, data.prefs)
        : search(plan, settings, { ...limits, rules:data.rules, prefs: data.prefs }, report, ranking)
    if (data.local && result.alternatives.length && !result.tradeoff)
      result.tradeoff = '已使用本地基础家具组合，按房间逐一试摆。'
    if (!result.alternatives.length && rejected) result.blocked = '已保留原图。' + rejected
    if (day) {
      result.day = day.summary
      if (!result.alternatives.length && result.day.rejected) result.blocked = dayBlocked
    }
    self.postMessage({ result })
  } catch (e) {
    self.postMessage({ error: e.message })
  }
}
