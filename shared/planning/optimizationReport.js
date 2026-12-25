import { walkLabel } from './comparison.js'
import { scenarios } from '../simulation/simulation.js'

export function distinctive(a, b) {
  return (
    a.actions.length !== b.actions.length ||
    a.actions.some((m) => !b.actions.some((n) => n.id === m.id && Math.hypot(m.dx - n.dx, m.dy - n.dy) < 100))
  )
}

export function recommendation(run) {
  const { settings, original, notes, tested, alternatives } = run
  const best = alternatives[0]
  const lines = [
    '已检查' +
      scenarios[settings.scene].name +
      '和各档通行宽度。' +
      (notes.length ? notes.slice(0, 3).join('，') + '。' : ''),
  ]
  if (run.blocked) return lines.concat(run.blocked).join('\n')
  if (!tested)
    return lines.concat('本次未找到与目标路线相关且符合限制的试摆位置，建议保留当前布局。').join('\n')
  if (run.rejected)
    lines.push(
      '跨场景复测排除 ' +
        run.rejected +
        ' 套新增受阻路线或共同可达行程绕行超过 ' +
        run.detourLimit +
        '% 的方案。',
    )
  if (!best)
    return lines
      .concat('复测 ' + tested + ' 套后，未找到满足约束且有改善的方案，建议保留当前布局。')
      .join('\n')
  lines.push(
    '复测 ' + tested + ' 套，保留 ' + alternatives.length + ' 套。推荐将' + best.changes.join('，') + '。',
  )
  lines.push(
    settings.width / 10 +
      ' cm 档评分 ' +
      original.score +
      ' → ' +
      best.stats.score +
      ' 分，可达行程 ' +
      original.trips +
      ' → ' +
      best.stats.trips +
      ' 次（共 ' +
      original.total +
      ' 次）。' +
      best.reason +
      '。',
  )
  if (run.day) {
    const { original, checked, rejected } = run.day
    lines.push(
      '按家庭作息复测 ' +
        checked +
        ' 套，排除 ' +
        rejected +
        ' 套新增受阻的方案。全天受阻 ' +
        original.blocked +
        ' → ' +
        best.day.blocked +
        ' 次，等待 ' +
        original.seconds +
        ' → ' +
        best.day.seconds +
        ' 秒。',
    )
  }
  const active = best.checks.find((c) => c.scene === settings.scene && c.width === settings.width)
  lines.push(walkLabel(active) + '。日常、夜间和聚餐各档均未新增受阻路线。')
  if (active.priority) {
    const p = active.priority
    lines.push(
      '重点路线 ' +
        p.name +
        '，' +
        (p.before == null ? '受阻' : p.before + ' m') +
        ' → ' +
        (p.after == null ? '受阻' : p.after + ' m') +
        '，单条绕行上限 ' +
        settings.maxDetour +
        '%。',
    )
  }
  if (best.remaining.length) lines.push('当前宽度仍受阻的路线有 ' + best.remaining.join('、') + '。')
  if (best.facts.length) lines.push(best.facts.slice(0, 2).join('，') + '。')
  const higher = alternatives.find((a) => a.stats.score > best.stats.score)
  if (higher && higher.actions.length > best.actions.length)
    lines.push(
      '与 ' +
        higher.stats.score +
        ' 分的备选相比，推荐方案少移动 ' +
        (higher.actions.length - best.actions.length) +
        ' 件家具。',
    )
  const wide = best.stats.pressure.at(-1)
  if (wide.width !== settings.width && wide.passed < wide.total)
    lines.push(wide.width / 10 + ' cm 档仍有 ' + (wide.total - wide.passed) + ' 条路线受阻。')
  if (best.issues.length) lines.push('仍有冲突，' + best.issues.join('、') + '。')
  lines.push('图纸未更改，请对比后确认应用。')
  return lines.join('\n')
}
