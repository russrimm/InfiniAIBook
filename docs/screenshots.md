# Screenshots

A tour of the app as it looks today, in the dark theme at 1440 by 900 (a phone
at 390 by 844, and one light-theme view). Every picture comes from one fictional
community-garden notebook plus a few small ones, so nothing shown is real
data: the sources and notes are written for these docs, and the chat answers,
report, mind map, quiz, infographic and clip prompts are real model output
recorded once and replayed. Run `npm run screenshots` to retake them (see
[How these were made](#how-these-were-made)).

For an example of every Studio format, see
[Studio examples](../README.md#studio-examples) in the README.

## First run and the home page

The first time, the home page offers a notebook of your own or a ready-made
sample notebook of three short sources about InfiniAIBook itself, so you can ask a
question and open a citation in a minute. If no model provider is set up, it
says so and links to [Status](status.md).

![Home page on first run: the new logo and tagline, New notebook and Import buttons, and the offer to create a first notebook or try a sample notebook](screenshots/home-first-run.png)

Once there are notebooks, the home page lists them, recently active first. Sort
them, search by title (from six notebooks on), rename in place or make a copy
with the icons on each card. **Search all**, **Screen helper**, **Backup**,
**Status** and **Help** sit in the header.

![Home page with nine notebooks as cards, a Search notebooks box and a Sort menu set to Recently active](screenshots/home-notebooks.png)

## Getting started

A new notebook opens with a three-step guide in the chat panel: **Add sources**,
**Choose sources**, **Open Studio**. The rail shows which steps are done and
which one you are on; **Back**, **Next** or a click on the rail moves between
them if you change your mind. Here the source has been unticked, so choosing
sources is the current step, with the Sources panel open beside it and Studio's
Generate buttons dimmed until something is ticked. See
[Getting started](getting-started.md).

![Getting-started guide showing three connected steps, with Add sources done, Choose sources current and Open Studio next, beside the open Sources panel and the Studio panel](screenshots/getting-started.png)

## Research workspace

Sources, cited answers and Studio in one view. The Sources panel can filter by
name and by tag and shows a synopsis for each source. A cited answer has numbered
citations, a **Copy**, **Regenerate** and **Save to notes** row, and suggested
follow-up questions; your own questions can be edited and resent, and the chat
can be searched or exported. Studio on the right is grouped into **Listen**,
**Watch**, **Read**, **Visualize** and **Study**, with a **Filter formats** box.

![Workspace with the Sources panel pinned and filtered by tag, a short cited answer with its action row and three follow-up questions, and the grouped Studio panel](screenshots/workspace.png)

The same view in the light theme (**Auto** follows your system, or pick Light
or Dark from the header):

![The workspace in the light theme](screenshots/workspace-light-theme.png)

## A citation opens the passage

Click a numbered citation to read the passage the answer drew on, highlighted
in its source, with a **Find** box to search the source text.

![Source reader opened from a citation, showing the Volunteer workshop notes with the cited passage highlighted](screenshots/citation-source-passage.png)

## Studio Library

**Library** lists everything generated in the notebook, each with its format and
date; an infographic also shows its style. A **Filter Library** box (from six
items on) and a **Sort** menu narrow and order the list. Open an item to read,
play, export or **Regenerate…** it with changes.

![Studio Library filtered to three infographics, each labeled with its style (Illustrated, Bento grid, Chalkboard), with the count Showing 3 of 7](screenshots/studio-library.png)

### Illustrated infographic

Turn source material into visual summaries with key figures, themed sections
and citations back to the evidence.

![Illustrated community-garden infographic with headline figures, grouped sections and source citations](screenshots/infographic.png)

The same notebook rendered in every other HTML style is in the
[infographic style gallery](infographics.md#style-gallery).

### Interactive mind map

Explore topics branch by branch, expand the full tree, or export it as a PNG.

![Fully expanded mind map of the garden pilot with six color-coded branches](screenshots/mind-map.png)

## Notes and chat sessions

The right-hand column flips between Studio and Notes. Keep your own Markdown
notes alongside saved chat answers (kept with their citations) and
transformation results, each one openable, editable and convertible into a
source. See [Notes, sessions and search](notes-and-search.md).

![Notes panel listing a saved chat answer with a sparkle icon and a handwritten note, with the Transformations and New note buttons](screenshots/notes.png)

### Transformations

Eight built-in prompts, plus any you write, that run on one source and save the
result as a note.

![Transformations dialog listing the eight built-in prompts, from Dense summary to Action items, with a button to add a new one](screenshots/transformations.png)

## Search and Ask across notebooks

Search every notebook's sources and notes at once, or ask one question and get
a single grounded answer that cites the notebook each passage came from.

![Search your library page with a grounded answer about who leads and covers the weekly water rota, citing passages from two different notebooks](screenshots/search.png)

## Command palette and keyboard shortcuts

**Ctrl+K** (**Cmd+K** on a Mac) opens a palette of notebook actions, Studio
formats, sources and shortcuts you can run from the keyboard. Press **?** for
the full list of shortcuts. See [Notes, sessions and search](notes-and-search.md#command-palette).

![Command palette listing actions such as Ask a question, Find in this chat, Add sources and Show jobs, each with its shortcut key](screenshots/command-palette.png)

![Keyboard shortcuts dialog listing keys, what they do and where they work](screenshots/keyboard-shortcuts.png)

## Jobs

Long builds keep going when you close their window. **Jobs** (or the **J** key)
lists what is running and what finished, with progress, **Open result**,
**Cancel**, **Retry** and **Dismiss**. See [Studio](studio.md#jobs-what-is-running-and-what-finished).

![Jobs panel with one video clip running and one finished, with Open result, Cancel and Dismiss buttons and a Notify me when jobs finish option](screenshots/jobs-panel.png)

## Status

**Status** shows what is set up and what is missing, with a live connection
check to the model service and the exact fix for anything optional that is off.
See [Status](status.md).

![Status page with Models, Optional features and Video and audio tools sections, each item marked OK or Off](screenshots/status-page.png)

## On a phone

The workspace header collapses to one compact row; everything secondary is in
the **More actions** menu, and Sources, Chat, Studio and Notes switch by tab.

| Chat on a phone | The More actions menu |
|---|---|
| ![Phone-sized workspace with a compact header, the Sources, Chat, Studio and Notes tabs and a cited answer](screenshots/mobile-workspace.png) | ![The More actions menu open over the chat, listing Search, Screen helper, Jobs, Models, Export notebook, Theme, Command palette and Help](screenshots/mobile-more-menu.png) |

## Video clips

The Studio **Video clip** card drafts one to three prompts from your sources.
You edit them, choose shape, length and quality, and see the estimated cost
before anything is billed. See [Video clips](video-clips.md).

![Video clip dialog with three drafted prompts, shape, length and quality menus and an estimated cost of $2.40 for three 8-second clips](screenshots/video-clip-generator.png)

## Avatar training video

The training video card sets the trainer, voice, length, style, look, music and
watermark. Nothing is billed until you render.

![Training video card in the Studio panel with trainer, voice, length, style, look, music and watermark choices, above the Video clip card](screenshots/training-card.png)

Edit the script (on the **Script** tab, with the look on **Design**), then
render it with an Azure text-to-speech avatar and play or download the MP4. The
sample notebook here stops at the script; watch the
[3:37 sample](https://github.com/user-attachments/assets/7651fdca-42dd-45e4-8e56-f56f07c3b6d9)
from a notebook of two public pages, or read [Training videos](training-videos.md).

![Training video script editor with the presenter, voice, background, music and watermark settings above the editable transcript and a Render video button](screenshots/training-editor.png)

**Preview live (VASA-2)** in the script editor opens a live presenter: pick one
of four VASA-2 avatars and a voice, then have it speak the transcript. See
[Live VASA-2 presenter](training-videos.md#live-vasa-2-presenter).

![Live presenter dialog with the four VASA-2 avatars Leonie, Leonie Professional, George and Marcel, a voice picker, a video area and the transcript](screenshots/live-presenter.png)

## How these were made

`npm run screenshots` (after `npm run build`) starts the built app on its own
port with an empty data folder, plus the local stand-ins for a model and a video
service that the browser tests use, imports the fictional notebooks, and
photographs the UI with Playwright. No model is called and nothing is billed:
the model-written content comes from `scripts/screenshots/recorded.json`, made
once by `scripts/screenshots/record.ts` from a real chat model. The Status page's
data folder is shown as `./.data`, and the clip jobs in the Jobs panel run
against the stand-in video service (no clip is shown). The Transformations and
live presenter pictures, and the sample videos' frames, were not retaken because
they still match the app. See [CONTRIBUTING.md](../CONTRIBUTING.md).
