import React, { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useI18n } from '../i18n'

export function GraphPage({ teamId }: { teamId: string }) {
  const { t } = useI18n()
  const [data, setData] = useState<{ nodes: { id: string; label: string; collection: string }[]; edges: { source: string; target: string }[] }>({
    nodes: [],
    edges: [],
  })

  useEffect(() => {
    if (teamId) api.graph(teamId).then(setData).catch(() => {})
  }, [teamId])

  // Deterministic circular layout
  const cx = 420
  const cy = 260
  const r = 180
  const pos: Record<string, { x: number; y: number }> = {}
  data.nodes.forEach((n, i) => {
    const a = (i / Math.max(1, data.nodes.length)) * Math.PI * 2 - Math.PI / 2
    pos[n.id] = { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r }
  })

  return (
    <div className="flex flex-col h-full">
      <div className="h-[52px] px-6 border-b border-[var(--border-default)] flex items-center justify-between shrink-0">
        <span className="text-sm font-medium">{t('graph')}</span>
        <span className="text-xs text-[var(--text-tertiary)]">
          {data.nodes.length} notes · {data.edges.length} links
        </span>
      </div>
      <div className="flex-1 bg-[var(--bg-sidebar)] flex items-center justify-center p-6 overflow-auto">
        {data.nodes.length === 0 ? (
          <p className="text-sm text-[var(--text-tertiary)]">
            Create Markdown notes and link them with [[Title]] to see your team’s knowledge graph.
          </p>
        ) : (
          <svg viewBox="0 0 840 520" className="w-full max-w-4xl h-auto">
            {data.edges.map((e, i) => {
              const a = pos[e.source]
              const b = pos[e.target]
              if (!a || !b) return null
              return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--border-strong)" strokeWidth={1.5} />
            })}
            {data.nodes.map((n) => {
              const p = pos[n.id]
              return (
                <g key={n.id}>
                  <circle cx={p.x} cy={p.y} r={12} fill="var(--accent)" stroke="var(--bg-canvas)" strokeWidth={3} />
                  <text x={p.x} y={p.y + 26} textAnchor="middle" fill="var(--text-primary)" fontSize={12} fontWeight={500}>
                    {n.label}
                  </text>
                </g>
              )
            })}
          </svg>
        )}
      </div>
    </div>
  )
}
