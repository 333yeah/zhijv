import { crowd } from '../../shared/simulation/crowd.js'
import { traffic } from '../../shared/simulation/simulation.js'
import { areas } from './familyHeat.js'

export function peakLocation(peak, plan) {
  if (!peak || !plan) return peak?.area
  const { x, y } = peak
  const room = areas(plan).locate([x, y])
  if (room !== '其他通道') return room
  const horizontal = x < plan.width / 3 ? '左' : x > (2 * plan.width) / 3 ? '右' : ''
  const vertical = y < plan.height / 3 ? '上' : y > (2 * plan.height) / 3 ? '下' : ''
  return '图纸' + (horizontal + vertical || '中') + '部'
}

// Keep the original route index for highlighting even when the shortlist is sorted.
export function lifeSummary(r, empty, plan) {
  const routes = r.routes.map((route, index) => ({ ...route, index }))
  const blocked = routes.filter((t) => t.reason)
  const popular = routes.filter((t) => !t.reason).sort((a, b) => b.count - a.count)
  const width = r.width / 10 + ' cm'
  if (r.view === 'quality') {
    const { score, warnings } = r.quality
    const areas = r.zones.filter((z) => z.hits.length)
    return {
      title: warnings ? `有 ${warnings} 处使用空间不足` : '家具周围留出了空间',
      text:
        score == null
          ? '还需要通行路线才能计算综合评分。'
          : `空间评分 ${score} 分。图上标出了家具和门旁的使用范围。`,
      label: '需要留意',
      rows: areas
        .slice(0, 2)
        .map((z) =>
          r.floor
            ? { name: z.hits.join('、'), value: '空间受限' }
            : { name: z.room + ' · ' + z.name + z.label, value: '需留 ' + z.mm / 10 + ' cm' },
        ),
    }
  }
  if (!routes.length) return { title: '还没有可模拟的路线', text: empty }
  if (r.view === 'stress') {
    const full = r.profiles.filter((p) => p.passed === routes.length).at(-1)
    return {
      title: full ? `${full.width / 10} cm 时所有路线可达` : '每档宽度都有路线受阻',
      text: '选一个宽度，在图上看哪些地方能通过。',
      label: '通行宽度',
      rows: r.profiles.map((p) => ({
        name: p.width / 10 + ' cm',
        value: p.passed + ' / ' + routes.length + ' 条可达',
        width: p.width,
      })),
    }
  }
  if (r.view === 'crowd' && popular.length) {
    const { walkers, delayed, wait, seconds } = crowd(r)
    if (walkers.length)
      return {
        title: delayed ? `${walkers.length} 人中有 ${delayed} 人需要等候` : `${walkers.length} 人都不用等候`,
        text:
          (r.interval ? `每隔 ${r.interval} 秒出发` : '同时出发') +
          (delayed ? `，共等待 ${wait} 秒。` : `，${seconds} 秒后全部到达。`),
        label: delayed ? '等得最久的人' : '行走路线',
        rows: walkers
          .map((w, i) => ({ ...w, index: i }))
          .filter((w) => !delayed || w.wait)
          .sort((a, b) => b.wait - a.wait)
          .slice(0, 2)
          .map((w) => ({
            name: w.index + 1 + ' 号 · ' + w.name,
            value: w.wait ? w.wait + ' 秒' : '无需等候',
          })),
      }
  }
  const heat = r.view === 'heat' && popular.length ? traffic(r) : null
  const hotspot = peakLocation(heat?.peak, plan)
  const obstacles = !hotspot && blocked.length > 0
  blocked.sort((a, b) => b.count - a.count)
  const pinch = blocked[0]?.pinch
  const hint = pinch ? `${pinch.pair.join('和')}之间还差 ${pinch.deficit / 10} cm。` : blocked[0]?.reason
  const rows = (obstacles ? blocked : popular).slice(0, 2)
  let title = routes.length === 1 ? '这条路可以走通' : `${routes.length} 条路线都能走通`
  let text = `按 ${width} 通行宽度模拟，累计步行 ${r.meters} 米。`
  if (hotspot) {
    title = '人流最集中在' + hotspot
    text = `最忙的地方预计有人经过 ${Math.round(heat.max)} 次。`
    if (blocked.length) text += `已排除 ${blocked.length} 条受阻路线。`
  } else if (obstacles) {
    title = `有 ${blocked.length} 条路线走不通`
    text = hint
  }
  return {
    title,
    text,
    hotspot,
    label: obstacles ? '受阻路线' : '常走的路',
    rows: rows.map((t) => ({
      name: t.name,
      color: t.color,
      route: t.index,
      value: t.reason ? '受阻' : t.count + ' 次',
    })),
  }
}
