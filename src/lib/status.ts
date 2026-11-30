import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  PROVIDER,
  PROVIDER_LABEL,
  authHeaders,
  chatModel,
  describeAuthError,
  embedModel,
  embeddingUnavailableReason,
  getClient,
  imageModel,
  providerConfigured,
  providerHost,
  transcriptionModel,
  visionModel,
} from "./ai";
import { APP_VERSION } from "./about";
import { authPassword } from "./auth";
import { budgetStatus } from "./budget";
import { DB_FILE, db } from "./db";
import { recentServerErrors } from "./errorlog";
import { hyperframesAvailable } from "./hyperframes";
import { dataDir } from "./paths";
import { countIssues, type Level, type StatusGroup, type StatusItem, type StatusReport } from "./statusreport";
import { speechConfigured } from "./trainingtiming";
import { resolveVideoSetup } from "./videoproviders";

/**
 * What is set up and what is not, for the Status page: one list a person can
 * read, with a plain reason and an exact fix for everything that is missing.
 *
 * Nothing here returns a key, a token or a password. File locations and the
 * model service's host name are shown because they are what a person needs to
 * fix a setup, and the whole report sits behind the same sign-in as the rest of
 * the app (src/proxy.ts); only /api/health is public.
 *
 * Two parts, because the second is slow: quickStatus reads settings and the
 * database only. probeStatus talks to the model service and starts Python, so
 * the page asks for it separately.
 */

const MIN_NODE = [22, 13];
const GIB = 1024 ** 3;
const MIB = 1024 ** 2;

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "unknown";
  if (n >= GIB) return `${(n / GIB).toFixed(n >= 10 * GIB ? 0 : 1)} GB`;
  if (n >= MIB) return `${(n / MIB).toFixed(n >= 10 * MIB ? 0 : 1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} bytes`;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h ${m % 60} min`;
  return `${Math.floor(h / 24)} days ${h % 24} h`;
}

function usd(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** True when `version` ("22.13.1") is at least `min` ([22, 13]). */
export function nodeAtLeast(version: string, min: number[] = MIN_NODE): boolean {
  const parts = version.split(".").map((p) => Number(p) || 0);
  for (let i = 0; i < min.length; i++) {
    if ((parts[i] ?? 0) > min[i]) return true;
    if ((parts[i] ?? 0) < min[i]) return false;
  }
  return true;
}

const ENV_FILE_HINT = "Edit .env.local (next to package.json), then restart the app.";

function modelGroup(): StatusGroup {
  const items: StatusItem[] = [];
  const host = providerHost();

  if (providerConfigured()) {
    items.push({
      id: "provider",
      label: "Model provider",
      level: "ok",
      detail: `${PROVIDER_LABEL}${host ? ` at ${host}` : ""}.`,
    });
  } else {
    items.push({
      id: "provider",
      label: "Model provider",
      level: "problem",
      detail: "No model provider is set up, so chat and Studio cannot answer yet.",
      fix: `Add your endpoint: AZURE_OPENAI_ENDPOINT and AZURE_OPENAI_DEPLOYMENT for Azure, or AI_PROVIDER plus its key for OpenAI, Gemini or a local model. ${ENV_FILE_HINT} Steps: docs/install-guide.md, step 7.`,
    });
  }

  items.push({
    id: "chat",
    label: "Chat model",
    level: "ok",
    detail: `${chatModel()}. Answers chat questions and writes most Studio formats.`,
  });

  const noEmbeddings = embeddingUnavailableReason();
  const embedding = embedModel();
  const row = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN embedding IS NOT NULL THEN 1 ELSE 0 END) AS embedded,
              SUM(CASE WHEN embedding IS NOT NULL AND (embed_model IS NULL OR embed_model != ?) THEN 1 ELSE 0 END) AS stale
         FROM chunks`
    )
    .get(embedding) as unknown as { total: number; embedded: number | null; stale: number | null };
  const stale = row.stale ?? 0;
  if (noEmbeddings) {
    items.push({
      id: "embeddings",
      label: "Embedding model",
      level: "warn",
      detail: `${noEmbeddings} Until then, search and chat rank passages by keyword only.`,
      fix: ENV_FILE_HINT,
    });
  } else if (stale > 0) {
    items.push({
      id: "embeddings",
      label: "Embedding model",
      level: "warn",
      detail: `${embedding}. ${plural(stale, "passage")} of ${row.total.toLocaleString("en-US")} were embedded with a different model, so they rank by keyword only.`,
      fix: "Re-embed each affected notebook to restore search by meaning: POST /api/notebooks/<id>/reembed (see docs/grounding.md).",
    });
  } else {
    items.push({
      id: "embeddings",
      label: "Embedding model",
      level: "ok",
      detail: (row.embedded ?? 0) > 0
        ? `${embedding}. Search by meaning is on for ${plural(row.embedded ?? 0, "passage")}.`
        : `${embedding}. Passages are embedded as you add sources, which turns on search by meaning.`,
    });
  }

  items.push({
    id: "vision",
    label: "Vision model",
    level: "ok",
    detail: `${visionModel()}. Reads uploaded images and screenshots.`,
  });

  return { id: "models", title: "Models", items };
}

