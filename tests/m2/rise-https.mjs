// The built app served again over local HTTPS, for browser tests that need
// WebKit: it refuses the Secure session cookie and upgrades asset requests on
// plain http. Self-signed, loopback only.
//
// macOS: headless WebKit delivers mouse events to the wrong place while the
// display is asleep. Run these under `caffeinate -d -u`.
import { spawn } from "node:child_process";
import https from "node:https";

const reachable = (url) => new Promise((resolve) => {
  // Certificate checking is off for this one loopback probe only.
  https.get(url, { rejectUnauthorized: false }, (response) => { response.resume(); resolve(response.statusCode === 200); }).on("error", () => resolve(false));
});

export async function serveHttps(context, port) {
  const site = `https://127.0.0.1:${port}`;
  const server = spawn("npx", ["--no-install", "wrangler", "pages", "dev", "dist", "--ip", "127.0.0.1", "--port", String(port), "--local-protocol", "https"],
    { stdio: "ignore", detached: true });
  context.after(() => { try { process.kill(-server.pid, "SIGTERM"); } catch {} });
  for (let i = 0; i < 120; i += 1) {
    if (await reachable(`${site}/`)) return site;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("The HTTPS preview did not start.");
}
