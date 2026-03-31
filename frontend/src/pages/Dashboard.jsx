import React, { useState, useEffect, useCallback, useRef } from 'react'
import { getPrompts, getStats, deletePrompt, updatePrompt } from '../utils/api.js'
import {
  LayoutGrid, Table2, Search, Filter, Trash2, Edit3, Copy,
  ExternalLink, ChevronDown, X, Check, RefreshCw, TrendingUp
} from 'lucide-react'
import clsx from 'clsx'

const MODEL_COLORS = {
  midjourney: 'text-cyan-300 bg-cyan-900/30 border-cyan-800/50',
  dalle: 'text-yellow-300 bg-yellow-900/30 border-yellow-800/50',
  'stable diffusion': 'text-green-300 bg-green-900/30 border-green-800/50',
  flux: 'text-lime-300 bg-lime-900/30 border-lime-800/50',
  kling: 'text-violet-300 bg-violet-900/30 border-violet-800/50',
  runway: 'text-red-300 bg-red-900/30 border-red-800/50',
  sora: 'text-sky-300 bg-sky-900/30 border-sky-800/50',
  pika: 'text-fuchsia-300 bg-fuchsia-900/30 border-fuchsia-800/50',
  luma: 'text-indigo-300 bg-indigo-900/30 border-indigo-800/50',
  hailuo: 'text-teal-300 bg-teal-900/30 border-teal-800/50',
  wan: 'text-orange-300 bg-orange-900/30 border-orange-800/50',
  higgsfield: 'text-pink-300 bg-pink-900/30 border-pink-800/50',
  default: 'text-mist bg-ink-600 border-ink-500',
}

function modelColor(m) {
  if (!m) return MODEL_COLORS.default
  const k = m.toLowerCase()
  for (const [key, val] of Object.entries(MODEL_COLORS)) {
    if (k.includes(key)) return val
  }
  return MODEL_COLORS.default
}

function SourceTag({ source }) {
  const map = {
    reddit: { cls: 'tag-reddit', label: 'Reddit' },
    instagram: { cls: 'tag-instagram', label: 'Instagram' },
    manual: { cls: 'tag-manual', label: 'Manual' },
  }
  const { cls, label } = map[source] || map.manual
  return <span className={`tag ${cls}`}>{label}</span>
}

function TypeTag({ type }) {
  if (type === 'image') return <span className="tag tag-image">📷 image</span>
  if (type === 'video') return <span className="tag tag-video">🎬 video</span>
  return <span className="tag tag-manual">❓ unknown</span>
}

function CopyBtn({ text }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <button onClick={copy} className="p-1.5 rounded hover:bg-ink-600 text-mist hover:text-acid transition-colors" title="Copy prompt">
      {copied ? <Check size={13} className="text-acid" /> : <Copy size={13} />}
    </button>
  )
}

function PromptCard({ prompt, onDelete, onEdit }) {
  const [expanded, setExpanded] = useState(false)
  const SHORT = 180
  const text = prompt.prompt_text
  const needsTrunc = text.length > SHORT

  return (
    <div className="card p-4 flex flex-col gap-3 hover:border-ink-500 transition-colors group animate-fade-up">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          <SourceTag source={prompt.source} />
          <TypeTag type={prompt.output_type} />
        </div>
        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
          <CopyBtn text={text} />
          <button onClick={() => onEdit(prompt)} className="p-1.5 rounded hover:bg-ink-600 text-mist hover:text-white transition-colors">
            <Edit3 size={13} />
          </button>
          <button onClick={() => onDelete(prompt.id)} className="p-1.5 rounded hover:bg-red-900/40 text-mist hover:text-red-400 transition-colors">
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      {/* Prompt text */}
      <p className="font-mono text-xs leading-relaxed text-white/85 flex-1">
        {needsTrunc && !expanded ? text.slice(0, SHORT) + '…' : text}
        {needsTrunc && (
          <button
            onClick={() => setExpanded(!expanded)}
            className="ml-1 text-acid hover:text-acid-dim text-xs font-display font-semibold"
          >
            {expanded ? 'less' : 'more'}
          </button>
        )}
      </p>

      {/* Footer */}
      <div className="flex items-center justify-between gap-2 border-t border-ink-600 pt-2.5">
        <span className={`tag border text-xs ${modelColor(prompt.ai_model)}`}>
          {prompt.ai_model || 'unknown model'}
        </span>
        <div className="flex items-center gap-2">
          {prompt.source_url && (
            <a href={prompt.source_url} target="_blank" rel="noreferrer"
               className="text-mist hover:text-acid transition-colors">
              <ExternalLink size={12} />
            </a>
          )}
          <span className="text-xs text-ink-500 font-mono">
            {new Date(prompt.created_at).toLocaleDateString()}
          </span>
        </div>
      </div>
    </div>
  )
}

