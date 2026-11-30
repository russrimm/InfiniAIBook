#!/usr/bin/env node
/**
 * npm run doctor
 *
 * Checks that this computer can run InfiniAIBook and says exactly how to fix
 * what it cannot. It uses only what comes with Node.js, so it works before
 * `npm install` has succeeded, which is when it is needed most.
 *
 * It never prints a secret: settings are reported by name, and an endpoint by
 * host name only.
 *
 *   npm run doctor                  all checks
 *   npm run doctor -- --quick       skip the checks that use the network
 *   npm run doctor -- --port 3100   the port you start the app on (default 3000)
 *   npm run doctor -- --json        machine-readable output
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The providers that need no key because they run on this computer. */
export const LOCAL_PROVIDERS = ["ollama", "lmstudio", "llamacpp"];
/** Provider name to the variable that holds its key. Kept in step with src/lib/providers.ts by tests/doctor.test.ts. */
export const PROVIDER_KEYS = {
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  gemini: "GEMINI_API_KEY",
  groq: "GROQ_API_KEY",
  mistral: "MISTRAL_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
  xai: "XAI_API_KEY",
  perplexity: "PERPLEXITY_API_KEY",
  together: "TOGETHER_API_KEY",
};

const PUBLIC_REGISTRY = "https://registry.npmjs.org/";

/** @typedef {{ level: "ok" | "warn" | "fail" | "info", title: string, detail?: string, fix?: string }} Result */

/** @returns {Result} */
const result = (level, title, detail, fix) => ({ level, title, ...(detail ? { detail } : {}), ...(fix ? { fix } : {}) });

// ---------------------------------------------------------------------------
// Pure helpers, covered by tests/doctor.test.ts

/** True when `version` ("22.13.1") meets a ">=22.13" style range. Other ranges are treated as met. */
export function nodeSatisfies(version, range) {
  const m = /^\s*>=\s*(\d+)(?:\.(\d+))?(?:\.(\d+))?\s*$/.exec(range ?? "");
  if (!m) return true;
  const need = [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)];
  const have = String(version).split(".").map((p) => Number(p) || 0);
  for (let i = 0; i < 3; i++) {
    if ((have[i] ?? 0) > need[i]) return true;
    if ((have[i] ?? 0) < need[i]) return false;
  }
  return true;
}

/**
 * Reads a dotenv file the way the app's loader does, keeping only what the
 * doctor needs: which names are set to something, and what looks wrong with the
 * file. Values are returned so callers can look at a host name, never to print.
 * @param {string | Buffer} raw
 */
export function parseEnvFile(raw) {
  const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw), "utf8");
  const problems = [];
  if (buf.length >= 2 && ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff))) {
    problems.push("utf16");
    return { values: new Map(), duplicates: [], problems };
  }
  let text = buf.toString("utf8");
  if (text.charCodeAt(0) === 0xfeff) {
    problems.push("bom");
    text = text.slice(1);
  }
  const values = new Map();
  const duplicates = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let value = m[2].trim();
    const quote = value[0] === '"' || value[0] === "'" ? value[0] : "";
    if (quote) {
      const end = value.indexOf(quote, 1);
      value = end > 0 ? value.slice(1, end) : value.slice(1);
    } else {
      value = value.replace(/\s+#.*$/, "").trim();
    }
    if (values.has(m[1])) duplicates.push(m[1]);
    values.set(m[1], value);
  }
  return { values, duplicates, problems };
}

/** The name of a model provider the settings point at, and what it needs. */
export function describeProvider(get) {
  const named = (get("AI_PROVIDER") ?? "").toLowerCase();
  const baseUrl = get("AI_BASE_URL");
  if (named && named !== "azure") {
    const known = named in PROVIDER_KEYS || LOCAL_PROVIDERS.includes(named);
    return { kind: "named", name: named, known, keyName: PROVIDER_KEYS[named], local: LOCAL_PROVIDERS.includes(named) };
  }
  if (baseUrl) return { kind: "custom", name: "an OpenAI-compatible server", known: true, keyName: "AI_API_KEY", local: /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])/i.test(baseUrl) };
  if (get("AZURE_OPENAI_ENDPOINT")) return { kind: "azure", name: "Azure OpenAI", known: true };
  return { kind: "none" };
}

