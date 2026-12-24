// An isolated local Supabase stack for this branch: its own project id and
// ports, so it can never reset or reuse another worktree's local database.
//   node scripts/rise-stack.mjs start|reset|stop|destroy
//   node scripts/rise-stack.mjs exec <command...>   run a command against it
// `exec` sets SUPABASE_WORKDIR, which the Supabase CLI honours, so the existing
// local test scripts run unchanged against this stack.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const WORKDIR = path.join(root, ".rise-stack");
export const PROJECT = "academic-arena-rise";

export function sync() {
  const target = path.join(WORKDIR, "supabase");
  mkdirSync(target, { recursive: true });
  for (const name of ["migrations", "tests"]) {
    rmSync(path.join(target, name), { recursive: true, force: true });
    cpSync(path.join(root, "supabase", name), path.join(target, name), { recursive: true });
  }
  cpSync(path.join(root, "supabase", "seed.sql"), path.join(target, "seed.sql"));
  let config = readFileSync(path.join(root, "supabase", "config.toml"), "utf8")
    .replace(/^project_id = .*$/mu, `project_id = "${PROJECT}"`);
  // Shift every local port by 1000.
  config = config.replace(/^((?:shadow_)?port|smtp_port|pop3_port) = 54(\d{3})$/gmu, "$1 = 55$2");
  for (const [section, line] of [["api", "port = 55321"], ["db", "port = 55322\nshadow_port = 55320"]]) {
    if (!new RegExp(`\\[${section}\\][^\\[]*\\bport = 55`, "u").test(config)) config = config.replace(`[${section}]`, `[${section}]\n${line}`);
  }
  writeFileSync(path.join(target, "config.toml"), config);
}

export const env = () => ({ ...process.env, SUPABASE_WORKDIR: WORKDIR, SUPABASE_TELEMETRY_DISABLED: "1" });

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, env: env(), stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
const supabase = (...args) => run("npx", ["--no-install", "supabase", ...args]);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [action, ...rest] = process.argv.slice(2);
  sync();
  if (action === "start") run("node", ["scripts/local-supabase.mjs", "start"]);
  else if (action === "reset") run("node", ["scripts/local-supabase.mjs", "reset"]);
  else if (action === "stop") supabase("stop");
  else if (action === "destroy") { supabase("stop", "--no-backup"); rmSync(WORKDIR, { recursive: true, force: true }); }
  else if (action === "exec" && rest.length) run(rest[0], rest.slice(1));
  else { console.error("Choose start, reset, stop, destroy or exec <command>."); process.exit(2); }
}
