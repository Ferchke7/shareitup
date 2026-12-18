import React, { useEffect, useState } from 'react'
import { Folder, FileText, Plus, Download, History, Pencil, Trash2, Search, Terminal, Lock, Sparkles } from 'lucide-react'
import { api, Note, NoteCategory } from '../lib/api'
import { useI18n } from '../i18n'
import { Avatar, Badge, Kbd, Modal } from '../components/UI'
import { OutlineEditor } from '../components/OutlineEditor'

const CATEGORY_COLORS = ['#8b5cf6', '#38bdf8', '#34d399', '#fbbf24', '#f87171', '#6366f1', '#ec4899', '#64748b']

const DOC_TEMPLATES = {
  bash: {
    title: 'Bash & Recon',
    desc: 'Commands, flags & findings',
    label: 'Шпаргалка Bash / Команды (Pentest & Dev)',
    md: `## Цель / Target\n\nКороткое описание задачи, хоста или инструмента.\n\n## Команды / Recon & Setup\n\n\`\`\`bash\n# Пример: быстрый скан портов\nnmap -sC -sV -oN scan.txt 10.10.10.10\n\`\`\`\n\n\`\`\`bash\n# Пример: перебор директорий\nffuf -u http://target/FUZZ -w /usr/share/wordlists/dirb/common.txt\n\`\`\`\n\n## Находки и выводы\n\n- [ ] Что сработало и почему\n- [ ] Что проверить дальше\n`,
  },
  blank: {
    title: 'Standard Note',
    desc: 'Clean prose + [[wikilinks]]',
    label: 'Стандартная заметка / Standard note',
    md: `## Обзор / Overview\n\nЗаписывайте сюда ключевые идеи и связывайте документы через [[Название документа]].\n\n- [ ] Ключевой пункт 1\n- [ ] Ключевой пункт 2\n`,
  },
  study: {
    title: 'Study Summary',
    desc: 'Key idea, code & team Q&A',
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
  const { t, locale } = useI18n()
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
    <div className="flex flex-col h-full bg-[var(--bg-canvas)]">
      {/* 51px Breadcrumb / Action Bar (matches Figma screen 10) */}
      <div className="h-[51px] px-5 border-b border-[var(--border-default)] flex items-center justify-between gap-2 shrink-0 text-[13px] text-[var(--text-secondary)]">
        <div className="flex items-center gap-2">
          <span>{t('teamLabel')}</span>
          <span className="text-[var(--text-tertiary)]">/</span>
          <span className="text-[var(--text-primary)] font-medium">{t('knowledgeBase')}</span>
          {isGuest && (
            <Badge tone="warning">
              <Lock size={11} className="mr-1" /> {t('guestReadOnly')}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-2">
          <a
            href={`/api/v1/vault/export?team_id=${teamId}`}
            className="h-8 px-2.5 rounded-md text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] inline-flex items-center gap-1.5"
          >
            <Download size={14} /> <span className="hidden sm:inline">{t('exportLabel')}</span>
          </a>
          {!isGuest && (
            <button
              onClick={() => {
                setNewCol(collection || categories[0]?.name || 'General')
                setShowNew(true)
              }}
              className="h-8 px-3 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Plus size={14} /> {t('newNote')}
            </button>
          )}
        </div>
      </div>

      {/* Centered Paper Canvas (matches Figma screen 10) */}
      <div className="flex-1 overflow-y-auto px-6 sm:px-8 py-10 sm:py-12">
        <div className="max-w-[780px] mx-auto space-y-6">
          <div className="space-y-1.5">
            <h1 className="text-[32px] font-bold tracking-[-0.03em] text-[var(--text-primary)] leading-tight">
              {t('knowledgeBase')}
            </h1>
            <p className="text-[14px] text-[var(--text-secondary)]">
              {t('kbSubtitle')}
            </p>
          </div>

          {/* Search & Topic Filter Row */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 flex-1 min-w-[240px] max-w-[440px] h-10 px-3.5 rounded-lg border border-[var(--border-default)] focus-within:border-[var(--accent)] bg-[var(--bg-canvas)]">
              <input
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder={t('searchTitleBodyPlaceholder')}
                className="flex-1 bg-transparent text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] outline-none"
              />
              {searchQ && (
                <button onClick={() => setSearchQ('')} className="text-xs text-[var(--text-tertiary)] hover:text-[var(--text-primary)]">
                  ×
                </button>
              )}
            </div>
            <select
              value={collection}
              onChange={(e) => setCollection(e.target.value)}
              className="h-10 px-3 rounded-lg border border-transparent hover:bg-[var(--bg-hover)] bg-transparent text-[13px] font-medium text-[var(--text-primary)] outline-none cursor-pointer"
            >
              <option value="">{t('allTopics')}</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.name} className="bg-[var(--bg-surface)]">
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          {/* Clean 3-Column Table */}
          <div className="pt-2">
            <div className="grid grid-cols-[1fr_140px_110px] gap-4 pb-2.5 border-b border-[var(--border-default)] text-[12px] text-[var(--text-tertiary)]">
              <span>{t('colMaterial')}</span>
              <span className="hidden sm:block">{t('colTopic')}</span>
              <span className="text-right">{t('colUpdated')}</span>
            </div>

            {notes.length === 0 ? (
              <div className="py-12 text-center text-[13px] text-[var(--text-tertiary)] space-y-3">
                <p>
                  {collection ? t('noMaterialsInTopic') : t('noMaterialsYet')}
                </p>
                {!isGuest && (
                  <button
                    onClick={() => {
                      setNewCol(collection || categories[0]?.name || 'General')
                      setShowNew(true)
                    }}
                    className="h-9 px-4 rounded-lg bg-[var(--accent)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Plus size={14} /> {t('newNote')}
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-default)]">
                {notes.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => openNote(n.id)}
                    className="w-full py-4 grid grid-cols-[1fr_auto] sm:grid-cols-[1fr_140px_110px] gap-4 items-center text-left hover:bg-[var(--bg-sidebar)]/60 -mx-2 px-2 rounded-lg transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-[15px] font-semibold text-[var(--text-primary)] truncate">
                        {n.title}
                      </div>
                      <div className="text-[12.5px] text-[var(--text-secondary)] mt-0.5 truncate">
                        {n.folder_name || n.collection || t('generalFolder')} / {t('versionLabel')} {n.latest_rev_num || 1}
                      </div>
                    </div>
                    <div className="hidden sm:block text-[13px] text-[var(--text-secondary)] truncate">
                      {n.folder_name || n.collection || '—'}
                    </div>
                    <div className="text-[13px] text-[var(--text-secondary)] text-right whitespace-nowrap">
                      {new Date(n.updated_at).toLocaleDateString(locale === 'ko' ? 'ko-KR' : locale === 'ru' ? 'ru-RU' : 'en-US', { day: 'numeric', month: 'short' })}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {showNew && (
        <Modal
          size="lg"
          noBodyPadding
          eyebrow={
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
              <Folder size={13} className="text-[var(--accent-text)]" />
              <span>Vault</span>
              <span className="text-[var(--text-tertiary)]">›</span>
              <span className="text-[var(--text-primary)]">{newCol || categories[0]?.name || 'Engineering'}</span>
            </span>
          }
          badge={<Badge tone="success">Live Yjs</Badge>}
          onClose={() => setShowNew(false)}
        >
          <form onSubmit={createNote} className="flex flex-col">
            <div className="px-5 sm:px-6 pt-5 pb-4 space-y-4">
              <input
                required
                autoFocus
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Untitled note… e.g. Nmap & Recon Cheatsheet"
                className="w-full ui-composer-title text-[var(--text-primary)]"
              />

              {/* Starter Blueprint Cards */}
              <div className="space-y-2">
                <div className="ui-section-label">Starter Blueprint</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      ['bash', Terminal],
                      ['blank', FileText],
                      ['study', Sparkles],
                    ] as [keyof typeof DOC_TEMPLATES, React.ComponentType<{ size?: number; className?: string }>][]
                  ).map(([k, Icon]) => {
                    const active = newTemplate === k
                    const tpl = DOC_TEMPLATES[k]
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setNewTemplate(k)}
                        className={`p-3 rounded-xl border text-left transition-all ${
                          active
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--text-primary)]'
                            : 'bg-[var(--bg-subtle)]/60 border-[var(--border-default)] hover:border-[var(--border-strong)] text-[var(--text-secondary)]'
                        }`}
                      >
                        <div className={`flex items-center gap-1.5 text-xs font-semibold ${active ? 'text-[var(--accent-text)]' : 'text-[var(--text-primary)]'}`}>
                          <Icon size={13} />
                          <span>{tpl.title}</span>
                        </div>
                        <div className="text-[11px] text-[var(--text-tertiary)] mt-1 leading-snug">{tpl.desc}</div>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Instant Markdown Skeleton Preview */}
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-app)] px-3.5 py-2.5">
                <pre className="text-[11.5px] leading-relaxed font-mono text-[var(--text-secondary)] whitespace-pre-wrap line-clamp-5 m-0">
                  {DOC_TEMPLATES[newTemplate].md.trim()}
                </pre>
              </div>
            </div>

            {/* Flush Obsidian Footer Bar */}
            <div className="px-5 sm:px-6 py-3 border-t border-[var(--border-default)] bg-[var(--bg-sidebar)] flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <select
                  value={newCol}
                  onChange={(e) => setNewCol(e.target.value)}
                  className="h-8 pl-2.5 pr-7 rounded-lg text-xs font-medium"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <Badge tone="neutral">{newCol === 'My drafts' ? 'Private' : 'Team'}</Badge>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowNew(false)}
                  className="h-8 px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-primary)]"
                >
                  {t('cancel')}
                </button>
                <button className="h-8 px-3.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium inline-flex items-center gap-1.5">
                  <span>{t('create')}</span>
                  <Kbd className="!bg-white/15 !border-white/25 !text-white/90 !py-0.5">↵</Kbd>
                </button>
              </div>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Create / Edit Vault Category */}
      {catModal && (
        <Modal
          noBodyPadding
          eyebrow={
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
              <Folder size={13} style={{ color: catColor }} />
              <span>{catModal.mode === 'edit' ? 'Редактировать категорию' : t('newCategory')}</span>
            </span>
          }
          onClose={() => setCatModal(null)}
        >
          <form onSubmit={saveCategory} className="flex flex-col">
            <div className="px-5 sm:px-6 pt-5 pb-4 space-y-4">
              {catErr && <div className="p-2.5 rounded-lg bg-[var(--danger-soft)] text-[var(--danger)] text-xs">{catErr}</div>}
              <input
                required
                autoFocus
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="Pentest & Red Team…"
                className="w-full ui-composer-title text-[var(--text-primary)]"
              />
              <input
                value={catDesc}
                onChange={(e) => setCatDesc(e.target.value)}
                placeholder="Команды, чеклисты, конспекты по сетям и CTF (необязательно)"
                className="w-full h-9 px-3 text-xs"
              />
              <div className="space-y-2">
                <div className="ui-section-label">Цвет папки</div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  {CATEGORY_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setCatColor(hex)}
                      className={`w-6 h-6 rounded-full transition-transform ${
                        catColor === hex ? 'ring-2 ring-offset-2 ring-offset-[var(--bg-surface)] ring-[var(--text-primary)] scale-110' : 'hover:scale-105'
                      }`}
                      style={{ background: hex }}
                    />
                  ))}
                </div>
              </div>
            </div>
            <div className="px-5 sm:px-6 py-3 border-t border-[var(--border-default)] bg-[var(--bg-sidebar)] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCatModal(null)}
                className="h-8 px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-medium"
              >
                {t('cancel')}
              </button>
              <button className="h-8 px-3.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium inline-flex items-center gap-1.5">
                <span>{catModal.mode === 'edit' ? t('save') : t('create')}</span>
                <Kbd className="!bg-white/15 !border-white/25 !text-white/90 !py-0.5">↵</Kbd>
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