/** Plain-language cause and fix for a failed HTTPS request made from Node. */
export function explainNetworkError(code, message, host) {
  const text = `${code ?? ""} ${message ?? ""}`;
  if (/UNABLE_TO_VERIFY_LEAF_SIGNATURE|SELF_SIGNED_CERT|UNABLE_TO_GET_ISSUER_CERT|CERT_HAS_EXPIRED|CERT_UNTRUSTED|ERR_TLS_CERT/i.test(text)) {
    return {
      cause: `Node does not trust the TLS certificate ${host} presents. A company network that inspects HTTPS traffic does this with its own certificate.`,
      fix: "Export your organization's root certificate as a PEM file and set NODE_EXTRA_CA_CERTS to its path, or on Node 22.15 or newer set NODE_OPTIONS=--use-system-ca so Node uses the Windows or macOS certificate store. Then open a new terminal.",
    };
  }
  if (/ERR_SSL|ECONNRESET|socket hang up|before secure TLS connection|EPROTO|handshake/i.test(text)) {
    return {
      cause: `The TLS handshake with ${host} was cut off, so a firewall or proxy is blocking direct HTTPS from Node (a browser or curl may still work because they use the system proxy).`,
      fix: "Use the registry your network provides: set it with `npm config set registry <url>`, or set the proxy with `npm config set https-proxy http://proxy:port`. If your network requires a certificate, see NODE_EXTRA_CA_CERTS above.",
    };
  }
  if (/ENOTFOUND|EAI_AGAIN/i.test(text)) {
    return { cause: `The name ${host} could not be looked up (DNS).`, fix: "Check the network connection and VPN. If your network needs a proxy, set `npm config set https-proxy http://proxy:port`." };
  }
  if (/ETIMEDOUT|timed out|timeout/i.test(text)) {
    return { cause: `${host} did not answer in time.`, fix: "Check the network connection and VPN, then run the doctor again. A proxy may be required: `npm config set https-proxy http://proxy:port`." };
  }
  if (/ECONNREFUSED/i.test(text)) {
    return { cause: `${host} refused the connection.`, fix: "Check the address, and whether a VPN or proxy is required." };
  }
  return { cause: `${host} could not be reached (${(code || message || "unknown error").toString().slice(0, 80)}).`, fix: "Check the network connection, then run the doctor again." };
}

/** Whether every `resolved` URL in a lockfile is on the public registry, and the first few that are not. */
export function lockfileHosts(lockText) {
  const bad = [];
  for (const m of lockText.matchAll(/"resolved":\s*"(https?:\/\/[^"]+)"/g)) {
    if (!m[1].startsWith(PUBLIC_REGISTRY)) bad.push(m[1]);
  }
  return { bad: bad.length, examples: [...new Set(bad.map((u) => new URL(u).host))].slice(0, 3) };
}

