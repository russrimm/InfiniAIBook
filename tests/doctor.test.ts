import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PROVIDER_PRESETS } from "@/lib/providers";
import {
  LOCAL_PROVIDERS,
  PROVIDER_KEYS,
  checkData,
  checkEnv,
  checkInstall,
  checkNode,
  describeProvider,
  explainNetworkError,
  formatReport,
  lockfileHosts,
  loadEnvFiles,
  nodeSatisfies,
  parseEnvFile,
  pinnedDependencies,
  runDoctor,
} from "../scripts/doctor.mjs";

function project(files: Record<string, string | Buffer>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "doctor-"));
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), content);
  }
  return root;
}

const titles = (r: { title: string }[]) => r.map((x) => x.title);
const levelOf = (r: { level: string; title: string }[], part: string) => r.find((x) => x.title.includes(part))?.level;

describe("the provider list", () => {
  it("matches the providers the app knows, so a new one cannot be forgotten", () => {
    const app = Object.keys(PROVIDER_PRESETS).sort();
    const doctor = [...Object.keys(PROVIDER_KEYS), ...LOCAL_PROVIDERS].sort();
    expect(doctor).toEqual(app);
    for (const [name, key] of Object.entries(PROVIDER_KEYS)) expect(PROVIDER_PRESETS[name].keyEnv).toBe(key);
    for (const name of LOCAL_PROVIDERS) expect(PROVIDER_PRESETS[name].local).toBe(true);
  });
});

describe("nodeSatisfies", () => {
  it("compares against a >= range", () => {
    expect(nodeSatisfies("22.13.0", ">=22.13")).toBe(true);
    expect(nodeSatisfies("22.12.9", ">=22.13")).toBe(false);
    expect(nodeSatisfies("24.1.0", ">=22.13")).toBe(true);
    expect(nodeSatisfies("20.19.0", ">=22.13")).toBe(false);
    expect(nodeSatisfies("26.0.0", "^22")).toBe(true);
  });
  it("explains an old Node with the way out", () => {
    const r = checkNode({ engines: { node: ">=22.13" } }, "20.11.0");
    expect(r.level).toBe("fail");
    expect(r.fix).toContain("nodejs.org");
    expect(checkNode({ engines: { node: ">=22.13" } }, "22.14.0").level).toBe("ok");
  });
});

describe("parseEnvFile", () => {
  it("reads names and values the way dotenv does", () => {
    const p = parseEnvFile(
      ['# comment', "A=1", 'B="two words"', "C='single'", "export D=4", "E=  spaced  # trailing", "F=", "bad line", "A=again"].join("\r\n")
    );
    expect(Object.fromEntries(p.values)).toEqual({ A: "again", B: "two words", C: "single", D: "4", E: "spaced", F: "" });
    expect(p.duplicates).toEqual(["A"]);
    expect(p.problems).toEqual([]);
  });

  it("notices a byte-order mark and a UTF-16 file, which Windows tools create", () => {
    const bom = parseEnvFile(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("AZURE_OPENAI_ENDPOINT=https://x.openai.azure.com\n")]));
    expect(bom.problems).toEqual(["bom"]);
    expect(bom.values.get("AZURE_OPENAI_ENDPOINT")).toBe("https://x.openai.azure.com");
    const utf16 = parseEnvFile(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("A=1\n", "utf16le")]));
    expect(utf16.problems).toEqual(["utf16"]);
    expect(utf16.values.size).toBe(0);
  });
});

describe("describeProvider", () => {
  const from = (o: Record<string, string>) => describeProvider((k: string) => o[k]);
  it("tells Azure, a named provider, a custom server and nothing apart", () => {
    expect(from({ AZURE_OPENAI_ENDPOINT: "https://a.openai.azure.com" }).kind).toBe("azure");
    expect(from({ AI_PROVIDER: "gemini" })).toMatchObject({ kind: "named", known: true, keyName: "GEMINI_API_KEY", local: false });
    expect(from({ AI_PROVIDER: "ollama" })).toMatchObject({ kind: "named", local: true });
    expect(from({ AI_PROVIDER: "nope" })).toMatchObject({ kind: "named", known: false });
    expect(from({ AI_BASE_URL: "http://localhost:11434/v1" })).toMatchObject({ kind: "custom", local: true });
    expect(from({ AI_BASE_URL: "https://api.example.com/v1" })).toMatchObject({ kind: "custom", local: false });
    expect(from({}).kind).toBe("none");
  });
});

