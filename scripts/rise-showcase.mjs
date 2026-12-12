// Loopback-only server for the Rise prototypes. Never part of a build or a
// deployment: scripts/build.mjs copies only index.html, public/_headers and
// listed assets/ files, so nothing under rise/ can reach dist/.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
// The only directories that can be served, by URL prefix. Order matters.
const MOUNTS = [
  ["/engine/", join(root, "rise", "engine")],
  ["/assets/avatar-v2/", join(root, "assets", "avatar-v2")],
  ["/", join(root, "rise", "showcase")],
];
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml" };

export async function startShowcase({ port = 8790 } = {}) {
  // The production Content-Security-Policy, so a prototype cannot depend on
  // anything the real site would block.
  const headers = await readFile(join(root, "public", "_headers"), "utf8");
  const csp = headers.match(/Content-Security-Policy: (.+)/u)[1].replace("; upgrade-insecure-requests", "");
  const server = createServer(async (request, response) => {
    const fail = (status) => { response.writeHead(status, { "Content-Type": "text/plain" }); response.end(String(status)); };
    // Refuse any other Host header (DNS rebinding).
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/u.test(request.headers.host ?? "")) return fail(403);
    if (!["GET", "HEAD"].includes(request.method)) return fail(405);
    let path;
    try { path = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname); } catch { return fail(400); }
    if (path === "/") path = "/index.html";
    const [prefix, directory] = MOUNTS.find(([mount]) => path.startsWith(mount));
    const file = normalize(join(directory, path.slice(prefix.length)));
    const type = TYPES[extname(file)];
    if (!type || !file.startsWith(directory + sep)) return fail(404);
    try {
      const body = await readFile(file);
      response.writeHead(200, { "Content-Type": type, "Content-Security-Policy": csp, "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" });
      response.end(request.method === "HEAD" ? undefined : body);
    } catch {
      fail(404);
    }
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", resolve); });
  return { server, url: `http://127.0.0.1:${server.address().port}/` };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { url } = await startShowcase({ port: Number(process.env.PORT) || 8790 });
  console.log(`Rise showcase (fictional data): ${url}`);
  for (const d of ["athlete", "circuit", "vault"]) console.log(`  ${url}?d=${d}`);
}
