import { resolve } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { defineConfig, loadEnv, type Connect, type Plugin } from "vite";
import { handleOrderRequest, type OrderEnv } from "./server/order.js";
import { fill } from "./server/partials.js";
import { typoHtml } from "./src/lib/typo.js";

const PAGES = ["index", "build", "parts", "privacy"];
// Deploy base: "/" on Vercel, "/thebased-site/" for the GitHub Pages project site (set by the Pages workflow)
const BASE = (process.env.BASE_PATH ?? "/").replace(/\/?$/, "/");
// Absolute origin for canonical/OG/sitemap: SITE_URL, or the production domain Vercel exposes at build time.
const SITE = (process.env.SITE_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "")).replace(/\/$/, "");

function page(html: string) {
  const out = typoHtml(fill(html)).replace(/<!--#canonical (\S+)-->/, (_, path: string) => (SITE ? `<link rel="canonical" href="${SITE}${path}">` : ""));
  return SITE ? out.replace(/property="og:image" content="\//g, `property="og:image" content="${SITE}/`) : out;
}

function prefixBase(html: string) {
  const rooted = new RegExp(`^/(?!/|${BASE.slice(1)})`);
  const fix = (u: string) => u.replace(rooted, BASE);
  return html
    .replace(/\b(href|src|content|action)="([^"]*)"/g, (_, a: string, u: string) => `${a}="${fix(u)}"`)
    .replace(/\b(srcset|imagesrcset)="([^"]*)"/g, (_, a: string, v: string) => `${a}="${v.split(", ").map(fix).join(", ")}"`);
}

/** Same URLs locally as on Vercel: clean page URLs (cleanUrls) and the /api/order function. */
function site(env: OrderEnv): Plugin[] {
  const middleware: Connect.NextHandleFunction = async (req: IncomingMessage, res: ServerResponse, next) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const name = url.pathname.slice(BASE.length - 1).replace(/^\/|\/$/g, "");
    if (PAGES.includes(name) && name !== "index") {
      req.url = `${BASE}${name}.html${url.search}`;
      return next();
    }
    if (name !== "api/order") return next();
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
    const request = new Request(`http://${req.headers.host}${req.url}`, {
      method: req.method,
      headers,
      body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
    });
    const response = await handleOrderRequest(request, env);
    res.statusCode = response.status;
    response.headers.forEach((v, k) => res.setHeader(k, v));
    res.end(await response.text());
  };
  const content: Plugin = {
    name: "thebased-site",
    configureServer: (server) => void server.middlewares.use(middleware),
    configurePreviewServer: (server) => void server.middlewares.use(middleware),
    transformIndexHtml: { order: "pre", handler: page },
    generateBundle() {
      const robots = ["User-agent: *", "Allow: /", "Disallow: /api/"];
      if (SITE) {
        robots.push(`Sitemap: ${SITE}/sitemap.xml`);
        const urls = PAGES.map((p) => `  <url><loc>${SITE}/${p === "index" ? "" : p}</loc></url>`).join("\n");
        this.emitFile({ type: "asset", fileName: "sitemap.xml", source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n` });
      }
      this.emitFile({ type: "asset", fileName: "robots.txt", source: robots.join("\n") + "\n" });
    },
  };
  // after Vite has rewritten the assets it knows: links and anything else still rooted at "/" get the base
  const baseLinks: Plugin = {
    name: "thebased-base-links",
    transformIndexHtml: { order: "post", handler: (html) => (BASE === "/" ? html : prefixBase(html)) },
  };
  return [content, baseLinks];
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "TELEGRAM_");
  return {
    base: BASE,
    plugins: [site(env)],
    build: {
      target: "es2022",
      assetsInlineLimit: 0,
      rollupOptions: { input: Object.fromEntries(PAGES.map((p) => [p, resolve(import.meta.dirname, `${p}.html`)])) },
    },
  };
});
