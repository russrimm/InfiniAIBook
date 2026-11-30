import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import JSZip from "jszip";

/** Shared by the screenshot capture and the one-off recording of model answers. */

export const root = path.resolve(__dirname, "..", "..");

const children: ChildProcess[] = [];
let stopping = false;

/** Starts a Node script or a Node module's bin and remembers it so `stopAll` can end it. */
export function startNode(args: string[], env: NodeJS.ProcessEnv, label: string): ChildProcess {
  const child = spawn(process.execPath, args, { cwd: root, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  const tail: string[] = [];
  const keep = (b: Buffer) => {
    tail.push(...b.toString().split(/\r?\n/).filter(Boolean));
    if (tail.length > 30) tail.splice(0, tail.length - 30);
  };
  child.stdout?.on("data", keep);
  child.stderr?.on("data", keep);
  child.on("exit", (code) => {
    if (code !== 0 && code !== null && !stopping) console.error(`[${label}] exited with ${code}\n${tail.join("\n")}`);
  });
  children.push(child);
  return child;
}

/** Ends every process this run started, children included. */
export function stopAll(): void {
  stopping = true;
  for (const child of children.splice(0)) {
    if (child.pid === undefined || child.exitCode !== null) continue;
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else child.kill("SIGTERM");
  }
}

export async function waitForUrl(url: string, timeoutMs = 120_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Not listening yet.
    }
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${url}`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

/** A fresh, empty data folder, never the developer's own. */
export function throwawayDataDir(label: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `infiniaibook-${label}-`));
}

/** Starts the built app (`npm run build` first) on the given port with the given environment. */
export async function startApp(port: number, env: Record<string, string | undefined>): Promise<string> {
  if (!fs.existsSync(path.join(root, ".next", "BUILD_ID"))) {
    throw new Error("There is no production build yet. Run `npm run build` first.");
  }
  const bin = path.join(root, "node_modules", "next", "dist", "bin", "next");
  startNode([bin, "start", "-H", "127.0.0.1", "-p", String(port)], { ...process.env, ...env, PORT: String(port) }, "next");
  const base = `http://127.0.0.1:${port}`;
  await waitForUrl(`${base}/api/health`);
  return base;
}

export type PackSource = { id: string; title: string; kind: string; url: string | null; text: string; summary: string | null; createdAt: number; tags?: string[] };
export type PackNote = { id: string; title: string; content: string; kind: string; sourceId: string | null; citations: unknown; createdAt: number; updatedAt: number };
export type PackArtifact = { id: string; type: string; title: string; content: string; createdAt: number };
export type PackMessage = { role: string; content: string; citations: unknown; createdAt: number };
export type PackSession = { id: string; title: string; createdAt: number; updatedAt: number; messages: PackMessage[] };
export type Pack = {
  format: string;
  version: number;
  exportedAt: string;
  notebook: { title: string; emoji: string; narrationInstructions: string; narrationReplacements: string; liveLearn?: boolean };
  sources: PackSource[];
  notes: PackNote[];
  artifacts: PackArtifact[];
  sessions: PackSession[];
};

/** A notebook export in the app's own format; importing it is the quickest way to seed one. */
export function newPack(title: string, emoji: string): Pack {
  return {
    format: "infiniaibook-notebook",
    version: 1,
    exportedAt: new Date(0).toISOString(),
    notebook: { title, emoji, narrationInstructions: "", narrationReplacements: "[]" },
    sources: [],
    notes: [],
    artifacts: [],
    sessions: [],
  };
}

export async function packZip(pack: Pack): Promise<Buffer> {
  const zip = new JSZip();
  zip.file("manifest.json", JSON.stringify(pack));
  return zip.generateAsync({ type: "nodebuffer" });
}

/** Imports a pack through the real route and returns the new notebook's id. */
export async function importPack(base: string, pack: Pack): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(await packZip(pack))], { type: "application/zip" }), "notebook.zip");
  const res = await fetch(`${base}/api/notebooks/import`, { method: "POST", body: form });
  if (res.status !== 201) throw new Error(`Import failed: ${res.status} ${await res.text()}`);
  return ((await res.json()) as { id: string }).id;
}

export async function api<T>(base: string, method: string, route: string, body?: unknown): Promise<T> {
  const res = await fetch(`${base}${route}`, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${route} -> ${res.status} ${text.slice(0, 300)}`);
  // Long generations send blank keep-alive lines before the JSON.
  return JSON.parse(text.trim().split(/\r?\n/).filter(Boolean).pop() ?? "null") as T;
}
