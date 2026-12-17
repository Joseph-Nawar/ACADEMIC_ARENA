/* Staff Desk: Arena Rise. Seasons, teaching weeks, imports with a preview, finalising weeks and the audit history.
   The server decides what is allowed; this file only decides what to show. Every server value is written with
   textContent. The first half is pure logic (unit-tested in Node); the second is the DOM controller. */
(function attachStaffRise(root, factory) {
  const api = factory(root);
  root.AcademicArenaStaffRise = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(globalThis, function createModule(root) {
  "use strict";

  // ------------------------------------------------------------------------------------------------ pure logic
  const KINDS = Object.freeze({
    roster: { label: "Roster (who takes part)", admin: true },
    schedule: { label: "Session schedule", admin: true, contract: "sessions" },
    enrolment: { label: "Course enrolment", admin: true, contract: "sessions" },
    sessions: { label: "Attendance by session", contract: "sessions", replace: true, attendance: true },
    weekly: { label: "Attendance by week", contract: "weekly", replace: true, attendance: true },
    activities: { label: "Quizzes and workshops", replace: true, attendance: true },
  });
  const ROW_ERRORS = Object.freeze({
    bad_row: "The row does not match the template.",
    wrong_season: "This row belongs to another season.",
    bad_reference: "The student reference is not usable. It must not be a university number.",
    bad_week: "The week number or range is not valid.",
    not_a_teaching_week: "That week is not a teaching week.",
    outside_replace_scope: "The week is not one you chose to replace.",
    unknown_student: "No student account has that username.",
    reference_conflict: "The reference and the account are already paired differently.",
    bad_key: "A session, course or activity code is not valid.",
    bad_value: "A value is not one of the allowed choices.",
    bad_status: "The status is not one of the allowed choices.",
    bad_counts: "The counts are not valid (attended cannot exceed eligible).",
    bad_reason: "The correction reason is not one of the allowed codes.",
    outside_eligibility: "The student was not taking part that week.",
    unknown_session: "That session is not in the schedule for that week.",
    not_enrolled: "The student is not enrolled in that course that week.",
    session_was_cancelled: "That session was cancelled.",
    activity_conflict: "That activity code already means something else.",
    conflicting_rows: "Two rows disagree about the same record.",
    reason_required: "This changes verified data: add a correction_reason.",
  });
  const REASONS = Object.freeze({
    register_error: "Register error", late_evidence: "Late evidence", excusal_approved: "Excusal approved",
    session_cancelled: "Session cancelled", identity_error: "Identity error",
  });
  const FAILURES = Object.freeze({
    rise_off: "Rise is switched off.",
    preview_out_of_date: "The season changed since this screen loaded. Reload and preview again.",
    preview_has_errors: "Fix the rows with errors and preview again.",
    unmatched_not_acknowledged: "Confirm the rows that will be left out.",
    correction_not_allowed: "Changing verified data needs an administrator and a reason.",
    season_state: "That is not allowed for this season right now.",
    processing: "Wait until processing has finished.",
    week_incomplete: "Too much data is missing for that week, or the count changed. Import the rest first.",
    season_cannot_open: "The season needs teaching weeks, no other open season, and its policy and artwork approvals.",
    forbidden: "Your role cannot do that.",
    invalid_file: "The file could not be read.",
    invalid_request: "Check the values and try again.",
  });
  const failureText = (code) => FAILURES[code] || "That did not work. Nothing was changed.";
  const rowErrorText = (code) => ROW_ERRORS[code] || "The row could not be used.";

  function kindsFor(season, canConfigure) {
    if (!season || season.status === "archived") return [];
    return Object.entries(KINDS)
      .filter(([, kind]) => (!kind.admin || canConfigure) && (!kind.contract || kind.contract === season.contract)
        && !(kind.attendance && season.status === "draft"))
      .map(([key]) => key);
  }

  // "3, 7-8" -> [3, 7, 8]; null when anything is unreadable or out of range.
  function parseWeekList(value, max = 60) {
    const text = String(value ?? "").trim();
    if (!text) return [];
    const weeks = new Set();
    for (const part of text.split(",")) {
      const match = /^\s*(\d{1,2})(?:\s*-\s*(\d{1,2}))?\s*$/u.exec(part);
      if (!match) return null;
      const from = Number(match[1]);
      const to = Number(match[2] ?? match[1]);
      if (from < 1 || to > max || to < from) return null;
      for (let week = from; week <= to; week += 1) weeks.add(week);
    }
    return [...weeks].sort((a, b) => a - b);
  }

  function buildWeeks(count, breaks, activities) {
    if (!Number.isInteger(count) || count < 1 || count > 60 || !breaks) return null;
    return Array.from({ length: count }, (_, i) => ({
      week: i + 1, teaching: !breaks.includes(i + 1), opportunities: breaks.includes(i + 1) ? [] : [...activities],
    }));
  }

  const api = { KINDS, REASONS, kindsFor, parseWeekList, buildWeeks, failureText, rowErrorText };

  // ------------------------------------------------------------------------------------------------ DOM
  if (!root.document) return api;
  const $ = (id) => root.document.getElementById(id);
  let client = null;
  let allowed = false;
  let overview = null;
  let selectedId = "";
  let preview = null;
  let bound = false;
  let loading = 0;

  const el = (tag, text, className) => {
    const node = root.document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = String(text);
    if (className) node.className = className;
    return node;
  };
  const say = (message, state = "info") => {
    const status = $("rise-status");
    status.textContent = message;
    status.dataset.state = state;
  };
  const season = () => overview?.seasons.find((item) => item.id === selectedId) || null;

  function button(label, onClick, solid = false) {
    const node = el("button", label, solid ? "button-solid" : "outline-btn");
    node.type = "button";
    node.addEventListener("click", async () => {
      node.disabled = true;
      try {
        await onClick();
      } finally {
        node.disabled = false;
      }
    });
    return node;
  }

  // High-impact actions take two deliberate presses; the second says what will happen.
  function confirmButton(label, confirmLabel, onConfirm) {
    const wrap = el("span", null, "rise-confirm");
    const first = button(label, () => {
      const yes = button(confirmLabel, onConfirm, true);
      const no = button("Cancel", () => wrap.replaceChildren(first));
      wrap.replaceChildren(yes, no);
      yes.focus();
    });
    wrap.append(first);
    return wrap;
  }

  async function attempt(work) {
    try {
      await work();
    } catch (error) {
      say(failureText(error?.code), "error");
      if (error?.code === "preview_out_of_date") await refresh(false);
    }
  }

  async function refresh(announce = true) {
    if (!allowed) return;
    const ticket = ++loading;
    let next = null;
    let failure = null;
    try {
      next = await client.staff.riseOverview();
    } catch (error) {
      failure = error;
    }
    if (ticket !== loading) return;
    // Switched off, not installed or unreadable: the section never appears. A section already on screen keeps its
    // contents and says what went wrong.
    if (!Array.isArray(next?.seasons)) {
      if (failure?.code === "rise_off") $("staff-rise").hidden = true;
      else if (!$("staff-rise").hidden) say(failureText(failure?.code), "error");
      return;
    }
    overview = next;
    $("staff-rise").hidden = false;
    if (!season()) selectedId = overview.seasons.find((item) => item.status === "open")?.id || overview.seasons[0]?.id || "";
    render();
    if (announce) say("", "info");
  }

  function render() {
    const on = (value) => (value ? "on" : "off");
    const s = overview.switches;
    $("rise-switches").textContent = `Switches (set by the database owner): import ${on(s.import)}, progression ${on(s.progression)}, `
      + `rewards ${on(s.rewards)}, student view ${on(s.studentView)}, reveals ${on(s.notifications)}.`;
    $("rise-new").hidden = !overview.can.configure;
    const select = $("rise-season");
    select.replaceChildren(...overview.seasons.map((item) => {
      const option = el("option", `${item.title} (${item.status})`);
      option.value = item.id;
      return option;
    }));
    select.value = selectedId;
    $("rise-none").hidden = overview.seasons.length > 0;
    $("rise-current").hidden = !season();
    if (season()) { renderSeason(); renderWeeks(); renderImport(); }
    renderPolicy();
    renderHistory();
  }

  function renderSeason() {
    const current = season();
    const summary = current.summary || {};
    const facts = [
      ["Status", current.status + (current.synthetic ? " (test season, sample data)" : "")],
      ["Attendance data", current.contract === "sessions" ? "By session" : "By week"],
      ["Students taking part", current.participants],
      ["Waiting to be processed", current.queued],
      ["Students awaiting data", summary.awaitingData ?? 0],
      ["Completed the pass", summary.complete ?? 0],
      ["Unlocks held (suspended)", summary.held ?? 0],
    ];
    $("rise-facts").replaceChildren(...facts.map(([term, value]) => {
      const fact = el("div");
      fact.append(el("dt", term), el("dd", value));
      return fact;
    }));
    const tiers = Array.isArray(summary.tiers) ? summary.tiers : [];
    $("rise-tiers").textContent = summary.processed
      ? `Students per tier reached (0 to 10): ${tiers.join(", ")}.` : "No progression has been calculated yet.";

    const actions = [];
    const status = (next) => async () => attempt(async () => {
      await client.staff.riseAction("status", current.id, { revision: current.revision, status: next });
      await process(current.id);
    });
    if (overview.can.configure) {
      if (current.status === "draft") actions.push(confirmButton("Open season", `Confirm: open ${current.title} and start counting`, status("open")));
      if (current.status === "open") actions.push(confirmButton("Close season", `Confirm: close ${current.title} (cannot reopen)`, status("closed")));
      if (current.status === "closed") actions.push(confirmButton("Archive season", `Confirm: archive ${current.title} (no more changes)`, status("archived")));
      if (current.status === "open" || current.status === "closed") {
        actions.push(button("Recalculate everyone", () => attempt(async () => {
          await client.staff.riseAction("recalculate", current.id);
          await process(current.id);
        })));
      }
    }
    if (current.queued > 0) actions.push(button("Finish processing", () => attempt(() => process(current.id))));
    $("rise-season-actions").replaceChildren(...actions);
  }

  // Works through the queue in bounded steps; safe to interrupt and repeat.
  async function process(seasonId) {
    let remaining = Infinity;
    for (;;) {
      const result = await client.staff.riseAction("process", seasonId);
      if (result.remaining === 0 || result.remaining >= remaining) { remaining = result.remaining; break; }
      remaining = result.remaining;
      say(`Processing: ${remaining} students to go.`, "info");
    }
    await refresh(false);
    if (remaining > 0) say(`${remaining} students are waiting: progression is switched off. Their data is saved.`, "info");
    else say("Saved and processed.", "ready");
  }

  function renderWeeks() {
    const current = season();
    $("rise-weeks-block").hidden = !overview.can.configure;
    const canFinalise = current.status === "open" || current.status === "closed";
    $("rise-weeks").replaceChildren(...current.weeks.map((week) => {
      const row = el("li");
      const activities = week.opportunities.length ? `, ${week.opportunities.join(" and ")} on offer` : "";
      row.append(el("strong", `Week ${week.week}`), el("span", week.teaching ? `teaching${activities}` : "break"));
      if (week.teaching) row.append(el("span", week.finalized ? "finalised" : "not finalised", "staff-state"));
      if (week.teaching && !week.finalized && canFinalise) {
        const actions = el("span", null, "staff-actions");
        actions.append(button(`Check week ${week.week}`, () => attempt(async () => {
          const ready = await client.staff.riseAction("readiness", current.id, { week: week.week });
          actions.replaceChildren(
            el("span", `${ready.incomplete} of ${ready.participants} students have incomplete data.`),
            confirmButton(`Finalise week ${week.week}`, `Confirm: finalise; ${ready.incomplete} stay pending`, () => attempt(async () => {
              await client.staff.riseAction("finalize", current.id, { revision: ready.revision, week: week.week, expectedIncomplete: ready.incomplete });
              await process(current.id);
            })));
        })));
        row.append(actions);
      }
      return row;
    }));
    if (current.status === "draft" && overview.can.configure) $("rise-weeks").append(weekEditor(current));
  }

  // A draft season's calendar can still be replaced; an open one cannot be edited here.
  function weekEditor(current) {
    const row = el("li");
    const form = el("form", null, "staff-form rise-week-editor");
    form.noValidate = true;
    const field = (id, label, type, value) => {
      const wrap = el("div", null, "staff-field");
      const caption = el("label", label);
      const input = el("input");
      input.id = id;
      input.type = type;
      input.value = value;
      caption.htmlFor = id;
      wrap.append(caption, input);
      form.append(wrap);
      return input;
    };
    const box = (label, checked) => {
      const wrap = el("label", null, "optin-row");
      const input = el("input");
      input.type = "checkbox";
      input.checked = checked;
      wrap.append(input, el("span", label));
      form.append(wrap);
      return input;
    };
    const count = field("rise-edit-weeks", "Weeks", "number", current.weeks.length);
    const breaks = field("rise-edit-breaks", "Break weeks", "text", current.weeks.filter((w) => !w.teaching).map((w) => w.week).join(", "));
    const offered = (kind) => current.weeks.some((w) => w.opportunities.includes(kind));
    const quiz = box("Quizzes on offer", offered("quiz"));
    const workshop = box("Workshops on offer", offered("workshop"));
    const save = el("button", "SAVE WEEKS", "button-solid");
    save.type = "submit";
    form.append(save);
    if (current.status === "open") {
      form.append(el("p", "This season is open: finalised weeks stay as they are, and lowering the number of weeks does not remove any.", "staff-note"));
    }
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const weeks = buildWeeks(Number(count.value), parseWeekList(breaks.value),
        [quiz.checked && "quiz", workshop.checked && "workshop"].filter(Boolean));
      if (!weeks) return say("Give 1 to 60 weeks, and break weeks such as 6 or 6-7.", "error");
      void attempt(async () => {
        await client.staff.riseAction("weeks", current.id, { revision: current.revision, weeks });
        await refresh(false);
        say("Teaching weeks saved.", "ready");
      });
    });
    row.append(form);
    return row;
  }

  function clearPreview() {
    preview = null;
    $("rise-preview").hidden = true;
    $("rise-preview").replaceChildren();
    $("rise-committed").hidden = true;
  }

  function renderImport() {
    const current = season();
    const kinds = kindsFor(current, overview.can.configure);
    $("rise-import-block").hidden = kinds.length === 0;
    const select = $("rise-kind");
    const previous = select.value;
    select.replaceChildren(...kinds.map((kind) => {
      const option = el("option", KINDS[kind].label);
      option.value = kind;
      return option;
    }));
    if (kinds.includes(previous)) select.value = previous;
    syncMode();
  }

  function syncMode() {
    const replaceable = Boolean(KINDS[$("rise-kind").value]?.replace);
    $("rise-mode").options[1].disabled = !replaceable;
    if (!replaceable) $("rise-mode").value = "patch";
    $("rise-scope-field").hidden = $("rise-mode").value !== "replace";
  }

  async function runPreview(event) {
    event.preventDefault();
    const current = season();
    const file = $("rise-file").files[0];
    const mode = $("rise-mode").value;
    const weeks = mode === "replace" ? parseWeekList($("rise-scope").value) : [];
    clearPreview();
    if (!current || !file) return say("Choose a season and a CSV file.", "error");
    if (mode === "replace" && !weeks?.length) return say("Say which weeks the file replaces, for example 3 or 3-4.", "error");
    if (file.size > 384 * 1024) return say("The file is larger than 384 KB. Split it.", "error");
    say("Checking the file. Nothing is saved yet.");
    try {
      preview = await client.staff.risePreview({ seasonId: current.id, kind: $("rise-kind").value, mode, weeks, csv: await file.text() });
    } catch (error) {
      if (error?.code === "invalid_file") return showFileErrors(error.details || []);
      return say(failureText(error?.code), "error");
    }
    showPreview();
  }

  function showFileErrors(details) {
    const box = $("rise-preview");
    const list = el("ul", null, "staff-errors");
    list.append(...details.map((item) => el("li", item.line ? `Line ${item.line}: ${item.message}` : item.message)));
    box.replaceChildren(el("h3", "THE FILE COULD NOT BE READ"), list);
    box.hidden = false;
    say("Fix the file and preview again. Nothing was saved.", "error");
  }

  function showPreview() {
    const box = $("rise-preview");
    const counts = preview.counts;
    const nodes = [el("h3", "PREVIEW: NOTHING IS SAVED YET")];
    nodes.push(el("p", `${counts.rows} rows: ${counts.new} new, ${counts.updated} filled in, ${counts.corrected} corrected, `
      + `${counts.removed} removed, ${counts.unchanged} unchanged, ${counts.duplicate} repeated.`));
    if (preview.alreadyImported) nodes.push(el("p", "This exact file has been committed before.", "staff-note"));
    if (preview.errorCount) {
      const list = el("ul", null, "staff-errors");
      list.append(...preview.errors.map((item) => el("li", `Line ${item.row}: ${rowErrorText(item.code)}`)));
      nodes.push(el("p", `${preview.errorCount} rows have problems. Fix the file and preview again.`), list);
    }
    if (preview.impact) {
      const i = preview.impact;
      const sampled = i.sampled < i.participants;
      if (sampled) {
        nodes.push(el("p", `SAMPLE ESTIMATE ONLY. The figures below come from ${i.sampled} of the ${i.participants} affected students. `
          + "They are not the effect on the whole group. Exact totals are shown after you commit and processing finishes.", "staff-note rise-sample"));
      }
      nodes.push(el("p", `${sampled ? `Within the sample of ${i.sampled}` : `Effect on ${i.participants} students`}: XP rises for ${i.xpUp} and falls for ${i.xpDown}; `
        + `${i.tiersUp} gain tiers, ${i.tiersDown} lose tiers. Weeks that are not finalised earn no attendance XP yet.`));
    }
    let acknowledge = null;
    if (preview.unmatchedRows) {
      const label = el("label", null, "optin-row");
      acknowledge = el("input");
      acknowledge.type = "checkbox";
      label.append(acknowledge, el("span", `Leave out ${preview.unmatchedRows} rows whose reference is not on this season's roster: ${preview.unmatched.join(", ")}`));
      nodes.push(label);
    }
    let reason = null;
    if (preview.hasCorrections) {
      const field = el("div", null, "staff-field rise-reason");
      const label = el("label", "Reason for changing verified data");
      reason = el("select");
      reason.id = "rise-reason";
      label.htmlFor = reason.id;
      reason.append(...[["", "Choose a reason"], ...Object.entries(REASONS)].map(([value, text]) => {
        const option = el("option", text);
        option.value = value;
        return option;
      }));
      field.append(label, reason);
      nodes.push(field);
      if (!overview.can.correct) nodes.push(el("p", "Only an administrator can commit changes to verified data.", "staff-note"));
    }
    const changes = counts.new + counts.updated + counts.corrected + counts.removed;
    if (!preview.errorCount && changes > 0 && (!preview.hasCorrections || overview.can.correct)) {
      nodes.push(button("COMMIT THESE CHANGES", () => commit(acknowledge, reason), true));
    } else if (!preview.errorCount && changes === 0) {
      nodes.push(el("p", "Nothing would change."));
    }
    box.replaceChildren(...nodes);
    box.hidden = false;
    say("Check the preview before committing.", "info");
  }

  async function commit(acknowledge, reason) {
    if (preview.unmatchedRows && !acknowledge?.checked) return say("Tick the box to confirm the rows that will be left out.", "error");
    if (reason && !reason.value) return say("Choose a reason for the correction.", "error");
    const current = season();
    const before = current.summary;
    $("rise-committed").hidden = true;
    await attempt(async () => {
      const result = await client.staff.riseCommit({
        previewId: preview.previewId, acknowledgedUnmatched: preview.unmatchedRows, reason: reason ? reason.value : null,
      });
      clearPreview();
      $("rise-file").value = "";
      if (result.remaining > 0 && result.status === "processing") await process(current.id);
      else {
        await refresh(false);
        say(result.status === "stored" ? "Saved. Progression is switched off, so nothing was calculated."
          : result.status === "no_change" ? "Nothing changed." : "Saved and processed.", "ready");
      }
      showCommitted(current.id, before, result.status);
    });
  }

  // Exact season totals after a commit, counted by the server over every
  // participant (never a sample), beside the totals from before it.
  function showCommitted(id, before, status) {
    const box = $("rise-committed");
    const after = overview.seasons.find((item) => item.id === id);
    if (!after?.summary || status === "stored" || status === "no_change") return;
    const tiers = after.summary.tiers || [];
    const earlier = before?.tiers || [];
    const table = el("table");
    const head = el("tr");
    head.append(...["Tier", "Before", "After"].map((label) => {
      const cell = el("th", label);
      cell.scope = "col";
      return cell;
    }));
    table.append(head, ...tiers.map((count, tier) => {
      const row = el("tr");
      row.append(el("td", String(tier)), el("td", String(earlier[tier] ?? 0)), el("td", String(count)));
      return row;
    }));
    box.replaceChildren(el("h4", "Committed result"),
      el("p", after.queued > 0 ? `Not final yet: ${after.queued} students are still being processed.`
        : `Exact totals for all ${after.participants} students: ${after.summary.complete} complete, ${after.summary.awaitingData} awaiting data, ${after.summary.held} held.`), table);
    box.hidden = false;
  }

  function renderPolicy() {
    const p = overview.policy;
    const lines = [
      `Weekly attendance XP: ${p.attendance.weeklyMaxXp} x attended / eligible, rounded up. Mission at ${p.attendance.targetPercent}%.`,
      `Quiz ${p.activities.xp.quiz} XP, workshop ${p.activities.xp.workshop} XP, at most ${p.activities.weeklyCapXp} a week.`,
      `Season target: ${p.season.targetXpPerTeachingWeek} XP per teaching week. Tiers at ${p.season.tierPercents.join(", ")}%.`,
      `Late joiners are pro-rated, never below ${p.season.lateEnrolmentFloorPercent}% of the teaching weeks. `
        + `${p.momentum.graceWeeksPerSeason} grace week a season.`,
      overview.policyApproved ? "Institutional approval recorded." : "Provisional: not approved by the institution. Real seasons cannot open.",
      `Artwork approved: ${overview.catalogue.filter((item) => item.artApproved).length} of ${overview.catalogue.length} rewards.`,
    ];
    $("rise-policy").replaceChildren(...lines.map((line) => el("li", line)));
  }

  function renderHistory() {
    $("rise-history").replaceChildren(...overview.history.map((entry) => {
      const row = el("li");
      const counts = entry.counts || {};
      row.append(el("strong", `${entry.season}: ${KINDS[entry.kind]?.label || entry.kind}`),
        el("span", `${new Date(entry.at).toLocaleString("en-GB")} by ${entry.by || "staff"}`),
        el("span", `${counts.new ?? 0} new, ${counts.updated ?? 0} filled, ${counts.corrected ?? 0} corrected, ${counts.removed ?? 0} removed`));
      if (entry.correction) row.append(el("span", `correction: ${REASONS[entry.reason] || "reason on rows"}`, "staff-state"));
      return row;
    }));
    if (!overview.history.length) $("rise-history").replaceChildren(el("li", "Nothing has been imported yet."));
  }

  async function createSeason(event) {
    event.preventDefault();
    const breaks = parseWeekList($("rise-new-breaks").value);
    const activities = [$("rise-new-quiz").checked && "quiz", $("rise-new-workshop").checked && "workshop"].filter(Boolean);
    const weeks = buildWeeks(Number($("rise-new-weeks").value), breaks, activities);
    const key = $("rise-new-key").value.trim();
    const title = $("rise-new-title").value.trim();
    if (!weeks || !/^[a-z0-9][a-z0-9-]{2,31}$/u.test(key) || !/^[A-Za-z0-9][A-Za-z0-9 .:&-]{0,47}$/u.test(title)) {
      return say("Give a short code (lowercase, dashes), a title, 1 to 60 weeks, and break weeks such as 6 or 6-7.", "error");
    }
    await attempt(async () => {
      const created = await client.staff.riseCreateSeason({
        key, title, contract: $("rise-new-contract").value, synthetic: $("rise-new-synthetic").checked, weeks,
      });
      selectedId = created.seasonId;
      $("rise-new-form").reset();
      $("rise-new").open = false;
      await refresh(false);
      say("Season created. Import the roster next.", "ready");
    });
  }

  async function downloadTemplate() {
    await attempt(async () => {
      const template = await client.staff.riseTemplate($("rise-kind").value);
      const link = root.document.createElement("a");
      link.href = root.URL.createObjectURL(new Blob([template.csv], { type: "text/csv" }));
      link.download = template.filename;
      link.click();
      root.setTimeout(() => root.URL.revokeObjectURL(link.href), 1000);
    });
  }

  function bind() {
    if (bound) return;
    bound = true;
    $("rise-season").addEventListener("change", () => { selectedId = $("rise-season").value; clearPreview(); say(""); render(); });
    $("rise-kind").addEventListener("change", () => { clearPreview(); syncMode(); });
    for (const id of ["rise-mode", "rise-scope", "rise-file"]) $(id).addEventListener("change", () => { clearPreview(); syncMode(); });
    $("rise-import-form").addEventListener("submit", (event) => void runPreview(event));
    $("rise-new-form").addEventListener("submit", (event) => void createSeason(event));
    $("rise-template").addEventListener("click", () => void downloadTemplate());
    $("rise-reload").addEventListener("click", () => { clearPreview(); void refresh(); });
  }

  api.onSession = ({ api: dataAccess, canImport }) => {
    client = dataAccess;
    allowed = Boolean(canImport);
    if (!allowed) {
      loading += 1;
      overview = null;
      selectedId = "";
      if ($("staff-rise")) { $("staff-rise").hidden = true; clearPreview(); }
      return;
    }
    bind();
    void refresh();
  };
  api.refresh = () => void refresh(false);

  return api;
});
