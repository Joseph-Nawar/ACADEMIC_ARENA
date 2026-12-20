// Reads a weekly "Academic Performers By Level" workbook (.xlsx) on the
// operator's device. No dependency: an .xlsx is a zip of small XML files.
// Error messages name a sheet and row only, never a student.
import { inflateRawSync } from "node:zlib";

const MAX_ENTRY_BYTES = 20 * 1024 * 1024;
export const LEVELS = Object.freeze([4, 5, 6]);

// Both column layouts used so far. The pair decides how ranks are explained.
const BASES = Object.freeze({
  quizzes_then_scores: ["Quizzes Attended", "Scores"],
  weight_then_grades: ["Score of weight", "Grade Sum"],
});

function unzip(buffer) {
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error("not an .xlsx workbook");
  const files = new Map();
  let offset = buffer.readUInt32LE(end + 16);
  for (let left = buffer.readUInt16LE(end + 10); left > 0; left -= 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error("damaged workbook");
    const method = buffer.readUInt16LE(offset + 10);
    const size = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const name = buffer.toString("utf8", offset + 46, offset + 46 + nameLength);
    const local = buffer.readUInt32LE(offset + 42);
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    if (![0, 8].includes(method)) throw new Error("unsupported workbook compression");
    files.set(name, () => {
      const data = buffer.subarray(start, start + size);
      return (method === 0 ? data : inflateRawSync(data, { maxOutputLength: MAX_ENTRY_BYTES })).toString("utf8");
    });
    offset += 46 + nameLength + buffer.readUInt16LE(offset + 30) + buffer.readUInt16LE(offset + 32);
  }
  return files;
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };
const decode = (text) => text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/giu, (whole, dec, hex, name) =>
  dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : ENTITIES[name] ?? whole);
