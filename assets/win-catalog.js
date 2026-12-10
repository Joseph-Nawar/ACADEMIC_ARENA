/* Campus Wins catalogue (Release 2): categories, guided templates, staff-recognition templates and weekly-prompt
   helpers for the browser. The database registry (app_private.campus_win_templates) is the authority; a test keeps this
   list identical to functions/lib/win-catalog.js and to the migration seed. Student text never lives here. */
(function attachWinCatalog(root, factory) {
  const api = factory();
  root.AcademicArenaWinCatalog = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(globalThis, function createModule() {
  "use strict";

  // Tones are the existing card tones (mint, coral, gold, paper, blue, lilac); each category keeps one so cards are
  // distinct but form one system. Icons are plain emoji (no remote images).
  const CATEGORIES = Object.freeze([
    { key: "academic", label: "Academic", icon: "📚", tone: "blue", hint: "Grades, concepts, assessments" },
    { key: "projects", label: "Projects", icon: "🚀", tone: "coral", hint: "Things you built or shipped" },
    { key: "certifications", label: "Certifications", icon: "🎓", tone: "gold", hint: "Courses and certificates" },
    { key: "progress", label: "Personal progress", icon: "🌱", tone: "mint", hint: "Small steps that add up" },
    { key: "competitions", label: "Competitions", icon: "🏁", tone: "lilac", hint: "Hackathons and contests" },
    { key: "career", label: "Career", icon: "💼", tone: "paper", hint: "Interviews, internships, portfolio" },
    { key: "helping", label: "Helping classmates", icon: "🤝", tone: "mint", hint: "Support you gave" },
    { key: "campus", label: "Campus and workshops", icon: "🎯", tone: "gold", hint: "Events and volunteering" },
    { key: "other", label: "Something else", icon: "✦", tone: "paper", hint: "A moment you are proud of" },
  ]);

  // title = card headline; label = picker text; legacy = one of the four Phase 1 templates.
  const T = (title, label, icon, category, extra = {}) => Object.freeze({ title, label, icon, category, ...extra });
  const STUDENT = Object.freeze({
    top3: T("TOP THREE!", "I placed in the top three", "🏆", "academic", { tone: "gold", legacy: true }),
    concept_clicked: T("IT CLICKED!", "A hard concept finally clicked", "💡", "academic", { tone: "blue" }),
    assessment_done: T("ASSESSMENT DONE!", "I finished an assessment", "✅", "academic", { tone: "blue" }),
    steady_study: T("STEADY STUDY!", "I kept a steady study routine", "📖", "academic", { tone: "blue" }),
    project: T("PROJECT DONE!", "I finished a project", "🚀", "projects", { tone: "blue", legacy: true }),
    first_build: T("FIRST BUILD!", "I built something for the first time", "🛠️", "projects", { tone: "coral" }),
    demo_shown: T("DEMO DAY!", "I showed my work to others", "🎬", "projects", { tone: "coral" }),
    team_shipped: T("SHIPPED TOGETHER!", "My team shipped something", "📦", "projects", { tone: "coral" }),
    cert_earned: T("CERTIFIED!", "I earned a certification", "🎓", "certifications", { tone: "gold" }),
    course_finished: T("COURSE COMPLETE!", "I finished a course", "🏅", "certifications", { tone: "gold" }),
    cert_started: T("LEVELLING UP!", "I started a certification", "🧭", "certifications", { tone: "gold" }),
    small_step: T("SMALL STEP!", "I took a small step forward", "🌱", "progress", { tone: "mint" }),
    kept_going: T("KEPT GOING!", "I kept going when it was hard", "💪", "progress", { tone: "mint" }),
    tried_new: T("TRIED SOMETHING NEW!", "I tried something new", "🧪", "progress", { tone: "mint" }),
    hackathon: T("HACKATHON!", "I took part in a hackathon", "⚡", "competitions", { tone: "lilac" }),
    contest_entered: T("IN THE ARENA!", "I entered a contest", "🏁", "competitions", { tone: "lilac" }),
    contest_placed: T("ON THE PODIUM!", "I placed in a contest", "🥇", "competitions", { tone: "lilac" }),
    interview_landed: T("INTERVIEW READY!", "I landed an interview", "🗓️", "career", { tone: "paper" }),
    internship: T("INTERNSHIP!", "I got an internship", "💼", "career", { tone: "paper" }),
    portfolio_live: T("PORTFOLIO LIVE!", "My portfolio is ready", "🖼️", "career", { tone: "paper" }),
    helped: T("BETTER TOGETHER!", "I helped a classmate", "✦", "helping", { tone: "mint", legacy: true }),
    explained_concept: T("EXPLAINED IT!", "I explained a concept to someone", "🗣️", "helping", { tone: "mint" }),
    study_group: T("STUDY CREW!", "I started or joined a study group", "👥", "helping", { tone: "mint" }),
    workshop: T("WORKSHOP WIN!", "I took part in a workshop", "🎯", "campus", { tone: "mint", legacy: true }),
    event_joined: T("SHOWED UP!", "I joined a campus event", "🎪", "campus", { tone: "gold" }),
    volunteered: T("GAVE A HAND!", "I volunteered", "🙌", "campus", { tone: "gold" }),
    proud_moment: T("PROUD MOMENT!", "A moment I am proud of", "✨", "other", { tone: "paper" }),
    personal_goal: T("GOAL REACHED!", "I reached a personal goal", "🎯", "other", { tone: "paper" }),
  });

  // Staff recognition: wording is the same for everyone, never a score, rank, XP or reward.
  const S = (title, label, icon, tone) => Object.freeze({ title, label, icon, category: "recognition", tone, source: "staff" });
  const STAFF = Object.freeze({
    staff_effort: S("GREAT EFFORT!", "Great effort", "💪", "gold"),
    staff_improvement: S("SEEN YOUR GROWTH!", "Clear improvement", "📈", "mint"),
    staff_project: S("STANDOUT PROJECT!", "A standout project", "🚀", "blue"),
    staff_teamwork: S("TEAM PLAYER!", "Excellent teamwork", "🤝", "mint"),
    staff_helping: S("THANKS FOR HELPING!", "Helping others", "✦", "coral"),
    staff_initiative: S("TOOK THE LEAD!", "Showing initiative", "🧭", "lilac"),
    staff_competition: S("COMPETITION CHEER!", "Competition effort", "🏁", "lilac"),
    staff_engagement: S("ALWAYS ENGAGED!", "Great engagement", "🌟", "gold"),
  });

  const SYSTEM = Object.freeze({
    rank_champion: Object.freeze({ title: "CHAMPION!", label: "Champion", icon: "👑", category: "celebration", tone: "gold", source: "system" }),
    rank_podium: Object.freeze({ title: "ON THE PODIUM!", label: "Podium", icon: "🥈", category: "celebration", tone: "blue", source: "system" }),
    rank_elite: Object.freeze({ title: "ELITE!", label: "Elite", icon: "⭐", category: "celebration", tone: "mint", source: "system" }),
  });

  const ALL = Object.freeze({ ...STUDENT, ...STAFF, ...SYSTEM });
  const studentKeys = Object.freeze(Object.keys(STUDENT));
  const staffKeys = Object.freeze(Object.keys(STAFF));
  const systemKeys = Object.freeze(Object.keys(SYSTEM));
  const categoryKeys = Object.freeze(CATEGORIES.map((category) => category.key));
  const LEGACY_CATEGORY = Object.freeze({ top3: "academic", workshop: "consistency", project: "academic", helped: "community" });

  return Object.freeze({
    categories: CATEGORIES,
    categoryKeys,
    templates: ALL,
    studentKeys,
    staffKeys,
    systemKeys,
    legacyCategory: LEGACY_CATEGORY,
    isStudentTemplate: (key) => typeof key === "string" && Object.hasOwn(STUDENT, key),
    isStaffTemplate: (key) => typeof key === "string" && Object.hasOwn(STAFF, key),
    isSystemTemplate: (key) => typeof key === "string" && Object.hasOwn(SYSTEM, key),
    isTemplate: (key) => typeof key === "string" && Object.hasOwn(ALL, key),
    categoryOf: (key) => (Object.hasOwn(STUDENT, key) ? STUDENT[key].category : null),
    category: (key) => CATEGORIES.find((category) => category.key === key) || null,
    guided: (category) => studentKeys.filter((key) => STUDENT[key].category === category).map((key) => ({ key, ...STUDENT[key] })),
  });
});
