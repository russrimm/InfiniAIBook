<p align="center"><img src="public/brand/infiniaibook-mark.png" alt="InfiniAIBook logo" width="200"></p>

# InfiniAIBook

**Sources in. Cited answers, audio and video out.**

[![CI](https://github.com/russrimm/InfiniAIBook/actions/workflows/ci.yml/badge.svg)](https://github.com/russrimm/InfiniAIBook/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A self-hosted Agentic Powered Notebook research studio. Add your own sources
(documents, web pages, YouTube, Microsoft Learn, audio, video or images), chat with
them, talk them through out loud, and turn them into **reports, briefings,
PowerPoint decks, infographics, mind maps, quizzes, flashcards, study guides,
FAQs, timelines, audio overviews, whiteboard videos, motion explainers, avatar
training videos and short AI video clips**. Every claim is cited back to the
document it came from.

Built with Next.js 16, TypeScript and SQLite. Runs against Azure OpenAI, ten
named providers (OpenAI, Anthropic, Gemini, Groq, Mistral, DeepSeek, OpenRouter,
xAI, Perplexity, Together) or any OpenAI-compatible endpoint, including local
models via Ollama, llama.cpp or LM Studio.

Inspired by [open-notebook](https://github.com/lfnovo/open-notebook).

> **Single-user.** Without `INFINIAIBOOK_PASSWORD`, anyone who can reach the
> server can use it, and your model quota with it. It listens on localhost only
> by default; set a password before using `npm run dev:lan`, or put it behind an
> authenticating proxy — see [SECURITY.md](SECURITY.md).

![InfiniAIBook workspace with the Sources panel filtered by tag, a cited answer with Copy, Regenerate and Save to notes actions and follow-up questions, and the grouped Studio panel](docs/screenshots/workspace.png)

More in the [screenshot tour](docs/screenshots.md).

## Quick start

Needs **Node.js 22.13 or later** (CI tests 22 and 24) and a model endpoint with a
chat model: Microsoft Foundry / Azure OpenAI, OpenAI, Gemini, or a local model.
Embeddings, voices, images and video are optional and switch features on.

> **New to this?** Follow [Install step by step](docs/install-guide.md). It starts
> with choosing and creating your model endpoint, then walks through every step
> on Windows and Mac, with no prior experience needed.

```bash
git clone https://github.com/russrimm/InfiniAIBook.git
cd InfiniAIBook
npm install
cp .env.example .env.local   # then set your provider (Windows: copy)
npm run doctor               # optional: checks your setup and prints the fix for each problem
npm run dev
```

Open <http://localhost:3000>. On the empty home page, **Or try a sample notebook**
creates a notebook of three short sources about InfiniAIBook itself, so you can
ask a question and open a citation in a minute. **Status** in the home header
checks the model connection and shows what is missing. For a production build,
run `npm run build` and `npm start`; `npm run dev:watch` and `npm run start:watch`
restart the server if it exits.

With Docker: `docker compose up -d --build` (set `.env.local` first; for the
video renderers run `docker compose build --build-arg WITH_PYTHON=true` before
`docker compose up -d`). Details,
password protection and reaching it from other devices are in
[Getting started](docs/getting-started.md); every setting is in
[Configuration](docs/configuration.md).

## Highlights

- **Cited answers you can check.** Chat uses only the sources you tick; each
  claim carries a numbered citation that opens the highlighted passage.
  [How grounding works](docs/grounding.md)
- **Fifteen Studio formats**, grouped as Listen, Watch, Read, Visualize and Study,
  each with a cost estimate before anything is billed and a Cancel while it runs.
  [Studio](docs/studio.md)
- **Audio and video from your sources**: audio overviews, whiteboard videos,
  motion explainers, avatar training videos and AI video clips, each stopping at
  an editable script first. [Features](docs/features.md#studio-formats)
- **Jobs, shortcuts and a command palette**: see what is running (**J**), jump
  anywhere with Ctrl/Cmd+K, and press **?** for the shortcuts.
- **Easy to run and to trust**: `npm run doctor`, a **Status** page, one-ZIP
  backup and restore, and localhost-only by default. [Security](#security-at-a-glance)

| Your notebooks | A cited passage | The Library |
|---|---|---|
| ![Home page listing nine notebooks as cards, with a search box and a sort menu](docs/screenshots/home-notebooks.png) | ![Source reader opened from a citation, with the cited passage highlighted](docs/screenshots/citation-source-passage.png) | ![Studio Library filtered to three infographics, each labeled with its style](docs/screenshots/studio-library.png) |
| Search, sort, rename and duplicate | Click a citation to read the passage | Filter and sort what you made |

| Jobs | Command palette | On a phone |
|---|---|---|
| ![Jobs panel with one video clip running and one finished](docs/screenshots/jobs-panel.png) | ![Command palette listing actions with their shortcut keys](docs/screenshots/command-palette.png) | ![Phone-sized workspace with a compact header, tabs and a cited answer](docs/screenshots/mobile-workspace.png) |
| What is running and what finished | Ctrl/Cmd+K, then type | A compact header and a More menu |

## Sample videos

### Sample: an avatar training video

The 🧑‍🏫 **Training video** generator turns a notebook's sources and notes into an
editable trainer's script, then renders it with an Azure AI Foundry
text-to-speech avatar: a lip-synced presenter, signed in with Microsoft Entra ID.
By default the presenter is composed with slides, key numbers, quotes,
knowledge checks, pictures, screenshots and the notebook's infographics. Each
visual slides in when the presenter says the words it illustrates, and you can
plan, edit and preview them in the browser before anything is billed. This 3:37
presenter-only sample came from a notebook of two public "What's new in Copilot
Studio" pages. It rendered in about four and a half minutes.

https://github.com/user-attachments/assets/7651fdca-42dd-45e4-8e56-f56f07c3b6d9

| Pick a presenter, voice, length, style and look | Review and edit the script, then render and play or download the MP4 |
|---|---|
| ![Training video card in the Studio panel with trainer, voice, length, style, look, music and watermark choices](docs/screenshots/training-card.png) | ![Training video script editor with presenter settings above the editable transcript and a Render video button](docs/screenshots/training-editor.png) |

How it works, setup and costs: [Training videos](docs/training-videos.md).

#### Live VASA-2 presenter (preview)

Open a training video's script and choose **Preview live (VASA-2)** to have one
of four VASA-2 talking-head avatars (Leonie, Leonie Professional, George or
Marcel) speak the transcript in your browser, in real time. Nothing is recorded
or added to the video. It needs an Azure Speech resource in West US 2, Central
India, Southeast Asia or Sweden Central; see
[Live VASA-2 presenter](docs/training-videos.md#live-vasa-2-presenter).

![Live presenter dialog offering the four VASA-2 avatars Leonie, Leonie Professional, George and Marcel, a voice picker, a video area and the training transcript](docs/screenshots/live-presenter.png)

### Sample: a whiteboard video

The 🎬 **Whiteboard video** generator plans a short scene-by-scene story from
your sources, then draws it: a hand sketches each hand-lettered title and
doodle on a whiteboard while a narrator explains it, with a caption under every
scene. You review and edit the script before anything is drawn or voiced. This
1:14 sample has six scenes and came from the fictional community-garden
notebook used in the [Studio examples](#studio-examples). It rendered in about
six minutes.

https://github.com/user-attachments/assets/86b4d194-5210-43af-b2da-2bf508d73ec4

How it works and setup: [Whiteboard videos](docs/whiteboard-videos.md).

### Sample: a motion explainer

The 🎞️ **Motion explainer** generator tells a story in 2D animation:
illustrated backgrounds, a recurring character, kinetic headlines, callout chips
and stat cards, following problem, solution, how it works, benefits and a next
step. Length, tone, audience, illustration style, colors, the character and the
closing call to action can all be changed. This 1:50 sample has seven scenes,
uses the default settings and came from the same notebook. It rendered in about
nine minutes.

https://github.com/user-attachments/assets/9df785be-160a-4b0b-879d-531a4749b538

How it works, customization and setup: [Motion explainers](docs/motion-explainers.md).

## Features

- **Sources** — PDF, DOCX, PPTX, EPUB, Google Docs/Sheets/Slides links, TXT, MD, CSV, JSON, HAR, XML, HTML, images, audio/video, ZIP archives,
  pasted text, URLs, YouTube links and RSS/Atom feeds; drop files anywhere on the
  page, discover sources from a topic, browse the web in-app, import full
  **Microsoft Learn** pages (with **Load more results**), or reuse a source from
  another notebook. Uploads are processed in the background, a failed one can be
  retried, sources can be renamed, filtered and tagged, and linked sources are
  re-checked for changes.
  [More](docs/sources.md)
- **Grounded chat** — streaming answers from your selected saved sources,
  optionally joined by fresh documentation with per-notebook **Use live Microsoft
  Learn in chat** (off by default). Click citations to open the saved source
  passage or the Learn excerpt captured with that answer. Live results do not
  become notebook sources; import pages explicitly for Studio, discussions or
  library-wide Search/Ask. **Stop** keeps a partial answer, each notebook
  supports multiple chat sessions, and each message can be copied, an answer
  regenerated, your question edited and resent, and the chat searched or
  exported as Markdown. [More](docs/sources.md#microsoft-learn-imports-and-live-chat)
- **Notes and transformations** — Markdown notes, saved chat answers (citations
  kept), notes turned into sources, and reusable prompts run on a source.
  [More](docs/notes-and-search.md)
- **Live discussions** — talk through your sources out loud: discuss, debate,
  Q&A, interview an expert, get interviewed, an oral quiz or a Socratic tutor.
  The AI answers in real time, lets you interrupt, looks things up in your
  sources mid-conversation and shows clickable citations. Save the call as a
  note with takeaways. [More](docs/discussions.md)
- **Search everything** — keyword or semantic search, and a grounded **Ask**,
  across every notebook. [More](docs/notes-and-search.md#search-and-ask)
- **Screen helper** — share any app's window, type what you need help with,
  and get coached one step at a time, with the next control highlighted on a
  screenshot in a full-browser workspace. Turn on **Auto-watch** to get the
  next suggestion after the screen changes, or **Read steps aloud** to hear
  the instructions. Inside a notebook, save the session as a note.
  [More](docs/screen-helper.md)
- **Studio** — fifteen generators, grouped Listen, Watch, Read, Visualize and
  Study, each producing a structured, interactive artifact
  ([see an example of each](#studio-examples)):

  | Format | Output |
  |---|---|
  | 🎧 [Audio overview](docs/audio-overviews.md) | One to four speakers discuss your sources, with a synced transcript |
  | 🎬 [Whiteboard video](docs/whiteboard-videos.md) | A narrated, hand-drawn explainer, MP4 |
  | 🎞️ [Motion explainer](docs/motion-explainers.md) | A narrated 2D animated explainer (problem → solution → how → benefits → next step), MP4. [Customize](docs/motion-explainers.md#customizing-a-video) the length, tone, audience, illustration style, colors, character, closing call to action, resolution and character motion |
  | 🧑‍🏫 [Training video](docs/training-videos.md) | An editable trainer's script from sources and notes, rendered by a lip-synced Azure avatar presenter with timed slides, pictures, infographics and, optionally, [generated video clips](docs/training-videos.md#video-clips-as-visuals), MP4 |
  | 🎥 [Video clip](docs/video-clips.md) | Short AI-generated clips from your sources: drafted, editable prompts, a cost estimate before anything is billed, progress and cancel, MP4. Needs a video model (Google Gemini or any OpenAI-compatible Videos API); off until one is configured |
  | 📽️ [PowerPoint deck](docs/studio.md#powerpoint-deck) | Title, agenda, content slides with speaker notes and a sources slide; download as PPTX |
  | 📊 [Infographic](docs/infographics.md) | **33 styles**, each with a live example in the style gallery before you generate — timelines, funnels, pyramids, cycles, myth vs fact, pros & cons, cheat sheets, kawaii, bricks and AI-drawn anime, retro print and paper craft among them. Pick the shape (landscape, portrait, square), the level of detail, describe what you want, or ask for styles that suit your sources |
  | 🕸️ [Mind map](docs/studio.md#mind-maps) | Interactive, expandable concept tree |
  | 🧠 [Quiz](docs/studio.md#quiz) · 🗂️ [Flashcards](docs/studio.md#flashcards) | Scored quizzes and self-graded decks |
  | 📄 Report · 🧾 Briefing · 🎓 Study guide · ❓ FAQ · 🗓️ Timeline | Structured written summaries |

  Audio overviews and all three video formats stop at an **editable script**
  before anything is narrated or rendered, accept **narration instructions**
  and a **word-replacement list** (for terms to avoid, translation or a
  different register), and can add **background music** you upload. Videos
  can also carry a text or image **watermark** in any of nine positions.
  Motion explainers and training videos can also start and end with an optional
  [intro and outro clip](docs/video-clips.md#intro-and-outro-clips), AI-generated,
  taken from your clips or uploaded. Motion explainers and training videos also
  have a **High-tech HUD** look ([motion](docs/motion-explainers.md#the-high-tech-look),
  [training](docs/training-videos.md#the-high-tech-look)).
  [More](docs/studio.md#spoken-formats-script-review-instructions-and-music)

- **Structure explorer** — open a JSON, XML, CSV/TSV or HAR source to see its path tree and graph, or a sortable table. HAR files add a request table, waterfall, findings and **Diagnose with AI**, which sends a redacted digest (never the raw archive) to the Studio model. [More](docs/features.md)
- **Source tags and bulk actions** — tag sources like folders ("Interviews", "2024 filings"), filter the list by tag, tick only the matches, then tag, untag or delete many at once, with one Undo. [More](docs/sources.md#tags-folders-and-bulk-actions)
- **Notebook list** — the home page lists notebooks, recently active first; sort them, search by title once there are six, rename in place and duplicate one into an independent copy. [More](docs/features.md)
- **Regenerate with changes and Library sort** — redo a generated item with a new focus or options, keeping the original or replacing it explicitly, and filter or sort the Library by date, name or format. [More](docs/studio.md#regenerate-with-changes)
- **Command palette and chat search** — Ctrl/Cmd+K lists notebook actions, Studio formats, sources and shortcuts and runs one from the keyboard; the 🔍 button finds, counts and steps through matches in a chat. [More](docs/notes-and-search.md#command-palette)
- **Jobs panel and finish notices** — one list of what is running and what finished or stopped, for audio narration, videos and clips: progress, Open result, Cancel, Retry and Dismiss, and an honest **Interrupted** after a server restart. A small notice (and, if you opt in, a browser notification) tells you when a job ends. Open it from **Jobs**, **More**, Ctrl/Cmd+K or the **J** key. [More](docs/studio.md#jobs-what-is-running-and-what-finished)
- **Backup and restore** — download the whole library (database, sources, generated media, shared music and watermarks, never secrets) as one ZIP from the home page, and restore it with a check, an explicit confirmation and automatic rollback. [More](docs/backup-and-restore.md)
- **Status page and server-down banner** — **Status** shows what is set up and what is missing (model connection, optional models, Python, ffmpeg, disk, budget) with the exact fix for each; if the server stops while a page is open, a banner says so and reconnects on its own. [More](docs/status.md)
- **Sample notebook** — on the empty home page, one click creates a notebook of three short sources about InfiniAIBook itself, so you can ask a question and open a citation in a minute. [More](docs/features.md)
- **Small screens** — on a phone the workspace header is one compact row (back, title, **Add sources** and a **More** menu for everything else), and Sources, Chat, Studio and Notes switch by tab. [More](docs/features.md)
- **Exports** — Markdown, PPTX, MP3, MP4, PNG and Anki/Quizlet CSV. [More](docs/studio.md#exporting)
- **Model picker** — switch the chat, embedding, image and vision models from
  the workspace header; a saved choice overrides the environment until reset.
  [More](docs/configuration.md#models-and-what-theyre-used-for)
- **Careful by default** — deletes can be undone for 8 seconds, renders show each
  stage and why one failed, motion respects `prefers-reduced-motion`, and
  estimated cloud spend stops at $25 per UTC day (`DAILY_BUDGET_USD`). Large
  estimates ask first: $1 or more needs your confirmation. [More](docs/costs-and-budget.md)
- **Everything is local** — sources, embeddings, chat history, artifacts and
  media live under `.data/`. Password protection and a Docker image included.

See the [full feature list](docs/features.md) for details.

## Studio examples

Every example below, except the training video, was generated from the same
fictional notebook: four sources about a community-garden pilot (a project
brief, a planting and water plan, volunteer workshop notes and a resident
survey; the [screenshot tour](docs/screenshots.md) adds a budget and a site
survey). The numbered badges are citations; hover or click one to see the
passage it came from.

### Documents

| 📄 Report | 🧾 Briefing doc |
|---|---|
| ![Report with an executive summary, numbered analysis sections and inline citations](docs/screenshots/studio/report.png) | ![One-page briefing with a bottom line and a cited bulleted summary of what the sources say](docs/screenshots/studio/briefing.png) |
| An in-depth write-up with an executive summary, analysis, tables, key takeaways and open questions | An executive one-pager: bottom line, evidence, risks and next steps |
| **🎓 Study guide** | **❓ FAQ** |
| ![Study guide with core concepts explained in short, cited sections](docs/screenshots/studio/study-guide.png) | ![FAQ with expandable questions and cited answers](docs/screenshots/studio/faq.png) |
| Core concepts, a glossary, ten short-answer questions and an answer key | The questions the sources actually answer, as expandable items |
| **🗓️ Timeline** | **📽️ [PowerPoint deck](docs/studio.md#powerpoint-deck)** |
| ![Vertical timeline of the pilot from the January grant approval through the build day, planting and routine care](docs/screenshots/studio/timeline.png) | ![Slide preview with thumbnails and cited speaker notes](docs/screenshots/studio/powerpoint-deck.png) |
| A dated chronology of the events in the sources | Slides with speaker notes and a sources slide; download as PPTX |

### Visuals

| 📊 [Infographic](docs/infographics.md) | 🕸️ [Mind map](docs/studio.md#mind-maps) |
|---|---|
| ![Illustrated infographic with headline numbers and grouped visual concepts](docs/screenshots/studio/infographic.png) | ![Fully expanded mind map with four color-coded branches](docs/screenshots/studio/mind-map.png) |
| The *Illustrated* style, one of 33; see every style in the [style gallery](docs/infographics.md#style-gallery) | An expandable concept tree; export it as PNG |

### Study

| 🧠 [Quiz](docs/studio.md#quiz) | 🗂️ [Flashcards](docs/studio.md#flashcards) |
|---|---|
| ![Scored quiz showing 10 of 12 correct with a retry button and cited explanations](docs/screenshots/studio/quiz.png) | ![Flashcard deck in Browse all view with two cards marked got it and one marked missed](docs/screenshots/studio/flashcards.png) |
| Scored multiple choice with cited explanations; retry only the ones you missed | Flip, self-grade and shuffle, or browse the deck as a list; export to Anki or Quizlet |

### Audio & video

Audio overviews, whiteboard videos and motion explainers stop at an
**editable script** before anything is narrated or rendered, which is the stage
shown here. Narrating and rendering need Azure Speech, and whiteboard and motion
videos also need an image model and Python; see
[Models and what they're used for](#models-and-what-theyre-used-for).

| 🎧 [Audio overview](docs/audio-overviews.md) | 🎬 [Whiteboard video](docs/whiteboard-videos.md) |
|---|---|
| ![Audio overview script editor with two named hosts, voices, music and chaptered lines](docs/screenshots/studio/audio-overview.png) | ![Whiteboard video script with a caption, drawing description and narration for each scene](docs/screenshots/studio/whiteboard-video.png) |
| A conversation between one to four speakers, with chapters; narrate it to MP3 | Six hand-drawn scenes, each with a caption, a drawing and narration; watch the 1:14 [sample above](#sample-a-whiteboard-video) |
| **🎞️ [Motion explainer](docs/motion-explainers.md)** | **🧑‍🏫 [Training video](docs/training-videos.md)** |
| ![Motion explainer script with story beats, on-screen headlines, callout chips and narration](docs/screenshots/studio/motion-explainer.png) | [![A presenter on a slate background, with the subtitle "If you build or manage agents in Copilot Studio, the pace of change is fast"](docs/screenshots/training-video.jpg)](#sample-an-avatar-training-video) |
| Problem, solution, how, benefits and a call to action, with headlines and callouts; watch the 1:50 [sample above](#sample-a-motion-explainer) | A lip-synced avatar presenter with timed slides; watch the 3:37 [sample above](#sample-an-avatar-training-video) |

## Models and what they're used for

Only a chat model is required; each of the others switches features on. Azure
settings are shown here; other providers use the `AI_*` equivalents. The
[full table](docs/configuration.md#models-and-what-theyre-used-for) covers
defaults and what happens without each one.

| Model | Setting | Used for |
|---|---|---|
| Chat (required) | `AZURE_OPENAI_DEPLOYMENT` or `AI_MODEL` | Chat, search Ask, notes and transformations, and the written Studio formats |
| Studio script | `AI_STUDIO_MODEL` (optional, defaults to chat) | Audio-overview scripts, whiteboard and motion scene plans, training transcripts, HAR diagnosis |
| Embeddings | `AZURE_OPENAI_EMBEDDING_DEPLOYMENT` or `AI_EMBEDDING_MODEL` | Semantic retrieval and search; keyword ranking without it |
| Image | `AZURE_OPENAI_IMAGE_DEPLOYMENT` or `AI_IMAGE_MODEL` | AI-image infographics, whiteboard videos and motion explainers |
| Vision | `AZURE_OPENAI_VISION_DEPLOYMENT` or `AI_VISION_MODEL` | Reading uploaded images and the screen helper (defaults to chat) |
| Transcription | `AZURE_OPENAI_TRANSCRIPTION_DEPLOYMENT` or `AI_TRANSCRIPTION_MODEL` | Audio and video sources |
| Realtime voice | `AZURE_OPENAI_REALTIME_DEPLOYMENT` or `AI_REALTIME_MODEL` | Live discussions |
| Azure Speech | `AZURE_SPEECH_REGION` + `AZURE_SPEECH_RESOURCE_ID` (or `AZURE_SPEECH_KEY`) | Every voice: audio overviews, video narration, training-video avatars |
| Gemini | `GEMINI_API_KEY` | YouTube transcripts |
| Video | `AI_VIDEO_PROVIDER=gemini` + `GEMINI_API_KEY`, or `AI_VIDEO_BASE_URL` + `AI_VIDEO_MODEL`, or `AZURE_OPENAI_VIDEO_DEPLOYMENT` | The Studio **Video clip** generator and clips in training videos; off until set. [Video clips](docs/video-clips.md) |

**Sora 2 is retired** (OpenAI shut its API down in September 2026 and Azure
OpenAI retired the model in November 2026), so the recommended video provider is
Google Gemini; see [Video clips](docs/video-clips.md) for setup, prices and the
other providers. `GEMINI_API_KEY` alone does not turn video on, because the same
key also serves YouTube transcripts.

If a YouTube source says its transcript could not be retrieved, configure
`GEMINI_API_KEY` on the app server with a key from
[Google AI Studio](https://aistudio.google.com/apikey), then restart or redeploy
the app and retry the link. Gemini transcription is separate from the chat and
audio-upload transcription providers. `YOUTUBE_API_KEY` only supplies metadata;
a signed-in `YOUTUBE_COOKIE` does not guarantee access to public captions.
You can also use **Paste** to add a transcript you already have.

Whiteboard videos, motion explainers and composed training videos also need
Python 3 with `numpy`,
`Pillow` and `imageio-ffmpeg` (pinned, with hashes, in
[`scripts/requirements-render.txt`](scripts/requirements-render.txt); see
[Renderer dependencies](docs/rendering-dependencies.md)). Training videos and motion explainers can
optionally be composed with [HyperFrames](docs/training-videos.md#the-hyperframes-compositor)
(`TRAINING_RENDERER=hyperframes`, `MOTION_RENDERER=hyperframes`), falling back
to the Python renderer if it fails.

## Security at a glance

InfiniAIBook is a single-user, self-hosted app. The full threat model is in
[SECURITY.md](SECURITY.md); the short version:

- **Local by default.** It listens on `127.0.0.1` and answers only to loopback
  host names, which blocks DNS rebinding; browsers cannot make cross-site
  requests that change data.
- **Password before sharing.** Set `INFINIAIBOOK_PASSWORD` (and a long random
  `INFINIAIBOOK_SESSION_SECRET`) before `npm run dev:lan`, `npm run start:lan`
  or any deployment. Scripts use `INFINIAIBOOK_API_TOKEN`. It is one shared
  password, not multi-user accounts.
- **Safe fetching and uploads.** Links and feeds are fetched server-side and
  private, loopback and cloud-metadata addresses are refused; request sizes are
  capped; archives and media are checked as they are read.
- **Browser hardening.** Images in model output are shown as links, and an
  enforced Content Security Policy runs beside a stricter nonce-based one in
  report-only mode ([docs/csp.md](docs/csp.md)).
- **Your data, your keys.** Data sits unencrypted under `DATA_DIR`
  (`./.data` by default) and backups never include secrets. Keep keys in
  `.env.local`, which is git-ignored, and prefer Entra ID over API keys.
- **Spend ceiling.** Estimated cloud spend stops at $25 per UTC day unless you
  set `DAILY_BUDGET_USD`. [Costs and budget](docs/costs-and-budget.md)

## Documentation

Everything is indexed in [docs/](docs/README.md). The pages most people need:

- **Set up:** [Install step by step](docs/install-guide.md) ·
  [Getting started](docs/getting-started.md) (Docker, password, `npm run doctor`) ·
  [Configuration](docs/configuration.md) · [Running in Azure](docs/azure-deployment.md) ·
  [Status page](docs/status.md) · [Backup and restore](docs/backup-and-restore.md)
- **Use it:** [Features](docs/features.md) · [Screenshot tour](docs/screenshots.md) ·
  [Sources](docs/sources.md) · [Notes, sessions and search](docs/notes-and-search.md) ·
  [Studio](docs/studio.md) · [Video clips](docs/video-clips.md) ·
  [Costs and budget](docs/costs-and-budget.md)
- **Under the hood:** [How grounding works](docs/grounding.md) ·
  [Retrieval eval](docs/retrieval-eval.md) · [Architecture](docs/architecture.md) ·
  [REST API](docs/API.md) · [Content Security Policy](docs/csp.md) ·
  [SECURITY.md](SECURITY.md)

### Use it from your coding agent

An [Agent Skill](docs/agent-skill.md) teaches GitHub Copilot, Claude Code, Codex,
Cursor and other agents to install, configure and drive InfiniAIBook for you:

```bash
npx skills add russrimm/InfiniAIBook --skill infiniaibook
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup and the checks to
run before a pull request, and the [Code of Conduct](CODE_OF_CONDUCT.md). Report
security issues privately as described in [SECURITY.md](SECURITY.md).

```bash
npx tsc --noEmit        # type check
npm run lint            # ESLint
npm test                # unit tests (vitest), including the docs link check; no credentials needed
npm run test:e2e        # browser tests (Playwright; run `npx playwright install chromium` once)
npm run eval            # retrieval and citation quality, see docs/retrieval-eval.md
npm run build           # production build
```

CI runs these on every pull request (unit tests on Node 22 and 24, the browser
tests as six parallel shards), plus a Docker build, a dependency audit, CodeQL and
a Bicep check. When the UI changes, retake the screenshots with
`npm run screenshots`; see [CONTRIBUTING.md](CONTRIBUTING.md#screenshots).

## License

[MIT](LICENSE)
