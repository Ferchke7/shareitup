import React, { useEffect, useState } from 'react'
import { Folder, FileText, Plus, Download, History, Pencil, Trash2, Search, Terminal, Lock } from 'lucide-react'
import { api, Note, NoteCategory } from '../lib/api'
import { useI18n } from '../i18n'
import { Avatar, Badge, Modal } from '../components/UI'
import { OutlineEditor } from '../components/OutlineEditor'

const CATEGORY_COLORS = ['#0b6bde', '#7c4ddb', '#14a44d', '#d98a00', '#dc2626', '#0ea5e9', '#db2777', '#64748b']

const DOC_TEMPLATES = {
  blank: {
    label: 'Стандартная заметка / Standard note',
    md: `## Обзор / Overview\n\nЗаписывайте сюда ключевые идеи и связывайте документы через [[Название документа]].\n\n- [ ] Ключевой пункт 1\n- [ ] Ключевой пункт 2\n`,
  },
  bash: {
    label: 'Шпаргалка Bash / Команды (Pentest & Dev)',
    md: `## Цель / Target\n\nКороткое описание задачи, хоста или инструмента.\n\n## Команды / Recon & Setup\n\n\`\`\`bash\n# Пример: быстрый скан портов\nnmap -sC -sV -oN scan.txt 10.10.10.10\n\`\`\`\n\n\`\`\`bash\n# Пример: перебор директорий\nffuf -u http://target/FUZZ -w /usr/share/wordlists/dirb/common.txt\n\`\`\`\n\n## Находки и выводы\n\n- [ ] Что сработало и почему\n- [ ] Что проверить дальше\n`,
  },
  study: {
    label: 'Конспект по теме / Study summary',
    md: `## Главная идея\n\n1–2 предложения своими словами.\n\n## Примеры и практика\n\n\`\`\`bash\n# Команда или фрагмент кода\n\`\`\`\n\n## Вопросы команде\n\n- [ ] Разобрать на созвоне\n`,
  },
} as const

