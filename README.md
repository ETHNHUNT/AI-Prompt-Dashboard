# PromptVault 🧠

A local AI prompt library. Scrape Reddit, parse Instagram exports, extract prompts from screenshots.
**Zero cost** — uses Gemini free tier, OpenRouter free models, and/or Ollama locally.

---

## Setup

### 1. Get your API keys (all free)

| Provider | How to get | Free limit |
|---|---|---|
| **Gemini** (recommended default) | [aistudio.google.com](https://aistudio.google.com) → Get API Key | Flash-Lite: 1000 req/day · Flash: 250 req/day |
| **OpenRouter** | [openrouter.ai](https://openrouter.ai) → Keys | Varies by model, many are $0 |
| **Ollama** | `brew install ollama && ollama pull qwen2.5:7b` | Unlimited, 100% local |

### 2. Backend

```bash
cd backend
pip install -r requirements.txt

# Minimum: set at least one provider key
export GEMINI_API_KEY=your_key_here          # get free at aistudio.google.com
export OPENROUTER_API_KEY=your_key_here      # optional
export DEFAULT_PROVIDER=gemini               # gemini | openrouter | ollama

# Ollama config (only if using Ollama):
export OLLAMA_MODEL=qwen2.5:7b               # your text model
export OLLAMA_VISION_MODEL=llava             # your vision model

# OpenRouter model override (optional):
export OPENROUTER_MODEL=meta-llama/llama-4-maverick:free

python main.py
# → http://localhost:8000
```

### 3. Frontend

```bash
cd frontend
npm install
npm run dev
# → http://localhost:5173
```

---

## Model Detection — How It Works

**Priority order (highest to lowest):**
1. **LLM reads the surrounding text** — if a Reddit post says "here's my Kling 2.0 prompt", that label is used directly. This is the primary signal.
2. **Keyword fallback** — only triggered if LLM returned `"unknown"`. Scans prompt text for model signatures (e.g. `--ar`, `cfg scale`, `flux.1`, etc.)
3. **Stays as `"unknown"`** — if nothing matches

This means properly labelled posts from r/MidJourneyPrompts or r/Kling_AI are always tagged correctly.

---

## Provider Fallback Chain

If primary provider fails (rate limit hit, key missing), the system auto-retries:

```
Gemini → OpenRouter → Ollama
```

**For Reddit bulk text**: Uses `gemini-2.5-flash-lite` (1000 RPD free) — maximises throughput.
**For image/vision extraction**: Uses `gemini-2.5-flash` (250 RPD free, better quality).

---

## Import Methods

### Reddit
- Paste a thread URL or subreddit name (e.g. `MidJourneyPrompts`)
- Scrapes posts + body text + all comments + nested replies
- LLM extracts every prompt it finds
- Background job — check Jobs Log for live progress

### Instagram (Meta JSON Export)
1. Instagram → Settings → Your activity → Download your information → Request JSON
2. Upload `saved_posts.json`
3. App parses all 8900 saved post URLs
4. Open each → screenshot → drop into Image Extract → done

### Screenshot / Image Extract
- Drop any screenshot of an Instagram post or reel
- Vision model reads the text and extracts prompts
- Supports JPEG, PNG, WebP

### Paste Text
- Paste any raw text (Reddit copy, captions, thread body)
- LLM extracts and structures all prompts

---

## Good Free OpenRouter Models

| Model | Best for |
|---|---|
| `google/gemini-2.5-pro-exp-03-25:free` | Strong text extraction |
| `meta-llama/llama-4-maverick:free` | Fast, good reasoning |
| `deepseek/deepseek-chat-v3-0324:free` | Excellent instruction following |
| `qwen/qwen2.5-vl-3b-instruct:free` | Vision (image extraction) |
| `openrouter/free` | Auto-selects cheapest free model |

---

## Tech Stack
- FastAPI + SQLite
- React + Vite + Tailwind CSS
- Gemini API (free via AI Studio) — no SDK, direct REST
- OpenRouter (OpenAI-compatible API, many free models)
- Ollama (local, zero cost, OpenAI-compatible)
- Reddit public JSON API (no auth required)
