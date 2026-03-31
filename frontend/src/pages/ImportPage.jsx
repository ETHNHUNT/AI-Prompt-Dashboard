import React, { useState, useEffect, useRef } from 'react'
import {
  importReddit, importInstagramJson, extractFromImage,
  extractFromText, getJobs
} from '../utils/api.js'
import { Upload, Link2, FileJson, Image, AlignLeft, CheckCircle, AlertCircle, Loader, ExternalLink, RefreshCw } from 'lucide-react'
import clsx from 'clsx'

function JobStatus({ job }) {
  const pct = job.total > 0 ? Math.round((job.processed / job.total) * 100) : 0
  const statusColor = {
    done: 'text-acid',
    running: 'text-yellow-400',
    error: 'text-red-400',
    pending: 'text-mist',
  }[job.status] || 'text-mist'

  return (
    <div className="card p-4">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-mist">{job.job_type}</span>
          <span className={`text-xs font-semibold ${statusColor}`}>{job.status}</span>
        </div>
        <span className="text-xs text-ink-500 font-mono">
          {new Date(job.started_at).toLocaleTimeString()}
        </span>
      </div>
      {job.total > 0 && (
        <>
          <div className="w-full bg-ink-600 rounded-full h-1.5 mb-1">
            <div
              className="bg-acid rounded-full h-1.5 transition-all duration-500"
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="text-xs text-mist">{job.processed}/{job.total} chunks · {job.errors} errors</p>
        </>
      )}
      {job.meta?.saved !== undefined && (
        <p className="text-xs text-acid mt-1">✓ {job.meta.saved} prompts saved</p>
      )}
      {job.meta?.error && (
        <p className="text-xs text-red-400 mt-1">⚠ {job.meta.error}</p>
      )}
      {job.meta?.urls && (
        <p className="text-xs text-mist mt-1">{job.meta.urls.length} Instagram URLs queued</p>
      )}
    </div>
  )
}

function Section({ title, icon: Icon, children, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="card overflow-hidden">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-5 py-4 hover:bg-ink-700/50 transition-colors"
      >
        <div className="flex items-center gap-3">
          <Icon size={16} className="text-acid" />
          <span className="font-display font-semibold text-white">{title}</span>
        </div>
        <span className="text-mist text-lg">{open ? '−' : '+'}</span>
      </button>
      {open && <div className="px-5 pb-5 pt-1 border-t border-ink-600">{children}</div>}
    </div>
  )
}

