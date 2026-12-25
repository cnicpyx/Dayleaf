import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  add,
  createPage,
  dbSchema,
  edit,
  fresh,
  liveTasks,
  merge,
  nextDue,
  progress,
  toggle,
  widget,
} from '../src/core/model'
import { applyMarkdown, display, renderMarkdown, taskRows } from '../src/core/markdown'

afterEach(() => {
  vi.useRealTimers()
})

describe('local dates and recurrence', () => {
  it('measures time through the end of the local due date and handles undo', () => {
    const db = fresh()
    const item = add(db, '校对')
    expect(progress(item)).toBeNull()
    edit(item, { due: '2028-02-29' })
    const start = new Date('2028-02-28T00:00:00')
    item.start = start.toISOString()
    const end = new Date('2028-02-29T23:59:59.999').getTime()
    const half = Math.ceil((start.getTime() + end) / 2)
    expect(progress(item, start.getTime() - 1)).toBe(0)
    expect(progress(item, half)).toBe(50)
    expect(progress(item, end - 1)).toBe(99)
    expect(progress(item, end)).toBe(100)
    expect(progress(item, end + 1)).toBe(100)
    toggle(db, item, new Date(half).toISOString())
    expect(progress(item, half)).toBe(100)
    toggle(db, item)
    expect(progress(item, half)).toBe(50)
  })

  it('recovers the 31st after short months and leap day after a non-leap year', () => {
    const db = fresh()
    const monthly = add(db, '月报', { due: '2028-01-31', repeat: 'monthly' })
    toggle(db, monthly, new Date('2028-01-31T10:00:00').toISOString())
    expect(monthly).toMatchObject({ due: '2028-02-29', anchor: '2028-01-31' })
    expect(nextDue(monthly, '2028-02-29')).toBe('2028-03-31')
    expect(nextDue(monthly, '2028-04-01')).toBe('2028-04-30')
    const yearly = add(db, '周年', { due: '2024-02-29', repeat: 'yearly' })
    toggle(db, yearly, new Date('2024-02-29T18:00:00').toISOString())
    expect(yearly.due).toBe('2025-02-28')
    expect(nextDue(yearly, '2027-03-01')).toBe('2028-02-29')
  })

  it.each([
    ['daily', '2026-12-31', '2026-12-20', '2027-01-01'],
    ['daily', '2026-12-25', '2027-01-01', '2027-01-02'],
    ['weekdays', '2026-12-25', '2026-12-25', '2026-12-28'],
    ['weekly', '2026-12-25', '2027-01-03', '2027-01-08'],
    ['monthly', '2026-12-31', '2027-02-21', '2027-02-28'],
  ] as const)('advances %s from %s when completed on %s', (repeat, due, today, expected) => {
    expect(nextDue(add(fresh(), '回顾', { repeat, due }), today)).toBe(expected)
  })

  it('validates before editing and resets the time range when the due date changes', () => {
    const db = fresh()
    const item = add(db, '周记', { due: '2027-02-28', repeat: 'weekly' })
    const original = structuredClone(item)
    expect(() => edit(item, { due: '2027-02-29' })).toThrow()
    expect(item).toEqual(original)
    vi.useFakeTimers().setSystemTime(new Date('2027-01-15T06:00:00Z'))
    edit(item, { due: '2027-03-01' })
    expect(item).toMatchObject({ start: '2027-01-15T06:00:00.000Z', anchor: '2027-03-01' })
    edit(item, { due: null })
    expect(item).toMatchObject({ repeat: 'none', anchor: null, due: null })
    expect(() => edit(item, { repeat: 'weekly' })).toThrow()
  })
})