function TableRow({ prompt, onDelete, onEdit }) {
  return (
    <tr className="border-b border-ink-700 hover:bg-ink-700/40 group transition-colors">
      <td className="px-4 py-3 max-w-xs">
        <p className="font-mono text-xs text-white/85 truncate">{prompt.prompt_text}</p>
      </td>
      <td className="px-4 py-3 whitespace-nowrap">
        <span className={`tag border text-xs ${modelColor(prompt.ai_model)}`}>
          {prompt.ai_model || '—'}
        </span>
      </td>
      <td className="px-4 py-3"><TypeTag type={prompt.output_type} /></td>
      <td className="px-4 py-3"><SourceTag source={prompt.source} /></td>
      <td className="px-4 py-3 text-xs text-mist font-mono whitespace-nowrap">
        {new Date(prompt.created_at).toLocaleDateString()}
      </td>
      <td className="px-4 py-3">
        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
          <CopyBtn text={prompt.prompt_text} />
          <button onClick={() => onEdit(prompt)} className="p-1 rounded hover:bg-ink-600 text-mist hover:text-white transition-colors">
            <Edit3 size={12} />
          </button>
          <button onClick={() => onDelete(prompt.id)} className="p-1 rounded hover:bg-red-900/40 text-mist hover:text-red-400 transition-colors">
            <Trash2 size={12} />
          </button>
        </div>
      </td>
    </tr>
  )
}

function EditModal({ prompt, onSave, onClose }) {
  const [form, setForm] = useState({
    prompt_text: prompt.prompt_text,
    ai_model: prompt.ai_model || '',
    output_type: prompt.output_type || 'unknown',
    notes: prompt.notes || '',
  })
  const [saving, setSaving] = useState(false)

  const save = async () => {
    setSaving(true)
    await onSave(prompt.id, form)
    setSaving(false)
  }

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="card w-full max-w-xl p-6 flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display font-bold text-white">Edit Prompt</h3>
          <button onClick={onClose} className="text-mist hover:text-white"><X size={16} /></button>
        </div>
        <textarea
          className="input w-full h-36 resize-none"
          value={form.prompt_text}
          onChange={e => setForm(p => ({ ...p, prompt_text: e.target.value }))}
        />
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-mist mb-1 block">Model</label>
            <input className="input w-full" value={form.ai_model} onChange={e => setForm(p => ({ ...p, ai_model: e.target.value }))} />
          </div>
          <div>
            <label className="text-xs text-mist mb-1 block">Output Type</label>
            <select className="input w-full" value={form.output_type} onChange={e => setForm(p => ({ ...p, output_type: e.target.value }))}>
              <option value="image">Image</option>
              <option value="video">Video</option>
              <option value="unknown">Unknown</option>
            </select>
          </div>
        </div>
        <textarea placeholder="Notes..." className="input w-full h-16 resize-none" value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} />
        <div className="flex gap-2 justify-end">
          <button onClick={onClose} className="btn-ghost">Cancel</button>
          <button onClick={save} disabled={saving} className="btn-acid">
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}

function StatsBar({ stats }) {
  if (!stats) return null
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
      {[
        { label: 'Total Prompts', value: stats.total },
        { label: 'Reddit', value: stats.by_source?.find(s => s.source === 'reddit')?.cnt || 0 },
        { label: 'Instagram', value: stats.by_source?.find(s => s.source === 'instagram')?.cnt || 0 },
        { label: 'Top Model', value: stats.by_model?.[0]?.ai_model || '—' },
      ].map(({ label, value }) => (
        <div key={label} className="card p-4">
          <p className="text-xs text-mist mb-1">{label}</p>
          <p className="font-display font-bold text-xl text-white">{value}</p>
        </div>
      ))}
    </div>
  )
}

const MODELS = ['midjourney', 'dalle', 'stable diffusion', 'flux', 'kling', 'runway', 'sora', 'pika', 'luma', 'hailuo', 'wan', 'higgsfield', 'unknown']

