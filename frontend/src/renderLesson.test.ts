import { describe, expect, test } from 'vitest'
import { renderLesson } from './renderLesson'

describe('renderLesson', () => {
  test('bold and red markers', () => {
    const h = renderLesson('a **b** !!c!!')
    expect(h).toContain('<strong>b</strong>')
    expect(h).toContain('<span class="key">c</span>')
  })
  test('html in lesson is escaped', () => {
    expect(renderLesson('<script>x</script>')).not.toContain('<script>')
  })
  test('img onerror is neutralised', () => {
    const h = renderLesson('<img src=x onerror=alert(1)>')
    expect(h).not.toContain('<img')
    expect(h).toContain('&lt;img')
  })
  test('markers inside code spans stay literal and escaped', () => {
    const h = renderLesson('`**x** <b>`')
    expect(h).toContain('<code>**x** &lt;b&gt;</code>')
    expect(h).not.toContain('<strong>')
  })
  test('unclosed or nested markers do not throw', () => {
    expect(() => renderLesson('**a **b** c')).not.toThrow()
    expect(() => renderLesson('**!!a**!!')).not.toThrow()
    expect(renderLesson('**open')).toContain('**open')
  })
  test('tables: header, body, escaped cells, separator skipped, closed before text', () => {
    const h = renderLesson('| A | `b` |\n|---|:-:|\n| <i> | **c** |\nfin')
    expect(h).toContain('<table><thead><tr><th>A</th><th><code>b</code></th></tr></thead>')
    expect(h).toContain('<tbody><tr><td>&lt;i&gt;</td><td><strong>c</strong></td></tr></tbody></table><p>fin</p>')
    expect(h).not.toContain('---')
  })
  test('pipes inside code blocks are not tables', () => {
    expect(renderLesson('```\n| a |\n```')).toContain('<pre><code><span class="cl" style="--i:0">| a |</span></code></pre>')
  })
  test('headings and lists', () => {
    const h = renderLesson('# T\n## U\n### V\n- a\n- **b**')
    expect(h).toContain('<h1>T</h1>')
    expect(h).toContain('<h2>U</h2>')
    expect(h).toContain('<h3>V</h3>')
    expect(h).toContain('<ul><li>a</li><li><strong>b</strong></li></ul>')
  })
  test('fenced code block is pre/code, escaped, no markers', () => {
    const h = renderLesson('```sh\necho "<a>" **x**\n```')
    expect(h).toContain('<pre><code><span class="cl" style="--i:0">echo &quot;&lt;a&gt;&quot; **x**</span></code></pre>')
  })
})

test('code : une ligne par bloc, son retrait noté pour le retour à la ligne sur téléphone, lignes vides gardées', () => {
  expect(renderLesson('```\non:\n  push:\n\nx\n```')).toContain(
    '<span class="cl" style="--i:0">on:</span><span class="cl" style="--i:2">  push:</span><span class="cl" style="--i:0"> </span>')
})

test('code : un commentaire aligné en fin de ligne est isolé (il passe sous le code sur téléphone)', () => {
  expect(renderLesson('```\nname: x     # niveau 0\nurl: https://a.b/#c\n```')).toContain(
    'name: x<span class="pad">     </span><span class="cm"># niveau 0</span></span><span class="cl" style="--i:0">url: https://a.b/#c</span>')
})

test('code : un retrait très profond (schéma, paramètres alignés) se replie à 20 sur téléphone', () => {
  expect(renderLesson('```\n' + ' '.repeat(30) + 'x\n```')).toContain(
    `<span class="cl" style="--i:20">${' '.repeat(20)}<span class="pad">${' '.repeat(10)}</span>x</span>`)
})

test('*terme* en italique, mais pas un motif de fichier ni une multiplication', () => {
  expect(renderLesson('le *runner* démarre')).toContain('le <em>runner</em> démarre')
  expect(renderLesson('les fichiers *.yml et 5 * 3')).not.toContain('<em>')
  expect(renderLesson('**gras** et *ital*')).toContain('<strong>gras</strong> et <em>ital</em>')
})
