import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as Y from 'yjs'
import { useEditor, EditorContent, BubbleMenu } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Collaboration from '@tiptap/extension-collaboration'
import CollaborationCursor from '@tiptap/extension-collaboration-cursor'
import Placeholder from '@tiptap/extension-placeholder'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import Link from '@tiptap/extension-link'
import Table from '@tiptap/extension-table'
import TableRow from '@tiptap/extension-table-row'
import TableCell from '@tiptap/extension-table-cell'
import TableHeader from '@tiptap/extension-table-header'
import Highlight from '@tiptap/extension-highlight'
import Typography from '@tiptap/extension-typography'
import {
  Bold,
  Italic,
  Strikethrough,
  Code,
  Highlighter,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  CheckSquare,
  Quote,
  FileCode2,
  Table as TableIcon,
  Minus,
  Link2,
  History,
  Save,
  RotateCcw,
  ArrowLeft,
  Plus,
  Check,
  FileText,
  GitCommitHorizontal,
  Loader2,
  AlertCircle,
  Wifi,
  WifiOff,
  Terminal,
  Copy,
  Lock,
  Play,
  Pause,
} from 'lucide-react'
import { api, DiffResult, Note, NoteCategory, NoteRevision } from '../lib/api'
import { htmlToMarkdown, markdownToHtml } from '../lib/markdown'
import { CollabPeer, CollabProvider, CollabStatus } from '../lib/collabProvider'
import { useI18n } from '../i18n'
import { formatUnitSliceHuman, unitShort } from '../lib/apsHuman'
import { Avatar, Badge } from './UI'

export interface OutlineEditorProps {
  note: Note
  currentUserName?: string
  readOnly?: boolean
  categories?: NoteCategory[]
  breadcrumb?: string
  onBack?: () => void
  onOpenNote?: (noteId: string) => void
  onSaved?: (updated: Note) => void
  /** Optional: when editing inside a Track Subject/Item, allow updating page/unit & 0-100% in Split Focus Mode */
  linkedItemProgress?: {
    trackId: string
    itemId: string
    itemTitle: string
    currentPercent: number
    unitSize?: number
    bookStartUnit?: number
    bookEndUnit?: number
    todayTargetUnit?: number
    planningUnit?: string
    autoStartTimer?: boolean
    onProgressUpdated?: () => void
  }
}

// Keyed wrapper ensures a clean Y.Doc + CollabProvider + Tiptap instance per document
export function OutlineEditor(props: OutlineEditorProps) {
  return <OutlineEditorInner key={props.note.id} {...props} />
}

