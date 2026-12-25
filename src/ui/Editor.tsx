import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import { Bold, Heading2, ImagePlus, Italic, List, ListTodo, PencilLine, Check } from 'lucide-react'
import { display, applyMarkdown, taskRows } from '../core/markdown'
import { toggle, type Page } from '../core/model'
import { mutate, notify, useStore, error } from './state'
import { assetRead, importImage } from './bridge'
import { Checkbox } from './common'

function Picture({ src, alt }: { src: string; alt: string }) {
  const { db } = useStore()
  const [image, set] = useState('')
  let path = ''
  try {
    path = decodeURIComponent(src).replace(/^\.\//, '')
  } catch {}
  const allowed = db.assets.includes(path)
  useEffect(() => {
    set('')
    if (!allowed) return
    let alive = true
    void assetRead(path)
      .then((v) => {
        if (v && alive) set('data:image/' + path.split('.').at(-1) + ';base64,' + v)
      })
      .catch(error)
    return () => {
      alive = false
    }
  }, [path, allowed])
  return image ? (
    <img src={image} alt={alt} />
  ) : (
    <span className="unloaded">
      {alt || '图片'} · {allowed ? '读取中' : '仅显示本地图片'}
    </span>
  )
}
export type EditorAPI = { flush: () => boolean }
export const Editor = forwardRef<EditorAPI, { page: Page }>(function Editor({ page }, ref) {
  const { db, settings } = useStore()
  const { text, order } = display(db, page)
  const key = 'draft:' + page.id
  const [restored] = useState<{ base: string; value: string } | null>(() => {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    try {
      return JSON.parse(raw)
    } catch {
      return null
    }
  })
  const [draft, set] = useState(restored?.value ?? text)
  const [editing, mode] = useState(!text || !!restored)
  const [warning, warn] = useState('')
  const baseline = useRef(restored?.base ?? text)
  const area = useRef<HTMLTextAreaElement>(null)
  const upload = useRef<HTMLInputElement>(null)
  const dirty = editing && draft !== baseline.current
  useEffect(() => {
    if (editing && !dirty && text !== baseline.current) {
      baseline.current = text
      set(text)
    }
  }, [dirty, editing, text])
  const rows = taskRows(text)
  function change(value: string) {
    set(value)
    try {
      if (value === baseline.current) localStorage.removeItem(key)
      else localStorage.setItem(key, JSON.stringify({ value, base: baseline.current }))
    } catch {
      warn('本地草稿空间不足，请及时保存')
    }
  }
  function flush(overwrite = false) {
    if (!dirty) return true
    if (!overwrite && text !== baseline.current) {
      warn('其他位置已修改此页，请选择要保留的版本')
      return false
    }
    const ok = mutate((d) => applyMarkdown(d, d.pages.find((v) => v.id === page.id)!, draft))
    if (ok) {
      baseline.current = draft
      localStorage.removeItem(key)
      warn('')
      mode(false)
    }
    return ok
  }
  useImperativeHandle(ref, () => ({ flush }))
  function preview(overwrite = false) {
    if (flush(overwrite)) mode(false)
  }
  function insert(prefix: string, suffix = '', sample = '') {
    const el = area.current
    if (!el) return
    const { selectionStart: a, selectionEnd: b, value } = el
    const selected = value.slice(a, b) || sample
    if (['- [ ] ', '- ', '## '].includes(prefix) && a && value[a - 1] !== '\n') prefix = '\n' + prefix
    change(value.slice(0, a) + prefix + selected + suffix + value.slice(b))
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(a + prefix.length, a + prefix.length + selected.length)
    })
  }
  async function image(file: File) {
    try {
      const path = await importImage(file, settings.folder)
      if (!area.current) return
      mutate((d) => {
        d.assets.push(path)
      })
      insert(
        '![' + (file.name.replace(/[\[\]\r\n]/g, '') || '图片') + '](./' + path.replaceAll(' ', '%20') + ')',
      )
    } catch (e) {
      error(e)
    }
  }
  const tools = [
    { Icon: Heading2, title: '标题', prefix: '## ' },
    { Icon: Bold, title: '加粗', prefix: '**', suffix: '**' },
    { Icon: Italic, title: '斜体', prefix: '*', suffix: '*' },
    { Icon: List, title: '无序列表', prefix: '- ' },
    { Icon: ListTodo, title: '待办框', prefix: '- [ ] ' },
  ]
  return (
    <div className="editor">
      <div className="toolbar">
        {editing ? (
          <>
            {tools.map(({ Icon, title, prefix, suffix }) => (
              <button
                key={title}
                className="icon"
                title={title}
                aria-label={title}
                onClick={() => insert(prefix, suffix)}
              >
                <Icon />
              </button>
            ))}
            <button
              className="icon"
              title="插入图片"
              aria-label="插入图片"
              onClick={() => upload.current?.click()}
            >
              <ImagePlus />
            </button>
            <input
              type="file"
              accept="image/*"
              hidden
              ref={upload}
              onChange={(e) => {
                if (e.target.files?.[0]) void image(e.target.files[0])
                e.target.value = ''
              }}
            />
            <span>{dirty ? '草稿已保留' : ''}</span>
            <button className="plain" onClick={() => preview()}>
              <Check />
              完成
            </button>
          </>
        ) : (
          <>
            <span>Markdown 预览</span>
            <button
              className="plain"
              onClick={() => {
                baseline.current = text
                set(text)
                mode(true)
              }}
            >
              <PencilLine />
              编辑
            </button>
          </>
        )}
      </div>
      {editing ? (
        <>
          {warning && (
            <div className="warning">
              {warning}
              <button
                onClick={() => {
                  localStorage.removeItem(key)
                  warn('')
                  mode(false)
                }}
              >
                使用外部版本
              </button>
              <button onClick={() => preview(true)}>保留草稿</button>
            </div>
          )}
          <textarea
            ref={area}
            autoFocus
            aria-label="Markdown 编辑器"
            spellCheck={false}
            value={draft}
            placeholder={'在这里写下想法…\n\n输入 - [ ] 创建待办，也可以直接粘贴图片。'}
            onChange={(e) => change(e.target.value)}
            onDrop={(e) => {
              if (e.dataTransfer.files.length) {
                e.preventDefault()
                void image(e.dataTransfer.files[0])
              }
            }}
            onPaste={(e) => {
              if (e.clipboardData.files.length) {
                e.preventDefault()
                void image(e.clipboardData.files[0])
              }
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.metaKey || e.ctrlKey) {
                const key = e.key.toLowerCase()
                if (['b', 'i', 's', 'enter'].includes(key)) {
                  e.preventDefault()
                  if (key === 'b') insert('**', '**')
                  else if (key === 'i') insert('*', '*')
                  else preview()
                }
              }
            }}
          />
        </>
      ) : (
        <article
          onDoubleClick={() => {
            baseline.current = text
            set(text)
            mode(true)
          }}
        >
          <Markdown
            remarkPlugins={[gfm]}
            components={{
              a: ({ children, href }) => (
                <button className="md-link" title={href} onClick={() => notify(href || '本地链接')}>
                  {children}
                </button>
              ),
              img: ({ src, alt }) => <Picture src={typeof src === 'string' ? src : ''} alt={alt || ''} />,
              input: () => null,
              li: ({ node, children, className }) => {
                const item = order[rows.findIndex((r) => r.index + 1 === node?.position?.start.line)]
                return (
                  <li className={className}>
                    {item && (
                      <Checkbox
                        checked={!!item.doneAt}
                        title={item.title}
                        onChange={() => mutate((d) => toggle(d, d.tasks.find((t) => t.id === item.id)!))}
                      />
                    )}
                    {children}
                  </li>
                )
              },
            }}
          >
            {text}
          </Markdown>
        </article>
      )}
    </div>
  )
})
