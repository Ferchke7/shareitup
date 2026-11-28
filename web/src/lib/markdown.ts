import { marked } from 'marked'
import TurndownService from 'turndown'

marked.setOptions({ gfm: true, breaks: false })

const td = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  bulletListMarker: '-',
})

// Preserve Tiptap task lists cleanly as - [x] / - [ ]
td.addRule('taskListItem', {
  filter: (node) => node.nodeName === 'LI' && node.getAttribute('data-type') === 'taskItem',
  replacement: (content, node) => {
    const checked = (node as HTMLElement).getAttribute('data-checked') === 'true'
    const clean = content.trim().replace(/\n+/g, '\n  ')
    return `- [${checked ? 'x' : ' '}] ${clean}\n`
  },
})

// Preserve tables as GFM markdown tables
td.addRule('table', {
  filter: 'table',
  replacement: (_content, node) => {
    const el = node as HTMLTableElement
    const rows = Array.from(el.querySelectorAll('tr'))
    if (rows.length === 0) return ''
    const matrix = rows.map((tr) =>
      Array.from(tr.querySelectorAll('th, td')).map((c) => (c.textContent || '').trim().replace(/\|/g, '\\|'))
    )
    const cols = Math.max(...matrix.map((r) => r.length))
    if (cols === 0) return ''
    const pad = (r: string[]) => Array.from({ length: cols }, (_, i) => r[i] || '')
    const head = pad(matrix[0])
    const lines = [
      `| ${head.join(' | ')} |`,
      `| ${head.map(() => '---').join(' | ')} |`,
      ...matrix.slice(1).map((r) => `| ${pad(r).join(' | ')} |`),
    ]
    return `\n\n${lines.join('\n')}\n\n`
  },
})

// Preserve <mark> highlight
td.addRule('highlight', {
  filter: 'mark',
  replacement: (content) => `==${content}==`,
})

export function markdownToHtml(md: string): string {
  if (!md || !md.trim()) return '<p></p>'
  // Convert GFM task list lines before marked so Tiptap TaskList picks them up
  const html = marked.parse(md) as string
  return html
    .replace(/<ul>(\s*<li><input[^>]*type="checkbox")/g, '<ul data-type="taskList">$1')
    .replace(
      /<li><input\s+checked=""\s+disabled=""\s+type="checkbox"\s*\/?>\s*/g,
      '<li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked="checked"><span></span></label><div>'
    )
    .replace(
      /<li><input\s+disabled=""\s+type="checkbox"\s*\/?>\s*/g,
      '<li data-type="taskItem" data-checked="false"><label><input type="checkbox"><span></span></label><div>'
    )
    .replace(/(<li data-type="taskItem"[^>]*>.*?)(<\/li>)/gs, '$1</div>$2')
}

export function htmlToMarkdown(html: string): string {
  if (!html) return ''
  return td.turndown(html).trim() + '\n'
}
