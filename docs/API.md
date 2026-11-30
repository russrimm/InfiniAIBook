# InfiniAIBook REST API

Everything the UI does goes through these JSON routes under `/api`, so they can
be scripted too. Requests and responses are JSON unless noted.

## Authentication

When `INFINIAIBOOK_PASSWORD` is unset, the API needs no credentials. When it is
set, every route except `/api/auth/*` needs either the session cookie from
`POST /api/auth/login` or a bearer token:

```http
Authorization: Bearer <INFINIAIBOOK_API_TOKEN>
```

Scripts should send `INFINIAIBOOK_API_TOKEN`. The password is not accepted as a
bearer token unless `INFINIAIBOOK_ALLOW_PASSWORD_BEARER=true`.

Unauthenticated API calls get `401 {"error": "..."}`.

Two checks apply whether or not a password is set:

- Requests whose `Host` is not a loopback name or listed in `ALLOWED_HOSTS` get
  `403 {"code": "host"}`. This check always runs without a password, and runs
  with one only when `ALLOWED_HOSTS` is set.
- A POST, PATCH or DELETE a browser sends from another site (a cross-site
  `Sec-Fetch-Site`, or a foreign `Origin`) gets `403 {"code": "csrf"}`. Scripts
  that send neither header are unaffected.

A request body that is missing, empty, not valid JSON or not a JSON object gets
`400 {"error": "...", "code": "invalid"}` on every route that takes JSON.
Importing a file that is not a notebook export (`POST /api/notebooks/import`)
also returns 400 with the reason.
| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/api/auth/login` | `{ password }` | Sets a signed 30-day HTTP-only cookie. Attempts are serialized; each failure delays the next one longer (up to 30 s) |
| POST | `/api/auth/logout` | — | Clears the cookie |
| GET | `/api/auth/status` | — | `{ auth }`: whether a password is required |
| GET | `/api/health` | — | Health probe, served without a session and under any `Host`. `200 {"status":"ok"}`, or `503 {"status":"unavailable"}` when the database cannot be read. Nothing else is returned |
| GET | `/api/status` | `?probe=1` (optional) | Setup report for the Status page: `{ generatedAt, probed, groups: [{ id, title, items: [{ id, label, level, detail, fix? }] }], problems, warnings, recentErrors }`, where `level` is `ok`, `warn`, `problem` or `off`. Without `probe` it answers at once from settings and the database; with it, it also asks the model service for its models and starts Python, ffmpeg and HyperFrames (a few seconds). Needs the normal session, unlike `/api/health`. Never returns a key, token or password. See [Status](status.md) |

## Notebooks

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/notebooks` | — | All notebooks with `sourceCount` and `lastActivity` (ms; the newest of creation, a source, a chat message, a generated item or a note) |
| POST | `/api/notebooks/{id}/duplicate` | — | `201 { id, title }`: an independent copy titled "<title> (copy)" with sources, passages and embeddings, notes, chats, generated items and finished media under new ids. 404 for an unknown notebook; 400 when it cannot be packed (for example over 200 MB of media) |
| POST | `/api/notebooks` | `{ title }` | The new notebook |
| POST | `/api/notebooks/sample` | — | The sample notebook (three short sources about InfiniAIBook and a note of questions to try): `201 { id, created: true, warnings }` for a new one, `200 { id, created: false }` for the one that already exists. `warnings` says why search by meaning is off when no embedding model works (the sources are then stored for keyword search) |
| GET | `/api/notebooks/{id}` | — | Notebook, `sources`, `artifacts` (summaries), `sessions`, `notes`, and `messages` of the latest session |
| GET | `/api/notebooks/{id}/jobs` | — | The Jobs panel's list: `{ jobs: [{ id, kind, title, state, startedAt, finishedAt?, percent?, step?, detail?, message?, retry? }], running, serverTime }`. `kind` is `video`, `motion`, `training`, `clip` or `podcast` (the artifact `id`, which is also what Open and `POST /api/jobs/{id}/cancel` use); `state` is `running`, `done`, `failed`, `cancelled` or `interrupted` (a build a server restart ended); `retry` (failed and interrupted jobs only) is `again` when the saved settings can be replayed (`POST /api/video/{id}/render`, `POST /api/podcast/{id}/narrate`, or a new `POST /api/videoclip` for the clips that did not finish) or `open` when the item has to be opened to start it again. Running jobs first, then those that ended in the last 24 hours, newest first, at most 30. Read-only, small enough to poll; no bodies, prompts, file paths or keys. 404 for an unknown notebook. See [Studio](studio.md#jobs-what-is-running-and-what-finished) |
| PATCH | `/api/notebooks/{id}` | `{ title?, narration?, liveLearn? }` | Rename, save narration defaults, or persist the boolean live Microsoft Learn chat setting (off by default; also returned in notebook detail) |
| DELETE | `/api/notebooks/{id}` | — | Deletes it and everything in it |
| GET | `/api/notebooks/{id}/export` | — | Zip of sources, notes, chats, artifacts and finished media |
| POST | `/api/notebooks/import` | multipart `file` | Restores an export as a new notebook. Semantic search stays off until re-embed |
| GET | `/api/budget` | — | `{ enabled, capCents, spentCents, remainingCents }` for today's model ceiling |
| POST/GET | `/api/notebooks/{id}/check-sources` | — | Re-check linked sources for changes |
| POST/GET | `/api/notebooks/{id}/reembed` | — | Re-embed chunks after changing embedding model |

