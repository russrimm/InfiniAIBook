import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ASK_QUESTION, CHAT_QUESTIONS, GARDEN_NOTES, GARDEN_SOURCES, OTHER_NOTEBOOKS } from "../scripts/screenshots/seed";

// `npm run screenshots` replays model answers recorded once from the seed text.
// If the seed changes and the recording does not, the pictures would show
// answers about sources that no longer say that, so the two must agree.
const recorded = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "scripts", "screenshots", "recorded.json"), "utf8")) as {
  garden: {
    format: string;
    sources: { title: string; text: string; tags: string[] }[];
    notes: { title: string; content: string }[];
    sessions: { title: string; messages: { role: string; content: string }[] }[];
    artifacts: { type: string }[];
  };
  suggestions: string[];
  ask: { answer: string; citations: { notebookTitle: string; sourceTitle: string }[] };
  clipPrompts: { prompts: { prompt: string }[] };
};

describe("screenshot fixtures", () => {
  it("record answers about the seed sources as they are now", () => {
    expect(recorded.garden.format).toBe("infiniaibook-notebook");
    expect(recorded.garden.sources.map((s) => [s.title, s.text, s.tags])).toEqual(GARDEN_SOURCES.map((s) => [s.title, s.text, s.tags]));
    expect(recorded.garden.notes.map((n) => [n.title, n.content])).toEqual(GARDEN_NOTES.map((n) => [n.title, n.content]));
  });

  it("hold the chats, artifacts and library-wide answer the pictures need", () => {
    const asked = recorded.garden.sessions.map((s) => s.messages.find((m) => m.role === "user")?.content);
    expect(asked.sort()).toEqual([...CHAT_QUESTIONS].sort());
    for (const s of recorded.garden.sessions) expect(s.messages.some((m) => m.role === "assistant" && m.content.length > 50)).toBe(true);
    expect(recorded.garden.artifacts.map((a) => a.type).sort()).toEqual(["infographic", "mindmap", "quiz", "report", "training"]);
    expect(recorded.suggestions.length).toBeGreaterThan(1);
    expect(recorded.clipPrompts.prompts.length).toBeGreaterThan(0);
    expect(ASK_QUESTION).toMatch(/rota/);
    // The answer cites a passage from another notebook, so the page shows citations across the library.
    const books = new Set(recorded.ask.citations.map((c) => c.notebookTitle));
    expect(books.size).toBeGreaterThan(1);
    for (const c of recorded.ask.citations) {
      const known = OTHER_NOTEBOOKS.some((n) => n.title === c.notebookTitle && n.sources.some((s) => s.title === c.sourceTitle)) || GARDEN_SOURCES.some((s) => s.title === c.sourceTitle);
      expect(known).toBe(true);
    }
  });

  it("spell things the US way, as the docs do", () => {
    expect(JSON.stringify(recorded)).not.toMatch(/neighbour|colour|organis|prioritis/i);
  });
});
