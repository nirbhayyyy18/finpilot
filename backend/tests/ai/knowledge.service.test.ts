import assert from "node:assert/strict";
import test from "node:test";
import { splitKnowledgeText } from "../../src/modules/ai/knowledge.service.js";

test("RAG document splitter returns one chunk for short content", () => {
  assert.deepEqual(splitKnowledgeText("A short finance policy document."), ["A short finance policy document."]);
});

test("RAG document splitter bounds chunk size and keeps overlap", () => {
  const source = "x".repeat(1_000);
  const chunks = splitKnowledgeText(source, 400, 60);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.length <= 400));
  assert.equal(chunks[0].slice(-60), chunks[1].slice(0, 60));
});

test("RAG document splitter handles CRLF and blank input", () => {
  assert.deepEqual(splitKnowledgeText("  \r\n  "), []);
  assert.deepEqual(splitKnowledgeText("First paragraph.\r\n\r\nSecond paragraph."), ["First paragraph.\n\nSecond paragraph."]);
});

test("RAG document splitter rejects unsafe chunk parameters", () => {
  assert.throws(() => splitKnowledgeText("hello", 100, 10), /INVALID_CHUNK_SIZE/);
  assert.throws(() => splitKnowledgeText("hello", 300, 300), /INVALID_CHUNK_OVERLAP/);
});
