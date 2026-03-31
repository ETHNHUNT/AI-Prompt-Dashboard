import React, { useState } from 'react'
import { createPrompt } from '../utils/api.js'
import { PlusCircle, Loader, CheckCircle } from 'lucide-react'

const MODELS = ['midjourney','dalle','stable diffusion','flux','kling','runway','sora','pika','luma','hailuo','wan','higgsfield','ideogram','leonardo','firefly','other']

export default function ManualAdd() {
  const [form, setForm] = useState({
    prompt_text: '',
    ai_model: '',
    output_type: 'unknown',
    source: 'manual',
    source_url: '',
    notes: '',
    tags: '',
  })
  const [loading, setLoading] = useState(false)
  const [saved, setSaved] = useState(false)

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  const submit = async () => {
    if (!form.prompt_text.trim()) return
    setLoading(true)
    try {
      await createPrompt({
        ...form,
        tags: form.tags.split(',').map(t => t.trim()).filter(Boolean),
      })
      setForm({ prompt_text: '', ai_model: '', output_type: 'unknown', source: 'manual', source_url: '', notes: '', tags: '' })
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
    } catch (e) {
      console.error(e)
    }
    setLoading(false)
  }

  return (
    <div className="p-8 max-w-2xl">
      <div className="mb-8">
        <h1 className="font-display font-bold text-3xl text-white">Add Prompt</h1>
        <p className="text-mist text-sm mt-0.5">Manually add a single prompt to your vault</p>
      </div>

      <div className="card p-6 flex flex-col gap-5">
        <div>
          <label className="text-xs font-display font-semibold text-mist uppercase tracking-wider mb-2 block">
            Prompt Text *
          </label>
          <textarea
            className="input w-full h-36 resize-none"
            placeholder="Paste the full prompt here…"
            value={form.prompt_text}
            onChange={e => set('prompt_text', e.target.value)}
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-display font-semibold text-mist uppercase tracking-wider mb-2 block">AI Model</label>
            <select className="input w-full" value={form.ai_model} onChange={e => set('ai_model', e.target.value)}>
              <option value="">Auto-detect</option>
              {MODELS.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-display font-semibold text-mist uppercase tracking-wider mb-2 block">Output Type</label>
            <select className="input w-full" value={form.output_type} onChange={e => set('output_type', e.target.value)}>
              <option value="unknown">Auto-detect</option>
              <option value="image">Image</option>
              <option value="video">Video</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-display font-semibold text-mist uppercase tracking-wider mb-2 block">Source</label>
            <select className="input w-full" value={form.source} onChange={e => set('source', e.target.value)}>
              <option value="manual">Manual</option>
              <option value="reddit">Reddit</option>
              <option value="instagram">Instagram</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-display font-semibold text-mist uppercase tracking-wider mb-2 block">Source URL</label>
            <input className="input w-full" placeholder="https://…" value={form.source_url} onChange={e => set('source_url', e.target.value)} />
          </div>
        </div>

        <div>
          <label className="text-xs font-display font-semibold text-mist uppercase tracking-wider mb-2 block">Tags (comma-separated)</label>
          <input className="input w-full" placeholder="cinematic, portrait, dark, etc." value={form.tags} onChange={e => set('tags', e.target.value)} />
        </div>

        <div>
          <label className="text-xs font-display font-semibold text-mist uppercase tracking-wider mb-2 block">Notes</label>
          <textarea className="input w-full h-16 resize-none" placeholder="Any notes about this prompt…" value={form.notes} onChange={e => set('notes', e.target.value)} />
        </div>

        <button onClick={submit} disabled={loading || !form.prompt_text.trim()} className="btn-acid self-end flex items-center gap-2 px-6 py-2.5">
          {loading ? <Loader size={14} className="animate-spin" /> : saved ? <CheckCircle size={14} /> : <PlusCircle size={14} />}
          {loading ? 'Saving…' : saved ? 'Saved!' : 'Add to Vault'}
        </button>
      </div>
    </div>
  )
}
