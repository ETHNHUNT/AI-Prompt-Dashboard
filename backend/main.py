from fastapi import FastAPI, UploadFile, File, HTTPException, BackgroundTasks, Form
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional, List
import sqlite3, json, httpx, base64, os, re, asyncio, tempfile, glob as _glob, shutil
from datetime import datetime
from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))

cancelled_jobs: set = set()

app = FastAPI(title="PromptVault API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)

DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "promptvault.db")

# ── ENV CONFIG ────────────────────────────────────────────────────────────────
GEMINI_API_KEY      = os.environ.get("GEMINI_API_KEY", "")
OPENROUTER_API_KEY  = os.environ.get("OPENROUTER_API_KEY", "")
OLLAMA_BASE_URL     = os.environ.get("OLLAMA_BASE_URL", "http://localhost:11434")
OLLAMA_MODEL        = os.environ.get("OLLAMA_MODEL", "qwen2.5:7b")
OLLAMA_VISION_MODEL = os.environ.get("OLLAMA_VISION_MODEL", "llava")
OPENROUTER_MODEL    = os.environ.get("OPENROUTER_MODEL", "google/gemini-2.5-pro-exp-03-25:free")
DEFAULT_PROVIDER    = os.environ.get("DEFAULT_PROVIDER", "gemini")
YTDLP_BIN           = os.environ.get("YTDLP_BIN", "/Users/vipinnandal/Library/Python/3.9/bin/yt-dlp")

# Gemini models: Flash-Lite = 1000 RPD free (bulk text), Flash = 250 RPD (vision)
GEMINI_TEXT_MODEL   = "gemini-2.5-flash"
GEMINI_VISION_MODEL = "gemini-2.5-flash"

# ── DB ────────────────────────────────────────────────────────────────────────

def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    conn = get_db()
    conn.execute("""
        CREATE TABLE IF NOT EXISTS prompts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            prompt_text TEXT NOT NULL,
            ai_model TEXT,
            output_type TEXT CHECK(output_type IN ('image','video','unknown')),
            source TEXT CHECK(source IN ('reddit','instagram','manual')),
            source_url TEXT,
            tags TEXT DEFAULT '[]',
            notes TEXT,
            reddit_author TEXT,
            reddit_score INTEGER,
            created_at TEXT DEFAULT (datetime('now')),
            raw_context TEXT,
            extraction_provider TEXT
        )
    """)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS import_jobs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            job_type TEXT,
            status TEXT DEFAULT 'pending',
            total INTEGER DEFAULT 0,
            processed INTEGER DEFAULT 0,
            errors INTEGER DEFAULT 0,
            started_at TEXT,
            finished_at TEXT,
            meta TEXT DEFAULT '{}'
        )
    """)
    conn.commit()
    conn.close()

init_db()

# ── PYDANTIC MODELS ───────────────────────────────────────────────────────────

class PromptCreate(BaseModel):
    prompt_text: str
    ai_model: Optional[str] = None
    output_type: Optional[str] = "unknown"
    source: Optional[str] = "manual"
    source_url: Optional[str] = None
    tags: Optional[List[str]] = []
    notes: Optional[str] = None

class PromptUpdate(BaseModel):
    prompt_text: Optional[str] = None
    ai_model: Optional[str] = None
    output_type: Optional[str] = None
    tags: Optional[List[str]] = None
    notes: Optional[str] = None

class RedditImportRequest(BaseModel):
    url: str
    limit: Optional[int] = None

class TextExtractRequest(BaseModel):
    text: str
    source: Optional[str] = "manual"
    source_url: Optional[str] = None
    provider: Optional[str] = None

class InstagramAutoRequest(BaseModel):
    session_cookie: str

# ── MODEL DETECTION (fallback only when LLM returns 'unknown') ────────────────

KNOWN_MODELS = {
    "midjourney":       ["midjourney", "/imagine", "--v 6", "--v6", "--v 5", "--style raw", "--ar", "mj prompt", "niji"],
    "dalle":            ["dall-e", "dalle", "dall·e", "gpt-image"],
    "stable diffusion": ["stable diffusion", "sdxl", "sd xl", "comfyui", "a1111", "automatic1111", "cfg scale", "sampler name", "steps:", "denoise"],
    "flux":             ["flux.1", "flux dev", "flux schnell", "flux pro", "black forest labs", "bfl"],
    "ideogram":         ["ideogram"],
    "leonardo":         ["leonardo.ai", "leonardo ai"],
    "firefly":          ["adobe firefly", "firefly"],
    "recraft":          ["recraft"],
    "kling":            ["kling", "kling ai", "kling 1.", "kling 2."],
    "runway":           ["runway", "gen-2", "gen-3", "gen3", "runway ml", "runwayml"],
    "sora":             ["sora", "openai video"],
    "pika":             ["pika", "pika labs", "pika 1.", "pika 2."],
    "luma":             ["luma", "dream machine", "luma ai"],
    "hailuo":           ["hailuo", "minimax video"],
    "wan":              ["wan2", "wan video", "wan2.1"],
    "higgsfield":       ["higgsfield", "cinema studio"],
    "veo":              ["veo", "veo 2", "veo2", "google veo"],
    "cogvideo":         ["cogvideo", "cogvideox"],
    "hunyuan":          ["hunyuan", "tencent video"],
}

VIDEO_MODELS = {"kling","runway","sora","pika","luma","hailuo","wan","higgsfield","veo","cogvideo","hunyuan"}
IMAGE_MODELS = {"midjourney","dalle","stable diffusion","flux","ideogram","leonardo","firefly","recraft"}
VIDEO_WORDS  = ["video","animation","motion"," fps","seconds long","camera movement","dolly","pan shot","zoom in","zoom out","cinematic clip"]
IMAGE_WORDS  = ["image","photo","portrait","illustration","artwork","painting","render","4k","8k","hyperrealistic","photorealistic","--ar"]

def detect_model_from_text(text: str) -> str:
    lower = text.lower()
    for model, kws in KNOWN_MODELS.items():
        if any(kw in lower for kw in kws):
            return model
    return "unknown"

def detect_output_type(text: str, model: str = None) -> str:
    if model and model != "unknown":
        if model in VIDEO_MODELS: return "video"
        if model in IMAGE_MODELS: return "image"
    lower = text.lower()
    v = sum(1 for w in VIDEO_WORDS if w in lower)
    i = sum(1 for w in IMAGE_WORDS if w in lower)
    if v > i: return "video"
    if i > 0: return "image"
    return "unknown"

def enrich_prompt(p: dict) -> dict:
    """Apply keyword detection ONLY as fallback when LLM returned 'unknown'."""
    text  = p.get("prompt_text", "")
    model = (p.get("ai_model") or "unknown").lower().strip()
    otype = (p.get("output_type") or "unknown").lower().strip()
    if model == "unknown":
        model = detect_model_from_text(text)
    if otype == "unknown":
        otype = detect_output_type(text, model)
    p["ai_model"]    = model
    p["output_type"] = otype
    return p

# ── SYSTEM PROMPT ─────────────────────────────────────────────────────────────

SYSTEM = """You are an AI prompt extraction specialist. Extract ALL prompts intended for AI image/video generation tools.