export default function Dashboard() {
  const [view, setView] = useState('grid')
  const [prompts, setPrompts] = useState([])
  const [stats, setStats] = useState(null)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [editingPrompt, setEditingPrompt] = useState(null)

  const [filters, setFilters] = useState({ search: '', source: '', ai_model: '', output_type: '' })
  const [offset, setOffset] = useState(0)
  const LIMIT = 48

  const searchTimer = useRef(null)

  const load = useCallback(async (off = 0) => {
    setLoading(true)
    try {
      const params = { limit: LIMIT, offset: off }
      if (filters.search) params.search = filters.search
      if (filters.source) params.source = filters.source
      if (filters.ai_model) params.ai_model = filters.ai_model
      if (filters.output_type) params.output_type = filters.output_type
      const [pRes, sRes] = await Promise.all([getPrompts(params), getStats()])
      setPrompts(pRes.data.prompts)
      setTotal(pRes.data.total)
      setStats(sRes.data)
    } catch (e) {
      console.error(e)
    }
    setLoading(false)
  }, [filters])

  useEffect(() => { load(0); setOffset(0) }, [filters])

  const handleSearch = (val) => {
    clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(() => setFilters(f => ({ ...f, search: val })), 350)
  }

  const handleDelete = async (id) => {
    if (!confirm('Delete this prompt?')) return
    await deletePrompt(id)
    load(offset)
  }

  const handleSave = async (id, data) => {
    await updatePrompt(id, data)
    setEditingPrompt(null)
    load(offset)
  }

  const clearFilters = () => setFilters({ search: '', source: '', ai_model: '', output_type: '' })
  const hasFilters = filters.source || filters.ai_model || filters.output_type

  return (
    <div className="p-8">
      {/* Page header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="font-display font-bold text-3xl text-white">Vault</h1>
          <p className="text-mist text-sm mt-0.5">{total.toLocaleString()} prompts collected</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setView('grid')}
            className={clsx('p-2 rounded-lg border transition-colors', view === 'grid' ? 'bg-acid/10 border-acid/30 text-acid' : 'border-ink-600 text-mist hover:text-white')}
          ><LayoutGrid size={16} /></button>
          <button
            onClick={() => setView('table')}
            className={clsx('p-2 rounded-lg border transition-colors', view === 'table' ? 'bg-acid/10 border-acid/30 text-acid' : 'border-ink-600 text-mist hover:text-white')}
          ><Table2 size={16} /></button>
          <button onClick={() => load(offset)} className="p-2 rounded-lg border border-ink-600 text-mist hover:text-white transition-colors">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      <StatsBar stats={stats} />

      {/* Search + Filters */}
      <div className="flex flex-wrap gap-3 mb-6">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-mist pointer-events-none" />
          <input
            className="input w-full pl-9"
            placeholder="Search prompts, models, tags…"
            onChange={e => handleSearch(e.target.value)}
          />
        </div>
        <select className="input" value={filters.source} onChange={e => setFilters(f => ({ ...f, source: e.target.value }))}>
          <option value="">All sources</option>
          <option value="reddit">Reddit</option>
          <option value="instagram">Instagram</option>
          <option value="manual">Manual</option>
        </select>
        <select className="input" value={filters.output_type} onChange={e => setFilters(f => ({ ...f, output_type: e.target.value }))}>
          <option value="">All types</option>
          <option value="image">Image</option>
          <option value="video">Video</option>
          <option value="unknown">Unknown</option>
        </select>
        <select className="input" value={filters.ai_model} onChange={e => setFilters(f => ({ ...f, ai_model: e.target.value }))}>
          <option value="">All models</option>
          {MODELS.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
        {hasFilters && (
          <button onClick={clearFilters} className="btn-ghost flex items-center gap-1">
            <X size={13} /> Clear
          </button>
        )}
      </div>

      {/* Content */}
      {loading ? (
        <div className="flex items-center justify-center h-64 text-mist">
          <RefreshCw size={20} className="animate-spin mr-2" /> Loading…
        </div>
      ) : prompts.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-64 gap-3">
          <div className="w-16 h-16 bg-ink-700 rounded-2xl flex items-center justify-center text-3xl">🧠</div>
          <p className="text-mist text-sm">No prompts yet — import some from Reddit or Instagram</p>
        </div>
      ) : view === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {prompts.map((p, i) => (
            <div key={p.id} style={{ animationDelay: `${i * 30}ms` }}>
              <PromptCard prompt={p} onDelete={handleDelete} onEdit={setEditingPrompt} />
            </div>
          ))}
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-ink-600 bg-ink-700/50">
                  {['Prompt', 'Model', 'Type', 'Source', 'Date', ''].map(h => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-display font-semibold text-mist uppercase tracking-wider">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {prompts.map(p => (
                  <TableRow key={p.id} prompt={p} onDelete={handleDelete} onEdit={setEditingPrompt} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Pagination */}
      {total > LIMIT && (
        <div className="flex items-center justify-center gap-4 mt-8">
          <button
            disabled={offset === 0}
            onClick={() => { const o = Math.max(0, offset - LIMIT); setOffset(o); load(o) }}
            className="btn-ghost disabled:opacity-30"
          >← Prev</button>
          <span className="text-mist text-sm font-mono">
            {offset + 1}–{Math.min(offset + LIMIT, total)} of {total}
          </span>
          <button
            disabled={offset + LIMIT >= total}
            onClick={() => { const o = offset + LIMIT; setOffset(o); load(o) }}
            className="btn-ghost disabled:opacity-30"
          >Next →</button>
        </div>
      )}

      {editingPrompt && (
        <EditModal prompt={editingPrompt} onSave={handleSave} onClose={() => setEditingPrompt(null)} />
      )}
    </div>
  )
}