## Sources

`POST /api/notebooks/{id}/sources` accepts one of:

- `multipart/form-data` with one or more `files` (documents, images, audio,
  video — media is transcribed, up to 25 MB — PowerPoint decks, or ZIP
  archives, whose supported files are each added as a source);
- `{ url, title? }` — web page, YouTube link, RSS/Atom feed, or direct media link;
- `{ learnUrl }` — full documentation fetched through Microsoft Learn MCP;
  accepts only HTTPS documentation URLs on `learn.microsoft.com` and refuses
  duplicate pages in the same notebook;
- `{ text, title?, kind?: "note" | "pptx" }` — pasted text (`kind: "note"` marks a
  note turned into a source; `kind: "pptx"` marks text the browser extracted
  from a deck too large to upload);
- `{ copyFrom: "<sourceId>" }` — copy a source from another notebook, with its
  chunks and embeddings.

It returns `{ added: [...], errors: [...], warnings: [...] }`. A request body
larger than `MAX_UPLOAD_BYTES` (default 50 MB) gets
`413 {"code": "too_large"}` before it is read, and a larger file inside a
multipart upload is reported in `errors`. Each source's summary is generated
just after the response, so it appears on the next `GET /api/notebooks/{id}`.

| Method | Path | Notes |
|---|---|---|
| GET | `/api/sources?exclude={notebookId}` | Every source with its notebook's id and title — the Library |
| GET | `/api/sources/{id}` | Full text and metadata. `?part=n` also returns `passage`, the text of that cited part |
| POST | `/api/sources/{id}` | `{ action: "apply"\|"dismiss" }` — accept or discard a detected change to a linked source |
| PATCH | `/api/sources/{id}` | `{ title }`: rename a source (whitespace collapsed, up to 300 characters). Its text and passages are unchanged. 400 for a blank or non-text title, 404 for an unknown source |
| PATCH | `/api/sources/{id}` | `{ tags }` instead of `title` sets the source's tags (a list or comma-separated string; up to 8 of 32 characters, duplicates ignored) → `{ id, tags }`. Sources list their `tags` in `GET /api/notebooks/{id}` |
| POST | `/api/notebooks/{id}/sources/bulk` | `{ action: "addTag"\|"removeTag", ids, tag }` (up to 500 ids) → `{ updated, skipped, previous }`; `{ action: "restore", tags: { id: [...] } }` puts earlier tags back. Only this notebook's sources are touched |
| DELETE | `/api/notebooks/{id}/sources/bulk?ids=a,b,c` | Delete several sources → `{ deleted }` |
| DELETE | `/api/sources/{id}` | |
| GET | `/api/sources/{id}/structure` | Discovers the structure of a JSON, XML, CSV, TSV or HAR source: a path tree with types, counts and value stats, or a table. For HAR, `?request=n` returns one request's headers, cookies and bodies, and `?download=sanitized` returns the archive with secrets redacted. 422 for a source that cannot be parsed |
| POST | `/api/sources/{id}/diagnose` | `{ problem? }` (up to 600 characters) → `{ diagnosis, model }`: asks the Studio model what is likely wrong in a HAR source. Only a redacted digest leaves the server, never the archive. 422 for a source that is not HAR |

## Chat and sessions