Tools include: Midjourney, DALL-E, Flux, Stable Diffusion, Kling, Runway, Sora, Pika, Luma, Hailuo, Wan, Higgsfield, Veo, HunyuanVideo, Cogvideo, Ideogram, Leonardo, Firefly, Recraft, etc.

Rules:
1. If the model name is explicitly mentioned in the surrounding text, use that exact name. This is the PRIMARY signal.
2. Only set ai_model to "unknown" if no model is mentioned anywhere near the prompt.
3. output_type: "image", "video", or "unknown"
4. Extract the FULL prompt, not truncated.
5. If no prompts found, return [].

Return ONLY a valid JSON array, no markdown, no explanation:
[{"prompt_text":"...","ai_model":"...","output_type":"...","context":"..."}]"""

def clean_json(raw: str) -> str:
    raw = raw.strip()
    raw = re.sub(r'<think>.*?</think>', '', raw, flags=re.DOTALL)
    raw = re.sub(r'^```json\s*', '', raw)
    raw = re.sub(r'^```\s*', '', raw)
    raw = re.sub(r'\s*```$', '', raw)
    return raw.strip()

# ── GEMINI ────────────────────────────────────────────────────────────────────

async def gemini_text(text: str) -> list:
    if not GEMINI_API_KEY:
        raise ValueError("GEMINI_API_KEY not set")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_TEXT_MODEL}:generateContent?key={GEMINI_API_KEY}"
    body = {
        "system_instruction": {"parts": [{"text": SYSTEM}]},
        "contents": [{"parts": [{"text": text[:12000]}]}],
        "generationConfig": {"temperature": 0.1, "maxOutputTokens": 4096}
    }
    async with httpx.AsyncClient(timeout=60) as c:
        r = await c.post(url, json=body)
        r.raise_for_status()
    raw = r.json()["candidates"][0]["content"]["parts"][0]["text"]
    return json.loads(clean_json(raw))

async def gemini_vision(b64: str, mime: str) -> list:
    if not GEMINI_API_KEY:
        raise ValueError("GEMINI_API_KEY not set")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_VISION_MODEL}:generateContent?key={GEMINI_API_KEY}"
    body = {
        "system_instruction": {"parts": [{"text": SYSTEM}]},
        "contents": [{"parts": [
            {"inline_data": {"mime_type": mime, "data": b64}},
            {"text": "Extract all AI prompts from this image. JSON only."}
        ]}],
        "generationConfig": {"temperature": 0.1, "maxOutputTokens": 4096}
    }
    async with httpx.AsyncClient(timeout=60) as c:
        r = await c.post(url, json=body)
        r.raise_for_status()
    raw = r.json()["candidates"][0]["content"]["parts"][0]["text"]
    return json.loads(clean_json(raw))

# ── OPENROUTER ────────────────────────────────────────────────────────────────

def _or_headers():
    return {
        "Authorization": f"Bearer {OPENROUTER_API_KEY}",
        "Content-Type": "application/json",
        "X-Title": "PromptVault"
    }

async def openrouter_text(text: str) -> list:
    if not OPENROUTER_API_KEY:
        raise ValueError("OPENROUTER_API_KEY not set")
    body = {
        "model": OPENROUTER_MODEL,
        "messages": [{"role":"system","content":SYSTEM},{"role":"user","content":text[:12000]}],
        "temperature": 0.1, "max_tokens": 4096
    }
    async with httpx.AsyncClient(timeout=60) as c:
        r = await c.post("https://openrouter.ai/api/v1/chat/completions", json=body, headers=_or_headers())
        r.raise_for_status()
    raw = r.json()["choices"][0]["message"]["content"]
    return json.loads(clean_json(raw))

async def openrouter_vision(b64: str, mime: str) -> list:
    if not OPENROUTER_API_KEY:
        raise ValueError("OPENROUTER_API_KEY not set")
    body = {
        "model": "qwen/qwen2.5-vl-3b-instruct:free",  # free vision model
        "messages": [
            {"role":"system","content":SYSTEM},
            {"role":"user","content":[
                {"type":"image_url","image_url":{"url":f"data:{mime};base64,{b64}"}},
                {"type":"text","text":"Extract all AI prompts from this image. JSON only."}
            ]}
        ],
        "temperature": 0.1, "max_tokens": 4096
    }
    async with httpx.AsyncClient(timeout=60) as c:
        r = await c.post("https://openrouter.ai/api/v1/chat/completions", json=body, headers=_or_headers())
        r.raise_for_status()
    raw = r.json()["choices"][0]["message"]["content"]
    return json.loads(clean_json(raw))

# ── OLLAMA ────────────────────────────────────────────────────────────────────

async def ollama_text(text: str) -> list:
    body = {
        "model": OLLAMA_MODEL,
        "messages": [{"role":"system","content":SYSTEM},{"role":"user","content":text[:8000]}],
        "stream": False, "options": {"temperature": 0.1}
    }
    async with httpx.AsyncClient(timeout=180) as c:
        r = await c.post(f"{OLLAMA_BASE_URL}/api/chat", json=body)
        r.raise_for_status()
    raw = r.json()["message"]["content"]
    return json.loads(clean_json(raw))

async def ollama_vision(b64: str, mime: str) -> list:
    body = {
        "model": OLLAMA_VISION_MODEL,
        "messages": [
            {"role":"system","content":SYSTEM},
            {"role":"user","content":[
                {"type":"image_url","image_url":{"url":f"data:{mime};base64,{b64}"}},
                {"type":"text","text":"Extract all AI prompts from this image. JSON only."}
            ]}
        ],
        "stream": False
    }
    async with httpx.AsyncClient(timeout=180) as c:
        r = await c.post(f"{OLLAMA_BASE_URL}/v1/chat/completions", json=body)
        r.raise_for_status()
    raw = r.json()["choices"][0]["message"]["content"]
    return json.loads(clean_json(raw))

# ── PROVIDER ROUTER ───────────────────────────────────────────────────────────

async def extract_text(text: str, provider: str = None) -> tuple:
    p = provider or DEFAULT_PROVIDER
    chain = [p] + [x for x in ["gemini","openrouter","ollama"] if x != p]
    errs = []
    for name in chain:
        try:
            if name == "gemini":    return await gemini_text(text), "gemini"
            if name == "openrouter": return await openrouter_text(text), "openrouter"
            if name == "ollama":    return await ollama_text(text), "ollama"
        except Exception as e:
            errs.append(f"{name}: {e}")
    raise RuntimeError(f"All providers failed: {'; '.join(errs)}")

async def extract_vision(b64: str, mime: str, provider: str = None) -> tuple:
    p = provider or DEFAULT_PROVIDER
    chain = [p] + [x for x in ["gemini","openrouter","ollama"] if x != p]
    errs = []
    for name in chain:
        try:
            if name == "gemini":    return await gemini_vision(b64, mime), "gemini"
            if name == "openrouter": return await openrouter_vision(b64, mime), "openrouter"
            if name == "ollama":    return await ollama_vision(b64, mime), "ollama"
        except Exception as e:
            errs.append(f"{name}: {e}")
    raise RuntimeError(f"All vision providers failed: {'; '.join(errs)}")

# ── DB SAVE ───────────────────────────────────────────────────────────────────

def save_prompts(prompts: list, source: str, source_url: str = None, provider: str = None) -> int:
    conn = get_db()
    saved = 0
    for p in prompts:
        p = enrich_prompt(p)
        if not p.get("prompt_text","").strip():
            continue
        conn.execute("""
            INSERT INTO prompts
              (prompt_text, ai_model, output_type, source, source_url, tags, raw_context, extraction_provider)
            VALUES (?,?,?,?,?,?,?,?)
        """, (
            p["prompt_text"].strip(), p.get("ai_model","unknown"),
            p.get("output_type","unknown"), source, source_url,
            "[]", p.get("context",""), provider or DEFAULT_PROVIDER
        ))
        saved += 1
    conn.commit()
    conn.close()
    return saved

# ── MEDIA DOWNLOAD (yt-dlp) ───────────────────────────────────────────────────

async def download_media(url: str, session_cookie: str = None) -> Optional[str]:
    """Fetch media thumbnail via yt-dlp --dump-json + httpx download.
    Returns temp file path or None. Raises Exception('auth_failed') on bad cookie.
    Caller must clean up os.path.dirname(returned_path) on success."""
    tmpdir = tempfile.mkdtemp(prefix="pv_media_")
    proc = None
    try:
        cookie_file = None
        if session_cookie:
            cookie_file = os.path.join(tmpdir, "cookies.txt")
            with open(cookie_file, "w") as f:
                f.write("# Netscape HTTP Cookie File\n")
                f.write(f".instagram.com\tTRUE\t/\tTRUE\t0\tsessionid\t{session_cookie}\n")
                f.write(f".www.instagram.com\tTRUE\t/\tTRUE\t0\tsessionid\t{session_cookie}\n")

        cmd = [YTDLP_BIN, "--dump-json", "--no-playlist", "--quiet", "--no-warnings"]
        if cookie_file:
            cmd += ["--cookies", cookie_file]
        cmd.append(url)

        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=60)

        if proc.returncode != 0:
            err = stderr.decode(errors="ignore").lower()
            if any(x in err for x in ("login", "401", "403", "not logged in", "checkpoint", "cookies", "private", "sorry")):
                shutil.rmtree(tmpdir, ignore_errors=True)
                raise Exception("auth_failed")
            shutil.rmtree(tmpdir, ignore_errors=True)
            return None

        try:
            meta = json.loads(stdout.decode(errors="ignore"))
        except Exception:
            shutil.rmtree(tmpdir, ignore_errors=True)
            return None

        thumbnail_url = meta.get("thumbnail")
        if not thumbnail_url:
            shutil.rmtree(tmpdir, ignore_errors=True)
            return None

        img_path = os.path.join(tmpdir, "media.jpg")
        async with httpx.AsyncClient(timeout=30, follow_redirects=True) as c:
            r = await c.get(thumbnail_url)
            if r.status_code != 200:
                shutil.rmtree(tmpdir, ignore_errors=True)
                return None
            with open(img_path, "wb") as f:
                f.write(r.content)

        return img_path  # caller owns tmpdir cleanup

    except asyncio.TimeoutError:
        if proc is not None:
            try:
                proc.kill()
                await proc.wait()
            except Exception:
                pass
        shutil.rmtree(tmpdir, ignore_errors=True)
        return None
    except Exception as e:
        if "auth_failed" in str(e):
            raise
        if isinstance(e, FileNotFoundError):
            print("download_media: yt-dlp not found in PATH")
        shutil.rmtree(tmpdir, ignore_errors=True)
        return None

# ── REDDIT SCRAPER ────────────────────────────────────────────────────────────

async def scrape_reddit(url: str) -> list:
    if "reddit.com" in url:
        clean = url.rstrip("/")
        if not clean.endswith(".json"):
            clean += ".json"
    else:
        sub = url.strip("/").lstrip("r/")
        clean = f"https://www.reddit.com/r/{sub}/new.json?limit=100"

    headers = {"User-Agent": "PromptVault/1.0"}
    async with httpx.AsyncClient(timeout=30) as c:
        r = await c.get(clean, headers=headers, follow_redirects=True)
        r.raise_for_status()
        data = r.json()

    chunks = []
    def walk(obj, depth=0):
        if depth > 8: return
        if isinstance(obj, dict):
            kind = obj.get("kind","")
            d = obj.get("data",{})
            if kind == "Listing":
                for child in d.get("children",[]): walk(child, depth+1)
            elif kind == "t3":
                title = d.get("title","")
                body  = d.get("selftext","")
                combined = f"{title}\n{body}".strip()
                if combined:
                    chunks.append({
                        "text": combined,
                        "author": d.get("author",""),
                        "score":  d.get("score",0),
                        "url":    f"https://reddit.com{d.get('permalink','')}",
                    })
                replies = d.get("comments",{})
                if replies: walk(replies, depth+1)
            elif kind == "t1":
                body = d.get("body","")
                if body and body not in ("[deleted]","[removed]"):
                    chunks.append({"text": body, "author": d.get("author",""), "score": d.get("score",0), "url": url})
                replies = d.get("replies","")
                if replies and isinstance(replies, dict): walk(replies, depth+1)
        elif isinstance(obj, list):
            for item in obj: walk(item, depth+1)

    walk(data)
    return chunks

async def fetch_post_detail(post_url: str) -> dict:
    """Fetch individual Reddit post JSON for OP comments + image URL.
    Returns {'op_comments': str, 'image_url': str|None}."""
    # Convert post URL to JSON endpoint
    clean = post_url.rstrip("/")
    if not clean.endswith(".json"):
        clean += ".json"
    clean += "?limit=500"

    headers = {"User-Agent": "PromptVault/1.0"}
    try:
        async with httpx.AsyncClient(timeout=20) as c:
            r = await c.get(clean, headers=headers, follow_redirects=True)
            r.raise_for_status()
            data = r.json()
    except Exception:
        return {"op_comments": "", "image_url": None}

    # data is [post_listing, comments_listing]
    op_author = ""
    image_url = None
    op_comments = []

    # Extract post author and image URL
    try:
        post = data[0]["data"]["children"][0]["data"]
        op_author = post.get("author", "")
        url_hint = post.get("url_overridden_by_dest", "") or post.get("url", "")
        if url_hint and any(url_hint.lower().endswith(ext) for ext in (".jpg", ".jpeg", ".png", ".webp", ".gif")):
            image_url = url_hint
        elif post.get("is_video") or post.get("is_gallery"):
            image_url = f"https://reddit.com{post.get('permalink', '')}"
        elif "preview" in post:
            try:
                image_url = post["preview"]["images"][0]["source"]["url"].replace("&amp;", "&")
            except Exception:
                pass
    except Exception:
        pass

    # Collect OP's comments only (same author as post)
    try:
        def collect_op(children):
            for child in children:
                if not isinstance(child, dict):
                    continue
                d = child.get("data", {})
                if child.get("kind") == "t1" and d.get("author") == op_author:
                    body = d.get("body", "")
                    if body and body not in ("[deleted]", "[removed]"):
                        op_comments.append(body)
                replies = d.get("replies", "")
                if isinstance(replies, dict):
                    collect_op(replies.get("data", {}).get("children", []))
        collect_op(data[1]["data"]["children"])
    except Exception:
        pass

    return {"op_comments": "\n\n".join(op_comments), "image_url": image_url}

# ── ROUTES ────────────────────────────────────────────────────────────────────

@app.get("/api/config")
def get_config():
    return {
        "providers": {
            "gemini":     bool(GEMINI_API_KEY),
            "openrouter": bool(OPENROUTER_API_KEY),
            "ollama":     True,
        },
        "default_provider": DEFAULT_PROVIDER,
        "models": {
            "gemini_text":    GEMINI_TEXT_MODEL,
            "gemini_vision":  GEMINI_VISION_MODEL,
            "openrouter":     OPENROUTER_MODEL,
            "ollama_text":    OLLAMA_MODEL,
            "ollama_vision":  OLLAMA_VISION_MODEL,
        }
    }

@app.get("/api/prompts")
def list_prompts(search:str=None, source:str=None, ai_model:str=None,
                 output_type:str=None, limit:int=100, offset:int=0):
    conn = get_db()
    q = "SELECT * FROM prompts WHERE 1=1"
    params = []
    if search:
        q += " AND (prompt_text LIKE ? OR ai_model LIKE ? OR tags LIKE ?)"
        params += [f"%{search}%"]*3
    if source:      q += " AND source=?";      params.append(source)
    if ai_model:    q += " AND ai_model=?";    params.append(ai_model)
    if output_type: q += " AND output_type=?"; params.append(output_type)
    total = conn.execute(f"SELECT COUNT(*) FROM ({q})", params).fetchone()[0]
    q += " ORDER BY created_at DESC LIMIT ? OFFSET ?"
    params += [limit, offset]
    rows = conn.execute(q, params).fetchall()
    conn.close()
    prompts = []
    for r in rows:
        p = dict(r)
        p["tags"] = json.loads(p.get("tags") or "[]")
        prompts.append(p)
    return {"prompts": prompts, "total": total, "limit": limit, "offset": offset}

@app.post("/api/prompts")
def create_prompt(data: PromptCreate):
    conn = get_db()
    model = data.ai_model or detect_model_from_text(data.prompt_text)
    otype = data.output_type if data.output_type and data.output_type != "unknown" else detect_output_type(data.prompt_text, model)
    cur = conn.execute(
        "INSERT INTO prompts (prompt_text,ai_model,output_type,source,source_url,tags,notes) VALUES (?,?,?,?,?,?,?)",
        (data.prompt_text, model, otype, data.source, data.source_url, json.dumps(data.tags), data.notes)
    )
    conn.commit()
    row = dict(conn.execute("SELECT * FROM prompts WHERE id=?", (cur.lastrowid,)).fetchone())
    conn.close()
    row["tags"] = json.loads(row.get("tags") or "[]")
    return row

@app.put("/api/prompts/{pid}")
def update_prompt(pid: int, data: PromptUpdate):
    conn = get_db()
    updates = {}
    if data.prompt_text  is not None: updates["prompt_text"]  = data.prompt_text
    if data.ai_model     is not None: updates["ai_model"]     = data.ai_model
    if data.output_type  is not None: updates["output_type"]  = data.output_type
    if data.tags         is not None: updates["tags"]         = json.dumps(data.tags)
    if data.notes        is not None: updates["notes"]        = data.notes
    if updates:
        conn.execute(f"UPDATE prompts SET {', '.join(k+'=?' for k in updates)} WHERE id=?",
                     list(updates.values()) + [pid])
        conn.commit()
    row = dict(conn.execute("SELECT * FROM prompts WHERE id=?", (pid,)).fetchone())
    conn.close()
    row["tags"] = json.loads(row.get("tags") or "[]")
    return row

@app.delete("/api/prompts/{pid}")
def delete_prompt(pid: int):
    conn = get_db()
    conn.execute("DELETE FROM prompts WHERE id=?", (pid,))
    conn.commit()
    conn.close()
    return {"ok": True}

@app.get("/api/stats")
def get_stats():
    conn = get_db()
    total = conn.execute("SELECT COUNT(*) FROM prompts").fetchone()[0]
    by_source   = [dict(r) for r in conn.execute("SELECT source, COUNT(*) as cnt FROM prompts GROUP BY source").fetchall()]
    by_model    = [dict(r) for r in conn.execute("SELECT ai_model, COUNT(*) as cnt FROM prompts GROUP BY ai_model ORDER BY cnt DESC LIMIT 15").fetchall()]
    by_type     = [dict(r) for r in conn.execute("SELECT output_type, COUNT(*) as cnt FROM prompts GROUP BY output_type").fetchall()]
    by_provider = [dict(r) for r in conn.execute("SELECT extraction_provider, COUNT(*) as cnt FROM prompts GROUP BY extraction_provider").fetchall()]
    conn.close()
    return {"total": total, "by_source": by_source, "by_model": by_model, "by_type": by_type, "by_provider": by_provider}

# ── IMPORT ROUTES ─────────────────────────────────────────────────────────────

@app.post("/api/import/reddit")
async def import_reddit(req: RedditImportRequest, background_tasks: BackgroundTasks):
    conn = get_db()
    cur = conn.execute(
        "INSERT INTO import_jobs (job_type,status,started_at,meta) VALUES ('reddit','running',?,?)",
        (datetime.now().isoformat(), json.dumps({"url": req.url}))
    )
    job_id = cur.lastrowid
    conn.commit(); conn.close()
    background_tasks.add_task(_run_reddit_import, job_id, req.url, req.limit)
    return {"job_id": job_id, "status": "running"}

async def _run_reddit_import(job_id: int, url: str, limit: int = None):
    conn = get_db()
    try:
        chunks = await scrape_reddit(url)
        if limit:
            chunks = chunks[:limit]
        conn.execute("UPDATE import_jobs SET total=? WHERE id=?", (len(chunks), job_id))
        conn.commit()
        saved_total = 0
        error_log = []
        for i, chunk in enumerate(chunks):
            if job_id in cancelled_jobs:
                cancelled_jobs.discard(job_id)
                conn.execute(
                    "UPDATE import_jobs SET status='cancelled',finished_at=?,meta=? WHERE id=?",
                    (datetime.now().isoformat(), json.dumps({"saved": saved_total, "cancelled": True}), job_id)
                )
                conn.commit()
                return
            try:
                post_url = chunk.get("url", "")
                extra_text = ""
                image_path = None

                # Only deep-fetch for Reddit post URLs (not comment chunks from thread scrapes)
                if "reddit.com" in post_url and "/comments/" in post_url:
                    detail = await fetch_post_detail(post_url)
                    if detail["op_comments"]:
                        extra_text = detail["op_comments"]
                    if detail["image_url"]:
                        try:
                            image_path = await download_media(detail["image_url"])
                        except Exception:
                            pass

                # Text extraction on post text + OP comments combined
                combined_text = chunk["text"]
                if extra_text:
                    combined_text += f"\n\nOP Comments:\n{extra_text}"
                prompts, provider = await extract_text(combined_text)
                saved_total += save_prompts(prompts, "reddit", post_url, provider)

                # Vision extraction on post image if downloaded
                if image_path:
                    try:
                        with open(image_path, "rb") as f:
                            b64 = base64.b64encode(f.read()).decode()
                        vision_prompts, vision_provider = await extract_vision(b64, "image/jpeg")
                        saved_total += save_prompts(vision_prompts, "reddit", post_url, vision_provider)
                    except Exception as e:
                        print(f"Reddit vision error chunk {i}: {e}")
                    finally:
                        shutil.rmtree(os.path.dirname(image_path), ignore_errors=True)

                conn.execute("UPDATE import_jobs SET processed=? WHERE id=?", (i + 1, job_id))
                conn.commit()
                await asyncio.sleep(0.5)
            except Exception as e:
                print(f"Reddit chunk {i} error: {e}")
                error_log.append(f"URL {i}: {str(e)[:120]}")
                conn.execute("UPDATE import_jobs SET errors=errors+1 WHERE id=?", (job_id,))
                conn.commit()
        conn.execute(
            "UPDATE import_jobs SET status='done',finished_at=?,meta=? WHERE id=?",
            (datetime.now().isoformat(), json.dumps({"url": url, "saved": saved_total, "errors": error_log[-20:]}), job_id)
        )
        conn.commit()
    except Exception as e:
        conn.execute(
            "UPDATE import_jobs SET status='error',finished_at=?,meta=? WHERE id=?",
            (datetime.now().isoformat(), json.dumps({"error": str(e)}), job_id)
        )
        conn.commit()
    finally:
        conn.close()

async def _run_instagram_auto(job_id: int, session_cookie: str):
    conn = get_db()
    try:
        # Collect all unique Instagram URLs from all instagram_urls jobs
        rows = conn.execute(
            "SELECT meta FROM import_jobs WHERE job_type='instagram_urls' ORDER BY started_at DESC"
        ).fetchall()
        all_urls = []
        seen = set()
        for row in rows:
            meta = json.loads(row["meta"] or "{}")
            for u in meta.get("urls", []):
                if u not in seen:
                    seen.add(u)
                    all_urls.append(u)

        conn.execute("UPDATE import_jobs SET total=? WHERE id=?", (len(all_urls), job_id))
        conn.commit()
        saved_total = 0
        error_log = []

        for i, url in enumerate(all_urls):
            if job_id in cancelled_jobs:
                cancelled_jobs.discard(job_id)
                conn.execute(
                    "UPDATE import_jobs SET status='cancelled',finished_at=?,meta=? WHERE id=?",
                    (datetime.now().isoformat(), json.dumps({"saved": saved_total, "cancelled": True}), job_id)
                )
                conn.commit()
                return
            image_path = None
            try:
                image_path = await download_media(url, session_cookie=session_cookie)
                if image_path:
                    with open(image_path, "rb") as f:
                        b64 = base64.b64encode(f.read()).decode()
                    prompts, provider = await extract_vision(b64, "image/jpeg")
                    saved_total += save_prompts(prompts, "instagram", url, provider)
                else:
                    conn.execute("UPDATE import_jobs SET errors=errors+1 WHERE id=?", (job_id,))
                conn.execute("UPDATE import_jobs SET processed=? WHERE id=?", (i + 1, job_id))
                conn.commit()
                await asyncio.sleep(2)
            except Exception as e:
                if "auth_failed" in str(e):
                    conn.execute(
                        "UPDATE import_jobs SET status='error',finished_at=?,meta=? WHERE id=?",
                        (datetime.now().isoformat(), json.dumps({"auth_failed": True, "saved": saved_total}), job_id)
                    )
                    conn.commit()
                    return
                print(f"Instagram auto error URL {i}: {e}")
                error_log.append(f"URL {i}: {str(e)[:120]}")
                conn.execute("UPDATE import_jobs SET errors=errors+1 WHERE id=?", (job_id,))
                conn.commit()
            finally:
                if image_path:
                    shutil.rmtree(os.path.dirname(image_path), ignore_errors=True)

        conn.execute(
            "UPDATE import_jobs SET status='done',finished_at=?,meta=? WHERE id=?",
            (datetime.now().isoformat(), json.dumps({"saved": saved_total, "errors": error_log[-20:]}), job_id)
        )
        conn.commit()
    except Exception as e:
        conn.execute(
            "UPDATE import_jobs SET status='error',finished_at=?,meta=? WHERE id=?",
            (datetime.now().isoformat(), json.dumps({"error": str(e)}), job_id)
        )
        conn.commit()
    finally:
        conn.close()

@app.post("/api/import/instagram-json")
async def import_instagram_json(file: UploadFile = File(...)):
    content = await file.read()
    try:
        data = json.loads(content)
    except Exception:
        raise HTTPException(400, "Invalid JSON file")

    urls = []
    def extract_urls(obj, depth=0):
        if depth > 6: return
        if isinstance(obj, dict):
            for k in ("href","uri","url"):
                v = obj.get(k)
                if v and "instagram.com" in str(v): urls.append(str(v))
            for v in obj.values(): extract_urls(v, depth+1)
        elif isinstance(obj, list):
            for item in obj: extract_urls(item, depth+1)

    extract_urls(data)
    unique_urls = list(dict.fromkeys(urls))

    conn = get_db()
    cur = conn.execute(
        "INSERT INTO import_jobs (job_type,status,total,started_at,meta) VALUES ('instagram_urls','pending',?,?,?)",
        (len(unique_urls), datetime.now().isoformat(), json.dumps({"urls": unique_urls}))
    )
    job_id = cur.lastrowid
    conn.commit(); conn.close()

    return {
        "job_id": job_id,
        "total_found": len(unique_urls),
        "preview": unique_urls[:20],
        "message": f"Found {len(unique_urls)} saved Instagram URLs. Open each link, screenshot it, then use Image Extract to pull prompts."
    }

@app.post("/api/import/instagram-auto")
async def instagram_auto(req: InstagramAutoRequest, background_tasks: BackgroundTasks):
    if not req.session_cookie.strip():
        raise HTTPException(400, "session_cookie is required")
    # Persist cookie to .env so it survives restarts
    env_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")
    lines = []
    if os.path.exists(env_path):
        with open(env_path) as f:
            lines = f.readlines()
    found = False
    for idx, line in enumerate(lines):
        if line.startswith("INSTAGRAM_SESSION_COOKIE="):
            lines[idx] = f"INSTAGRAM_SESSION_COOKIE={req.session_cookie}\n"
            found = True
            break
    if not found:
        lines.append(f"INSTAGRAM_SESSION_COOKIE={req.session_cookie}\n")
    with open(env_path, "w") as f:
        f.writelines(lines)

    conn = get_db()
    cur = conn.execute(
        "INSERT INTO import_jobs (job_type,status,started_at,meta) VALUES ('instagram_auto','running',?,?)",
        (datetime.now().isoformat(), json.dumps({}))
    )
    job_id = cur.lastrowid
    conn.commit()
    conn.close()
    background_tasks.add_task(_run_instagram_auto, job_id, req.session_cookie.strip())
    return {"job_id": job_id, "status": "running"}

@app.post("/api/import/jobs/{job_id}/stop")
async def stop_job(job_id: int):
    cancelled_jobs.add(job_id)
    conn = get_db()
    conn.execute(
        "UPDATE import_jobs SET status='cancelled',finished_at=? WHERE id=? AND status='running'",
        (datetime.now().isoformat(), job_id)
    )
    conn.commit()
    conn.close()
    return {"ok": True}

@app.post("/api/import/image-extract")
async def extract_from_image(
    file: UploadFile = File(...),
    source_url: Optional[str] = Form(None),
    provider: Optional[str] = Form(None)
):
    content = await file.read()
    b64  = base64.b64encode(content).decode()
    mime = file.content_type or "image/jpeg"
    try:
        prompts, used = await extract_vision(b64, mime, provider)
    except Exception as e:
        raise HTTPException(500, str(e))
    saved = save_prompts(prompts, "instagram", source_url, used)
    return {"extracted": len(prompts), "saved": saved, "provider": used, "prompts": [enrich_prompt(p) for p in prompts]}

@app.post("/api/import/text-extract")
async def extract_from_text(body: TextExtractRequest):
    if not body.text.strip():
        raise HTTPException(400, "No text provided")
    try:
        prompts, used = await extract_text(body.text, body.provider)
    except Exception as e:
        raise HTTPException(500, str(e))
    saved = save_prompts(prompts, body.source or "manual", body.source_url, used)
    return {"extracted": len(prompts), "saved": saved, "provider": used, "prompts": [enrich_prompt(p) for p in prompts]}

@app.get("/api/import/jobs")
def list_jobs():
    conn = get_db()
    rows = conn.execute("SELECT * FROM import_jobs ORDER BY started_at DESC LIMIT 30").fetchall()
    conn.close()
    return {"jobs": [dict(r) | {"meta": json.loads(r["meta"] or "{}")} for r in rows]}

@app.get("/api/import/jobs/{job_id}")
def get_job(job_id: int):
    conn = get_db()
    row = conn.execute("SELECT * FROM import_jobs WHERE id=?", (job_id,)).fetchone()
    conn.close()
    if not row: raise HTTPException(404)
    return dict(row) | {"meta": json.loads(row["meta"] or "{}")}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