const NAME = /^(@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/;
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/** The exact versions a lockfile installs for the direct dependencies, skipping anything that is not a plain name and version. */
export function pinnedDependencies(pkg, lock) {
  const wanted = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  const out = [];
  for (const name of wanted) {
    const version = lock?.packages?.[`node_modules/${name}`]?.version;
    if (NAME.test(name) && typeof version === "string" && VERSION.test(version)) out.push({ name, version });
  }
  return out;
}

const SYMBOLS = { ok: "[ok]  ", warn: "[warn]", fail: "[FAIL]", info: "[info]" };
const COLORS = { ok: "32", warn: "33", fail: "31", info: "36" };

/** The report as text. `color` adds ANSI colors for a terminal. */
export function formatReport(results, header, color = false) {
  const paint = (level, s) => (color ? `\u001b[${COLORS[level]}m${s}\u001b[0m` : s);
  const lines = [header, ""];
  for (const r of results) {
    lines.push(`${paint(r.level, SYMBOLS[r.level])} ${r.title}`);
    if (r.detail) for (const l of r.detail.split("\n")) lines.push(`       ${l}`);
    if (r.fix) lines.push(`       Fix: ${r.fix}`);
  }
  const fails = results.filter((r) => r.level === "fail").length;
  const warns = results.filter((r) => r.level === "warn").length;
  lines.push("");
  lines.push(
    fails
      ? `${fails} ${fails === 1 ? "problem" : "problems"} to fix${warns ? `, ${warns} ${warns === 1 ? "warning" : "warnings"}` : ""}. Fix the [FAIL] lines first, then run npm run doctor again.`
      : warns
        ? `No problems, ${warns} ${warns === 1 ? "warning" : "warnings"}. Start it with npm run dev:watch, then open /status in the app for the full setup check.`
        : "No problems found. Start it with npm run dev:watch, then open /status in the app for the full setup check."
  );
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Checks

const run = (file, args, options = {}) =>
  new Promise((resolve) => {
    // On Windows the npm and az launchers are .cmd files, which only cmd.exe can start.
    // Every argument passed here is a fixed word or a validated name and version, so nothing needs escaping.
    const viaCmd = process.platform === "win32" && /^(npm|az|npx)$/i.test(file);
    const [command, commandArgs] = viaCmd ? [process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", [file, ...args].join(" ")]] : [file, args];
    execFile(command, commandArgs, { timeout: 30_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024, ...options }, (error, stdout, stderr) => {
      resolve({
        ok: !error,
        stdout: String(stdout ?? ""),
        stderr: String(stderr ?? ""),
        missing: error?.code === "ENOENT" || /is not recognized|command not found|was not found/i.test(String(stderr ?? "")),
      });
    });
  });

export function checkNode(pkg, version = process.versions.node) {
  const need = pkg.engines?.node ?? ">=22.13";
  return nodeSatisfies(version, need)
    ? result("ok", `Node.js ${version}`, `InfiniAIBook needs ${need}.`)
    : result("fail", `Node.js ${version} is too old`, `InfiniAIBook needs ${need} (the database uses the built-in node:sqlite).`, "Install the current LTS from https://nodejs.org, then open a new terminal and run this again.");
}

export function checkInstall(root, pkg) {
  const nextDir = path.join(root, "node_modules", "next", "package.json");
  if (!fs.existsSync(path.join(root, "node_modules"))) {
    return result("fail", "Dependencies are not installed", "There is no node_modules folder here.", "Run `npm install`. If it fails with an E404 or a certificate error, the registry check below says why.");
  }
  try {
    const installed = JSON.parse(fs.readFileSync(nextDir, "utf8")).version;
    const wanted = pkg.dependencies?.next;
    if (wanted && /^\d/.test(wanted) && installed !== wanted) {
      return result("warn", `next ${installed} is installed, but ${wanted} is required`, undefined, "Run `npm install` to match package.json.");
    }
    return result("ok", `Dependencies are installed (next ${installed})`);
  } catch {
    return result("fail", "Dependencies look incomplete", "node_modules has no next package.", "Delete the node_modules folder and run `npm install` again.");
  }
}

/** @param {string} root @param {Record<string, string | undefined>} [env] */
export function checkEnv(root, env = process.env) {
  const out = [];
  const files = [".env", ".env.local"].map((f) => path.join(root, f)).filter((f) => fs.existsSync(f));
  const merged = new Map();
  for (const file of files) {
    const parsed = parseEnvFile(fs.readFileSync(file));
    const name = path.basename(file);
    if (parsed.problems.includes("utf16")) {
      out.push(result("fail", `${name} is saved as UTF-16`, "Windows PowerShell's > redirect and some editors do this; the app then sees no settings at all.", `Open ${name} in an editor and save it as UTF-8, or recreate it with: copy .env.example ${name}`));
      continue;
    }
    if (parsed.problems.includes("bom")) {
      out.push(result("warn", `${name} starts with a byte-order mark`, "The first setting in the file can be ignored because of it.", `Save ${name} as UTF-8 without BOM (in Notepad choose "UTF-8", not "UTF-8 with BOM").`));
    }
    if (parsed.duplicates.length) {
      out.push(result("warn", `${name} sets ${[...new Set(parsed.duplicates)].join(", ")} more than once`, "The last one wins.", "Remove the extra lines."));
    }
    for (const [k, v] of parsed.values) merged.set(k, v);
  }

  if (!fs.existsSync(path.join(root, ".env.local"))) {
    const txt = [".env.local.txt", ".env.local.off"].find((f) => fs.existsSync(path.join(root, f)));
    out.unshift(
      result(
        "fail",
        ".env.local not found",
        txt ? `${txt} exists, but the app only reads .env.local (Windows can hide the real extension).` : "Your endpoint and deployment names have not been set.",
        txt ? `Rename ${txt} to .env.local (turn on "File name extensions" in Explorer to see it).` : `Copy the template: ${process.platform === "win32" ? "copy" : "cp"} .env.example .env.local, then fill in your endpoint (docs/install-guide.md, step 6).`
      )
    );
  }

  const get = (k) => {
    const v = (env[k] ?? "").trim() || (merged.get(k) ?? "").trim();
    return v || undefined;
  };
  const placeholder = (v) => /YOUR[-_]|<your|changeme|example\.com$/i.test(v ?? "");
  const provider = describeProvider(get);

  if (provider.kind === "none") {
    out.push(result("fail", "No model provider is set up", "None of AZURE_OPENAI_ENDPOINT, AI_PROVIDER or AI_BASE_URL is set.", "Set AZURE_OPENAI_ENDPOINT and AZURE_OPENAI_DEPLOYMENT (Azure), or AI_PROVIDER plus its key (openai, gemini, groq, ollama and others) in .env.local, then restart the app."));
  } else if (provider.kind === "azure") {
    const endpoint = get("AZURE_OPENAI_ENDPOINT");
    let host = "";
    let pathOk = true;
    try {
      const u = new URL(endpoint);
      host = u.host;
      pathOk = (u.pathname === "/" || u.pathname === "") && !u.search;
      if (u.protocol !== "https:") throw new Error("not https");
    } catch {
      out.push(result("fail", "AZURE_OPENAI_ENDPOINT is not a valid https address", undefined, "Use the resource URL from the Azure portal, like https://NAME.openai.azure.com"));
    }
    if (placeholder(endpoint)) {
      out.push(result("fail", "AZURE_OPENAI_ENDPOINT is still the placeholder from .env.example", undefined, "Replace it with your own resource URL from the Azure portal."));
    } else if (host && !pathOk) {
      out.push(result("warn", "AZURE_OPENAI_ENDPOINT has a path or query in it", `Host ${host}. The setting should be only the resource URL.`, "Use https://NAME.openai.azure.com with nothing after it."));
    } else if (host) {
      out.push(result("ok", `Azure OpenAI endpoint ${host}`));
    }
    if (!get("AZURE_OPENAI_DEPLOYMENT")) {
      out.push(result("fail", "AZURE_OPENAI_DEPLOYMENT is not set", "Azure needs the name of your chat deployment.", "Set it to the deployment name shown in Azure AI Foundry (not the model name), then restart."));
    } else if (placeholder(get("AZURE_OPENAI_DEPLOYMENT"))) {
      out.push(result("fail", "AZURE_OPENAI_DEPLOYMENT is still a placeholder"));
    } else {
      out.push(result("ok", "Chat deployment name is set"));
    }
    out.push(get("AZURE_OPENAI_API_KEY") ? result("ok", "Signing in with an API key (value hidden)") : result("info", "No API key: signing in with Microsoft Entra (az login)"));
  } else {
    if (!provider.known) {
      out.push(result("fail", `AI_PROVIDER "${provider.name}" is not a known provider`, `Known: ${[...Object.keys(PROVIDER_KEYS), ...LOCAL_PROVIDERS, "azure"].join(", ")}.`, "Fix the name in .env.local, then restart."));
    } else if (!provider.local && provider.keyName && !(get(provider.keyName) || get("AI_API_KEY"))) {
      out.push(result("fail", `${provider.keyName} is not set`, `Using ${provider.name} needs a key.`, `Add ${provider.keyName}=... to .env.local, then restart.`));
    } else {
      out.push(result("ok", `Model provider: ${provider.name}${provider.local ? " (runs on this computer)" : ""}`));
    }
  }
  return out;
}

/** @param {string} root @param {Record<string, string | undefined>} [env] */
export function checkData(root, env = process.env) {
  const dir = env.DATA_DIR?.trim() || path.join(root, ".data");
  // Look without writing: the data folder is where a person's notebooks live, so a health check leaves it alone.
  const probe = fs.existsSync(dir) ? dir : path.dirname(dir);
  try {
    fs.accessSync(probe, fs.constants.W_OK);
  } catch (e) {
    return result("fail", "The data folder cannot be written to", `${dir}: ${e?.code ?? e?.message}`, "Give your account write access to the folder, or set DATA_DIR to another folder, then restart.");
  }
  const where = fs.existsSync(dir) ? dir : `${dir} (created when the app first starts)`;
  try {
    const stats = fs.statfsSync(probe);
    const free = Number(stats.bavail) * Number(stats.bsize);
    const gb = (free / 1024 ** 3).toFixed(1);
    if (free < 200 * 1024 ** 2) return result("fail", `Only ${gb} GB free for the data folder`, where, "Free up disk space or point DATA_DIR at a bigger drive.");
    if (free < 2 * 1024 ** 3) return result("warn", `${gb} GB free for the data folder`, `${where}. Video renders need working room.`, "Free up some space when you can.");
    return result("ok", `Data folder can be written to, ${gb} GB free`, where);
  } catch {
    return result("ok", "Data folder can be written to", where);
  }
}

const getHealth = (port) =>
  new Promise((resolve) => {
    const req = http.get({ host: "127.0.0.1", port, path: "/api/health", timeout: 2500 }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve(res.statusCode === 200 && /"status"\s*:\s*"ok"/.test(body)));
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(false));
  });

export async function checkPort(port) {
  const free = await new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", (e) => resolve(e?.code === "EADDRINUSE" ? false : null));
    server.once("listening", () => server.close(() => resolve(true)));
    server.listen(port, "127.0.0.1");
  });
  if (free === true) return result("ok", `Port ${port} is free`);
  if (free === null) return result("warn", `Port ${port} could not be tested`);
  if (await getHealth(port)) {
    return result("info", `InfiniAIBook is already running on port ${port}`, "Its /api/health answers, so you can open it at http://127.0.0.1:" + port);
  }
  return result("fail", `Port ${port} is in use by another program`, "Something else is listening there, and it is not InfiniAIBook.", `Start on another port: npm run dev -- -p ${port + 1}. To find the program: ${process.platform === "win32" ? `netstat -ano | findstr :${port}` : `lsof -i :${port}`}.`);
}