**`sourceIds`** on chat routes limits grounding to those
sources. If you omit it on chat, every source in the notebook is used. An empty list
`[]` is refused with `400 {"code": "no_sources"}` rather than treated as "all".
The exception is notebook chat with its saved `liveLearn` setting enabled:
an empty list searches only live Microsoft Learn, never all saved sources.

Studio routes instead require explicit, nonempty `sourceIds`. Every ID must
belong to the requested notebook; missing or cross-notebook selections return
400 without generating an artifact. The selection is saved in artifact content
as provenance. Notes and live web results are not automatically included.

`POST /api/chat` with `{ notebookId, message, sourceIds?, sessionId? }` streams
newline-delimited JSON events:

| Event | Meaning |
|---|---|
| `{"type":"session","session":{...},"userId":"..."}` | Always first; the session used (created if `sessionId` was omitted) and the saved id of the question |
| `{"type":"citations","citations":[...]}` | Retrieved passages the answer may cite as `[n]` |
| `{"type":"notice", ...}` | Non-fatal note, e.g. keyword fallback |
| `{"type":"delta","v":"..."}` | Next piece of answer text |
| `{"type":"done","id":"...","citations":[...],"stopped":false}` | Saved message id and only the citations the answer marked. An answer with no markers saves `[]` and the UI labels it not cited |
| `{"type":"error","error":"..."}` | Failure |

An unknown `sessionId` returns `404`; no configured model returns
`400 {"code":"no_config"}`; a `message` over 20,000 characters returns
`400 {"code":"too_long"}`.

