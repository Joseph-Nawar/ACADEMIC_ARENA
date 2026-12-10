// Campus Wins guided templates and categories (Release 2). The database registry
// (app_private.campus_win_templates) is the authority; a test keeps this list, the browser
// catalogue (assets/win-catalog.js) and the migration seed identical.
export const STUDENT_CATEGORIES = Object.freeze({
  academic: ["top3", "concept_clicked", "assessment_done", "steady_study"],
  projects: ["project", "first_build", "demo_shown", "team_shipped"],
  certifications: ["cert_earned", "course_finished", "cert_started"],
  progress: ["small_step", "kept_going", "tried_new"],
  competitions: ["hackathon", "contest_entered", "contest_placed"],
  career: ["interview_landed", "internship", "portfolio_live"],
  helping: ["helped", "explained_concept", "study_group"],
  campus: ["workshop", "event_joined", "volunteered"],
  other: ["proud_moment", "personal_goal"],
});
export const STAFF_TEMPLATES = Object.freeze(["staff_effort", "staff_improvement", "staff_project", "staff_teamwork",
  "staff_helping", "staff_initiative", "staff_competition", "staff_engagement"]);
export const SYSTEM_TEMPLATES = Object.freeze(["rank_champion", "rank_podium", "rank_elite"]);

// Phase 1 filters (Composer V2 off) keep their original meaning.
export const LEGACY_CATEGORIES = Object.freeze({
  academic: ["top3", "project"],
  consistency: ["workshop"],
  community: ["helped"],
});
export const LEGACY_TEMPLATES = Object.freeze(["top3", "workshop", "project", "helped"]);

export const STUDENT_TEMPLATES = Object.freeze(Object.values(STUDENT_CATEGORIES).flat());
export const CATEGORY_OF = Object.freeze(Object.fromEntries([
  ...Object.entries(STUDENT_CATEGORIES).flatMap(([category, keys]) => keys.map((key) => [key, category])),
  ...STAFF_TEMPLATES.map((key) => [key, "recognition"]),
  ...SYSTEM_TEMPLATES.map((key) => [key, "celebration"]),
]));

export const isStudentTemplate = (key) => typeof key === "string" && STUDENT_TEMPLATES.includes(key);
export const isStaffTemplate = (key) => typeof key === "string" && STAFF_TEMPLATES.includes(key);