/** @param {Record<string, string | undefined>} [env] */
export async function checkPython(env = process.env) {
  const py = env.PYTHON_BIN?.trim() || "python";
  const script = "import sys; print(sys.version.split()[0]); import numpy, PIL, imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())";
  const r = await run(py, ["-c", script]);
  const [version, exe] = r.stdout.split(/\r?\n/).map((l) => l.trim());
  if (r.ok && exe) {
    const ff = await run(exe, ["-version"], { timeout: 10_000 });
    return result(ff.ok ? "ok" : "warn", `Python ${version} with numpy, Pillow and imageio-ffmpeg${ff.ok ? ", ffmpeg runs" : ", but ffmpeg did not start"}`, undefined, ff.ok ? undefined : "Reinstall: python -m pip install --require-hashes -r scripts/requirements-render.txt");
  }
  if (r.missing) {
    return result("info", `Python was not found ("${py}")`, "Only the whiteboard, motion and training video renderers need it. Everything else works without.", "Optional: install Python 3.10 or newer. If it is not called python here, set PYTHON_BIN in .env.local to its full path.");
  }
  const missing = /No module named '([\w.]+)'/.exec(r.stderr)?.[1];
  return result("warn", missing ? `Python ${version || ""} is missing the package "${missing}"`.replace("  ", " ") : "Python did not run the renderer check", "Only the video renderers need these packages.", "Install them: python -m pip install --require-hashes -r scripts/requirements-render.txt (docs/rendering-dependencies.md)");
}

