import { describe, expect, it } from "vitest";
import { blobToFloats, floatsToBlob } from "@/lib/db";
import { passageSearchSql } from "@/lib/retrieve";

describe("passageSearchSql", () => {
  it("keeps the vectors out of keyword search, which never uses them", () => {
    const text = passageSearchSql(false, false);
    expect(text).not.toMatch(/embedding|embed_model|embed_dims/);
    expect(text).toContain("c.text");
    expect(text).toContain("notebook_title");
    expect(text).not.toContain("WHERE");
  });

  it("reads them for vector search, and can be limited to one notebook", () => {
    const vector = passageSearchSql(true, true);
    expect(vector).toMatch(/c\.embedding, c\.embed_model, c\.embed_dims/);
    expect(vector).toContain("WHERE c.notebook_id = ?");
  });
});

describe("blobToFloats", () => {
  const values = [0.5, -1.25, 3, 0, 1e-3];

  it("round-trips the numbers that were stored", () => {
    const back = blobToFloats(floatsToBlob(values));
    expect(Array.from(back)).toEqual(values.map((v) => Math.fround(v)));
  });

  it("reads bytes that do not start on a 4-byte boundary, by copying them", () => {
    const stored = floatsToBlob(values);
    const shifted = new Uint8Array(stored.byteLength + 1);
    shifted.set(stored, 1);
    const view = shifted.subarray(1);
    expect(view.byteOffset % 4).not.toBe(0);
    expect(Array.from(blobToFloats(view))).toEqual(values.map((v) => Math.fround(v)));
  });

  it("reads a blob that sits inside a larger buffer without touching its neighbors", () => {
    const stored = floatsToBlob(values);
    const buffer = new Uint8Array(8 + stored.byteLength + 8).fill(255);
    buffer.set(stored, 8);
    const view = buffer.subarray(8, 8 + stored.byteLength);
    expect(Array.from(blobToFloats(view))).toEqual(values.map((v) => Math.fround(v)));
    expect(buffer.slice(0, 8).every((b) => b === 255)).toBe(true);
  });

  it("gives an empty vector for no blob", () => {
    expect(blobToFloats(null).length).toBe(0);
  });
});