function featureGroup(): StatusGroup {
  const items: StatusItem[] = [];

  const imageSet = Boolean(
    process.env.AI_IMAGE_MODEL?.trim() || process.env.AZURE_OPENAI_IMAGE_DEPLOYMENT?.trim()
  );
  items.push(
    imageSet
      ? { id: "image", label: "Image model", level: "ok", detail: `${imageModel()}. Draws infographic and video pictures.` }
      : {
          id: "image",
          label: "Image model",
          level: "off",
          detail: "Not set. Picture-based infographics and video pictures try the name " + `"${imageModel()}", which your provider may not offer.`,
          fix: `Set AI_IMAGE_MODEL (or AZURE_OPENAI_IMAGE_DEPLOYMENT on Azure) to an image model you can use. ${ENV_FILE_HINT}`,
        }
  );

  const transcription = transcriptionModel();
  items.push(
    transcription
      ? { id: "transcription", label: "Transcription model", level: "ok", detail: `${transcription}. Turns audio and video files into text sources.` }
      : {
          id: "transcription",
          label: "Transcription model",
          level: "off",
          detail: "Not set, so audio and video file sources cannot be added.",
          fix: `Set AZURE_OPENAI_TRANSCRIPTION_DEPLOYMENT (Azure), or AI_TRANSCRIPTION_MODEL such as whisper-1 / AI_TRANSCRIPTION_PROVIDER. ${ENV_FILE_HINT}`,
        }
  );

  const region = process.env.AZURE_SPEECH_REGION?.trim();
  items.push(
    speechConfigured()
      ? { id: "speech", label: "Azure Speech", level: "ok", detail: `Region ${region}. Voices for audio overviews, narrated videos and avatars.` }
      : {
          id: "speech",
          label: "Azure Speech",
          level: "off",
          detail: "Not set, so audio overviews, narrated videos and avatar training videos are off.",
          fix: `Set AZURE_SPEECH_REGION plus AZURE_SPEECH_KEY, or AZURE_SPEECH_RESOURCE_ID to sign in with Entra. ${ENV_FILE_HINT}`,
        }
  );

  const video = resolveVideoSetup();
  items.push(
    video.configured
      ? {
          id: "video",
          label: "Video clips",
          level: "ok",
          detail: `${video.config.kind === "gemini" ? "Gemini" : video.config.kind === "azure" ? "Azure OpenAI" : "OpenAI-compatible"} video model ${video.config.model}. Each clip is billed by the second.`,
        }
      : {
          id: "video",
          label: "Video clips",
          level: "off",
          detail: video.reason,
          fix: `Optional. Set AI_VIDEO_PROVIDER and AI_VIDEO_MODEL (or AZURE_OPENAI_VIDEO_DEPLOYMENT). ${ENV_FILE_HINT} See docs/video-clips.md.`,
        }
  );

  return { id: "features", title: "Optional features", note: "These are off until you set them up. Everything else works without them.", items };
}