export async function checkAzureLogin(usesEntra = false) {
  if (!usesEntra) return null;
  const az = await run("az", ["account", "show", "-o", "json"]);
  if (az.missing) {
    return result("fail", "The Azure CLI (az) is not installed", "No API key is set, so the app signs in with Microsoft Entra through the Azure CLI.", "Install it from https://learn.microsoft.com/cli/azure/install-azure-cli, then run `az login`. Or set AZURE_OPENAI_API_KEY in .env.local to use a key instead.");
  }
  if (!az.ok) {
    return result("fail", "Not signed in to Azure", "No API key is set, so the app signs in with Microsoft Entra through the Azure CLI.", "Run `az login`. In a browser-less shell use `az login --use-device-code`. Or set AZURE_OPENAI_API_KEY in .env.local.");
  }
  let who = "";
  try {
    const j = JSON.parse(az.stdout);
    who = ` as ${j.user?.name ?? "an account"} (subscription ${j.name ?? "unknown"})`;
  } catch {
    // The text is only for display.
  }
  // Ask for a token and look only at when it expires, so no token is ever printed.
  const token = await run("az", ["account", "get-access-token", "--resource", "https://cognitiveservices.azure.com", "--query", "expiresOn", "-o", "tsv"]);
  if (!token.ok) {
    return result("fail", `Signed in to Azure${who}, but a token for Azure OpenAI could not be fetched`, token.stderr.split(/\r?\n/).find((l) => l.trim())?.slice(0, 200), "Run `az login` again (your session may have expired or need multi-factor sign-in). With several tenants, set AZURE_TENANT_ID in .env.local.");
  }
  return result("ok", `Signed in to Azure${who}, and a token for Azure OpenAI was issued`);
}

