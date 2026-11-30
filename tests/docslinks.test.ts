import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The README and docs link to each other, to screenshots and to npm scripts.
// None of that is compiled, so a renamed heading, a deleted image or a removed
// script rots silently. This reads every Markdown file the project ships for
// people and fails on a dead relative link, a missing image, a missing anchor,
// an npm script that does not exist, a doc nobody links to, and a screenshot
// nothing shows.
const root = path.resolve(__dirname, "..");
const docsDir = path.join(root, "docs");
const screenshotsDir = path.join(docsDir, "screenshots");

const markdownFiles = [
  ...fs.readdirSync(root).filter((f) => f.endsWith(".md")),
  ...fs.readdirSync(docsDir).filter((f) => f.endsWith(".md")).map((f) => `docs/${f}`),
].sort();

const text = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

/** The text with fenced code blocks blanked out, keeping line numbers intact. */
function withoutFences(source: string): string {
  let fence: string | null = null;
  return source
    .split(/\r?\n/)
    .map((line) => {
      const m = /^\s*(`{3,}|~{3,})/.exec(line);
      if (m) {
        if (fence === null) fence = m[1][0];
        else if (m[1][0] === fence) fence = null;
        return "";
      }
      return fence === null ? line : "";
    })
    .join("\n");
}

const withoutInlineCode = (s: string) => s.replace(/(`+)[^`\n]*?\1/g, (m) => " ".repeat(m.length));

/** How GitHub turns a heading into an anchor: lowercase, drop punctuation and emoji, spaces to hyphens. */
function slug(heading: string): string {
  return heading
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[`*]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "")
    .replace(/ /g, "-");
}

function anchorsOf(source: string): Set<string> {
  const anchors = new Set<string>();
  const seen = new Map<string, number>();
  for (const line of withoutFences(source).split(/\r?\n/)) {
    const h = /^ {0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$/.exec(line);
    if (h) {
      const base = slug(h[1]);
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      anchors.add(n === 0 ? base : `${base}-${n}`);
    }
    for (const m of line.matchAll(/\b(?:id|name)="([^"]+)"/g)) anchors.add(m[1]);
  }
  return anchors;
}

type Link = { target: string; line: number };

/** Markdown links and images, reference definitions, and HTML src/href attributes. */
function linksOf(source: string): Link[] {
  const links: Link[] = [];
  const lines = withoutInlineCode(withoutFences(source)).split(/\r?\n/);
  lines.forEach((line, i) => {
    const add = (raw: string) => {
      const target = raw.trim().replace(/^<(.*)>$/, "$1").replace(/\s+["'(].*$/, "");
      if (target) links.push({ target, line: i + 1 });
    };
    for (const m of line.matchAll(/\]\(\s*(<[^>]*>|[^)\s]+(?:\s+["'][^)]*)?)\s*\)/g)) add(m[1]);
    const def = /^ {0,3}\[[^\]]+\]:\s*(\S+)/.exec(line);
    if (def) add(def[1]);
    for (const m of line.matchAll(/<(?:img|a|source)\b[^>]*?\b(?:src|href)="([^"]+)"/g)) add(m[1]);
  });
  return links;
}

const external = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

/** What is wrong with a link in `file`, or null when it resolves. */
function problem(file: string, link: Link): string | null {
  if (external.test(link.target)) return null;
  const [rawPath, rawAnchor] = link.target.split("#", 2);
  let rel: string;
  let anchor: string | undefined;
  try {
    rel = decodeURIComponent(rawPath.split("?")[0]);
    anchor = rawAnchor === undefined ? undefined : decodeURIComponent(rawAnchor);
  } catch {
    return "is not a valid URL";
  }
  const from = rel === "" ? file : rel.startsWith("/") ? rel.slice(1) : path.posix.join(path.posix.dirname(file), rel);
  const full = path.join(root, from);
  if (!full.startsWith(root + path.sep) && full !== root) return "points outside the repository";
  if (!fs.existsSync(full)) return `points at ${from}, which does not exist`;
  if (anchor && from.endsWith(".md")) {
    if (!anchorsOf(text(from)).has(anchor.toLowerCase()) && !anchorsOf(text(from)).has(anchor)) {
      return `points at #${anchor}, which is not a heading in ${from}`;
    }
  }
  return null;
}

const scripts = new Set(Object.keys(JSON.parse(text("package.json")).scripts as Record<string, string>));
// npm runs these without `run`.
const lifecycle = new Set(["test", "start", "stop", "restart", "install", "ci", "init", "audit", "outdated", "version"]);

function npmCommandsOf(source: string): string[] {
  const names: string[] = [];
  for (const m of source.matchAll(/\bnpm\s+run\s+(?:-[-\w]+\s+)*([\w:.-]+)/g)) names.push(m[1]);
  return names;
}

describe("docs links", () => {
  it("finds the Markdown files it is meant to guard", () => {
    expect(markdownFiles).toEqual(expect.arrayContaining(["README.md", "CONTRIBUTING.md", "docs/README.md", "docs/screenshots.md"]));
  });

  it.each(markdownFiles)("%s: every relative link, image and anchor resolves", (file) => {
    const broken = linksOf(text(file))
      .map((l) => ({ l, why: problem(file, l) }))
      .filter((x) => x.why)
      .map((x) => `${file}:${x.l.line} link "${x.l.target}" ${x.why}`);
    expect(broken).toEqual([]);
  });

  it("every `npm run` script named in the docs exists in package.json", () => {
    const missing: string[] = [];
    for (const file of markdownFiles) {
      for (const name of npmCommandsOf(text(file))) {
        if (!scripts.has(name)) missing.push(`${file}: npm run ${name}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("README names the scripts it tells people to run, and they are not lifecycle shorthands", () => {
    const named = npmCommandsOf(text("README.md"));
    expect(named).toEqual(expect.arrayContaining(["doctor", "eval", "test:e2e"]));
    for (const name of named) expect(lifecycle.has(name)).toBe(false);
  });

  it("every page in docs/ is linked from the docs index", () => {
    const linked = new Set(linksOf(text("docs/README.md")).map((l) => l.target.split("#")[0]));
    const unlinked = markdownFiles
      .filter((f) => f.startsWith("docs/") && f !== "docs/README.md")
      .map((f) => f.slice("docs/".length))
      .filter((f) => !linked.has(f));
    expect(unlinked).toEqual([]);
  });

  it("every screenshot is shown somewhere, so none is left behind", () => {
    const shown = new Set<string>();
    for (const file of markdownFiles) {
      for (const l of linksOf(text(file))) {
        if (external.test(l.target)) continue;
        const rel = l.target.split("#")[0];
        const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), decodeURIComponent(rel)));
        shown.add(resolved);
      }
    }
    const all: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else all.push(path.relative(root, full).split(path.sep).join("/"));
      }
    };
    walk(screenshotsDir);
    expect(all.filter((f) => !shown.has(f))).toEqual([]);
  });
});

describe("docs link helpers", () => {
  it("slugs headings the way GitHub does", () => {
    expect(slug("Sample: an avatar training video")).toBe("sample-an-avatar-training-video");
    expect(slug("Models and what they're used for")).toBe("models-and-what-theyre-used-for");
    expect(slug("🎬 Whiteboard video")).toBe("-whiteboard-video");
    expect(slug("The `npm run doctor` [page](x.md)")).toBe("the-npm-run-doctor-page");
  });

  it("numbers repeated headings and ignores code fences", () => {
    const md = "# A\n\n## Same\n\n## Same\n\n```bash\n# not a heading\n```\n";
    const a = anchorsOf(md);
    expect([...a].sort()).toEqual(["a", "same", "same-1"]);
  });

  it("extracts links, images and HTML sources but not code samples", () => {
    const md = [
      "See [a](docs/a.md#x) and ![img](p.png \"title\") and <img src=\"q.png\" alt=\"\">.",
      "Not `[a](nope.md)` here.",
      "```md",
      "[b](nope.md)",
      "```",
    ].join("\n");
    expect(linksOf(md).map((l) => l.target)).toEqual(["docs/a.md#x", "p.png", "q.png"]);
  });

  it("reads the script name past npm flags", () => {
    expect(npmCommandsOf("npm run dev:watch -- -p 3100\nnpm run --silent eval")).toEqual(["dev:watch", "eval"]);
  });
});
