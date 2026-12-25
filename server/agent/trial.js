import { selectable } from '../api/drawing.js'
import { sameLayout } from '../../shared/layouts/projects.js'
import { entities, rememberChanges, resolveReference } from '../../shared/planning/spatialMemory.js'
import { bindCreated, requirements, verifyRequirements, verificationText } from '../../shared/layouts/validator.js'

// One request owns its scratch drawing. Only finalized proposals enter the
// session store, never a streamed intermediate step or an aborted request.
export function startTrial(list, text, selected, source = {}) {
  const base = selectable(list)
  const ref = resolveReference(text, entities(base), selected, source.memory)
  const rules = requirements(text, base, ref, source.rules)
  const memory = source.memory || {}
  const workspace = {
    base,
    ref,
    rules,
    memory,
    version: source.candidateId || 'applied',
    proposals: [],
    evaluate(items, settings) {
      const verification = verifyRequirements(base, items, rules, settings)
      return { candidateId: crypto.randomUUID(), verification, items, settings }
    },
    retain(rows) {
      workspace.proposals = rows.map((row) => ({
        candidateId: row.candidateId,
        list: row.items.filter((i) => !i.fixed),
        memory: row.memory || rememberChanges(memory, base, row.items),
        rules: bindCreated(rules, base, row.items),
        base,
        settings: row.settings,
      }))
    },
    limits(input) {
      const locks = rules
        .filter((r) => r.type === 'lock' && !r.soft && list.some((i) => i.id === r.id))
        .map((r) => r.id)
      return locks.length
        ? { ...input, lockedIds: [...new Set([...(input.lockedIds || []), ...locks])] }
        : input
    },
  }
  return workspace
}

export function registerTrial(session, workspace, source) {
  if (!workspace.proposals.length) {
    source.memory = workspace.memory
    return
  }
  for (const row of workspace.proposals) session.drafts.set(row.candidateId, row)
  while (session.drafts.size > Math.max(64, workspace.proposals.length))
    session.drafts.delete(session.drafts.keys().next().value)
}

export function sourceFor(session, id) {
  if (id == null) return session
  const source = session.drafts.get(id)
  if (!source) throw Error('试摆已过期，请放弃试摆，重新从当前图纸调整。')
  return source
}

export function confirmTrial(session, id, next) {
  const draft = sourceFor(session, id)
  if (!sameLayout(draft.list, next)) throw Error('方案与试摆版本不一致，请重新生成。')
  const result = verifyRequirements(draft.base, selectable(next), draft.rules, draft.settings)
  if (!result.passed) throw Error(verificationText(result))
  return draft.memory
}
