// Run "npm run preview:counter-finder" in website-index with wos-data next to it.
// Keep the two origins separate so CORS and integrity checks also apply in preview.
import {createServer} from "node:http";
import {execFileSync} from "node:child_process";
import {access, readFile} from "node:fs/promises";
import {extname} from "node:path";

const host = "127.0.0.1";
const sitePort = 8751, dataPort = 8752;
const siteOrigin = `http://${host}:${sitePort}`, dataOrigin = `http://${host}:${dataPort}`;
const site = new URL("../", import.meta.url);
const data = new URL("../wos-data/", site);
const config = JSON.parse(await readFile(new URL("config.json", site), "utf8"));
const release = new URL(config.dataSources.counterFinder.url);
const assets = ["catalog.json", "weights.f32"].map(file => release.pathname + file);
for (const path of assets) await access(new URL("." + path, data));
config.dataSources.counterFinder.url = dataOrigin + release.pathname;

const types = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript",
  ".json": "application/json", ".wasm": "application/wasm", ".f32": "application/octet-stream",
  ".png": "image/png", ".ico": "image/x-icon"
};

// Keep sidebar links working without exposing untracked files or other data directories.
const files = new Set(execFileSync("git", ["ls-files", "-z"], {cwd: site, encoding: "utf8"})
  .split("\0").filter(file => !/(^|\/)(?:\.|tests\/|preview\.mjs|package(?:-lock)?\.json)/.test(file))
  .map(file => "/" + file));

function serve(port, isData) {
  createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.headers.host !== `${host}:${port}` || !["GET", "HEAD"].includes(req.method)) {
      return res.writeHead(403).end();
    }
    const [pathname] = req.url.split("?");
    if (!isData && files.has(pathname + "/index.html")) {
      return res.writeHead(302, {Location: pathname + "/"}).end();
    }
    const path = pathname.endsWith("/") ? pathname + "index.html" : pathname;
    const type = types[extname(path)];
    if (!type || !(isData ? assets.includes(path) : files.has(path))) {
      return res.writeHead(404).end();
    }
    if (path === "/js/google-analytics.js") return res.writeHead(204).end();
    try {
      if (isData) res.setHeader("Access-Control-Allow-Origin", siteOrigin);
      let body = path === "/config.json" ? JSON.stringify(config) :
        await readFile(new URL("." + path, isData ? data : site));
      if (path === "/counter-finder/index.html") {
        body = body.toString().replace(release.origin, dataOrigin);
      }
      res.writeHead(200, {"Content-Type": type, "Content-Length": Buffer.byteLength(body)}).end(body);
    } catch {
      res.writeHead(404).end();
    }
  }).listen(port, host);
}

serve(dataPort, true);
serve(sitePort, false);
console.log(`Counter Finder at ${siteOrigin}/counter-finder/ with model assets from ${dataOrigin}`);
