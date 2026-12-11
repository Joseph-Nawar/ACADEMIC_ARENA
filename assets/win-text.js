/* Plain-text rule for Campus Wins descriptions. Browser mirror of functions/lib/win-text.js, which mirrors the database
   function app_private.win_text_valid; tests/fixtures/win-text-corpus.json runs against all three. */
(function attachWinText(root, factory) {
  const api = factory();
  root.AcademicArenaWinText = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(globalThis, function createModule() {
  "use strict";
const MAX_LENGTH = 140;

const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4-\u17b5\u180b-\u180f\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0e\ufeff\uffa0\ufff0-\uffff\ue000-\uf8ff\u{e0000}-\u{e0fff}\u{1d173}-\u{1d17a}\u{f0000}-\u{10ffff}]/u;
const MARKUP = /[<>"`{}[\]|\\;=]/u;
const SCHEME = /(:\/\/|\bwww[. ]|\b(?:https?|ftp|file|mailto|javascript|data|vbscript)\s*:)/iu;
const DOMAIN = /[\p{L}\p{N}-]\.(?:com|net|org|edu|gov|io|co|me|app|dev|eg|ai|gg|tv|ly|xyz|info|biz|us|uk|de|fr|link|site|online|store|tech|page|live|ws|cc|to|sh|ru|cn|in)\b/iu;
const LONG_DIGITS = /(?:[0-9\u0660-\u0669\u06f0-\u06f9][ -]?){7,}/u;

function normalizeText(value) {
  if (typeof value !== "string") return null;
  const cleaned = value.normalize("NFKC").replace(/\s+/gu, " ").trim();
  return cleaned === "" ? null : cleaned;
}

// reason is one of: "too_long", "characters", "markup", "link", "private", "formula"
function checkText(value) {
  if (value === null || value === undefined) return { ok: true, text: null };
  if (typeof value !== "string" || value.length > 400) return { ok: false, reason: "too_long" };
  const text = normalizeText(value);
  if (text === null) return { ok: true, text: null };
  if (Array.from(text).length > MAX_LENGTH) return { ok: false, reason: "too_long" };
  if (INVISIBLE.test(text)) return { ok: false, reason: "characters" };
  if (MARKUP.test(text)) return { ok: false, reason: "markup" };
  if (/^[=+@-]/u.test(text)) return { ok: false, reason: "formula" };
  if (text.includes("@")) return { ok: false, reason: "private" };
  if (SCHEME.test(text) || DOMAIN.test(text)) return { ok: false, reason: "link" };
  if (LONG_DIGITS.test(text)) return { ok: false, reason: "private" };
  return { ok: true, text };
}

  return Object.freeze({ MAX_LENGTH, normalizeText, checkText });
});