const attribute = (tag, name) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`, "u").exec(tag)?.[1];
const textRuns = (xml) => decode([...xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/gu, "")
  .matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)<\/(?:\w+:)?t>/gu)].map((match) => match[1]).join(""));

function columnIndex(reference) {
  let index = 0;
  for (const letter of reference.replace(/\d+$/u, "")) index = index * 26 + letter.charCodeAt(0) - 64;
  return index;
}

// -> Map(sheet name -> [{ row, cells: Map(column -> string) }]). Numbers keep the stored text.
export function readSheets(buffer) {
  const files = unzip(buffer);
  const read = (name) => files.get(name)?.() ?? null;
  const shared = [...(read("xl/sharedStrings.xml") || "").matchAll(/<(?:\w+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?si>/gu)].map((match) => textRuns(match[1]));
  const targets = new Map([...(read("xl/_rels/workbook.xml.rels") || "").matchAll(/<(?:\w+:)?Relationship\s([^>]*)>/gu)]
    .map((match) => [attribute(match[1], "Id"), attribute(match[1], "Target")]));
  const sheets = new Map();
  for (const [, tag] of (read("xl/workbook.xml") || "").matchAll(/<(?:\w+:)?sheet\s([^>]*)>/gu)) {
    const target = targets.get(attribute(tag, "r:id"));
    const xml = target && read(target.startsWith("/") ? target.slice(1) : `xl/${target}`);
    if (!xml) throw new Error("damaged workbook");
    const rows = [];
    for (const [, rowTag, body] of xml.matchAll(/<(?:\w+:)?row\s([^>]*[^/])>([\s\S]*?)<\/(?:\w+:)?row>/gu)) {
      const cells = new Map();
      for (const [, cellTag, content] of body.matchAll(/<(?:\w+:)?c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/gu)) {
        if (!content) continue;
        const type = attribute(cellTag, "t");
        const value = /<(?:\w+:)?v(?:\s[^>]*)?>([^<]*)<\/(?:\w+:)?v>/u.exec(content)?.[1];
        const text = type === "inlineStr" ? textRuns(content) : value === undefined ? "" : type === "s" ? shared[Number(value)] : decode(value);
        if (text !== "" && text !== undefined) cells.set(columnIndex(attribute(cellTag, "r")), text);
      }
      rows.push({ row: Number(attribute(rowTag, "r")), cells });
    }
    sheets.set(decode(attribute(tag, "name")), rows);
  }
  return sheets;
}

const number = (text) => (/^-?\d+(?:\.\d+)?(?:E[+-]?\d+)?$/iu.test(text ?? "") ? Number(text) : null);
const integer = (text) => { const value = number(text); return Number.isSafeInteger(value) && value > 0 ? value : null; };

// The ranked students of one workbook, fully checked: identity, uniqueness,
// expected counts and the ranking rule. Nothing is corrected silently.
export function parseWeekWorkbook(buffer, { expect } = {}) {
  const problems = [];
  const students = [];
  let basis = null;
  const sheets = readSheets(buffer);
  for (const level of LEVELS) {
    const rows = sheets.get(`Level ${level}`);
    if (!rows) { problems.push(`sheet "Level ${level}" is missing`); continue; }
    let columns = null;
    for (const { row, cells } of rows) {
      if (!columns) {
        const header = new Map([...cells].map(([column, text]) => [text.trim(), column]));
        if (!header.has("Student Email")) continue;
        const found = Object.keys(BASES).find((key) => BASES[key].every((name) => header.has(name)));
        const missing = ["Level Rank", "Original Rank", "Student ID", "Student Name"].filter((name) => !header.has(name));
        if (!found || missing.length || (basis && basis !== found)) { problems.push(`Level ${level}: unexpected columns`); break; }
        basis = found;
        columns = header;
        continue;
      }
      const cell = (name) => cells.get(columns.get(name))?.trim() ?? "";
      if (!cell("Student Email") && !cell("Level Rank")) continue;
      const student = {
        level, position: integer(cell("Level Rank")), originalRank: integer(cell("Original Rank")),
        studentId: cell("Student ID"), email: cell("Student Email").toLowerCase(),
        name: cell("Student Name").normalize("NFC").replace(/\s+/gu, " "),
        weight: number(cell(BASES[basis][0])), total: number(cell(BASES[basis][1])),
      };
      const bad = [
        [!student.position || !student.originalRank, "rank"], [student.weight === null || student.total === null, "score"],
        [!/^\d{4,12}$/u.test(student.studentId), "student ID"], [!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(student.email), "email"], [!student.name, "name"],
      ].filter(([failed]) => failed).map(([, label]) => label);
      if (bad.length) problems.push(`Level ${level}, sheet row ${row}: invalid ${bad.join(", ")}`);
      students.push(student);
    }
    const list = students.filter((student) => student.level === level);
    const ranked = [...list].sort((a, b) => b.weight - a.weight || b.total - a.total || a.originalRank - b.originalRank);
    if (ranked.some((student, index) => student.position !== index + 1)) problems.push(`Level ${level}: ranks do not follow the ranking rule`);
    if (expect && list.length !== expect[LEVELS.indexOf(level)]) problems.push(`Level ${level}: ${list.length} students, expected ${expect[LEVELS.indexOf(level)]}`);
  }
  for (const [label, key] of [["email", "email"], ["student ID", "studentId"]]) {
    if (new Set(students.map((student) => student[key])).size !== students.length) problems.push(`a ${label} appears more than once`);
  }
  return { ok: problems.length === 0 && students.length > 0, problems, students, basis };
}

// Joins the workbook to the private roster by normalized email and cross-checks
// the university ID in both directions. roster: [{ rosterRef, email, username }].
export function reconcile(students, roster) {
  const byEmail = new Map(roster.map((item) => [item.email, item]));
  const byRef = new Map(roster.map((item) => [item.rosterRef, item]));
  const result = { returning: [], added: [], absent: [], problems: [] };
  for (const student of students) {
    const where = `Level ${student.level} rank ${student.position}`;
    const match = byEmail.get(student.email);
    if (match && match.rosterRef !== student.studentId) result.problems.push(`${where}: the email matches the roster but the university ID differs`);
    else if (match) result.returning.push({ ...student, username: match.username });
    else if (byRef.has(student.studentId)) result.problems.push(`${where}: this university ID is in the roster with another email`);
    else result.added.push(student);
  }
  const present = new Set(students.map((student) => student.email));
  result.absent = roster.filter((item) => !present.has(item.email));
  return result;
}
