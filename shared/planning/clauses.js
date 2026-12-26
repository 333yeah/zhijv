// Use the same boundaries for old constraints and structured evidence.
export function clauses(text) {
  return text
    .split(/[，,。；;！!？?\n]|然后|并且|同时|但是?|并(?=确保|保证|保持|让|将|把|锁定|保留)|再(?=往|向|朝)/)
    .map((s) => s.trim())
    .filter(Boolean)
}