describe("checkEnv", () => {
  it("fails on a missing .env.local, and says what a hidden .txt extension means", () => {
    const root = project({ ".env.example": "AZURE_OPENAI_ENDPOINT=https://YOUR-RESOURCE.openai.azure.com\n" });
    const r = checkEnv(root, {});
    expect(r[0]).toMatchObject({ level: "fail", title: ".env.local not found" });
    expect(r[0].fix).toMatch(/copy|cp/);

    const hidden = project({ ".env.local.txt": "A=1\n" });
    expect(checkEnv(hidden, {})[0].detail).toContain(".env.local.txt exists");
    expect(checkEnv(hidden, {})[0].fix).toContain("Rename .env.local.txt");
  });

  it("catches the placeholder left over from .env.example", () => {
    const root = project({ ".env.local": "AZURE_OPENAI_ENDPOINT=https://YOUR-RESOURCE.openai.azure.com\nAZURE_OPENAI_DEPLOYMENT=gpt-5-mini\n" });
    const r = checkEnv(root, {});
    expect(levelOf(r, "still the placeholder")).toBe("fail");
  });

  it("accepts a good Azure setup and says it signs in with Entra when there is no key", () => {
    const root = project({ ".env.local": "AZURE_OPENAI_ENDPOINT=https://my-res.openai.azure.com\nAZURE_OPENAI_DEPLOYMENT=gpt-5-mini\n" });
    const r = checkEnv(root, {});
    expect(titles(r)).toContain("Azure OpenAI endpoint my-res.openai.azure.com");
    expect(levelOf(r, "Chat deployment")).toBe("ok");
    expect(levelOf(r, "Microsoft Entra")).toBe("info");
    expect(r.some((x) => x.level === "fail")).toBe(false);
  });

  it("warns when the Azure endpoint carries a path, and fails on a missing deployment", () => {
    const root = project({ ".env.local": "AZURE_OPENAI_ENDPOINT=https://my-res.openai.azure.com/openai/deployments/gpt\n" });
    const r = checkEnv(root, {});
    expect(levelOf(r, "has a path or query")).toBe("warn");
    expect(levelOf(r, "AZURE_OPENAI_DEPLOYMENT is not set")).toBe("fail");
  });

  it("checks that a named provider has its key, but not a local one", () => {
    expect(levelOf(checkEnv(project({ ".env.local": "AI_PROVIDER=gemini\n" }), {}), "GEMINI_API_KEY is not set")).toBe("fail");
    expect(levelOf(checkEnv(project({ ".env.local": "AI_PROVIDER=gemini\nGEMINI_API_KEY=abc\n" }), {}), "Model provider: gemini")).toBe("ok");
    expect(levelOf(checkEnv(project({ ".env.local": "AI_PROVIDER=ollama\n" }), {}), "runs on this computer")).toBe("ok");
    expect(levelOf(checkEnv(project({ ".env.local": "AI_PROVIDER=gemni\n" }), {}), "not a known provider")).toBe("fail");
  });

  it("flags a UTF-16 file, a BOM and a repeated setting", () => {
    const utf16 = project({ ".env.local": Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("A=1\n", "utf16le")]) });
    expect(levelOf(checkEnv(utf16, {}), "saved as UTF-16")).toBe("fail");
    const bom = project({ ".env.local": Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("AI_PROVIDER=ollama\nAI_PROVIDER=ollama\n")]) });
    const r = checkEnv(bom, {});
    expect(levelOf(r, "byte-order mark")).toBe("warn");
    expect(levelOf(r, "more than once")).toBe("warn");
  });

  it("lets a real environment variable stand in for the file", () => {
    const root = project({ ".env.local": "" });
    expect(levelOf(checkEnv(root, { AI_PROVIDER: "ollama" }), "Model provider: ollama")).toBe("ok");
  });

  it("never puts a value in the output", () => {
    const secret = "sk-very-secret-value-123456";
    const root = project({
      ".env.local": `AI_PROVIDER=openai\nOPENAI_API_KEY=${secret}\nAZURE_OPENAI_API_KEY=${secret}\nAZURE_SPEECH_KEY=${secret}\n`,
    });
    expect(JSON.stringify(checkEnv(root, {}))).not.toContain(secret);
    expect(JSON.stringify(loadEnvFiles(root))).toContain(secret); // read, never printed
  });
});

describe("checkInstall and checkData", () => {
  it("fails when node_modules is missing, and passes when next is there", () => {
    const pkg = { dependencies: { next: "16.4.6" } };
    expect(checkInstall(project({ "package.json": "{}" }), pkg)).toMatchObject({ level: "fail", title: "Dependencies are not installed" });
    const ok = project({ "package.json": "{}", "node_modules/next/package.json": JSON.stringify({ version: "16.4.6" }) });
    expect(checkInstall(ok, pkg).level).toBe("ok");
    const old = project({ "package.json": "{}", "node_modules/next/package.json": JSON.stringify({ version: "16.0.0" }) });
    expect(checkInstall(old, pkg).level).toBe("warn");
  });

  it("looks at the data folder without writing to it", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "doctor-data-"));
    fs.writeFileSync(path.join(dir, "keep.txt"), "mine");
    const before = fs.readdirSync(dir);
    expect(checkData("/unused", { DATA_DIR: dir }).level).toMatch(/ok|warn/);
    expect(fs.readdirSync(dir)).toEqual(before);

    const missing = path.join(dir, "not-yet");
    const r = checkData("/unused", { DATA_DIR: missing });
    expect(r.detail).toContain("created when the app first starts");
    expect(fs.existsSync(missing)).toBe(false);
  });
});