function request(url, timeout = 8000) {
  return new Promise((resolve) => {
    const mod = url.startsWith("https:") ? https : http;
    const req = mod.get(url, { timeout, headers: { accept: "application/json", "user-agent": "infiniaibook-doctor" } }, (res) => {
      res.resume();
      res.on("end", () => resolve({ status: res.statusCode }));
    });
    req.on("timeout", () => req.destroy(Object.assign(new Error("timed out"), { code: "ETIMEDOUT" })));
    req.on("error", (e) => resolve({ error: e }));
  });
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    })
  );
  return out;
}

export async function checkRegistry(root, pkg) {
  const out = [];
  let lock = null;
  let lockText = "";
  try {
    lockText = fs.readFileSync(path.join(root, "package-lock.json"), "utf8");
    lock = JSON.parse(lockText);
  } catch {
    // The checks below simply have less to say without a lockfile.
  }

  if (lockText) {
    const { bad, examples } = lockfileHosts(lockText);
    out.push(
      bad
        ? result("fail", `package-lock.json resolves ${bad} packages from ${examples.join(", ")}`, "CI rejects a lockfile that points anywhere but https://registry.npmjs.org/.", "Set `replace-registry-host=npmjs` in your .npmrc, then regenerate only the changed entries; do not commit a lockfile written by a mirror (see CONTRIBUTING.md).")
        : result("ok", "package-lock.json resolves every package from registry.npmjs.org")
    );
  }

  const configured = (await run("npm", ["config", "get", "registry"], { timeout: 15_000 })).stdout.trim() || PUBLIC_REGISTRY;
  const registry = configured.endsWith("/") ? configured : `${configured}/`;
  const host = new URL(registry).host;
  const isPublic = registry === PUBLIC_REGISTRY;

  const first = await request(registry);
  let reachable = false;
  if (first.error) {
    const why = explainNetworkError(first.error.code, first.error.message, host);
    out.push(result("fail", `Node cannot reach your npm registry (${host})`, why.cause, why.fix));
  } else {
    reachable = true;
    out.push(result("ok", `npm registry ${host} answers${isPublic ? "" : " (a mirror)"}`));
  }

  if (!isPublic) {
    const pub = await request(`${PUBLIC_REGISTRY}-/ping`);
    if (pub.error) {
      const why = explainNetworkError(pub.error.code, pub.error.message, "registry.npmjs.org");
      out.push(result("info", "Node cannot reach registry.npmjs.org directly", `${why.cause}\nThis is normal when a network forces a mirror: installs go through ${host} instead. CI always installs from the public registry, so the lockfile must keep its npmjs.org addresses.`));
    }
  }

  if (reachable && lock) {
    const pinned = pinnedDependencies(pkg, lock);
    const missing = (
      await mapLimit(pinned, 6, async ({ name, version }) => {
        const r = await run("npm", ["view", `${name}@${version}`, "version", "--fetch-retries=0", "--fetch-timeout=15000"], { timeout: 25_000 });
        return r.ok && r.stdout.trim() ? null : `${name}@${version}`;
      })
    ).filter(Boolean);
    if (missing.length) {
      out.push(
        result(
          "warn",
          `${missing.length} of ${pinned.length} pinned packages are not on ${host}`,
          `${missing.slice(0, 8).join(", ")}${missing.length > 8 ? ", …" : ""}\nA mirror can lag behind the public registry, so a plain \`npm ci\` fails here. CI installs from the public registry and is the check for the exact lockfile.`,
          `Install around it without touching the lockfile: npm install --no-save --ignore-scripts, then npm install --no-save --ignore-scripts <name>@<a version your registry has>. Do not commit package.json or package-lock.json changes made this way.`
        )
      );
    } else {
      out.push(result("ok", `All ${pinned.length} pinned packages are available from ${host}`));
    }
  }
  return out;
}