function computerGroup(): StatusGroup {
  const items: StatusItem[] = [];
  const node = process.versions.node;
  const system = `${process.platform === "win32" ? "Windows" : process.platform === "darwin" ? "macOS" : "Linux"} ${os.arch()}`;
  items.push({
    id: "version",
    label: "InfiniAIBook and Node.js",
    level: nodeAtLeast(node) ? "ok" : "problem",
    detail: `${APP_VERSION ? `Version ${APP_VERSION}, ` : ""}Node.js ${node} on ${system}, running for ${formatDuration(process.uptime())}.`,
    ...(nodeAtLeast(node)
      ? {}
      : { fix: `Install Node.js ${MIN_NODE.join(".")} or newer (the current LTS from nodejs.org), then restart the app.` }),
  });

  const dir = dataDir();
  let writable = true;
  try {
    fs.accessSync(dir, fs.constants.W_OK);
  } catch {
    writable = false;
  }
  items.push(
    writable
      ? { id: "data", label: "Data folder", level: "ok", detail: `${dir}. Everything you add and make is stored here.` }
      : {
          id: "data",
          label: "Data folder",
          level: "problem",
          detail: `${dir} cannot be written to, so nothing new can be saved.`,
          fix: "Give the account that runs the app write access to this folder, or set DATA_DIR to another folder, then restart.",
        }
  );

  try {
    const stats = fs.statfsSync(dir);
    const free = Number(stats.bavail) * Number(stats.bsize);
    const level: Level = free < 200 * MIB ? "problem" : free < 2 * GIB ? "warn" : "ok";
    items.push({
      id: "disk",
      label: "Free disk space",
      level,
      detail: `${formatBytes(free)} free where the data folder is.${level === "ok" ? "" : " Video and audio renders need working room."}`,
      ...(level === "ok" ? {} : { fix: "Free up space, or point DATA_DIR at a bigger drive. Deleting old videos in Studio's Library also helps." }),
    });
  } catch {
    // statfs is not available everywhere; the row is simply left out.
  }

  const counts = db
    .prepare(
      "SELECT (SELECT COUNT(*) FROM notebooks) AS notebooks, (SELECT COUNT(*) FROM sources) AS sources, (SELECT COUNT(*) FROM chunks) AS chunks"
    )
    .get() as unknown as { notebooks: number; sources: number; chunks: number };
  let size = 0;
  for (const suffix of ["", "-wal"]) {
    try {
      size += fs.statSync(path.join(dir, DB_FILE + suffix)).size;
    } catch {
      // The write-ahead file only exists while the database is busy.
    }
  }
  const mode = String((db.prepare("PRAGMA journal_mode").get() as unknown as { journal_mode?: string })?.journal_mode ?? "").toUpperCase();
  items.push({
    id: "database",
    label: "Library",
    level: "ok",
    detail: `${plural(counts.notebooks, "notebook")}, ${plural(counts.sources, "source")}, ${plural(counts.chunks, "searchable passage")}. Database ${formatBytes(size)}${mode ? ` (${mode} mode)` : ""}.`,
  });

  items.push({
    id: "access",
    label: "Who can open it",
    level: "ok",
    detail: authPassword()
      ? "A sign-in password is set."
      : "No password: only this computer can open the app, which is fine for personal use.",
    ...(authPassword() ? {} : { fix: "Before sharing it on a network, set INFINIAIBOOK_PASSWORD and ALLOWED_HOSTS (see SECURITY.md)." }),
  });

  return { id: "computer", title: "This computer", items };
}

function spendGroup(): StatusGroup {
  const b = budgetStatus();
  let item: StatusItem;
  if (!b.enabled || b.capCents === null) {
    item = {
      id: "budget",
      label: "Daily budget",
      level: "ok",
      detail: "No daily ceiling is set, so spending is not limited. Estimates are still shown before costly jobs.",
    };
  } else {
    const share = b.capCents > 0 ? b.spentCents / b.capCents : 1;
    const level: Level = share >= 1 ? "problem" : share >= 0.8 ? "warn" : "ok";
    item = {
      id: "budget",
      label: "Daily budget",
      level,
      detail: `${usd(b.spentCents)} of ${usd(b.capCents)} estimated spend used today.${level === "problem" ? " New paid jobs are refused until tomorrow." : ""}`,
      ...(level === "ok" ? {} : { fix: "Raise DAILY_BUDGET_USD, or set it to 0 to turn the ceiling off, then restart. See docs/costs-and-budget.md." }),
    };
  }
  return { id: "spend", title: "Spending today", items: [item] };
}

