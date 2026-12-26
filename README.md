# lifepaths — Chat with your future self

Open the home page and send a message or choose a starter question. You can chat immediately with one imagined future self. You can also use the decision roundtables if you want to explore multiple paths.

Built to run with **zero separate API keys** on macOS Apple Silicon (M1–M4) using your own **Google Antigravity CLI** (`agy` with **Gemini 4 Neon** / **Gemini Helium**), signed-in **Gemini CLI**, or 100% offline **Ollama**, paired with native MLX voice cloning (**`f5-tts-mlx`**) and optional **LivePortrait** MPS facial animation.

---

## Research Foundation & 4 Core Upgrades

`lifepaths` builds directly on the cognitive-reflection architecture of **Poonsiriwong et al., MIT Media Lab** (*"Future You"* / AI-Generated Future Selves, [arXiv:2512.05397v2](https://arxiv.org/abs/2512.05397)) and pairs every decision session with a pre/post **Decisional Conflict Scale (DCS)** audit inspired by O'Connor's clinical decision framework.

It introduces **four core architectural upgrades** over single-trajectory future-self systems:

1. **Flexible `T + N` Time Horizon**
   Rather than fixing every twin at age 60, each decision session targets the horizon that matches the decision's real feedback loop (**`T+5`**, **`T+10`**, or **`T+30`** years). Milestones, career/family context, speaking cadence, and portrait aging adapt to the exact future year and age.
2. **4D Autobiographical Future Memories with Mandatory `tradeoffs_and_regrets`**
   Extends the 3 classic subjective well-being dimensions (**Evaluative**, **Affective**, **Eudaimonic**) with a mandatory 4th anti-sycophancy dimension — **`tradeoffs_and_regrets`** — alongside year-by-year timeline milestones, first-person episodic vignettes, and self-acknowledged blind spots. Every twin's memory sheet is live-inspectable in the UI, and each reply tags the exact dimensions it draws upon.
3. **Novel Option C Synthesizer**
   Before generating twins, the synthesizer reads your persistent **Life Story**, values, fears, and relationships to surface the *latent value tension* underneath Option A vs. Option B — then proposes a concrete, non-obvious **Option C** (explicitly avoiding a lazy 50/50 split) that expands your choice space while owning its own distinct risks. You can preview, edit, or lock Option C before generating twins, and convene a **3-Way Roundtable** where Paths A, B, and C actively critique one another's blind spots with rotated speaking order.
4. **Local-First Dual-Loop Multimodal Stack**
   - **LLM Router**: **Google Antigravity CLI** (`antigravity_cli`, recommended default for `gemini-4-neon` / `gemini-helium`), `$0` local **Gemini CLI**, or `$0` offline **Ollama**, with one-click switching to **Google Gemini API** or **Anthropic Claude** in `.env` or the in-app Provider Settings dialog.
   - **Zero-Shot Voice Cloning**: Native Apple Silicon **`f5-tts-mlx`** clones your voice locally from a 15–30 second browser recording or upload (with optional **ElevenLabs** or **Disabled** modes).
   - **Dual-Loop Zero-Latency Avatar Switcher**: Generates aged, context-dressed portraits (Gemini Image API if `GEMINI_API_KEY` is provided, or editorial Pillow studio grading with zero keys) plus two seamless MP4 loops — `idle_listening.mp4` and `speaking_loop.mp4` — via optional **LivePortrait (MPS)** or built-in **`ffmpeg`** motion loops, crossfaded instantaneously in sync with Web Audio API TTS playback.

---

## Zero-Cost Quickstart (No Paid API Keys Needed)

### 1. Clone the repository

```bash
git clone https://github.com/Akash190104/lifepaths.git
cd lifepaths
```

### 2. Prerequisites (macOS Apple Silicon)

```bash
brew install uv ffmpeg
```

Choose **any** zero-API-key LLM backend (you can switch anytime inside **AI settings**):

- **Option A — Google Antigravity CLI (cleanest frictionless setup — runs Gemini Helium & Gemini 4 Neon on your Antigravity plan, zero separate API keys):**
  ```bash
  curl -fsSL https://antigravity.google/cli/install.sh | bash && agy
  ```
  Defaults to `LLM_PROVIDER=antigravity_cli` with `ANTIGRAVITY_MODEL=gemini-helium` for chat, roundtables, and Life Story follow-ups, while **`gemini-4-neon`** drafts your Life Story for review on `/story` (you can also switch to `gemini-4-neon`, `gemini-4-carbon`, or `gemini-4-hydrogen` in `.env` or **AI settings**).
- **Option B — Gemini CLI (`$0` via your own Google login):**
  ```bash
  npm install -g @google/gemini-cli
  gemini   # complete one-time Google sign-in
  ```
- **Option C — 100% Offline Ollama (`$0`, runs locally on Apple Silicon):**
  ```bash
  brew install ollama
  ollama serve          # or open Ollama.app
  ollama pull gemma3:12b
  ```
  Then set `LLM_PROVIDER=ollama` in `.env` (or switch live in **AI settings**).

> **Tip — Instant Text-Only vs. Voice Mode:** For the fastest zero-friction experience, you can set `TTS_PROVIDER=disabled` in `.env` (or choose **Disabled (Instant Text-Only)** in **AI settings**) alongside local **`f5-tts-mlx`** voice cloning or optional **ElevenLabs** voice cloning & accent tuning in **Voice Lab** (`/voice-lab`).

### 3. Configure & Install

```bash
# 1. Copy the local config template
cp .env.example .env

# 2. Run turnkey Apple Silicon setup (creates Python 3.12 backend/.venv + f5-tts-mlx + frontend deps)
./scripts/setup_apple_silicon_ml.sh
```

> If you skipped frontend installation or want to install frontend packages manually:
> ```bash
> cd frontend && npm install
> ```

### 4. Run the Full Stack (`./scripts/dev.sh`)

```bash
./scripts/dev.sh
```

This launches both the FastAPI backend and Next.js 15 frontend together with clean `Ctrl+C` shutdown:

- **Frontend Studio**: [http://localhost:3000](http://localhost:3000)
- **FastAPI Swagger Docs**: [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)
- **Live Diagnostics / Health**: [http://127.0.0.1:8000/api/health](http://127.0.0.1:8000/api/health)

If port 8000 is taken, run `PORT=8001 ./scripts/dev.sh` or set `PORT=8001` in your existing `.env`. The runner passes the API address to Next.js.

### 5. Start chatting

At [localhost:3000](http://localhost:3000), try “What do we do on a quiet Sunday?” The default is 10 years ahead. Before starting a chat, you can choose 1, 5, 10, 20 or 30 years. In supported browsers, the mic dictates a draft using the browser’s speech service. Review it and send when ready.

- **History** reopens chats saved in this browser. The app keeps these conversations in local storage, separate from the roundtable database. Clearing site data removes them.
- **More options** lets you turn off **Use my profile**, open **About me**, or change **AI settings**. Each request sends recent turns in the current thread to the configured model along with any enabled profile details. A cloud provider may process or store those inputs. Start a new chat after turning off the profile to exclude details mentioned in earlier messages.
- The answers describe a possible future. They are imaginative reflections and cannot predict what will happen.

### My style

Style matching starts with the wording in the active conversation. The browser also summarizes patterns in up to 60 recent user messages across saved chats once it finds at least three eligible messages. Suggested questions and AI replies are excluded. Other chats contribute observations about sentence structure and punctuation without sharing their raw text. The observations are approximate and some patterns are English-specific.

**My style** lets you review the patterns, add personal examples, adjust phrasing preferences or turn matching off. **Rephrase in my style** lets you change the last answer and undo the change before moving on. Your saved style applies across **1-on-1 Future Chat**, **Session Twin Chats**, and **3-Way Roundtables**. Your notes and examples are saved separately in the local SQLite database (`data/lifepaths.db`). Clear the fields and save to remove them. When enabled, the model receives these references with each request, independently of **Use my profile**. The model weights are unchanged.

> **Tip:** Pasting a few short excerpts from your own journal entries or letters to your future self into **My style → Your own texts** helps your future self sound unmistakably like you — stored strictly locally in SQLite.

### Life story interview

Open **Life story** (`/story`) from chat. You can start with an empty profile. Allow about 20–30 minutes for 19 answers, depending on how much you share and how quickly your model responds. An existing profile can inform the opening question. Progress counts only your answers in this interview.

The seven chapters cover your life now, growing up, turning points, relationships, work and identity, patterns under pressure, and the future you want. Type or dictate one answer at a time. **Go deeper** explores your last answer. **Different question** changes the prompt. The chapter picker lets you change subjects. Review after any answer or keep going beyond the suggested pace.

The transcript, unsent text and draft edits are stored in this browser. Reopen **Life story** on the same site to resume. Clearing site data or choosing **Start over** removes this working copy. The configured AI provider receives the interview and saved profile for follow-ups and drafting, independently of the chat's **Use my profile** toggle.

**Review story** creates an editable first-person account and proposes updates to **About me**. Check the details, especially anything carried over from your existing profile. You can opt in to append observations about your wording to **My style**. **Save my story** updates the local profile and clears the browser interview draft. Future chat can use the saved account when **Use my profile** is enabled.

### Optional decision roundtables

Open **More options → Decision roundtables** (`/roundtables`) for the original decision workflow.


1. Open **Life story** (`/story`) for the interview or **About me** (`/profile`) to edit personal details and optional voice or face media directly.
2. Open **New Decision** (`/new`), choose your horizon (`T+5`, `T+10`, or `T+30`), fill out Option A & Option B, record your pre-session Decisional Conflict baseline, and click **Preview Option C** before launching live SSE twin synthesis.
3. In the **Session Workspace** (`/session/[id]`), talk 1-on-1 with Future Self A, B, or C, inspect their 4D memories and cited dimensions, host a **3-Way Roundtable**, and complete the **Post-Session Audit** to measure your Decisional Conflict Scale delta (`post_dcs_score - pre_dcs_score`).

---

## Apple Silicon Voice Cloning (`f5-tts-mlx`) & Optional LivePortrait

### Local Voice Cloning (`f5-tts-mlx`)

`./scripts/setup_apple_silicon_ml.sh` installs `f5-tts-mlx` directly into `backend/.venv` (Python 3.12).

- Upload or record a 15–30 second reference clip on `/profile` — the backend normalizes it with `ffmpeg` to 24 kHz mono PCM WAV (`data/media/reference/reference_voice.wav`).
- Tune quality vs. speed in `.env`:
  ```env
  TTS_PROVIDER=f5_tts
  F5_TTS_QUANTIZATION=0    # 0 (fp16), 4 (4-bit), or 8 (8-bit)
  F5_TTS_SPEED=1.0
  ```
- First voice synthesis automatically downloads the F5-TTS MLX weights into your local HuggingFace cache.
- You can also switch `TTS_PROVIDER` to `elevenlabs` (requires `ELEVENLABS_API_KEY` + `ELEVENLABS_VOICE_ID`, with browser recording, Instant Voice Cloning, and live accent/prosody tuning at **`/voice-lab`**) or `disabled` for instant text-only mode at any time.

### Optional Neural LivePortrait Dual-Loop Avatars (MPS)

Out of the box, `AVATAR_MODE=liveportrait_loops` uses `ffmpeg` to generate smooth 4-second `idle_listening.mp4` and `speaking_loop.mp4` motion loops with zero extra downloads.

To upgrade to full neural facial animation via **KwaiVGI/LivePortrait** on Apple Silicon MPS:

```bash
./scripts/setup_apple_silicon_ml.sh --with-liveportrait
```

This script:
1. Clones `https://github.com/KwaiVGI/LivePortrait.git` into `vendor/LivePortrait` (gitignored).
2. Builds an isolated Python 3.10 virtualenv at `vendor/LivePortrait/.venv` via `uv`, handling the macOS arm64 `tokenizers` binary wheel quirk automatically.
3. Downloads `KlingTeam/LivePortrait` weights via `huggingface-cli` into `vendor/LivePortrait/pretrained_weights`.
4. Prints the exact `LIVEPORTRAIT_PYTHON=...` line to copy into `.env`.

> **Optional aged portraits:** Even while keeping `LLM_PROVIDER=antigravity_cli`, `gemini_cli`, or `ollama`, adding a `GEMINI_API_KEY` in `.env` enables Gemini image generation (`gemini-2.5-flash-image`) to age and dress your reference face photo for each twin's `T+N` life context. Without it, `lifepaths` generates editorial color-graded portraits locally with Pillow.

---

## Privacy & Local-First Data

`lifepaths` is designed so your personal reflections stay on your own machine:

- **`data/lifepaths.db`**, **`data/media/`** (reference voice clips, portraits, generated audio/video), and **`.env`** are all gitignored and stored strictly locally on disk.
- Browser-only chat history (`/`), style summaries, and in-progress `/story` interview drafts stay in your browser's local storage until you save or clear them.
- Nothing leaves your machine except the specific prompts, profile/style excerpts, or audio clips sent to whichever AI or TTS provider you choose (or nothing at all when running offline with Ollama + local `f5-tts-mlx` / `disabled`).

---

## Optional Docker Compose

> **Apple Silicon ML Note:** Docker Desktop on macOS runs Linux containers inside a VM without Metal/MLX GPU passthrough. **`f5-tts-mlx` and LivePortrait MPS run natively on host macOS outside Docker** via `./scripts/dev.sh`. Use Docker when you want containerized API/UI isolation with host Ollama (`http://host.docker.internal:11434`) or cloud LLM/TTS providers.

```bash
cp .env.example .env
docker compose up
```

- Mounts `./data:/app/data` for persistent SQLite storage and generated media.
- Uses named volumes (`backend_venv`, `frontend_node_modules`, `frontend_next`) so Linux container dependencies never overwrite your host macOS `backend/.venv` or `frontend/node_modules`.

---

## Repository Layout

```text
lifepaths/
├── .env.example                     # Zero-API-key local default config template
├── .gitignore
├── docker-compose.yml               # Optional containerized backend + frontend
├── README.md
├── scripts/
│   ├── setup_apple_silicon_ml.sh    # Turnkey Apple Silicon Python 3.12 + MLX + LivePortrait setup
│   └── dev.sh                       # Combined FastAPI + Next.js dev runner
├── data/                            # Local SQLite DB & generated media (gitignored)
│   ├── lifepaths.db                 # Created automatically on startup
│   └── media/
│       ├── reference/               # Normalized reference_voice.wav & reference_face.jpg
│       ├── twins/                   # Per-twin portrait.png, MP4 loops, and TTS audio
│       └── voice_lab/               # On-demand Voice Lab TTS preview clips
├── vendor/                          # Optional local LivePortrait checkout (gitignored)
├── backend/
│   ├── pyproject.toml               # Python 3.12 deps + optional `mlx-tts` & `dev` extras
│   ├── config.py                    # Pydantic settings & data path resolution
│   ├── database.py                  # Async SQLite / SQLModel engine & idempotent migrations
│   ├── models.py                    # 4D Memory, WritingStyle, Interview, SQLModel tables & DTOs
│   ├── main.py                      # FastAPI REST + SSE server & static `/media` mount
│   ├── prompts/
│   │   ├── future_chat.py           # 1-on-1 Future Chat prompt & WritingStyle voice match
│   │   ├── life_story_interview.py  # 7-chapter Life Story interview & Neon drafting prompts
│   │   ├── option_c.py              # Latent tension & Novel Option C synthesis prompt
│   │   ├── memory_gen.py            # 4D Autobiographical Future Memory generation prompt
│   │   ├── twin_chat.py             # Grounded 1-on-1 twin system prompt, citations & probes
│   │   └── roundtable.py            # 3-Way cross-twin critique prompt
│   ├── services/
│   │   ├── llm.py                   # AntigravityCLI, GeminiCLI, Ollama, GeminiAPI & Anthropic
│   │   ├── tts.py                   # LocalF5TTS (MLX/MPS), ElevenLabs Voice Lab & Disabled
│   │   └── avatar.py                # Aged portrait + LivePortrait / ffmpeg dual-loop pipeline
│   └── tests/
│       └── test_api.py              # Async API, SSE, interview, style, Voice Lab & DCS tests
└── frontend/
    ├── package.json                 # Next.js 15 + React + Tailwind + Radix primitives
    └── src/
        ├── app/
        │   ├── page.tsx             # One-on-one future chat
        │   ├── story/page.tsx       # 7-chapter Life story interview, local draft & review
        │   ├── roundtables/page.tsx # Dashboard & past decision sessions with DCS insights
        │   ├── profile/page.tsx     # About me editor & optional voice/face media
        │   ├── voice-lab/page.tsx   # Voice Lab: mic recorder, ElevenLabs cloning & A/B TTS
        │   ├── new/page.tsx         # Decision elicitation, T+N horizon, DCS baseline & Option C
        │   └── session/[id]/page.tsx# 3-Way Roundtable, 1-on-1 Twin Chat, 4D Inspector & Audit
        ├── components/              # StyleDialog, DictateButton, TwinAvatarCard, MemoryInspector,
        │                            # ChatPane, RoundtablePane, ProviderSettingsDialog, etc.
        └── lib/                     # Typed API client, SSE parsers, writing-style & DTO types
```

---

## API Overview

Static generated media (portraits, MP4 loops, TTS audio) is served under `/media/...`.

| Method & Route | Description |
| --- | --- |
| `GET /api/health` | Health status, active runtime config, and live `llm` / `tts` / `avatar` diagnostics |
| `GET /api/settings` · `PUT /api/settings` | Inspect or live-update active LLM, TTS, and Avatar provider settings |
| `GET /api/profile` · `PUT /api/profile` | Read or update persistent Life Story, core values, relationships, fears, and aspirations |
| `POST /api/profile/interview/turn` | Return the chapter outline and opening question with empty messages, or request a contextual follow-up with optional `deeper` |
| `POST /api/profile/interview/assimilate` | Draft a profile and style observations for review. Legacy clients can set `save_immediately` explicitly |
| `POST /api/profile/interview/save` | Save the edited profile with its `based_on` timestamp and optional `style_notes` |
| `POST /api/profile/voice` | Upload/record reference voice clip (normalized to 24 kHz mono WAV) + optional transcript |
| `POST /api/profile/face` | Upload reference portrait image (normalized RGB JPEG for twin aging/styling) |
| `GET /api/voice-lab/elevenlabs/voices` | List available ElevenLabs voices (cloned first) and live subscription credit usage |
| `POST /api/voice-lab/elevenlabs/clone` | Instant-clone one or more uploaded/recorded voice samples to ElevenLabs with accent metadata |
| `DELETE /api/voice-lab/elevenlabs/voices/{voice_id}` | Delete a cloned ElevenLabs voice and clear it if active on the profile |
| `POST /api/voice-lab/preview-tts` | Generate an A/B preview clip via ElevenLabs or local `f5-tts-mlx` with estimated credit cost |
| `GET /api/future-chat/style` · `PUT /api/future-chat/style` | Read or update writing preferences and examples (applied across Future Chat, Twin Chat, and Roundtables) |
| `POST /api/future-chat/stream` | Stream a direct reply using `messages`, optional `years` and `use_profile` (SSE events `token`, `done`, `error`) |
| `GET /api/sessions` | List decision sessions ordered newest-first with pre/post DCS scores & deltas |
| `POST /api/sessions/preview-option-c` | Synthesize latent value tension and preview a novel Option C before creating twins |
| `POST /api/sessions` · `POST /api/sessions/stream` | Create a decision session, synthesize Option C + 3 twins + 4D memories + avatars (JSON or SSE progress) |
| `GET /api/sessions/{id}` · `DELETE /api/sessions/{id}` | Fetch full session detail (twins A/B/C + chat history) or delete session & media |
| `POST /api/sessions/{id}/regenerate` | Retry twin generation for an errored or incomplete session |
| `POST /api/sessions/{id}/twins/{twin_id}/avatar` | Regenerate portrait and dual idle/speaking loops for a specific twin |
| `GET /api/sessions/{id}/twins/{twin_id}/probes` | Suggest anti-sycophancy reflection probes targeting a twin's trade-offs and blind spots |
| `POST /api/sessions/{id}/twins/{twin_id}/chat/stream` | SSE 1-on-1 twin chat (`user_message`, `token`, `message_complete`, `audio_ready`, `done`) |
| `POST /api/sessions/{id}/messages/{message_id}/tts` | Synthesize (or return cached) TTS audio on demand for an assistant message |
| `POST /api/sessions/{id}/roundtable/stream` | SSE 3-way cross-twin critique with rotated speaking order (`twin_thinking`, `twin_message`, `done`) |
| `POST /api/sessions/{id}/audit` | Record post-session DCS ratings, compute `post_dcs_score` & conflict delta, and mark `audited` |

---

## Verification & Testing

```bash
# Backend unit & SSE integration tests
cd backend && .venv/bin/pytest -v

# Frontend TypeScript & production build checks
cd frontend && npx tsc --noEmit && npm run build

# Shell script syntax checks
bash -n scripts/dev.sh scripts/setup_apple_silicon_ml.sh
```