// ---------------------------------------------------------------------------

/** The settings in .env and .env.local as the app's loader sees them, before real environment variables, which win. */
export function loadEnvFiles(root) {
  const values = {};
  for (const f of [".env", ".env.local"]) {
    try {
      for (const [k, v] of parseEnvFile(fs.readFileSync(path.join(root, f))).values) values[k] = v;
    } catch {
      // A missing or unreadable file is reported by checkEnv.
    }
  }
  return values;
}

/** @param {{ root: string, port?: number, quick?: boolean, env?: Record<string, string | undefined> }} options */
export async function runDoctor({ root, port = 3000, quick = false, env = process.env }) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const effective = { ...loadEnvFiles(root), ...env };
  const results = [];
  results.push(checkNode(pkg));
  results.push(checkInstall(root, pkg));
  results.push(...checkEnv(root, env));
  results.push(checkData(root, effective));
  results.push(await checkPort(port));
  results.push(await checkPython(effective));

  const provider = describeProvider((k) => (effective[k] ?? "").trim() || undefined);
  if (provider.kind === "azure") {
    const azure = await checkAzureLogin(!(effective.AZURE_OPENAI_API_KEY ?? "").trim());
    if (azure) results.push(azure);
  }

  if (!quick) results.push(...(await checkRegistry(root, pkg)));
  return results;
}

function parseArgs(argv) {
  const args = { port: 3000, quick: false, json: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--quick") args.quick = true;
    else if (a === "--json") args.json = true;
    else if (a === "--help" || a === "-h") args.help = true;
    else if (a === "--port" || a === "-p") args.port = Number(argv[++i]);
    else if (a.startsWith("--port=")) args.port = Number(a.slice(7));
  }
  if (!Number.isInteger(args.port) || args.port < 1 || args.port > 65535) args.port = 3000;
  return args;
}

const HELP = `Usage: npm run doctor [-- options]

Checks that this computer can run InfiniAIBook and says how to fix what it cannot.

  --quick       skip the checks that use the network (npm registry, pinned packages)
  --port <n>    the port you start the app on (default 3000)
  --json        print the results as JSON
  --help        show this help

It never prints a key, token or password.`;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(HELP);
    return 0;
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const results = await runDoctor({ root, port: args.port, quick: args.quick });
  if (args.json) {
    console.log(JSON.stringify({ results, problems: results.filter((r) => r.level === "fail").length }, null, 2));
  } else {
    const platform = process.platform === "win32" ? "Windows" : process.platform === "darwin" ? "macOS" : "Linux";
    const header = `InfiniAIBook doctor  (Node ${process.versions.node}, ${platform} ${os.arch()})`;
    console.log(formatReport(results, header, Boolean(process.stdout.isTTY) && !process.env.NO_COLOR));
  }
  return results.some((r) => r.level === "fail") ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    (e) => {
      console.error(`The doctor itself failed: ${e?.message ?? e}`);
      process.exit(2);
    }
  );
}
