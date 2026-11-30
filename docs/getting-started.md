# Getting started

> Never set up a Node.js app or an `.env` file before? Start with
> [Install step by step](install-guide.md) instead.

**Prerequisites**

- **A model endpoint, set up first.** Reuse an existing Microsoft Foundry /
  Azure OpenAI resource or create a new one, or use a
  [named provider](configuration.md#named-providers) or any OpenAI-compatible
  server. Only a **chat** deployment is required; embeddings, Studio script,
  vision, transcription, image, realtime voice and Azure AI Speech are each
  optional and switch on their own features. The
  [install guide](install-guide.md#1-decide-what-you-need) walks through
  choosing and creating each one, with `az` commands;
  [Models and what they're used for](configuration.md#models-and-what-theyre-used-for)
  lists the settings. Copilot Studio agents are not model endpoints and can't
  be used here.
- **Node.js 22.13 or later**: the database uses the built-in `node:sqlite`.
- *Optional:* the [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli)
  for Entra sign-in; Python 3 with `numpy`, `Pillow` and `imageio-ffmpeg` for
  whiteboard and motion videos; Gemini / YouTube / search API keys for the
  features described in the [docs](README.md). Everything optional degrades
  cleanly when unset.

```bash
npm install
cp .env.example .env.local   # then set your endpoint + deployment names
az login                     # Entra sign-in; see docs/configuration.md
npm run dev
```

Open <http://localhost:3000>, press **+ New notebook**, or press **Or try a sample
notebook** on the empty home page for a ready-made notebook (three short sources
about InfiniAIBook itself) where you can ask a question and open a citation
within a minute. Delete it whenever you like. Then follow the three
getting-started steps in the chat panel: **Add sources**, **Choose sources**,
then **Open Studio** (or ask a question). They are a stepper: the rail shows
which steps are done and which one you are on, and **Back**, **Next** or a click
on the rail moves between them, so you can return to add more sources or change
what is ticked at any time. Adding the first source or ticking one moves you on
by itself, and **Choose in Sources** opens the Sources panel ready to tick.

![Getting-started guide with Add sources done, Choose sources current and Open Studio next, beside the open Sources panel](screenshots/getting-started.png)

Sources starts collapsed; use
**Add sources** in the header to open it. **Pin** keeps it open while you work
elsewhere; **Unpin** lets it collapse when you click outside or press Escape.
The close button collapses it even when pinned. On narrow screens, use the
Sources tab to switch back to it. **? Help** in the header
explains the rest. For a production build, `npm run build` then
`npm start`. Both listen on `127.0.0.1` only, so other devices on your network
cannot reach the server. To open it to your network, set
`INFINIAIBOOK_PASSWORD` first, then use `npm run dev:lan` or `npm run start:lan`
(see [Reaching it from other devices](#reaching-it-from-other-devices)).

Upgrading from OpenNotebook? An existing `.data/opennotebook.db` is renamed to
`.data/infiniaibook.db` on first start; nothing else needs to change.

## Check your setup

```bash
npm run doctor
```

The doctor checks that this computer can run the app and prints the exact fix
for anything that cannot: Node.js against the required version, installed
dependencies, `.env.local` (reported by setting name only, never a value:
placeholders left from `.env.example`, a missing deployment, a file saved as
UTF-16 or with a byte-order mark, a hidden `.txt` extension), the data folder
and free disk space, whether the port is free (or already serving InfiniAIBook),
Python with its packages and ffmpeg, the Azure sign-in (`az login`, and that a
token for Azure OpenAI can be issued), and the **npm registry**: whether Node can
reach it, whether every package version the lockfile pins is available there,
and whether the lockfile still resolves from `registry.npmjs.org`.

It works before `npm install` has succeeded, which is when you need it most.
Behind a company network it tells a certificate problem
(`NODE_EXTRA_CA_CERTS`, or `NODE_OPTIONS=--use-system-ca` on Node 22.15 or
newer) from a blocked connection (set `https-proxy`) from a mirror that lags
behind the public registry (a plain `npm ci` then fails; see
[CONTRIBUTING.md](../CONTRIBUTING.md)). Options: `--quick` skips the checks that
use the network, `--port 3100` checks the port you start on, `--json` prints
machine-readable results. The exit code is 1 when anything needs fixing. Once the app is running,
**Status** in the home header (see [Status](status.md)) checks the model
connection and the optional models.

## Keeping it running

`npm run dev` and `npm start` stop when the process dies or the terminal closes.
Two ways to keep a server up:

```bash
npm run dev:watch        # development server, restarted if it exits
npm run build            # production: build once...
npm run start:watch      # ...then serve it, restarted if it exits
```

`dev:watch` and `start:watch` run the same server as `dev` and `start` (same
`127.0.0.1` default; anything after `--` goes to Next.js, for example
`npm run dev:watch -- -p 3100`, or `-- -H 0.0.0.0` for the network after
setting `INFINIAIBOOK_PASSWORD`). If the server exits on its own they start it
again after 1, 2, 4 ... up to 30 seconds, and print why. Ctrl+C, or a clean
exit, stops it for good. After 8 quick failures in a row they stop and point at
`npm run doctor`, so a server that cannot start does not loop forever. While
it restarts, an open page shows the "server is not responding" banner and
reconnects by itself.

The supervisor lasts only as long as its terminal. To keep the app up across
sign-outs and reboots, run `npm start` under your system's service manager:
Task Scheduler (run `npm run start:watch` at logon) on Windows, a launchd
agent on macOS, or a systemd unit on Linux with `Restart=on-failure`,
`WorkingDirectory` set to the project and `ExecStart=/usr/bin/npm start`.
Docker users already have this: the compose file sets
`restart: unless-stopped` and a health check (below).
Production mode (`build` then `start`) starts faster, uses less memory and does
not recompile pages, so prefer it for anything you leave running.

## Docker

```bash
cp .env.example .env.local     # set a provider; Entra `az login` is not available in the container
docker compose up -d --build
```

The image is a standalone Next.js server on Node 22. Data lives in the
`infiniaibook-data` volume (`/data`), and the port is published on
`127.0.0.1:3000` only. Local model servers on the host are reachable at
`http://host.docker.internal:<port>/v1`. Inside a container use API keys (or a
service principal via `AZURE_CLIENT_ID`/`AZURE_TENANT_ID`/`AZURE_CLIENT_SECRET`)
rather than `az login`. Whiteboard, motion and composed training videos need
Python; build with `docker compose build --build-arg WITH_PYTHON=true` (or
`docker build --build-arg WITH_PYTHON=true .`) to include it.

The container reports its health to Docker (`docker compose ps`, `docker inspect`).
The probe calls `GET /api/health`, which returns `{"status":"ok"}`, or `503` with
`{"status":"unavailable"}` when the SQLite database cannot be read. It needs no
password and accepts any `Host`, so probes from a load balancer or orchestrator
work; the body carries no version, path or configuration. Every other route is
still protected. On a hosted deployment, see [Running in Azure](azure-deployment.md).

## Password protection

Set `INFINIAIBOOK_PASSWORD` and every page and API route requires it. The
browser signs in at `/login` (a signed 30-day, HTTP-only cookie) and can sign
out from the home page. Scripts send `Authorization: Bearer <token>` with
`INFINIAIBOOK_API_TOKEN`; until that is set, the password works as the token.
It is a single shared password for a personal instance, not multi-user
accounts — see [SECURITY.md](../SECURITY.md).

## Reaching it from other devices

Without a password the server answers only to `localhost`, `127.0.0.1` and
`[::1]`. That stops a web page you visit from reaching it through DNS
rebinding. Requests for any other hostname get a 403. Separately, browsers
cannot send state-changing API requests (POST, PATCH, DELETE) from another site.
Scripts that send no `Origin` header are unaffected.

To use it from another device:

1. Set `INFINIAIBOOK_PASSWORD` (see above).
2. Start with `npm run dev:lan` or `npm run start:lan`, which listen on every
   interface.
3. If you reach it by name or IP and want that hostname checked too, list it
   in `ALLOWED_HOSTS`, e.g. `ALLOWED_HOSTS=notes.example.com,192.168.1.20`.
   When `ALLOWED_HOSTS` is set, it applies even with a password.

Behind a reverse proxy that rewrites `Host`, set `TRUST_PROXY=true` so the
forwarded host is accepted as the app's own origin.
