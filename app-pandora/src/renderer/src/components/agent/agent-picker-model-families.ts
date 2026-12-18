export type ModelFamilySection<T> = {
  family?: string
  rows: T[]
}

/** Extracts the family key from a model label by keeping words without digits. */
export function modelFamilyKey(label: string): string {
  return label
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0 && !/\d/.test(word))
    .join(' ')
}

/**
 * Groups model rows by family when a family has at least 2 rows.
 * Singleton families are emitted without a header, merging consecutive ungrouped rows.
 * Section order follows the first appearance of each family.
 */
export function groupModelsByFamily<T extends { label: string }>(
  rows: readonly T[]
): Array<ModelFamilySection<T>> {
  const byFamily = new Map<string, T[]>()
  const keys = rows.map((row) => modelFamilyKey(row.label))
  for (let i = 0; i < rows.length; i += 1) {
    const key = keys[i]
    if (!key) continue
    const list = byFamily.get(key)
    if (list) list.push(rows[i])
    else byFamily.set(key, [rows[i]])
  }

  const sections: Array<ModelFamilySection<T>> = []
  const emitted = new Set<string>()
  for (let i = 0; i < rows.length; i += 1) {
    const key = keys[i]
    const familyRows = key ? byFamily.get(key) : undefined
    if (key && familyRows && familyRows.length >= 2) {
      if (emitted.has(key)) continue
      emitted.add(key)
      sections.push({ family: key, rows: familyRows })
      continue
    }
    const last = sections.at(-1)
    if (last && last.family === undefined) last.rows.push(rows[i])
    else sections.push({ rows: [rows[i]] })
  }
  return sections
}