describe("explainNetworkError", () => {
  it("names the corporate certificate problem and how to trust it", () => {
    for (const code of ["UNABLE_TO_VERIFY_LEAF_SIGNATURE", "SELF_SIGNED_CERT_IN_CHAIN"]) {
      const e = explainNetworkError(code, "x", "registry.npmjs.org");
      expect(e.cause).toContain("does not trust");
      expect(e.fix).toContain("NODE_EXTRA_CA_CERTS");
      expect(e.fix).toContain("--use-system-ca");
    }
  });
  it("names a cut-off TLS handshake as a blocking proxy or firewall", () => {
    const e = explainNetworkError("ECONNRESET", "Client network socket disconnected before secure TLS connection was established", "registry.npmjs.org");
    expect(e.cause).toContain("handshake");
    expect(e.cause).toContain("registry.npmjs.org");
    expect(e.fix).toContain("https-proxy");
  });
  it("names DNS, timeouts and refusals", () => {
    expect(explainNetworkError("ENOTFOUND", "", "r.example").cause).toContain("DNS");
    expect(explainNetworkError("ETIMEDOUT", "", "r.example").cause).toContain("did not answer in time");
    expect(explainNetworkError("ECONNREFUSED", "", "r.example").cause).toContain("refused");
    expect(explainNetworkError("WEIRD", "", "r.example").cause).toContain("WEIRD");
  });
});

describe("lockfile checks", () => {
  it("finds addresses outside the public registry", () => {
    const text = JSON.stringify({
      packages: {
        a: { resolved: "https://registry.npmjs.org/a/-/a-1.0.0.tgz" },
        b: { resolved: "https://pkgs.visualstudio.com/x/_packaging/feed/npm/registry/b/-/b-1.0.0.tgz" },
        c: { resolved: "https://pkgs.visualstudio.com/x/_packaging/feed/npm/registry/c/-/c-1.0.0.tgz" },
      },
    });
    expect(lockfileHosts(text)).toEqual({ bad: 2, examples: ["pkgs.visualstudio.com"] });
    expect(lockfileHosts(JSON.stringify({ packages: { a: { resolved: "https://registry.npmjs.org/a/-/a-1.tgz" } } })).bad).toBe(0);
  });

  it("lists the exact pinned versions of direct dependencies and skips anything odd", () => {
    const lock = {
      packages: {
        "node_modules/next": { version: "16.4.6" },
        "node_modules/@scope/pkg": { version: "1.2.3-beta.1" },
        "node_modules/weird": { version: "file:../weird" },
      },
    };
    const pkg = { dependencies: { next: "16.4.6", weird: "x" }, devDependencies: { "@scope/pkg": "^1", missing: "1", "bad name; rm": "1" } };
    expect(pinnedDependencies(pkg, lock)).toEqual([
      { name: "next", version: "16.4.6" },
      { name: "@scope/pkg", version: "1.2.3-beta.1" },
    ]);
  });
});

describe("the report", () => {
  const results = [
    { level: "ok", title: "Node.js 22.14.0", detail: "InfiniAIBook needs >=22.13." },
    { level: "warn", title: "Slow disk" },
    { level: "fail", title: "Port 3000 is in use by another program", detail: "Something else is listening there.", fix: "Start on another port: npm run dev -- -p 3001." },
  ];
  it("lists each line with its fix and ends with what to do next", () => {
    const text = formatReport(results, "Header");
    expect(text).toContain("[ok]   Node.js 22.14.0");
    expect(text).toContain("[FAIL] Port 3000 is in use by another program");
    expect(text).toContain("Fix: Start on another port");
    expect(text).toContain("1 problem to fix, 1 warning.");
    expect(text).not.toMatch(/\u001b/);
    expect(formatReport(results.slice(0, 1), "Header")).toContain("No problems found.");
    expect(formatReport(results, "Header", true)).toMatch(/\u001b\[31m\[FAIL\]/);
  });
});

describe("the whole run", () => {
  it("runs quickly offline against a project with a good setup, and keeps secrets out of the output", async () => {
    const secret = "never-print-this-key-987654";
    const root = project({
      "package.json": JSON.stringify({ name: "x", engines: { node: ">=22.13" }, dependencies: { next: "1.0.0" } }),
      "node_modules/next/package.json": JSON.stringify({ version: "1.0.0" }),
      ".env.local": `AI_PROVIDER=gemini\nGEMINI_API_KEY=${secret}\n`,
    });
    const data = fs.mkdtempSync(path.join(os.tmpdir(), "doctor-run-"));
    const results = await runDoctor({ root, quick: true, port: 3999, env: { DATA_DIR: data, PYTHON_BIN: "definitely-not-python-xyz" } });
    expect(JSON.stringify(results)).not.toContain(secret);
    expect(results.some((r: { level: string }) => r.level === "fail")).toBe(false);
    expect(levelOf(results, "Python was not found")).toBe("info");
    expect(titles(results)).toContain("Model provider: gemini");
  }, 30_000);
});
