# Status

The Status page answers "is it set up right?" without reading a terminal. Open
it from **Status** in the home page header, from **Check status** in the notice
that appears when no model provider is set up, from **Check setup and status** in
the command palette (**Ctrl+K**), or go to `/status`.

It lists, in this order:

| Section | What it shows |
|---|---|
| **Models** | The model provider and which service it points to, a live **connection check** (the service is asked for its models), the chat, embedding and vision models, and how many stored passages were embedded with a different model than the current one |
| **Optional features** | Image model, transcription model, Azure Speech and video clips. Each is **Off** until you set it, with the exact variable that turns it on |
| **Video and audio tools** | Python and its packages (numpy, Pillow, imageio-ffmpeg), ffmpeg, and the HyperFrames renderer. Only the video and audio renderers need these |
| **This computer** | Version and Node.js, the data folder and whether it can be written to, free disk space, the size of the library, and whether a password is set |
| **Spending today** | Estimated spend against the daily budget |
| **Recent errors** | The last few errors the server reported since it started, with keys and tokens masked |

Each row has a level: **OK**, **Check** (works, but worth a look), **Problem**
(something that needs fixing) or **Off** (an optional feature you have not turned
on). Rows that are not OK say **How to fix** with the exact setting or command.
Edit `.env.local` as the fix says, then restart the app and choose
**Run checks again**.

**Copy report** puts the whole page on the clipboard as plain text, which is
what to paste into a message or a [GitHub issue](https://github.com/russrimm/InfiniAIBook/issues)
when something does not work.

## How it works

The page loads in two steps. `GET /api/status` answers at once from settings and
the database. `GET /api/status?probe=1` then does the slower checks: it asks the
model service for its models (the first call with Azure CLI sign-in can take many
seconds while the token is fetched), and it starts Python, ffmpeg and, if
`HYPERFRAMES_BIN` is not set, `npx`. These are the same programs the video
renderers run, so a green row means the renderer can start. Nothing is billed:
listing models is free, and no model is asked to generate anything.

On Azure, the check also looks for your chat and embedding **deployment names**
in the list Azure returns, which catches the most common setup mistake (a `404`
or `DeploymentNotFound`) before you hit it in chat.

## Privacy

The report never contains a key, token or password. It does show the data-folder
path, the host name of your model service and recent error text, so it is behind
the same sign-in and host checks as the rest of the app; only `/api/health`
(`ok` or `unavailable`) is public. See [SECURITY.md](../SECURITY.md) and the
[REST API](API.md).
