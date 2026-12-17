// Writes the deterministic economy simulation report.
import { writeFile } from "node:fs/promises";
import { runSimulations, renderReport } from "../rise/engine/simulate.js";

const target = new URL("../docs/rise/05-simulation-results.md", import.meta.url);
await writeFile(target, renderReport(runSimulations()), "utf8");
console.log("Wrote docs/rise/05-simulation-results.md");
