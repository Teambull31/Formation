// Décale de deux espaces les lignes touchées par la sélection [a, b] : sur téléphone, pas de touche Tab,
// et en YAML le retrait est le sens. Le curseur suit sa ligne ; une sélection garde tout le bloc décalé.
export function shiftLines(text: string, a: number, b: number, dir: 1 | -1): { text: string; a: number; b: number } {
  const s = a === 0 ? 0 : text.lastIndexOf('\n', a - 1) + 1
  const n = text.indexOf('\n', b > a && text[b - 1] === '\n' ? b - 1 : b)
  const e = n < 0 ? text.length : n
  const old = text.slice(s, e).split('\n')
  const lines = old.map((l) => (dir > 0 ? '  ' + l : l.replace(/^ {1,2}/, '')))
  const block = lines.join('\n')
  const out = text.slice(0, s) + block + text.slice(e)
  if (a !== b) return { text: out, a: s, b: s + block.length }
  const c = Math.max(s, a + lines[0].length - old[0].length)
  return { text: out, a: c, b: c }
}
