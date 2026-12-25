import { add, edit, liveTasks, tick, toggle, type DB, type Page, type Task } from './model'

// Store task identities separately so that exported Markdown remains ordinary GFM.
type Row = { index: number; title: string; done: boolean; prefix: string }
export function taskRows(text: string) {
  const rows: Row[] = []
  let fence = ''
  text.split('\n').forEach((line, index) => {
    if (fence) {
      if (new RegExp('^ {0,3}' + fence[0] + '{' + fence.length + ',}\\s*$').test(line)) fence = ''
      return
    }
    const code = line.match(/^ {0,3}(`{3,}|~{3,})/)
    if (code) {
      fence = code[1]
      return
    }
    const m = line.match(/^(\s*[-+*]\s+)\[([ xX])\]\s+(.+?)\s*$/)
    if (m && m[3].trim()) rows.push({ index, title: m[3].trim(), done: m[2] !== ' ', prefix: m[1] })
  })
  return rows
}
export function display(db: DB, page: Page) {
  const tasks = liveTasks(db)
    .filter((t) => t.pageId === page.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const remaining = new Map(tasks.map((t) => [t.id, t]))
  const lines: (string | null)[] = page.text.split('\n')
  const order: Task[] = []
  function format(t: Task, prefix = '- ') {
    order.push(t)
    remaining.delete(t.id)
    return prefix + '[' + (t.doneAt ? 'x' : ' ') + '] ' + t.title
  }
  taskRows(page.text).forEach(({ index, prefix }, i) => {
    const t = remaining.get(page.slots[i])
    lines[index] = t ? format(t, prefix) : null
  })
  let text = lines.filter((l) => l != null).join('\n')
  if (remaining.size) {
    if (text && !text.endsWith('\n')) text += '\n'
    text += [...remaining.values()].map((t) => format(t)).join('\n')
  }
  return { text, order }
}
export const renderMarkdown = (db: DB, page: Page) => display(db, page).text
export function applyMarkdown(db: DB, page: Page, source: string) {
  const text = source.replace(/\r\n?/g, '\n')
  const { order, text: before } = display(db, page)
  if (before === text) return
  const rows = taskRows(text)
  // Match unchanged rows first, then keep metadata for in-place title edits.
  const byTitle = new Map<string, Task[]>()
  for (const t of order) {
    if (!byTitle.has(t.title)) byTitle.set(t.title, [])
    byTitle.get(t.title)!.push(t)
  }
  const matched = rows.map((r) => byTitle.get(r.title)?.shift())
  const unused = new Set(order)
  for (const t of matched) if (t) unused.delete(t)
  const unmatched = matched.filter((t) => !t).length
  const slots = rows.map((row, i) => {
    let t = matched[i]
    if (!t && unused.has(order[i])) {
      t = order[i]
      unused.delete(t)
    }
    if (!t && unmatched === 1 && unused.size === 1) {
      t = [...unused][0]
      unused.delete(t)
    }
    if (!t) t = add(db, row.title, { pageId: page.id })
    if (t.title !== row.title) edit(t, { title: row.title })
    if (!!t.doneAt !== row.done) toggle(db, t)
    return t.id
  })
  for (const t of unused) edit(t, { deleted: true })
  Object.assign(page, { text, slots, updatedAt: tick(page.updatedAt) })
}
