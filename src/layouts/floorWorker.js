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
    const ranking = dayRanking(routine, { plan }, progress)
    const report = (tested, tradeoff) => self.postMessage({ tested, retry: !!tradeoff })
    const search = limits.action === 'regroup' ? regroup : data.custom ? optimizeLayout : optimizeFloor
    const result =
      limits.action === 'furnish'
        ? furnish(plan, settings, limits, report, ranking, data.request, data.prefs)
        : search(plan, settings, { ...limits, prefs: data.prefs }, report, ranking)
    if (data.local && result.alternatives.length && !result.tradeoff)
      result.tradeoff = '已使用本地基础家具组合，按房间逐一试摆。'
    if (ranking) {
      result.day = ranking.summary
      if (!result.alternatives.length && result.day.rejected) result.blocked = dayBlocked
    }
    self.postMessage({ result })
  } catch (e) {
    self.postMessage({ error: e.message })
  }
}
