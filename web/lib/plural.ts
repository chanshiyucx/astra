export function noun(n: number, one: string, many = `${one}s`): string {
  return n === 1 ? one : many
}

export function count(n: number, one: string, many?: string): string {
  return `${n} ${noun(n, one, many)}`
}
