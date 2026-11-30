# InfiniAIBook documentation

**Setup**

- [Install step by step](install-guide.md): a beginner's walkthrough for
  Windows, Mac and Linux. It starts with reusing or creating a model endpoint
  (Foundry, Speech and more, marking what's optional), then covers the settings
  file, where your data lives, and troubleshooting
- [Getting started](getting-started.md) — prerequisites, local install, Docker
  and password protection
- [Running in Azure](azure-deployment.md) — Container Apps with private
  storage and Key Vault, managed identity, and moving an existing library in
- [Configuration](configuration.md) — model providers, custom endpoints, which
  model does what, environment variables, Entra ID sign-in, reasoning models and
  rate limits

**Using the app**

- [Features](features.md) — everything the app does, and every Studio format
- [Screenshots](screenshots.md) — a tour of the app, from the home page to Studio
- [Sources](sources.md) — uploading, discovering and browsing sources, images,
  YouTube transcripts, and keeping linked sources current
- [Notes, sessions and search](notes-and-search.md) — chat sessions, notes,
  transformations, cross-notebook search and source reuse
- [Live discussions](discussions.md) — spoken, realtime discussion, debate,
  Q&A, interviews, oral quizzes and tutoring over your sources, with citations
- [Screen helper](screen-helper.md) — share any app's window and get coached
  through it step by step, with the next control highlighted
- [Infographic styles](infographics.md) — all 33 styles, with a gallery
- [Audio overviews](audio-overviews.md) — multi-speaker podcasts, voices and pacing
- [Whiteboard videos](whiteboard-videos.md) — narrated, hand-drawn explainer videos
- [Motion explainers](motion-explainers.md) — narrated 2D animated explainer videos,
  customizable length, tone, look, colors, character and closing
- [Training videos](training-videos.md) — avatar-presented training sessions from your research
- [Video clips](video-clips.md) — short AI-generated clips (Google Gemini or any
  OpenAI-compatible Videos API), editable prompts, a cost estimate first, and
  intro and outro clips for videos; Sora 2 is retired
- [Backup and restore](backup-and-restore.md) — one ZIP of the whole data folder,
  checked before it replaces anything, with rollback if a step fails
- [Status](status.md) — the Status page: what is set up, what is missing, a live
  model connection check, tools and disk space, with the exact fix for each
- [Costs, budget and cancelling](costs-and-budget.md) — the estimate shown before
  each generation, the daily budget, price settings, and stopping a job
- [Study aids, mind maps and exporting](studio.md) — quizzes, flashcards, mind
  maps and export formats

**Internals**

- [How grounding works](grounding.md) — chunking, retrieval, citations and
  changing the embedding model
- [Retrieval and citation eval](retrieval-eval.md) — `npm run eval`: fixture
  notebooks, recall, rank and citation scores with CI floors, and the optional
  live run against your real models
- [Architecture](architecture.md) — source layout and storage
- [Renderer dependencies](rendering-dependencies.md) — the pinned, hash-checked
  Python packages the video renderers use, and how to refresh them
- [REST API](API.md)
- [Content Security Policy](csp.md) — what is enforced, the stricter nonce-based
  policy running in report-only mode, what was measured, and how to enforce it
- [Agent skill](agent-skill.md) — install the InfiniAIBook skill so a coding
  agent can set it up, run it and script it for you
- [Recreation prompt](recreation-prompt.md) — a beginner-level LLM prompt for
  building something like InfiniAIBook yourself

## Roadmap ideas

- Postgres + pgvector adapter for multi-user deployments
- Multi-user accounts and sharing (today: one optional shared password)
- Interface translations
- Per-source context modes (summary-only vs full text) in chat