describe('Markdown task identity', () => {
  it('recognizes unordered checkboxes while preserving fenced examples and prose', () => {
    const db = fresh()
    const page = db.pages[0]
    const markdown = [
      '# 笔记',
      '- [ ] 一',
      '  + [X] 二',
      '* [x] 三',
      '- 普通列表',
      '1. [ ] 有序列表',
      '````md',
      '- [ ] 示例',
      '```',
      '- [ ] 仍在代码块',
      '````',
      '~~~',
      '- [x] 示例',
      '~~~',
    ].join('\n')
    expect(taskRows(markdown).map((r) => r.title)).toEqual(['一', '二', '三'])
    applyMarkdown(db, page, markdown.replaceAll('\n', '\r\n'))
    expect(liveTasks(db).map((t) => !!t.doneAt)).toEqual([false, true, true])
    expect(renderMarkdown(db, page)).toBe(markdown.replace('[X]', '[x]'))
  })

  it('keeps task IDs and details through reordering and in-place edits', () => {
    const db = fresh()
    const page = db.pages[0]
    applyMarkdown(db, page, '# 工作\n- [ ] 甲\n- [ ] 乙')
    const [first, second] = liveTasks(db)
    edit(first, { due: '2027-05-01', note: '备注', starred: true })
    const other = add(db, '甲', { pageId: createPage(db, '其他').id })
    applyMarkdown(db, page, '# 工作\n- [ ] 乙\n- [ ] 甲')
    expect(page.slots).toEqual([second.id, first.id])
    applyMarkdown(db, page, '# 工作\n- [ ] 乙\n- [ ] 甲修订')
    expect(display(db, page).order[1]).toMatchObject({
      id: first.id,
      title: '甲修订',
      due: '2027-05-01',
      note: '备注',
      starred: true,
    })
    applyMarkdown(db, page, '# 工作\n- [ ] 甲修订')
    expect(second.deleted).toBe(true)
    expect(liveTasks(db)).toEqual([first, other])
    expect(renderMarkdown(db, page)).toBe('# 工作\n- [ ] 甲修订')
  })

  it('preserves the unmatched task when a single edit both renames and moves it', () => {
    const db = fresh()
    const page = db.pages[0]
    applyMarkdown(db, page, '- [ ] 甲\n- [ ] 乙')
    const [first, second] = liveTasks(db)
    edit(first, { due: '2027-02-28', note: '保留附件说明', repeat: 'monthly' })
    applyMarkdown(db, page, '- [ ] 乙\n- [ ] 改名后的甲')
    expect(page.slots).toEqual([second.id, first.id])
    expect(display(db, page).order[1]).toMatchObject({
      id: first.id,
      title: '改名后的甲',
      due: '2027-02-28',
      note: '保留附件说明',
      repeat: 'monthly',
    })
  })

  it('checking a repeating row records one completion and keeps one upcoming task', () => {
    vi.useFakeTimers().setSystemTime(new Date('2028-01-31T09:00:00'))
    const db = fresh()
    const page = db.pages[0]
    const active = add(db, '月报', { due: '2028-01-31', repeat: 'monthly', starred: true })
    applyMarkdown(db, page, '- [x] 月报')
    expect(active).toMatchObject({ due: '2028-02-29', repeat: 'monthly', doneAt: null, starred: true })
    const completed = liveTasks(db).filter((t) => t.doneAt)
    expect(completed).toHaveLength(1)
    expect(completed[0]).toMatchObject({ due: '2028-01-31', repeat: 'none', starred: false })
    expect(completed[0].id).not.toBe(active.id)
    const document = renderMarkdown(db, page)
    expect(document).toBe('- [ ] 月报\n- [x] 月报')
    const before = structuredClone(db)
    applyMarkdown(db, page, document)
    expect(db).toEqual(before)
    expect(JSON.parse(widget(db))).toMatchObject({ total: 1, tasks: [{ id: active.id }] })
  })
})

describe('offline merges', () => {
  it('keeps just one history row when devices finish the same occurrence offline', () => {
    const a = fresh()
    add(a, '周报', { due: '2027-02-01', repeat: 'weekly' })
    const b = structuredClone(a)
    toggle(a, a.tasks[0], '2027-02-01T05:00:00.000Z')
    toggle(b, b.tasks[0], '2027-02-01T08:00:00.000Z')
    const tasks = liveTasks(merge(a, b))
    expect(tasks.filter((t) => t.doneAt)).toHaveLength(1)
    expect(tasks.filter((t) => !t.doneAt)).toHaveLength(1)
  })
  it('resolves quota snapshots captured at the same time consistently on both devices', () => {
    const a = fresh()
    const b = fresh()
    const capturedAt = '2027-02-01T14:30:00.000Z'
    a.quota = { capturedAt, plan: 'plus', windows: [], credits: '10' }
    b.quota = { capturedAt, plan: 'plus', windows: [], credits: '20' }
    const merged = merge(a, b)
    expect([a.quota, b.quota]).toContainEqual(merged.quota)
    expect(merged).toEqual(merge(b, a))
    expect(merged).toEqual(merge(merged, a))
    expect(merged).toEqual(merge(merged, b))
  })

  it('converges across three devices, including equal timestamps and deleted records', () => {
    vi.useFakeTimers().setSystemTime(new Date('2026-12-25T12:00:00Z'))
    const source = fresh()
    const task = add(source, '共享事项')
    const removed = add(source, '过时事项')
    const a = structuredClone(source)
    const b = structuredClone(source)
    const c = structuredClone(source)
    edit(a.tasks[0], { title: '设备甲' })
    edit(b.tasks[0], { title: '设备乙' })
    expect(a.tasks[0].updatedAt).toBe(b.tasks[0].updatedAt)
    edit(c.tasks[1], { deleted: true })
    const independent = add(b, '乙新增')
    a.assets = ['assets/' + crypto.randomUUID() + '.png']
    b.assets = [...a.assets, 'assets/' + crypto.randomUUID() + '.jpg']
    a.quota = { capturedAt: '2026-12-25T12:00:00.000Z', plan: 'plus', windows: [] }
    c.quota = { capturedAt: '2026-12-25T12:01:00.000Z', plan: 'pro', windows: [] }
    const merged = merge(merge(a, b), c)
    expect(merged).toEqual(merge(c, merge(b, a)))
    expect(merged).toEqual(merge(a, merge(b, c)))
    expect(merged).toEqual(merge(merged, merged))
    expect(merged).toEqual(merge(merged, source))
    expect(merged.quota).toEqual(c.quota)
    expect(merged.assets).toHaveLength(2)
    expect(merged.tasks.find((t) => t.id === removed.id)?.deleted).toBe(true)
    expect(new Set(liveTasks(merged).map((t) => t.id))).toEqual(new Set([task.id, independent.id]))
    expect(dbSchema.parse(merged)).toEqual(merged)
  })
})