function toolsPlaceholder(): StatusGroup {
  return {
    id: "tools",
    title: "Video and audio tools",
    note: "Only the video and audio renderers need these. Chat, sources and the written Studio formats do not.",
    items: [
      { id: "python", label: "Python and its packages", level: "off", detail: "Checking…", pending: true },
      { id: "ffmpeg", label: "ffmpeg", level: "off", detail: "Checking…", pending: true },
      { id: "hyperframes", label: "HyperFrames renderer", level: "off", detail: "Checking…", pending: true },
    ],
  };
}

/** The status that needs no waiting: settings, the database and the disk. */
export function quickStatus(): StatusReport {
  const groups = [modelGroup(), featureGroup(), toolsPlaceholder(), computerGroup(), spendGroup()];
  return { generatedAt: Date.now(), probed: false, groups, ...countIssues(groups), recentErrors: recentServerErrors() };
}

const run = promisify(execFile);

type RunResult = { ok: boolean; stdout: string; stderr: string; missing: boolean };

async function runCommand(file: string, args: string[], timeout: number): Promise<RunResult> {
  try {
    const { stdout, stderr } = await run(file, args, { timeout, windowsHide: true, maxBuffer: 1024 * 1024 });
    return { ok: true, stdout: String(stdout), stderr: String(stderr), missing: false };
  } catch (e) {
    const err = e as NodeJS.ErrnoException & { stdout?: string; stderr?: string };
    return { ok: false, stdout: String(err.stdout ?? ""), stderr: String(err.stderr ?? err.message ?? ""), missing: err.code === "ENOENT" || /Python was not found/i.test(String(err.stderr ?? "")) };
  }
}

const PY_PROBE = "import sys; print(sys.version.split()[0]); import numpy, PIL, imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())";
const PY_INSTALL = "python -m pip install --require-hashes -r scripts/requirements-render.txt (see docs/rendering-dependencies.md)";

async function probeTools(): Promise<StatusItem[]> {
  const py = process.env.PYTHON_BIN?.trim() || "python";
  const result = await runCommand(py, ["-c", PY_PROBE], 30_000);
  const [version, exe] = result.stdout.split(/\r?\n/).map((l) => l.trim());

  let python: StatusItem;
  let ffmpeg: StatusItem;
  if (result.missing) {
    python = {
      id: "python",
      label: "Python and its packages",
      level: "off",
      detail: `Could not start "${py}", so the Python video renderers are off.`,
      fix: "Install Python 3.10 or newer. If it is not called python on this computer, set PYTHON_BIN to its full path in .env.local.",
    };
    ffmpeg = { id: "ffmpeg", label: "ffmpeg", level: "off", detail: "Comes with the Python packages, so it is not available either.", fix: PY_INSTALL };
  } else if (!result.ok) {
    const missing = /No module named '([\w.]+)'/.exec(result.stderr)?.[1];
    python = {
      id: "python",
      label: "Python and its packages",
      level: "problem",
      detail: missing
        ? `Python ${version || ""} is installed, but the package "${missing}" is missing, so whiteboard, motion and training videos cannot render.`.replace("  ", " ")
        : `Python ran but failed: ${result.stderr.replace(/\s+/g, " ").trim().slice(-200)}`,
      fix: `Install the pinned packages: ${PY_INSTALL}.`,
    };
    ffmpeg = { id: "ffmpeg", label: "ffmpeg", level: "problem", detail: "Not found, because the Python packages that provide it are not installed.", fix: PY_INSTALL };
  } else {
    python = { id: "python", label: "Python and its packages", level: "ok", detail: `Python ${version} with numpy, Pillow and imageio-ffmpeg.` };
    const ff = exe ? await runCommand(exe, ["-version"], 10_000) : null;
    const built = ff?.ok ? /^ffmpeg version (\S+)/i.exec(ff.stdout.split(/\r?\n/)[0] ?? "")?.[1] : undefined;
    ffmpeg = built
      ? { id: "ffmpeg", label: "ffmpeg", level: "ok", detail: `Version ${built}, from the imageio-ffmpeg package.` }
      : {
          id: "ffmpeg",
          label: "ffmpeg",
          level: "warn",
          detail: "The ffmpeg program bundled with imageio-ffmpeg did not start.",
          fix: `Reinstall the packages: ${PY_INSTALL}.`,
        };
  }

  const hyperframes: StatusItem = hyperframesAvailable()
    ? {
        id: "hyperframes",
        label: "HyperFrames renderer",
        level: "ok",
        detail: "Available (npx is installed). It downloads on first use and needs Chrome. Training and motion videos can use it as the high-quality renderer.",
      }
    : {
        id: "hyperframes",
        label: "HyperFrames renderer",
        level: "off",
        detail: "Not available, so the built-in Python renderer is used.",
        fix: "Optional. Install Node.js with npm (which provides npx), or set HYPERFRAMES_BIN to a HyperFrames command. See docs/rendering-dependencies.md.",
      };

  return [python, ffmpeg, hyperframes];
}

