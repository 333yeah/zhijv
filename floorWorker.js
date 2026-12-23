import { furnish, regroup } from './furnish.js'
import { optimizeFloor } from './floorSimulation.js'
self.onmessage = ({ data }) => {
  try {
    const { plan, settings, limits } = data
    const search =
      limits.action === 'regroup' ? regroup : limits.action === 'furnish' ? furnish : optimizeFloor
    const result = search(plan, settings, limits, (tested) => self.postMessage({ tested }))
    self.postMessage({ result })
  } catch (e) {
    self.postMessage({ error: e.message })
  }
}
