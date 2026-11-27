export function stripBom(s: string): string {
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s
}

export function normalizeNewlines(s: string): string {
  return s.replace(/\r\n?/g, '\n')
}
