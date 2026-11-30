# Study aids, mind maps and exporting

Infographics, audio overviews, whiteboard videos, motion explainers and training
videos have their own pages: [Infographic styles](infographics.md),
[Audio overviews](audio-overviews.md), [Whiteboard videos](whiteboard-videos.md),
[Motion explainers](motion-explainers.md), [Training videos](training-videos.md) and
[Video clips](video-clips.md).

The Studio panel has two views. **Create** lists the formats, grouped by what
you want to do: **Listen** (live discussion and audio overview), **Watch**
(whiteboard video, motion explainer, training video and video clip), **Read** (report,
briefing, study guide, FAQ and timeline), **Visualize** (infographic, mind map
and PowerPoint deck) and **Study** (quiz and flashcards). Select a group's
heading to fold it away. The **Filter formats** box narrows every group as you
type; it matches names, purposes and common words such as "powerpoint" or
"anki", and **Esc** clears it. While no source is ticked, a message at the top
of Create says why **Generate** is off and offers **Add sources** or **Choose
sources**; each dimmed Generate button points to it for screen readers.
**Library** lists everything already generated in the
notebook, newest first, each with its format and date (an infographic also shows
its style, for example "Infographic · Bento grid · 11/19/2026, 8:49 AM"; ones saved
before styles existed show as Classic); open an item to read, play or export it.
From six items on, a **Filter Library** box narrows the list to entries whose
name, format or style contains every word you type (the date is not searched).
With two or more items, **Sort** orders the Library by **Newest first** (the default),
**Oldest first**, **Name (A to Z)** or **Format (A to Z)**. Names ignore case and read
numbers as numbers ("Quiz 2" before "Quiz 10"), and items that tie keep the newest
first. The browser remembers your choice.

### Jobs: what is running and what finished

Long builds (narrating an audio overview, rendering a whiteboard video, motion
explainer or training video, and making video clips) keep going when you close
their window, switch panel or reload. The **Jobs** panel lists them in one place,
whichever screen started them. Open it with:

- the **Jobs** button in the Studio header, or in the notebook header on a wide
  screen (a count shows how many are running);
- **More ▸ Jobs** on a narrow screen, where a small spinner with the count also
  appears in the header while something runs;
- **Ctrl+K** (Cmd+K on a Mac), then **Show jobs**;
- the **J** key, when you are not typing in a field and no dialog is open.

Each job shows its format, title, **state** (Running, Done, Failed, Cancelled or
Interrupted), when it started and how long it has run, a progress bar and the
step it is on ("Drawing the scenes (3 of 8)"), and, when it did not finish, a
plain-language reason. Running jobs come first, then the most recently finished.
Finished jobs stay listed for 24 hours (at most 30 are shown).

- **Open result** closes the panel and opens the item, so you can play it or see
  its settings.
- **Retry** (failed or interrupted jobs) runs it again with the settings the item
  saved: a whiteboard or motion video renders its saved script again, an audio
  overview narrates its saved script again, and a video clip set makes the clips
  that did not finish as a new set. For a training video, or an item whose
  settings cannot be replayed from here (a clip made from a reference picture, a
  video made before scripts could be edited), **Retry** opens the item so you
  can start it from its own editor. The model calls that are redone are billed
  again. While it starts the button reads **Retrying…**, and a start that fails
  says why under the job.
- **Cancel** (running jobs) stops the work: the button reads **Cancelling…**, then
  the job shows **Cancelled**. Work already paid for is not refunded; nothing more
  is spent.
- **Dismiss** hides one finished job, and **Clear finished** hides them all. This
  is remembered in this browser only; a new run of the same item shows up again.
  Closing the panel never stops anything.

### Finish notices

When a job you were waiting on ends while you are looking at something else, a
small notice appears at the bottom of the screen: **"Training video is ready"**
with **Open** and **Dismiss**, or, when it failed, was cancelled or was
interrupted, what happened (with the first sentence of the reason) and **View in
Jobs**. It is announced politely to screen readers, never takes focus, and is
shown once: reloading the page does not bring it back. There is no notice for a
job whose result you have open or while the Jobs panel is open, and a job that
ended while the page was closed is announced once when you return. At most three
notices show at a time; the rest are in Jobs.

