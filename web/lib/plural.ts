/** The English noun for a count: `noun(1, 'day')` is "day", `noun(2, 'day')` is "days". */
export function noun(n: number, one: string, many = `${one}s`): string {
  return n === 1 ? one : many
}

/** A count with its noun: "1 day", "3 lessons". */
export function count(n: number, one: string, many?: string): string {
  return `${n} ${noun(n, one, many)}`
}