export function LibraryAndEditorPage({
  teamId,
  myRole = 'editor',
  initialNoteId,
  userName,
}: {
  teamId: string
  myRole?: string
  initialNoteId?: string
  userName?: string
}) {
  const { t } = useI18n()
  const isGuest = myRole === 'guest' || myRole === 'observer'

  const [categories, setCategories] = useState<NoteCategory[]>([])
  const [notes, setNotes] = useState<Note[]>([])
  const [collection, setCollection] = useState('')
  const [searchQ, setSearchQ] = useState('')
  const [activeNote, setActiveNote] = useState<Note | null>(null)

  // New Note modal
  const [showNew, setShowNew] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newCol, setNewCol] = useState('')
  const [newTemplate, setNewTemplate] = useState<keyof typeof DOC_TEMPLATES>('bash')

  // Create / Edit Category modal
  const [catModal, setCatModal] = useState<{ mode: 'create' | 'edit'; cat?: NoteCategory } | null>(null)
  const [catName, setCatName] = useState('')
  const [catColor, setCatColor] = useState('#0b6bde')
  const [catDesc, setCatDesc] = useState('')
  const [catErr, setCatErr] = useState('')

  const load = async () => {
    const [cats, list] = await Promise.all([
      api.categories(teamId).catch(() => []),
      api.notes(teamId, { collection, q: searchQ }),
    ])
    setCategories(cats)
    setNotes(list)
    if (!newCol && cats.length > 0) setNewCol(cats[0].name)
  }

  useEffect(() => {
    load()
  }, [teamId, collection, searchQ])

  useEffect(() => {
    if (initialNoteId) {
      api.getNote(initialNoteId).then(setActiveNote).catch(() => {})
    }
  }, [initialNoteId])

  const openNote = async (id: string) => {
    const n = await api.getNote(id)
    setActiveNote(n)
  }

  const createNote = async (e: React.FormEvent) => {
    e.preventDefault()
    const col = newCol || categories[0]?.name || 'Engineering'
    const n = await api.createNote({
      team_id: teamId,
      title: newTitle,
      collection: col,
      markdown: DOC_TEMPLATES[newTemplate].md,
      visibility: col === 'My drafts' ? 'private' : 'team',
      commit_message: 'Created document',
    })
    setNewTitle('')
    setShowNew(false)
    await load()
    openNote(n.id)
  }

  const openCreateCategory = () => {
    setCatErr('')
    setCatName('')
    setCatColor('#0b6bde')
    setCatDesc('')
    setCatModal({ mode: 'create' })
  }

  const openEditCategory = (cat: NoteCategory, e: React.MouseEvent) => {
    e.stopPropagation()
    setCatErr('')
    setCatName(cat.name)
    setCatColor(cat.color || '#0b6bde')
    setCatDesc(cat.description || '')
    setCatModal({ mode: 'edit', cat })
  }

  const saveCategory = async (e: React.FormEvent) => {
    e.preventDefault()
    setCatErr('')
    try {
      if (catModal?.mode === 'edit' && catModal.cat) {
        const updated = await api.updateCategory(catModal.cat.id, {
          name: catName,
          color: catColor,
          description: catDesc,
        })
        if (collection === catModal.cat.name) {
          setCollection(updated.name)
        }
      } else {
        const created = await api.createCategory({
          team_id: teamId,
          name: catName,
          color: catColor,
          description: catDesc,
        })
        setNewCol(created.name)
      }
      setCatModal(null)
      await load()
    } catch (ex: unknown) {
      setCatErr(ex instanceof Error ? ex.message : 'Error')
    }
  }

  const handleDeleteCategory = async (cat: NoteCategory, e: React.MouseEvent) => {
    e.stopPropagation()
    if (!window.confirm(`Удалить категорию «${cat.name}»? Документы внутри останутся в «Все документы».`)) return
    await api.deleteCategory(cat.id)
    if (collection === cat.name) setCollection('')
    await load()
  }

  if (activeNote) {
    return (
      <OutlineEditor
        note={activeNote}
        currentUserName={userName}
        readOnly={isGuest}
        categories={categories}
        breadcrumb={activeNote.collection}
        onBack={() => {
          setActiveNote(null)
          load()
        }}
        onOpenNote={(id) => openNote(id)}
        onSaved={(updated) => {
          setActiveNote(updated)
          setNotes((prev) => prev.map((n) => (n.id === updated.id ? { ...n, ...updated } : n)))
        }}
      />
    )
  }

  return (
    <div className="flex flex-col h-full">
      <div className="h-12 md:h-[52px] px-4 md:px-6 border-b border-[var(--border-default)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium">{t('library')}</span>
          {isGuest && (
            <Badge tone="warning">
              <Lock size={11} className="mr-1" /> {t('guestReadOnly')}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-2">
          <a
            href={`/api/v1/vault/export?team_id=${teamId}`}
            className="h-8 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)]"
          >
            <Download size={14} /> <span className="hidden sm:inline">{t('exportVault')}</span>
          </a>
          {!isGuest && (
            <>
              <button
                onClick={openCreateCategory}
                className="h-8 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Folder size={14} className="text-[var(--accent)]" /> <span className="hidden sm:inline">{t('newCategory')}</span>
              </button>
              <button
                onClick={() => {
                  setNewCol(collection || categories[0]?.name || 'Engineering')
                  setShowNew(true)
                }}
                className="h-8 px-3 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Plus size={14} /> {t('newNote')}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8 space-y-5">
        {/* Search bar + Filter status */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-1 min-w-[220px] max-w-md h-9 px-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]">
            <Search size={14} className="text-[var(--text-tertiary)] shrink-0" />
            <input
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Поиск по базе знаний, bash-командам, заметкам…"
              className="flex-1 bg-transparent text-xs outline-none"
            />
            {searchQ && (
              <button onClick={() => setSearchQ('')} className="text-[11px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]">
                ×
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setCollection('')}
              className={`h-8 px-3 rounded-lg text-xs font-medium border transition-colors ${
                collection === ''
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                  : 'bg-[var(--bg-surface)] border-[var(--border-default)] text-[var(--text-secondary)]'
              }`}
            >
              {t('allCategories')} ({notes.length})
            </button>
          </div>
        </div>

        {/* Custom + Starter Categories Grid */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
          {categories.map((cat) => {
            const active = collection === cat.name
            return (
              <div
                key={cat.id}
                onClick={() => setCollection(active ? '' : cat.name)}
                className={`group p-3.5 md:p-4 rounded-xl border text-left transition-colors cursor-pointer relative ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-sm min-w-0">
                    <Folder size={16} style={{ color: cat.color || 'var(--accent)' }} className="shrink-0" />
                    <span className="truncate">{cat.name}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Badge tone="neutral">{cat.note_count}</Badge>
                    {!isGuest && (
                      <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 transition-opacity">
                        <button
                          type="button"
                          onClick={(e) => openEditCategory(cat, e)}
                          title="Edit category"
                          className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
                        >
                          <Pencil size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => handleDeleteCategory(cat, e)}
                          title="Delete category"
                          className="p-1 rounded hover:bg-[var(--danger-soft)] text-[var(--danger)]"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                {cat.description && (
                  <p className="text-[11px] text-[var(--text-tertiary)] mt-1.5 line-clamp-1">{cat.description}</p>
                )}
              </div>
            )
          })}

          {!isGuest && (
            <button
              onClick={openCreateCategory}
              className="p-3.5 md:p-4 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-sidebar)]/60 hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/30 text-left transition-colors flex flex-col justify-center"
            >
              <div className="flex items-center gap-2 font-semibold text-sm text-[var(--accent)]">
                <Plus size={16} /> {t('newCategory')}
              </div>
              <div className="text-[11px] text-[var(--text-tertiary)] mt-1">
                Напр.: Pentest, Linux / Bash, Сети
              </div>
            </button>
          )}
        </div>

        {/* Notes List */}
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] divide-y divide-[var(--border-default)]">
          {notes.length === 0 ? (
            <div className="p-8 text-center text-sm text-[var(--text-tertiary)] space-y-2">
              <p>
                {collection
                  ? `В категории «${collection}» пока нет документов.`
                  : `Документов пока нет. Создайте общую заметку или шпаргалку команд для команды.`}
              </p>
              {!isGuest && (
                <button
                  onClick={() => {
                    setNewCol(collection || categories[0]?.name || 'Engineering')
                    setShowNew(true)
                  }}
                  className="h-8 px-3 rounded-md bg-[var(--accent)] text-white text-xs font-medium inline-flex items-center gap-1"
                >
                  <Plus size={13} /> {t('newNote')}
                </button>
              )}
            </div>
          ) : (
            notes.map((n) => (
              <button
                key={n.id}
                onClick={() => openNote(n.id)}
                className="w-full px-4 md:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[var(--bg-subtle)] text-left"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <FileText size={16} className="text-[var(--accent)] mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium truncate">{n.title}</span>
                      <Badge tone="neutral">{n.collection}</Badge>
                      {n.markdown?.includes('```') && (
                        <Badge tone="purple">
                          <Terminal size={10} className="mr-1" /> code/bash
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-2 flex-wrap text-xs text-[var(--text-tertiary)] mt-0.5">
                      <Avatar name={n.author_name} src={n.author_avatar_url} size={16} />
                      <span>{n.author_name}</span>
                      {n.last_commit_msg && <span className="truncate max-w-[240px]">· “{n.last_commit_msg}”</span>}
                      {n.item_title && <Badge tone="accent">{n.item_title}</Badge>}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {n.revision_count > 0 && (
                    <span className="hidden sm:inline-flex items-center gap-1 text-xs font-mono">
                      <span className="text-[var(--success)]">+{n.last_added}</span>
                      <span className="text-[var(--danger)]">-{n.last_removed}</span>
                    </span>
                  )}
                  <Badge tone="neutral">
                    <History size={11} className="mr-1" /> {n.revision_count || 1}
                  </Badge>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Modal: New Document */}
      {showNew && (
        <Modal title={t('newNote')} onClose={() => setShowNew(false)}>
          <form onSubmit={createNote} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">{t('title')}</label>
              <input
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Напр.: Nmap & Recon шпаргалка"
                className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
              />
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Категория / Category</label>
                <select
                  value={newCol}
                  onChange={(e) => setNewCol(e.target.value)}
                  className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Шаблон / Template</label>
                <select
                  value={newTemplate}
                  onChange={(e) => setNewTemplate(e.target.value as keyof typeof DOC_TEMPLATES)}
                  className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
                >
                  {(Object.keys(DOC_TEMPLATES) as (keyof typeof DOC_TEMPLATES)[]).map((k) => (
                    <option key={k} value={k}>
                      {DOC_TEMPLATES[k].label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowNew(false)} className="h-9 px-4 rounded-md border border-[var(--border-strong)] text-sm">
                {t('cancel')}
              </button>
              <button className="h-9 px-4 rounded-md bg-[var(--accent)] text-white text-sm font-medium">{t('create')}</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Create / Edit Custom Category */}
      {catModal && (
        <Modal
          title={catModal.mode === 'edit' ? 'Редактировать категорию' : t('newCategory')}
          subtitle="Создайте раздел общей базы знаний команды (например: Pentest, Linux / Bash, Сети, Web)"
          onClose={() => setCatModal(null)}
        >
          <form onSubmit={saveCategory} className="space-y-4">
            {catErr && <div className="p-2.5 rounded-lg bg-[var(--danger-soft)] text-[var(--danger)] text-xs">{catErr}</div>}
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Название категории</label>
              <input
                required
                autoFocus
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="Напр.: Pentest / Bash"
                className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Короткое описание (необязательно)</label>
              <input
                value={catDesc}
                onChange={(e) => setCatDesc(e.target.value)}
                placeholder="Команды, чеклисты, конспекты по сетям и CTF"
                className="w-full h-9 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Цвет папки</label>
              <div className="flex items-center gap-2 flex-wrap">
                {CATEGORY_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setCatColor(hex)}
                    className={`w-6 h-6 rounded-full transition-transform ${
                      catColor === hex ? 'ring-2 ring-offset-2 ring-[var(--text-primary)] scale-110' : 'hover:scale-105'
                    }`}
                    style={{ background: hex }}
                  />
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setCatModal(null)} className="h-9 px-4 rounded-md border border-[var(--border-strong)] text-sm">
                {t('cancel')}
              </button>
              <button className="h-9 px-4 rounded-md bg-[var(--accent)] text-white text-sm font-medium">
                {catModal.mode === 'edit' ? t('save') : t('create')}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