- **Tab title.** While jobs run the notebook's tab title starts with a count
  ("(2 running) Garden pilot — InfiniAIBook"), and a background tab shows
  "(1 finished)" for jobs that ended out of sight, until you come back.
- **Browser notifications** are off until you ask. Tick **Notify me when jobs
  finish** at the bottom of the Jobs panel and the browser asks permission (this
  is the only time it is asked). Then a job that ends while the tab is in the
  background shows a browser notification with the format and the title only,
  never the reason, a source or any text from it. Untick the box to stop them. If
  the browser refuses, the box stays unticked and says how to allow notifications
  for this site. The choice is remembered in this browser.
- **Checking in the background.** While something runs, a background tab checks
  every 15 seconds (instead of every 3 to 10 seconds) so the tab title and
  notifications still report a finish. Nothing is checked while nothing runs.

The list comes from the saved item plus whether this server still has the build
running, so it is right after a reload. If the server restarted while a build was
running, that build is gone and the job shows **Interrupted** with what to do
next (open the item and start it again). A training video is the exception: it is
rendered at Azure, so after a restart the app picks it up again and it keeps
showing **Running**. Quick formats (reports, quizzes, infographics and the like)
show their status in the **Generation status** window instead, and appear in the
Library when done.

### Regenerate with changes

Open a report, briefing, study guide, FAQ, quiz, flashcard set, mind map, timeline,
slide deck or infographic and press **Regenerate…** to make a new version after
changing what you asked for. The window starts from the options the item was made
with (older items fall back to what they stored) and uses the same sources:

- **Focus or instruction**, and **Length**, **Difficulty**, slide **Theme**, or
  an infographic's **Style** and **Extra instructions**, depending on the format.
- **Keep it** (the default) adds the new version to the Library next to the
  original. **Replace it** deletes the original, but only after the new version has
  been saved, so a failed or cancelled generation never costs you the original.
  Replacing cannot be undone, so it is a separate, explicit choice.
- The estimated cost is shown first, and **Cancel generation** stops it, exactly as in
  [Costs, budget and cancelling](costs-and-budget.md).

A kept version records which item it was made from (`basedOn`). Audio overviews,
videos and the other formats with a script to review are redone from their script
editors instead.