// ── Reddit ────────────────────────────────────────────────────────────────────
function RedditImporter({ onJobStarted }) {
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)

  const run = async () => {
    if (!input.trim()) return
    setLoading(true)
    setResult(null)
    try {
      const res = await importReddit(input.trim())
      setResult({ ok: true, job_id: res.data.job_id })
      onJobStarted()
    } catch (e) {
      setResult({ ok: false, msg: e.response?.data?.detail || e.message })
    }
    setLoading(false)
  }

  return (
    <div className="flex flex-col gap-3 mt-3">
      <p className="text-sm text-mist">
        Paste a Reddit thread URL or just a subreddit name (e.g. <code className="text-acid">MidJourneyPrompts</code>).
        The scraper grabs posts, bodies, and all comments, then Claude extracts every prompt it finds.
      </p>
      <div className="flex gap-2">
        <input
          className="input flex-1"
          placeholder="https://reddit.com/r/... or subreddit name"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && run()}
        />
        <button onClick={run} disabled={loading} className="btn-acid flex items-center gap-2 whitespace-nowrap">
          {loading ? <Loader size={14} className="animate-spin" /> : <Link2 size={14} />}
          Scrape
        </button>
      </div>
      {result && (
        <div className={clsx('flex items-center gap-2 text-sm p-3 rounded-lg', result.ok ? 'bg-acid/10 text-acid' : 'bg-red-900/20 text-red-400')}>
          {result.ok ? <CheckCircle size={14} /> : <AlertCircle size={14} />}
          {result.ok ? `Job #${result.job_id} started — check status below` : result.msg}
        </div>
      )}
      <div className="mt-1">
        <p className="text-xs text-mist font-semibold mb-2">Good subreddits to try:</p>
        <div className="flex flex-wrap gap-2">
          {['MidJourneyPrompts','StableDiffusion','ChatGPTPromptEngineering','Kling_AI','FluxAI','aivideo','AIArt'].map(s => (
            <button key={s} onClick={() => setInput(s)}
              className="text-xs tag tag-reddit hover:border-orange-400 cursor-pointer transition-colors">
              r/{s}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

// ── Instagram JSON ────────────────────────────────────────────────────────────
function InstagramJsonImporter({ onJobStarted }) {
  const [dragging, setDragging] = useState(false)
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)
  const fileRef = useRef()

  const process = async (file) => {
    setLoading(true)
    setResult(null)
    try {
      const res = await importInstagramJson(file)
      setResult({ ok: true, ...res.data })
      onJobStarted()
    } catch (e) {
      setResult({ ok: false, msg: e.response?.data?.detail || e.message })
    }
    setLoading(false)
  }

  const onDrop = (e) => {
    e.preventDefault()
    setDragging(false)
    const file = e.dataTransfer.files[0]
    if (file) process(file)
  }

  return (
    <div className="flex flex-col gap-3 mt-3">
      <p className="text-sm text-mist">
        Go to <strong className="text-white">Instagram Settings → Your activity → Download your information</strong> and request a JSON export.
        Upload the <code className="text-acid">saved_posts.json</code> (or full export zip → extract it first).
        We'll parse all saved post URLs so you can open and screenshot-extract prompts one by one.
      </p>

      <div
        onDragOver={e => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => fileRef.current.click()}
        className={clsx(
          'border-2 border-dashed rounded-xl p-8 flex flex-col items-center gap-3 cursor-pointer transition-colors',
          dragging ? 'border-acid bg-acid/5' : 'border-ink-500 hover:border-ink-400 bg-ink-700/30'
        )}
      >
        <FileJson size={28} className={dragging ? 'text-acid' : 'text-mist'} />
        <p className="text-sm text-mist text-center">
          {loading ? 'Parsing…' : 'Drop saved_posts.json here or click to upload'}
        </p>
        {loading && <Loader size={16} className="animate-spin text-acid" />}
      </div>
      <input ref={fileRef} type="file" accept=".json" className="hidden" onChange={e => e.target.files[0] && process(e.target.files[0])} />

      {result && (
        <div className={clsx('p-3 rounded-lg text-sm', result.ok ? 'bg-acid/10' : 'bg-red-900/20')}>
          {result.ok ? (
            <>
              <p className="text-acid font-semibold">✓ Found {result.total_found} Instagram URLs</p>
              <p className="text-mist text-xs mt-1">{result.message}</p>
              {result.preview?.length > 0 && (
                <div className="mt-2 flex flex-col gap-1">
                  <p className="text-xs text-mist font-semibold">Preview (first 5):</p>
                  {result.preview.slice(0, 5).map((url, i) => (
                    <a key={i} href={url} target="_blank" rel="noreferrer"
                       className="text-xs text-pink-400 hover:text-pink-300 flex items-center gap-1 truncate">
                      <ExternalLink size={10} /> {url}
                    </a>
                  ))}
                </div>
              )}
            </>
          ) : (
            <p className="text-red-400">{result.msg}</p>
          )}
        </div>
      )}
    </div>
  )
}

// ── Image/Screenshot extract ─────────────────────────────────────────────────
function ImageExtractor({ onDone }) {
  const [dragging, setDragging] = useState(false)
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)
  const [sourceUrl, setSourceUrl] = useState('')
  const fileRef = useRef()

  const process = async (file) => {
    setLoading(true)
    setResult(null)
    try {
      const res = await extractFromImage(file, sourceUrl || null)
      setResult({ ok: true, ...res.data })
      onDone()
    } catch (e) {
      setResult({ ok: false, msg: e.response?.data?.detail || e.message })
    }
    setLoading(false)
  }

  const onDrop = (e) => {
    e.preventDefault()
    setDragging(false)
    const file = e.dataTransfer.files[0]
    if (file) process(file)
  }

  return (
    <div className="flex flex-col gap-3 mt-3">
      <p className="text-sm text-mist">
        Screenshot an Instagram post or any image containing a prompt. Claude Vision will read the text and extract all prompts automatically.
      </p>
      <input
        className="input w-full"
        placeholder="Source URL (optional, e.g. instagram.com/p/...)"
        value={sourceUrl}
        onChange={e => setSourceUrl(e.target.value)}
      />
      <div
        onDragOver={e => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => fileRef.current.click()}
        className={clsx(
          'border-2 border-dashed rounded-xl p-8 flex flex-col items-center gap-3 cursor-pointer transition-colors',
          dragging ? 'border-acid bg-acid/5' : 'border-ink-500 hover:border-ink-400 bg-ink-700/30'
        )}
      >
        <Image size={28} className={dragging ? 'text-acid' : 'text-mist'} />
        <p className="text-sm text-mist">{loading ? 'Extracting with Claude Vision…' : 'Drop screenshot here or click to upload'}</p>
        {loading && <Loader size={16} className="animate-spin text-acid" />}
      </div>
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={e => e.target.files[0] && process(e.target.files[0])} />

      {result && (
        <div className={clsx('p-3 rounded-lg text-sm', result.ok ? 'bg-acid/10' : 'bg-red-900/20')}>
          {result.ok ? (
            <>
              <p className="text-acid font-semibold">✓ Extracted {result.extracted} prompts, saved {result.saved}</p>
              {result.prompts?.map((p, i) => (
                <div key={i} className="mt-2 p-2 bg-ink-700 rounded text-xs font-mono text-white/80 border border-ink-500">
                  <p className="text-acid text-xs mb-1">{p.ai_model} · {p.output_type}</p>
                  {p.prompt_text}
                </div>
              ))}
            </>
          ) : (
            <p className="text-red-400">{result.msg}</p>
          )}
        </div>
      )}
    </div>
  )
}

// ── Text paste ────────────────────────────────────────────────────────────────
function TextExtractor({ onDone }) {
  const [text, setText] = useState('')
  const [source, setSource] = useState('manual')
  const [sourceUrl, setSourceUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)

  const run = async () => {
    if (!text.trim()) return
    setLoading(true)
    setResult(null)
    try {
      const res = await extractFromText(text, source, sourceUrl || null)
      setResult({ ok: true, ...res.data })
      setText('')
      onDone()
    } catch (e) {
      setResult({ ok: false, msg: e.response?.data?.detail || e.message })
    }
    setLoading(false)
  }

  return (
    <div className="flex flex-col gap-3 mt-3">
      <p className="text-sm text-mist">Paste any raw text — a Reddit thread copy, a caption, a post body. Claude will parse and extract all prompts.</p>
      <div className="grid grid-cols-2 gap-2">
        <select className="input" value={source} onChange={e => setSource(e.target.value)}>
          <option value="manual">Manual</option>
          <option value="reddit">Reddit</option>
          <option value="instagram">Instagram</option>
        </select>
        <input className="input" placeholder="Source URL (optional)" value={sourceUrl} onChange={e => setSourceUrl(e.target.value)} />
      </div>
      <textarea
        className="input w-full h-40 resize-none"
        placeholder="Paste text here…"
        value={text}
        onChange={e => setText(e.target.value)}
      />
      <button onClick={run} disabled={loading || !text.trim()} className="btn-acid self-end flex items-center gap-2">
        {loading ? <Loader size={14} className="animate-spin" /> : <AlignLeft size={14} />}
        Extract Prompts
      </button>
      {result && (
        <div className={clsx('p-3 rounded-lg text-sm', result.ok ? 'bg-acid/10' : 'bg-red-900/20')}>
          {result.ok
            ? <p className="text-acid font-semibold">✓ {result.extracted} extracted, {result.saved} saved</p>
            : <p className="text-red-400">{result.msg}</p>}
        </div>
      )}
    </div>
  )
}

// ── Jobs log ──────────────────────────────────────────────────────────────────
function JobsLog({ refresh }) {
  const [jobs, setJobs] = useState([])
  const [loading, setLoading] = useState(false)

  const load = async () => {
    setLoading(true)
    try {
      const res = await getJobs()
      setJobs(res.data.jobs)
    } catch {}
    setLoading(false)
  }

  useEffect(() => { load() }, [refresh])

  return (
    <div className="flex flex-col gap-3 mt-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-mist">Recent import jobs</p>
        <button onClick={load} className="text-mist hover:text-white transition-colors">
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>
      {jobs.length === 0
        ? <p className="text-xs text-ink-500 font-mono">No jobs yet.</p>
        : jobs.map(j => <JobStatus key={j.id} job={j} />)
      }
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function ImportPage() {
  const [jobRefresh, setJobRefresh] = useState(0)
  const bump = () => setJobRefresh(n => n + 1)

  return (
    <div className="p-8 max-w-3xl">
      <div className="mb-8">
        <h1 className="font-display font-bold text-3xl text-white">Import</h1>
        <p className="text-mist text-sm mt-0.5">Scrape Reddit threads · Parse Instagram JSON · Extract from screenshots</p>
      </div>

      <div className="flex flex-col gap-4">
        <Section title="Reddit Thread / Subreddit" icon={Link2} defaultOpen>
          <RedditImporter onJobStarted={bump} />
        </Section>

        <Section title="Instagram Saved Posts (Meta JSON Export)" icon={FileJson}>
          <InstagramJsonImporter onJobStarted={bump} />
        </Section>

        <Section title="Screenshot / Image Extract" icon={Image}>
          <ImageExtractor onDone={bump} />
        </Section>

        <Section title="Paste Text" icon={AlignLeft}>
          <TextExtractor onDone={bump} />
        </Section>

        <Section title="Import Jobs Log" icon={RefreshCw} defaultOpen>
          <JobsLog refresh={jobRefresh} />
        </Section>
      </div>
    </div>
  )
}
