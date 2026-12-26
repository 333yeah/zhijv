import { envelope } from './geometry.js'

// Older saved plans contain only the opening strip, without a node ID.
export function openings(plan) {
  return plan.doors.map((door, i) => {
    const [x, y, r, b] = envelope([door.parts])
    const horizontal = door.horizontal ?? (Math.abs(r - x - door.width) < 0.001)
    const line = horizontal ? (y + b) / 2 : (x + r) / 2
    return {
      id: door.id ?? 'opening-' + i, horizontal, line,
      start: horizontal ? x : y, end: horizontal ? r : b,
      exterior: line === 0 || line === (horizontal ? plan.height : plan.width),
    }
  })
}

// Union projected intervals, subtracting wall strips between opening and object.
export function alignment(boxes, doors, walls, target) {
  const selected = doors.filter(d => target === 'any' || d.id === target)
  if (!selected.length || !boxes.length || (target !== 'any' && selected.length !== 1))
    throw Error('无法确定家具或门洞，请重新选择。')
  return selected.map(({ id, horizontal, line, start, end, exterior }) => {
    const axis = horizontal ? 0 : 1, normal = 1 - axis
    const spans = []
    let gap = Infinity
    for (const box of boxes) {
      gap = Math.min(gap, Math.max(0, start - box[axis+2], box[axis] - end))
      const l = Math.max(start, box[axis]), r = Math.min(end, box[axis+2])
      if (l >= r) continue
      const edge = Math.max(box[normal], Math.min(line, box[normal+2]))
      let visible = [[l,r]]
      for (const wall of walls) {
        if (wall[normal] >= Math.max(edge,line) || wall[normal+2] <= Math.min(edge,line)) continue
        const a = wall[axis], b = wall[axis+2]
        visible = visible.flatMap(([u,v]) => [[u,Math.min(v,a)],[Math.max(u,b),v]].filter(([p,q])=>p<q))
      }
      spans.push(...visible)
    }
    let right = start, overlapMm = 0
    for (const [a,b] of spans.sort((a,b)=>a[0]-b[0])) {
      overlapMm += Math.max(0,b-Math.max(a,right))
      right = Math.max(right,b)
    }
    return { id, exterior, horizontal, line, start, end, overlapMm, gapMm:gap, aligned:overlapMm > 1e-6 }
  })
}

export function measureAlignment(plan, id, target) {
  const item = plan.furniture.find(f=>f.id===id)
  if (!item) throw Error('找不到要检查的家具。')
  return alignment(item.parts.map(p=>envelope([p])), openings(plan), plan.walls.map(p=>envelope([p])), target)
}

export function alignmentText(rows) {
  const hits = rows.filter(r=>r.aligned)
  const label = r => (r.exterior?'外门':'内门') + '（' + (r.horizontal?'横墙 y=':'竖墙 x=') + r.line + '，' + r.start + '–' + r.end + ' mm）'
  if (!hits.length) return '未正对' + (rows.length===1 ? label(rows[0]) : '所查的 '+rows.length+' 扇门') + '，重叠 0 mm'
  return hits.map(r=>label(r)+' 正对，重叠 '+Math.round(r.overlapMm*10)/10+' mm').join('、')
}

export function validateDoor(doors,door,text) {
  const entrance=['入户门','大门'].some(label=>text.includes(label))
  const exterior=doors.filter(d=>d.exterior)
  if (typeof door!=='string' || (door!=='any' && !doors.some(d=>d.id===door)) ||
      (entrance && (exterior.length!==1 || exterior[0].id!==door)))
    throw Object.assign(Error('无法确认目标门洞，请核对入户门或指定具体位置。'),{code:'SPATIAL_INPUT'})
}

export function alignmentRules(plan, text, args, previous = []) {
  const {subject, door, expected, quote} = args
  if (Object.keys(args).some(k=>!['subject','door','expected','quote'].includes(k)) ||
      typeof subject !== 'string' || typeof door !== 'string' || typeof expected !== 'boolean' ||
      typeof quote !== 'string' || quote.trim().length < 2 || !text.includes(quote))
    throw Error('空间目标缺少有效的家具、门洞或原话。')
  validateDoor(openings(plan),door,text)
  measureAlignment(plan,subject,door)
  const name=plan.furniture.find(f=>f.id===subject).name
  const part=quote.replace(/\s/g,'')
  const rules=previous.filter(r=>{
    if(r.type==='alignment') return r.id!==subject || r.door!==door
    if(r.type!=='unknown') return true
    const clause=r.quote.replace(/\s/g,'')
    // Only strip an omitted subject. Never discard a second obligation.
    const prefix=clause.endsWith(part) ? clause.slice(0,-part.length) : null
    return !(clause===part || (prefix && name.endsWith(prefix)))
  })
  return [...rules, {type:'alignment', id:subject, door, expected, quote, persist:true}]
}