Closing the connection mid-answer (the UI's **Stop** button) aborts the model
request. The text received so far is saved as the answer, ending with
"_(Stopped before the answer was finished.)_".

When the notebook's saved `liveLearn` setting is true, each question also
retrieves fresh Microsoft Learn passages. A client cannot enable this by
passing a `liveLearn` field to `/api/chat`; use notebook PATCH explicitly.
Live citations include `url` and `content` (the exact excerpt used), alongside
the normal citation fields. These snapshots are saved with the answer without
creating sources or chunks. MCP failures return
`502 {"code":"learn_unavailable","error":"..."}` before model generation.
Zero live matches produce a notice when selected local passages exist, or
400 with a specific no-matches error otherwise. Studio and library Search/Ask
do not use the live setting.

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/api/notebooks/{id}/sessions` | — | Sessions, newest first |
| POST | `/api/notebooks/{id}/sessions` | `{ title? }` | New session |
| GET | `/api/sessions/{id}` | — | Session with `messages` |
| PATCH | `/api/sessions/{id}` | `{ title }` | Rename |
| DELETE | `/api/sessions/{id}` | — | Deletes its messages too |
| GET | `/api/sessions/{id}/export` | — | The chat as a Markdown download (`attachment`), with each answer's sources listed beneath it |
| POST | `/api/chat/suggest` | `{ sessionId, messageId }` | `{ suggestions }`: up to three short follow-up questions for the chat's latest answer. `[]` for an answer that cites nothing or was stopped; `409` if the message is not the latest answer |

### Regenerate and edit

`POST /api/chat` also takes `mode` and `messageId`, with an existing `sessionId`:

- `mode: "regenerate"`, `messageId` of the session's **last answer**: re-asks that
  answer's own question (the `message` field is ignored) and, once the model has
  started, replaces the old answer with the new one. If the new one fails or comes
  back empty, the old answer stays. `409 {"code":"not_latest"}` for any other message.
- `mode: "edit"`, `messageId` of a **user message**, `message` the new text: once the
  model has started, that message and everything after it are deleted and the new
  question is saved and answered. Earlier turns stay as context. A refused request
  (budget, authentication) changes nothing.

An unknown message returns `404 {"code":"message_not_found"}`; an unknown mode, a
missing `messageId`, or editing an answer returns `400 {"code":"invalid_turn"}`.
The first event's `userId` is the saved id of the question (absent when regenerating).

## Notes

| Method | Path | Body |
|---|---|---|
| GET | `/api/notebooks/{id}/notes` | — |
| POST | `/api/notebooks/{id}/notes` | `{ content, title?, kind?: "human"\|"ai", sourceId?, citations? }` |
| GET | `/api/notes/{id}` | — |
| PATCH | `/api/notes/{id}` | `{ title?, content? }` |
| DELETE | `/api/notes/{id}` | — |

To make a note searchable by chat, post its content as a source with
`kind: "note"`.

## Transformations

Built-in transformations have ids beginning `builtin:` (URL-encode the colon)
and cannot be edited or deleted.

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/transformations` | — | Built-in and custom |
| POST | `/api/transformations` | `{ name, prompt, description? }` | New custom transformation |
| GET/PATCH/DELETE | `/api/transformations/{id}` | `{ name?, prompt?, description? }` | |
| POST | `/api/transformations/apply` | `{ transformationId, sourceId }` | `201` with the resulting note |

## Search

| Method | Path | Notes |
|---|---|---|
| GET | `/api/search?q=...&mode=text\|vector&notebookId=` | Passage `hits` (with notebook id/title) and matching `notes`; omit `notebookId` to search everything |
| POST | `/api/search/ask` | `{ question, notebookId? }` → grounded `answer` with `citations`; not saved to any session |

## Studio

**Slow requests.** `/api/generate`, `/api/podcast`, `/api/video`, `/api/motion`,
`/api/training`, `/api/podcast/{id}/narrate`, `/api/training/{id}/render`,
`/api/training/{id}/assets/find` and `/api/sources/{id}/diagnose` can run for
minutes. A proxy in front of the app (Azure Container Apps answers
`stream timeout` after 240 idle seconds) would drop a silent connection, so a
request still running after about five seconds returns `200` at once and sends
spaces, which JSON ignores, until the result is ready. A failure after that
point therefore arrives as `{ "error": "...", "status": 502 }` in the body, not
as the HTTP status. When you script these routes, parse the whole body and check
for `error` before using the result. The body of a failed model call carries a
`code`: `connection_dropped` (`503`: the connection to the provider was closed or
timed out mid-request, retried automatically and safe to retry), `config` (`502`:
the provider endpoint cannot be reached or does not exist), `rate_limit`,
`budget`, `auth` and `no_config`.

| Method | Path | Body |
|---|---|---|
| POST | `/api/generate` | `{ notebookId, type, sourceIds, topic?, style?, theme?, difficulty?, length?, orientation?, detail?, title?, instructions?, basedOn?, replace? }` (`basedOn` is the id of an item of the same format being redone, recorded on the new item; with `replace: true` it is deleted once the new one is saved, and the request is refused up front if it no longer exists) (`theme` applies to `type: "slides"`; `style`, `orientation` (`landscape`/`portrait`/`square`), `detail` (`concise`/`standard`/`detailed`), `title` (optional text, up to 80 characters once trimmed; blank means the model writes one, a value is used exactly and stored with `customTitle: true`) and `instructions` (free text, up to 600 characters) to `type: "infographic"`). Unknown types and styles, a `topic` over 2,000 characters, a `title` that is not text or over 80 characters, and malformed `sourceIds` are refused with 400 |
| POST | `/api/infographic/suggest` | `{ notebookId, sourceIds, topic? }` → `{ suggestions: [{ style, reason }], source: "model" \| "heuristic" }`: up to three infographic styles that suit the sources, best first. Falls back to a model-free guess when the model is unavailable |
| POST | `/api/podcast` | `{ notebookId, sourceIds, topic?, preset?, speakers?: [{ voice?, name?, role? }] (1–4), rate?, breath?, length?, narration?, music? }` → audio-overview **script** (`stage: "script"`), not yet narrated |
| PATCH | `/api/podcast/{id}` | Edit `title`, `description`, `script: { segments: [{ title, turns: [{ speaker, text }] }] }`, `voices`, `rate`, `music`, `narration`; 409 while narrating |
| POST | `/api/podcast/{id}/narrate` | Synthesize the script (and mix any music); returns the artifact with `audioUrl` and timed `turns` |
| POST | `/api/video` | `{ notebookId, sourceIds, topic?, voice?, narration?, music?, watermark? }` → whiteboard scene plan (`progress.stage: "script"`) |
| POST | `/api/motion` | `{ notebookId, sourceIds, topic?, voice?, music?, watermark?, narration?, length?, tone?, audience?, visual?, palette?, customPalette?, character?, characterDescription?, closing?, resolution?, movement? }` → motion scene plan (`progress.stage: "script"`). Customization values are in [Motion explainers](motion-explainers.md#customizing-a-video); unknown values fall back to the defaults |
| PATCH | `/api/video/{id}` | Edit a whiteboard or motion script: `title`, `description`, `scenes`, `voice`, `music`, `watermark`, `narration`, and `movement` for motion; 409 while building |
| POST | `/api/video/{id}/render` | Build the reviewed script; poll `GET /api/artifacts/{id}` for `progress.stage`, play `GET /api/video/{id}` |
| GET | `/api/motion` | `{ music }`: whether any background-music track is available |
| POST | `/api/training` | `{ notebookId, sourceIds, topic?, presenter?, voice?, background?, length?, narration?, music?, watermark?, composition? }` → training transcript artifact. With `composition.mode: "composed"`, visuals are planned too; without `composition` the video is presenter only |
| PATCH | `/api/training/{id}` | Edit `title`, `description`, `objectives`, `sections` (each with optional `cues`), `presenter`, `voice`, `background`, `music`, `watermark`, `narration`, `composition`; 409 while rendering, 400 for an infographic outside the video's source selection |
| POST | `/api/training/{id}/render` | Start the render; poll `GET /api/artifacts/{id}` for `progress.stage` (and `progress.clips` for composed videos). Composed videos return 409 until every visual is drawn (`/raster`) |
| POST | `/api/training/{id}/visuals` | `{ section? }` → plan the visuals again for the whole video or one 0-based section |
| GET | `/api/training/{id}/timing` | Per-section speech timing and preview voice tracks (rendered clips, measured speech, or estimates) |
| GET, PUT | `/api/training/{id}/raster` | `GET` → `{ missing: [{ key, state }] }` visuals still to draw; `PUT { key, state, dataUrl }` stores one PNG |
| POST | `/api/training/{id}/assets` | `{ dataUrl }` (PNG) → `{ imageId, url }` for screenshots, pictures and logos |
| POST | `/api/training/{id}/assets/generate` | `{ prompt }` → `{ imageId, url }` drawn by the image model |
| POST | `/api/training/{id}/assets/find` | `{ query?, prompt?, exclude? }` → `{ imageId, url, credit?, source? }`: a screenshot from the video's selected Microsoft Learn source pages for `query`, else an illustration drawn from `prompt`; 404 when neither fits. No outside articles are searched. Screenshots already in the video or in `exclude` are skipped |
| GET | `/api/training/{id}/infographics` | Up to 20 notebook infographics with verifiable provenance entirely within the video's source selection |
| GET | `/api/training/{id}/clips/{hash}` | A rendered transparent presenter clip (WebM), with byte ranges |
| GET | `/api/training/{id}/speech/{hash}` | A section's preview voice track (MP3), with byte ranges |
| GET | `/api/training/{id}/captions` | WebVTT captions of the last composed render |
| GET/POST | `/api/music` | List the music library / upload a track (multipart field `file`; MP3, M4A, AAC, WAV, OGG or FLAC, up to 50 MB) |
| GET/DELETE | `/api/music/{id}` | Stream a track / delete an uploaded one (tracks from `MOTION_MUSIC_DIR` cannot be deleted) |
| GET/POST | `/api/watermark` | `{ images, maxBytes }`: the watermark image library / upload one with `{ name, dataUrl }` (a PNG data URL, up to 5 MB) → `{ image, images }` |
| GET/DELETE | `/api/watermark/{id}` | The watermark image (PNG) / delete it → `{ ok, images }` |
| GET/DELETE | `/api/artifacts/{id}` | A saved artifact |
| GET | `/api/audio/{id}`, `/api/image/{id}`, `/api/voice-preview/{name}` | Binary media |
| GET | `/api/voices` | `{ voices, live }`: the voices, and the styles each supports, that the Speech resource offers for presenters |
| GET | `/api/voices/preview?voice=&style=&as=` | A short MP3 sample of one voice, optionally in one of its styles and introducing itself as `as` (letters only, up to 24). 400 for an unknown voice or style, 501 without Azure Speech |

Spoken formats take two optional fields. `narration` is
`{ instructions?: string, replacements?: [{ from, to }] }`: the instructions go
into the script prompt, and every `from` term is replaced with `to` (or removed
when `to` is empty) in the finished script and again right before speech. When
omitted, the notebook's saved defaults are used. `music` is
`{ track: "random" | trackId, volume?: "low" | "medium" | "high" }`, or `null`
for none.

The three video formats also take `watermark`:
`{ kind: "text", text }` or `{ kind: "image", image: imageId }`, plus optional
`position` (`"top-left"`, `"top-center"`, `"top-right"`, `"middle-left"`,
`"center"`, `"middle-right"`, `"bottom-left"`, `"bottom-center"` or
`"bottom-right"`, the default), `size` (`"small"`, `"medium"` or `"large"`) and
`opacity` (`"faint"`, `"medium"` or `"solid"`). `null` or anything malformed
means no watermark. It is stamped on the next render.

## Live discussions

See [Live discussions](discussions.md#how-it-works) for the flow.

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/discussion` | — | `{ ready, model }`, or `{ ready: false, problem }` explaining what to configure |
| POST | `/api/discussion` | `{ notebookId, sourceIds?, setup: { mode, voice?, focus?, stance? }, sdp }` | `{ answer, citations }`: the SDP answer for the browser's WebRTC offer, and the numbered opening excerpts. The client secret stays on the server |
| POST | `/api/discussion/search` | `{ notebookId, sourceIds?, query, start, known?: [{ passageId, n }] }` | `{ output, citations }`: the tool output for the AI and the new excerpts, numbered from `start` |
| POST | `/api/discussion/save` | `{ notebookId, setup, turns: [{ role, text, cites }], citations, results?, durationSec }` | `201 { note, warning? }`: the discussion saved as a note with takeaways |
| GET | `/api/live-presenter` | — | `{ ready, region? }`, or `{ ready: false, problem }` (no Speech resource, or a region without VASA-2) |
| POST | `/api/live-presenter` | — | `{ token, region, ice: { urls, username, credential } }`: short-lived Speech token (the server exchanges its key or Entra credential for it; neither is returned) and TURN relay for the browser's live VASA-2 avatar session |

`mode` is one of `discussion`, `debate`, `qa`, `expert`, `interview`,
`quiz` or `tutor`. `voice` is a realtime voice: `marin` (default), `cedar`,
`coral`, `sage`, `ash`, `ballad`, `verse`, `shimmer`, `echo` or `alloy`.

## Screen helper

See [Screen helper](screen-helper.md) for the flow.

| Method | Path | Body | Returns |
|---|---|---|---|
| POST | `/api/screen-help` | `{ goal, message?, trigger: "ask" \| "watch", history?: [{ role, text }], frame, width, height }` | `{ status, say, step, target, model }` |

`frame` is a JPEG, PNG or WebP data URL of the shared screen (up to about
3 MB), and `width`/`height` are its pixel size. `status` is `next_step`,
`answer`, `done`, `cannot_see` or `unchanged` (auto-watch only). `target` is
`{ x, y, w, h, label }` as fractions of the frame, or `null`. Nothing is
stored. A model that cannot read images returns `400` with `code: "vision"`.

## Other

| Method | Path | Notes |
|---|---|---|
| GET/POST | `/api/models` | Read / change the active chat, embedding, image and vision models (`null` resets one to the environment value). The GET reply includes `configured`, false when no model provider is set up |
| POST | `/api/discover` | `{ topic, notebookId?, expand?, provider?: "microsoft-learn", offset? }` → `{ queries, provider, results }`; defaults to Bing-first web search. The Learn provider searches official documentation directly (topic up to 1,000 characters), with no API key, and returns distinct pages with a `kind` (Documentation, Training, Videos, Certifications) plus `nextOffset` (send it back as `offset` to load more; null when done), `limit` (the `LEARN_MAX_RESULTS` cap) and `warnings` for partial failures; import selected results using `learnUrl` |
| GET | `/api/backup` | Download the whole data folder as one ZIP; restore uses `/api/backup/restore` and `/api/backup/restore/{token}`. See [Backup and restore](backup-and-restore.md) |
| POST | `/api/estimate` | Expected cost of a generation before it starts: `{ type, ...options }` → `{ cents, display, lines, fits, message, confirmAboveCents, budget }`. See [Costs, budget and cancelling](costs-and-budget.md) |
| POST | `/api/jobs/{id}/cancel` | Stop a running generation (the `x-job-id` you sent), build, narration or training render. `{ cancelled }` |
| GET | `/api/browse?url=` | Server-side page fetch for the in-app browser |
| POST | `/api/csp-report` | Receives the browser's report-only Content Security Policy violation reports and logs a short line for each (at most 16 KB, 30 lines a minute); `204` whatever it receives. See [Content Security Policy](csp.md) |
