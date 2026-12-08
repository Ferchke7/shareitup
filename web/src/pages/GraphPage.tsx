import React, { useEffect, useMemo, useState } from 'react'
import { Search, SlidersHorizontal, Sparkles, ArrowUpRight } from 'lucide-react'
import { api } from '../lib/api'
import { useI18n } from '../i18n'
import { Badge, Kbd } from '../components/UI'

interface GraphNode {
  id: string
  label: string
  collection: string
}

interface GraphEdge {
  source: string
  target: string
}

const CLUSTER_PALETTE = ['#a78bfa', '#34d399', '#38bdf8', '#fbbf24', '#f87171', '#818cf8']

export function GraphPage({
  teamId,
  onOpenNote,
}: {
  teamId: string
  onOpenNote?: (noteId: string, title?: string) => void
}) {
  const { t } = useI18n()
  const [data, setData] = useState<{ nodes: GraphNode[]; edges: GraphEdge[] }>({ nodes: [], edges: [] })
  const [query, setQuery] = useState('')
  const [showLabels, setShowLabels] = useState(true)
  const [showOrphans, setShowOrphans] = useState(true)
  const [spread, setSpread] = useState(1)
  const [controlsOpen, setControlsOpen] = useState(true)
  const [hoveredId, setHoveredId] = useState<string | null>(null)

  useEffect(() => {
    if (teamId) api.graph(teamId).then(setData).catch(() => {})
  }, [teamId])

  const degreeMap = useMemo(() => {
    const m: Record<string, number> = {}
    for (const n of data.nodes) m[n.id] = 0
    for (const e of data.edges) {
      m[e.source] = (m[e.source] || 0) + 1
      m[e.target] = (m[e.target] || 0) + 1
    }
    return m
  }, [data])

  const collections = useMemo(() => {
    return Array.from(new Set(data.nodes.map((n) => n.collection || 'General')))
  }, [data.nodes])

  const colorOf = (col: string) => {
    const idx = collections.indexOf(col || 'General')
    return CLUSTER_PALETTE[(idx >= 0 ? idx : 0) % CLUSTER_PALETTE.length]
  }

  const visibleNodes = useMemo(() => {
    const q = query.trim().toLowerCase()
    return data.nodes.filter((n) => {
      if (!showOrphans && (degreeMap[n.id] || 0) === 0) return false
      if (!q) return true
      return n.label.toLowerCase().includes(q) || (n.collection || '').toLowerCase().includes(q)
    })
  }, [data.nodes, query, showOrphans, degreeMap])

  const visibleIdSet = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes])

  const visibleEdges = useMemo(
    () => data.edges.filter((e) => visibleIdSet.has(e.source) && visibleIdSet.has(e.target)),
    [data.edges, visibleIdSet]
  )

  // Deterministic clustered constellation layout
  const pos = useMemo(() => {
    const cx = 500
    const cy = 310
    const out: Record<string, { x: number; y: number }> = {}
    const byCol: Record<string, GraphNode[]> = {}
    for (const n of visibleNodes) {
      const c = n.collection || 'General'
      if (!byCol[c]) byCol[c] = []
      byCol[c].push(n)
    }
    const cols = Object.keys(byCol)
    const clusterR = (cols.length > 1 ? 155 : 0) * spread

    cols.forEach((col, ci) => {
      const cAngle = (ci / Math.max(1, cols.length)) * Math.PI * 2 - Math.PI / 2
      const gx = cx + Math.cos(cAngle) * clusterR
      const gy = cy + Math.sin(cAngle) * clusterR * 0.78
      const group = byCol[col]
      group.forEach((n, ni) => {
        const deg = degreeMap[n.id] || 0
        const ring = group.length === 1 ? 0 : (62 + (ni % 3) * 28 - Math.min(24, deg * 4)) * spread
        const a = (ni / Math.max(1, group.length)) * Math.PI * 2 + ci * 0.7
        out[n.id] = {
          x: Math.max(70, Math.min(930, gx + Math.cos(a) * ring)),
          y: Math.max(55, Math.min(565, gy + Math.sin(a) * ring * 0.85)),
        }
      })
    })
    return out
  }, [visibleNodes, degreeMap, spread])

  const connectedToHovered = useMemo(() => {
    const s = new Set<string>()
    if (!hoveredId) return s
    s.add(hoveredId)
    for (const e of visibleEdges) {
      if (e.source === hoveredId) s.add(e.target)
      if (e.target === hoveredId) s.add(e.source)
    }
    return s
  }, [hoveredId, visibleEdges])

  const hoveredNode = hoveredId ? visibleNodes.find((n) => n.id === hoveredId) || null : null

  return (
    <div className="flex flex-col h-full bg-[var(--bg-app)] relative overflow-hidden">
      {/* Compact Header */}
      <div className="h-11 px-4 md:px-6 border-b border-[var(--border-default)] bg-[var(--bg-sidebar)] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-xs font-semibold tracking-tight text-[var(--text-primary)]">{t('graph')}</span>
          <Badge tone="wikilink">
            {visibleNodes.length} notes · {visibleEdges.length} links
          </Badge>
        </div>
        <button
          type="button"
          onClick={() => setControlsOpen((v) => !v)}
          className={`h-7 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
            controlsOpen
              ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)]'
              : 'bg-[var(--bg-surface)] border-[var(--border-default)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <SlidersHorizontal size={12} /> Controls
        </button>
      </div>

      {/* Interactive Constellation Canvas */}
      <div className="flex-1 relative flex items-center justify-center overflow-hidden">
        {data.nodes.length === 0 ? (
          <div className="text-center space-y-2 p-8 max-w-md">
            <Sparkles size={24} className="mx-auto text-[var(--accent-text)] opacity-80" />
            <p className="text-sm font-medium text-[var(--text-primary)]">Your Knowledge Graph is ready</p>
            <p className="text-xs text-[var(--text-tertiary)]">
              Create Markdown notes and link them with <code className="px-1 py-0.5 rounded bg-[var(--bg-subtle)]">[[Title]]</code> to see your team’s constellation grow.
            </p>
          </div>
        ) : (
          <svg viewBox="0 0 1000 620" className="w-full h-full max-w-[1280px] select-none">
            <defs>
              <radialGradient id="obsidianGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.26" />
                <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* Aura behind hovered node */}
            {hoveredNode && pos[hoveredNode.id] && (
              <circle cx={pos[hoveredNode.id].x} cy={pos[hoveredNode.id].y} r={95} fill="url(#obsidianGlow)" />
            )}

            {/* Edges */}
            {visibleEdges.map((e, i) => {
              const a = pos[e.source]
              const b = pos[e.target]
              if (!a || !b) return null
              const active = hoveredId && (e.source === hoveredId || e.target === hoveredId)
              const dimmed = hoveredId && !active
              return (
                <line
                  key={i}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={active ? '#a78bfa' : 'var(--border-strong)'}
                  strokeOpacity={dimmed ? 0.16 : active ? 0.9 : 0.5}
                  strokeWidth={active ? 2 : 1.2}
                />
              )
            })}

            {/* Nodes */}
            {visibleNodes.map((n) => {
              const p = pos[n.id]
              if (!p) return null
              const deg = degreeMap[n.id] || 0
              const r = Math.min(14, 6 + deg * 1.4)
              const col = colorOf(n.collection)
              const isHov = hoveredId === n.id
              const isNeighbor = hoveredId ? connectedToHovered.has(n.id) : true
              return (
                <g
                  key={n.id}
                  onMouseEnter={() => setHoveredId(n.id)}
                  onMouseLeave={() => setHoveredId((cur) => (cur === n.id ? null : cur))}
                  onClick={() => onOpenNote?.(n.id, n.label)}
                  className="cursor-pointer transition-opacity duration-150"
                  style={{ opacity: isNeighbor ? 1 : 0.22 }}
                >
                  {isHov && <circle cx={p.x} cy={p.y} r={r + 8} fill={col} fillOpacity={0.22} />}
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={r}
                    fill={col}
                    stroke={isHov ? '#ffffff' : 'var(--bg-app)'}
                    strokeWidth={isHov ? 2.5 : 2}
                  />
                  {(showLabels || isHov) && (
                    <text
                      x={p.x}
                      y={p.y + r + 14}
                      textAnchor="middle"
                      fill={isHov ? 'var(--text-primary)' : 'var(--text-secondary)'}
                      fontSize={isHov ? 12 : 10.5}
                      fontWeight={isHov ? 600 : 500}
                    >
                      {n.label.length > 24 ? `${n.label.slice(0, 23)}…` : n.label}
                    </text>
                  )}
                </g>
              )
            })}
          </svg>
        )}

        {/* Floating Obsidian Hover Page Preview Card (Bottom-Left) */}
        {hoveredNode && (
          <div className="absolute bottom-5 left-5 w-[310px] rounded-2xl ui-popover p-4 space-y-2 pointer-events-none">
            <div className="flex items-center justify-between gap-2">
              <Badge tone="wikilink">{hoveredNode.collection || 'Vault'}</Badge>
              <span className="font-mono text-[10.5px] text-[var(--text-tertiary)]">
                {degreeMap[hoveredNode.id] || 0} links
              </span>
            </div>
            <div className="text-sm font-semibold text-[var(--text-primary)] leading-snug">{hoveredNode.label}</div>
            <div className="pt-1 flex items-center justify-between text-[11px] text-[var(--accent-text)]">
              <span className="inline-flex items-center gap-1">
                <ArrowUpRight size={12} /> Click node to open in tab
              </span>
              <Kbd>↵</Kbd>
            </div>
          </div>
        )}

        {/* Floating Obsidian Graph Controls Panel (Top-Right) */}
        {controlsOpen && (
          <div className="absolute top-4 right-4 w-[252px] rounded-2xl ui-popover p-4 space-y-3.5 text-xs">
            <div className="ui-section-label">Graph Filters &amp; Forces</div>
            <div className="flex items-center gap-2 px-2.5 h-8 rounded-lg border border-[var(--border-default)] bg-[var(--bg-app)]">
              <Search size={12} className="text-[var(--text-tertiary)] shrink-0" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter path or title…"
                className="flex-1 bg-transparent text-xs outline-none text-[var(--text-primary)]"
              />
            </div>

            <div className="space-y-2">
              <label className="flex items-center justify-between cursor-pointer text-[var(--text-secondary)]">
                <span>Show Labels</span>
                <input type="checkbox" checked={showLabels} onChange={(e) => setShowLabels(e.target.checked)} />
              </label>
              <label className="flex items-center justify-between cursor-pointer text-[var(--text-secondary)]">
                <span>Show Orphan Notes</span>
                <input type="checkbox" checked={showOrphans} onChange={(e) => setShowOrphans(e.target.checked)} />
              </label>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[var(--text-tertiary)]">
                <span>Cluster Spread</span>
                <span className="font-mono">{Math.round(spread * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.6}
                max={1.4}
                step={0.05}
                value={spread}
                onChange={(e) => setSpread(Number(e.target.value))}
                className="w-full"
              />
            </div>

            {collections.length > 0 && (
              <div className="pt-2 border-t border-[var(--border-default)] space-y-1.5">
                <div className="ui-section-label">Color Groups</div>
                <div className="space-y-1 max-h-28 overflow-y-auto">
                  {collections.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setQuery(query === c ? '' : c)}
                      className="w-full flex items-center justify-between text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: colorOf(c) }} />
                        <span className="truncate">{c}</span>
                      </span>
                      <span className="font-mono text-[10px] text-[var(--text-tertiary)]">
                        {data.nodes.filter((n) => (n.collection || 'General') === c).length}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
