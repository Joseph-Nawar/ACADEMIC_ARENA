import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "../../assets/win-text.js";
import "../../assets/win-catalog.js";
import { checkText, MAX_LENGTH } from "../../functions/lib/win-text.js";
import { CATEGORY_OF, STAFF_TEMPLATES, STUDENT_CATEGORIES, STUDENT_TEMPLATES, isStaffTemplate, isStudentTemplate } from "../../functions/lib/win-catalog.js";

const corpus = JSON.parse(readFileSync(new URL("../fixtures/win-text-corpus.json", import.meta.url), "utf8"));

test("the shared text corpus agrees with the validator", () => {
  assert.ok(corpus.length >= 40);
  for (const { input, valid } of corpus) assert.equal(checkText(input).ok, valid, JSON.stringify(input));
});

test("text is normalized, bounded and optional", () => {
  assert.deepEqual(checkText(null), { ok: true, text: null });
  assert.deepEqual(checkText("   "), { ok: true, text: null });
  assert.deepEqual(checkText("  Finished   my\n report  "), { ok: true, text: "Finished my report" });
  assert.equal(checkText("a".repeat(MAX_LENGTH)).ok, true);
  assert.equal(checkText("a".repeat(MAX_LENGTH + 1)).reason, "too_long");
  assert.equal(checkText(42).ok, false);
});

test("markup, links, contact details, formulas and invisible characters are refused", () => {
  for (const bad of ["<b>hi</b>", "see https://x.example", "mail me a@b.co", "call 0123 456 789", "=SUM(A1)", "ok‮evil", "[x](y)", "visit example.com"]) {
    assert.equal(checkText(bad).ok, false, bad);
  }
});

test("the catalogue is consistent and staff templates never overlap student ones", () => {
  assert.equal(Object.keys(STUDENT_CATEGORIES).length, 9);
  assert.equal(new Set(STUDENT_TEMPLATES).size, STUDENT_TEMPLATES.length);
  for (const key of STUDENT_TEMPLATES) { assert.equal(isStudentTemplate(key), true); assert.equal(isStaffTemplate(key), false); assert.ok(CATEGORY_OF[key]); }
  for (const key of STAFF_TEMPLATES) assert.equal(isStudentTemplate(key), false);
});

test("the catalogue matches the database seed", () => {
  const sql = readFileSync(new URL("../../supabase/migrations/202612110001_composer_core.sql", import.meta.url), "utf8");
  for (const key of [...STUDENT_TEMPLATES, ...STAFF_TEMPLATES]) assert.ok(sql.includes(`'${key}'`), key);
});

test("the browser mirror of the text rule agrees with the server and the corpus", () => {
  const browser = globalThis.AcademicArenaWinText;
  assert.equal(browser.MAX_LENGTH, MAX_LENGTH);
  for (const { input, valid } of corpus) assert.equal(browser.checkText(input).ok, valid, JSON.stringify(input));
});

test("the browser catalogue matches the server catalogue key for key", () => {
  const browser = globalThis.AcademicArenaWinCatalog;
  assert.deepEqual([...browser.studentKeys].sort(), [...STUDENT_TEMPLATES].sort());
  assert.deepEqual([...browser.staffKeys].sort(), [...STAFF_TEMPLATES].sort());
  assert.deepEqual([...browser.categoryKeys].sort(), Object.keys(STUDENT_CATEGORIES).sort());
  for (const key of browser.studentKeys) assert.equal(browser.categoryOf(key), CATEGORY_OF[key], key);
  for (const [key, template] of Object.entries(browser.templates)) {
    assert.ok(template.title && template.label && template.icon && template.tone, key);
    assert.ok(!/[<>&"]/.test(template.title + template.label), key);
  }
});
