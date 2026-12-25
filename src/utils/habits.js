import { preferences } from '../../shared/planning/preferences.js'

// Persist a bounded list of categorical signals only, never raw requests,
// layout IDs, coordinates, names, occupancy or household characteristics.
export const habitKey = 'zhijv.habits.v1'
function signal(raw) {
  const { mode, window } = preferences({ mode: raw?.mode, window: raw?.window })
  return { ...(mode ? { mode } : {}), ...(window ? { window } : {}) }
}
export function readHabits(raw) {
  try {
    const data = JSON.parse(raw)
    if (data?.enabled === true && Array.isArray(data.history))
      return {
        enabled: true,
        history: data.history
          .slice(-12)
          .map(signal)
          .filter((s) => Object.keys(s).length),
      }
  } catch {
    /* invalid local data is ignored */
  }
  return { enabled: false, history: [] }
}
export function habitDefaults(profile) {
  if (!profile?.enabled) return {}
  const out = {}
  for (const key of ['mode', 'window']) {
    const votes = profile.history.map((s) => s[key]).filter(Boolean)
    const choice = votes.find((v) => votes.filter((w) => w === v).length > votes.length / 2)
    if (choice && votes.filter((v) => v === choice).length >= 2) out[key] = choice
  }
  return out
}
export function recordChoice(profile, prefs, selected, alternatives = []) {
  if (!profile.enabled) return profile
  const observed = signal(prefs)
  // Learn from an actual choice between alternatives only if it uniquely
  // favours one criterion. Don't infer a preference from a forced result.
  const others = alternatives.filter((a) => a !== selected).map((a) => a.metrics)
  const chosen = selected?.metrics
  if (!observed.mode && chosen && others.length && others.every(Boolean)) {
    const candidates = []
    if (others.every((m) => chosen.routes > m.routes)) candidates.push('access')
    if (others.every((m) => m.square != null && chosen.square > m.square)) candidates.push('space')
    if (others.every((m) => chosen.added + chosen.moved < m.added + m.moved)) candidates.push('effort')
    if (candidates.length === 1) observed.mode = candidates[0]
  }
  if (!Object.keys(observed).length) return profile
  return { enabled: true, history: [...profile.history.slice(-11), observed] }
}
