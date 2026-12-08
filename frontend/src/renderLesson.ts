// Security: output goes to dangerouslySetInnerHTML (XSS == RCE via the terminal).
// Everything is HTML-escaped FIRST; only then are our own tags produced.
const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

function inline(escaped: string): string {
  // split on code spans (odd indexes) so markers inside them stay literal
  return escaped
    .split(/(`[^`]*`)/)
    .map((part, i) => {
      if (i % 2) return `<code>${part.slice(1, -1)}</code>`
      return part
        .replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>')
        // *terme* en italique : sans ça, 38 termes des leçons (et leurs cartes) s'affichaient entre astérisques
        .replace(/(?<![*\w])\*(?![\s*])([^*\n]+?)(?<!\s)\*(?![*\w])/g, '<em>$1</em>')
        .replace(/!!(.+?)!!/g, '<span class="key">$1</span>')
    })
    .join('')
}

// une ligne de code = un bloc à retrait suspendu (.cl dans index.css) : sur téléphone, la ligne trop longue passe à la ligne
// sous son propre retrait au lieu de déborder à droite, où les commentaires « ← … » restaient cachés ; les espaces restent au copier-coller
const DEEP = 20
const codeLine = (l: string) => {
  const n = l.length - l.trimStart().length
  const t = l.slice(n)
  // commentaire aligné en fin de ligne (« code     # … », « ← … ») : sur téléphone, il passe sous le code, en gris (.cm),
  // sinon ses espaces d'alignement le cassaient en morceaux qui ressemblaient à du YAML
  const m = /^(.*?\S)(\s{2,})((?:#|\/\/|←)\s.*)$/.exec(t)
  const body = m ? `${m[1]}<span class="pad">${m[2]}</span><span class="cm">${m[3]}</span>` : t
  // retrait plus profond que DEEP (schémas, paramètres C alignés) : replié sur téléphone, sinon il débordait à lui seul
  const lead = n > DEEP ? `${l.slice(0, DEEP)}<span class="pad">${l.slice(DEEP, n)}</span>` : l.slice(0, n)
  return `<span class="cl" style="--i:${Math.min(n, DEEP)}">${lead}${body || (n ? '' : ' ')}</span>`
}

export function renderLesson(md: string): string {
  const out: string[] = []
  let list = false
  let code: string[] | null = null
  let rows: string[][] | null = null // Markdown table being collected, first row = header
  const closeList = () => {
    if (list) out.push('</ul>')
    list = false
  }
  const closeTable = () => {
    if (!rows) return
    const [head, ...body] = rows
    const tr = (r: string[], tag: string) => `<tr>${r.map((c) => `<${tag}>${inline(esc(c))}</${tag}>`).join('')}</tr>`
    out.push(`<table><thead>${tr(head, 'th')}</thead><tbody>${body.map((r) => tr(r, 'td')).join('')}</tbody></table>`)
    rows = null
  }
  for (const raw of md.split('\n')) {
    if (!code && /^\|.*\|\s*$/.test(raw)) {
      closeList()
      if (!/^\|[\s:|-]+\|\s*$/.test(raw)) (rows ??= []).push(raw.trim().slice(1, -1).split('|').map((c) => c.trim())) // separator row skipped
      continue
    }
    closeTable()
    if (raw.startsWith('```')) {
      if (code) {
        out.push(`<pre><code>${code.join('')}</code></pre>`)
        code = null
      } else {
        closeList()
        code = []
      }
      continue
    }
    if (code) {
      code.push(codeLine(esc(raw)))
      continue
    }
    const line = esc(raw)
    const h = /^(#{1,3}) (.*)$/.exec(line)
    const li = /^- (.*)$/.exec(line)
    if (li) {
      if (!list) out.push('<ul>')
      list = true
      out.push(`<li>${inline(li[1])}</li>`)
      continue
    }
    closeList()
    if (h) out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`)
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`)
  }
  closeList()
  closeTable()
  if (code) out.push(`<pre><code>${(code as string[]).join('')}</code></pre>`) // unclosed fence
  return out.join('')
}