function OutlineEditorInner({
  note,
  currentUserName = 'Teammate',
  readOnly = false,
  categories,
  breadcrumb,
  onBack,
  onOpenNote,
  onSaved,
  linkedItemProgress,
}: OutlineEditorProps) {
  const { t, locale } = useI18n()
  const [view, setView] = useState<'edit' | 'history'>('edit')
  const [rawMode, setRawMode] = useState(false)
  const [title, setTitle] = useState(note.title)
  const [markdown, setMarkdown] = useState(note.markdown)
  const [visibility, setVisibility] = useState<'private' | 'track' | 'team'>(note.visibility)
  const [collection, setCollection] = useState(note.collection)
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null)
  const [commitMsg, setCommitMsg] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved')
  const [savedToast, setSavedToast] = useState('')
  const [showSlash, setShowSlash] = useState(false)
  const [serifMode, setSerifMode] = useState(() => localStorage.getItem('shareitup_serif') === '1')
  const [activePopover, setActivePopover] = useState<null | 'props' | 'history' | 'related' | 'share'>(null)
  const [showFormatBar, setShowFormatBar] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [publishNotice, setPublishNotice] = useState('')

  useEffect(() => {
    if (!activePopover) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setActivePopover(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [activePopover])

  // Real-time collaboration state
  const [collabStatus, setCollabStatus] = useState<CollabStatus>('connecting')
  const [peers, setPeers] = useState<CollabPeer[]>([])

  // Stable Yjs doc & WebSocket provider for this note instance
  const ydoc = useMemo(() => new Y.Doc(), [])
  const provider = useMemo(() => new CollabProvider(note.id, ydoc), [note.id, ydoc])

  // Refs for race-free auto-save & live sync
  const draftRef = useRef({ title: note.title, markdown: note.markdown, visibility: note.visibility, collection: note.collection })
  const noteMetaRef = useRef(note)
  noteMetaRef.current = note
  const linkedRef = useRef(linkedItemProgress)
  linkedRef.current = linkedItemProgress
  const onSavedRef = useRef(onSaved)
  onSavedRef.current = onSaved

  const dirtyRef = useRef(false)
  const inFlightRef = useRef(false)
  const rerunAutosaveRef = useRef(false)
  const autosaveTimerRef = useRef<number | null>(null)
  const suppressAutosaveRef = useRef(false)
  const seedPendingRef = useRef(false)
  const didSeedRef = useRef(false)
  const rawDirtyRef = useRef(false)

  // Optional inline progress update + Split Focus Companion Drawer (Pomodoro + Page Tracker)
  const [updatePctEnabled, setUpdatePctEnabled] = useState(false)
  const [newPct, setNewPct] = useState(linkedItemProgress?.currentPercent ?? 0)
  const [focusDrawerOpen, setFocusDrawerOpen] = useState(() => Boolean(linkedItemProgress))
  const [timerSeconds, setTimerSeconds] = useState(25 * 60)
  const [timerRunning, setTimerRunning] = useState(() => Boolean(linkedItemProgress?.autoStartTimer))
  const [savingPageProgress, setSavingPageProgress] = useState(false)

  const itemUnitSize = Math.max(1, linkedItemProgress?.unitSize || 100)
  const itemBookEnd = linkedItemProgress?.bookEndUnit && linkedItemProgress.bookEndUnit > 0
    ? linkedItemProgress.bookEndUnit
    : itemUnitSize
  const itemBookOffset = Math.max(0, itemBookEnd - itemUnitSize)
  const itemBookStart = linkedItemProgress?.bookStartUnit && linkedItemProgress.bookStartUnit > 0
    ? linkedItemProgress.bookStartUnit
    : itemBookOffset + 1

  const pctToBookUnit = useCallback(
    (pctVal: number) => {
      if (pctVal <= 0) return Math.round(itemBookOffset)
      return Math.min(Math.round(itemBookEnd), Math.round(itemBookOffset + (itemUnitSize * pctVal) / 100))
    },
    [itemBookEnd, itemBookOffset, itemUnitSize],
  )

  const [pageInput, setPageInput] = useState<number>(() => pctToBookUnit(linkedItemProgress?.currentPercent ?? 0))

  useEffect(() => {
    setPageInput(pctToBookUnit(linkedItemProgress?.currentPercent ?? 0))
  }, [linkedItemProgress?.itemId, linkedItemProgress?.currentPercent, pctToBookUnit])

  useEffect(() => {
    if (!timerRunning) return
    const id = window.setInterval(() => {
      setTimerSeconds((s) => {
        if (s <= 1) {
          setTimerRunning(false)
          return 0
        }
        return s - 1
      })
    }, 1000)
    return () => window.clearInterval(id)
  }, [timerRunning])

  const adjustPageTo = (nextUnitVal: number) => {
    const clamped = Math.max(Math.round(itemBookOffset), Math.min(Math.round(itemBookEnd), Math.round(nextUnitVal)))
    setPageInput(clamped)
    const computedPct = Math.max(0, Math.min(100, Math.round(((clamped - itemBookOffset) / itemUnitSize) * 100)))
    setNewPct(computedPct)
  }

  const saveQuickPageProgress = async (overrideUnit?: number) => {
    if (!linkedItemProgress || readOnly || savingPageProgress) return
    const targetU = overrideUnit !== undefined ? overrideUnit : pageInput
    const clampedU = Math.max(Math.round(itemBookOffset), Math.min(Math.round(itemBookEnd), Math.round(targetU)))
    const computedPct = Math.max(0, Math.min(100, Math.round(((clampedU - itemBookOffset) / itemUnitSize) * 100)))
    setPageInput(clampedU)
    setNewPct(computedPct)
    setSavingPageProgress(true)
    try {
      if (dirtyRef.current) {
        await performAutosave(false)
      }
      const uLbl = unitShort(linkedItemProgress.planningUnit || 'pages', locale)
      await api.updateProgress(linkedItemProgress.trackId, linkedItemProgress.itemId, {
        percent: computedPct,
        comment: `${clampedU} ${uLbl} (${computedPct}%)`,
        note_id: note.id,
        note_title: draftRef.current.title || title,
        revision_num: noteMetaRef.current.latest_rev_num || 1,
      })
      linkedItemProgress.onProgressUpdated?.()
      setSavedToast(`${t('saved')} · ${clampedU} ${uLbl} (${computedPct}%)`)
      window.setTimeout(() => setSavedToast(''), 2400)
    } finally {
      setSavingPageProgress(false)
    }
  }

  // Git History & Diff state
  const [revisions, setRevisions] = useState<NoteRevision[]>([])
  const [selectedRev, setSelectedRev] = useState<number>(0)
  const [compareFrom, setCompareFrom] = useState<number>(0)
  const [diff, setDiff] = useState<DiffResult | null>(null)
  const [restoring, setRestoring] = useState(false)

  const performAutosave = useCallback(async (keepalive = false) => {
    if (readOnly) return
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current)
      autosaveTimerRef.current = null
    }
    if (!dirtyRef.current) return
    if (inFlightRef.current) {
      rerunAutosaveRef.current = true
      return
    }
    inFlightRef.current = true
    dirtyRef.current = false
    setSaveStatus('saving')
    const curNote = noteMetaRef.current
    const curDraft = draftRef.current
    const curLinked = linkedRef.current
    try {
      const updated = await api.updateNote(
        curNote.id,
        {
          title: curDraft.title.trim() || 'Untitled',
          markdown: curDraft.markdown,
          visibility: curDraft.visibility,
          collection: curDraft.collection || curNote.collection,
          track_id: curNote.track_id || curLinked?.trackId || '',
          item_id: curNote.item_id || curLinked?.itemId || '',
          item_title: curNote.item_title || curLinked?.itemTitle || '',
          autosave: true,
        },
        keepalive ? { keepalive: true } : undefined
      )
      onSavedRef.current?.({ ...updated, backlinks: curNote.backlinks })
      if (!dirtyRef.current) {
        setSaveStatus('saved')
      }
    } catch {
      dirtyRef.current = true
      setSaveStatus('error')
    } finally {
      inFlightRef.current = false
      if (rerunAutosaveRef.current && dirtyRef.current) {
        rerunAutosaveRef.current = false
        void performAutosave(false)
      }
    }
  }, [readOnly])

  const scheduleAutosave = useCallback(() => {
    if (readOnly) return
    dirtyRef.current = true
    setSaveStatus('saving')
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current)
    // Live edits already stream instantaneously over the persistent binary Yjs WebSocket;
    // coalesce DB snapshot flushes to 3s pauses so we don't spam HTTP PUTs on every keystroke!
    autosaveTimerRef.current = window.setTimeout(() => {
      void performAutosave(false)
    }, 3000)
  }, [performAutosave, readOnly])

  const editor = useEditor({
    editable: !readOnly,
    extensions: [
      StarterKit.configure({
        history: false, // Yjs handles collaborative undo/redo
        heading: { levels: [1, 2, 3] },
      }),
      Collaboration.configure({
        document: ydoc,
      }),
      CollaborationCursor.configure({
        provider,
        user: {
          name: currentUserName,
          color: '#0b6bde',
        },
      }),
      Placeholder.configure({
        placeholder: 'Start writing… Type # for headings, - for lists, [ ] for tasks, ``` for code, or click + Insert',
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Link.configure({ openOnClick: false }),
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
      Highlight,
      Typography,
    ],
    onUpdate: ({ editor: ed }) => {
      const md = htmlToMarkdown(ed.getHTML())
      setMarkdown(md)
      draftRef.current.markdown = md
    },
  })

  const editorRef = useRef(editor)
  editorRef.current = editor

  const runSeedIfReady = useCallback(() => {
    const ed = editorRef.current
    if (!ed || didSeedRef.current) return
    didSeedRef.current = true
    seedPendingRef.current = false
    const frag = ydoc.getXmlFragment('default')
    if (frag.length === 0 && noteMetaRef.current.markdown.trim() !== '') {
      suppressAutosaveRef.current = true
      ed.commands.setContent(markdownToHtml(noteMetaRef.current.markdown), false)
      suppressAutosaveRef.current = false
    }
    provider.sendInitialSeed()
  }, [ydoc, provider])

  // If seeder signal arrived before editor finished mounting, seed now
  useEffect(() => {
    if (editor && seedPendingRef.current) {
      runSeedIfReady()
    }
  }, [editor, runSeedIfReady])

  // Trigger auto-save ONLY on local edits (remote Yjs updates never overwrite or double-save)
  useEffect(() => {
    const onYUpdate = (_upd: Uint8Array, origin: unknown) => {
      if (origin === 'remote' || origin === 'seed' || suppressAutosaveRef.current) {
        // Still keep markdown / TOC in sync for remote edits
        const ed = editorRef.current
        if (ed) {
          const md = htmlToMarkdown(ed.getHTML())
          setMarkdown(md)
          draftRef.current.markdown = md
        }
        return
      }
      const ed = editorRef.current
      if (ed) {
        const md = htmlToMarkdown(ed.getHTML())
        setMarkdown(md)
        draftRef.current.markdown = md
      }
      scheduleAutosave()
    }
    ydoc.on('update', onYUpdate)
    return () => {
      ydoc.off('update', onYUpdate)
    }
  }, [ydoc, scheduleAutosave])

  // Connect real-time WebSocket collaboration room
  useEffect(() => {
    provider.setCallbacks({
      onStatus: setCollabStatus,
      onPeers: setPeers,
      onMyColor: (color) => {
        editorRef.current?.commands.updateUser({ name: currentUserName, color })
      },
      onSeedNeeded: () => {
        if (editorRef.current) {
          runSeedIfReady()
        } else {
          seedPendingRef.current = true
        }
      },
      onSynced: () => {
        didSeedRef.current = true
        const ed = editorRef.current
        if (ed) {
          const md = htmlToMarkdown(ed.getHTML())
          setMarkdown(md)
          draftRef.current.markdown = md
        }
      },
      onMeta: (meta) => {
        if (meta.title !== undefined && meta.title !== draftRef.current.title) {
          setTitle(meta.title)
          draftRef.current.title = meta.title
        }
        if (meta.visibility && (meta.visibility === 'private' || meta.visibility === 'track' || meta.visibility === 'team')) {
          setVisibility(meta.visibility)
          draftRef.current.visibility = meta.visibility
        }
      },
      onSaved: (ev) => {
        if (!dirtyRef.current) setSaveStatus('saved')
        const cur = noteMetaRef.current
        onSavedRef.current?.({
          ...cur,
          title: draftRef.current.title,
          markdown: draftRef.current.markdown,
          visibility: draftRef.current.visibility,
          latest_rev_num: ev.revNum,
          revision_count: Math.max(cur.revision_count || 1, ev.revNum),
          last_added: ev.added,
          last_removed: ev.removed,
          last_commit_msg: ev.commitMsg,
          updated_at: new Date().toISOString(),
        })
      },
    })
    provider.connect()

    // Offline fallback: if WS didn't connect within 2.5s, seed locally so editing always works
    const fallbackTimer = window.setTimeout(() => {
      if (!didSeedRef.current && editorRef.current) {
        const frag = ydoc.getXmlFragment('default')
        if (frag.length === 0 && noteMetaRef.current.markdown.trim() !== '') {
          didSeedRef.current = true
          suppressAutosaveRef.current = true
          editorRef.current.commands.setContent(markdownToHtml(noteMetaRef.current.markdown), false)
          suppressAutosaveRef.current = false
        }
      }
    }, 2500)

    return () => {
      window.clearTimeout(fallbackTimer)
      provider.disconnect()
    }
  }, [provider, ydoc, currentUserName, runSeedIfReady])

  // Flush unsaved edits on tab close / unmount
  useEffect(() => {
    const onUnload = () => {
      if (dirtyRef.current) {
        void performAutosave(true)
      }
    }
    window.addEventListener('beforeunload', onUnload)
    return () => {
      window.removeEventListener('beforeunload', onUnload)
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current)
      if (dirtyRef.current) {
        void performAutosave(true)
      }
    }
  }, [performAutosave])

  useEffect(() => {
    if (linkedItemProgress) setNewPct(linkedItemProgress.currentPercent)
  }, [linkedItemProgress?.itemId, linkedItemProgress?.currentPercent])

  // Load revisions & diff when entering History view
  const loadHistory = async (targetRev?: number, fromRev?: number) => {
    const revs = await api.noteRevisions(note.id)
    setRevisions(revs)
    if (revs.length > 0) {
      const to = targetRev ?? revs[0].rev_num
      const from = fromRev !== undefined ? fromRev : Math.max(0, to - 1)
      setSelectedRev(to)
      setCompareFrom(from)
      const d = await api.noteDiff(note.id, from, to)
      setDiff(d)
    } else {
      setDiff(null)
    }
  }

  useEffect(() => {
    if (view === 'history') loadHistory()
  }, [view, note.id])

  const handleSave = async () => {
    if (readOnly) return
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current)
      autosaveTimerRef.current = null
    }
    setSaving(true)
    setSaveStatus('saving')
    try {
      const finalMd = rawMode ? markdown : editor ? htmlToMarkdown(editor.getHTML()) : markdown
      draftRef.current = { title, markdown: finalMd, visibility, collection }
      dirtyRef.current = false
      const progressLabel =
        linkedItemProgress && updatePctEnabled
          ? `${linkedItemProgress.itemTitle}: ${linkedItemProgress.currentPercent}% → ${newPct}%`
          : ''
      const updated = await api.updateNote(note.id, {
        title: title.trim() || 'Untitled',
        markdown: finalMd,
        visibility,
        collection: collection || note.collection,
        track_id: note.track_id || linkedItemProgress?.trackId || '',
        item_id: note.item_id || linkedItemProgress?.itemId || '',
        item_title: note.item_title || linkedItemProgress?.itemTitle || '',
        commit_message: commitMsg.trim() || (progressLabel ? `Updated notes (${progressLabel})` : 'Updated document'),
        progress_label: progressLabel,
        autosave: false,
      })

      if (linkedItemProgress && updatePctEnabled) {
        await api.updateProgress(linkedItemProgress.trackId, linkedItemProgress.itemId, {
          percent: newPct,
          comment: commitMsg.trim() || `Updated "${updated.title}" (rev #${updated.latest_rev_num})`,
          note_id: updated.id,
          note_title: updated.title,
          revision_num: updated.latest_rev_num,
        })
        linkedItemProgress.onProgressUpdated?.()
        setUpdatePctEnabled(false)
      }

      setCommitMsg('')
      setSaveStatus('saved')
      setSavedToast(`Saved rev #${updated.latest_rev_num} (+${updated.last_added} / -${updated.last_removed})`)
      setTimeout(() => setSavedToast(''), 2800)
      onSaved?.({ ...updated, backlinks: note.backlinks })
    } catch {
      dirtyRef.current = true
      setSaveStatus('error')
    } finally {
      setSaving(false)
    }
  }

  const handleBack = async () => {
    if (dirtyRef.current) await performAutosave(false)
    onBack?.()
  }

  const handleOpenHistory = async () => {
    if (dirtyRef.current) await performAutosave(false)
    setView('history')
  }

  const handleOpenLinkedNote = async (id: string) => {
    if (dirtyRef.current) await performAutosave(false)
    onOpenNote?.(id)
  }

  // Ctrl+S / Cmd+S shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        handleSave()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const handleRestore = async (revNum: number) => {
    if (readOnly) return
    setRestoring(true)
    try {
      const restored = await api.restoreNote(note.id, revNum)
      setTitle(restored.title)
      setMarkdown(restored.markdown)
      draftRef.current = { title: restored.title, markdown: restored.markdown, visibility: restored.visibility, collection: restored.collection }
      dirtyRef.current = false
      provider.sendMeta({ title: restored.title, visibility: restored.visibility })
      if (editor) {
        suppressAutosaveRef.current = true
        editor.commands.setContent(markdownToHtml(restored.markdown), false)
        suppressAutosaveRef.current = false
      }
      setSaveStatus('saved')
      onSaved?.(restored)
      setView('edit')
      setSavedToast(`Restored rev #${revNum} as rev #${restored.latest_rev_num}`)
      setTimeout(() => setSavedToast(''), 2800)
    } finally {
      setRestoring(false)
    }
  }

  const toggleRawMode = () => {
    if (rawMode && editor) {
      if (rawDirtyRef.current) {
        // Pushing raw Markdown edits back into Yjs broadcasts cleanly to all collaborators
        editor.commands.setContent(markdownToHtml(markdown), false)
        rawDirtyRef.current = false
      }
    } else if (!rawMode && editor) {
      const md = htmlToMarkdown(editor.getHTML())
      setMarkdown(md)
      draftRef.current.markdown = md
      rawDirtyRef.current = false
    }
    setRawMode(!rawMode)
  }

  // Extract headings for Outline-style "On this page" TOC
  const headings = useMemo(() => {
    return markdown
      .split('\n')
      .filter((l) => /^#{1,3}\s+/.test(l))
      .map((l) => {
        const m = l.match(/^(#{1,3})\s+(.*)$/)!
        return { level: m[1].length, text: m[2].trim() }
      })
  }, [markdown])

  // Extract fenced code / bash snippets for 1-click copy in the right sidebar
  const codeSnippets = useMemo(() => {
    const out: { lang: string; code: string }[] = []
    const re = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g
    let m: RegExpExecArray | null
    while ((m = re.exec(markdown)) !== null) {
      const code = m[2].trim()
      if (code) out.push({ lang: m[1] || 'bash', code })
    }
    return out
  }, [markdown])

  // Deduplicate active collaborators by userId for clean avatar stack
  const uniquePeers = useMemo(() => {
    const map = new Map<string, CollabPeer>()
    for (const p of peers) {
      if (!map.has(p.userId)) map.set(p.userId, p)
    }
    return Array.from(map.values())
  }, [peers])

  const insertBlock = (action: string) => {
    if (!editor) return
    const c = editor.chain().focus()
    switch (action) {
      case 'h1': c.toggleHeading({ level: 1 }).run(); break
      case 'h2': c.toggleHeading({ level: 2 }).run(); break
      case 'h3': c.toggleHeading({ level: 3 }).run(); break
      case 'bullet': c.toggleBulletList().run(); break
      case 'ordered': c.toggleOrderedList().run(); break
      case 'task': c.toggleTaskList().run(); break
      case 'code': c.toggleCodeBlock().run(); break
      case 'bash':
        c.insertContent({
          type: 'codeBlock',
          attrs: { language: 'bash' },
          content: [{ type: 'text', text: '# command\n' }],
        }).run()
        break
      case 'quote': c.toggleBlockquote().run(); break
      case 'table': c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(); break
      case 'hr': c.setHorizontalRule().run(); break
      case 'wiki': c.insertContent('[[Note Title]] ').run(); break
    }
    setShowSlash(false)
  }

  const activeRevObj = revisions.find((r) => r.rev_num === selectedRev)

  return (
    <div className="flex flex-col h-full bg-[var(--bg-canvas)]">
      {/* Outline-style Top Bar */}
      <div className="min-h-[52px] px-4 md:px-6 py-2 border-b border-[var(--border-default)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 text-sm min-w-0">
          {onBack && (
            <button onClick={handleBack} className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0">
              <ArrowLeft size={15} />
              <span className="hidden sm:inline">{breadcrumb || t('library')}</span>
            </button>
          )}
          {onBack && <span className="text-[var(--text-tertiary)]">/</span>}
          <span className="font-medium truncate max-w-[160px] sm:max-w-[240px]">{title || 'Untitled'}</span>

          {/* Save status pill */}
          {saveStatus === 'saving' && (
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-tertiary)] shrink-0">
              <Loader2 size={12} className="animate-spin text-[var(--accent)]" />
              <span className="hidden sm:inline">{t('saving')}</span>
            </span>
          )}
          {saveStatus === 'saved' && (
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--success)] shrink-0">
              <Check size={12} />
              <span className="hidden sm:inline">{t('saved')}</span>
            </span>
          )}
          {saveStatus === 'error' && (
            <button
              onClick={() => performAutosave(false)}
              className="inline-flex items-center gap-1 text-[11px] text-[var(--danger)] hover:underline shrink-0"
            >
              <AlertCircle size={12} /> {t('saveFailed')} · {t('retry')}
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Live Collaboration Presence Indicator & Collaborator Avatars */}
          <div className="flex items-center gap-1.5 pr-1">
            {uniquePeers.length > 0 && (
              <div className="flex items-center -space-x-1.5" title={uniquePeers.map((p) => p.name).join(', ')}>
                {uniquePeers.slice(0, 5).map((p) => (
                  <div
                    key={p.userId}
                    title={p.name}
                    className="w-6 h-6 rounded-full text-[10px] font-bold text-white flex items-center justify-center ring-2 ring-[var(--bg-canvas)] shadow-xs"
                    style={{ background: p.color }}
                  >
                    {p.name.slice(0, 2).toUpperCase()}
                  </div>
                ))}
              </div>
            )}
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                collabStatus === 'connected'
                  ? 'bg-[var(--success-soft)] text-[var(--success)]'
                  : collabStatus === 'connecting'
                  ? 'bg-[var(--warning-soft)] text-[var(--warning)]'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-tertiary)]'
              }`}
              title={uniquePeers.length > 1 ? `${uniquePeers.length} ${t('editingNow')}` : t('liveSync')}
            >
              {collabStatus === 'offline' ? <WifiOff size={11} /> : <Wifi size={11} />}
              <span className="hidden sm:inline">
                {collabStatus === 'connected'
                  ? uniquePeers.length > 1
                    ? `${uniquePeers.length} ${t('liveSync')}`
                    : t('liveSync')
                  : collabStatus === 'connecting'
                  ? t('connecting')
                  : t('offline')}
              </span>
            </span>
          </div>

          {/* Clean Redesign Top Actions: T | История | Связи | Поделиться */}
          {saveStatus === 'saving' && (
            <span className="text-xs text-[var(--text-tertiary)]">{t('saving')}</span>
          )}
          {saveStatus === 'error' && (
            <button
              type="button"
              onClick={() => void performAutosave(false)}
              className="text-xs text-[var(--danger)] hover:underline"
            >
              {t('notSavedRetry')}
            </button>
          )}
          {view === 'history' ? (
            <button
              type="button"
              onClick={() => setView('edit')}
              className="h-8 px-3 rounded-md border border-[var(--border-default)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              {t('backToEditor')}
            </button>
          ) : (
            <div className="flex items-center gap-1 relative">
              {!readOnly && (
                <button
                  type="button"
                  title={t('formatting')}
                  onClick={() => setShowFormatBar((v) => !v)}
                  className={`h-8 w-8 rounded-md inline-flex items-center justify-center text-xs font-serif font-semibold transition-colors ${
                    showFormatBar
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  T
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const next = activePopover === 'history' ? null : 'history'
                  setActivePopover(next)
                  if (next === 'history') {
                    api.noteRevisions(note.id).then(setRevisions).catch(() => {})
                  }
                }}
                className={`h-8 px-2.5 rounded-md inline-flex items-center gap-1.5 text-xs font-medium transition-colors ${
                  activePopover === 'history'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <History size={14} /> {t('history')}
              </button>
              <button
                type="button"
                title={t('linksAndToc')}
                onClick={() => setActivePopover((v) => (v === 'related' ? null : 'related'))}
                className={`h-8 w-8 rounded-md inline-flex items-center justify-center transition-colors ${
                  activePopover === 'related'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <Link2 size={14} />
              </button>
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => {
                    setPublishNotice('')
                    setActivePopover((v) => (v === 'share' ? null : 'share'))
                  }}
                  className="h-8 px-3 rounded-md bg-[var(--accent-soft)] text-[var(--accent-text)] hover:opacity-90 text-xs font-semibold inline-flex items-center gap-1.5 transition-opacity"
                >
                  {t('share')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setFocusDrawerOpen((v) => !v)}
                className={`hidden lg:inline-flex h-8 px-2.5 rounded-md items-center gap-1 text-xs font-medium transition-colors ${
                  focusDrawerOpen
                    ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    : 'text-[var(--accent-text)] hover:bg-[var(--accent-soft)]'
                }`}
              >
                {focusDrawerOpen ? t('hideDrawerBtn') : t('showFocusDrawerBtn')}
              </button>
            </div>
          )}
          {readOnly && (
            <Badge tone="warning">
              <Lock size={11} className="mr-1" /> {t('guestReadOnly')}
            </Badge>
          )}

          {view === 'history' && !readOnly && activeRevObj && activeRevObj.rev_num < (revisions[0]?.rev_num || 1) && (
            <button
              onClick={() => handleRestore(activeRevObj.rev_num)}
              disabled={restoring}
              className="h-8 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-xs font-medium inline-flex items-center gap-1.5"
            >
              <RotateCcw size={13} /> {t('restoreVersion')} #{activeRevObj.rev_num}
            </button>
          )}
        </div>
      </div>

      {savedToast && (
        <div className="px-6 py-1.5 bg-[var(--success-soft)] text-[var(--success)] text-xs font-medium flex items-center gap-1.5 border-b border-[var(--border-default)]">
          <Check size={13} /> {savedToast}
        </div>
      )}

      {/* VIEW 1: SPLIT FOCUS MODE — CLEAN OBSIDIAN EDITOR + OPTIONAL RIGHT FOCUS & PAGE COMPANION */}
      {view === 'edit' && (
        <div className="flex-1 min-h-0 flex overflow-hidden relative">
          <div className="flex flex-col flex-1 min-w-0 min-h-0 overflow-hidden relative">
            {/* Collapsible Formatting Bar (hidden by default, toggled via T button) */}
            {showFormatBar && !rawMode && !readOnly && editor && (
              <div className="px-4 md:px-6 py-1.5 border-b border-[var(--border-default)] bg-[var(--bg-sidebar)]/60 flex items-center gap-1 overflow-x-auto shrink-0 relative">
                <button
                  type="button"
                  onClick={() => setShowSlash(!showSlash)}
                  className="h-7 px-2 rounded-md bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-medium inline-flex items-center gap-1 mr-1 shrink-0"
                >
                  <Plus size={13} /> Insert
                </button>
                {[
                  [Heading1, () => editor.chain().focus().toggleHeading({ level: 1 }).run(), editor.isActive('heading', { level: 1 }), 'H1'],
                  [Heading2, () => editor.chain().focus().toggleHeading({ level: 2 }).run(), editor.isActive('heading', { level: 2 }), 'H2'],
                  [Heading3, () => editor.chain().focus().toggleHeading({ level: 3 }).run(), editor.isActive('heading', { level: 3 }), 'H3'],
                  [Bold, () => editor.chain().focus().toggleBold().run(), editor.isActive('bold'), 'Bold'],
                  [Italic, () => editor.chain().focus().toggleItalic().run(), editor.isActive('italic'), 'Italic'],
                  [Strikethrough, () => editor.chain().focus().toggleStrike().run(), editor.isActive('strike'), 'Strike'],
                  [Highlighter, () => editor.chain().focus().toggleHighlight().run(), editor.isActive('highlight'), 'Highlight'],
                  [Code, () => editor.chain().focus().toggleCode().run(), editor.isActive('code'), 'Inline code'],
                  [List, () => editor.chain().focus().toggleBulletList().run(), editor.isActive('bulletList'), 'Bullets'],
                  [ListOrdered, () => editor.chain().focus().toggleOrderedList().run(), editor.isActive('orderedList'), 'Numbered'],
                  [CheckSquare, () => editor.chain().focus().toggleTaskList().run(), editor.isActive('taskList'), 'Checklist'],
                  [Quote, () => editor.chain().focus().toggleBlockquote().run(), editor.isActive('blockquote'), 'Quote'],
                  [FileCode2, () => editor.chain().focus().toggleCodeBlock().run(), editor.isActive('codeBlock'), 'Code block'],
                  [TableIcon, () => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(), editor.isActive('table'), 'Table'],
                  [Minus, () => editor.chain().focus().setHorizontalRule().run(), false, 'Divider'],
                ].map(([Icon, fn, active, lbl], i) => {
                  const Ic = Icon as React.ComponentType<{ size?: number }>
                  return (
                    <button
                      key={i}
                      type="button"
                      title={lbl as string}
                      onClick={fn as () => void}
                      className={`p-1.5 rounded-md transition-colors shrink-0 ${
                        active ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <Ic size={15} />
                    </button>
                  )
                })}
                <button
                  type="button"
                  onClick={() => insertBlock('bash')}
                  className="ml-1 h-7 px-2 rounded-md text-xs font-medium bg-[var(--purple-soft)] text-[var(--purple)] hover:opacity-90 inline-flex items-center gap-1 shrink-0"
                >
                  <Terminal size={12} /> {t('insertBash')}
                </button>
                <button
                  type="button"
                  onClick={() => insertBlock('wiki')}
                  title={t('noteLinkTitle')}
                  className="p-1.5 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors shrink-0"
                >
                  <Link2 size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSerifMode((v) => {
                      const next = !v
                      localStorage.setItem('shareitup_serif', next ? '1' : '0')
                      return next
                    })
                  }}
                  title={t('serifModeTitle')}
                  className={`ml-1 h-7 px-2 rounded-md text-xs font-serif transition-colors shrink-0 ${
                    serifMode
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                      : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  Aa
                </button>
              </div>
            )}

            {/* Floating Obsidian /Slash Command Popover */}
            {showSlash && !rawMode && (
              <div className="mx-4 mt-2 w-full max-w-[340px] rounded-xl ui-popover overflow-hidden z-30">
                <div className="px-3.5 py-2 border-b border-[var(--border-default)] bg-[var(--bg-sidebar)] flex items-center justify-between text-[11px]">
                  <span className="font-mono font-medium text-[var(--accent-text)]">/insert</span>
                  <span className="text-[var(--text-tertiary)]">{t('insertBlock')}</span>
                </div>
                <div className="p-1.5 space-y-2 max-h-72 overflow-y-auto">
                  <div>
                    <div className="px-2.5 py-1 ui-section-label">Code &amp; Callouts</div>
                    <div className="space-y-0.5">
                      {(
                        [
                          ['bash', 'Bash / Recon Snippet', Terminal, '```bash'],
                          ['code', 'Code block', FileCode2, '```'],
                          ['quote', 'Obsidian Callout', Quote, '>[!tip]'],
                          ['wiki', 'Link Vault Note', Link2, '[[note]]'],
                        ] as const
                      ).map(([k, l, Icon, hint]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => insertBlock(k)}
                          className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--accent-soft)] text-left text-xs transition-colors group"
                        >
                          <span className="flex items-center gap-2 text-[var(--text-primary)] font-medium">
                            <Icon size={14} className="text-[var(--accent-text)]" />
                            <span>{l}</span>
                          </span>
                          <span className="font-mono text-[10.5px] text-[var(--text-tertiary)] group-hover:text-[var(--accent-text)]">
                            {hint}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="px-2.5 py-1 ui-section-label">Structure &amp; Lists</div>
                    <div className="space-y-0.5">
                      {(
                        [
                          ['h1', 'Heading 1', Heading1, '#'],
                          ['h2', 'Heading 2', Heading2, '##'],
                          ['h3', 'Heading 3', Heading3, '###'],
                          ['task', 'Task Checklist', CheckSquare, '- [ ]'],
                          ['bullet', 'Bullet list', List, '-'],
                          ['ordered', 'Numbered list', ListOrdered, '1.'],
                          ['table', 'Table (3×3)', TableIcon, '/table'],
                          ['hr', 'Divider', Minus, '---'],
                        ] as const
                      ).map(([k, l, Icon, hint]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => insertBlock(k)}
                          className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--accent-soft)] text-left text-xs transition-colors group"
                        >
                          <span className="flex items-center gap-2 text-[var(--text-primary)] font-medium">
                            <Icon size={14} className="text-[var(--text-secondary)] group-hover:text-[var(--accent-text)]" />
                            <span>{l}</span>
                          </span>
                          <span className="font-mono text-[10.5px] text-[var(--text-tertiary)] group-hover:text-[var(--accent-text)]">
                            {hint}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Centered Outline Document Canvas */}
            <div className="flex-1 overflow-y-auto px-5 sm:px-10 lg:px-14 py-7 sm:py-10">
              <div className="max-w-[740px] mx-auto space-y-4">
                {/* Borderless Outline Document Title (synced live with collaborators) */}
                <input
                  value={title}
                  readOnly={readOnly}
                  onChange={(e) => {
                    if (readOnly) return
                    const next = e.target.value
                    setTitle(next)
                    draftRef.current.title = next
                    provider.sendMeta({ title: next })
                    scheduleAutosave()
                  }}
                  placeholder={t('untitled')}
                  className="w-full text-3xl sm:text-4xl font-bold tracking-[-0.025em] bg-transparent outline-none placeholder:text-[var(--text-tertiary)]"
                />

                {/* Clean Metadata + Linked Plan Chapter Pills (matches Figma 6:291 & 8:95) */}
                <div className="flex items-center gap-2 text-[12.5px] text-[var(--text-secondary)] flex-wrap">
                  {linkedItemProgress && (
                    <span className="px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] font-medium text-[11.5px]">
                      {t('linkedToPlanPrefix')} {linkedItemProgress.itemTitle} (
                      {formatUnitSliceHuman(itemBookStart, itemBookEnd, linkedItemProgress.planningUnit || 'pages', locale)})
                    </span>
                  )}
                  {(note.backlinks || []).slice(0, 2).map((bl) => (
                    <button
                      key={bl.id}
                      type="button"
                      onClick={() => handleOpenLinkedNote(bl.id)}
                      className="px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] font-medium text-[11.5px]"
                    >
                      [[{bl.title}]]
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setActivePopover((v) => (v === 'props' ? null : 'props'))}
                    className={`h-7 px-2 rounded-md inline-flex items-center gap-1.5 text-[12.5px] transition-colors ${
                      activePopover === 'props'
                        ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] font-medium'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <span>{t('properties')}</span>
                    <span className="text-[10px]">▾</span>
                  </button>
                  <span className="text-[var(--text-tertiary)]">·</span>
                  <span className="text-xs font-mono text-[var(--text-tertiary)]">
                    v{note.latest_rev_num || 1}
                  </span>
                </div>

                {/* Obsidian Floating BubbleMenu on text selection */}
                {!rawMode && !readOnly && editor && (
                  <BubbleMenu
                    editor={editor}
                    tippyOptions={{ duration: 120 }}
                    className="flex items-center gap-0.5 p-1 rounded-xl ui-popover"
                  >
                    {[
                      [Bold, () => editor.chain().focus().toggleBold().run(), editor.isActive('bold')],
                      [Italic, () => editor.chain().focus().toggleItalic().run(), editor.isActive('italic')],
                      [Strikethrough, () => editor.chain().focus().toggleStrike().run(), editor.isActive('strike')],
                      [Code, () => editor.chain().focus().toggleCode().run(), editor.isActive('code')],
                      [Highlighter, () => editor.chain().focus().toggleHighlight().run(), editor.isActive('highlight')],
                      [Heading2, () => editor.chain().focus().toggleHeading({ level: 2 }).run(), editor.isActive('heading', { level: 2 })],
                    ].map(([Ic, fn, active], idx) => {
                      const Icon = Ic as React.ComponentType<{ size?: number }>
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={fn as () => void}
                          className={`p-1.5 rounded-lg transition-colors ${
                            active
                              ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          <Icon size={14} />
                        </button>
                      )
                    })}
                  </BubbleMenu>
                )}

                {rawMode ? (
                  <textarea
                    value={markdown}
                    onChange={(e) => {
                      const next = e.target.value
                      setMarkdown(next)
                      draftRef.current.markdown = next
                      rawDirtyRef.current = true
                      scheduleAutosave()
                    }}
                    rows={20}
                    className="w-full p-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-sidebar)] font-mono text-sm leading-relaxed outline-none focus:border-[var(--accent)]"
                  />
                ) : (
                  <div className={`outline-prose pt-1 ${serifMode ? 'font-serif-read' : ''}`}>
                    <EditorContent editor={editor} />
                  </div>
                )}
              </div>
            </div>

            {/* 410px Floating Popovers (all closed by default, only 1 open at a time, Escape closes) */}
            {activePopover && (
              <div
                className="fixed inset-0 z-30"
                onClick={() => setActivePopover(null)}
              />
            )}

            {activePopover === 'props' && (
              <div className="absolute top-3 left-5 sm:left-10 z-40 w-[min(410px,calc(100%-2rem))] rounded-[13px] border border-[var(--border-default)] bg-[var(--bg-popover)] shadow-[var(--shadow-popover)] p-[18px] space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-[15px] font-semibold">{t('noteProperties')}</h3>
                  <button type="button" onClick={() => setActivePopover(null)} className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]">×</button>
                </div>
                <div className="space-y-2.5 text-[13px]">
                  <div className="flex items-center gap-3">
                    <span className="w-24 text-xs text-[var(--text-secondary)] shrink-0">{t('folderLabel')}</span>
                    {!readOnly && categories && categories.length > 0 ? (
                      <select
                        value={collection}
                        onChange={(e) => {
                          const nextCol = e.target.value
                          setCollection(nextCol)
                          draftRef.current.collection = nextCol
                          scheduleAutosave()
                        }}
                        className="flex-1 h-9 px-2.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] text-[13px] outline-none focus:border-[var(--accent)]"
                      >
                        {!categories.some((c) => c.name === collection) && <option value={collection}>{collection}</option>}
                        {categories.map((c) => (
                          <option key={c.id} value={c.name}>{c.name}</option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-[var(--text-primary)]">{collection}</span>
                    )}
                  </div>
                  {(note.item_title || linkedItemProgress?.itemTitle) && (
                    <div className="flex items-center gap-3">
                      <span className="w-24 text-xs text-[var(--text-secondary)] shrink-0">{t('taskLabel')}</span>
                      <span className="text-[var(--wikilink)] font-medium truncate">{note.item_title || linkedItemProgress?.itemTitle}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-3">
                    <span className="w-24 text-xs text-[var(--text-secondary)] shrink-0">{t('accessLabel')}</span>
                    {!readOnly ? (
                      <select
                        value={visibility}
                        onChange={(e) => {
                          const v = e.target.value as 'private' | 'track' | 'team'
                          setVisibility(v)
                          draftRef.current.visibility = v
                          provider.sendMeta({ visibility: v })
                          scheduleAutosave()
                        }}
                        className="flex-1 h-9 px-2.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] text-[13px] outline-none focus:border-[var(--accent)]"
                      >
                        <option value="private">{t('visPrivate')}</option>
                        <option value="track">{t('visTrack')}</option>
                        <option value="team">{t('visTeam')}</option>
                      </select>
                    ) : (
                      <span>{visibility}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="w-24 text-xs text-[var(--text-secondary)] shrink-0">{t('authorLabel')}</span>
                    <span className="text-[var(--text-primary)]">{note.author_name} · {new Date(note.updated_at).toLocaleString()}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="w-24 text-xs text-[var(--text-secondary)] shrink-0">{t('versionLabel')}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setActivePopover('history')
                        api.noteRevisions(note.id).then(setRevisions).catch(() => {})
                      }}
                      className="flex-1 flex items-center justify-between py-1 px-2 -mx-2 rounded-md hover:bg-[var(--bg-hover)] text-left"
                    >
                      <span className="inline-flex items-center gap-2">
                        <span>№ {note.latest_rev_num || 1}</span>
                        <span className="text-[var(--success)]">+{note.last_added}</span>
                        <span className="text-[var(--danger)]">−{note.last_removed}</span>
                      </span>
                      <History size={14} className="text-[var(--text-secondary)]" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activePopover === 'history' && (
              <div className="absolute top-3 right-5 z-40 w-[min(410px,calc(100%-2rem))] rounded-[13px] border border-[var(--border-default)] bg-[var(--bg-popover)] shadow-[var(--shadow-popover)] p-[18px] space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-[15px] font-semibold">{t('versionHistory')}</h3>
                  <button type="button" onClick={() => setActivePopover(null)} className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]">×</button>
                </div>
                {!readOnly && (
                  <div className="space-y-2.5">
                    <input
                      value={commitMsg}
                      onChange={(e) => setCommitMsg(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleSave()}
                      placeholder={t('whatChangedOptional')}
                      className="w-full h-9 px-3 rounded-lg border border-[var(--border-default)] focus:border-[var(--accent)] bg-[var(--bg-canvas)] text-[13px] outline-none"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={handleSave}
                        disabled={saving}
                        className="h-9 px-3.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-semibold"
                      >
                        {saving ? t('saving') : t('saveVersion')}
                      </button>
                    </div>
                  </div>
                )}
                <hr className="border-[var(--border-default)]" />
                <div className="max-h-56 overflow-y-auto space-y-1">
                  {revisions.length === 0 ? (
                    <div className="text-xs text-[var(--text-tertiary)] py-2">{t('versionLabel')} № {note.latest_rev_num || 1}</div>
                  ) : (
                    revisions.slice(0, 10).map((rev) => (
                      <button
                        key={rev.id}
                        type="button"
                        onClick={() => {
                          setActivePopover(null)
                          handleOpenHistory()
                        }}
                        className="w-full px-2 py-2 rounded-lg hover:bg-[var(--bg-hover)] flex items-center justify-between gap-2 text-left text-[13px]"
                      >
                        <span className="inline-flex items-center gap-2 min-w-0">
                          <GitCommitHorizontal size={14} className="text-[var(--text-tertiary)] shrink-0" />
                          <span className="truncate">№ {rev.rev_num} · {rev.commit_message || t('noComment')}</span>
                        </span>
                        <span className="text-[11px] text-[var(--text-tertiary)] shrink-0">
                          {new Date(rev.created_at).toLocaleDateString()}
                        </span>
                      </button>
                    ))
                  )}
                </div>
                <div className="pt-1 border-t border-[var(--border-default)] flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setActivePopover(null)
                      handleOpenHistory()
                    }}
                    className="text-xs text-[var(--accent-text)] hover:underline"
                  >
                    {t('openVersionDiff')}
                  </button>
                </div>
              </div>
            )}

            {activePopover === 'related' && (
              <div className="absolute top-3 right-5 z-40 w-[min(410px,calc(100%-2rem))] rounded-[13px] border border-[var(--border-default)] bg-[var(--bg-popover)] shadow-[var(--shadow-popover)] p-[18px] space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-[15px] font-semibold">{t('onThisPage')}</h3>
                  <button type="button" onClick={() => setActivePopover(null)} className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]">×</button>
                </div>
                {headings.length > 0 ? (
                  <div className="space-y-0.5 max-h-44 overflow-y-auto">
                    {headings.map((h, i) => (
                      <div
                        key={i}
                        style={{ paddingLeft: `${(h.level - 1) * 10}px` }}
                        className="py-1.5 px-2 rounded-md text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] truncate"
                      >
                        {h.text}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs text-[var(--text-tertiary)]">{t('noHeadingsYet')}</div>
                )}
                <hr className="border-[var(--border-default)]" />
                <h4 className="text-[14px] font-semibold">{t('linkedNotes')}</h4>
                <div className="space-y-1 max-h-44 overflow-y-auto">
                  {(!note.backlinks || note.backlinks.length === 0) && (!note.links || note.links.length === 0) ? (
                    <div className="text-xs text-[var(--text-tertiary)]">{t('noLinksYet')}</div>
                  ) : (
                    <>
                      {(note.backlinks || []).map((bl) => (
                        <button
                          key={bl.id}
                          type="button"
                          onClick={() => {
                            setActivePopover(null)
                            handleOpenLinkedNote(bl.id)
                          }}
                          className="w-full px-2 py-1.5 rounded-md hover:bg-[var(--bg-hover)] flex items-center gap-2 text-left text-[13px]"
                        >
                          <Link2 size={14} className="text-[var(--text-secondary)] shrink-0" />
                          <span className="truncate">{bl.title}</span>
                        </button>
                      ))}
                      {(note.links || []).map((lk, i) => (
                        <div key={i} className="px-2 py-1.5 text-[13px] text-[var(--wikilink)] flex items-center gap-2">
                          <Link2 size={14} className="shrink-0" />
                          <span className="truncate">{lk}</span>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              </div>
            )}

            {activePopover === 'share' && (
              <div className="absolute top-3 right-5 z-40 w-[min(410px,calc(100%-2rem))] rounded-[13px] border border-[var(--border-default)] bg-[var(--bg-popover)] shadow-[var(--shadow-popover)] p-[18px] space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-[15px] font-semibold">{t('share')}</h3>
                  <button type="button" onClick={() => setActivePopover(null)} className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]">×</button>
                </div>
                <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
                  {t('sharePublishDesc')} (№ {note.latest_rev_num || 1})
                </p>
                <div className="px-3 py-2 rounded-lg bg-[var(--bg-sidebar)] border border-[var(--border-default)] text-[13px] text-[var(--text-primary)]">
                  {t('knowledgeBase')} / {note.folder_name || collection || t('generalFolder')}
                </div>
                {publishNotice && (
                  <div className="text-xs text-[var(--success)]">{publishNotice}</div>
                )}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(window.location.href)
                      setPublishNotice(t('linkCopied'))
                    }}
                    className="h-9 px-3 rounded-lg text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                  >
                    {t('copyLink')}
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActivePopover(null)}
                      className="h-9 px-3 rounded-lg text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                    >
                      {t('cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={publishing}
                      onClick={async () => {
                        setPublishing(true)
                        setPublishNotice('')
                        try {
                          await api.publishNote(note.id, {
                            revision_id: note.latest_rev_id,
                            topic: note.folder_name || collection || 'General',
                          })
                          setPublishNotice(t('publishedToKb'))
                        } catch {
                          setPublishNotice(t('publishFailed'))
                        } finally {
                          setPublishing(false)
                        }
                      }}
                      className="h-9 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-semibold"
                    >
                      {publishing ? t('publishing') : t('publish')}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Mobile Sticky Page Progress Bar (< lg, matches Figma 9:158) */}
            {linkedItemProgress && !readOnly && (
              <div className="lg:hidden p-3 border-t border-[var(--border-default)] bg-[var(--bg-surface)] shrink-0">
                <div className="rounded-[14px] border-[1.5px] border-[var(--accent)] bg-[var(--bg-canvas)] p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                      {t('stoppedAtPageLabel')}{' '}
                      <span className="font-mono text-[var(--accent-text)]">
                        {pageInput} / {Math.round(itemBookEnd)} {unitShort(linkedItemProgress.planningUnit || 'pages', locale)}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setTimerRunning((v) => !v)}
                      className="px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] font-mono text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <span>
                        {String(Math.floor(timerSeconds / 60)).padStart(2, '0')}:{String(timerSeconds % 60).padStart(2, '0')}
                      </span>
                      {timerRunning ? <Pause size={11} /> : <Play size={11} />}
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => adjustPageTo(pageInput - 5)}
                      className="h-8 px-2.5 rounded-full bg-[var(--bg-subtle)] text-xs font-mono font-medium text-[var(--text-primary)]"
                    >
                      −5
                    </button>
                    <button
                      type="button"
                      onClick={() => adjustPageTo(linkedItemProgress.todayTargetUnit || itemBookEnd)}
                      className="h-8 px-3 rounded-full bg-[var(--success-soft)] text-[var(--success)] text-xs font-mono font-semibold"
                    >
                      {Math.round(linkedItemProgress.todayTargetUnit || itemBookEnd)} ({t('normReachedBadge')})
                    </button>
                    <button
                      type="button"
                      disabled={savingPageProgress}
                      onClick={() => saveQuickPageProgress()}
                      className="flex-1 h-8 px-3 rounded-[10px] ui-btn-primary text-white text-xs font-semibold"
                    >
                      {savingPageProgress ? '…' : t('save')} ✓
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* RIGHT COMPANION DRAWER: APS Focus Pomodoro + Tactile Page Tracker (lg+, matches Figma 6:315 & 8:95) */}
          {focusDrawerOpen && (
            <aside className="hidden lg:flex w-[332px] shrink-0 border-l border-[var(--border-default)] bg-[var(--bg-sidebar)] p-5 flex-col gap-4 overflow-y-auto">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono font-semibold tracking-[0.04em] text-[var(--accent-text)] uppercase">
                  {t('focusDrawerHeader')}
                </span>
                <button
                  type="button"
                  onClick={() => setFocusDrawerOpen(false)}
                  className="text-xs text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                >
                  {t('hideDrawerBtn')}
                </button>
              </div>

              {/* 1. Pomodoro Session Card */}
              <div className="rounded-[14px] bg-[var(--bg-surface)] border border-[var(--border-default)] p-4 flex flex-col items-center gap-3">
                <span className="px-2.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] text-[11px] font-medium">
                  {t('readingSessionActive')}
                </span>
                <div className="text-[36px] font-bold font-mono tracking-tight text-[var(--text-primary)] leading-none py-1">
                  {String(Math.floor(timerSeconds / 60)).padStart(2, '0')} : {String(timerSeconds % 60).padStart(2, '0')}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTimerRunning((v) => !v)}
                    className="h-8 px-3.5 rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    {timerRunning ? <Pause size={12} /> : <Play size={12} />}
                    <span>{timerRunning ? t('timerPauseBtn') : t('timerStartBtn')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTimerSeconds((s) => s + 5 * 60)}
                    className="h-8 px-3 rounded-[9px] bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-semibold hover:opacity-90"
                  >
                    {t('plus5MinBtn')}
                  </button>
                </div>
              </div>

              {/* 2. Tactile Page / Unit Tracker Card */}
              {linkedItemProgress && !readOnly && (
                <div className="rounded-[14px] bg-[var(--bg-surface)] border border-[var(--border-default)] p-4 space-y-3">
                  <div className="space-y-0.5">
                    <div className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                      {t('whatPageNowTitle')}
                    </div>
                    <div className="text-[11.5px] text-[var(--text-secondary)]">
                      {t('todaySliceHintPrefix')}{' '}
                      {formatUnitSliceHuman(
                        pctToBookUnit(linkedItemProgress.currentPercent) + 1,
                        linkedItemProgress.todayTargetUnit || itemBookEnd,
                        linkedItemProgress.planningUnit || 'pages',
                        locale,
                      )}
                    </div>
                  </div>

                  {/* Highlighted Page Input Box */}
                  <div className="px-3.5 py-2.5 rounded-[11px] border-[1.5px] border-[var(--accent)] bg-[var(--bg-canvas)] flex items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-1.5">
                      {locale !== 'ko' && (
                        <span className="text-sm font-semibold text-[var(--accent-text)]">
                          {unitShort(linkedItemProgress.planningUnit || 'pages', locale)}
                        </span>
                      )}
                      <input
                        type="number"
                        min={Math.round(itemBookOffset)}
                        max={Math.round(itemBookEnd)}
                        value={pageInput}
                        onChange={(e) => adjustPageTo(Number(e.target.value))}
                        className="w-16 bg-transparent font-mono text-[20px] font-bold text-[var(--accent-text)] outline-none"
                      />
                      {locale === 'ko' && (
                        <span className="text-sm font-semibold text-[var(--accent-text)]">
                          {unitShort(linkedItemProgress.planningUnit || 'pages', locale)}
                        </span>
                      )}
                    </div>
                    <span className="text-[11.5px] font-mono text-[var(--success)]">
                      / {Math.round(itemBookEnd)} ({newPct}%)
                    </span>
                  </div>

                  {/* Quick Step Pills */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => adjustPageTo(pageInput - 5)}
                      className="px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[11.5px] font-mono font-medium text-[var(--text-primary)]"
                    >
                      −5
                    </button>
                    <button
                      type="button"
                      onClick={() => adjustPageTo(pageInput + 5)}
                      className="px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[11.5px] font-mono font-medium text-[var(--text-primary)]"
                    >
                      +5 {unitShort(linkedItemProgress.planningUnit || 'pages', locale)}
                    </button>
                    <button
                      type="button"
                      onClick={() => adjustPageTo(linkedItemProgress.todayTargetUnit || itemBookEnd)}
                      className="px-2.5 py-1 rounded-full bg-[var(--success-soft)] text-[var(--success)] text-[11.5px] font-mono font-semibold hover:opacity-90"
                    >
                      {Math.round(linkedItemProgress.todayTargetUnit || itemBookEnd)} ({t('normReachedBadge')})
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={savingPageProgress}
                    onClick={() => saveQuickPageProgress()}
                    className="w-full h-9 rounded-[10px] ui-btn-primary disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    {savingPageProgress ? t('saving') : t('savePageToPlanBtn')}
                  </button>
                </div>
              )}

              {/* 3. Linked Notes & Backlinks Card */}
              <div className="rounded-[14px] bg-[var(--bg-surface)] border border-[var(--border-default)] p-4 space-y-2">
                <div className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                  {t('linkedNotes')} ({(note.backlinks?.length || 0) + (note.links?.length || 0)})
                </div>
                {(!note.backlinks || note.backlinks.length === 0) && (!note.links || note.links.length === 0) ? (
                  <div className="text-xs text-[var(--text-tertiary)]">{t('noLinksYet')}</div>
                ) : (
                  <div className="space-y-1.5">
                    {(note.backlinks || []).map((bl) => (
                      <button
                        key={bl.id}
                        type="button"
                        onClick={() => handleOpenLinkedNote(bl.id)}
                        className="w-full text-left text-xs text-[var(--accent-text)] hover:underline truncate block"
                      >
                        ↗ {bl.title}
                      </button>
                    ))}
                    {(note.links || []).map((lk, idx) => (
                      <div key={idx} className="text-xs text-[var(--wikilink)] truncate">
                        ↗ [[{lk}]]
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      )}

      {/* VIEW 2: GIT HISTORY & UNIFIED LINE DIFF */}
      {view === 'history' && (
        <div className="flex-1 min-h-0 grid lg:grid-cols-[1fr_320px] overflow-hidden">
          <div className="overflow-y-auto p-4 md:p-6 space-y-4">
            {activeRevObj && (
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <Badge tone="accent">rev #{activeRevObj.rev_num}</Badge>
                    <span className="font-semibold text-sm">{activeRevObj.commit_message || 'Saved changes'}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge tone="success">+{diff?.added ?? activeRevObj.added_lines}</Badge>
                    <Badge tone="danger">-{diff?.removed ?? activeRevObj.removed_lines}</Badge>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 flex-wrap text-xs text-[var(--text-secondary)]">
                  <div className="flex items-center gap-2">
                    <Avatar name={activeRevObj.author_name} size={20} />
                    <span>{activeRevObj.author_name}</span>
                    <span>·</span>
                    <span>{new Date(activeRevObj.created_at).toLocaleString()}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span>Compare:</span>
                    <select
                      value={compareFrom}
                      onChange={(e) => loadHistory(selectedRev, Number(e.target.value))}
                      className="h-7 px-2 rounded border border-[var(--border-default)] bg-[var(--bg-canvas)] text-xs"
                    >
                      <option value={0}>Empty (initial)</option>
                      {revisions
                        .filter((r) => r.rev_num < selectedRev)
                        .map((r) => (
                          <option key={r.rev_num} value={r.rev_num}>
                            rev #{r.rev_num}
                          </option>
                        ))}
                    </select>
                    <span>→ rev #{selectedRev}</span>
                  </div>
                </div>
                {activeRevObj.progress_label && (
                  <div>
                    <Badge tone="success">Progress: {activeRevObj.progress_label}</Badge>
                  </div>
                )}
              </div>
            )}

            {/* Unified Line-by-Line Diff Block */}
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] overflow-hidden">
              <div className="px-4 py-2.5 bg-[var(--bg-sidebar)] border-b border-[var(--border-default)] flex items-center justify-between text-xs">
                <span className="font-medium">{title}.md</span>
                <Badge tone="neutral">{t('unifiedDiff')}</Badge>
              </div>
              <div className="overflow-x-auto font-mono text-xs leading-6">
                {!diff || diff.lines.length === 0 ? (
                  <div className="p-6 text-center text-[var(--text-tertiary)] font-sans">No line differences between these revisions.</div>
                ) : (
                  diff.lines.map((ln, idx) => (
                    <div
                      key={idx}
                      className="flex px-3 whitespace-pre"
                      style={{
                        background:
                          ln.type === 'add' ? 'var(--success-soft)' : ln.type === 'del' ? 'var(--danger-soft)' : 'transparent',
                        color:
                          ln.type === 'add' ? 'var(--success)' : ln.type === 'del' ? 'var(--danger)' : 'var(--text-primary)',
                      }}
                    >
                      <span className="w-8 text-right pr-2 select-none text-[var(--text-tertiary)]">{ln.old_num || ''}</span>
                      <span className="w-8 text-right pr-2 select-none text-[var(--text-tertiary)]">{ln.new_num || ''}</span>
                      <span className="w-4 select-none font-bold">{ln.type === 'add' ? '+' : ln.type === 'del' ? '-' : ' '}</span>
                      <span>{ln.text}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Right Commit Timeline */}
          <div className="border-t lg:border-t-0 lg:border-l border-[var(--border-default)] bg-[var(--bg-sidebar)] p-4 md:p-5 overflow-y-auto space-y-2.5">
            <div className="text-[11px] font-semibold uppercase text-[var(--text-tertiary)]">
              Commit history ({revisions.length})
            </div>
            {revisions.map((r) => {
              const sel = r.rev_num === selectedRev
              return (
                <button
                  key={r.id}
                  onClick={() => loadHistory(r.rev_num, Math.max(0, r.rev_num - 1))}
                  className={`w-full text-left p-3 rounded-lg border transition-colors space-y-1.5 ${
                    sel
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)]'
                      : 'bg-[var(--bg-surface)] border-[var(--border-default)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <Badge tone={sel ? 'accent' : 'neutral'}>rev #{r.rev_num}</Badge>
                    <span className="text-[11px] font-mono">
                      <span className="text-[var(--success)]">+{r.added_lines}</span>{' '}
                      <span className="text-[var(--danger)]">-{r.removed_lines}</span>
                    </span>
                  </div>
                  <div className="text-xs font-medium line-clamp-2">{r.commit_message || 'Saved changes'}</div>
                  <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)]">
                    <Avatar name={r.author_name} size={18} />
                    <span className="truncate">{r.author_name}</span>
                    <span>·</span>
                    <span>{new Date(r.created_at).toLocaleDateString()}</span>
                  </div>
                  {r.progress_label && <Badge tone="success">{r.progress_label}</Badge>}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