Every format uses only the sources you have ticked, steered by the optional
**Focus** box at the top of Create. Notes and outside web results are not added
automatically; add their content as sources and check them to include them.
Focus and custom instructions cannot expand the evidence boundary. Library
items retain their generation-time selection and are not automatically rewritten
when sources change. See [Grounding boundaries](grounding.md#studio-and-library-boundaries).
Formats with settings fold them behind
**Options ▸**, which shows a one-line summary of the current choices while it is
closed; nothing starts until you press **Generate**. A job runs in the
background and opens a **Generation status** modal. The modal follows the
server's current stage, such as reading sources, writing a script, adjusting its
running time, drawing an infographic, planning training visuals or saving the
result. It does not estimate percentages while waiting for a model.
Close the modal to keep working; closing it does not cancel generation.
Reopen it with **View status** or the format's **Working…** button.
Concurrent jobs appear together, and the result opens when it is ready.
If a job fails, its error appears in the modal and on that format's card.
Source transformations that show **Working…** use the same status modal while
applying the transformation and saving the generated note.

Video **Preparing…** and **Rendering…** actions open **Video processing status**.
It shows preparation steps, the current render stage, and scene counts, presenter
section counts or composition percentages when the renderer supplies them.
Close it and use **View status** to reopen it. Changing focus, switching browser
tabs or closing either the status modal or video editor does not cancel
preparation or a submitted render. Keep the browser tab open until browser-side
visual preparation has finished; closing the tab or browser can interrupt that
preparation. Submitted renders continue on the server.

If a render request fails without an HTTP response, check the server connection
and the video's stored progress before submitting it again. A connection error
does not prove that the server never accepted the job; the app does not
automatically repeat a potentially billable submission.

## Spoken formats: script review, instructions and music

The audio overview, whiteboard video, motion explainer and training video all
work the same way.

### Review the script first

Generating one of these writes an editable **script**. Composed training
videos also plan visuals and may fetch or generate pictures at this stage.
Narration and finished video rendering wait until you press **Narrate**
(audio) or **Render video**. You can change any wording, reassign a line to another
speaker, reorder or remove lines and scenes, and switch the voice. After audio,
whiteboard or motion output has been made, **Edit script** reopens the editor;
training videos keep their **Script** tab available. Save changes and narrate or
render again. Rendering a whiteboard or motion video again redraws its artwork.
Script generation uses the configured model; narration, image generation and
avatar rendering can incur separate charges.

### Instructions

Each spoken card has an **Instructions** panel with two parts:

- **Tell the script writer** is free text added to the script prompt, for
  example "Narrate in Spanish", "Explain it for a non-technical audience", or
  "Don't mention pricing". It shapes newly written scripts and never overrides
  the grounding rules.
- **Always replace** is a list of terms and what to say instead, such as
  `MCS → Copilot Studio`. Leave the replacement blank to remove a term. The
  model is asked to avoid these terms, and the list is then enforced on the
  finished script and again right before speech, so it also applies to anything
  typed into the editor. Matching is whole-word and case-insensitive.

**Save as notebook default** stores both parts on the notebook, so every spoken
card in that notebook starts with them. Each script also keeps its own copy,
editable in the script editor.

A narration voice speaks the language its text is written in, so a translation
instruction works best with a multilingual voice.

### Background music

Every spoken card has a **Music** picker: *No music*, *Random track* or a
specific track, with a **Quiet**, **Medium** or **Loud** volume. The track loops
to the length of the narration, fades in and out, and is lowered automatically
whenever someone speaks. ▶ previews the selected track.

Press **＋** to upload a track (MP3, M4A, AAC, WAV, OGG or FLAC, up to 50 MB)
into the notebook-wide music library under `.data/music`; ✕ deletes an uploaded
track. Tracks in the folder named by `MOTION_MUSIC_DIR`, if set, are listed too,
read-only. No music ships with the app. Only upload tracks you have the rights
to use. A file is accepted only when its contents are the audio format its
extension says: a renamed text file, a playlist or a track with the wrong
extension (an MP3 named `.wav`, say) is refused with a message saying which.

Mixing uses the same Python and `imageio-ffmpeg` as the video renderers. If a
mix fails, the narration or video is kept without music and a note says so.

### Watermark

The three video cards (whiteboard, motion explainer and training video) and
their script editors have a **Mark** picker under the music picker: *No
watermark*, *Text* or *Image*.

- **Text** stamps up to 80 characters, such as `© Contoso Learning`, in white
  with a dark outline so it reads on any background.
- **Image** stamps a picture from the watermark library. Press **＋** to upload
  a PNG, JPEG, WebP or GIF (up to 5 MB); it is converted to PNG in the browser,
  keeping transparency, and saved to the shared library under
  `.data/watermarks`. ✕ deletes the selected image.

Pick one of nine **positions** on the 3 × 3 grid (corners, edges or center), a
**size** (*Small*, *Medium* or *Large*, relative to the frame) and an
**opacity** (*Faint*, *Medium* or *Solid*). The default is medium, bottom right.

The watermark is stamped onto the finished MP4 after any music is mixed, so
changing it means rendering again. It uses the same Python, Pillow and
`imageio-ffmpeg` as the renderers. If stamping fails, or the chosen image has
been deleted, the video is kept without the watermark and a note says so. Only
upload images you have the rights to use.

## Study aids

The quiz and flashcard generators share two controls, set on their cards in the
Studio panel before generating.

**Level** changes what is tested, not just the wording. *Easy* tests recall of
stated facts and figures. *Medium* tests understanding — why something follows,
what a figure implies. *Hard* tests precise distinctions, caveats and the
relationships between separate parts of the sources. Every level is still bound
by the same rule as the rest of the app: the answer must be determined by the
excerpts, never by outside knowledge.

**Length** is a range rather than an exact count — 5–6, 10–12 or 18–20 questions;
10–12, 18–22 or 30–35 cards. Demanding an exact number invites padding, which is
the one thing a study aid must not do.

### Quiz

Multiple choice, answered in place, scored on submission, with a cited
explanation under every question. After scoring you can **retry just the ones
you missed** — the rest of the record is kept, so the score you are improving on
stays meaningful.

Answer positions are **shuffled server-side**. This is not decoration: a
generated six-question quiz put the correct answer at option A *every time*,
despite the prompt asking explicitly for varied positions. That quiz is scorable
without reading it. Shuffling on the server is deterministic where the
instruction was not, and it shuffles positions rather than values so repeated
choices cannot mislocate the answer.

### Flashcards

A two-sided deck built for recall rather than reading. The front is a single
cue — a term, a name, a date, a short question. The back is the shortest
complete answer, with its citation.

- **Flip** by clicking the card or pressing <kbd>Space</kbd>
- **Self-grade** with *Got it* / *Missed it* (<kbd>2</kbd> / <kbd>1</kbd>)
- **Skip** or step back with <kbd>←</kbd> and <kbd>→</kbd>
- **Shuffle** at any point, or **Browse all** to read the deck as a list
- At the end, **review only the cards you missed**

Progress is kept in `localStorage`, keyed by deck, so closing the artifact and
reopening it resumes where you were. It is deliberately not stored in the
database: study progress is personal and disposable, and re-drilling a deck
should never rewrite the generated content. Clearing site data clears progress.

The generator enforces the shape a flashcard needs — one idea per card, no
answer leaking into the front, no restating the front on the back — and
near-duplicate cues are dropped, because models drift into repeats on long decks.

## Mind maps

Mind maps open **fully collapsed**, showing only the central topic with a badge
counting its subtopics. Clicking a node expands it one level; clicking again
collapses it along with everything beneath, so re-opening a branch starts tidy
rather than restoring a sprawl. **Expand all** and **Collapse all** are there
when you want the whole picture at once.

The layout is computed over only the visible nodes and refits after every
change, so the map always stays in view, and nodes glide between positions
instead of jumping. Branches are color-coded from the root, nodes carry their
source note as a tooltip, and the whole tree is keyboard reachable with proper
`aria-expanded` state.

## PowerPoint deck

The **PowerPoint deck** generator creates a presentation from the selected
sources: title slide, agenda, content slides, speaker notes and an app-appended
sources slide. Generate it from Studio like any written format; the focus box
narrows the deck topic. Deck length follows the same short, standard or long
slide-count ranges when a length is supplied.

Decks support four visual themes in the generated content: **Midnight**
(default), **Light**, **Ocean** and **Sunset**. Slide text is kept citation-free
for readability, while speaker notes preserve citation markers so you can click
through to evidence in the artifact view.

Open the generated artifact to preview slides, move with the arrow keys, review
speaker notes and download a real **PPTX** file. The exported deck keeps the
theme colors and speaker notes.

## Exporting

| Artifact | Formats |
|---|---|
| Audio overview | **MP3**, Markdown transcript |
| Whiteboard video / Motion explainer | **MP4** (**Export MP4**), Markdown script (**Script (Markdown)**) |
| Training video | **MP4** (**Export MP4**), Markdown transcript (**Script (Markdown)**); **WebVTT** when separate captions are selected |
| Video clip | **MP4** for each clip, Markdown list of the prompts |
| PowerPoint deck | **PPTX**, Markdown |
| Infographic | **PNG**, Markdown |
| Mind map | **PNG**, Markdown outline |
| Flashcards | **CSV** (Anki/Quizlet), Markdown table |
| Other written formats and study aids | Markdown |

PNG export rasterizes the artifact at 2× for a sharp image. If the browser
cannot make a canvas that large it retries at 1×, and if it cannot make a PNG at
all it saves a scalable SVG and says so; any other failure is reported with its
reason and a pointer to the Markdown export rather than a bare "Failed to
fetch". (The page's Content Security Policy forbids `fetch()` of `data:` URLs,
so the export never uses one.) The AI image style
is downloaded from the server instead of being captured from the screen, since
capturing it would resample the original through whatever width the window
happens to be. CSV is written with a BOM so Excel does not mangle accented
characters, and citation markers are stripped — they are internal navigation,
not part of a flashcard.