async function probeConnection(): Promise<StatusItem[]> {
  if (!providerConfigured()) {
    return [
      {
        id: "connection",
        label: "Connection to the model service",
        level: "off",
        detail: "Not tested, because no model provider is set up.",
      },
    ];
  }
  try {
    let ids: string[] = [];
    let started = Date.now();
    if (PROVIDER === "azure") {
      const endpoint = process.env.AZURE_OPENAI_ENDPOINT?.replace(/\/$/, "");
      // Signing in (an Entra token from the Azure CLI can take many seconds the first time) is not the service's speed.
      const headers = { ...(await authHeaders()), "content-type": "application/json" };
      started = Date.now();
      const res = await fetch(`${endpoint}/openai/deployments?api-version=2023-03-15-preview`, {
        headers,
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw Object.assign(new Error(`Azure answered ${res.status} when listing deployments.`), { status: res.status });
      const body = (await res.json()) as { data?: { id?: string; status?: string }[] };
      ids = (body.data ?? []).filter((d) => d.id && d.status !== "failed").map((d) => d.id as string);
    } else {
      const page = await getClient().models.list({ timeout: 10_000, maxRetries: 0 });
      ids = page.data.map((m) => m.id);
    }
    const ms = Date.now() - started;
    const items: StatusItem[] = [
      {
        id: "connection",
        label: "Connection to the model service",
        level: "ok",
        detail: `${providerHost() ?? PROVIDER_LABEL} answered in ${ms} ms and lists ${plural(ids.length, PROVIDER === "azure" ? "deployment" : "model")}.`,
      },
    ];
    if (PROVIDER === "azure" && ids.length) {
      for (const [id, label, name] of [
        ["chat-found", "Chat deployment", chatModel()],
        ["embedding-found", "Embedding deployment", embedModel()],
      ] as const) {
        if (!ids.includes(name)) {
          items.push({
            id,
            label,
            level: id === "chat-found" ? "problem" : "warn",
            detail: `"${name}" is not among the deployments Azure lists for this resource, so calls to it will fail with a 404.`,
            fix: `Set ${id === "chat-found" ? "AZURE_OPENAI_DEPLOYMENT" : "AZURE_OPENAI_EMBEDDING_DEPLOYMENT"} to one of: ${ids.slice(0, 12).join(", ")}${ids.length > 12 ? ", …" : ""}. ${ENV_FILE_HINT}`,
          });
        }
      }
    }
    return items;
  } catch (e) {
    const status = (e as { status?: number })?.status;
    return [
      {
        id: "connection",
        label: "Connection to the model service",
        level: "problem",
        detail: describeAuthError(e) ?? `${e instanceof Error ? e.message : "The request failed"}${status ? ` (HTTP ${status})` : ""}`,
        fix: "Check the endpoint, key or sign-in in .env.local (steps: docs/install-guide.md, Troubleshooting), then restart the app.",
      },
    ];
  }
}

/** Status with the slow checks done: the model service answers, and Python, ffmpeg and HyperFrames start. */
export async function fullStatus(): Promise<StatusReport> {
  const quick = quickStatus();
  const [connection, tools] = await Promise.all([probeConnection(), probeTools()]);
  const groups = quick.groups.map((g) => {
    if (g.id === "models") {
      const at = Math.max(1, g.items.findIndex((i) => i.id === "provider") + 1);
      return { ...g, items: [...g.items.slice(0, at), ...connection, ...g.items.slice(at)] };
    }
    if (g.id === "tools") return { ...g, items: tools };
    return g;
  });
  return { generatedAt: Date.now(), probed: true, groups, ...countIssues(groups), recentErrors: recentServerErrors() };
}
