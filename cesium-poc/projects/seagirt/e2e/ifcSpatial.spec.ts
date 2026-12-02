import { test, expect, type Page } from "@playwright/test";
import { CONVERSATIONS, prices, type EvalConversation, type Obs } from "./seagirtLiveEval.data";
import { readFileSync, writeFileSync } from "node:fs";

/**
 * IFC Spatial Twin, in a real browser with real Cesium: the hand-written IFC fixture is converted by
 * the real server converter (web-ifc) when the suite starts, and /api/ifc-spatial/* serves that
 * output from route mocks, so no Autodesk credentials are needed. Under test: navigation and the
 * electrical twin left as it was, the converted geometry loaded as a Cesium Model, picking by IFC
 * GlobalId, model switching, placement, errors, and that no Autodesk Viewer is ever loaded.
 */
const IFC = readFileSync(new URL("../tests/fixtures/ifc/minimal-georef.ifc", import.meta.url));
// The real IFC network (converted seagirt_power_network.ifc), served beside the small 3D fixture so the
// overlay, the engine and Ask the Twin run on the actual network.
const NETWORK = JSON.parse(readFileSync(new URL("../tests/fixtures/ifc-network.json", import.meta.url), "utf8"));
let converted: { glb: Buffer; elements: any[]; diagnostics: any };
const TX = "3Ax9Lk0t95uO2QkM8XbJ1a", BOARD = "2Wc3nV7mL0XhF8pR6tY4uZ";
const FILES = [{ fileName: "seagirt_power_network.ifc", key: "a".repeat(24) }, { fileName: "seagirt_power_network_display.ifc", key: "b".repeat(24) }];

test.beforeAll(async () => {
  const { convertIfc } = await import("../server/ifcSpatial/convert.mjs");
  converted = await convertIfc(IFC, { sourceFile: "minimal-georef.ifc", versionId: "v1", versionNumber: 1 });
});

async function mockSpatial(page: Page, { prepareError = null as null | { status: number; code: string; message: string }, signedIn = true, status = {} as Record<string, Record<string, string>>,
  interpret = null as null | ((body: any) => any) } = {}) {
  const saved: Record<string, any> = {};
  // `version` is the tip version in ACC; a test raises it to publish a new version.
  const calls = { prepare: [] as string[], put: [] as any[], del: 0, viewerSdk: 0, version: 1, refreshes: 0, area: [] as any[], interpret: [] as any[] };
  await page.route("https://developer.api.autodesk.com/**", route => { calls.viewerSdk += 1; return route.abort(); });
  // No Google requests from tests: the Google 3D base map is refused, so the screen falls back to the simple map.
  await page.route(/googleapis\.com/, route => route.abort());
  await page.route("**/api/ifc-spatial/**", async route => {
    const url = new URL(route.request().url());
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (!signedIn) return json(401, { error: { code: "NOT_AUTHENTICATED", message: "Not signed in to Autodesk.", hint: "Open /api/aps/login to sign in." } });
    const path = url.pathname.replace("/api/ifc-spatial", "");
    if (path === "/models") {
      if (url.searchParams.get("refresh") === "1") calls.refreshes += 1;
      return json(200, { project: { id: "b.p", name: "Seagirt Electrical Digital Twin POC" },
        models: FILES.map(f => ({ fileName: f.fileName, versionId: `${f.fileName}?version=${calls.version}`, versionNumber: calls.version, key: f.key, status: "converted" })) });
    }
    if (path === "/prepare") {
      const file = FILES.find(f => f.fileName === url.searchParams.get("file"))!;
      calls.prepare.push(file.fileName);
      if (prepareError) return json(prepareError.status, { error: { code: prepareError.code, message: prepareError.message } });
      return json(200, { key: file.key, status: "ready", cached: true, fileName: file.fileName, versionId: `${file.fileName}?version=${calls.version}`, versionNumber: calls.version, convertedAt: "2026-11-23T10:00:00Z",
        glbUrl: `/api/ifc-spatial/cache/${file.key}/model.glb?v=${calls.version}`, elementsUrl: `/api/ifc-spatial/cache/${file.key}/elements.json?v=${calls.version}`,
        diagnostics: { schema: "IFC4", elements: converted.diagnostics.elements, withGeometry: converted.diagnostics.withGeometry, triangles: converted.diagnostics.triangles,
          glbBytes: converted.glb.length, sourceBytes: IFC.length, library: "web-ifc 0.0.80", placementMode: "IFC_GEOREFERENCED", crs: "EPSG:26985", warnings: 0 },
        placement: { georeferenced: converted.diagnostics.placement, saved: saved[file.key] ?? null } });
    }
    const asset = /^\/cache\/([ab]{24})\/(model\.glb|elements\.json)$/.exec(path);
    if (asset) {
      return asset[2] === "model.glb" ? route.fulfill({ status: 200, contentType: "model/gltf-binary", body: converted.glb })
        // The network's own geometry is not in this GLB, so its elements carry no feature ids here.
        // `status`: SuperDNA_AssetStatus for chosen network ids (a test's own reported states).
        : json(200, { elements: [...converted.elements, ...NETWORK.elements.map((e: any) => ({ ...e, featureId: null, ...(status[e.networkId] ? { properties: { ...e.properties, SuperDNA_AssetStatus: status[e.networkId] } } : {}) }))], connections: [...(converted.connections ?? []), ...networkConnections(calls.version)] });
    }
    // Select Area: the server's own resolution (server/ifcSpatial/area.mjs) over the served elements.
    if (path === "/area") {
      const { resolveAreaFor } = await import("../server/ifcSpatial/area.mjs");
      const body = route.request().postDataJSON();
      calls.area.push(body);
      const file = FILES.find(f => f.key === body.key) ?? FILES[0];
      try {
        return json(200, resolveAreaFor({ elements: [...converted.elements, ...NETWORK.elements], georef: converted.diagnostics.placement, placement: body.placement, body, key: body.key, fileName: file.fileName, versionNumber: calls.version }));
      } catch (error: any) { return json(400, { error: { code: error.code ?? "INVALID_AREA", message: error.message } }); }
    }
    // Question reading by Claude (server/ifcSpatial/interpret.mjs): only when a test supplies the model's replies;
    // otherwise these answer 404, as an unconfigured server would leave the page with the rules alone.
    if (interpret && path === "/interpret/status") return json(200, { enabled: true, model: "claude-haiku-5-5" });
    if (interpret && path === "/interpret") { const body = route.request().postDataJSON(); calls.interpret.push(body); return json(200, { model: "claude-haiku-5-5", ...interpret(body) }); }
    if (path === "/placement") {
      const key = url.searchParams.get("key")!;
      if (route.request().method() === "PUT") { saved[key] = route.request().postDataJSON(); calls.put.push(saved[key]); return json(200, { key, saved: saved[key] }); }
      if (route.request().method() === "DELETE") { delete saved[key]; calls.del += 1; return json(200, { key, saved: null }); }
    }
    return json(404, { error: { code: "NOT_FOUND", message: path } });
  });
  return calls;
}

// Version 2 of the network in ACC: cable AP-03 is no longer connected, so cranes STS-03 and STS-04 lose power.
const AP03 = NETWORK.elements.find((e: any) => e.networkId === "AP-03").globalId;
const networkConnections = (version: number) => version >= 2 ? NETWORK.connections.filter((c: any) => c.from !== AP03 && c.to !== AP03) : NETWORK.connections;

// Ask the Twin answers: the newest turn of the conversation in the left panel.
const ANSWER = ".isp-askp-chat .isp-turn:last-child .isp-msg-ans";
/** Ask the Twin starts collapsed to its launcher: open it. */
async function openAsk(page: Page) {
  const launcher = page.locator('.isp-askp-launcher');
  // The launcher appears once the network has loaded, after the screen reports ready.
  await expect(page.locator(".isp-askp-launcher:visible, .isp-askbar input:visible").first()).toBeVisible({ timeout: 30_000 });
  if (await launcher.isVisible()) await launcher.click({ force: true });
  await expect(page.locator(".isp-askbar input")).toBeVisible();
  // Wait out the slide-in (slow under SwiftShader), so clicks land on the panel, not where it was.
  await page.waitForFunction(() => { const t = getComputedStyle(document.querySelector(".isp-askp")!).transform; return t === "none" || t === "matrix(1, 0, 0, 1, 0, 0)"; });
}
const spatial = (page: Page) => page.evaluate(() => (window as any).__ifcSpatial?.state() ?? null);
const loaded = (page: Page) => page.waitForFunction(() => ["ready", "error"].includes((window as any).__ifcSpatial?.state().phase), null, { timeout: 60_000 });
/** Loaded, with the electrical network shown (it starts hidden; most tests work on it). */
const ready = async (page: Page) => {
  await loaded(page);
  await page.evaluate(() => { const b = document.querySelector('[data-act="network"]') as HTMLElement | null; if (b?.getAttribute("aria-pressed") === "false") b.click(); });
};

async function openTwin(page: Page, query = "") {
  await page.goto(`/?demo=seagirt${query.includes("screen=") ? query : `${query}&screen=twin`}${query.includes("screen=ifc-spatial") ? "&more=1" : ""}`);   // no screen opens the IFC Spatial Twin; More is hidden unless ?more=1
  await page.waitForFunction(() => (window as any).__seagirt, null, { timeout: 90_000 });
}

/** Click an IFC element where Cesium draws it, retrying while the first frames render. */
async function clickElement(page: Page, globalId: string) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const p = await page.evaluate(g => (window as any).__ifcSpatial.screenPositionOf(g), globalId);
    await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(500);
    if ((await spatial(page)).selected?.globalId === globalId) return;
  }
}

/**
 * The real report service (server/ifcSpatial/api.mjs) over controlled ACC records and a converted fixture model, with
 * the real Gmail module on fake Google clients (nothing leaves the machine; sent messages are only recorded).
 * `ctl.gate` holds report creation until the test releases it.
 */
async function reportTwin(page: Page) {
  const ctl: { gate: Promise<void> | null } = { gate: null };
  const { createIfcSpatialApi } = await import("../server/ifcSpatial/api.mjs");
  const { specSheet, inspectionReport } = await import("../tests/pdfFixtures.mjs");
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { Readable } = await import("node:stream");
  // Controlled ACC records: TX-M1 has an inspection action in its latest report, TX-M2 is past its documented due date,
  // TX-1 has a clean record, TX-3 is in poor condition only (a review candidate); the other transformers have none.
  const pdfs: Record<string, Uint8Array> = {
    "TX-M1_Transformer.pdf": specSheet({ assetId: "TX-M1", fields: [["Rating", "34.5/13.8 kV, 12 MVA"]] }),
    "TX-M1_Transformer_Inspection-2026-001_2026-10-28.pdf": inspectionReport({ assetId: "TX-M1", date: "2026-10-28", number: "M1-26", condition: "POOR (2/5)", findings: [["Radiators and cooling fans", "Defect", "Leaking."]],
      actions: [["Thermographic inspection of LV connections", "High", "2026-12-15"]] }),
    "TX-M2_Transformer_Inspection-2025-001_2025-06-01.pdf": inspectionReport({ assetId: "TX-M2", date: "2025-06-01", number: "M2-25", condition: "GOOD (4/5)", findings: [["Bushings (HV and LV)", "OK", "Clean."]], nextDue: "2026-06-01" }),
    "TX-1_Transformer_Inspection-2026-001_2026-09-01.pdf": inspectionReport({ assetId: "TX-1", date: "2026-09-01", number: "T1-26", condition: "GOOD (4/5)", findings: [["Bushings (HV and LV)", "OK", "Clean."]] }),
    "TX-3_Transformer_Inspection-2026-001_2026-08-01.pdf": inspectionReport({ assetId: "TX-3", date: "2026-08-01", number: "T3-26", condition: "POOR (2/5)", findings: [["Tank, welds and gaskets", "Attention", "Staining."]] }),
  };
  const tree: Record<string, { folders: { id: string; name: string }[]; files: string[] }> = {
    top: { folders: [{ id: "docs", name: "Asset Documentation" }], files: [] }, docs: { folders: [{ id: "f2", name: "02_Transformers" }], files: [] }, f2: { folders: [], files: Object.keys(pdfs) } };
  const client = {
    async getAll(path: string) {
      const id = decodeURIComponent(/folders\/([^/]+)\/contents/.exec(path)![1]);
      const node = tree[id] ?? { folders: [], files: [] };
      return { data: [...node.folders.map(f => ({ type: "folders", id: f.id, attributes: { displayName: f.name } })),
        ...node.files.map(f => ({ type: "items", id: `urn:item:${f}`, attributes: { displayName: f }, relationships: { tip: { data: { id: `urn:v:${f}?version=1` } } }, links: { webView: { href: `https://acc.autodesk.com/docs/files/projects/p?entityId=${f}` } } }))],
        included: node.files.map(f => ({ type: "versions", id: `urn:v:${f}?version=1`, attributes: { name: f, versionNumber: 1, fileType: "pdf", storageSize: pdfs[f].length, lastModifiedTime: "2026-11-25T08:00:00Z" } })) };
    },
    async get() { return { data: {} }; },
  };
  const model = readFileSync(new URL("../tests/fixtures/ifc/seagirt-compare-v2.ifc", import.meta.url));
  const v = "urn:model?version=3";
  const files = { hub: { id: "h" }, project: { id: "b.p", name: "Seagirt Electrical Digital Twin POC" }, topFolders: [{ id: "top", name: "Project Files" }],
    files: [{ fileName: "seagirt_power_network.ifc", itemId: "urn:i", tipVersionId: v, versions: [{ id: v, versionNumber: 3 }] }] };
  const posts: string[] = [];
  const cancels: string[] = [];
  // Holds report creation until the test releases it (so a Stop lands while the answer is still running).
  const api = createIfcSpatialApi({ aps: { dataClient: () => client, projectFiles: async () => files, sessionId: () => "browser-session" }, cacheDir: mkdtempSync(join(tmpdir(), "ifc-report-e2e-")),
    logger: { info() {}, warn() {}, error() {} }, download: async () => ({ bytes: model }), now: () => Date.parse("2026-11-26T09:00:00Z"),
    openStream: async (_c: unknown, _p: unknown, versionId: string) => {
      const name = versionId.replace(/^urn:v:/, "").replace(/\?.*$/, "");
      return { body: Readable.from([Buffer.from(pdfs[name])]), contentLength: pdfs[name].length, fileName: name };
    } });
  await page.route(/googleapis\.com/, route => route.abort());
  // Gmail: the real /api/gmail module with fake Google clients. The fake consent URL is the app's own callback,
  // so the popup, the state check, the cookie and the postMessage back to the conversation all really run.
  const { createGmailApi, SEND_SCOPE } = await import("../server/gmail/api.mjs");
  const gmailSent: string[] = [];
  const google = {
    oauth: () => ({ credentials: {}, async generateCodeVerifierAsync() { return { codeVerifier: "v".repeat(43), codeChallenge: "c" }; },
      generateAuthUrl: (o: any) => `http://localhost:5188/api/gmail/auth/callback?state=${o.state}&code=consent-ok`,
      async getToken() { return { tokens: { access_token: "at", refresh_token: "rt", expiry_date: Date.now() + 3600e3, scope: `${SEND_SCOPE} openid email`, id_token: "i" } }; },
      async verifyIdToken() { return { getPayload: () => ({ email: "inspections.demo@gmail.com" }) }; }, setCredentials() {}, on() {}, async getAccessToken() { return { token: "at" }; }, async revokeToken() {} }),
    gmail: () => ({ users: { messages: { async send({ requestBody }: any) { gmailSent.push(requestBody.raw); return { data: { id: "18c0f2a9d1e3b7aa", threadId: "t1" } }; } } } }),
  };
  const gmailApi = createGmailApi({ env: { GOOGLE_CLIENT_ID: "c", GOOGLE_CLIENT_SECRET: "s", GOOGLE_REDIRECT_URI: "http://localhost:5188/api/gmail/auth/callback" }, google, reports: api.reportAccess,
    dataDir: mkdtempSync(join(tmpdir(), "gmail-e2e-")), logger: { info() {}, warn() {}, error() {} } });
  const forward = (handler: any) => async (route: any) => {
    const u = new URL(route.request().url());
    const body = route.request().postDataBuffer();
    const req: any = Readable.from(body ? [body] : []);
    Object.assign(req, { method: route.request().method(), url: u.pathname + u.search, headers: { cookie: (await route.request().allHeaders()).cookie ?? "" } });
    let status = 200, headers: any = {}; const parts: Buffer[] = [];
    await handler.handle(req, { writeHead(s: number, h: any) { status = s; headers = h ?? {}; }, write(c: any) { parts.push(Buffer.from(c)); }, end(b: any) { if (b) parts.push(Buffer.from(b)); } } as any);
    // Playwright does not keep a Set-Cookie on a fulfilled 302: the redirect is replayed as a page that navigates.
    if (status === 302) return route.fulfill({ status: 200, headers: { ...headers, "content-type": "text/html", location: undefined }, body: `<script>location.replace(${JSON.stringify(headers.location)})</script>` });
    await route.fulfill({ status, headers, body: Buffer.concat(parts) });
  };
  await page.context().route("**/api/gmail/**", forward(gmailApi));
  await page.route("**/api/ifc-spatial/**", async route => {
    const u = new URL(route.request().url());
    if (u.pathname.endsWith("/reports") && route.request().method() === "POST") { posts.push(u.pathname); if (ctl.gate) await ctl.gate; }
    if (u.pathname.endsWith("/cancel")) cancels.push(u.pathname);
    const body = route.request().postDataBuffer();
    const req: any = Readable.from(body ? [body] : []);
    Object.assign(req, { method: route.request().method(), url: u.pathname + u.search, headers: {} });
    let status = 200, headers: any = {}; const parts: Buffer[] = [];
    await api.handle(req, { writeHead(s: number, h: any) { status = s; headers = h; }, write(c: any) { parts.push(Buffer.from(c)); }, end(b: any) { if (b) parts.push(Buffer.from(b)); } } as any);
    await route.fulfill({ status, headers, body: Buffer.concat(parts) });
  });
  const bytesOf = async (url: string) => Buffer.from(await page.evaluate(async u => { const r = await fetch(u); const b = new Uint8Array(await r.arrayBuffer()); let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s); }, url), "base64");
  return { ctl, posts, cancels, gmailSent, bytesOf };
}


// ---- conversations with a scripted Claude (acceptance scenarios A–M) ----
type Call = [string, any];
type Turn = { ctx: any; res: any[]; q: string; history: string[] };
type Script = { match: RegExp; steps: Array<(t: Turn) => Call[]> };
type Logged = { q: string; name: string; input: any; id: string; result?: any; isError?: boolean };
/**
 * A scripted Claude on /api/ifc-spatial/converse: each user turn is matched to a script, and each round of it
 * answers with the next step's tool calls, computed from the app context and the tool results the page sent (so
 * every id, collection and report comes from the app, never from the test). Every call and its result is logged.
 */
async function scriptedClaude(page: Page, scripts: Script[]) {
  const rounds: any[] = [];
  const log: Logged[] = [];
  await page.route("**/api/ifc-spatial/converse/status", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ enabled: true, model: "scripted-claude" }) }));
  await page.route("**/api/ifc-spatial/converse", async route => {
    const body = route.request().postDataJSON();
    rounds.push(body);
    const msgs = body.messages;
    let k = msgs.length - 1;
    while (k >= 0 && !(msgs[k].role === "user" && /^APP CONTEXT/.test(msgs[k].content[0]?.text ?? ""))) k -= 1;
    const text = msgs[k].content[0].text;
    const ctx = JSON.parse(text.slice(text.indexOf("\n") + 1, text.indexOf("\n\nUSER: ")));
    const q = text.split("\n\nUSER: ")[1];
    const step = msgs.slice(k + 1).filter((m: any) => m.role === "user").length;
    const res = msgs.at(-1).content.filter((b: any) => b.type === "tool_result").map((b: any) => {
      let r: any; try { r = JSON.parse(b.content); } catch { r = { raw: b.content }; }
      const e = log.find(x => x.id === b.tool_use_id);
      if (e) { e.result = r; e.isError = Boolean(b.is_error); }
      return { ...r, isError: Boolean(b.is_error) };
    });
    const history = msgs.slice(0, k).filter((m: any) => m.role === "assistant").map((m: any) => m.content[0]?.text ?? "");
    const sc = scripts.find(x => x.match.test(q));
    const calls: Call[] = sc ? (sc.steps[step] ?? sc.steps.at(-1)!)({ ctx, res, q, history }) : [["give_answer", { message: "OK." }]];
    const content = calls.map(([name, input], i) => { const id = `t${rounds.length}_${i}`; log.push({ q, name, input, id }); return { type: "tool_use", id, name, input }; });
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ content, usage: { in: 1500, cached: 1100, out: 90 } }) });
  });
  const calls = (name: string, q?: RegExp) => log.filter(x => x.name === name && (!q || q.test(x.q)));
  /** The last call of a tool (in a turn matching q), with its result. */
  const last = (name: string, q?: RegExp) => calls(name, q).at(-1)!;
  /** The app context sent with the first round of the last turn matching q. */
  const contextOf = (q: RegExp) => {
    const r = rounds.filter(b => { const t = b.messages.at(-1).content[0]?.text ?? ""; return /^APP CONTEXT/.test(t) && q.test(t.split("\n\nUSER: ")[1]); }).at(-1);
    const t = r.messages.at(-1).content[0].text;
    return JSON.parse(t.slice(t.indexOf("\n") + 1, t.indexOf("\n\nUSER: ")));
  };
  return { rounds, log, calls, last, contextOf };
}
/** The real report service (reportTwin) with a scripted Claude, the documents indexed and the Ask panel open. */
async function reportConverse(page: Page, scripts: Script[]) {
  const twin = await reportTwin(page);
  const claude = await scriptedClaude(page, scripts);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openTwin(page, "&screen=ifc-spatial");
  await page.waitForFunction(() => (window as any).__ifcSpatial?.state().phase === "ready", null, { timeout: 180_000 });
  await page.waitForFunction(() => (window as any).__ifcSpatial.documents.state().summary, null, { timeout: 60_000 });
  await openAsk(page);
  await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.converse?.on === true, null, { timeout: 30_000 });
  return { ...twin, claude };
}
/**
 * Real Claude for the live evaluation: /api/ifc-spatial/converse answered by the server's own handler
 * (server/ifcSpatial/converse.mjs: its prompt, tools, limits and model), with the key from the environment or
 * cesium-poc/.env.local (never printed). Its token budget caps the run (SEAGIRT_LIVE_EVAL_TOKENS, default 3M).
 * Every call and its result is logged as with the scripted Claude.
 */
async function liveClaude(page: Page) {
  const { createConverseApi } = await import("../server/ifcSpatial/converse.mjs");
  const { Readable } = await import("node:stream");
  const env: Record<string, string | undefined> = { ...process.env, SEAGIRT_CONVERSE: "on", SEAGIRT_CONVERSE_DAILY_TOKENS: process.env.SEAGIRT_LIVE_EVAL_TOKENS ?? "3000000" };
  if (!env.ANTHROPIC_API_KEY) {
    try {
      const line = readFileSync(new URL("../../../.env.local", import.meta.url), "utf8").split(/\r?\n/).find(l => /^\s*ANTHROPIC_API_KEY\s*=/.test(l));
      if (line) env.ANTHROPIC_API_KEY = line.slice(line.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "");
    } catch { /* no .env.local */ }
  }
  // SEAGIRT_LIVE_EVAL_DRYRUN=1: a canned model (one lookup, then an answer) to check the harness without spending.
  const dry = process.env.SEAGIRT_LIVE_EVAL_DRYRUN ? { name: "dry-run", model: "dry-run", async complete({ messages }: any) {
    const answered = (messages.at(-1)?.content ?? []).some((b: any) => b.type === "tool_result");
    return { content: [answered ? { type: "tool_use", id: `d${Date.now()}`, name: "give_answer", input: { message: "Dry run." } } : { type: "tool_use", id: `f${Date.now()}`, name: "get_overview", input: {} }],
      stop_reason: "tool_use", usage: { input_tokens: 1000, cache_read_input_tokens: 4000, output_tokens: 50 } };
  } } : undefined;
  const api: any = createConverseApi({ env, logger: { info() {}, warn() {}, error() {}, log() {} } as any, limiter: { take: () => true }, ...(dry ? { provider: dry } : {}) });
  if (!api.enabled) throw new Error(`Claude is not configured for the live evaluation: ${api.label}`);
  const log: Logged[] = [];
  const forward = async (route: any) => {
    const u = new URL(route.request().url());
    const raw = route.request().postDataBuffer();
    let q = "";
    if (raw) {
      const msgs = JSON.parse(raw.toString()).messages ?? [];
      let k = msgs.length - 1;
      while (k >= 0 && !(msgs[k].role === "user" && /^APP CONTEXT/.test(msgs[k].content[0]?.text ?? ""))) k -= 1;
      q = k >= 0 ? msgs[k].content[0].text.split("\n\nUSER: ")[1] : "";
      for (const b of msgs.at(-1)?.content ?? []) if (b.type === "tool_result") {
        const e = log.find(x => x.id === b.tool_use_id);
        if (e) { try { e.result = JSON.parse(b.content); } catch { e.result = { raw: b.content }; } e.isError = Boolean(b.is_error); }
      }
    }
    const req: any = Readable.from(raw ? [raw] : []);
    Object.assign(req, { method: route.request().method(), url: u.pathname + u.search, headers: { "content-type": "application/json" }, askClient: "live-eval" });
    let status = 200, headers: any = {}; const parts: Buffer[] = [];
    await api.handle(req, { writeHead(s: number, h: any) { status = s; headers = h ?? {}; }, setHeader() {}, write(c: any) { parts.push(Buffer.from(c)); }, end(b: any) { if (b) parts.push(Buffer.from(b)); } } as any);
    const body = Buffer.concat(parts);
    if (raw && status === 200) for (const b of JSON.parse(body.toString()).content ?? []) if (b.type === "tool_use") log.push({ q, name: b.name, input: b.input, id: b.id });
    await route.fulfill({ status, headers: { "content-type": "application/json", ...headers }, body });
  };
  await page.route("**/api/ifc-spatial/converse/status", forward);
  await page.route("**/api/ifc-spatial/converse", forward);
  return { log, model: api.label as string };
}
const FINALS = new Set(["give_answer", "ask_clarification", "use_twin_feature"]);
const ID_TOKEN = /\b(?:TX|STS|USS|QSS|HM|AP|RTU|UTIL|BUS|GEN|AT|ATS|RS|BT|SCADA|RMU|LP|CB|SW)-[A-Z0-9]{1,4}(?:-[A-Z0-9]+)?\b/g;
/** Run the conversations of one fixture against real Claude; grade every turn; return the measurements. */
async function runLiveEval(page: Page, fixture: "network" | "reports") {
  const list: EvalConversation[] = CONVERSATIONS.filter(c => c.fixture === fixture && (!process.env.SEAGIRT_LIVE_EVAL_ONLY || new RegExp(process.env.SEAGIRT_LIVE_EVAL_ONLY).test(c.id)));
  let twin: any = null;
  if (fixture === "network") await mockSpatial(page, { status: list[0]?.status ?? {} });
  else twin = await reportTwin(page);
  const claude = await liveClaude(page);
  if (fixture === "network") {
    // ACC: TX-M2 has cited inspection findings; the other assets have no linked documents.
    const cite = (p: number) => ({ documentId: "d1", fileName: "TX-M2_Inspection_2026-08-01.pdf", page: p, evidenceText: "Oil seepage at the radiator gasket, larger than in 2025." });
    await page.route("**/api/ifc-spatial/documents/analysis?**", route => {
      const asset = new URL(route.request().url()).searchParams.get("asset");
      const empty = { analysisType: "INSPECTION_HISTORY", modelVersion: "V1", asset: { id: asset }, documents: { linked: 0, analysed: 0, unreadable: 0, byType: {} }, sources: [], inspections: { count: 0, timeline: [], undated: [] }, review: null, outstanding: [], specifications: null, worsening: [], caveats: ["No documents are linked to this asset."] };
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(asset !== "TX-M2" ? empty : {
        analysisType: "INSPECTION_HISTORY", modelVersion: "V1", asset: { id: "TX-M2" }, documents: { linked: 3, analysed: 3, unreadable: 0, byType: { INSPECTION: 2, DATASHEET: 1 } },
        sources: [{ fileName: "TX-M2_Inspection_2026-08-01.pdf", documentType: "INSPECTION", inspectionDate: "2026-08-01" }, { fileName: "TX-M2_Inspection_2025-02-03.pdf", documentType: "INSPECTION", inspectionDate: "2025-02-03" }],
        inspections: { count: 2, timeline: [{ date: "2025-02-03" }, { date: "2026-08-01", restrictions: [{ text: "Load limited to 80% until the gasket is replaced", citation: cite(3) }] }], undated: [] },
        review: { counts: { openFindings: 1, recurringFindings: 1 }, conditionTrend: { text: "Worsening: the gasket leak recorded in 2025 is larger in 2026." },
          concerns: [{ text: "Radiator gasket leak, recurring and worse", citations: [cite(2)] }],
          components: [{ item: "Radiator gasket", open: true, severity: "DEFECT", trend: "WORSENING_WITH_EVIDENCE", recurring: true, latestNote: "Seepage, larger than in 2025", observations: [{ citation: cite(2) }] }],
          nextSteps: [{ text: "Replace the gasket at the next outage window" }], conclusion: null },
        outstanding: [{ action: "Replace radiator gasket", priority: "High", due: "2026-12-15", closure: { status: "NOT_DOCUMENTED" }, citation: cite(3) }],
        specifications: { keyFields: [{ label: "Rating", value: "34.5/13.8 kV, 12 MVA", source: cite(1) }], missing: ["Oil volume", "Impedance"], conflicts: [] }, worsening: [], caveats: [] }) });
    });
  }
  await page.setViewportSize({ width: 1600, height: 900 });
  const results: any[] = [];
  for (const conv of list) {
    await openTwin(page, "&screen=ifc-spatial");
    if (fixture === "network") await ready(page);
    else {
      await page.waitForFunction(() => (window as any).__ifcSpatial?.state().phase === "ready", null, { timeout: 180_000 });
      await page.waitForFunction(() => (window as any).__ifcSpatial.documents.state().summary, null, { timeout: 60_000 });
    }
    await openAsk(page);
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.converse?.on === true, null, { timeout: 30_000 });
    if (conv.select) await page.evaluate(id => (window as any).__ifcSpatial.selectAsset(id), conv.select);
    if (conv.area) await selectAreaAround(page, conv.area);
    const before: Obs[] = [];
    const turns: any[] = [];
    for (const [i, t] of conv.turns.entries()) {
      const t0 = Date.now();
      await askQ(page, t.q);
      await answeredN(page, i + 1 + (conv.area ? 1 : 0)).catch(() => {});
      const ms = Date.now() - t0;
      const st = (await spatial(page)).network;
      const mine = claude.log.filter(x => x.q === t.q);
      const o: Obs = { q: t.q, calls: mine.filter(x => !FINALS.has(x.name)).map(({ name, input, result, isError }) => ({ name, input, result, isError })),
        final: (({ name, input }: any) => ({ name, input }))(mine.filter(x => FINALS.has(x.name)).at(-1) ?? { name: null, input: null }), kind: st.converse?.last?.kind ?? null,
        ms, usage: st.converse?.last?.usage ?? null, askIds: [...(st.askIds ?? [])], ctx: st.converse?.context ?? null };
      if (!o.final?.name) o.final = null;
      const problems: string[] = [];
      if (o.kind === "error" || !o.kind) problems.push("Claude did not finish the turn (the rules answered instead)");
      if (t.tools && !o.calls.some(c => t.tools!.includes(c.name))) problems.push(`expected one of ${t.tools.join(", ")}; called ${o.calls.map(c => c.name).join(", ") || "nothing"}`);
      const forbidden = o.calls.filter(c => t.notTools?.includes(c.name)).map(c => c.name);
      if (forbidden.length) problems.push(`called ${forbidden.join(", ")}`);
      const want = t.final ?? "answer|feature";
      const clarOk = want === "any" || want.split("|").includes(o.kind ?? "");
      if (!clarOk) problems.push(`ended as ${o.kind}, expected ${want}`);
      try { problems.push(...(t.check?.(o, before) ?? [])); } catch (error) { problems.push(`check failed: ${(error as Error).message}`); }
      // Grounding: every asset id the answer names was returned by a tool or is in the app context.
      const seen = JSON.stringify([before.map(b => b.calls.map(c => c.result)), o.calls.map(c => c.result), before.map(b => b.ctx), o.ctx, conv.select ?? null]);
      const said = [...new Set([...(o.final?.input?.assetIds ?? []), ...String(o.final?.input?.message ?? "").match(ID_TOKEN) ?? []])];
      const unsupported = said.filter(id => !seen.includes(`"${id}"`) && !seen.includes(id) && !t.q.includes(id));
      const message = String(o.final?.input?.message ?? o.final?.input?.question ?? "");
      const notAnswerable = t.answerable !== false && /\b(can(no|['’])t|unable to) (determine|answer|tell)\b|not answerable/i.test(message);
      turns.push({ q: t.q, category: t.category, reference: Boolean(t.reference), passed: problems.length === 0, problems, toolsOk: !problems.some(p => /^expected one of|^called /.test(p)),
        clarificationOk: clarOk, expectedClarification: want === "clarification", kind: o.kind, tools: o.calls.map(c => c.name), toolCalls: o.calls.length, rounds: o.usage?.rounds ?? null, ms,
        usage: o.usage, unsupported, notAnswerable, cites: /\.pdf\b/i.test(message + JSON.stringify(o.final?.input?.limitations ?? [])), message: message.slice(0, 600) });
      before.push(o);
    }
    results.push({ id: conv.id, fixture, passed: turns.every(x => x.passed), turns });
  }
  return { model: claude.model, results, gmailSent: twin?.gmailSent?.length ?? 0 };
}
/** Measurements over the graded turns (counts, not guesses): accuracy by kind of check, latency, tokens, cost. */
function evalSummary(runs: any[]) {
  const all = runs.flatMap(r => r.results);
  const turns = all.flatMap((c: any) => c.turns);
  const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : null);
  const share = (xs: any[], f: (x: any) => boolean) => ({ passed: xs.filter(f).length, of: xs.length, pct: pct(xs.filter(f).length, xs.length) });
  const lat = turns.map((t: any) => t.ms).sort((a: number, b: number) => a - b);
  const q = (p: number) => lat[Math.min(lat.length - 1, Math.floor(p * lat.length))] ?? null;
  const tok = turns.reduce((s: any, t: any) => ({ in: s.in + (t.usage?.in ?? 0), cached: s.cached + (t.usage?.cached ?? 0), out: s.out + (t.usage?.out ?? 0) }), { in: 0, cached: 0, out: 0 });
  const p = prices(process.env);
  const cost = (tok.in * p.in + tok.cached * p.cached + tok.out * p.out) / 1e6;
  const withTools = turns.filter((t: any) => t.toolCalls > 0);
  return {
    turns: turns.length, conversations: all.length,
    turnsPassed: share(turns, (t: any) => t.passed),
    toolSelection: share(turns, (t: any) => t.toolsOk),
    referenceResolution: share(turns.filter((t: any) => t.reference), (t: any) => t.passed),
    multiStepCompletion: share(all, (c: any) => c.passed),
    clarificationAppropriate: share(turns, (t: any) => t.clarificationOk),
    unsupportedIdClaims: turns.reduce((n: number, t: any) => n + t.unsupported.length, 0),
    notAnswerableResponses: turns.filter((t: any) => t.notAnswerable).length,
    evidenceAttributionDocTurns: share(turns.filter((t: any) => t.category === "document"), (t: any) => t.cites),
    reportToEmail: share(all.filter((c: any) => /^R1/.test(c.id)), (c: any) => c.passed),
    byCategory: Object.fromEntries([...new Set(turns.map((t: any) => t.category))].map(cat => [cat, share(turns.filter((t: any) => t.category === cat), (t: any) => t.passed)])),
    latencyMs: { p50: q(0.5), p90: q(0.9), max: lat.at(-1) ?? null },
    toolCallsPerTurn: withTools.length ? Math.round((withTools.reduce((s: number, t: any) => s + t.toolCalls, 0) / withTools.length) * 10) / 10 : 0,
    roundsPerTurn: turns.length ? Math.round((turns.reduce((s: number, t: any) => s + (t.rounds ?? 0), 0) / turns.length) * 10) / 10 : 0,
    tokens: tok, estimatedCostUsd: Math.round(cost * 1000) / 1000, pricesPerMTok: p,
    emailsSent: runs.reduce((n, r) => n + (r.gmailSent ?? 0), 0),
  };
}
const askQ = async (page: Page, q: string) => { await page.fill(".isp-askbar input", q); await page.press(".isp-askbar input", "Enter"); };
/** The n-th answer is on screen and finished. */
const answeredN = (page: Page, n: number) => page.waitForFunction(k => document.querySelectorAll(".isp-askp-chat .isp-turn").length >= k && (window as any).__ifcSpatial.state().network.answer?.status !== "loading"
  && document.querySelector(".isp-askp-chat .isp-turn:last-child .tw-say"), n, { timeout: 150_000 });
/** Select a rectangle around assets (the Select Area result, without drawing it). */
async function selectAreaAround(page: Page, ids: string[], padDeg = 0.0004) {
  const ring = await page.evaluate(([list, m]) => {
    const pts = (list as string[]).map(id => (window as any).__ifcSpatial.area.lonLat(id)).filter(Boolean);
    const lo = pts.map((p: any) => p.lon), la = pts.map((p: any) => p.lat), d = m as number;
    return [[Math.min(...lo) - d, Math.min(...la) - d], [Math.max(...lo) + d, Math.min(...la) - d], [Math.max(...lo) + d, Math.max(...la) + d], [Math.min(...lo) - d, Math.max(...la) + d]];
  }, [ids, padDeg]);
  await page.evaluate(r => (window as any).__ifcSpatial.area.select(r, "RECTANGLE"), ring);
  await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.area, null, { timeout: 30_000 });
  return (await spatial(page)).network.area;
}
/** The network fixture with a scripted Claude, the Ask panel open. */
async function converseTwin(page: Page, scripts: Script[], { status = {} as Record<string, Record<string, string>> } = {}) {
  const calls = await mockSpatial(page, { status });
  const claude = await scriptedClaude(page, scripts);
  await page.setViewportSize({ width: 1600, height: 900 });
  await openTwin(page, "&screen=ifc-spatial");
  await ready(page);
  await openAsk(page);
  await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.converse?.on === true, null, { timeout: 30_000 });
  return Object.assign(claude, { mock: calls });
}
const NO_POWER = { PowerStatus: "No power", StatusDate: "2026-11-28" };
const DEGRADED = { PowerStatus: "Powered", StatusFlag: "Overheating", StatusDate: "2026-11-28" };
const answer = (message: string, more: any = {}): Call => ["give_answer", { message, ...more }];
const ids = (r: any) => (r?.items ?? []).map((x: any) => x.id);

test.describe("IFC Spatial Twin", () => {
  test.setTimeout(150_000);

  test("1 its own screen and Cesium viewer; the twin's outage survives; no Autodesk Viewer", async ({ page }) => {
    const calls = await mockSpatial(page);
    await openTwin(page);
    await page.evaluate(() => (window as any).__seagirt.ask("What happens if Transformer T1 goes offline?"));
    await page.waitForFunction(() => (window as any).__seagirt.state().scenario);
    const before = await page.evaluate(() => (window as any).__seagirt.state());

    await page.click('.sg-rail-item[data-tab="ifc-spatial"]');
    await ready(page);
    const s = await spatial(page);
    expect(s.phase).toBe("ready");
    expect(s.modelLoaded).toBe(true);
    expect(s.primitives).toBe(1);
    expect(page.url()).not.toContain("screen=");   // the default screen: ?demo=seagirt alone opens it
    await expect(page.locator(".isp .cesium-widget")).toHaveCount(1);
    await expect(page.locator("#cesiumContainer")).toBeHidden();
    for (const chrome of [".sg-top", ".sg-panel", ".sg-ask"]) await expect(page.locator(chrome)).toBeHidden();
    await expect(page.locator(".isp-conv")).toContainText("Geometry converted");
    // Nothing saved for this version: it starts aligned to the terminal, not at the file's georeferencing.
    await expect(page.locator(".isp-place")).toHaveText("User calibrated · aligned to terminal");
    // Google 3D is the default base map; when it cannot load, the simple map stays and the switch says why.
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().base.note);
    expect((await spatial(page)).base).toMatchObject({ map: "simple", google: false });
    await expect(page.locator('[data-base="simple"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-base="google"]')).toHaveAttribute("data-tip", /could not be loaded/);
    expect(await page.locator(".adsk-viewing-viewer, .ifx").count()).toBe(0);
    expect(calls.viewerSdk).toBe(0);

    await page.click(`.sg-rail-item[data-tab="${before.tab}"]`);
    await expect(page.locator(".isp")).toBeHidden();
    await expect(page.locator("#cesiumContainer")).toBeVisible();
    const after = await page.evaluate(() => (window as any).__seagirt.state());
    expect(after.screen).toBe("twin");
    expect(page.url()).toContain("screen=twin");   // a reload stays on the map
    expect(after.scenario).toEqual(before.scenario);
    expect(after.investigation?.title).toBe(before.investigation?.title);
    expect(after.markerStatus).toEqual(before.markerStatus);
    expect((await spatial(page)).viewerAlive).toBe(false);
    expect(await page.locator(".cesium-widget").count()).toBe(1);
  });

  test("2 3D geometry (a layer): picking identifies the IFC element by GlobalId; a network element opens its asset", async ({ page }) => {
    await mockSpatial(page);
    await openTwin(page, "&screen=ifc-spatial");
    await ready(page);
    // The IFC model from ACC is on by default, as a wireframe under the network overlay.
    expect((await spatial(page)).layers.geometry).toBe(true);
    expect((await spatial(page)).modelLoaded).toBe(true);
    await expect(page.locator('[data-toggle="show"]')).toHaveAttribute("aria-pressed", "true");
    // The network overlay is drawn over the geometry and would take these clicks: hide it for this test.
    await page.click('[data-act="more"]');
    await page.click(".isp-more-panel summary:has-text('More layers')");
    await page.locator('[data-layer="network"]').uncheck({ force: true });
    await page.click('[data-act="more"]');
    // Picking hits drawn pixels: in wireframe a click inside an element's box falls between its edges.
    await page.locator('[data-toggle="wireframe"]').dispatchEvent("click"); // hidden from the header, still wired
    await expect(page.locator('[data-toggle="wireframe"]')).toHaveAttribute("aria-pressed", "false");
    expect((await spatial(page)).selectable).toBe(2);
    await page.evaluate(g => (window as any).__ifcSpatial.select(g), BOARD);
    await page.waitForTimeout(1500);
    await page.click('.isp-right:not(.isp-net-panel) [data-act="clear"]');
    await clickElement(page, BOARD);
    const s = await spatial(page);
    expect(s.selected).toMatchObject({ globalId: BOARD, ifcClass: "IfcElectricDistributionBoard", name: "SW-T Test switchboard" });
    await expect(page.locator(".isp-right:not(.isp-net-panel)")).toContainText(BOARD);
    await page.click('.isp-right:not(.isp-net-panel) [data-act="isolate"]');
    expect((await spatial(page)).isolated).toBe(true);
    await page.click('.isp-right:not(.isp-net-panel) [data-act="clear"]');
    await expect(page.locator(".isp-right:not(.isp-net-panel)")).toBeHidden();
    // The transformer has a NetworkID: picking its geometry opens it as a network asset. Bring it into view first.
    await page.evaluate(g => (window as any).__ifcSpatial.select(g), TX);
    await page.waitForTimeout(1500);
    await page.click('.isp-right:not(.isp-net-panel) [data-act="clear"]');
    for (let attempt = 0; attempt < 8 && (await spatial(page)).network?.selectedId !== "TX-T"; attempt += 1) {
      const p = await page.evaluate(g => (window as any).__ifcSpatial.screenPositionOf(g), TX);
      await page.mouse.click(p.x, p.y);
      await page.waitForTimeout(500);
    }
    expect((await spatial(page)).network.selectedId).toBe("TX-T");
    await expect(page.locator(".isp-net-panel")).toContainText("TX-T");
  });

  test("3 switching models replaces the model, one at a time", async ({ page }) => {
    const calls = await mockSpatial(page);
    await openTwin(page, "&screen=ifc-spatial");
    await ready(page);
    await page.click('[data-act="more"]');
    await page.selectOption(".isp-select", "seagirt_power_network_display.ifc");
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().manifest?.key === "b".repeat(24) && (window as any).__ifcSpatial.state().phase === "ready");
    const s = await spatial(page);
    expect(s.primitives).toBe(1);
    expect(calls.prepare).toEqual(["seagirt_power_network.ifc", "seagirt_power_network_display.ifc"]);
    expect(page.url()).toContain("model=seagirt_power_network_display.ifc");
  });

  test("4 placement: a new version starts aligned to the terminal; edits become user-calibrated, save per model version, reset to the file's georeferencing", async ({ page }) => {
    const calls = await mockSpatial(page);
    await openTwin(page, "&screen=ifc-spatial");
    await ready(page);
    const reference = JSON.parse(readFileSync(new URL("../../../public/data/seagirt/ifc-reference-alignment.json", import.meta.url), "utf8")).placement;
    // Nothing saved: the documented terminal alignment, not saved until the user saves it.
    expect((await spatial(page)).placement).toMatchObject({ mode: "USER_CALIBRATED", lon: reference.lon, lat: reference.lat, headingDeg: reference.headingDeg, scale: reference.scale });
    expect(calls.put.length).toBe(0);
    const before = (await spatial(page)).modelMatrix;
    await page.click('[data-act="more"]');
    await page.click('[data-act="placement"]');
    await page.click('[data-act="more"]');
    await page.fill('[data-p="headingDeg"]', "-35");
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().placement.headingDeg === -35);
    expect((await spatial(page)).modelMatrix).not.toEqual(before);
    await expect(page.locator(".isp-place")).toHaveText("User calibrated");
    await page.click('[data-act="savePlacement"]');
    await expect.poll(() => calls.put.length).toBe(1);
    expect(calls.put[0]).toMatchObject({ mode: "USER_CALIBRATED", headingDeg: -35, scale: reference.scale });
    // "Align to terminal" applies the committed reference calibration, still labelled user-calibrated.
    await page.click('[data-act="alignReference"]');
    await page.waitForFunction(h => Math.abs((window as any).__ifcSpatial.state().placement.headingDeg - h) < 1e-6, reference.headingDeg);
    expect((await spatial(page)).placement).toMatchObject({ mode: "USER_CALIBRATED", lon: reference.lon, lat: reference.lat, scale: reference.scale });
    await expect(page.locator(".isp-place")).toHaveText("User calibrated · aligned to terminal");
    await expect(page.locator(".isp-ref")).toContainText("OpenStreetMap");
    await page.click('[data-act="resetPlacement"]');
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().placement.mode === "IFC_GEOREFERENCED");
    expect(calls.del).toBe(1);
    expect((await spatial(page)).modelMatrix).not.toEqual(before);
  });

  test("5 errors are shown as errors, with no geometry put in their place", async ({ page }) => {
    await mockSpatial(page, { prepareError: { status: 422, code: "INVALID_IFC", message: "The file is not an IFC STEP file (no ISO-10303-21 header)." } });
    await openTwin(page, "&screen=ifc-spatial");
    await ready(page);
    await expect(page.locator(".isp-error h2")).toHaveText("Not a valid IFC file");
    await expect(page.locator(".isp-error")).toContainText("INVALID_IFC");
    expect((await spatial(page)).primitives).toBe(0);

    await page.unrouteAll({ behavior: "ignoreErrors" });
    await mockSpatial(page, { signedIn: false });
    await openTwin(page, "&screen=ifc-spatial");
    await ready(page);
    await expect(page.locator(".isp-error h2")).toHaveText("Sign in to Autodesk");
    await expect(page.locator(".isp-error a")).toHaveAttribute("href", /\/api\/aps\/login\?returnTo=/);
  });

  test("6 the IFC network, drawn mock-style: status tiles, a what-if scenario, restore by switching", async ({ page }) => {
    await mockSpatial(page);
    await openTwin(page, "&screen=ifc-spatial");
    await ready(page);
    const counts = (await spatial(page)).network.counts;
    expect(counts.routes).toBe(65);
    expect(counts.symbols).toBeGreaterThan(50);
    expect(counts.control).toBe(15);
    await expect(page.locator(".isp-tiles")).toContainText("12/12");
    await expect(page.locator(".isp-tiles")).toContainText("420/420");
    await expect(page.locator(".isp-scenario-pill")).toBeHidden();
    // No Assets panel by default; the network is shown (ready() turned it on).
    await expect(page.locator('[data-act="network"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".isp-assets")).toBeHidden();
    // The Assets workspace lists the network with live states; search narrows it; a row selects.
    await page.click('[data-ws="assets"]');
    expect((await spatial(page)).network.workspace).toBe("assets");
    await expect(page.locator(".isp-arow")).toHaveCount(137, { timeout: 10000 }); // 136 from the IFC network + the 3D fixture's test transformer
    await page.fill(".isp-asearch", "STS-05");
    await expect(page.locator('.isp-arow[data-asset="STS-05"]')).toHaveCount(1);
    await expect(page.locator(".isp-arow")).not.toHaveCount(137);
    await page.click('.isp-arow[data-asset="STS-05"]');
    expect((await spatial(page)).network.selectedId).toBe("STS-05");
    await expect(page.locator(".isp-chain")).toContainText("TX-M1");
    await expect(page.locator(".isp-chain")).toContainText("QSS-C");
    // × closes the supply popup; selecting another asset shows it again.
    await page.click('.isp-chain [data-act="supplyClose"]');
    await expect(page.locator(".isp-chain")).toBeHidden();
    await page.fill(".isp-asearch", "STS-04");
    await page.click('.isp-arow[data-asset="STS-04"]');
    await expect(page.locator(".isp-chain")).toBeVisible();
    await expect(page.locator(".isp-chain")).toContainText("STS-04");
    await page.fill(".isp-asearch", "");
    await page.click('[data-act="more"]');
    const route = await page.evaluate(() => (window as any).__ifcSpatial.routeInfo("AP-03"));
    expect(route.points).toBeGreaterThanOrEqual(2);
    expect(Number.isFinite(route.first[0])).toBe(true);

    await page.click('[data-scenario="txm2"]');
    await page.click('[data-act="more"]');   // close the menu: the simulation panel is under it
    await expect(page.locator(".isp-tiles")).toContainText("8/12");
    // The Outage Simulation panel on the right: the failed asset, simulated vs reported, the consumers without
    // power. Ask the Twin stays collapsed and no banner repeats it.
    await expect(page.locator(".isp-sim-asset")).toContainText("TX-M2");
    await expect(page.locator(".isp-sim-pill.is-sim")).toContainText("Simulated");
    await expect(page.locator(".isp-sim-m.is-bad b")).toHaveText("15");
    await expect(page.locator(".isp-sim-tabs .isp-tab")).toHaveText(["Overview", "Connections", "Properties", /^Documents/]);
    await expect(page.locator(".isp-scenario-pill")).toBeHidden();
    await expect(page.locator(".isp-ask")).toHaveClass(/is-collapsed/);
    expect((await spatial(page)).network.nodeStates["STS-12"]).toBe("dead");
    expect((await spatial(page)).network.nodeStates.OPS, "the ops building rides through on GEN-1").toBe("backup");
    // The counts are clickable: each shows its own list.
    await page.click('.isp-sim-m[data-sim-list="substations"]', { force: true });
    await expect(page.locator(".isp-sim-card.is-list h3")).toContainText("Substations Affected");
    await page.click('.isp-sim-m[data-sim-list="consumers"]', { force: true });
    await page.click('.isp-sim [data-act="simAll"]', { force: true });
    await expect(page.locator('.isp-sim-row[data-sim-asset="STS-12"]')).toHaveCount(1);
    await expect(page.locator('.isp-sim-row[data-sim-asset="STS-01"]')).toHaveCount(0);
    // The mock's restore options: BT-1 restores all but overloads TX-M1; AT-2 brings back the east cranes.
    await expect(page.locator(".isp-restore")).toContainText("Close BT-1");
    await expect(page.locator(".isp-opt", { hasText: "Close BT-1" })).toContainText("overloads TX-M1");
    await page.click('[data-act="more"]');   // the restore options are in the menu
    await page.click('[data-close="AT-2"]');
    await page.click('[data-act="more"]');
    await expect(page.locator(".isp-tiles")).toContainText("12/12");
    expect((await spatial(page)).network.selectedId).toBe("AT-2");
    await page.click(".isp-sim-reset", { force: true });
    await expect(page.locator(".isp-sim")).toHaveCount(0);
    expect((await spatial(page)).network.scenario).toBeNull();
  });

  test("7 Ask the Twin on the IFC network: typed, from the question bank, and from a symbol on the map", async ({ page }) => {
    test.setTimeout(300_000);
    await mockSpatial(page);
    await openTwin(page, "&screen=ifc-spatial");
    await ready(page);
    await openAsk(page);
    await page.fill(".isp-askbar input", "Which transformer supplies power to Crane STS-05?");
    await page.press(".isp-askbar input", "Enter");
    await expect(page.locator(`${ANSWER} .tw-say`)).toContainText("Main transformer TX-M1 supplies STS-05");
    expect((await spatial(page)).network.result.intent).toBe("UPSTREAM_TYPE");

    await page.click('.isp-askbar [data-act="bank"]');
    await expect(page.locator(".isp-bankq")).toHaveCount(30);
    // Forced: under load Cesium starves the frames Playwright's stability check waits for.
    await page.click(".isp-bank summary:has-text('Power Outage')", { force: true });
    await page.click(".isp-bankq:has-text('Which cranes will lose power if cable AP-03 fails?')", { force: true });
    // Asked in the conversation: answered there (counts and every affected asset); no simulation panel opens.
    await expect(page.locator(`${ANSWER} .tw-say`)).toContainText("2 consumers lose power");
    await expect(page.locator(`${ANSWER} .tw-metric.is-bad b`)).toHaveText("2");
    await expect(page.locator(`${ANSWER} .tw-crow`)).toHaveCount(2);
    await expect(page.locator(`${ANSWER} .tw-crow`).first()).toContainText("No power (simulated)");
    await expect(page.locator(".isp-sim")).toHaveCount(0);
    expect((await page.evaluate(() => (window as any).__ifcSpatial.state().network.sim)).consumers.sort()).toEqual(["STS-03", "STS-04"]);
    expect((await spatial(page)).network.nodeStates["AP-03"]).toBe("off");
    await page.click(`${ANSWER} [data-act="simReset"]`, { force: true });
    expect((await spatial(page)).network.scenario).toBeNull();

    // A real click on a symbol on the map: first bring it into view (the status cards cover the right edge).
    await page.evaluate(() => (window as any).__ifcSpatial.selectAsset("QSS-C"));
    await page.waitForTimeout(1500);
    await page.click('.isp-net-panel [data-act="netClear"]', { timeout: 10_000 }).catch(() => {});
    for (let attempt = 0; attempt < 8 && (await spatial(page)).network.selectedId !== "QSS-C"; attempt += 1) {
      const p = await page.evaluate(() => (window as any).__ifcSpatial.assetScreenPosition("QSS-C"));
      await page.mouse.click(p.x, p.y);
      await page.waitForTimeout(500);
    }
    expect((await spatial(page)).network.selectedId).toBe("QSS-C");
    await expect(page.locator(".isp-chain")).toContainText("BUS-A");
    await expect(page.locator(".isp-net-panel")).toContainText("Quay switching station Centre");
    await page.click('.isp-net-panel [data-inv="DOWNSTREAM"]');
    await expect(page.locator(ANSWER)).toContainText("Quay switching station Centre");
    expect((await spatial(page)).network.result.intent).toBe("DOWNSTREAM");
  });

  test("8 ACC version check: a new version is loaded in place and what it leaves without power is highlighted", async ({ page }) => {
    const calls = await mockSpatial(page);
    await openTwin(page, "&screen=ifc-spatial");
    await ready(page);
    await expect(page.locator(".isp-sync")).toContainText("ACC v1");
    // Version 1: the network is fully supplied; only the 3D fixture's test transformer, connected to nothing, has no power.
    expect((await spatial(page)).network.unpowered).toEqual(["TX-T"]);
    // Power Status starts collapsed in the header; open it.
    await expect(page.locator(".isp-ops")).toBeHidden();
    await page.click(".isp-power");
    await expect(page.locator(".isp-ops-alerts h3")).toHaveText(/^Active Alerts\s*1$/);

    // Nothing new: the check re-reads ACC and keeps the model.
    await page.evaluate(() => (window as any).__ifcSpatial.checkForUpdate());
    expect(calls.refreshes).toBe(1);
    expect(calls.prepare).toHaveLength(1);
    await expect(page.locator(".isp-sync")).toContainText("checked");

    // ACC now has version 2, with AP-03 disconnected.
    calls.version = 2;
    await page.evaluate(() => (window as any).__ifcSpatial.checkForUpdate());
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().sync.version === 2 && (window as any).__ifcSpatial.state().phase === "ready");
    expect(calls.prepare).toHaveLength(2);
    await expect(page.locator(".isp-sync")).toContainText("ACC v2 (was v1)");
    const s = await spatial(page);
    for (const id of ["AP-03", "STS-03", "STS-04"]) expect(s.network.unpowered).toContain(id);
    expect(s.network.nodeStates["STS-03"]).toBe("dead");
    expect(s.network.scenario, "the model's own state, not a simulation").toBeNull();
    // Power Status and Active Alerts follow the new version; a card selects its asset.
    await expect(page.locator('.isp-ops-row[data-ops-status="NO_POWER"] b')).toHaveText(String((await spatial(page)).ops.summary.counts.NO_POWER));
    await expect(page.locator('[data-ops-alert="STS-03"]')).toBeVisible();
    await page.click('[data-ops-alert="STS-03"]');
    expect((await spatial(page)).network.selectedId).toBe("STS-03");
    await expect(page.locator('[data-ops-alert="STS-03"]')).toHaveClass(/is-selected/);
    // The header's Power Status chip hides the cards and stays in the header; a second click brings them back.
    await expect(page.locator(".isp-power")).toContainText("Powered");
    await page.click(".isp-power");
    await expect(page.locator(".isp-ops")).toBeHidden();
    await expect(page.locator(".isp-power")).toBeVisible();
    await expect(page.locator(".isp-power")).toHaveAttribute("aria-expanded", "false");
    await page.click(".isp-power");
    await expect(page.locator(".isp-ops")).toBeVisible();
  });

  test("9 compare versions: the real V1 and V2, side by side, with the changes the server computed", async ({ page }) => {
    test.setTimeout(400_000);
    // The real server routes and converter, with the two real files standing in for ACC's versions.
    const { createIfcSpatialApi } = await import("../server/ifcSpatial/api.mjs");
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { Readable } = await import("node:stream");
    const bytes = [readFileSync(new URL("../tests/fixtures/ifc/seagirt-compare-v1.ifc", import.meta.url)), readFileSync(new URL("../tests/fixtures/ifc/seagirt-compare-v2.ifc", import.meta.url))];
    const ids = ["urn:v?version=1", "urn:v?version=2"];
    const files = { hub: { id: "h" }, project: { id: "p", name: "Seagirt" }, files: [{ fileName: "seagirt_power_network.ifc", itemId: "urn:item", tipVersionId: ids[1],
      versions: [{ id: ids[1], versionNumber: 2, createTime: "2026-11-24T06:11:00Z", createUserName: "Test User" }, { id: ids[0], versionNumber: 1, createTime: "2026-11-23T07:24:00Z", createUserName: "Test User" }] }] };
    const api = createIfcSpatialApi({ aps: { dataClient: () => ({}), projectFiles: async () => files }, cacheDir: mkdtempSync(join(tmpdir(), "ifc-e2e-")), logger: { info() {}, warn() {}, error() {} },
      download: async (_c: unknown, _p: unknown, versionId: string) => ({ bytes: bytes[ids.indexOf(versionId)] }) });
    await page.route(/googleapis\.com/, route => route.abort());
    await page.route("**/api/ifc-spatial/**", async route => {
      const u = new URL(route.request().url());
      const req: any = Readable.from([]);
      Object.assign(req, { method: route.request().method(), url: u.pathname + u.search, headers: {} });
      let status = 200, headers: any = {}, body: any = "";
      await api.handle(req, { writeHead(s: number, h: any) { status = s; headers = h; }, end(b: any) { body = b ?? ""; } } as any);
      await route.fulfill({ status, headers, body: Buffer.isBuffer(body) ? body : String(body) });
    });
    await openTwin(page, "&screen=ifc-spatial");
    await page.waitForFunction(() => (window as any).__ifcSpatial?.state().phase === "ready", null, { timeout: 180_000 });
    const cmp = () => page.evaluate(() => (window as any).__ifcSpatial.compare.state());

    // The dialog: this file's versions from ACC, previous vs latest by default, two different ones required.
    await page.click('[data-act="compare"]');
    await expect(page.locator(".isp-cmp-dialog select[name=base] option")).toHaveCount(2);
    await expect(page.locator(".isp-cmp-dialog select[name=base]")).toHaveValue("1");
    await expect(page.locator(".isp-cmp-dialog select[name=target]")).toHaveValue("2");
    await page.selectOption(".isp-cmp-dialog select[name=base]", "2");
    await page.click(".isp-cmp-dialog button[type=submit]");
    await expect(page.locator("[data-cmp-msg]")).toHaveText("Choose two different versions.");
    await page.selectOption(".isp-cmp-dialog select[name=base]", "1");
    await page.click(".isp-cmp-dialog button[type=submit]");
    await page.waitForFunction(() => { const c = (window as any).__ifcSpatial.compare.state(); return c.summary && !c.busy && c.models.every(Boolean); }, null, { timeout: 300_000 });
    let c = await cmp();
    expect(c.summary).toMatchObject({ added: 4, moved: 1, modified: 2, removed: 0, total: 7 }); // TX-M2's status note is a status update, not a change
    expect(c.changes.filter((x: any) => x.status === "ADDED" && x.kind === "light").map((x: any) => x.networkId)).toEqual(["HM-12", "HM-13"]);
    await expect(page.locator(".isp-dc-total")).toHaveText("7 changes");
    expect(c.mode, "opens in All Changes").toBe("all");
    await expect(page.locator(".isp-dc-row")).toHaveCount(7);
    await expect(page.locator(".isp-cmp-pane[data-side='0'] .isp-cmp-tag")).toContainText("Version 1");
    await expect(page.locator(".isp-cmp-pane[data-side='1'] .isp-cmp-tag")).toContainText("Version 2");
    await expect(page.locator(".isp")).toHaveClass(/is-comparing/);
    expect(c.markers[1]).toBeGreaterThanOrEqual(6);

    // Selecting the moved asset: Focus on Change, its old and new location and the distance.
    const moved = c.changes.find((x: any) => x.status === "MOVED");
    await page.click(`.isp-dc-row[data-cmp-select="${moved.globalId}"]`);
    await expect(page.locator(".isp-dc-detail")).toContainText("Movement515 m");
    await expect(page.locator(".isp-dc-detail")).toContainText("Previous location");
    expect((await cmp()).selected).toBe(moved.globalId);
    expect((await cmp()).mode).toBe("focus");
    await page.click('[data-cmp="back"]');
    expect((await cmp()).mode).toBe("all");
    await page.click(`.isp-dc-row[data-cmp-select="${moved.globalId}"]`);
    await page.waitForTimeout(1500);

    // Camera sync, both ways; then unlocked.
    const same = async () => { const [a, b] = await page.evaluate(() => [0, 1].map(i => (window as any).__ifcSpatial.compare.camera(i))); return a.position.every((v: number, i: number) => Math.abs(v - b.position[i]) < 0.01); };
    await page.evaluate(() => (window as any).__ifcSpatial.compare.zoom(0, 80));
    await expect.poll(same, { timeout: 30_000 }).toBe(true);
    await page.evaluate(() => (window as any).__ifcSpatial.compare.zoom(1, -60));
    await expect.poll(same, { timeout: 30_000 }).toBe(true);
    await page.locator('[data-cmp-opt="sync"]').uncheck();
    await page.evaluate(() => (window as any).__ifcSpatial.compare.zoom(0, 50));
    await page.waitForTimeout(800);
    expect(await same()).toBe(false);
    await page.locator('[data-cmp-opt="sync"]').check();
    await expect.poll(same, { timeout: 30_000 }).toBe(true);

    // A click on a change marker in the updated view selects that change.
    await page.click('[data-cmp="reset"]');
    await page.waitForTimeout(2500);
    // The change whose marker is furthest from the others, so the click cannot land on a neighbour
    // (at the terminal alignment HM-12's marker sits on the end of the new cable L6e).
    const onScreen = await page.evaluate(ids => ids.map((g: string) => ({ g, p: (window as any).__ifcSpatial.compare.screenPosition(g, 1) })).filter((x: any) => x.p),
      c.changes.filter((x: any) => x.status !== "REMOVED").map((x: any) => x.globalId));
    const gap = (x: any) => Math.min(...onScreen.filter((y: any) => y !== x).map((y: any) => Math.hypot(x.p.x - y.p.x, x.p.y - y.p.y)));
    const target = onScreen.reduce((best: any, x: any) => (gap(x) > gap(best) ? x : best)).g;
    for (let i = 0; i < 6 && (await cmp()).selected !== target; i += 1) {
      const p = await page.evaluate(g => (window as any).__ifcSpatial.compare.screenPosition(g, 1), target);
      if (p) await page.mouse.click(p.x, p.y);
      await page.waitForTimeout(600);
    }
    expect((await cmp()).selected).toBe(target);

    // Filters and modes.
    await page.click('[data-cmp-mode="all"]');
    await page.click('.isp-dc-chip[data-cmp-filter="ADDED"]');
    await expect(page.locator(".isp-dc-row")).toHaveCount(4);
    await page.click('[data-cmp-mode="full"]');
    expect((await cmp()).mode).toBe("full");

    // Switching versions: V2 against V1 reverses the change set.
    await page.click('[data-cmp="dialog"]');
    await page.selectOption(".isp-cmp-dialog select[name=base]", "2");
    await page.selectOption(".isp-cmp-dialog select[name=target]", "1");
    await page.click(".isp-cmp-dialog button[type=submit]");
    await page.waitForFunction(() => { const s = (window as any).__ifcSpatial.compare.state(); return s.base === 2 && s.summary && !s.busy && s.models.every(Boolean); }, null, { timeout: 300_000 });
    c = await cmp();
    expect(c.summary).toMatchObject({ added: 0, removed: 4, moved: 1 });

    // Exit: the screen as it was.
    await page.click('[data-cmp="exit"]');
    expect((await cmp()).active).toBe(false);
    await expect(page.locator(".isp")).not.toHaveClass(/is-comparing/);
    await expect(page.locator(".isp-cmp")).toBeHidden();
    expect((await spatial(page)).phase).toBe("ready");
    await openAsk(page);
  });

  test("10 asset documentation: ACC Docs PDFs linked to assets, the Documents tab, preview, download and manual linking", async ({ page }) => {
    test.setTimeout(300_000);
    const { createIfcSpatialApi } = await import("../server/ifcSpatial/api.mjs");
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { Readable } = await import("node:stream");
    // A stand-in for ACC Docs: the documentation folder with a few category folders.
    const tree: Record<string, { folders: { id: string; name: string }[]; files: string[] }> = {
      top: { folders: [{ id: "docs", name: "Asset Documentation" }], files: [] },
      docs: { folders: [{ id: "f1", name: "01_Substations" }, { id: "f11", name: "11_Cables_480V" }], files: ["00_Asset_register.pdf"] },
      f1: { folders: [], files: ["USS-1_Substation.pdf", "USS-1_RMU.pdf", "MSS_Substation.pdf"] },
      f11: { folders: [], files: ["L1_Cable.pdf", "X-99_Cable.pdf"] },
    };
    const client = { async getAll(path: string) {
      const id = decodeURIComponent(/folders\/([^/]+)\/contents/.exec(path)![1]);
      const node = tree[id] ?? { folders: [], files: [] };
      return { data: [...node.folders.map(f => ({ type: "folders", id: f.id, attributes: { displayName: f.name } })),
        ...node.files.map(f => ({ type: "items", id: `urn:item:${f}`, attributes: { displayName: f }, relationships: { tip: { data: { id: `urn:v:${f}?version=1` } } }, links: { webView: { href: `https://acc.autodesk.com/docs/files/projects/p?entityId=${f}` } } }))],
        included: node.files.map(f => ({ type: "versions", id: `urn:v:${f}?version=1`, attributes: { name: f, versionNumber: 1, fileType: "pdf", storageSize: 2048, lastModifiedTime: "2026-11-24T08:53:00Z" } })) };
    } };
    const model = readFileSync(new URL("../tests/fixtures/ifc/seagirt-compare-v2.ifc", import.meta.url));
    const v = "urn:model?version=3";
    const files = { hub: { id: "h" }, project: { id: "b.p", name: "Seagirt" }, topFolders: [{ id: "top", name: "Project Files" }],
      files: [{ fileName: "seagirt_power_network.ifc", itemId: "urn:i", tipVersionId: v, versions: [{ id: v, versionNumber: 3 }] }] };
    const streamed: string[] = [];
    const api = createIfcSpatialApi({ aps: { dataClient: () => client, projectFiles: async () => files }, cacheDir: mkdtempSync(join(tmpdir(), "ifc-docs-e2e-")), logger: { info() {}, warn() {}, error() {} },
      download: async () => ({ bytes: model }),
      openStream: async (_c: unknown, _p: unknown, versionId: string) => { streamed.push(versionId); return { body: Readable.from([Buffer.from("%PDF-1.4\n%%EOF\n")]), contentLength: 15, fileName: versionId.replace(/^urn:v:/, "").replace(/\?.*$/, "") }; } });
    await page.route(/googleapis\.com/, route => route.abort());
    await page.route("**/api/ifc-spatial/**", async route => {
      const u = new URL(route.request().url());
      const body = route.request().postDataBuffer();
      const req: any = Readable.from(body ? [body] : []);
      Object.assign(req, { method: route.request().method(), url: u.pathname + u.search, headers: {} });
      let status = 200, headers: any = {}; const parts: Buffer[] = [];
      await api.handle(req, { writeHead(s: number, h: any) { status = s; headers = h; }, write(c: any) { parts.push(Buffer.from(c)); }, end(b: any) { if (b) parts.push(Buffer.from(b)); } } as any);
      await route.fulfill({ status, headers, body: Buffer.concat(parts) });
    });
    await openTwin(page, "&screen=ifc-spatial");
    await page.waitForFunction(() => (window as any).__ifcSpatial?.state().phase === "ready", null, { timeout: 180_000 });
    // The index loads with the model (the server syncs: its index was missing).
    await page.waitForFunction(() => (window as any).__ifcSpatial.documents.state().summary, null, { timeout: 60_000 });
    const docsState = () => page.evaluate(() => (window as any).__ifcSpatial.documents.state());
    expect((await docsState()).summary).toMatchObject({ total: 6, matched: 4, unmatched: 1, reference: 1, ambiguous: 0 });

    // The asset panel: tabs, and USS-1's two documents.
    await page.evaluate(() => (window as any).__ifcSpatial.selectAsset("USS-1"));
    await expect(page.locator(".isp-net-panel .isp-tab")).toHaveText(["Overview", "Connections", "Properties", "Documents (2)"]);
    await page.click('.isp-net-panel [data-asset-tab="documents"]');
    await expect(page.locator(".isp-net-panel .isp-doc")).toHaveCount(2);
    await expect(page.locator(".isp-net-panel .isp-doc").first()).toContainText("Source: Autodesk Construction Cloud");
    await expect(page.locator('.isp-net-panel a:has-text("Open in ACC")').first()).toHaveAttribute("href", /^https:\/\/acc\.autodesk\.com\//);
    const download = page.locator('.isp-net-panel a:has-text("Download")').first();
    await expect(download).toHaveAttribute("href", /\/api\/ifc-spatial\/documents\/[a-f0-9]{24}\/content\?download=1$/);
    // The tab stays when moving to another asset; one without documents says so.
    await page.evaluate(() => (window as any).__ifcSpatial.selectAsset("AP-01"));
    await expect(page.locator(".isp-net-panel .isp-doc-none")).toHaveText("No document linked to this asset.");
    await page.evaluate(() => (window as any).__ifcSpatial.selectAsset("USS-1"));

    // Preview: the PDF from the server's content route, inline.
    await page.locator(".isp-net-panel [data-doc-preview]").first().click();
    const src = (await docsState()).previewSrc;
    expect(src).toMatch(/\/api\/ifc-spatial\/documents\/[a-f0-9]{24}\/content$/);
    const fetched = await page.evaluate(async u => { const r = await fetch(u); return [r.status, r.headers.get("content-type"), (await r.text()).slice(0, 5)]; }, src);
    expect(fetched).toEqual([200, "application/pdf", "%PDF-"]);
    expect(streamed.at(-1)).toMatch(/USS-1_(Substation|RMU)\.pdf\?version=1$/);
    await page.keyboard.press("Escape");
    await expect(page.locator(".isp-docview-wrap")).toBeHidden();

    // Management: totals, filter, and linking the unmatched document by hand.
    await page.click('[data-act="docs"]');
    await expect(page.locator(".isp-docs")).toBeVisible();
    await page.click('[data-docs-status="unmatched"]');
    await expect(page.locator(".isp-docs-table tbody tr")).toHaveCount(1);
    await expect(page.locator(".isp-docs-table tbody tr")).toContainText("X-99_Cable.pdf");
    await page.click(".isp-docs-table [data-docs-assign]");
    await page.fill(".isp-docs-assign input", "L1");
    await page.click('.isp-docs-assign button[type="submit"]');
    await page.waitForFunction(() => (window as any).__ifcSpatial.documents.state().summary.unmatched === 0);
    await page.click('[data-docs-status="matched"]');
    await expect(page.locator(".isp-docs-table tbody tr", { hasText: "X-99_Cable.pdf" })).toContainText("Matched · manual");
    // A non-network element (the main-substation assembly) opens in the element panel with its document.
    await page.click('.isp-docs-table [data-docs-asset="MSS"]');
    await expect(page.locator(".isp-docs")).toBeHidden();
    await expect(page.locator(".isp-right:not(.isp-net-panel)")).toBeVisible();
    await expect(page.locator(".isp-right:not(.isp-net-panel)")).toContainText("MSS_Substation.pdf");
    // Sync again: the manual link is kept.
    await page.click('[data-act="docs"]');
    await page.click("[data-docs-sync]");
    await page.waitForFunction(() => !(window as any).__ifcSpatial.documents.state().loading && (window as any).__ifcSpatial.documents.state().summary.unmatched === 0);
  });

  test("11 a large comparison (the real V3 → V4, 131 changes): significant changes, groups, clusters, all changes, full network; Ask the Twin on it", async ({ page }) => {
    test.setTimeout(900_000);
    const { createIfcSpatialApi } = await import("../server/ifcSpatial/api.mjs");
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { Readable } = await import("node:stream");
    const bytes = [readFileSync(new URL("../tests/fixtures/ifc/seagirt-compare-v3.ifc", import.meta.url)), readFileSync(new URL("../tests/fixtures/ifc/seagirt-compare-v4.ifc", import.meta.url))];
    const ids = ["urn:v?version=3", "urn:v?version=4"];
    const files = { hub: { id: "h" }, project: { id: "p", name: "Seagirt" }, topFolders: [], files: [{ fileName: "seagirt_power_network.ifc", itemId: "urn:item", tipVersionId: ids[1],
      versions: [{ id: ids[1], versionNumber: 4, createTime: "2026-11-24T10:19:00Z" }, { id: ids[0], versionNumber: 3, createTime: "2026-11-24T08:28:00Z" }] }] };
    const api = createIfcSpatialApi({ aps: { dataClient: () => ({ getAll: async () => ({ data: [], included: [] }) }), projectFiles: async () => files }, cacheDir: mkdtempSync(join(tmpdir(), "ifc-e2e-large-")),
      logger: { info() {}, warn() {}, error() {} }, download: async (_c: unknown, _p: unknown, versionId: string) => ({ bytes: bytes[ids.indexOf(versionId)] }) });
    await page.route(/googleapis\.com/, route => route.abort());
    await page.route("**/api/ifc-spatial/**", async route => {
      const u = new URL(route.request().url());
      const post = route.request().postDataBuffer();
      const req: any = Readable.from(post ? [post] : []);
      Object.assign(req, { method: route.request().method(), url: u.pathname + u.search, headers: {} });
      let status = 200, headers: any = {}; const parts: Buffer[] = [];
      await api.handle(req, { writeHead(s: number, h: any) { status = s; headers = h; }, write(c: any) { parts.push(Buffer.from(c)); }, end(b: any) { if (b) parts.push(Buffer.from(b)); } } as any);
      await route.fulfill({ status, headers, body: Buffer.concat(parts) });
    });
    await openTwin(page, "&screen=ifc-spatial");
    await page.waitForFunction(() => (window as any).__ifcSpatial?.state().phase === "ready", null, { timeout: 180_000 });
    const cmp = () => page.evaluate(() => (window as any).__ifcSpatial.compare.state());
    await page.click('[data-act="compare"]');
    await page.click(".isp-cmp-dialog button[type=submit]");
    await page.waitForFunction(() => { const c = (window as any).__ifcSpatial.compare.state(); return c.summary && !c.busy && c.models.every(Boolean); }, null, { timeout: 300_000 });
    let c = await cmp();
    // The engine's counts, untouched.
    expect(c.summary).toMatchObject({ added: 33, moved: 0, modified: 98, removed: 0, unchanged: 97, total: 131 });
    // Large: Significant Changes by default; property-only changes not on the map.
    expect([c.density, c.mode, c.significant, c.shownOnMap]).toEqual(["large", "significant", 35, 35]);
    expect(c.groups.map((g: any) => [g.label, g.count])).toEqual([["New Circuit Breakers", 33], ["Modified Network", 2], ["Modified Properties", 96]]);
    expect(c.groups.reduce((n: number, g: any) => n + g.count, 0)).toBe(131);
    await expect(page.locator(".isp-dc-total")).toHaveText("131 changes");
    await expect(page.locator(".isp-dc-group")).toHaveCount(3);
    await expect(page.locator('.isp-cmp-modes [data-cmp-mode="significant"]')).toHaveAttribute("aria-pressed", "true");
    await page.waitForTimeout(2500);
    // Clusters, not 131 labels: a handful of labels in the updated view.
    const labels = c.labels[1].length ? c.labels[1] : (await cmp()).labels[1];
    expect(labels.length).toBeLessThanOrEqual(8);
    expect(labels.some((l: string) => /New Circuit Breakers/.test(l))).toBe(true);

    // A group: its assets only, framed; expanded, its elements, searchable; one of them in focus.
    await page.click('[data-cmp-group="added-breaker"]');
    c = await cmp();
    expect([c.group, c.shownOnMap]).toEqual(["added-breaker", 33]);
    await page.click('[data-cmp-group-open="added-breaker"]');
    await expect(page.locator(".isp-dc-group.is-open .isp-dc-row")).toHaveCount(33);
    await page.fill("[data-cmp-group-search]", "CB-STS");
    await expect(page.locator(".isp-dc-group.is-open .isp-dc-row")).toHaveCount(12);
    await page.click('.isp-dc-group.is-open .isp-dc-row >> text=CB-STS-05');
    c = await cmp();
    expect([c.mode, c.selectedStatus]).toEqual(["focus", "ADDED"]);
    await expect(page.locator(".isp-dc-detail")).toContainText("New Circuit Breaker CB-STS-05");
    await page.click('[data-cmp="back"]');
    expect((await cmp()).mode).toBe("significant");
    await page.click('[data-cmp-group="added-breaker"]');

    // Hiding a group; All Changes; Full Network.
    await page.locator('[data-cmp-group-toggle="added-breaker"]').uncheck();
    expect((await cmp()).shownOnMap).toBe(2);
    await page.locator('[data-cmp-group-toggle="added-breaker"]').check();
    await page.click('[data-cmp-mode="all"]');
    c = await cmp();
    expect([c.mode, c.shownOnMap]).toEqual(["all", 131]);
    await page.waitForTimeout(1500);
    expect((await cmp()).labels[1].length).toBeLessThanOrEqual(10);
    await page.click('[data-cmp-mode="full"]');
    expect((await cmp()).mode).toBe("full");
    // Every change stays reachable in the flat list.
    await page.click('[data-cmp-view="list"]');
    await page.fill("[data-cmp-list-search]", "AP-");
    expect(await page.locator(".isp-dc-row").count()).toBeGreaterThan(10);
    await page.click('[data-cmp="exit"]');
    expect((await cmp()).active).toBe(false);

    // Ask the Twin on the same versions: a comparison answer, follow-ups, and the viewer opened on the answer.
    await openAsk(page);
    const askQ = async (q: string) => { await page.fill(".isp-askbar input", q); await page.press(".isp-askbar input", "Enter"); };
    const answer = () => page.evaluate(() => (window as any).__ifcSpatial.state().network.answer);
    await askQ("What changed between V3 and V4?");
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.answer?.status === "answered", null, { timeout: 120_000 });
    expect((await answer()).title).toBe("131 changes between V3 and V4");
    await expect(page.locator(`${ANSWER} .tw-metric`)).toHaveCount(5);
    await expect(page.locator(`${ANSWER} .tw-metric`).first()).toContainText("33");
    await expect(page.locator(`${ANSWER} .tw-sources`)).toContainText("IFC comparison V3 → V4");
    await askQ("Show me the newly added assets");
    await page.waitForFunction(() => /added/.test((window as any).__ifcSpatial.state().network.answer?.title ?? ""));
    await askQ("Which of those are circuit breakers?");
    await page.waitForFunction(() => /^33 circuit breakers added/.test((window as any).__ifcSpatial.state().network.answer?.title ?? ""));
    await askQ("What changed between V7 and V9?");
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.answer?.status === "error");
    await expect(page.locator(ANSWER)).toContainText("There is no version V7 or V9");
    await expect(page.locator(`${ANSWER} [data-ask="What changed between V7 and V9?"]`)).toHaveText("Retry");
    // A network question still goes to the network, laid out: a short direct answer, grouped items.
    await askQ("What is connected to USS-1?");
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.result?.intent === "DOWNSTREAM");
    await expect(page.locator(`${ANSWER} .tw-result`).first()).toBeVisible();
    const lead = page.locator(`${ANSWER} .tw-lead`);
    expect((await lead.count()) ? await lead.innerText() : "").not.toMatch(/(\b[A-Z]+-\d+\b.*){8}/);
    // "Show them on the map" stays on the current map; an asset row focuses that asset; only the button opens the comparison.
    await askQ("How many assets were added in V4?");
    await page.waitForFunction(() => /33 assets added/.test((window as any).__ifcSpatial.state().network.answer?.title ?? ""));
    await askQ("Show them on the map");
    await page.waitForFunction(() => /added/.test((window as any).__ifcSpatial.state().network.answer?.title ?? "") && (window as any).__ifcSpatial.state().network.answer?.status === "answered");
    expect((await page.evaluate(() => (window as any).__ifcSpatial.compare.state())).active).toBe(false);
    await askQ("What changed in CB-STS-05?");
    await page.waitForFunction(() => /CB-STS-05 was added in V4/.test((window as any).__ifcSpatial.state().network.answer?.title ?? ""));
    await askQ("What changed between V3 and V4?");
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.answer?.title === "131 changes between V3 and V4");
    const row = page.locator(`${ANSWER} [data-cmp-asset]`).first();
    const rowId = await row.getAttribute("data-cmp-asset");
    await row.click();
    await page.waitForTimeout(500);
    expect((await page.evaluate(() => (window as any).__ifcSpatial.compare.state())).active).toBe(false);
    if ((await spatial(page)).network.assetIds?.includes?.(rowId)) expect((await spatial(page)).network.selectedId).toBe(rowId);
    await page.click(`${ANSWER} [data-cmp-show]`);
    expect((await page.evaluate(() => (window as any).__ifcSpatial.compare.state())).active).toBe(false);
    await page.locator(`${ANSWER} [data-cmp-open]`).click();
    await page.waitForFunction(() => (window as any).__ifcSpatial.compare.state().active, null, { timeout: 300_000 });
    await expect(page.locator(".isp-ask")).toBeHidden();
    await page.click('[data-cmp="exit"]');
    await expect(page.locator(".isp-askp")).toBeVisible();

    // Select Area: the same comparison inside an area (each version placed at its own positions).
    const all = await page.evaluate(() => { const s = (window as any).__ifcSpatial; return ["TX-M1", "TX-M2", "STS-01", "STS-12", "HM-1", "QSS-W", "QSS-E"].map(id => s.area.lonLat(id)).filter(Boolean); });
    const lo = all.map((p: any) => p.lon), la = all.map((p: any) => p.lat), m = 0.004;
    await page.evaluate(r => (window as any).__ifcSpatial.area.select(r, "POLYGON"), [[Math.min(...lo) - m, Math.min(...la) - m], [Math.max(...lo) + m, Math.min(...la) - m], [Math.max(...lo) + m, Math.max(...la) + m], [Math.min(...lo) - m, Math.max(...la) + m]]);
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.area);
    await askQ("What changed in this area between V3 and V4?");
    await page.waitForFunction(() => { const a = (window as any).__ifcSpatial.state().network.answer; return a?.kind === "Area version changes" && a.status !== "loading"; }, null, { timeout: 300_000 });
    await expect(page.locator(`${ANSWER} .tw-scope`)).toContainText("Selected area");
    await expect(page.locator(`${ANSWER} .tw-say`)).toContainText(/Between V3 and V4, .* in the selected area\./);
    expect((await page.evaluate(() => (window as any).__ifcSpatial.compare.state())).active).toBe(false);
    // An area away from the terminal: no changes in it.
    await page.evaluate(() => (window as any).__ifcSpatial.area.select([[-76.60, 39.20], [-76.599, 39.20], [-76.599, 39.201], [-76.60, 39.201]], "POLYGON"));
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.area?.inside.length === 0);
    await askQ("Were any transformers added in this area?");
    await page.waitForFunction(() => { const a = (window as any).__ifcSpatial.state().network.answer; return a?.kind === "Area version changes" && a.status !== "loading"; }, null, { timeout: 300_000 });
    await expect(page.locator(`${ANSWER} .tw-say`)).toContainText(/^No added transformers in the selected area/);
    await page.evaluate(() => (window as any).__ifcSpatial.area.clear());
  });

  test("12 Ask the Twin results on the map: highlighted, selected without losing the set, back, clustered, cleared", async ({ page }) => {
    test.setTimeout(300_000);
    await mockSpatial(page);
    await openTwin(page, "&screen=ifc-spatial");
    await ready(page);
    const hl = () => page.evaluate(() => (window as any).__ifcSpatial.askHighlights.state());
    const title = () => page.evaluate(() => { const n = (window as any).__ifcSpatial.state().network; return n.answer?.title ?? n.result?.title ?? ""; });
    const askQ = async (q: string) => { await page.fill(".isp-askbar input", q); await page.press(".isp-askbar input", "Enter"); };
    await openAsk(page);

    await askQ("Show me all transformers installed across Seagirt");
    await page.waitForFunction(() => ((window as any).__ifcSpatial.askHighlights.state()?.count ?? 0) >= 9);
    let s = await hl();
    const n = s.count;
    expect(s.ids).toEqual(expect.arrayContaining(["TX-M1", "TX-M2", "TX-1", "TX-7"]));
    expect(s.ids.every((id: string) => /^TX-/.test(id))).toBe(true);
    expect(s.mode).toBe("individual");
    await expect(page.locator(".isp-ask-hl")).toContainText(`${n} assets highlighted`);
    expect(await title()).toMatch(new RegExp(`${n} transformers`));
    // The sentence says how many and that they are on the map; the card is the rows: five, the rest folded; a ring per located result.
    await expect(page.locator(`${ANSWER} .tw-say`)).toContainText(`I found ${n} transformers across Seagirt and highlighted`);
    await expect(page.locator(`${ANSWER} .tw-coll > .tw-coll-rows .tw-crow`)).toHaveCount(5);
    await expect(page.locator(`${ANSWER} .tw-coll-more summary`)).toContainText(`+ ${n - 5} more`);
    await expect(page.locator(`${ANSWER} .tw-keys`)).toHaveCount(0);
    expect(s.effects).toBe(s.count);

    // Selecting a result keeps the set: emphasised, details open, Back to results.
    await page.locator('.tw-crow[data-asset="TX-M1"]').first().click({ force: true });
    await page.waitForFunction(() => (window as any).__ifcSpatial.askHighlights.state()?.selected === "TX-M1");
    await expect(page.locator(`${ANSWER} .tw-crow.is-selected`)).toHaveAttribute("data-asset", "TX-M1");
    s = await hl();
    expect(s.count).toBe(n);
    expect(s.back).toBe(true);
    await expect(page.locator(".isp-insp-foot")).toContainText(`Back to Results (${n})`);
    await expect(page.locator(".isp-net-panel")).toContainText("Main transformer TX-M1");
    await expect(page.locator(".isp-net-panel")).toContainText("illustrative, not surveyed");
    await page.click('.isp-insp-foot [data-act="askBack"]', { force: true });
    await expect.poll(title).toMatch(new RegExp(`${n} transformers`));
    expect((await hl()).selected).toBe(null);
    expect((await hl()).count).toBe(n);

    // A new question replaces the set; many results cluster.
    await askQ("What is downstream of TX-M1?");
    await page.waitForFunction(() => ((window as any).__ifcSpatial.askHighlights.state()?.ids.length ?? 0) > 50);
    s = await hl();
    expect(s.ids).not.toContain("TX-7");
    expect(s.mode).toBe("cluster");
    expect(s.labels.length).toBeLessThan(s.count);

    await askQ("Which cables connect USS-1 to the main substation?");
    await page.waitForFunction(() => /connects? USS-1 and the main substation/.test((window as any).__ifcSpatial.state().network.answer?.title ?? ""));
    expect((await hl()).ids).toContain("USS-1");

    await page.click('.isp-ask-hl [data-act="askClear"]', { force: true });
    await page.waitForFunction(() => (window as any).__ifcSpatial.askHighlights.state()?.ids.length === 0);
    await expect(page.locator(".isp-ask-hl")).toBeHidden();

    // Power status comes from the screen's own statuses (the engine alone cannot answer it).
    await askQ("Which assets have no power?");
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.answer?.kind === "Power status");
    expect(await title()).toMatch(/no power/);
  });

  test("13 the Ask the Twin panel: docked left, welcome and suggested questions, the conversation in the panel, collapse and reopen", async ({ page }) => {
    test.setTimeout(300_000);
    await mockSpatial(page);
    await openTwin(page, "&screen=ifc-spatial");
    await ready(page);
    const panel = page.locator(".isp-askp");
    // Collapsed to its launcher at first; Labels off; Power Status in the header only.
    await expect(page.locator(".isp-ask")).toHaveClass(/is-collapsed/);
    await expect(page.locator('[data-toggle="labels"]')).toHaveAttribute("aria-pressed", "false");
    await openAsk(page);
    await expect(panel).toBeVisible();
    const box = (await panel.boundingBox())!;
    expect(box.x).toBeLessThan(120);
    expect(box.width).toBeGreaterThanOrEqual(360);
    await expect(page.locator(".isp-askp-head h2")).toContainText("Ask the Twin");
    await expect(page.locator(".isp-askp-welcome h3")).toHaveText("Welcome to Ask the Twin");
    await expect(page.locator(".isp-askp-card")).toHaveText(["Show all transformers", "Which assets have no power?", "What does TX-M1 supply?", "Compare IFC versions"]);
    await expect(page.locator(".isp-askbar input")).toHaveAttribute("placeholder", "Ask about your twin...");
    // Decorative graphics are hidden from assistive technology.
    expect(await page.locator(".isp-askp svg:not([aria-hidden='true'])").count()).toBe(0);

    // An empty question is not sent.
    await page.press(".isp-askbar input", "Enter");
    await expect(page.locator(".isp-turn")).toHaveCount(0);

    // A suggested question goes through the same flow; the answer is in the panel, not in a card on the right.
    await page.click(".isp-askp-card >> nth=0", { force: true });
    await expect(page.locator(".isp-askp-welcome")).toBeHidden();
    await expect(page.locator(".isp-turn .isp-msg-user")).toHaveText("Show me all transformers installed across Seagirt.");
    await expect(page.locator(`${ANSWER} .tw-say`)).toContainText("transformers");
    await expect(page.locator(".isp-net-panel")).toBeHidden();
    await page.fill(".isp-askbar input", "What does TX-M1 supply?");
    await page.press(".isp-askbar input", "Enter");
    await expect(page.locator(".isp-turn")).toHaveCount(2);
    await expect(page.locator(".isp-askbar input")).toHaveValue("");

    // Collapse to the launcher and back: the conversation is kept.
    await page.click('[data-act="askCollapse"]');
    await expect(page.locator(".isp-askp-launcher")).toBeVisible();
    await expect(page.locator(".isp-ask")).toHaveClass(/is-collapsed/);
    await page.click('[data-act="askExpand"]');
    await expect(page.locator(".isp-ask")).not.toHaveClass(/is-collapsed/);
    await expect(page.locator(".isp-turn")).toHaveCount(2);
    await expect(page.locator(".isp-askbar input")).toBeFocused();
  });

  test("14 document intelligence: a tabbed review read from the asset's ACC PDFs, numbered citations that open the cited page", async ({ page }) => {
    test.setTimeout(300_000);
    const { createIfcSpatialApi } = await import("../server/ifcSpatial/api.mjs");
    const { specSheet, inspectionReport } = await import("../tests/pdfFixtures.mjs");
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { Readable } = await import("node:stream");
    // ACC Docs with TX-M1's asset sheet and three inspection reports (controlled contents), and TX-M2's sheet only.
    const pdfs: Record<string, Uint8Array> = {
      "TX-M1_Transformer.pdf": specSheet({ assetId: "TX-M1", fields: [["Rating", "34.5/13.8 kV, 12 MVA"], ["PrimaryVoltage", "34,500 V"], ["SecondaryVoltage", "13,800 V"], ["MaximumApparentPower", "12,000,000 VA"],
        ["Overall size L x W x H (m)", "8.40 x 4.50 x 4.20"], ["CapacitykW", "11,000"]] }),
      "TX-M1_Transformer_Inspection-2024-001_2024-03-14.pdf": inspectionReport({ assetId: "TX-M1", date: "2024-03-14", number: "INS-M1-2024", condition: "GOOD (4/5)",
        summary: ["Transformer in good condition. A light weep at radiator 3 was noted for monitoring."], findings: [["Radiators and cooling fans", "Attention", "Light weep at radiator 3 lower flange."], ["Bushings (HV and LV)", "OK", "Clean."]],
        measures: [["Test", "Result", "Previous"], ["Moisture in oil (ppm)", "12", "11"]], actions: [["Re-check radiator 3 flange at next inspection", "Low", "2025-03-14"]] }),
      "TX-M1_Transformer_Inspection-2025-001_2025-04-10.pdf": inspectionReport({ assetId: "TX-M1", date: "2025-04-10", number: "INS-M1-2025", condition: "FAIR (3/5)", conditions: "Overcast, 14 deg C",
        summary: ["Condition Fair. Radiator 3 flange dripping and fan 4 has failed."], findings: [["Radiators and cooling fans", "Attention", "Radiator 3 flange dripping. Fan 4 motor seized."], ["Bushings (HV and LV)", "OK", "Clean."]],
        measures: [["Test", "Result", "Previous (2024-03-14)"], ["Moisture in oil (ppm)", "18", "12"], ["Dielectric breakdown (kV, 2 mm gap)", "44", "52"]],
        actions: [["Repair radiator 3 flange gasket", "Medium", "2025-06-30"], ["Replace cooling fan 4 motor", "Medium", "2025-06-30"]] }),
      "TX-M1_Transformer_Inspection-2026-001_2026-10-28.pdf": inspectionReport({ assetId: "TX-M1", date: "2026-10-28", number: "INS-M1-2026", condition: "POOR (2/5)", conditions: "Clear, 12 deg C",
        summary: ["Condition Poor. The radiator 3 valve is still leaking and fan 4 is still out of service.", "The 2025 repair actions were not completed."],
        findings: [["Radiators and cooling fans", "Defect", "Radiator 3 valve still leaking. Fan 4 still failed."], ["Bushings (HV and LV)", "Defect", "Discolouration on LV X2 connector."]],
        measures: [["Test", "Result", "Previous (2025-04-10)"], ["Moisture in oil (ppm)", "27", "18"], ["Dielectric breakdown (kV, 2 mm gap)", "33", "44"]],
        actions: [["Prepare switching plan to carry Bus A loads during the outage", "High", "2026-11-27"]] }),
      "TX-M2_Transformer.pdf": specSheet({ assetId: "TX-M2", fields: [["Rating", "34.5/13.8 kV, 12 MVA"]] }),
    };
    const tree: Record<string, { folders: { id: string; name: string }[]; files: string[] }> = {
      top: { folders: [{ id: "docs", name: "Asset Documentation" }], files: [] },
      docs: { folders: [{ id: "f2", name: "02_Transformers" }], files: [] },
      f2: { folders: [], files: Object.keys(pdfs) },
    };
    const client = {
      async getAll(path: string) {
        const id = decodeURIComponent(/folders\/([^/]+)\/contents/.exec(path)![1]);
        const node = tree[id] ?? { folders: [], files: [] };
        return { data: [...node.folders.map(f => ({ type: "folders", id: f.id, attributes: { displayName: f.name } })),
          ...node.files.map(f => ({ type: "items", id: `urn:item:${f}`, attributes: { displayName: f }, relationships: { tip: { data: { id: `urn:v:${f}?version=1` } } }, links: { webView: { href: `https://acc.autodesk.com/docs/files/projects/p?entityId=${f}` } } }))],
          included: node.files.map(f => ({ type: "versions", id: `urn:v:${f}?version=1`, attributes: { name: f, versionNumber: 1, fileType: "pdf", storageSize: pdfs[f].length, lastModifiedTime: "2026-11-25T08:00:00Z" } })) };
      },
      async get() { return { data: {} }; },
    };
    const model = readFileSync(new URL("../tests/fixtures/ifc/seagirt-compare-v2.ifc", import.meta.url));
    const v = "urn:model?version=3";
    const files = { hub: { id: "h" }, project: { id: "b.p", name: "Seagirt" }, topFolders: [{ id: "top", name: "Project Files" }],
      files: [{ fileName: "seagirt_power_network.ifc", itemId: "urn:i", tipVersionId: v, versions: [{ id: v, versionNumber: 3 }] }] };
    const streamed: string[] = [];
    const analyses: string[] = [];
    const api = createIfcSpatialApi({ aps: { dataClient: () => client, projectFiles: async () => files }, cacheDir: mkdtempSync(join(tmpdir(), "ifc-docintel-e2e-")), logger: { info() {}, warn() {}, error() {} },
      download: async () => ({ bytes: model }),
      openStream: async (_c: unknown, _p: unknown, versionId: string) => {
        streamed.push(versionId);
        const name = versionId.replace(/^urn:v:/, "").replace(/\?.*$/, "");
        return { body: Readable.from([Buffer.from(pdfs[name])]), contentLength: pdfs[name].length, fileName: name };
      } });
    await page.route(/googleapis\.com/, route => route.abort());
    await page.route("**/api/ifc-spatial/**", async route => {
      const u = new URL(route.request().url());
      if (u.pathname.endsWith("/documents/analysis")) analyses.push(u.searchParams.get("asset")!);
      const body = route.request().postDataBuffer();
      const req: any = Readable.from(body ? [body] : []);
      Object.assign(req, { method: route.request().method(), url: u.pathname + u.search, headers: {} });
      let status = 200, headers: any = {}; const parts: Buffer[] = [];
      await api.handle(req, { writeHead(s: number, h: any) { status = s; headers = h; }, write(c: any) { parts.push(Buffer.from(c)); }, end(b: any) { if (b) parts.push(Buffer.from(b)); } } as any);
      await route.fulfill({ status, headers, body: Buffer.concat(parts) });
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await openTwin(page, "&screen=ifc-spatial");
    await page.waitForFunction(() => (window as any).__ifcSpatial?.state().phase === "ready", null, { timeout: 180_000 });
    await page.waitForFunction(() => (window as any).__ifcSpatial.documents.state().summary, null, { timeout: 60_000 });

    await openAsk(page);
    await page.fill(".isp-askbar input", "Before we replace TX-M1, summarize its inspection history and technical specifications.");
    await page.press(".isp-askbar input", "Enter");
    const rev = page.locator(`${ANSWER} .tw-rev`);
    await expect(rev).toBeVisible({ timeout: 60_000 });
    // Only TX-M1's four documents were downloaded, each once (the citation preview below streams one again).
    expect(streamed.filter(x => /TX-M1_/.test(x))).toHaveLength(4);
    // No generic sentence before it: a compact sources row, one header, the demo-data notice, four tabs, Overview open.
    await expect(page.locator(`${ANSWER} .tw-say`)).toHaveCount(0);
    await expect(rev.locator(".tw-rev-src > summary")).toContainText("4 ACC documents analyzed");
    await expect(rev.locator(".tw-rev-h")).toContainText("TX-M1");
    await expect(rev.locator(".tw-rev-h")).toContainText("Transformer · Replacement review");
    await expect(rev.locator(".tw-rev-tab")).toHaveText(["Overview", "Inspections", "Specifications"]);
    await expect(rev.locator('.tw-rev-tab[aria-selected="true"]')).toHaveText("Overview");
    const overview = rev.locator('[data-doc-panel="overview"]');
    await expect(overview.locator(".tw-concl h4")).toHaveText("Engineering review required");
    await expect(overview.locator(".tw-ct svg")).toHaveAttribute("aria-label", "Documented condition rating: 2024-03-14: Good 4/5, 2025-04-10: Fair 3/5, 2026-10-28: Poor 2/5");
    await expect(overview.locator(".tw-rmetric")).toHaveCount(3);
    await expect(overview.locator(".tw-rmetric").first()).toContainText("2Latest defects");
    expect(await overview.locator(".tw-concern").count()).toBeLessThanOrEqual(3);
    // Recommended next steps: one row named for the question, collapsed until it is clicked.
    await expect(overview.locator(".tw-rnext h5")).toHaveText("Recommended next steps");
    const steps = overview.locator(".tw-rstep");
    await expect(steps.locator(":scope > summary span")).toHaveText("Before replacement");
    await expect(steps.locator(".tw-rstep-b")).toBeHidden();
    await steps.locator(":scope > summary").click();
    await expect(steps.locator(".tw-rstep-b")).toBeVisible();
    await expect(steps.locator(".tw-rgroup").first()).toHaveText("Electrical compatibility");
    await expect(steps).toContainText("Match the replacement to the documented ratings");
    await steps.locator(":scope > summary").click();
    await expect(overview.locator(".tw-rnext")).toContainText("Electrical compatibility");
    await expect(overview.locator(".tw-rnext")).toContainText("not an authorization to replace");
    await expect(overview).not.toContainText(/\bClose [A-Z]+-\d|Isolate upstream at/);
    // At 1440 × 900 the conclusion, the trend and the metrics are in view without scrolling the panel.
    const body = page.locator(".isp-askp-body");
    const bodyBox = (await body.boundingBox())!;
    const metricsBox = (await overview.locator(".tw-rmetrics").boundingBox())!;
    expect(metricsBox.y + metricsBox.height).toBeLessThanOrEqual(bodyBox.y + bodyBox.height + 1);
    const trendBox = (await overview.locator(".tw-ct").boundingBox())!;
    expect(trendBox.height).toBeLessThanOrEqual(140);
    // The footer never covers the answer: the scroll area ends where the input area starts.
    const footBox = (await page.locator(".isp-askp-foot").boundingBox())!;
    expect(bodyBox.y + bodyBox.height).toBeLessThanOrEqual(footBox.y + 1);
    await expect(page.locator(".isp-ask-hl")).toContainText("TX-M1 selected");
    await page.screenshot({ path: test.info().outputPath("review-1440-overview.png") });

    // Tabs: another panel, nothing re-requested, the asset still selected.
    const requestsBefore = analyses.length, streamedBefore = streamed.length;
    for (const [tab, name] of [["Inspections", "inspections"], ["Specifications", "specifications"], ["Overview", "overview"]]) {
      await rev.locator(".tw-rev-tab", { hasText: tab }).click();
      await expect(rev.locator(`[data-doc-panel="${name}"]`)).toBeVisible();
      await expect(rev.locator('[data-doc-panel]:visible')).toHaveCount(1);
      await page.screenshot({ path: test.info().outputPath(`review-1440-${name}.png`) });
    }
    expect(analyses.length).toBe(requestsBefore);
    expect(streamed.length).toBe(streamedBefore);
    expect((await spatial(page)).network.selected ?? (await spatial(page)).network.selectedId).toBe("TX-M1");

    // Inspections: latest first, collapsed; a card opens to its findings.
    await rev.locator(".tw-rev-tab", { hasText: "Inspections" }).click();
    const insp = rev.locator('[data-doc-panel="inspections"]');
    await expect(insp.locator(".tw-insp").first()).toContainText("2026-10-28");
    await expect(insp.locator(".tw-insp[open]")).toHaveCount(0);
    await insp.locator(".tw-insp > summary").first().click();
    await expect(insp.locator(".tw-insp").first().locator(".tw-insp-b")).toContainText("Discolouration on LV X2 connector");
    await expect(insp.locator(".tw-comp", { hasText: "Radiators and cooling fans" }).locator(".tw-rtag")).toHaveText("Worsening");
    await expect(insp.locator(".tw-rsec > summary")).toContainText("deteriorated");
    await expect(insp).toContainText("Without verified closure");
    await expect(insp).not.toContainText("moved the usual way");
    // Specifications: engineering units, the missing fields grouped.
    await rev.locator(".tw-rev-tab", { hasText: "Specifications" }).click();
    const spec = rev.locator('[data-doc-panel="specifications"]');
    await expect(spec.locator(".tw-rspec-hl")).toContainText("12 MVA");
    await expect(spec.locator(".tw-rspec-hl")).toContainText("34.5 / 13.8 kV");
    await expect(spec.locator(".tw-rmiss > summary")).toContainText(/\d+ key specifications missing/);
    // Back to the Overview: its next steps hold the replacement checks and the electrical model.
    await rev.locator(".tw-rev-tab", { hasText: "Overview" }).click();
    const repl = overview;
    // A citation number: the source card, then the existing preview at that page; the tab and the conversation stay.
    const turns = await page.locator(".isp-turn").count();
    const ref = repl.locator(".tw-ref[data-ref-page]").first();
    const refPage = await ref.getAttribute("data-ref-page");
    await ref.click();
    const pop = rev.locator(".tw-cpop");
    await expect(pop).toBeVisible();
    await expect(pop).toContainText(`page ${refPage}`);
    await expect(pop.locator("a", { hasText: "Open in ACC" })).toHaveAttribute("href", /acc\.autodesk\.com/);
    await pop.locator("[data-doc-cite]").click();
    const frame = page.locator(".isp-docview-frame");
    await expect(frame).toBeVisible();
    expect(await frame.getAttribute("src")).toMatch(new RegExp(`/content#page=${refPage}$`));
    await page.click("[data-doc-close]");
    await expect(page.locator(".isp-turn")).toHaveCount(turns);
    await expect(rev.locator('.tw-rev-tab[aria-selected="true"]')).toHaveText("Overview");

    // Open outage simulation (Before replacement): the existing panel on the right; the review stays as it was.
    const sim = repl.locator('[data-act="docSimulate"]');
    if (await sim.count()) {
      await repl.locator(".tw-rstep > summary").click();
      await sim.click();
      await expect(page.locator(".isp-sim")).toBeVisible({ timeout: 15_000 });
      await expect(rev).toBeVisible();
      await expect(rev.locator('.tw-rev-tab[aria-selected="true"]')).toHaveText("Overview");
      await page.screenshot({ path: test.info().outputPath("review-simulation.png") });
      await page.locator('.isp-sim .isp-sim-reset').click();
      await expect(page.locator('.isp-sim')).toHaveCount(0);
      await expect(rev.locator('.tw-rev-tab[aria-selected="true"]')).toHaveText("Overview");
    }

    // Other desktop sizes and a smaller window: the review fits the panel, nothing overflows sideways.
    for (const [w, h] of [[1920, 1080], [1280, 720]]) {
      await page.setViewportSize({ width: w, height: h });
      await rev.locator(".tw-rev-tab", { hasText: "Overview" }).click();
      const card = (await rev.locator(".tw-rev-card").boundingBox())!;
      const panel = (await page.locator(".isp-askp").boundingBox())!;
      expect(card.x + card.width).toBeLessThanOrEqual(panel.x + panel.width);
      await page.screenshot({ path: test.info().outputPath(`review-${w}-overview.png`) });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    // Only TX-M1's documents were downloaded, each once; TX-M2's sheet was not used.
    expect(streamed.some(x => /TX-M2_/.test(x))).toBe(false);
    const downloaded = streamed.length;
    const asked = analyses.length;

    // Follow-ups on the same asset reuse the analysis already read: no new request, the right tab open.
    await page.fill(".isp-askbar input", "What specifications are missing?");
    await page.press(".isp-askbar input", "Enter");
    await expect(page.locator(`${ANSWER} .tw-rev-tab[aria-selected="true"]`)).toHaveText("Specifications", { timeout: 30_000 });
    await expect(page.locator(`${ANSWER} .tw-rmiss[open]`)).toBeVisible();
    await page.fill(".isp-askbar input", "Which actions are not verified closed?");
    await page.press(".isp-askbar input", "Enter");
    await expect(page.locator(`${ANSWER} .tw-rev-tab[aria-selected="true"]`)).toHaveText("Overview", { timeout: 30_000 });
    await expect(page.locator(`${ANSWER} .tw-rstep > summary span`)).toHaveText("Maintenance considerations");
    await expect(page.locator(ANSWER)).toContainText("Not according to the documents");
    await page.fill(".isp-askbar input", "Has TX-M1's condition deteriorated over time?");
    await page.press(".isp-askbar input", "Enter");
    await expect(page.locator(`${ANSWER} .tw-rstep > summary span`)).toHaveText("Condition assessment", { timeout: 30_000 });
    await page.fill(".isp-askbar input", "Show the evidence for the cooling system issue.");
    await page.press(".isp-askbar input", "Enter");
    await expect(page.locator(`${ANSWER} .tw-comp[open]`)).toContainText("Radiators and cooling fans", { timeout: 30_000 });
    await page.fill(".isp-askbar input", "What is the rated capacity?");
    await page.press(".isp-askbar input", "Enter");
    await expect(page.locator(`${ANSWER} .tw-say`)).toHaveText("TX-M1's rated power: 12,000,000 VA.", { timeout: 30_000 });
    expect(analyses.length).toBe(asked);
    await page.fill(".isp-askbar input", "Summarize TX-M2's inspection history.");
    await page.press(".isp-askbar input", "Enter");
    await expect(page.locator(`${ANSWER} .tw-say`)).toHaveText("No inspection reports were found among TX-M2's linked documents.", { timeout: 30_000 });
    await page.fill(".isp-askbar input", "Which downstream assets would be affected during replacement of TX-M1?");
    await page.press(".isp-askbar input", "Enter");
    await expect(page.locator(ANSWER)).toContainText("If TX-M1 shuts down", { timeout: 30_000 });
    expect(streamed.slice(downloaded).filter(x => /TX-M1_/.test(x))).toEqual([]);
    expect(streamed.slice(downloaded)).toEqual(["urn:v:TX-M2_Transformer.pdf?version=1"]);
  });

  test("15 generated report: transformers requiring inspection, a PDF, an Excel register and an email draft from one snapshot", async ({ page }) => {
    test.setTimeout(300_000);
    const { ctl, posts, cancels, gmailSent, bytesOf } = await reportTwin(page);
    const { extractPdfText } = await import("../server/ifcSpatial/docExtract.mjs");
    const ExcelJS = (await import("exceljs")).default;
    let release = () => {};
    await page.setViewportSize({ width: 1440, height: 900 });
    await openTwin(page, "&screen=ifc-spatial");
    await page.waitForFunction(() => (window as any).__ifcSpatial?.state().phase === "ready", null, { timeout: 180_000 });
    await page.waitForFunction(() => (window as any).__ifcSpatial.documents.state().summary, null, { timeout: 60_000 });
    await openAsk(page);

    await page.fill(".isp-askbar input", "Prepare a report of all transformers requiring inspection and draft an email to the electrical maintenance team.");
    await page.press(".isp-askbar input", "Enter");
    // Real progress first (the server's steps), then the answer.
    await expect(page.locator(`${ANSWER} .tw-pg li`).first()).toContainText("Identifying matching assets", { timeout: 30_000 });
    const card = page.locator(`${ANSWER} .tw-report[data-report]`);
    await expect(card).toBeVisible({ timeout: 120_000 });
    await expect(page.locator(`${ANSWER} .tw-say`)).toHaveText("I found 2 transformers requiring inspection.");
    await expect(page.locator(`${ANSWER} .tw-say2`)).toContainText("I've prepared an inspection report, an Excel register and a draft email for your review.");
    await expect(page.locator(`${ANSWER} .tw-say2`)).toContainText("1 more is recommended for review.");
    // The fixture asset sheet calls itself "Illustrative mock network": the notice says so.
    await expect(card.locator(".tw-rdemo")).toHaveText("Illustrative demo data — not actual inspection records.");
    await expect(card.locator(".tw-rmatch-h b")).toHaveText("2 transformers");
    await expect(card.locator(".tw-art")).toHaveCount(2);
    await expect(card.locator(".tw-art").nth(0)).toContainText("Transformer Inspection Report");
    await expect(card.locator(".tw-art").nth(1)).toContainText("Transformer Inspection Register");
    // The draft: no address invented for the group; the files attached; Send waits for Gmail and a recipient.
    await expect(card.locator('[data-chips="to"] .tw-chip2')).toHaveCount(0);
    await expect(card.locator('[data-chip-input="to"]')).toHaveAttribute("placeholder", "Electrical Maintenance Team — enter email address");
    await expect(card.locator('[data-mail="subject"]')).toHaveValue("Seagirt — Transformers requiring inspection");
    await expect(card.locator(".tw-atts > header")).toContainText("Attachments (2)");
    await expect(card.locator(".tw-att")).toHaveCount(2);
    await expect(card.locator(".tw-cmp-gm")).toContainText("Gmail not connected");
    await expect(card.locator("[data-send-btn]")).toBeDisabled();
    await expect(card.locator("[data-mail-why]")).toHaveText("Not sent · Connect Gmail to send.");
    await expect(card.locator(".tw-cmp-demo")).toHaveText("Demo data — send only to approved test recipients.");
    // The matching assets are highlighted in Cesium, and only they.
    const s = await spatial(page);
    expect([...s.network.askIds].sort()).toEqual(["TX-3", "TX-M1", "TX-M2"]);
    await page.screenshot({ path: test.info().outputPath("report-1440.png") });
    const tall = page.viewportSize()!;
    await page.setViewportSize({ width: tall.width, height: 1500 });
    await page.locator(`${ANSWER}`).screenshot({ path: test.info().outputPath("report-answer.png") });
    await page.setViewportSize(tall);

    // The files are real and agree: the same two assets in the PDF, the register and the draft.
    const pdfUrl = await card.locator(".tw-art").nth(0).locator("a.tw-art-dl").getAttribute("href");
    const xlsxUrl = await card.locator(".tw-art").nth(1).locator("a.tw-art-dl").getAttribute("href");
    const pdfBytes = await bytesOf(pdfUrl!);
    expect(pdfBytes.subarray(0, 5).toString()).toBe("%PDF-");
    const text = (await extractPdfText(pdfBytes)).pages.flatMap((p: any) => p.lines.map((l: any) => l.cells.map((c: any) => c.text).join(" "))).join("\n");
    for (const id of ["TX-M1", "TX-M2", "TX-3"]) expect(text).toContain(id);
    expect(text).toContain("Thermographic inspection of LV connections");
    expect(text).toMatch(/overdue: the latest report set the next inspection for 2026-06-01/i);
    expect(text).toContain("Source references");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await bytesOf(xlsxUrl!));
    const reg = wb.getWorksheet("Inspection Register")!;
    const rows: string[][] = [];
    reg.eachRow((r: any, n: number) => { if (n > 1) rows.push([r.getCell(1).value, r.getCell(10).value]); });
    expect(rows.filter(r => r[1] === "Inspection required").map(r => r[0]).sort()).toEqual(["TX-M1", "TX-M2"]);
    expect(rows.find(r => r[0] === "TX-3")![1]).toBe("Review recommended");
    const body = await card.locator("[data-mail-editor]").innerText();
    expect(body).toMatch(/2 transformers require inspection across Seagirt: (TX-M1, TX-M2|TX-M2, TX-M1)\./);
    expect(body.split(/\s+/).length).toBeLessThanOrEqual(150);

    // Preview: the PDF in the existing preview dialog; the register's rows.
    await card.locator('[data-report-act="preview"]').nth(0).click();
    await expect(page.locator(".isp-docview-frame")).toHaveAttribute("src", /\/reports\/RPT-\d{8}-[a-z0-9]{8}\/artifacts\//);
    await page.click("[data-doc-close]");
    await card.locator('[data-report-act="preview"]').nth(1).click();
    await expect(page.locator(".isp-xlsx-prev tbody tr")).toHaveCount(3);
    await page.click("[data-doc-close]");
    // Sources & criteria: the rules, coverage and missing records.
    await card.locator('[data-report-act="criteria"]').click();
    await expect(card.locator(".tw-rcrit-b")).toContainText("9 transformers evaluated");
    await expect(card.locator(".tw-rcrit-b")).toContainText("Missing records");
    const artifactIds = await card.locator('[data-report-act="preview"]').evaluateAll(els => els.map(e => (e as HTMLElement).dataset.reportArtifact));

    // A row opens the asset (its inspector) and the report stays.
    await card.locator('[data-report-act="assets"]').click();
    await card.locator('.tw-crow[data-asset="TX-M1"]').click();
    await expect(page.locator(".isp-insp, .isp-ops-detail").first()).toBeVisible();
    await expect(card).toBeVisible();

    // "Make the email shorter": only the draft changes; the same files, no new report job.
    const postsBefore = posts.length;
    await page.fill(".isp-askbar input", "Make the email shorter.");
    await page.press(".isp-askbar input", "Enter");
    await expect(page.locator(`${ANSWER} .tw-say`)).toHaveText("I've shortened the email draft.", { timeout: 30_000 });
    const after = page.locator(`${ANSWER} .tw-report`);
    expect(await after.locator('[data-report-act="preview"]').evaluateAll(els => els.map(e => (e as HTMLElement).dataset.reportArtifact))).toEqual(artifactIds);
    expect(posts.length).toBe(postsBefore);

    // Gmail: connect in a popup (the conversation stays), then an edited draft, an explicit confirmation, a real send.
    const mail = page.locator(`${ANSWER} .tw-mail`);
    const askW = () => page.locator(".isp-ask").boundingBox().then(b => b!.width);
    const toggleWidth = async (to: number) => { await page.locator(".isp-askp-width").click(); await expect.poll(askW, { timeout: 60_000 }).toBe(to); };
    await mail.scrollIntoViewIfNeeded();
    await mail.screenshot({ path: test.info().outputPath("composer-1-default-disconnected.png") });
    await toggleWidth(616);
    await mail.screenshot({ path: test.info().outputPath("composer-3-expanded-disconnected.png") });
    await toggleWidth(396);
    const turnsBefore = await page.locator(".isp-turn").count();
    const [popup] = await Promise.all([page.waitForEvent("popup"), mail.locator('[data-report-act="gmailConnect"]').click()]);
    await popup.waitForEvent("close", { timeout: 15_000 }).catch(() => {});
    await expect(mail.locator(".tw-cmp-gm")).toContainText("inspections.demo@gmail.com", { timeout: 15_000 });
    await expect(mail.locator(".tw-cmp-gm")).toContainText("Connected");
    await expect(page.locator(".isp-turn")).toHaveCount(turnsBefore);
    expect([...(await spatial(page)).network.askIds].sort()).toEqual(["TX-3", "TX-M1", "TX-M2"]);
    await expect(mail.locator("[data-mail-why]")).toHaveText("Not sent · Enter the Electrical Maintenance Team's email address.");
    // Recipient chips: a team name is not an address (shown as invalid); Backspace removes; a real address is a chip.
    await mail.locator('[data-chip-input="to"]').fill("maintenance-team");
    await mail.locator('[data-chip-input="to"]').press("Enter");
    await expect(mail.locator('[data-chips="to"] .tw-chip2.is-bad')).toHaveText("maintenance-team");
    await expect(mail.locator("[data-send-btn]")).toBeDisabled();
    await expect(mail.locator("[data-mail-why]")).toContainText("Not an email address");
    await mail.locator('[data-chip-input="to"]').press("Backspace");
    await expect(mail.locator('[data-chips="to"] .tw-chip2')).toHaveCount(0);
    await mail.locator('[data-chip-input="to"]').fill("maint.lead@test.example");
    await mail.locator('[data-chip-input="to"]').press("Enter");
    await expect(mail.locator('[data-chips="to"] .tw-chip2:not(.is-bad)')).toHaveText("maint.lead@test.example");
    await mail.locator('[data-mail="subject"]').fill("Seagirt — transformer inspections to schedule");
    await mail.locator('[data-mail="subject"]').press("Tab");
    // Formatting works: the greeting made bold is kept as <b> in the saved body.
    const editor = mail.locator("[data-mail-editor]");
    await editor.click();
    await editor.evaluate(el => { const r = document.createRange(); r.selectNodeContents(el.querySelector("p")!); const sel = getSelection()!; sel.removeAllRanges(); sel.addRange(r); });
    await mail.locator('[data-fmt="bold"]').click();
    await expect(editor.locator("b, strong").first()).toHaveText("Hi Team,");
    await expect(mail.locator("[data-send-btn]")).toBeEnabled();
    await expect(mail.locator(".tw-att")).toHaveCount(2);
    // Switching widths while editing keeps everything (no remount, no request).
    const draftHtml = await editor.innerHTML();
    await toggleWidth(616);
    await mail.screenshot({ path: test.info().outputPath("composer-4-expanded-connected.png") });
    await toggleWidth(396);
    await toggleWidth(616);
    await toggleWidth(396);
    expect(await editor.innerHTML()).toBe(draftHtml);
    await expect(mail.locator('[data-chips="to"] .tw-chip2')).toHaveText(["maint.lead@test.example"]);
    await expect(mail.locator('[data-mail="subject"]')).toHaveValue("Seagirt — transformer inspections to schedule");
    await mail.screenshot({ path: test.info().outputPath("composer-2-default-connected.png") });
    await mail.locator("[data-send-btn]").click();
    const dialog = mail.locator(".tw-mconf");
    // It opens where the user is: on screen, next to the Send button.
    await expect(dialog).toBeInViewport();
    await expect(dialog).toContainText("inspections.demo@gmail.com");
    await expect(dialog).toContainText("maint.lead@test.example");
    await expect(dialog).toContainText("Seagirt — transformer inspections to schedule");
    await expect(dialog).toContainText("2 · Transformer_Inspection_Report_2026-11-26.pdf");
    await expect(dialog).toContainText("illustrative demo data");
    await expect(dialog.locator('[data-report-act="sendConfirm"]')).toBeDisabled();
    expect(gmailSent).toHaveLength(0);
    await dialog.locator("[data-mail-ack]").check();
    await page.screenshot({ path: test.info().outputPath("gmail-3-confirm.png") });
    await dialog.locator('[data-report-act="sendConfirm"]').click();
    await expect(mail.locator(".tw-msent-h")).toHaveText("✓ Email sent successfully", { timeout: 15_000 });
    // The Gmail message id is kept in the audit record, not shown.
    await expect(mail.locator(".tw-msent")).not.toContainText("18c0f2a9d1e3b7aa");
    await expect(mail.locator(".tw-msent")).not.toContainText("Gmail ID");
    await expect(mail.locator(".tw-msent")).toContainText("maint.lead@test.example");
    await expect(mail.locator(".tw-cmp-st")).toHaveText("Sent");
    await page.screenshot({ path: test.info().outputPath("gmail-4-sent.png") });
    // One message, with the report's own files as attachments.
    expect(gmailSent).toHaveLength(1);
    const mime = Buffer.from(gmailSent[0], "base64url").toString("latin1");
    expect(mime).toMatch(/^From: inspections\.demo@gmail\.com$/m);
    expect(mime).toMatch(/^To: maint\.lead@test\.example$/m);
    const pdfAgain = await bytesOf((await page.locator(`${ANSWER} .tw-art`).nth(0).locator("a.tw-art-dl").getAttribute("href"))!);
    expect(mime.replace(/\r\n/g, "")).toContain(pdfAgain.toString("base64").slice(0, 200));
    expect(mime).toMatch(/filename=.?Transformer_Inspection_Register_2026-11-26\.xlsx/);
    // The formatted body and its plain-text alternative.
    expect(mime).toMatch(/Content-Type: text\/html/);
    expect(mime).toMatch(/Content-Type: text\/plain/);
    // Send history: in the ⋯ menu at the default width.
    await mail.locator('[data-report-act="mailMenu"]').click();
    await mail.locator('.tw-cmp-pop [data-report-act="sendHistory"]').click();
    await expect(mail.locator(".tw-mhist")).toContainText("Sent to maint.lead@test.example");

    // The expanded panel: the report and the email use the room (the files side by side); nothing is regenerated.
    const reportPosts = posts.length;
    await page.locator(".isp-askp-width").click();
    await expect(page.locator(".isp-askp-width")).toHaveAttribute("aria-pressed", "true");
    // (Frames are sparse here with the inspector's focus effect running: the transition can take a while to finish.)
    await expect.poll(async () => (await page.locator(".isp-ask").boundingBox())!.width, { timeout: 60_000 }).toBe(616);
    const arts = page.locator(`${ANSWER} .tw-art`);
    const [b0, b1] = [(await arts.nth(0).boundingBox())!, (await arts.nth(1).boundingBox())!];
    expect(Math.abs(b0.y - b1.y)).toBeLessThan(2);
    expect(b1.x).toBeGreaterThan(b0.x + b0.width - 1);
    await expect(mail.locator(".tw-msent-h")).toHaveText("✓ Email sent successfully");
    await page.locator(`${ANSWER} .tw-report`).scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath("width-3-expanded-report.png") });
    expect(posts.length).toBe(reportPosts);
    await page.locator(".isp-askp-width").click();
    await expect.poll(async () => (await page.locator(".isp-ask").boundingBox())!.width, { timeout: 60_000 }).toBe(396);

    // Stop: while an answer runs the send button is a Stop button; stopping says so, drops the late result and
    // cancels the report job on the server. Esc does the same. Then the button sends again.
    ctl.gate = new Promise<void>(r => { release = r; });
    const send = page.locator(".isp-askp .isp-send");
    await page.fill(".isp-askbar input", "Prepare a report of all transformers requiring inspection.");
    await page.press(".isp-askbar input", "Enter");
    await expect(send).toHaveAttribute("aria-label", "Stop the answer");
    await expect(send).toHaveClass(/is-busy/);
    await page.screenshot({ path: test.info().outputPath("stop-button.png") });
    await send.click();
    // Stopped before the job exists ("Stopped."), or a running job cancelled on the server.
    await expect(page.locator(`${ANSWER} .tw-say`)).toHaveText(/^(Stopped\.|Report generation was cancelled\.)$/);
    await expect(send).toHaveAttribute("aria-label", "Send question");
    release();
    await expect.poll(() => cancels.length, { timeout: 10_000 }).toBe(1);
    await page.waitForTimeout(800);
    await expect(page.locator(`${ANSWER} .tw-say`)).toHaveText(/^(Stopped\.|Report generation was cancelled\.)$/);
    await expect(page.locator(`${ANSWER} .tw-art`)).toHaveCount(0);
    ctl.gate = new Promise<void>(r => { release = r; });
    await page.fill(".isp-askbar input", "Prepare a report of all cranes requiring inspection.");
    await page.press(".isp-askbar input", "Enter");
    await expect(send).toHaveClass(/is-busy/);
    await page.keyboard.press("Escape");
    await expect(page.locator(`${ANSWER} .tw-say`)).toHaveText("Stopped.");
    await expect(send).not.toHaveClass(/is-busy/);
    release();
    ctl.gate = null;
    await expect.poll(() => cancels.length, { timeout: 10_000 }).toBe(2);

    // A plain question is an evaluation, not a report; other categories go through the same workflow.
    await page.fill(".isp-askbar input", "Which transformers require inspection?");
    await page.press(".isp-askbar input", "Enter");
    await expect(page.locator(`${ANSWER} .tw-say`)).toHaveText("I found 2 transformers requiring inspection.", { timeout: 60_000 });
    await expect(page.locator(`${ANSWER} .tw-art`)).toHaveCount(0);
    await expect(page.locator(`${ANSWER} .tw-mail`)).toHaveCount(0);
    await expect(page.locator(`${ANSWER} .tw-crow`)).toHaveCount(3);
    for (const [q, say] of [["Prepare a report of all circuit breakers requiring inspection.", "No circuit breakers meet the available inspection-required criteria."],
      ["Prepare a report of all cranes requiring inspection.", "No cranes meet the available inspection-required criteria."]]) {
      await page.fill(".isp-askbar input", q);
      await page.press(".isp-askbar input", "Enter");
      await expect(page.locator(`${ANSWER} .tw-say`)).toHaveText(say, { timeout: 60_000 });
      await expect(page.locator(`${ANSWER} .tw-say2`)).toContainText("No files were generated");
    }
    await page.fill(".isp-askbar input", "Create an Excel register of all lighting assets.");
    await page.press(".isp-askbar input", "Enter");
    await expect(page.locator(`${ANSWER} .tw-art`)).toHaveCount(1, { timeout: 60_000 });
    await expect(page.locator(`${ANSWER} .tw-art`)).toContainText("XLSX");
    await expect(page.locator(`${ANSWER} .tw-say`)).toContainText(/^I found \d+ (high-mast lights|lighting circuits)\.$/);
    await page.screenshot({ path: test.info().outputPath("report-lighting.png") });
    await page.context().unroute("**/api/gmail/**");
  });

  test("16 Ask the Twin width: expand and restore, kept apart from collapsing, remembered; nothing else changes", async ({ page }) => {
    test.setTimeout(300_000);
    await mockSpatial(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openTwin(page, "&screen=ifc-spatial");
    await ready(page);
    await page.evaluate(() => localStorage.removeItem("ifcSpatial.askWidth"));
    await openAsk(page);
    const ask = page.locator(".isp-ask");
    const btn = page.locator(".isp-askp-width");
    const width = async () => (await ask.boundingBox())!.width;
    // First visit: the existing default width, the expand button before the collapse button.
    const original = await width();
    expect(original).toBe(396);
    await expect(btn).toHaveAttribute("aria-pressed", "false");
    await expect(btn).toHaveAttribute("aria-label", "Expand panel width");
    await expect(btn).toHaveAttribute("title", "Expand panel width");
    expect(await page.locator(".isp-askp-head > button, .isp-askp-head .isp-askp-areabtn").evaluateAll(b => b.map(x => x.className))).toEqual(["isp-askp-areabtn", "isp-askp-width", "isp-askp-collapse"]);
    // A conversation with results on the map.
    await page.fill(".isp-askbar input", "Show me all transformers installed across Seagirt.");
    await page.press(".isp-askbar input", "Enter");
    await expect(page.locator(".isp-turn")).toHaveCount(1);
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.askIds.length > 0);
    await page.waitForTimeout(1500);
    const before = await spatial(page);
    const answer = await page.locator(".isp-turn .isp-msg-ans").innerHTML();
    const gid = NETWORK.elements.find((e: any) => e.networkId === "TX-M1").globalId;
    // The camera has finished its flight to the results before anything is compared.
    const pos = () => page.evaluate(g => JSON.stringify((window as any).__ifcSpatial.screenPositionOf(g)), gid);
    let at = await pos();
    // (At SwiftShader's frame rate two close readings can match mid-flight: three equal readings 1.5 s apart.)
    for (let i = 0, same = 0; i < 40 && same < 2; i += 1) { await page.waitForTimeout(1500); const now = await pos(); same = now === at ? same + 1 : 0; at = now; }
    await page.screenshot({ path: test.info().outputPath("width-1-default.png") });
    // (The flight's last frames can be seconds apart here: wait it out, then take the reference.)
    await page.waitForTimeout(6000);
    at = await pos();
    // Expand: wider, smoothly; the icon and label change; no request; the conversation, highlights and camera stay.
    const requests: string[] = [];
    // (The periodic ACC version check, /models?refresh=1 every 60 s, is the app's own timer, not the toggle.)
    page.on("request", r => { if (/\/api\//.test(r.url()) && !/\/models\?refresh=1$/.test(r.url())) requests.push(r.url()); });
    // A 250 ms transition on the width (checked as a running CSS transition: frames are too sparse under SwiftShader to sample).
    await btn.click();
    const anim = await page.evaluate(() => document.querySelector(".isp-ask")!.getAnimations().map((a: any) => ({ prop: a.transitionProperty, duration: a.effect.getTiming().duration })));
    expect(anim).toContainEqual({ prop: "width", duration: 250 });
    await expect(btn).toHaveAttribute("aria-pressed", "true");
    await expect(btn).toHaveAttribute("aria-label", "Restore original width");
    await expect(btn).toHaveAttribute("title", "Restore original width");
    await expect.poll(width).toBe(616);
    const panel = (await ask.boundingBox())!;
    expect(panel.x).toBe(76);
    expect((await page.locator(".isp-askp").boundingBox())!.height).toBeCloseTo((await page.locator(".isp-askp").boundingBox())!.height, 0);
    await page.screenshot({ path: test.info().outputPath("width-2-expanded.png") });
    expect(requests).toEqual([]);
    const after = await spatial(page);
    expect(after.network.askIds).toEqual(before.network.askIds);
    expect(after.network.askWidth).toBe("expanded");
    expect(await page.locator(".isp-turn .isp-msg-ans").innerHTML()).toBe(answer);
    expect(await pos()).toBe(at);
    // Collapse and reopen: the width mode is kept; collapsing does not change the preference.
    await page.click('[data-act="askCollapse"]');
    await expect(ask).toHaveClass(/is-collapsed/);
    expect(await page.evaluate(() => localStorage.getItem("ifcSpatial.askWidth"))).toBe("expanded");
    await page.click(".isp-askp-launcher");
    await expect(ask).not.toHaveClass(/is-collapsed/);
    await expect.poll(width).toBe(616);
    await expect(page.locator(".isp-turn")).toHaveCount(1);
    // Restored after a reload.
    await page.reload();
    await ready(page);
    await openAsk(page);
    await expect(btn).toHaveAttribute("aria-pressed", "true");
    await expect.poll(width).toBe(616);
    // Restore, by keyboard: exactly the original width.
    await btn.focus();
    await page.keyboard.press("Enter");
    await expect(btn).toHaveAttribute("aria-pressed", "false");
    await expect.poll(width).toBe(original);
    expect(await page.evaluate(() => localStorage.getItem("ifcSpatial.askWidth"))).toBe("default");
    await page.screenshot({ path: test.info().outputPath("width-4-restored.png") });
    // A wide screen: about 800px.
    await page.setViewportSize({ width: 1920, height: 1080 });
    await btn.click();
    await expect.poll(width).toBe(800);
    await btn.click();
    await expect.poll(width).toBe(420);
  });

  test("17 Power Status and Active Alerts: one compact panel, alerts grouped, no scrollbar, paged to the window", async ({ page }) => {
    test.setTimeout(300_000);
    // Seven alerts like the reference model: three reported without power, four degraded.
    const status: Record<string, Record<string, string>> = {};
    for (const id of ["STS-01", "STS-02", "HM-1"]) status[id] = { PowerStatus: "No power", StatusDate: "2026-11-24" };
    for (const id of ["TX-1", "TX-2", "TX-3", "TX-4"]) status[id] = { PowerStatus: "Powered", StatusFlag: "Overheating", StatusDate: "2026-11-23" };
    await mockSpatial(page, { status });
    await page.setViewportSize({ width: 1440, height: 900 });
    await openTwin(page, "&screen=ifc-spatial");
    await ready(page);
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().ops?.summary);
    await page.click(".isp-power");
    const ops = page.locator(".isp-ops");
    await expect(ops).toBeVisible();
    const summary = (await spatial(page)).ops.summary;
    // Counts from the model's statuses (each asset once; degraded counted as powered in the share, not twice).
    // (The 3D fixture's own test transformer is connected to nothing, so it is a fourth asset without power.)
    expect(summary.counts.DEGRADED).toBe(4);
    expect(summary.counts.NO_POWER).toBeGreaterThanOrEqual(3);
    const total = summary.counts.NO_POWER + summary.counts.DEGRADED + summary.counts.OFFLINE;
    for (const key of ["POWERED", "NO_POWER", "DEGRADED", "OFFLINE"]) await expect(page.locator(`.isp-ops-row[data-ops-status="${key}"] b`)).toHaveText(String(summary.counts[key]));
    await expect(page.locator(".isp-ops-donut text").first()).toHaveText(`${Math.round(summary.poweredPct)}%`);
    expect((await page.locator(".isp-ops-donut").boundingBox())!.width).toBe(112);
    // Grouped, most severe first; the status is in the group heading, not repeated on each row.
    await expect(page.locator(".isp-ops-ghead span")).toHaveText(["No Power", "Degraded"]);
    await expect(page.locator(".isp-ops-ghead b")).toHaveText([String(summary.counts.NO_POWER), "4"]);
    await expect(page.locator(".isp-ops-group.is-no_power .isp-ops-alert")).toHaveCount(summary.counts.NO_POWER);
    await expect(page.locator(".isp-ops-group.is-degraded .isp-ops-alert")).toHaveCount(4);
    // On the map: alert assets pulse and are named by id only while the panel is open.
    const named = (await spatial(page)).network.alertNames as string[];
    expect(named).toHaveLength(total);
    for (const id of ["STS-01", "STS-02", "HM-1", "TX-1", "TX-2", "TX-3", "TX-4"]) expect(named).toContain(id);
    await expect(page.locator(".isp-ops-alert").first()).not.toContainText("No Power");
    await expect(page.locator(".isp-ops-alert").first()).not.toContainText("Status:");
    const rowH = (await page.locator(".isp-ops-alert").first().boundingBox())!.height;
    expect(rowH).toBeGreaterThanOrEqual(44);
    expect(rowH).toBeLessThanOrEqual(52);
    // All seven on screen, no pager, no scrollbar: the panel ends above the bottom of the window.
    const noScroll = () => ops.evaluate(el => el.scrollHeight <= el.clientHeight + 1);
    const inView = async () => { const b = (await ops.boundingBox())!; return b.y >= 56 && b.y + b.height <= page.viewportSize()!.height; };
    await expect(page.locator(".isp-ops-pager")).toHaveCount(0);
    expect(await noScroll()).toBe(true);
    expect(await inView()).toBe(true);
    const w = (await ops.boundingBox())!.width;
    expect(w).toBeGreaterThanOrEqual(336);
    expect(w).toBeLessThanOrEqual(400);
    await page.screenshot({ path: test.info().outputPath("ops-1440x900.png") });
    await ops.screenshot({ path: test.info().outputPath("ops-panel-1440.png") });
    // A group collapses on its own; a status row filters the alerts (and the map).
    await page.click('.isp-ops-ghead[data-ops-group="DEGRADED"]');
    await expect(page.locator(".isp-ops-group.is-degraded .isp-ops-alert")).toHaveCount(0);
    await expect(page.locator('.isp-ops-ghead[data-ops-group="DEGRADED"]')).toHaveAttribute("aria-expanded", "false");
    await page.click('.isp-ops-ghead[data-ops-group="DEGRADED"]');
    await page.click('.isp-ops-row[data-ops-status="DEGRADED"]');
    await expect(page.locator(".isp-ops-ghead span")).toHaveText(["Degraded"]);
    await expect(page.locator(".isp-ops-alerts h3 small")).toHaveText(`4 of ${total}`);
    await page.click('.isp-ops-row[data-ops-status="DEGRADED"]');
    await expect(page.locator(".isp-ops-alert")).toHaveCount(total);
    // A row selects its asset through the existing workflow (selection, inspector).
    await page.click('[data-ops-alert="TX-2"]');
    await expect.poll(async () => (await spatial(page)).network.selectedId).toBe("TX-2");
    await expect(page.locator('[data-ops-alert="TX-2"]')).toHaveClass(/is-selected/);
    // Other desktop sizes: on screen, no scrollbar; a short window pages the alerts and every alert stays reachable.
    for (const [vw, vh] of [[1920, 1080], [1366, 768], [1288, 624], [1280, 520]]) {
      await page.setViewportSize({ width: vw, height: vh });
      // The resize event comes with a frame (sparse under SwiftShader): let two frames pass first.
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      await expect.poll(noScroll, { message: `${vw}x${vh} scroll` }).toBe(true);
      expect(await inView(), `${vw}x${vh} in view`).toBe(true);
      const seen = new Set<string>();
      for (let i = 0; i < 8; i += 1) {
        for (const id of await page.locator(".isp-ops-alert").evaluateAll(els => els.map(e => (e as HTMLElement).dataset.opsAlert!))) seen.add(id);
        const next = page.locator('.isp-ops-pager [data-ops-page="1"]');
        if (!(await next.count()) || await next.isDisabled()) break;
        await next.click();
        expect(await noScroll()).toBe(true);
      }
      expect(seen.size, `${vw}x${vh}: every alert reachable`).toBe(total);
      if (await page.locator(".isp-ops-pager").count()) await expect(page.locator(".isp-ops-pager span")).toHaveText(new RegExp(`^Showing \\d+–\\d+ of ${total} alerts$`));
      await page.screenshot({ path: test.info().outputPath(`ops-${vw}x${vh}.png`) });
    }
    // Collapsed: only no-power assets pulse, and nothing is named.
    await page.click(".isp-power");
    expect((await spatial(page)).network.alertNames).toEqual([]);
    // Ask the Twin's welcome fits the panel at 100% zoom on a laptop (no scrollbar).
    await page.setViewportSize({ width: 1288, height: 624 });
    await openAsk(page);
    await page.waitForTimeout(300);
    expect(await page.locator(".isp-askp-body").evaluate(el => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    await page.screenshot({ path: test.info().outputPath("ask-1288x624.png") });
  });

  test("18 a simulated outage started from Ask the Twin: selecting the offline asset opens the Outage Simulation panel", async ({ page }) => {
    test.setTimeout(300_000);
    await mockSpatial(page);
    await openTwin(page, "&screen=ifc-spatial");
    await ready(page);
    await openAsk(page);
    await page.fill(".isp-askbar input", "What happens if TX-M1 fails?");
    await page.press(".isp-askbar input", "Enter");
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.sim?.id === "TX-M1");
    // Answered in the conversation: no panel yet.
    await expect(page.locator(".isp-sim")).toHaveCount(0);
    await page.click('[data-act="askCollapse"]');
    // The offline asset, selected (as a click on its map symbol does): the simulation panel, not "Simulate outage".
    await page.evaluate(() => (window as any).__ifcSpatial.selectAsset("TX-M1"));
    await expect(page.locator(".isp-sim")).toBeVisible();
    await expect(page.locator(".isp-sim")).toContainText("TX-M1");
    await expect(page.locator(".isp-sim")).toContainText("Reset Simulation");
    await expect(page.locator('[data-ops-investigate], [data-act="simulateAsset"]').filter({ hasText: /Simulate outage/ })).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("sim-from-ask-panel.png") });
    // Reset ends the simulation and closes its panel.
    await page.locator(".isp-sim .isp-sim-reset").click();
    await expect(page.locator(".isp-sim")).toHaveCount(0);
  });

  test("19 Select Area: draw a rectangle and a polygon, area-scoped answers, supply beyond the area, outage by area, change and clear", async ({ page }) => {
    test.setTimeout(480_000);
    const SHOTS = process.env.AREA_SHOTS ?? null;
    const shot = async (name: string, locator?: any) => { if (SHOTS) await (locator ?? page).screenshot({ path: `${SHOTS}/${name}.png` }); };
    const calls = await mockSpatial(page);
    await page.setViewportSize({ width: 1600, height: 900 });
    await openTwin(page, "&screen=ifc-spatial");
    await ready(page);
    await openAsk(page);
    const area = () => page.evaluate(() => (window as any).__ifcSpatial.state().network.area);
    const answer = () => page.evaluate(() => (window as any).__ifcSpatial.state().network.answer);
    const askQ = async (q: string) => { await page.fill(".isp-askbar input", q); await page.press(".isp-askbar input", "Enter"); };
    const waitKind = (kind: string) => page.waitForFunction(k => { const a = (window as any).__ifcSpatial.state().network.answer; return a?.kind === k && a.status !== "loading"; }, kind, { timeout: 60_000 });
    const screenOf = (ids: string[]) => page.evaluate(list => list.map(id => (window as any).__ifcSpatial.assetScreenPosition(id)), ids);
    const scope = page.locator(`${ANSWER} .tw-scope`);

    // ---- the button and its menu ----
    const btn = page.locator(".isp-askp-areabtn");
    await expect(btn).toHaveAttribute("aria-label", "Select an area on the map");
    await expect(btn).toHaveAttribute("aria-pressed", "false");
    await btn.click();
    const menu = page.locator(".isp-askp-areamenu");
    await expect(menu.getByRole("menuitem")).toHaveText(["Draw rectangle", "Draw polygon", "Cancel"]);
    await shot("01-select-area-button", page.locator(".isp-askp"));
    // Cancel from the menu: nothing is drawn.
    await menu.getByRole("menuitem", { name: "Cancel" }).click();
    await expect(menu).toBeHidden();
    expect(await area()).toBeNull();

    // ---- a rectangle around the western cranes: press, drag, release ----
    await btn.click();
    await menu.getByRole("menuitem", { name: "Draw rectangle" }).click();
    await expect(page.locator(".isp-area-hint")).toContainText("drag on the map");
    expect(await page.evaluate(() => (window as any).__ifcSpatial.area.drawing())).toBe(true);
    const cranes = await screenOf(["STS-04", "STS-05", "STS-06"]);
    const xs = cranes.map((p: any) => p.x), ys = cranes.map((p: any) => p.y);
    const r0 = { x: Math.min(...xs) - 28, y: Math.min(...ys) - 28 }, r1 = { x: Math.max(...xs) + 28, y: Math.max(...ys) + 28 };
    expect(r0.x).toBeGreaterThan((await page.locator(".isp-askp").boundingBox())!.x + 430);
    // A click on a map asset while drawing is a corner, never a selection.
    await page.mouse.move(r0.x, r0.y);
    await page.mouse.down();
    await page.mouse.move((r0.x + r1.x) / 2, (r0.y + r1.y) / 2, { steps: 4 });
    await page.mouse.move(r1.x, r1.y, { steps: 4 });
    await shot("02-rectangle-drawing");
    await page.mouse.up();
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.area, null, { timeout: 30_000 });
    const a1 = await area();
    expect(a1.selectionType).toBe("RECTANGLE");
    for (const id of ["STS-04", "STS-05", "STS-06"]) expect(a1.inside).toContain(id);
    expect(a1.inside).not.toContain("TX-M1");
    expect(calls.area.length).toBe(1);
    expect(calls.area[0].geometry.type).toBe("Polygon");
    expect((await page.evaluate(() => (window as any).__ifcSpatial.state().network.selectedId))).toBeNull();
    expect(await page.evaluate(() => (window as any).__ifcSpatial.area.drawing())).toBe(false);
    await expect(btn).toHaveClass(/is-active/);

    // ---- the compact card and at most four suggestions ----
    const card = page.locator(".isp-askp-area .isp-area-card");
    await expect(card).toContainText("Selected area");
    await expect(card).toContainText(`${a1.inside.length} assets`);
    await expect(card).toContainText(a1.zone ?? "Custom selected area");
    const chips = page.locator(`${ANSWER} .tw-chip`);
    expect(await chips.count()).toBeGreaterThan(0);
    expect(await chips.count()).toBeLessThanOrEqual(4);
    await shot("04-area-summary", page.locator(".isp-askp"));

    // ---- inventory, scoped to the area ----
    await askQ("How many electrical assets are in this area?");
    await waitKind("Area inventory");
    await expect(scope).toContainText("Selected area");
    expect((await answer()).status).toBe("answered");
    const askIds = await page.evaluate(() => (window as any).__ifcSpatial.state().network.askIds);
    expect(askIds.every((id: string) => a1.inside.includes(id))).toBe(true);
    await shot("05-area-inventory", page.locator(".isp-askp"));
    await askQ("Show all cranes in this area");
    await waitKind("Area inventory");
    await expect(page.locator(`${ANSWER} .tw-say`)).toContainText(/\d+ cranes? in the selected area/);

    // ---- status: only the area's assets ----
    await askQ("Which assets are degraded or without power?");
    await waitKind("Area power status");
    await expect(scope).toContainText("Selected area");

    // ---- supply: traced through the whole network, equipment outside the area marked ----
    await askQ("Which transformers supply this area?");
    await waitKind("Area supply");
    const dep = page.locator(`${ANSWER} .tw-dep`);
    await expect(dep).toBeVisible();
    const outside = await dep.locator(".tw-dep-where.is-out").count();
    expect(outside).toBeGreaterThan(0);
    await expect(page.locator(`${ANSWER} .tw-dep-legend`)).toContainText("Outside the area");
    await shot("06-supply-dependencies", page);
    await askQ("Are any of these transformers located outside the selected area?");
    await waitKind("Area supply");
    await expect(page.locator(`${ANSWER} .tw-say`)).toContainText(/^Yes/);
    const outTx = await page.evaluate(() => (window as any).__ifcSpatial.state().network.askIds[0]);
    expect(a1.inside).not.toContain(outTx);

    // ---- outage: the whole network simulated, consumers split by the area ----
    await askQ(`What happens if ${outTx} shuts down?`);
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.answer?.kind === "Outage simulation", null, { timeout: 60_000 });
    const out = page.locator(`${ANSWER} .tw-out`);
    await expect(out).toContainText("Inside the selected area");
    await expect(out).toContainText("Outside the area");
    await shot("07-outage-by-area", page.locator(".isp-askp"));
    await page.locator(`${ANSWER} [data-act="simPanel"]`).click();
    await expect(page.locator(".isp-sim")).toBeVisible();
    await page.locator(".isp-sim .isp-sim-reset").click();
    await expect(page.locator(".isp-sim")).toHaveCount(0);

    // ---- a result row focuses its asset; the area stays ----
    await askQ("Show the cranes in this area");
    await waitKind("Area inventory");
    await page.locator(`${ANSWER} .tw-crow`).first().click();
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.selectedId);
    expect((await area()).selectionId).toBe(a1.selectionId);

    // ---- the whole terminal on request, without clearing the area ----
    await askQ("Show all degraded assets across Seagirt");
    await page.waitForFunction(() => { const a = (window as any).__ifcSpatial.state().network.answer; return a && a.kind === "Power status"; }, null, { timeout: 60_000 });
    await expect(scope).toContainText("Entire terminal");
    expect((await area()).selectionId).toBe(a1.selectionId);

    // ---- Escape cancels a drawing; the area is unchanged ----
    await btn.click();
    await menu.getByRole("menuitem", { name: "Draw polygon" }).click();
    await expect(page.locator(".isp-area-hint")).toContainText("Click to add corners");
    await page.keyboard.press("Escape");
    await expect(page.locator(".isp-area-hint")).toBeHidden();
    expect(await page.evaluate(() => (window as any).__ifcSpatial.area.drawing())).toBe(false);
    expect((await area()).selectionId).toBe(a1.selectionId);

    // ---- a polygon around the main substation: click the corners, Finish ----
    // Back to the opening view (the crane clicked above is zoomed in); the area is kept by Reset view.
    await page.click('[data-cam="home"]');
    await page.waitForFunction(() => { const s = (window as any).__ifcSpatial.assetScreenPosition("TX-M1"); return s && s.x > 560 && s.x < 1500 && s.y > 120 && s.y < 800; }, null, { timeout: 30_000 });
    await page.waitForTimeout(1500);
    expect((await area()).selectionId).toBe(a1.selectionId);
    await btn.click();
    await menu.getByRole("menuitem", { name: "Draw polygon" }).click();
    const [m1, m2] = await screenOf(["TX-M1", "TX-M2"]);
    const cx = (m1.x + m2.x) / 2, cy = (m1.y + m2.y) / 2, rr = 46;
    for (const [dx, dy] of [[-rr, -rr], [rr, -rr * 0.8], [rr * 1.1, rr], [-rr * 0.9, rr * 1.1]]) { await page.mouse.click(cx + dx, cy + dy); await page.waitForTimeout(400); }
    await expect(page.locator(".isp-area-hint")).toContainText("(4)");
    await shot("03-polygon-drawing");
    await page.locator('.isp-area-hint [data-area-hint="finish"]').click();
    await page.waitForFunction(id => { const a = (window as any).__ifcSpatial.state().network.area; return a && a.selectionId !== id; }, a1.selectionId, { timeout: 30_000 });
    const a2 = await area();
    expect(a2.selectionType).toBe("POLYGON");
    expect(a2.inside).toEqual(expect.arrayContaining(["TX-M1", "TX-M2"]));
    expect(a2.inside).not.toContain("STS-05");
    // The new area, not the previous one, answers.
    await askQ("How many assets are in this area?");
    await waitKind("Area inventory");
    const ids2 = await page.evaluate(() => (window as any).__ifcSpatial.state().network.askIds);
    expect(ids2.some((id: string) => a1.inside.includes(id) && !a2.inside.includes(id))).toBe(false);

    // ---- both widths keep the area and the conversation ----
    await page.locator(".isp-askp-width").click();
    await expect.poll(async () => (await page.locator(".isp-ask").boundingBox())!.width, { timeout: 20_000 }).toBeGreaterThan(500);
    await expect(card).toBeVisible();
    await shot("11-expanded-width", page);
    await page.locator(".isp-askp-width").click();
    await expect.poll(async () => (await page.locator(".isp-ask").boundingBox())!.width, { timeout: 20_000 }).toBeLessThan(450);
    await expect(card).toBeVisible();
    await shot("10-default-width", page);

    // ---- clear: full-terminal answers again, the conversation stays ----
    const turns = await page.locator(".isp-turn").count();
    await page.locator('.isp-area-card [data-act="areaClear"]').click();
    await expect(page.locator(".isp-askp-area")).toBeHidden();
    expect(await area()).toBeNull();
    await expect(btn).not.toHaveClass(/is-active/);
    expect(await page.locator(".isp-turn").count()).toBe(turns);
    await askQ("Which assets are degraded?");
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.answer?.kind === "Power status", null, { timeout: 60_000 });
    await expect(scope).toHaveCount(0);
    await shot("12-cleared", page);
    // An area question with none selected says so.
    await askQ("Which transformers supply this area?");
    await waitKind("Select Area");
    await expect(page.locator(`${ANSWER} .tw-say`)).toHaveText("No area is selected.");
  });

  test("20 maintenance investigation: 'what needs to be fixed' for degraded assets reads their ACC inspections (not a status summary), follow-ups resolve the asset", async ({ page }) => {
    test.setTimeout(420_000);
    const SHOTS = process.env.AREA_SHOTS ?? null;
    const shot = async (name: string, locator?: any) => { if (SHOTS) await (locator ?? page).screenshot({ path: `${SHOTS}/${name}.png` }); };
    const { createIfcSpatialApi } = await import("../server/ifcSpatial/api.mjs");
    const { specSheet, inspectionReport } = await import("../tests/pdfFixtures.mjs");
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { Readable } = await import("node:stream");
    // TX-M2 is degraded in the model (StatusFlag POOR CONDITION); its ACC records: three dated inspections.
    const pdfs: Record<string, Uint8Array> = {
      "TX-M2_Transformer.pdf": specSheet({ assetId: "TX-M2", fields: [["Rating", "34.5/13.8 kV, 12 MVA"]] }),
      "TX-M2_Transformer_Inspection-2024-001_2024-03-12.pdf": inspectionReport({ assetId: "TX-M2", date: "2024-03-12", number: "M2-24", condition: "GOOD (4/5)", findings: [["Bushings (HV and LV)", "OK", "Clean."]] }),
      "TX-M2_Transformer_Inspection-2025-001_2025-04-10.pdf": inspectionReport({ assetId: "TX-M2", date: "2025-04-10", number: "M2-25", condition: "FAIR (3/5)", findings: [["Radiators and cooling fans", "Attention", "Weep at radiator 3 valve."]], actions: [["Re-sample oil for DGA", "Medium", "2025-10-10"]] }),
      "TX-M2_Transformer_Inspection-2026-001_2026-10-28.pdf": inspectionReport({ assetId: "TX-M2", date: "2026-10-28", number: "M2-26", condition: "POOR (2/5)", findings: [["Radiators and cooling fans", "Defect", "Oil leaking at radiator 3 isolation valve."], ["Cooling fans", "Defect", "Fan 4 failed."], ["Bushings (HV and LV)", "Attention", "Discolouration on LV X2 connector."]], actions: [["Repair radiator 3 isolation valve", "High", "2026-12-15"]] }),
    };
    const tree: Record<string, { folders: { id: string; name: string }[]; files: string[] }> = {
      top: { folders: [{ id: "docs", name: "Asset Documentation" }], files: [] }, docs: { folders: [{ id: "f2", name: "02_Transformers" }], files: [] }, f2: { folders: [], files: Object.keys(pdfs) } };
    const client = {
      async getAll(path: string) {
        const id = decodeURIComponent(/folders\/([^/]+)\/contents/.exec(path)![1]);
        const node = tree[id] ?? { folders: [], files: [] };
        return { data: [...node.folders.map(f => ({ type: "folders", id: f.id, attributes: { displayName: f.name } })),
          ...node.files.map(f => ({ type: "items", id: `urn:item:${f}`, attributes: { displayName: f }, relationships: { tip: { data: { id: `urn:v:${f}?version=1` } } }, links: { webView: { href: `https://acc.autodesk.com/docs/files/projects/p?entityId=${f}` } } }))],
          included: node.files.map(f => ({ type: "versions", id: `urn:v:${f}?version=1`, attributes: { name: f, versionNumber: 1, fileType: "pdf", storageSize: pdfs[f].length, lastModifiedTime: "2026-11-25T08:00:00Z" } })) };
      },
      async get() { return { data: {} }; },
    };
    const model = readFileSync(new URL("../tests/fixtures/ifc/seagirt-compare-v2.ifc", import.meta.url));
    const v = "urn:model?version=3";
    const files = { hub: { id: "h" }, project: { id: "b.p", name: "Seagirt Electrical Digital Twin POC" }, topFolders: [{ id: "top", name: "Project Files" }],
      files: [{ fileName: "seagirt_power_network.ifc", itemId: "urn:i", tipVersionId: v, versions: [{ id: v, versionNumber: 3 }] }] };
    const analysed: string[] = [];
    const api = createIfcSpatialApi({ aps: { dataClient: () => client, projectFiles: async () => files, sessionId: () => "browser-session" }, cacheDir: mkdtempSync(join(tmpdir(), "ifc-maint-e2e-")),
      logger: { info() {}, warn() {}, error() {} }, download: async () => ({ bytes: model }), now: () => Date.parse("2026-11-26T09:00:00Z"),
      openStream: async (_c: unknown, _p: unknown, versionId: string) => {
        const name = versionId.replace(/^urn:v:/, "").replace(/\?.*$/, "");
        return { body: Readable.from([Buffer.from(pdfs[name])]), contentLength: pdfs[name].length, fileName: name };
      } });
    await page.route(/googleapis\.com/, route => route.abort());
    await page.route("**/api/ifc-spatial/**", async route => {
      const u = new URL(route.request().url());
      if (u.pathname.endsWith("/documents/analysis")) analysed.push(u.searchParams.get("asset")!);
      const body = route.request().postDataBuffer();
      const req: any = Readable.from(body ? [body] : []);
      Object.assign(req, { method: route.request().method(), url: u.pathname + u.search, headers: {} });
      let status = 200, headers: any = {}; const parts: Buffer[] = [];
      await api.handle(req, { writeHead(s: number, h: any) { status = s; headers = h; }, write(c: any) { parts.push(Buffer.from(c)); }, end(b: any) { if (b) parts.push(Buffer.from(b)); } } as any);
      await route.fulfill({ status, headers, body: Buffer.concat(parts) });
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await openTwin(page, "&screen=ifc-spatial");
    await page.waitForFunction(() => (window as any).__ifcSpatial?.state().phase === "ready", null, { timeout: 180_000 });
    await page.waitForFunction(() => (window as any).__ifcSpatial.documents.state().summary, null, { timeout: 60_000 });
    await openAsk(page);
    const askQ = async (q: string) => { await page.fill(".isp-askbar input", q); await page.press(".isp-askbar input", "Enter"); };
    const answer = () => page.evaluate(() => (window as any).__ifcSpatial.state().network.answer);
    const waitKind = (kind: string) => page.waitForFunction(k => { const a = (window as any).__ifcSpatial.state().network.answer; return a?.kind === k && a.status !== "loading"; }, kind, { timeout: 120_000 });

    // A selected area around TX-M2: "For degraded asset, what needs to be fixed?" is a maintenance investigation.
    const m2 = await page.evaluate(() => (window as any).__ifcSpatial.area.lonLat("TX-M2"));
    const d = 0.0008;
    await page.evaluate(r => (window as any).__ifcSpatial.area.select(r, "RECTANGLE"), [[m2.lon - d, m2.lat - d], [m2.lon + d, m2.lat - d], [m2.lon + d, m2.lat + d], [m2.lon - d, m2.lat + d]]);
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.area?.inside.includes("TX-M2"));
    await askQ("Which assets are degraded in this area?");
    await waitKind("Area power status");
    await expect(page.locator(`${ANSWER} .tw-say`)).toContainText("degraded");
    await askQ("For degraded asset, what needs to be fixed?");
    await waitKind("Maintenance assessment");
    expect(analysed).toContain("TX-M2");
    const card = page.locator(`${ANSWER} .tw-maint`);
    await expect(page.locator(`${ANSWER} .tw-say`)).toContainText("I found one degraded transformer, TX-M2, in the selected area. Its latest inspection (2026-10-28) documents 3 issues");
    await expect(card.locator(".tw-mh").first()).toHaveText("What needs to be fixed or investigated");
    await expect(card.locator(".tw-mfind")).toHaveCount(4);
    await expect(card).toContainText("Fan 4 failed.");
    await expect(card).toContainText("Repair radiator 3 isolation valve");
    await expect(card.locator(".tw-mtrend circle")).toHaveCount(3);
    await expect(card.locator(".tw-mtrend")).toContainText("Mar 2024");
    await expect(page.locator(`${ANSWER} .tw-scope`)).toContainText("Selected area");
    await expect(page.locator(`${ANSWER} .tw-maint-list`)).toHaveCount(0, { timeout: 1000 });
    await shot("m1-single-asset", page);
    // The asset is focused on the map; the area stays.
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.selectedId === "TX-M2");
    expect((await page.evaluate(() => (window as any).__ifcSpatial.state().network.area))).not.toBeNull();
    // A source opens the existing document preview at its page.
    await card.locator(".tw-msrc .tw-mcite").click();
    await page.waitForFunction(() => (window as any).__ifcSpatial.documents.state().previewing, null, { timeout: 30_000 });
    await page.waitForTimeout(1500);
    await shot("m7-source-preview", page);
    await page.evaluate(() => (window as any).__ifcSpatial.documents.closePreview());

    // Follow-ups resolve TX-M2 from the conversation.
    await askQ("What needs to be fixed?");
    await waitKind("Maintenance assessment");
    await expect(page.locator(`${ANSWER} .tw-mid`)).toHaveText("TX-M2");
    // Phase 2: each follow-up answered for what it asks, from the same (cached) records.
    const before = analysed.length;
    const say = () => page.locator(`${ANSWER} .tw-say`);
    const follow = async (q: string, re: RegExp) => { await askQ(q); await waitKind("Maintenance assessment"); await expect(say()).toContainText(re); };
    await follow("Has this issue occurred before?", /^Yes: \d of TX-M2's latest findings (was|were) also reported in earlier inspections/);
    await expect(page.locator(`${ANSWER} .tw-maint`)).toContainText("Recurrence across inspections");
    await follow("Is its condition getting worse?", /Yes: TX-M2's documented condition has worsened, from Good 4\/5 \(Mar 2024\) to Poor 2\/5 \(Oct 2026\)/);
    await follow("Since when has this asset been degraded?", /do not establish when the degraded status began/);
    await follow("Which repairs are still outstanding?", /documented actions? (has|have) no verified closure for TX-M2/);
    await expect(page.locator(`${ANSWER} .tw-maint .tw-mtag`).first()).toContainText("Closure not verified");
    await follow("Can we continue operating this asset?", /operating restriction/);
    await expect(page.locator(`${ANSWER} .tw-say2`)).toContainText("needs engineering approval");
    await follow("Why is this asset degraded?", /The records do not establish why TX-M2 is degraded/);
    // Evidence opens on request.
    if (await page.locator(`${ANSWER} .tw-mfold > summary`).count()) await page.locator(`${ANSWER} .tw-mfold > summary`).click();
    await page.locator(`${ANSWER} .tw-mev > summary`).first().click();
    await expect(page.locator(`${ANSWER} .tw-mev blockquote`).first()).toBeVisible();
    expect(analysed.length).toBe(before);

    // ---- Phase 4: the investigation's report and email; network follow-ups on its asset ----
    await expect(page.locator(`${ANSWER} [data-maint-report]`)).toBeVisible();
    await askQ("Prepare a report of these issues.");
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.report?.status === "COMPLETED", null, { timeout: 120_000 });
    await expect(page.locator(`${ANSWER} .tw-say`)).toContainText("The maintenance report covers 1 asset: 1 with documented findings");
    // Asked with the area selected: the report keeps the area (named so) and its snapshot.
    await expect(page.locator(ANSWER)).toContainText("Selected Area Transformer Maintenance Report");
    await expect(page.locator(ANSWER)).toContainText("Selected Area Corrective Action Register");
    await expect(page.locator(ANSWER)).toContainText("PDF · Findings, corrective actions, closure and locations");
    await shot("m5-maintenance-report", page.locator(".isp-askp"));
    await askQ("Inform the maintenance team.");
    await page.waitForFunction(() => /maintenance findings/i.test(document.querySelector(".isp-askp-chat .isp-turn:last-child .isp-msg-ans")?.textContent ?? "") || /TX-M2/.test((document.querySelector(".isp-askp-chat .isp-turn:last-child .isp-msg-ans [contenteditable]") as HTMLElement)?.innerText ?? ""), null, { timeout: 60_000 });
    await expect(page.locator(`${ANSWER} [contenteditable]`).first()).toContainText("TX-M2");
    await expect(page.locator(`${ANSWER} [contenteditable]`).first()).toContainText("no verified closure");
    await expect(page.locator(`${ANSWER} .tw-say`).first()).toHaveText(/^I've drafted an email to the Maintenance Team with the report and the register attached\./);
    await shot("m6-email", page.locator(".isp-askp"));
    // The draft survives a width change (one implementation, both widths).
    const draftText = await page.locator(`${ANSWER} [contenteditable]`).first().innerText();
    await page.locator(".isp-askp-width").click();
    await expect.poll(async () => (await page.locator(".isp-ask").boundingBox())!.width, { timeout: 20_000 }).toBeGreaterThan(500);
    await shot("m8-email-expanded", page);
    expect(await page.locator(`${ANSWER} [contenteditable]`).first().innerText()).toBe(draftText);
    await page.locator(".isp-askp-width").click();
    await expect.poll(async () => (await page.locator(".isp-ask").boundingBox())!.width, { timeout: 20_000 }).toBeLessThan(450);
    await askQ("Is there an alternate supply?");
    await page.waitForFunction(() => { const a = (window as any).__ifcSpatial.state().network.answer; return a && a.status !== "loading" && a.kind !== "Maintenance assessment"; }, null, { timeout: 60_000 });
    await expect(page.locator(`${ANSWER}`)).toContainText("TX-M2");
    await expect(page.locator(".isp-turn:last-child .isp-msg-user p")).toHaveText("Is there an alternate supply?");
    // Replacement: only when asked, from the existing replacement review of the resolved asset.
    await askQ("What needs to be done before replacement?");
    await page.waitForFunction(() => { const a = (window as any).__ifcSpatial.state().network.answer; return a && a.status !== "loading" && a.kind !== "Maintenance assessment" && a.kind !== "Alternate supply"; }, null, { timeout: 90_000 });
    await expect(page.locator(ANSWER)).toContainText("TX-M2");
    await expect(page.locator(".isp-turn:last-child .isp-msg-user p")).toHaveText("What needs to be done before replacement?");
    // The asset again (the email turn is no longer the context), then the outage.
    await askQ("What needs to be fixed on TX-M2?");
    await waitKind("Maintenance assessment");
    await askQ("What happens if we shut it down?");
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.answer?.kind === "Outage simulation", null, { timeout: 60_000 });
    await expect(page.locator(".isp-turn:last-child .isp-msg-user p")).toHaveText("What happens if we shut it down?");
    await expect(page.locator(`${ANSWER} .tw-say`)).toContainText("TX-M2");
    await page.locator(`${ANSWER} [data-act="simReset"]`).click();

    // The whole terminal: the same investigation, the area kept.
    await askQ("Show what needs to be fixed for all degraded assets across Seagirt.");
    await waitKind("Maintenance assessment");
    await expect(page.locator(`${ANSWER} .tw-scope`)).toContainText("Entire terminal");
    expect((await page.evaluate(() => (window as any).__ifcSpatial.state().network.area))).not.toBeNull();
    // ---- Phase 3: several assets: a compact collection, drill-down, Back to results, all on the map, both widths ----
    await askQ("For all degraded and unpowered assets across Seagirt, what needs to be fixed?");
    await waitKind("Maintenance assessment");
    const list = page.locator(`${ANSWER} .tw-maint-list`);
    await expect(list).toBeVisible();
    const rows = list.locator(".tw-mrow");
    const n = await rows.count();
    expect(n).toBeGreaterThan(1);
    await expect(say()).toContainText(new RegExp(`^I found ${n} assets that are degraded or without power across the terminal\\. Inspection evidence is available for 1 of them\\.`));
    await expect(rows.first()).toHaveAttribute("data-maint-open", "TX-M2");
    await expect(list.locator(".tw-mrow:not([data-maint-open='TX-M2']) .tw-mrow-t").first()).toHaveText(/Cause of (power loss|degradation) not documented/);
    const metrics = await list.locator(".tw-mmetrics b").allTextContents();
    expect(metrics.map(Number)).toEqual([n, 1, n - 1]);
    await expect(list.locator('.tw-mrow[data-maint-open="TX-M2"] .tw-mrow-t')).toContainText("Radiators and cooling fans");
    await expect(list.locator(".tw-mrow:not([data-maint-open='TX-M2']) .tw-mrow-t").first()).toHaveText(/not documented|No linked documents/);
    // Only TX-M2 has linked documents: only its records are read (cached from before).
    expect(analysed.filter(x => x !== "TX-M2").length).toBe(0);
    const ids = await rows.evaluateAll(r => r.map(x => (x as HTMLElement).dataset.maintOpen));
    await shot("m2-multi-default", page.locator(".isp-askp"));
    // Show all on map: every row highlighted, nothing focused.
    await list.locator("[data-maint-all]").click();
    await page.waitForFunction(list => { const s = (window as any).__ifcSpatial.state().network; return list.every((id: string) => s.askIds.includes(id)); }, ids);
    // A row: that asset's assessment, focused on the map, with Back to results; the area stays.
    await list.locator('.tw-mrow[data-maint-open="TX-M2"]').click();
    await expect(page.locator(`${ANSWER} .tw-maint .tw-mid`)).toHaveText("TX-M2");
    await expect(page.locator(`${ANSWER} .tw-mback`)).toContainText(`Back to results (${n})`);
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.selectedId === "TX-M2");
    expect((await page.evaluate(() => (window as any).__ifcSpatial.state().network.area))).not.toBeNull();
    await shot("m4-drilldown", page);
    // Expanded and restored: the opened asset and the conversation stay.
    await page.locator(".isp-askp-width").click();
    await expect.poll(async () => (await page.locator(".isp-ask").boundingBox())!.width, { timeout: 20_000 }).toBeGreaterThan(500);
    await expect(page.locator(`${ANSWER} .tw-maint .tw-mid`)).toHaveText("TX-M2");
    await page.locator(`${ANSWER} .tw-mback`).click();
    await expect(page.locator(`${ANSWER} .tw-maint-list`)).toBeVisible();
    await page.waitForFunction(list => { const s = (window as any).__ifcSpatial.state().network; return list.every((id: string) => s.askIds.includes(id)); }, ids);
    expect((await page.evaluate(() => (window as any).__ifcSpatial.state().network.selectedId))).toBeNull();
    await shot("m3-multi-expanded", page);
    await page.locator(".isp-askp-width").click();
    await expect.poll(async () => (await page.locator(".isp-ask").boundingBox())!.width, { timeout: 20_000 }).toBeLessThan(450);
    await expect(page.locator(`${ANSWER} .tw-maint-list`)).toBeVisible();
    // A newer question while one runs: the earlier answer never lands on the newer turn.
    await askQ("For all degraded and unpowered assets across Seagirt, which repairs are still outstanding?");
    await askQ("Which assets are degraded?");
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.answer?.kind === "Area power status" || (window as any).__ifcSpatial.state().network.answer?.kind === "Power status", null, { timeout: 60_000 });
    await page.waitForTimeout(1500);
    expect((await page.evaluate(() => (window as any).__ifcSpatial.state().network.answer)).kind).not.toBe("Maintenance assessment");

    // An asset without linked documents: nothing invented.
    await page.evaluate(() => (window as any).__ifcSpatial.area.clear());
    await askQ("What needs to be fixed on TX-M1?");
    await waitKind("Maintenance assessment");
    await expect(page.locator(`${ANSWER} .tw-maint`)).toHaveClass(/is-empty/);
    await expect(page.locator(`${ANSWER} .tw-mfind`)).toHaveCount(0);
    await shot("m9-missing-evidence", page.locator(".isp-askp"));
    // Scenario D: with the area cleared, the same question is terminal-wide and says no area.
    await askQ("For degraded assets, what needs to be fixed?");
    await waitKind("Maintenance assessment");
    await expect(page.locator(`${ANSWER} .tw-scope`)).toHaveCount(0);
    await expect(page.locator(`${ANSWER} .tw-say`)).toContainText(/^I found one degraded transformer, TX-M2\. /);
    void answer;
  });

  test("21 questions the rules did not understand: read by Claude, asked again in a form the rules know; unchanged otherwise", async ({ page }) => {
    test.setTimeout(240_000);
    // The model's replies, keyed by the question it is sent (a fake: no network, no key).
    const replies: Record<string, any> = {
      "who keeps crane five going?": { understood: true, rewritten: "Which transformer supplies power to STS-05?", assetIds: ["STS-05"], reason: "supply of a named crane" },
      "tell me a joke about cranes": { understood: false, rewritten: "", assetIds: [], reason: "outside the twin" },
      "who keeps crane ninety nine going?": { understood: true, rewritten: "Which transformer supplies power to STS-99?", assetIds: ["STS-99"], reason: "invented id" },
    };
    const calls = await mockSpatial(page, { interpret: body => replies[body.question] ?? { understood: false, rewritten: "", assetIds: [], reason: "no reply" } });
    await page.setViewportSize({ width: 1600, height: 900 });
    await openTwin(page, "&screen=ifc-spatial");
    await ready(page);
    await openAsk(page);
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.interpret?.on === true, null, { timeout: 30_000 });
    const answer = () => page.evaluate(() => (window as any).__ifcSpatial.state().network.answer);
    const last = () => page.evaluate(() => (window as any).__ifcSpatial.state().network.interpret.last);
    const askQ = async (q: string) => { await page.fill(".isp-askbar input", q); await page.press(".isp-askbar input", "Enter"); };
    // The newest turn answered: the typed question shown, an answer rendered, nothing still loading (engine answers
    // render from the result, with no view state).
    const settled = (q: string) => page.waitForFunction(typed => {
      const turn = document.querySelector(".isp-askp-chat .isp-turn:last-child");
      const a = (window as any).__ifcSpatial.state().network.answer;
      return turn?.querySelector(".isp-msg-user p")?.textContent === typed && turn.querySelector(".isp-msg-ans .tw-say") && a?.status !== "loading";
    }, q, { timeout: 60_000 });

    // A question the rules understand never reaches the model.
    await askQ("Which transformer supplies power to STS-05?");
    await settled("Which transformer supplies power to STS-05?");
    const direct = await answer();
    const directText = await page.locator(`${ANSWER} .tw-say`).first().innerText();
    expect(calls.interpret.length).toBe(0);
    await expect(page.locator(`${ANSWER} .isp-understood`)).toHaveCount(0);

    // A paraphrase the rules did not understand: Claude's rewrite is asked of the same rules, and says so.
    await askQ("who keeps crane five going?");
    await settled("who keeps crane five going?");
    expect(calls.interpret.length).toBe(1);
    await expect(page.locator(`${ANSWER} .isp-understood`)).toHaveText("Understood as: “Which transformer supplies power to STS-05?”");
    await expect(page.locator(".isp-askp-chat .isp-turn:last-child .isp-msg-user p")).toHaveText("who keeps crane five going?");
    expect((await answer())?.kind ?? null).toBe(direct?.kind ?? null);
    await expect(page.locator(`${ANSWER} .tw-say`).first()).toHaveText(directText);
    expect((await last()).rewritten).toBe("Which transformer supplies power to STS-05?");
    // Only the question and the small context are sent: ids, types and names; no geometry, documents or model.
    const sent = calls.interpret[0];
    expect(Object.keys(sent).sort()).toEqual(["assets", "context", "question"]);
    expect(Object.keys(sent.assets[0]).sort()).toEqual(["id", "name", "type"]);
    expect(sent.assets.map((a: any) => a.id)).toContain("STS-05");
    expect(sent.context.previousQuestion).toBe("Which transformer supplies power to STS-05?");

    // Not understood by Claude either: the rules' own answer, as before (no note).
    await askQ("tell me a joke about cranes");
    await settled("tell me a joke about cranes");
    expect(calls.interpret.length).toBe(2);
    await expect(page.locator(`${ANSWER} .isp-understood`)).toHaveCount(0);
    await expect(page.locator(`${ANSWER}`)).toContainText("Questions this model can answer");
    expect((await last()).rewritten).toBeNull();

    // A rewrite naming an asset the model does not have is never used.
    await askQ("who keeps crane ninety nine going?");
    await settled("who keeps crane ninety nine going?");
    expect(calls.interpret.length).toBe(3);
    await expect(page.locator(`${ANSWER} .isp-understood`)).toHaveCount(0);
    expect((await last()).rewritten).toBeNull();
  });

  test("22 ?demo=seagirt opens the IFC Spatial Twin by default, and the address is left as typed", async ({ page }) => {
    await mockSpatial(page);
    await page.goto("/?demo=seagirt");
    await page.waitForFunction(() => (window as any).__seagirt, null, { timeout: 90_000 });
    await ready(page);
    expect((await page.evaluate(() => (window as any).__seagirt.state())).screen).toBe("ifc-spatial");
    // The IFC loader covers the page until the first frame is drawn (capped at 10 s).
    await expect(page.locator("#i595-boot-loader")).toHaveCount(0, { timeout: 20_000 });
    await expect(page.locator(".isp")).toBeVisible();
    expect(new URL(page.url()).search).toBe("?demo=seagirt");
    // The left rail keeps only the IFC Spatial Twin button.
    await expect(page.locator(".sg-rail-item")).toHaveCount(1);
    await expect(page.locator('.sg-rail-item[data-tab="ifc-spatial"]')).toHaveCount(1);
  });

  test("23 Electrical Network starts hidden and toggles the whole network on and off", async ({ page }) => {
    await mockSpatial(page);
    await openTwin(page, "&screen=ifc-spatial");
    await loaded(page);
    const btn = page.locator('[data-act="network"]');
    const shown = () => page.evaluate(() => (window as any).__ifcSpatial.routeInfo("AP-03")?.sourceShow);
    await expect(btn).toHaveAttribute("aria-pressed", "false");
    expect((await spatial(page)).layers.network).toBe(false);
    expect(await shown()).toBe(false);
    await btn.click();
    await expect(btn).toHaveAttribute("aria-pressed", "true");
    expect(await shown()).toBe(true);
    await expect(page.locator('[data-layer="network"]')).toBeChecked();
    await btn.click();
    await expect(btn).toHaveAttribute("aria-pressed", "false");
    expect(await shown()).toBe(false);
  });

  test("24 a report that asks which assets: the reply names the type (even misspelled) and the report starts", async ({ page }) => {
    await mockSpatial(page);
    const posted: any[] = [];
    await page.route("**/api/ifc-spatial/reports?**", route => {
      if (route.request().method() !== "POST") return route.fallback();
      posted.push(route.request().postDataJSON());
      return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "TEST_STOP", message: "Stopped by the test." } }) });
    });
    await page.setViewportSize({ width: 1600, height: 900 });
    await openTwin(page, "&screen=ifc-spatial");
    await ready(page);
    await openAsk(page);
    const askQ = async (q: string) => { await page.fill(".isp-askbar input", q); await page.press(".isp-askbar input", "Enter"); };
    await askQ("i need report for this");
    await expect(page.locator(".isp-askp-chat .isp-turn:last-child")).toContainText("Which assets?");
    await askQ("Tranformer");
    await expect.poll(() => posted.length, { timeout: 30_000 }).toBe(1);
    expect(posted[0].request.types).toEqual(["TRANSFORMER"]);
    // Asked once: a later bare type is a new question, not this report again.
    await askQ("cranes");
    await page.waitForTimeout(1500);
    expect(posted.length).toBe(1);
  });

  test("25 conversations with Claude: tools run on the page, the answer and the map come from their results; features and failures", async ({ page }) => {
    test.setTimeout(240_000);
    await mockSpatial(page);
    // A scripted Claude standing in for /api/ifc-spatial/converse: it reads the tool results the page sends back.
    const rounds: any[] = [];
    let failNext = false;
    await page.route("**/api/ifc-spatial/converse/status", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ enabled: true, model: "scripted-claude" }) }));
    await page.route("**/api/ifc-spatial/converse", async route => {
      const body = route.request().postDataJSON();
      rounds.push(body);
      if (failNext) { failNext = false; return route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: { code: "MODEL", message: "unreachable" } }) }); }
      const msgs = body.messages;
      const last = msgs.at(-1).content;
      const question = String(msgs.filter((m: any) => m.role === "user" && typeof m.content[0]?.text === "string" && /USER: /.test(m.content[0].text)).at(-1)?.content[0].text ?? "").split("USER: ")[1] ?? "";
      const results = last.filter((b: any) => b.type === "tool_result").map((b: any) => JSON.parse(b.content));
      const say = (content: any[]) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ content, usage: { in: 1000, cached: 800, out: 60 } }) });
      const use = (id: string, name: string, input: any) => ({ type: "tool_use", id, name, input });
      if (/not working/i.test(question)) {
        if (!results.length) return say([use("t1", "find_assets", { statuses: ["NO_POWER", "DEGRADED", "OFFLINE"], limit: 60 })]);
        const ids = results[0].items.map((a: any) => a.id);
        return say([use("t2", "give_answer", { message: `${ids.length} assets are not working normally.\n\nThis is their recorded operational status, not a mechanical diagnosis.`, assetIds: ids, responseType: "ASSET_COLLECTION", limitations: ["No live SCADA feed."], followUps: ["Why has STS-05 no power?"] })]);
      }
      if (/how many substations/i.test(question)) {
        if (!results.length) return say([use("o1", "get_overview", {})]);
        const o = results[0];
        return say([use("o2", "give_answer", { message: `The model has ${o.byType.SUBSTATION ?? 0} assets typed as substations and ${o.substations.length} substation facilities.`, responseType: "CONVERSATIONAL_ANSWER" })]);
      }
      if (/crane five/i.test(question)) return say([use("f1", "use_twin_feature", { feature: "other", question: "What supplies STS-05?" })]);
      return say([use("z", "give_answer", { message: "I can answer questions about the terminal's electrical network." })]);
    });
    await page.setViewportSize({ width: 1600, height: 900 });
    await openTwin(page, "&screen=ifc-spatial");
    await ready(page);
    await openAsk(page);
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.converse?.on === true, null, { timeout: 30_000 });
    const conv = () => page.evaluate(() => (window as any).__ifcSpatial.state().network.converse);
    const askQ = async (q: string) => { await page.fill(".isp-askbar input", q); await page.press(".isp-askbar input", "Enter"); };
    const settledTurn = (n: number) => page.waitForFunction(k => document.querySelectorAll(".isp-askp-chat .isp-turn").length >= k && (window as any).__ifcSpatial.state().network.answer?.status !== "loading" && document.querySelector(".isp-askp-chat .isp-turn:last-child .tw-say"), n, { timeout: 60_000 });

    // Layman words: Claude finds the assets with tools; the answer lists them and the map highlights them.
    await askQ("Which machines are not working?");
    await settledTurn(1);
    const notWorking = await page.evaluate(() => (window as any).__ifcSpatial.state().network.askIds);
    expect(notWorking.length).toBeGreaterThan(0);
    await expect(page.locator(`${ANSWER} .tw-say`).first()).toContainText(`${notWorking.length} assets are not working normally`);
    await expect(page.locator(ANSWER)).toContainText("not a mechanical diagnosis");
    expect((await conv()).last.tools).toEqual(["find_assets"]);
    expect(rounds.length).toBe(2);
    expect(rounds[0].messages[0].content[0].text).toMatch(/^APP CONTEXT/);
    // The tool result Claude received is the page's own engine output.
    expect(JSON.parse(rounds[1].messages.at(-1).content[0].content).items.length).toBe(notWorking.length);

    // A count the rules could not answer.
    await askQ("How many substations are there?");
    await settledTurn(2);
    await expect(page.locator(`${ANSWER} .tw-say`).first()).toContainText(/The model has \d+ assets typed as substations/);
    // The second turn carries the first as text only.
    const third = rounds.at(-2).messages;
    expect(third[0].content[0].text).toBe("Which machines are not working?");
    expect(third[1].content[0].text).toMatch(/not working normally/);

    // A built-in feature: Claude hands over an explicit request; the rules' own view answers, with the request shown.
    await askQ("who keeps crane five going?");
    await page.waitForFunction(() => /STS-05/.test(document.querySelector(".isp-askp-chat .isp-turn:last-child .isp-understood")?.textContent ?? ""), null, { timeout: 60_000 });
    await expect(page.locator(".isp-askp-chat .isp-turn:last-child .isp-msg-user p")).toHaveText("who keeps crane five going?");
    expect((await conv()).last.kind).toBe("feature");

    // Claude unreachable: the rules answer, as before.
    failNext = true;
    await askQ("Which transformer supplies power to STS-05?");
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.converse.last?.kind === "error", null, { timeout: 60_000 });
    await expect(page.locator(".isp-askp-chat .isp-turn:last-child .tw-say").first()).toBeVisible({ timeout: 30_000 });
    expect((await conv()).history.length).toBe(6);
  });

  test("26 conversation memory: a clarification card and its reply, references to earlier answers, a changed subject, rules chips noted", async ({ page }) => {
    test.setTimeout(300_000);
    await mockSpatial(page);
    const rounds: any[] = [];
    await page.route("**/api/ifc-spatial/converse/status", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ enabled: true, model: "scripted-claude" }) }));
    await page.route("**/api/ifc-spatial/converse", async route => {
      const body = route.request().postDataJSON();
      rounds.push(body);
      const turnText = String(body.messages.filter((m: any) => m.role === "user" && /^APP CONTEXT/.test(m.content[0]?.text ?? "")).at(-1).content[0].text);
      const ctx = JSON.parse(turnText.split("\n")[1]);
      const question = turnText.split("USER: ")[1];
      const results = body.messages.at(-1).content.filter((b: any) => b.type === "tool_result").map((b: any) => JSON.parse(b.content));
      const say = (content: any[]) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ content, usage: { in: 900, cached: 700, out: 50 } }) });
      const use = (id: string, name: string, input: any) => ({ type: "tool_use", id, name, input });
      const picked = ctx.pendingClarification?.options.find((o: any) => question === o.label || (/second/i.test(question) && o.n === 2));
      if (picked) return say([use("p1", "use_twin_feature", { feature: "outage", question: `What happens if ${picked.assetId} goes offline?` })]);
      if (/main transformer fails/i.test(question)) {
        if (!results.length) return say([use("m1", "find_assets", { types: ["TRANSFORMER"], limit: 3 })]);
        return say([use("m2", "ask_clarification", { question: "Which transformer do you mean?", options: results[0].items.map((a: any) => ({ label: `${a.id} · ${a.name}`, assetId: a.id })) })]);
      }
      if (/all substations/i.test(question)) {
        if (!results.length) return say([use("s1", "find_assets", { types: ["SUBSTATION"], limit: 60 })]);
        return say([use("s2", "give_answer", { message: `There are ${results[0].total} substations.`, assetIds: results[0].items.map((a: any) => a.id), collectionLabel: "substations" })]);
      }
      if (/which of these/i.test(question)) {
        const c = ctx.collections.at(-1);
        if (!results.length) return say([use("w1", "find_assets", { collectionId: c.id, statuses: ["POWERED"] })]);
        return say([use("w2", "give_answer", { message: `${results[0].total} of the ${c.label} are powered.`, assetIds: results[0].items.map((a: any) => a.id) })]);
      }
      if (/cranes without power/i.test(question)) {
        if (!results.length) return say([use("k1", "find_assets", { types: ["CRANE"], statuses: ["NO_POWER"] })]);
        return say([use("k2", "give_answer", { message: `${results[0].total} cranes have no power.`, assetIds: results[0].items.map((a: any) => a.id) })]);
      }
      return say([use("z", "give_answer", { message: "OK." })]);
    });
    await page.setViewportSize({ width: 1600, height: 900 });
    await openTwin(page, "&screen=ifc-spatial");
    await ready(page);
    await openAsk(page);
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.converse?.on === true, null, { timeout: 30_000 });
    const conv = () => page.evaluate(() => (window as any).__ifcSpatial.state().network.converse);
    const askQ = async (q: string) => { await page.fill(".isp-askbar input", q); await page.press(".isp-askbar input", "Enter"); };
    const turns = () => page.locator(".isp-askp-chat .isp-turn").count();
    const answered = (n: number) => page.waitForFunction(k => document.querySelectorAll(".isp-askp-chat .isp-turn").length >= k && (window as any).__ifcSpatial.state().network.answer?.status !== "loading" && document.querySelector(".isp-askp-chat .isp-turn:last-child .tw-say"), n, { timeout: 60_000 });
    const lastCtx = () => JSON.parse(String(rounds.at(-1).messages.filter((m: any) => m.role === "user" && /^APP CONTEXT/.test(m.content[0]?.text ?? "")).at(-1).content[0].text).split("\n")[1]);

    // Scenario D: an ambiguous request gets a clarification card with the real options, highlighted on the map.
    await askQ("What happens if the main transformer fails?");
    await answered(1);
    const choices = page.locator(`${ANSWER} .tw-choice`);
    await expect(choices.first()).toBeVisible();
    const n = await choices.count();
    expect(n).toBeGreaterThanOrEqual(2);
    const options = (await conv()).context.pendingClarification.options;
    expect(options.map((o: any) => o.n)).toEqual(options.map((_: any, i: number) => i + 1));
    expect((await page.evaluate(() => (window as any).__ifcSpatial.state().network.askIds)).sort()).toEqual(options.map((o: any) => o.assetId).sort());
    // The reply, typed: "the second one" continues the original request with option 2.
    await askQ("the second one");
    await page.waitForFunction(id => (document.querySelector(".isp-askp-chat .isp-turn:last-child .isp-understood")?.textContent ?? "").includes(id), options[1].assetId, { timeout: 60_000 });
    expect(lastCtx().pendingClarification.options[1].assetId).toBe(options[1].assetId);
    expect((await conv()).context.pendingClarification).toBeNull();

    // A rules chip (from the built-in answer) is answered by the rules directly, and noted in the conversation.
    const before = rounds.length;
    await page.click('.isp-askbar [data-act="bank"]');
    await page.locator(".isp-bank summary").first().click({ force: true });
    const ruleChip = page.locator(".isp-bank details[open] .isp-bankq").first();
    const chipQuestion = await ruleChip.getAttribute("data-ask");
    await ruleChip.click({ force: true });
    await page.waitForFunction(t => ((window as any).__ifcSpatial.state().network.converse.history ?? []).some((m: any) => m.role === "user" && m.text === t), chipQuestion, { timeout: 30_000 });
    expect(rounds.length).toBe(before);
    expect((await conv()).history.find((m: any, i: number, all: any[]) => all[i - 1]?.text === chipQuestion).text).toMatch(/^\(The twin/);

    // Scenario F: a set, then "which of these" works inside it (its collection id from the context).
    await askQ("Show me all substations");
    await answered(await turns());
    const subs = (await conv()).context.collections.at(-1);
    expect(subs.label).toBe("substations");
    await askQ("Which of these are powered?");
    await answered(await turns());
    const call = rounds.at(-2).messages.at(-1).content.find((b: any) => b.type === "tool_use") ?? rounds.at(-1).messages.at(-2).content.find((b: any) => b.type === "tool_use");
    expect(call.input.collectionId).toBe(subs.id);
    await expect(page.locator(`${ANSWER} .tw-say`).first()).toContainText("of the substations are powered");

    // Scenario K: a clarification, then a different request: the clarification is dropped, the new one answered.
    await askQ("What happens if the main transformer fails?");
    await answered(await turns());
    expect((await conv()).context.pendingClarification).not.toBeNull();
    await askQ("Actually, show me all cranes without power");
    await answered(await turns());
    await expect(page.locator(`${ANSWER} .tw-say`).first()).toContainText("cranes have no power");
    expect((await conv()).context.pendingClarification).toBeNull();
  });

  test("27 status questions keep to the type asked: degraded transformers are transformers only (typos tolerated)", async ({ page }) => {
    // Two transformers and two other assets degraded in the model.
    const status: Record<string, Record<string, string>> = {};
    for (const id of ["TX-1", "TX-3", "STS-02", "STS-11"]) status[id] = { PowerStatus: "Powered", StatusFlag: "Overheating", StatusDate: "2026-11-23" };
    await mockSpatial(page, { status });
    await page.setViewportSize({ width: 1600, height: 900 });
    await openTwin(page, "&screen=ifc-spatial");
    await ready(page);
    await openAsk(page);
    const askQ = async (q: string) => { await page.fill(".isp-askbar input", q); await page.press(".isp-askbar input", "Enter"); };
    const ids = () => page.evaluate(() => (window as any).__ifcSpatial.state().network.askIds as string[]);
    await askQ("show all degraded assets");
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.askIds.length > 0, null, { timeout: 30_000 });
    const all = await ids();
    expect(all.some(id => !/^TX-/.test(id))).toBe(true);
    await askQ("show all degraded transformer");
    await page.waitForFunction(n => { const a = (window as any).__ifcSpatial.state().network.askIds; return a.length && a.length < n; }, all.length, { timeout: 30_000 });
    const tx = await ids();
    expect(tx.length).toBeGreaterThan(0);
    expect(tx.every(id => /^TX-/.test(id))).toBe(true);
    expect(tx.sort()).toEqual(all.filter(id => /^TX-/.test(id)).sort());
    await expect(page.locator(ANSWER)).toContainText(/degraded transformers?/i);
    await askQ("which tranformers are degraded");
    await page.waitForTimeout(1500);
    expect((await ids()).sort()).toEqual(tx);
  });

  test("28 investigations: outage what-if and alternate supply in one step, ACC evidence with citations, missing evidence said as such", async ({ page }) => {
    test.setTimeout(300_000);
    await mockSpatial(page);
    // ACC document analysis: a synthetic, cited analysis for TX-M2; ACC failing for STS-05.
    const cite = (page: number) => ({ documentId: "d1", fileName: "TX-M2_Inspection_2026-08-01.pdf", page, evidenceText: "Oil seepage at the radiator gasket, larger than in 2025." });
    await page.route("**/api/ifc-spatial/documents/analysis?**", route => {
      const asset = new URL(route.request().url()).searchParams.get("asset");
      if (asset !== "TX-M2") return route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: { code: "ACC_UNAVAILABLE", message: "ACC could not be reached." } }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
        analysisType: "INSPECTION_HISTORY", modelVersion: "V1", asset: { id: "TX-M2" }, documents: { linked: 2, analysed: 2, unreadable: 0, byType: { INSPECTION: 2 } },
        sources: [{ fileName: "TX-M2_Inspection_2026-08-01.pdf", documentType: "INSPECTION", inspectionDate: "2026-08-01" }, { fileName: "TX-M2_Inspection_2025-02-03.pdf", documentType: "INSPECTION", inspectionDate: "2025-02-03" }],
        inspections: { count: 2, timeline: [{ date: "2025-02-03" }, { date: "2026-08-01", restrictions: [] }], undated: [] },
        review: { counts: { openFindings: 1, recurringFindings: 1 }, conditionTrend: { text: "Worsening: the gasket leak recorded in 2025 is larger in 2026." },
          concerns: [{ text: "Radiator gasket leak, recurring and worse", citations: [cite(2)] }],
          components: [{ item: "Radiator gasket", open: true, severity: "DEFECT", trend: "WORSENING_WITH_EVIDENCE", recurring: true, latestNote: "Seepage, larger", observations: [{ citation: cite(2) }] }],
          nextSteps: [{ text: "Replace the gasket at the next outage window" }], conclusion: null },
        outstanding: [{ action: "Replace radiator gasket", priority: "High", due: "2026-12-15", closure: { status: "NOT_DOCUMENTED" }, citation: cite(3) }],
        specifications: { keyFields: [], missing: [], conflicts: [] }, worsening: [], caveats: [] }) });
    });
    const rounds: any[] = [];
    await page.route("**/api/ifc-spatial/converse/status", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ enabled: true, model: "scripted-claude" }) }));
    await page.route("**/api/ifc-spatial/converse", async route => {
      const body = route.request().postDataJSON();
      rounds.push(body);
      const turnText = String(body.messages.filter((m: any) => m.role === "user" && /^APP CONTEXT/.test(m.content[0]?.text ?? "")).at(-1).content[0].text);
      const question = turnText.split("USER: ")[1];
      const results = body.messages.at(-1).content.filter((b: any) => b.type === "tool_result");
      const say = (content: any[]) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ content, usage: { in: 1200, cached: 900, out: 80 } }) });
      const use = (id: string, name: string, input: any) => ({ type: "tool_use", id, name, input });
      if (/TX-M1 fails/.test(question)) {
        if (!results.length) return say([use("o1", "simulate_outage", { assetIds: ["TX-M1"] }), use("o2", "find_alternate_supply", { failedId: "TX-M1" })]);
        const out = JSON.parse(results[0].content), alt = JSON.parse(results[1].content);
        return say([use("o3", "give_answer", { message: `If TX-M1 fails, ${out.consumersLoseSupply.length} consumers lose supply; ${alt.restoreBySwitching.length} switching options could restore some.`, assetIds: out.losesSupply, responseType: "OUTAGE_ANALYSIS", limitations: out.notes })]);
      }
      if (/wrong with TX-M2/.test(question)) {
        if (!results.length) return say([use("d1", "analyse_asset_documents", { assetId: "TX-M2", focus: "INSPECTION_HISTORY" })]);
        const d = JSON.parse(results[0].content);
        return say([use("d2", "give_answer", { message: `${d.openFindings[0].item}: ${d.conditionTrend} Source: ${d.openFindings[0].sources[0]}.`, assetIds: ["TX-M2"] })]);
      }
      if (/wrong with STS-05/.test(question)) {
        if (!results.length) return say([use("e1", "analyse_asset_documents", { assetId: "STS-05" })]);
        return say([use("e2", "give_answer", { message: "STS-05's ACC records could not be read just now, so its defects are not known.", responseType: "PARTIAL_ANSWER", assetIds: ["STS-05"], limitations: ["ACC could not be reached; ask again to retry."] })]);
      }
      return say([use("z", "give_answer", { message: "OK." })]);
    });
    await page.setViewportSize({ width: 1600, height: 900 });
    await openTwin(page, "&screen=ifc-spatial");
    await ready(page);
    await openAsk(page);
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.converse?.on === true, null, { timeout: 30_000 });
    const askQ = async (q: string) => { await page.fill(".isp-askbar input", q); await page.press(".isp-askbar input", "Enter"); };
    const answered = (n: number) => page.waitForFunction(k => document.querySelectorAll(".isp-askp-chat .isp-turn").length >= k && (window as any).__ifcSpatial.state().network.answer?.status !== "loading" && document.querySelector(".isp-askp-chat .isp-turn:last-child .tw-say"), n, { timeout: 90_000 });
    const net = () => page.evaluate(() => (window as any).__ifcSpatial.state().network);

    // Two independent tools in one step; a what-if: the map has no simulation afterwards.
    await askQ("What happens if TX-M1 fails, and can its loads get power from somewhere else?");
    await answered(1);
    const step = rounds[1].messages.at(-1).content;
    expect(step.map((b: any) => b.tool_use_id)).toEqual(["o1", "o2"]);
    const outage = JSON.parse(step[0].content);
    expect(outage.simulated).toBe(true);
    expect(outage.losesSupply.length).toBeGreaterThan(0);
    expect((await net()).scenario).toBeNull();
    expect((await net()).converse.last.tools).toEqual(["simulate_outage", "find_alternate_supply"]);
    await expect(page.locator(`${ANSWER} .tw-say`).first()).toContainText("If TX-M1 fails");
    await expect(page.locator(ANSWER)).toContainText(/engineering approval/);

    // ACC evidence, condensed with its citation; the progress line said what it was doing.
    await askQ("What is wrong with TX-M2, and is it getting worse?");
    await answered(2);
    const digest = JSON.parse(rounds.at(-1).messages.at(-1).content[0].content);
    expect(digest.openFindings[0]).toMatchObject({ item: "Radiator gasket", recurring: true, sources: ["TX-M2_Inspection_2026-08-01.pdf p.2"] });
    expect(digest.actions[0]).toMatchObject({ action: "Replace radiator gasket", closure: "NOT_DOCUMENTED", sources: ["TX-M2_Inspection_2026-08-01.pdf p.3"] });
    await expect(page.locator(`${ANSWER} .tw-say`).first()).toContainText("TX-M2_Inspection_2026-08-01.pdf p.2");

    // ACC failing: the error reaches Claude as an error result; the answer is partial, not invented.
    await askQ("What is wrong with STS-05?");
    await answered(3);
    const failed = rounds.at(-1).messages.at(-1).content[0];
    expect(failed.is_error).toBe(true);
    expect(failed.content).toMatch(/ACC could not be reached|ACC_UNAVAILABLE/);
    expect((await net()).answer.status).toBe("limited");
  });

  test("29 reports and email from the conversation: a report of the investigated assets, its draft changed by request, addresses only as typed, nothing sent", async ({ page }) => {
    test.setTimeout(300_000);
    const { posts, gmailSent } = await reportTwin(page);
    const rounds: any[] = [];
    await page.route("**/api/ifc-spatial/converse/status", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ enabled: true, model: "scripted-claude" }) }));
    await page.route("**/api/ifc-spatial/converse", async route => {
      const body = route.request().postDataJSON();
      rounds.push(body);
      const turnText = String(body.messages.filter((m: any) => m.role === "user" && /^APP CONTEXT/.test(m.content[0]?.text ?? "")).at(-1).content[0].text);
      const ctx = JSON.parse(turnText.slice(turnText.indexOf("\n") + 1, turnText.indexOf("\n\nUSER: ")));
      const question = turnText.split("USER: ")[1];
      const results = body.messages.at(-1).content.filter((b: any) => b.type === "tool_result");
      const n = results.length && body.messages.filter((m: any) => m.role === "user" && m.content.some((b: any) => b.type === "tool_result")).length;
      const say = (content: any[]) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ content, usage: { in: 1500, cached: 1100, out: 90 } }) });
      const use = (id: string, name: string, input: any) => ({ type: "tool_use", id, name, input });
      const current = ctx.reports.find((r: any) => r.current)?.reportId;
      if (/transformers need inspection/.test(question)) {
        if (!results.length) return say([use("f1", "find_assets", { types: ["TRANSFORMER"] })]);
        if (n === 1) {
          const found = JSON.parse(results[0].content);
          return say([use("r1", "create_report", { kind: "INSPECTION", request: "Transformers requiring inspection", assetIds: found.items.map((x: any) => x.id), emailDraft: true, recipientGroup: "Electrical Maintenance Team" })]);
        }
        const r = JSON.parse(results[0].content);
        return say([use("a1", "give_answer", { message: `The inspection report is ready: ${r.summary.inspectionRequired} transformers require inspection.\n\nThe email draft to the Electrical Maintenance Team is ready for your review.`, responseType: "REPORT_GENERATED", reportId: r.reportId })]);
      }
      if (/only the PDF/.test(question)) {
        if (!results.length) return say([use("m1", "draft_email", { reportId: current, attach: ["PDF"], style: "short" })]);
        return say([use("m2", "give_answer", { message: "The draft is shorter and has only the PDF attached. It has not been sent.", responseType: "EMAIL_DRAFT" })]);
      }
      if (/operations manager/.test(question)) {
        // A guessed address is refused; the group is used instead.
        if (!results.length) return say([use("g1", "draft_email", { reportId: current, addresses: ["ops.manager@seagirt.example"] })]);
        if (n === 1) return say([use("g2", "draft_email", { reportId: current, recipientGroup: "Operations Manager" })]);
        return say([use("g3", "give_answer", { message: "The draft is now for the Operations Manager; add their address before sending.", responseType: "EMAIL_DRAFT" })]);
      }
      if (/maint\.lead@test\.example/.test(question)) {
        if (!results.length) return say([use("t1", "draft_email", { reportId: current, addresses: ["maint.lead@test.example"] })]);
        return say([use("t2", "give_answer", { message: "maint.lead@test.example is on the To line. Review the draft and send it with the Send button.", responseType: "EMAIL_DRAFT" })]);
      }
      if (/^Send it/.test(question)) return say([use("s1", "give_answer", { message: "I can't send email. The draft is ready: review it and press Send in the draft." })]);
      if (/circuit breakers too/.test(question)) {
        if (!results.length) return say([use("v1", "create_report", { kind: "INSPECTION", request: "Transformers and circuit breakers requiring inspection", types: ["TRANSFORMER", "CIRCUIT_BREAKER"], revisionOf: current })]);
        const r = JSON.parse(results[0].content);
        return say([use("v2", "give_answer", { message: `Revision ${r.revision} covers transformers and circuit breakers.`, responseType: "REPORT_GENERATED", reportId: r.reportId })]);
      }
      return say([use("z", "give_answer", { message: "OK." })]);
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await openTwin(page, "&screen=ifc-spatial");
    await page.waitForFunction(() => (window as any).__ifcSpatial?.state().phase === "ready", null, { timeout: 180_000 });
    await page.waitForFunction(() => (window as any).__ifcSpatial.documents.state().summary, null, { timeout: 60_000 });
    await openAsk(page);
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.converse?.on === true, null, { timeout: 30_000 });
    const askQ = async (q: string) => { await page.fill(".isp-askbar input", q); await page.press(".isp-askbar input", "Enter"); };
    const answered = (n: number) => page.waitForFunction(k => document.querySelectorAll(".isp-askp-chat .isp-turn").length >= k && (window as any).__ifcSpatial.state().network.answer?.status !== "loading" && document.querySelector(".isp-askp-chat .isp-turn:last-child .tw-say"), n, { timeout: 120_000 });
    const results = (id: string) => rounds.flatMap(r => r.messages.at(-1).content).filter((b: any) => b.tool_use_id === id).map((b: any) => ({ ...JSON.parse(b.content), isError: Boolean(b.is_error) }))[0];

    // A report of the assets the conversation found, with its draft: the card under Claude's answer.
    await askQ("Which transformers need inspection? Prepare a report and email it to the electrical maintenance team.");
    await answered(1);
    const made = results("r1");
    expect(made.isError).toBe(false);
    expect(made.reportId).toMatch(/^RPT-\d{8}-[a-z0-9]{8}$/);
    expect(made.kind).toBe("INSPECTION");
    expect(made.files.map((f: any) => f.type).sort()).toEqual(["PDF", "XLSX"]);
    expect(made.emailDraft).toMatchObject({ recipientGroup: "Electrical Maintenance Team", sent: false, to: 0 });
    expect(JSON.stringify(made)).not.toMatch(/\/api\/ifc-spatial\/reports\/.*artifacts/);
    expect(posts).toHaveLength(1);
    await expect(page.locator(`${ANSWER} .tw-say`)).toContainText("The inspection report is ready: 2 transformers require inspection.");
    await expect(page.locator(`${ANSWER} .tw-report[data-report="${made.reportId}"]`)).toBeVisible();
    await expect(page.locator(`${ANSWER} .tw-mail`)).toBeVisible();
    const context1 = (await spatial(page)).network.converse.context;
    expect(context1.reports).toEqual([expect.objectContaining({ reportId: made.reportId, current: true, emailDraft: expect.objectContaining({ exists: true, sent: false }) })]);

    // "Send only the PDF and make it shorter": the draft changes; no new report job.
    await askQ("Send only the PDF and make it shorter.");
    await answered(2);
    const short = results("m1");
    expect(short.draft).toMatchObject({ style: "short", attachments: [{ type: "PDF" }], sent: false });
    expect(short.note).toMatch(/nothing was sent/);
    expect(posts).toHaveLength(1);
    await expect(page.locator(`${ANSWER} .tw-report[data-report="${made.reportId}"] .tw-mail`)).toBeVisible();

    // A guessed address is refused (the user never typed it); the group is used instead.
    await askQ("Address it to the operations manager.");
    await answered(3);
    expect(results("g1")).toMatchObject({ isError: true, error: { code: "ADDRESS_NOT_GIVEN" } });
    expect(results("g2").draft).toMatchObject({ recipientGroup: "Operations Manager", to: 0 });

    // An address the user typed goes on the To line.
    await askQ("Put maint.lead@test.example on it.");
    await answered(4);
    expect(results("t1").draft.to).toBe(1);
    await expect(page.locator(`${ANSWER} .tw-mail [data-chips="to"] .tw-chip2`)).toHaveText("maint.lead@test.example");

    // "Send it": nothing is sent by the conversation; the Send button stays the user's.
    await askQ("Send it");
    await answered(5);
    expect(gmailSent).toHaveLength(0);

    // A changed coverage is a new revision of the report.
    await askQ("Include circuit breakers too.");
    await answered(6);
    const rev = results("v1");
    expect(rev.isError).toBe(false);
    expect(rev.revisionOf).toBe(made.reportId);
    expect(rev.about).toEqual(expect.arrayContaining(["transformers"]));
    expect(posts).toHaveLength(2);
    await expect(page.locator(`${ANSWER} .tw-report[data-report="${rev.reportId}"]`)).toBeVisible();
    expect(gmailSent).toHaveLength(0);
  });

  // ---- acceptance scenarios (seagirt_conversational_ask.md, spec §25) with a scripted Claude ----
  // The model is scripted; everything else is real: the tools run on the loaded network and its engines, ids
  // come from tool results and the app context, and the checks are on tool arguments, results, context and map.

  test("S-C electrical investigation: the selected machine's supply, its transformer failing, alternate supply, the affected equipment shown", async ({ page }) => {
    test.setTimeout(300_000);
    const txIn = (t: string) => [...t.matchAll(/\bTX-[A-Z0-9]+\b/g)].map(m => m[0]);
    const claude = await converseTwin(page, [
      { match: /get its electricity/, steps: [
        ({ ctx }) => [["trace_supply", { assetId: ctx.selectedAsset }]],
        ({ ctx, res }) => [answer(`${ctx.selectedAsset} gets its electricity through ${res[0].chain.join(" → ")}.`, { assetIds: res[0].chain, responseType: "ELECTRICAL_SUPPLY_PATH" })]] },
      { match: /transformer supplying it fails/, steps: [
        ({ history }) => [["simulate_outage", { assetIds: [txIn(history.at(-1)!).at(-1)] }]],
        ({ res }) => [answer(`If ${res[0].failed[0]} fails, ${res[0].losesSupply.length} assets lose supply.`, { assetIds: res[0].losesSupply, collectionLabel: "affected equipment", responseType: "OUTAGE_ANALYSIS", limitations: res[0].notes })]] },
      { match: /somewhere else/, steps: [
        ({ ctx, history }) => [["find_alternate_supply", { failedId: txIn(history.join(" ")).find(x => history.some(h => h.includes(`If ${x} fails`)))!, targetId: ctx.selectedAsset }]],
        ({ res }) => [answer(res[0].target?.keepsPower ? "Yes: it keeps power over another route." : `Not in normal service; closing ${res[0].target?.restoredByClosing?.join(", ") || "a tie"} would restore it.`, { responseType: "ALTERNATE_SUPPLY_ANALYSIS" })]] },
      { match: /Show the affected equipment/, steps: [
        ({ ctx }) => { const c = ctx.collections.find((x: any) => /affected/.test(x.label)); return [["show_on_map", { action: "highlight", assetIds: c.assets, label: "affected equipment" }]]; },
        ({ ctx }) => [answer("The affected equipment is highlighted.", { assetIds: ctx.collections.find((x: any) => /affected/.test(x.label)).assets })]] },
    ]);
    await page.evaluate(() => (window as any).__ifcSpatial.selectAsset("STS-05"));
    await askQ(page, "Where does this machine get its electricity from?");
    await answeredN(page, 1);
    const trace = claude.last("trace_supply");
    expect(trace.input.assetId).toBe("STS-05");
    expect(trace.result.chain.at(-1)).toBe("STS-05");
    const tx = txIn(trace.result.chain.join(" ")).at(-1)!;
    expect(tx).toMatch(/^TX-/);

    await askQ(page, "What happens if the transformer supplying it fails?");
    await answeredN(page, 2);
    const sim = claude.last("simulate_outage");
    expect(sim.input.assetIds).toEqual([tx]);
    expect(sim.result.simulated).toBe(true);
    expect([...sim.result.losesSupply, ...sim.result.stillSuppliedOverAnotherRoute]).toContain("STS-05");
    expect((await spatial(page)).network.scenario).toBeNull();

    await askQ(page, "Can it get electricity from somewhere else?");
    await answeredN(page, 3);
    const alt = claude.last("find_alternate_supply");
    expect(alt.input).toEqual({ failedId: tx, targetId: "STS-05" });
    expect(alt.result.target.id).toBe("STS-05");

    await askQ(page, "Show the affected equipment.");
    await answeredN(page, 4);
    const shown = claude.last("show_on_map");
    expect(shown.input.assetIds).toEqual(sim.result.losesSupply.slice(0, 40));
    expect([...(await spatial(page)).network.askIds].sort()).toEqual([...shown.input.assetIds].sort());
  });

  test("S-D clarification: two main transformers, a card with the real options, 'the second one' continues the simulation", async ({ page }) => {
    test.setTimeout(300_000);
    const claude = await converseTwin(page, [
      { match: /main transformer fails/, steps: [
        () => [["find_assets", { text: "main transformer", types: ["TRANSFORMER"] }]],
        ({ res }) => [["ask_clarification", { question: "Which main transformer?", options: res[0].items.map((i: any) => ({ label: i.id, assetId: i.id })) }]]] },
      { match: /second one/, steps: [
        ({ ctx }) => [["simulate_outage", { assetIds: [ctx.pendingClarification.options[1].assetId] }]],
        ({ res }) => [answer(`If ${res[0].failed[0]} fails, ${res[0].losesSupply.length} assets lose supply.`, { assetIds: res[0].losesSupply, responseType: "OUTAGE_ANALYSIS" })]] },
    ]);
    await askQ(page, "What happens if the main transformer fails?");
    await answeredN(page, 1);
    const found = claude.last("find_assets").result;
    expect(ids(found)).toEqual(["TX-M1", "TX-M2"]);
    await expect(page.locator(`${ANSWER} .tw-choice`)).toHaveCount(2);
    await expect(page.locator(`${ANSWER} .tw-say`)).toHaveText("Which main transformer?");

    await askQ(page, "The second one.");
    await answeredN(page, 2);
    expect(claude.contextOf(/second one/).pendingClarification.options.map((o: any) => o.assetId)).toEqual(["TX-M1", "TX-M2"]);
    expect(claude.last("simulate_outage").input.assetIds).toEqual(["TX-M2"]);
    expect((await spatial(page)).network.converse.context.pendingClarification).toBeNull();
  });

  test("S-E layman terms: 'broken cranes' are the cranes with no power or degraded, from the recorded status", async ({ page }) => {
    test.setTimeout(300_000);
    const claude = await converseTwin(page, [
      { match: /cranes are broken/, steps: [
        () => [["find_assets", { types: ["CRANE"], statuses: ["NO_POWER", "DEGRADED", "OFFLINE"] }]],
        ({ res }) => [answer(`${res[0].total} cranes are not working normally: they have no power or are degraded. The records do not show a mechanical failure.`, { assetIds: ids(res[0]), collectionLabel: "cranes with problems", responseType: "ASSET_COLLECTION" })]] },
      // Claude names the cranes in its text only (no assetIds): the page still makes them chips (model ids only).
      { match: /without power again/, steps: [() => [answer("STS-02 (Berth Zone W) and STS-11 have no power; STS-99 does not exist.")]] },
    ], { status: { "STS-02": NO_POWER, "STS-11": NO_POWER, "STS-07": DEGRADED, "TX-3": DEGRADED } });
    await askQ(page, "Which cranes are broken?");
    await answeredN(page, 1);
    const f = claude.last("find_assets");
    expect(ids(f.result).sort()).toEqual(["STS-02", "STS-07", "STS-11"]);
    expect(f.result.items.map((x: any) => x.status).sort()).toEqual(["DEGRADED", "NO_POWER", "NO_POWER"]);
    await expect(page.locator(`${ANSWER} .tw-say`)).toContainText("no power or are degraded");
    expect((await spatial(page)).network.converse.context.collections.at(-1)).toMatchObject({ label: "cranes with problems", total: 3 });
    // The cranes as chips: id, short name, zone, a status dot; a click selects the crane and flies the map to it.
    const chips = page.locator(`${ANSWER} .tw-achip`);
    await expect(chips).toHaveCount(3);
    const chip = page.locator(`${ANSWER} .tw-achip[data-asset="STS-02"]`);
    await expect(chip.locator("b")).toHaveText("STS-02");
    await expect(chip.locator("span")).not.toBeEmpty();
    await expect(chip.locator(".tw-achip-dot")).toHaveClass(/is-bad/);
    await chip.click();
    await expect.poll(async () => (await spatial(page)).network.selectedId).toBe("STS-02");
    await askQ(page, "Which cranes are without power again?");
    await answeredN(page, 2);
    await expect(page.locator(`${ANSWER} .tw-achip`)).toHaveCount(2);
    expect(await page.locator(`${ANSWER} .tw-achip`).evaluateAll(n => n.map(x => (x as HTMLElement).dataset.asset))).toEqual(["STS-02", "STS-11"]);
    await page.locator(`${ANSWER} .tw-achip[data-asset="STS-11"]`).click();
    await expect.poll(async () => (await spatial(page)).network.selectedId).toBe("STS-11");
    await page.locator(".isp-askp").screenshot({ path: test.info().outputPath("crane-chips.png") });
  });

  test("S-F spatial follow-up: the substations, the lights near the first one, which of those depend on it", async ({ page }) => {
    test.setTimeout(300_000);
    const claude = await converseTwin(page, [
      { match: /all substations/, steps: [
        () => [["find_assets", { types: ["SUBSTATION"], limit: 60 }]],
        ({ res }) => [answer(`There are ${res[0].total} substations.`, { assetIds: ids(res[0]), collectionLabel: "substations" })]] },
      { match: /lights are near the first one/, steps: [
        ({ ctx }) => [["find_nearby", { assetId: ctx.collections.at(-1).assets[0], radiusM: 1500, types: ["LIGHTING_CIRCUIT"] }]],
        ({ res }) => [answer(`${res[0].total} lights are within 1.5 km of ${res[0].from}.`, { assetIds: ids(res[0]), collectionLabel: `lights near ${res[0].from}` })]] },
      { match: /depend on it/, steps: [
        ({ ctx }) => [["get_downstream", { assetId: ctx.collections.at(-2).assets[0], types: ["LIGHTING_CIRCUIT"] }]],
        ({ ctx, res }) => { const near = new Set(ctx.collections.at(-1).assets); const dep = ids(res[0]).filter((x: string) => near.has(x));
          return [answer(`${dep.length} of them are supplied through it.`, { assetIds: dep, collectionLabel: "nearby lights it supplies", responseType: "SPATIAL_ANALYSIS" })]; }] },
    ]);
    await askQ(page, "Show me all substations.");
    await answeredN(page, 1);
    const subs = ids(claude.last("find_assets").result);
    expect(subs.length).toBeGreaterThan(1);
    await askQ(page, "Which lights are near the first one?");
    await answeredN(page, 2);
    const near = claude.last("find_nearby");
    expect(near.input.assetId).toBe(subs[0]);
    expect(near.result.items.every((x: any) => x.type === "LIGHTING_CIRCUIT" && x.distanceM <= 1500)).toBe(true);
    expect(near.result.notes.join(" ")).toMatch(/nothing about electrical connection/);
    await askQ(page, "Which of these depend on it for electricity?");
    await answeredN(page, 3);
    const down = claude.last("get_downstream");
    expect(down.input.assetId).toBe(subs[0]);
    const shown = (await spatial(page)).network.converse.context.collections.at(-1);
    // Only assets both near it and fed by it (the intersection is from the tools, not from distance).
    for (const id of shown.assets) { expect(ids(near.result)).toContain(id); expect(ids(down.result)).toContain(id); }
  });

  test("S-G document intelligence: what is wrong with TX-M2, is it getting worse, before replacing it — 'it' from the conversation", async ({ page }) => {
    test.setTimeout(300_000);
    const analyses: string[] = [];
    const cite = (p: number) => ({ documentId: "d1", fileName: "TX-M2_Inspection_2026-08-01.pdf", page: p, evidenceText: "Oil seepage at the radiator gasket." });
    const claude = await converseTwin(page, [
      { match: /wrong with TX-M2/, steps: [
        () => [["analyse_asset_documents", { assetId: "TX-M2", focus: "INSPECTION_HISTORY" }]],
        ({ res }) => [answer(`${res[0].openFindings[0].item}: open defect (${res[0].openFindings[0].sources[0]}).`, { assetIds: ["TX-M2"], responseType: "INSPECTION_HISTORY" })]] },
      { match: /getting worse/, steps: [
        ({ ctx }) => [["analyse_asset_documents", { assetId: ctx.lastAsset, focus: "CONDITION_TRENDS" }]],
        ({ res }) => [answer(res[0].conditionTrend, { assetIds: [res[0].assetId] })]] },
      { match: /before replacing it/, steps: [
        ({ ctx }) => [["analyse_asset_documents", { assetId: ctx.lastAsset, focus: "REPLACEMENT_READINESS" }], ["get_downstream", { assetId: ctx.lastAsset }]],
        ({ res }) => [answer(`Before replacing it: ${res[1].total} assets depend on it; the specifications lack ${res[0].specifications.missing.join(", ")}.`, { assetIds: [res[0].assetId] })]] },
    ]);
    await page.route("**/api/ifc-spatial/documents/analysis?**", route => {
      const u = new URL(route.request().url());
      analyses.push(`${u.searchParams.get("asset")}:${u.searchParams.get("type") ?? u.searchParams.get("analysisType") ?? ""}`);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
        analysisType: "INSPECTION_HISTORY", modelVersion: "V1", asset: { id: "TX-M2" }, documents: { linked: 3, analysed: 3, unreadable: 0, byType: { INSPECTION: 2, DATASHEET: 1 } },
        sources: [{ fileName: "TX-M2_Inspection_2026-08-01.pdf", documentType: "INSPECTION", inspectionDate: "2026-08-01" }, { fileName: "TX-M2_Inspection_2025-02-03.pdf", documentType: "INSPECTION", inspectionDate: "2025-02-03" }],
        inspections: { count: 2, timeline: [{ date: "2025-02-03" }, { date: "2026-08-01", restrictions: [] }], undated: [] },
        review: { counts: { openFindings: 1 }, conditionTrend: { text: "Worsening: the gasket leak recorded in 2025 is larger in 2026." },
          components: [{ item: "Radiator gasket", open: true, severity: "DEFECT", trend: "WORSENING_WITH_EVIDENCE", recurring: true, latestNote: "Seepage, larger", observations: [{ citation: cite(2) }] }], nextSteps: [], conclusion: null },
        outstanding: [{ action: "Replace radiator gasket", priority: "High", due: "2026-12-15", closure: { status: "NOT_DOCUMENTED" }, citation: cite(3) }],
        specifications: { keyFields: [{ label: "Rating", value: "34.5/13.8 kV, 12 MVA", source: cite(1) }], missing: ["Oil volume"], conflicts: [] }, worsening: [], caveats: [] }) });
    });
    await askQ(page, "What is wrong with TX-M2?");
    await answeredN(page, 1);
    expect(claude.last("analyse_asset_documents").result.openFindings[0]).toMatchObject({ item: "Radiator gasket", recurring: true, sources: ["TX-M2_Inspection_2026-08-01.pdf p.2"] });
    await askQ(page, "Is it getting worse?");
    await answeredN(page, 2);
    expect(claude.contextOf(/getting worse/).lastAsset).toBe("TX-M2");
    expect(claude.last("analyse_asset_documents", /getting worse/).result.conditionTrend).toMatch(/Worsening/);
    await askQ(page, "What needs to be done before replacing it?");
    await answeredN(page, 3);
    const both = claude.calls("analyse_asset_documents", /before replacing/).concat(claude.calls("get_downstream", /before replacing/));
    expect(both.map(x => x.input.assetId)).toEqual(["TX-M2", "TX-M2"]);
    expect(claude.last("get_downstream").result.total).toBeGreaterThan(0);
    await expect(page.locator(`${ANSWER} .tw-say`)).toContainText("Oil volume");
    // One reading of ACC per asset, cached for the follow-ups.
    expect(analyses.length).toBe(1);
  });

  test("S-H version comparison: what changed, only the moved ones, a report of those (the request covers the moved assets only)", async ({ page }) => {
    test.setTimeout(300_000);
    const reportBodies: any[] = [];
    const changes = [
      { status: "MOVED", networkId: "STS-05", name: "STS-05 crane e-house", ifcClass: "IfcElectricDistributionBoard", displacement: { distance: 12.4 } },
      { status: "MOVED", networkId: "HM-3", name: "High-mast light HM-3", ifcClass: "IfcLightFixture", displacement: { distance: 3.1 } },
      { status: "ADDED", networkId: "HM-12", name: "High-mast light HM-12", ifcClass: "IfcLightFixture" },
      { status: "MODIFIED", networkId: "TX-2", name: "TX-2", ifcClass: "IfcTransformer", modifications: [{ label: "Rating changed" }] },
    ];
    const claude = await converseTwin(page, [
      { match: /changed in the latest model/, steps: [
        () => [["compare_model_versions", {}]],
        ({ res }) => [answer(`Between V${res[0].base} and V${res[0].target}: ${Object.entries(res[0].counts).filter(([, n]) => n).map(([k, n]) => `${n} ${k.toLowerCase()}`).join(", ")}.`, { responseType: "VERSION_COMPARISON" })]] },
      { match: /only the moved/, steps: [
        () => [["compare_model_versions", { statuses: ["MOVED"] }]],
        ({ res }) => [answer(`${res[0].changes.length} were moved.`, { assetIds: res[0].changes.map((c: any) => c.assetId), collectionLabel: "moved equipment", responseType: "VERSION_COMPARISON" })]] },
      { match: /report of those changes/, steps: [
        ({ ctx }) => [["create_report", { kind: "ASSET_LIST", request: "Equipment moved between the last two model versions", collectionId: ctx.collections.at(-1).id }]],
        ({ res }) => [answer(res[0].isError ? "The report could not be generated just now." : "The report is ready.", { responseType: res[0].isError ? "PARTIAL_ANSWER" : "REPORT_GENERATED" })]] },
    ]);
    await page.route("**/api/ifc-spatial/versions?**", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ versions: [{ versionNumber: 1 }, { versionNumber: 2 }] }) }));
    await page.route("**/api/ifc-spatial/compare?**", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ changes, statusUpdates: [], unchanged: 170 }) }));
    await page.route("**/api/ifc-spatial/reports?**", route => { reportBodies.push(route.request().postDataJSON()); return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "UNAVAILABLE", message: "Reports are unavailable in this test." } }) }); });
    await askQ(page, "What changed in the latest model?");
    await answeredN(page, 1);
    expect(claude.last("compare_model_versions").result).toMatchObject({ base: 1, target: 2, counts: { MOVED: 2, ADDED: 1, MODIFIED: 1, REMOVED: 0 } });
    await askQ(page, "Show only the moved equipment.");
    await answeredN(page, 2);
    expect(claude.last("compare_model_versions").result.changes.map((c: any) => c.assetId)).toEqual(["STS-05", "HM-3"]);
    await askQ(page, "Prepare a report of those changes.");
    await answeredN(page, 3);
    expect(reportBodies).toHaveLength(1);
    expect(reportBodies[0].assets.map((a: any) => a.id).sort()).toEqual(["HM-3", "STS-05"]);
    expect(reportBodies[0].request.kind).toBe("ASSET_LIST");
    expect(claude.last("create_report").isError).toBe(true);
    expect((await spatial(page)).network.answer.status).toBe("limited");
  });

  test("S-I missing evidence: why is this asset degraded — status, supply and documents read; no cause invented", async ({ page }) => {
    test.setTimeout(300_000);
    const claude = await converseTwin(page, [
      { match: /Why is this asset degraded/, steps: [
        ({ ctx }) => [["get_asset", { assetId: ctx.selectedAsset }], ["trace_supply", { assetId: ctx.selectedAsset }], ["analyse_asset_documents", { assetId: ctx.selectedAsset }]],
        ({ res }) => [answer(`${res[0].id} is recorded as degraded (${res[0].status.flag}). Its supply is ${res[1].found ? "traced to the source" : "not modelled"}, and no documents explain it.`,
          { assetIds: [res[0].id], responseType: "PARTIAL_ANSWER", limitations: ["The records do not establish the cause."] })]] },
    ], { status: { "TX-1": DEGRADED } });
    await page.route("**/api/ifc-spatial/documents/analysis?**", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
      analysisType: "INSPECTION_HISTORY", modelVersion: "V1", asset: { id: "TX-1" }, documents: { linked: 0, analysed: 0, unreadable: 0, byType: {} }, sources: [],
      inspections: { count: 0, timeline: [], undated: [] }, review: null, outstanding: [], specifications: null, worsening: [], caveats: ["No documents are linked to this asset."] }) }));
    await page.evaluate(() => (window as any).__ifcSpatial.selectAsset("TX-1"));
    await askQ(page, "Why is this asset degraded?");
    await answeredN(page, 1);
    const step = claude.log.filter(x => /Why is this/.test(x.q) && x.name !== "give_answer");
    expect(step.map(x => [x.name, x.input.assetId])).toEqual([["get_asset", "TX-1"], ["trace_supply", "TX-1"], ["analyse_asset_documents", "TX-1"]]);
    expect(new Set(step.map(x => x.id.split("_")[0])).size).toBe(1);
    expect(step[0].result.status).toMatchObject({ value: "DEGRADED", flag: "Overheating" });
    expect(step[2].result.documents.linked).toBe(0);
    expect((await spatial(page)).network.answer.status).toBe("limited");
    await expect(page.locator(ANSWER)).toContainText("The records do not establish the cause.");
  });

  test("S-J scope override: degraded assets in the area, then the entire terminal; the area stays selected", async ({ page }) => {
    test.setTimeout(300_000);
    const claude = await converseTwin(page, [
      { match: /Show degraded assets/, steps: [
        ({ ctx }) => [["find_assets", { statuses: ["DEGRADED"], scope: ctx.selectedArea ? "selected_area" : "terminal" }]],
        ({ res }) => [answer(`${res[0].total} degraded in ${res[0].scope}.`, { assetIds: ids(res[0]), collectionLabel: "degraded assets" })]] },
      { match: /entire terminal/, steps: [
        () => [["find_assets", { statuses: ["DEGRADED"], scope: "terminal" }]],
        ({ res }) => [answer(`${res[0].total} degraded across the terminal.`, { assetIds: ids(res[0]), collectionLabel: "degraded assets, whole terminal" })]] },
    ], { status: { "STS-05": DEGRADED, "TX-3": DEGRADED } });
    const area = await selectAreaAround(page, ["STS-04", "STS-05", "STS-06"]);
    expect(area.inside).not.toContain("TX-3");
    await askQ(page, "Show degraded assets.");
    await answeredN(page, 1);
    expect(ids(claude.last("find_assets").result)).toEqual(["STS-05"]);
    await expect(page.locator(`${ANSWER} .tw-scope`)).toHaveClass(/is-area/);
    await askQ(page, "What about the entire terminal?");
    await answeredN(page, 2);
    expect(ids(claude.last("find_assets").result).sort()).toEqual(["STS-05", "TX-3"]);
    await expect(page.locator(`${ANSWER} .tw-scope`)).toHaveText("Entire terminal");
    expect((await spatial(page)).network.area).not.toBeNull();
  });

  test("S-K interruption: a pending clarification is dropped when the user asks something else; no report is started", async ({ page }) => {
    test.setTimeout(300_000);
    const posts: string[] = [];
    const claude = await converseTwin(page, [
      { match: /transformer report/, steps: [() => [["ask_clarification", { question: "Which transformers should the report cover?", options: [{ label: "All transformers" }, { label: "Only those requiring inspection" }] }]]] },
      { match: /cranes without power/, steps: [
        () => [["find_assets", { types: ["CRANE"], statuses: ["NO_POWER"] }]],
        ({ res }) => [answer(`${res[0].total} cranes have no power.`, { assetIds: ids(res[0]), collectionLabel: "cranes without power" })]] },
    ], { status: { "STS-02": NO_POWER, "STS-11": NO_POWER } });
    await page.route("**/api/ifc-spatial/reports?**", route => { posts.push(route.request().url()); return route.abort(); });
    await askQ(page, "Prepare a transformer report.");
    await answeredN(page, 1);
    await expect(page.locator(`${ANSWER} .tw-choice`)).toHaveCount(2);
    await askQ(page, "Actually, show me all cranes without power.");
    await answeredN(page, 2);
    expect(claude.contextOf(/cranes without power/).pendingClarification.question).toBe("Which transformers should the report cover?");
    expect(ids(claude.last("find_assets").result).sort()).toEqual(["STS-02", "STS-11"]);
    expect((await spatial(page)).network.converse.context.pendingClarification).toBeNull();
    expect(claude.calls("create_report")).toHaveLength(0);
    expect(posts).toHaveLength(0);
  });

  test("S-M unseen phrasing: typed questions go to Claude as typed, whatever their wording; no rule answers them first", async ({ page }) => {
    test.setTimeout(300_000);
    const claude = await converseTwin(page, [{ match: /./, steps: [() => [answer("Noted.")]] }]);
    const phrasings = ["anything dodgy going on with the big cranes by berth 3?", "gimme the juice path for the reefer rack west", "if TX-4 conks out who's left in the dark"];
    for (const [i, q] of phrasings.entries()) { await askQ(page, q); await answeredN(page, i + 1); }
    const asked = claude.rounds.map(b => b.messages.at(-1).content[0].text.split("\n\nUSER: ")[1]);
    expect(asked).toEqual(phrasings);
    expect((await spatial(page)).network.converse.last.kind).toBe("answer");
  });

  test("S-A report to email: clarify, inspection report, draft with its files, only the PDF, shorter, the Excel added back; nothing sent", async ({ page }) => {
    test.setTimeout(420_000);
    const current = (ctx: any) => ctx.reports.find((r: any) => r.current).reportId;
    const { posts, gmailSent, claude } = await reportConverse(page, [
      { match: /report for transformers/, steps: [() => [["ask_clarification", { question: "Which transformers should the report cover?", options: [{ label: "All transformers (a register)" }, { label: "Only those requiring inspection" }] }]]] },
      { match: /requiring inspection/, steps: [
        () => [["find_assets", { types: ["TRANSFORMER"], limit: 60 }]],
        ({ res }) => [["create_report", { kind: "INSPECTION", request: "Transformers requiring inspection", assetIds: ids(res[0]), outputs: ["PDF", "XLSX"] }]],
        ({ res }) => [answer(`${res[0].summary.inspectionRequired} transformers require inspection; the PDF and the Excel register are ready.`, { reportId: res[0].reportId, responseType: "REPORT_GENERATED" })]] },
      { match: /^Send this report/, steps: [
        ({ ctx }) => [["draft_email", { reportId: current(ctx) }]],
        ({ res }) => [answer("The email draft is ready with the report and the register attached. Review it and send it from the draft.", { reportId: res[0].reportId, responseType: "EMAIL_DRAFT" })]] },
      { match: /only the PDF/, steps: [({ ctx }) => [["draft_email", { reportId: current(ctx), attach: ["PDF"] }]], () => [answer("Only the PDF is attached now.", { responseType: "EMAIL_DRAFT" })]] },
      { match: /shorter/, steps: [({ ctx }) => [["draft_email", { reportId: current(ctx), style: "short" }]], () => [answer("The draft is shorter; the attachment is unchanged.", { responseType: "EMAIL_DRAFT" })]] },
      { match: /Excel also/, steps: [
        ({ ctx }) => [["get_report", { reportId: current(ctx) }]],
        ({ ctx, res }) => [["draft_email", { reportId: current(ctx), attach: [...new Set([...res[0].emailDraft.attachments.map((a: any) => a.type), "XLSX"])] }]],
        () => [answer("The Excel register is attached again, with the PDF.", { responseType: "EMAIL_DRAFT" })]] },
    ]);
    await askQ(page, "Give me a report for transformers.");
    await answeredN(page, 1);
    await expect(page.locator(`${ANSWER} .tw-choice`)).toHaveCount(2);
    expect(posts).toHaveLength(0);
    await askQ(page, "Only the ones requiring inspection.");
    await answeredN(page, 2);
    const made = claude.last("create_report").result;
    expect(made).toMatchObject({ kind: "INSPECTION", status: "COMPLETED", summary: { inspectionRequired: 2 } });
    expect(made.files.map((f: any) => f.type).sort()).toEqual(["PDF", "XLSX"]);
    await expect(page.locator(`${ANSWER} .tw-report[data-report="${made.reportId}"]`)).toBeVisible();
    const types = (q: RegExp) => claude.last("draft_email", q).result.draft.attachments.map((a: any) => a.type).sort();
    await askQ(page, "Send this report.");
    await answeredN(page, 3);
    expect(types(/^Send this report/)).toEqual(["PDF", "XLSX"]);
    await expect(page.locator(`${ANSWER} .tw-mail`)).toBeVisible();
    await askQ(page, "Send only the PDF.");
    await answeredN(page, 4);
    expect(types(/only the PDF/)).toEqual(["PDF"]);
    await askQ(page, "Make the email shorter.");
    await answeredN(page, 5);
    expect(claude.last("draft_email", /shorter/).result.draft.style).toBe("short");
    expect(types(/shorter/)).toEqual(["PDF"]);
    await askQ(page, "Add the Excel also.");
    await answeredN(page, 6);
    expect(types(/Excel also/)).toEqual(["PDF", "XLSX"]);
    expect(claude.last("draft_email", /Excel also/).result.draft.style).toBe("short");
    // One report job; no email sent at any point.
    expect(posts).toHaveLength(1);
    expect(gmailSent).toHaveLength(0);
  });

  test("S-L multiple reports: 'send the earlier report' drafts the first one, not the current one", async ({ page }) => {
    test.setTimeout(420_000);
    const { posts, gmailSent, claude } = await reportConverse(page, [
      { match: /inspection report of all transformers/, steps: [
        () => [["create_report", { kind: "INSPECTION", request: "Transformers requiring inspection", types: ["TRANSFORMER"] }]],
        ({ res }) => [answer("The inspection report is ready.", { reportId: res[0].reportId })]] },
      { match: /register of the transformers/, steps: [
        () => [["create_report", { kind: "ASSET_LIST", request: "Transformer register", types: ["TRANSFORMER"], outputs: ["XLSX"] }]],
        ({ res }) => [answer("The register is ready.", { reportId: res[0].reportId })]] },
      { match: /earlier report/, steps: [
        ({ ctx }) => { const older = ctx.reports.filter((r: any) => !r.current); return older.length === 1 ? [["draft_email", { reportId: older[0].reportId }]] : [["ask_clarification", { question: "Which report?" }]]; },
        ({ res }) => [answer("The draft for the earlier report is ready for review.", { reportId: res[0].reportId, responseType: "EMAIL_DRAFT" })]] },
    ]);
    await askQ(page, "Prepare an inspection report of all transformers.");
    await answeredN(page, 1);
    const first = claude.last("create_report").result.reportId;
    await askQ(page, "Now a register of the transformers with their status.");
    await answeredN(page, 2);
    const second = claude.last("create_report").result.reportId;
    expect(second).not.toBe(first);
    await askQ(page, "Send the earlier report.");
    await answeredN(page, 3);
    expect(claude.contextOf(/earlier report/).reports.map((r: any) => [r.reportId, r.current])).toEqual([[first, false], [second, true]]);
    expect(claude.last("draft_email").input.reportId).toBe(first);
    const after = (await spatial(page)).network.converse.context.reports;
    expect(after.find((r: any) => r.reportId === first).emailDraft).toMatchObject({ exists: true, sent: false });
    expect(after.find((r: any) => r.reportId === second).emailDraft).toBeNull();
    await expect(page.locator(`${ANSWER} .tw-report[data-report="${first}"] .tw-mail`)).toBeVisible();
    expect(posts).toHaveLength(2);
    expect(gmailSent).toHaveLength(0);
  });

  test("S-B selected area maintenance: problems in the area, what needs fixing from ACC, history, a maintenance report of these issues, the team informed", async ({ page }) => {
    test.setTimeout(420_000);
    const coll = (ctx: any) => ctx.collections.at(-1);
    const { posts, gmailSent, claude } = await reportConverse(page, [
      { match: /having problems/, steps: [
        () => [["find_assets", { statuses: ["NO_POWER", "DEGRADED", "OFFLINE"], scope: "selected_area" }]],
        ({ res }) => [answer(`${res[0].total} assets in the area have problems.`, { assetIds: ids(res[0]), collectionLabel: "equipment with problems", responseType: "AREA_SUMMARY" })]] },
      { match: /needs to be fixed/, steps: [
        ({ ctx }) => coll(ctx).assets.map((id: string) => ["analyse_asset_documents", { assetId: id, focus: "INSPECTION_HISTORY" }]),
        ({ ctx, res }) => [answer(`${res.filter((r: any) => !r.isError && r.documents?.linked).length} of ${res.length} have ACC records; the others have no linked documents, so their defects are not documented.`,
          { assetIds: coll(ctx).assets, responseType: "MAINTENANCE_ASSESSMENT", limitations: ["Missing documents are missing evidence, not a clean record."] })]] },
      { match: /happened before/, steps: [
        ({ ctx }) => coll(ctx).assets.map((id: string) => ["analyse_asset_documents", { assetId: id, focus: "CONDITION_TRENDS" }]),
        () => [answer("No recurring findings are documented for these assets.", { responseType: "INSPECTION_HISTORY" })]] },
      { match: /report of these issues/, steps: [
        ({ ctx }) => [["create_report", { kind: "MAINTENANCE", request: "Corrective actions for the equipment with problems in the selected area", collectionId: coll(ctx).id, scope: "selected_area" }]],
        ({ res }) => [answer("The maintenance report is ready.", { reportId: res[0].reportId, responseType: "REPORT_GENERATED" })]] },
      { match: /Inform the maintenance team/, steps: [
        ({ ctx }) => [["draft_email", { reportId: ctx.reports.find((r: any) => r.current).reportId, recipientGroup: "Maintenance Team" }]],
        ({ res }) => [answer("The draft to the Maintenance Team is ready for review; it has not been sent.", { reportId: res[0].reportId, responseType: "EMAIL_DRAFT" })]] },
    ]);
    const problems = (await spatial(page)).ops.alerts.filter((a: any) => ["NO_POWER", "DEGRADED", "OFFLINE"].includes(a.status)).map((a: any) => a.id);
    expect(problems.length).toBeGreaterThan(0);
    const area = await selectAreaAround(page, problems);
    await askQ(page, "Which equipment is having problems?");
    await answeredN(page, 1);
    const found = ids(claude.last("find_assets").result);
    expect(found.length).toBeGreaterThan(0);
    for (const id of found) expect(area.inside).toContain(id);
    await askQ(page, "What needs to be fixed?");
    await answeredN(page, 2);
    expect(claude.calls("analyse_asset_documents", /needs to be fixed/).map(x => x.input.assetId).sort()).toEqual([...found].sort());
    await askQ(page, "Has this happened before?");
    await answeredN(page, 3);
    expect(claude.calls("analyse_asset_documents", /happened before/).map(x => x.input.assetId).sort()).toEqual([...found].sort());
    await askQ(page, "Prepare a report of these issues.");
    await answeredN(page, 4);
    const rep = claude.last("create_report").result;
    expect(rep.kind).toBe("MAINTENANCE");
    expect(rep.assets.map((a: any) => a.id).sort()).toEqual([...found].sort());
    await expect(page.locator(`${ANSWER} .tw-report[data-report="${rep.reportId}"]`)).toBeVisible();
    await askQ(page, "Inform the maintenance team.");
    await answeredN(page, 5);
    expect(claude.last("draft_email").result.draft).toMatchObject({ recipientGroup: "Maintenance Team", sent: false });
    expect((await spatial(page)).network.area).not.toBeNull();
    expect(posts).toHaveLength(1);
    expect(gmailSent).toHaveLength(0);
  });

  // ---- electrical intelligence (seagirt_electrical_intelligence.md) with a scripted Claude ----
  test("E-1 the client's four questions: load transfer (not an outage), capacity, an interactive overload, backup; cards, controls and map", async ({ page }) => {
    test.setTimeout(300_000);
    const card = (kind: string) => page.locator(`${ANSWER} .tw-el[data-el-kind="${kind}"]`);
    const shot = async (name: string, loc = page.locator(".isp-askp")) => { await loc.screenshot({ path: test.info().outputPath(`${name}.png`) }); };
    const claude = await converseTwin(page, [
      { match: /switch load between/, steps: [
        () => [["analyse_load_transfer", { fromId: "TX-M1", toId: "TX-M2" }]],
        ({ res }) => [answer(res[0].headline, { analysisId: res[0].analysisId, responseType: "LOAD_TRANSFER_ANALYSIS" })]] },
      { match: /How much load can/, steps: [
        () => [["get_transformer_capacity", { assetId: "TX-M1" }]],
        ({ res }) => [answer(`TX-M1 is rated ${res[0].rated.text}; the model puts its demand at ${res[0].demand.text}.`, { analysisId: res[0].analysisId, responseType: "TRANSFORMER_CAPACITY" })]] },
      { match: /goes above 12 MVA/, steps: [
        ({ ctx }) => [["assess_overload", { assetId: ctx.electrical.at(-1).params.assetId, load: { value: 13.5, unit: "MVA" } }]],
        ({ res }) => [answer("At an illustrative 13.5 MVA it would exceed its rating; move the slider to try other values.", { analysisId: res[0].analysisId, responseType: "OVERLOAD_SIMULATION" })]] },
      { match: /backup if TX-M1 overloads/, steps: [
        () => [["analyse_backup_supply", { assetId: "TX-M1" }]],
        ({ res }) => [answer("Load can be moved while TX-M1 stays in service only with engineering validation; if it fails, most consumers have a route within modeled limits.", { analysisId: res[0].analysisId, responseType: "BACKUP_SUPPLY_ANALYSIS" })]] },
    ]);
    const net = async () => (await spatial(page)).network;

    // 1. Load transfer: both directions, nothing failed; BT-1 overloads; AT-2 within limits; switching blockers visible.
    await askQ(page, "Can we switch load between TX-M1 and TX-M2?");
    await answeredN(page, 1);
    expect(claude.last("analyse_load_transfer").result.scenario).toBe("BOTH_OPERATIONAL");
    expect((await net()).scenario).toBeNull();
    const t = card("LOAD_TRANSFER_ANALYSIS");
    await expect(t).toBeVisible();
    await expect(t.locator(".tw-el-head b")).toHaveText("TX-M1 ⇄ TX-M2");
    await expect(t.locator('.tw-el-rt[data-route="BT-1"] .tw-el-pill')).toHaveText("Overload");
    await expect(t.locator('.tw-el-rt[data-route="AT-2"] .tw-el-pill')).toHaveText("Engineering validation required");
    await expect(t.locator(".tw-el-flags")).toContainText("would parallel TX-M1 and TX-M2");
    await shot("e1-transfer-normal");
    // The other direction, then a failure: no paralleling, AT-2 within limits.
    await t.locator('[data-el-act="dir"][data-i="1"]').click();
    await expect(card("LOAD_TRANSFER_ANALYSIS").locator('[data-el-act="dir"][data-i="1"]')).toHaveAttribute("aria-pressed", "true");
    await expect(card("LOAD_TRANSFER_ANALYSIS").locator('.tw-el-rt[data-dir="TX-M2"]').first()).toBeVisible();
    await card("LOAD_TRANSFER_ANALYSIS").locator('[data-el-act="scenario"][data-scenario="FAILURE"]').click();
    await expect(card("LOAD_TRANSFER_ANALYSIS").locator(".tw-el-head small")).toContainText("Transformer failure");
    await expect(card("LOAD_TRANSFER_ANALYSIS").locator('.tw-el-rt[data-route="AT-2"] .tw-el-pill')).toHaveText("Within modeled limits");
    await expect(card("LOAD_TRANSFER_ANALYSIS").locator(".tw-el-flags")).toHaveCount(0);
    // A route on the map: its modeled path and the consumers it moves.
    await card("LOAD_TRANSFER_ANALYSIS").locator('.tw-el-rt[data-route="AT-2"]').click();
    const ids = (await net()).askIds as string[];
    expect(ids).toContain("AT-2");
    expect(ids).toContain("TX-M1");
    expect((await net()).scenario).toBeNull();

    // 2. Capacity: rating, recorded capacity, modelled demand and utilisation; measured load unavailable.
    await askQ(page, "How much load can TX-M1 handle?");
    await answeredN(page, 2);
    const c = card("TRANSFORMER_CAPACITY");
    await expect(c.locator(".tw-el-gauge figcaption b")).toHaveText("63.2%");
    await expect(c).toContainText("12 MVA");
    await expect(c).toContainText("11 MW");
    await expect(c).toContainText("34.5 kV / 13.8 kV");
    await expect(c.locator(".tw-el-m", { hasText: "Measured load" })).toContainText("Unavailable");
    await expect(c).toContainText("at an assumed power factor");
    await shot("e1-capacity-normal");

    // 3. Overload: the transformer from the conversation; 112.5% at 13.5 MVA; the slider recalculates in place.
    await askQ(page, "What if the load goes above 12 MVA?");
    await answeredN(page, 3);
    expect(claude.contextOf(/goes above 12 MVA/).electrical.at(-1)).toMatchObject({ tool: "capacity", params: { assetId: "TX-M1" } });
    const o = card("OVERLOAD_SIMULATION");
    await expect(o.locator(".tw-el-gauge figcaption b")).toHaveText("112.5%");
    await expect(o.locator(".tw-el-status")).toHaveText("Nameplate rating exceeded");
    await expect(o.locator(".tw-el-m", { hasText: "Excess" })).toContainText("1.5 MVA");
    await shot("e1-overload-normal");
    const turns = await page.locator(".isp-turn").count();
    await o.locator('[data-el-input="load"]').fill("12");
    await expect(o.locator(".tw-el-gauge figcaption b")).toHaveText("100%");
    await expect(o.locator(".tw-el-status")).toHaveText("At the nameplate rating");
    await o.locator('[data-el-input="loadNum"]').fill("9");
    await o.locator('[data-el-input="loadNum"]').press("Tab");
    await expect(o.locator(".tw-el-status")).toHaveText("Within the nameplate rating");
    await expect(o.locator(".tw-el-gauge figcaption b")).toHaveText("75%");
    await expect(page.locator(".isp-turn")).toHaveCount(turns);
    expect((await net()).scenario).toBeNull();

    // 4. Backup: two strategies; newly interrupted apart from already dark; restoration split by modeled limits.
    await askQ(page, "Do we have backup if TX-M1 overloads?");
    await answeredN(page, 4);
    const b = card("BACKUP_SUPPLY_ANALYSIS");
    const r = claude.last("analyse_backup_supply").result;
    await expect(b.locator(".tw-el-strat")).toHaveCount(2);
    await expect(b.locator(".tw-el-m", { hasText: "Newly interrupted" }).locator("b")).toHaveText(String(r.emergency.newlyInterrupted.length));
    await expect(b.locator(".tw-el-m", { hasText: "Restorable within limits" }).locator("b")).toHaveText(String(r.emergency.segments.restorableWithinLimits.length));
    await expect(b).toContainText("BT-1: ");
    await expect(b).toContainText("not a restoration plan");
    await shot("e1-backup-normal");
    await b.locator('[data-el-act="affected"]').click();
    expect([...(await net()).askIds].sort()).toEqual([...r.emergency.newlyInterrupted, ...r.emergency.alreadyWithoutPower].sort());
    // A card action: a simulation in a new turn, from the engine (no model call), noted for the conversation.
    const rounds = claude.rounds.length;
    await b.locator('[data-el-act="restore"]').click();
    await answeredN(page, 5);
    const s = card("LOAD_TRANSFER_SIMULATION");
    await expect(s).toBeVisible();
    await expect(s.locator(".tw-el-head small")).toContainText("Transformer failure");
    expect(claude.rounds.length).toBe(rounds);
    expect((await net()).converse.history.at(-1).text).toMatch(/^\(The twin showed analysis E\d+: Simulated TX-M1/);
    await s.locator('[data-el-act="view"][data-view="before"]').click();
    await expect(card("LOAD_TRANSFER_SIMULATION").locator('[data-el-act="view"][data-view="before"]')).toHaveAttribute("aria-pressed", "true");
    await shot("e1-simulation-normal");
    await card("LOAD_TRANSFER_SIMULATION").locator('[data-el-act="compare"]').click();
    await answeredN(page, 6);
    await expect(card("ELECTRICAL_SCENARIO_COMPARISON").locator(".tw-el-ct:not(.is-h)").first()).toBeVisible();
    await shot("e1-comparison-normal");

    // Expanded panel: wider layouts; nothing scrolls sideways; the conversation and the analyses kept.
    await page.locator(".isp-askp-width").click();
    await expect.poll(() => page.locator(".isp-ask").boundingBox().then(x => x!.width), { timeout: 30_000 }).toBeGreaterThan(560);
    for (const kind of ["LOAD_TRANSFER_ANALYSIS", "TRANSFORMER_CAPACITY", "OVERLOAD_SIMULATION", "BACKUP_SUPPLY_ANALYSIS", "LOAD_TRANSFER_SIMULATION", "ELECTRICAL_SCENARIO_COMPARISON"]) {
      const el = page.locator(`.tw-el[data-el-kind="${kind}"]`).first();
      await el.scrollIntoViewIfNeeded();
      const wide = await el.evaluate(n => { const r = n.getBoundingClientRect().right; return [...n.querySelectorAll('*')].filter(x => x.getBoundingClientRect().right > r + 1).slice(0, 4).map(x => `${x.tagName}.${x.className?.baseVal ?? x.className} ${Math.round(x.getBoundingClientRect().right - r)}px`); });
      expect(wide, kind).toEqual([]);
      await el.screenshot({ path: test.info().outputPath(`e1-${kind.toLowerCase()}-expanded.png`) });
    }
    const strats = await page.locator('.tw-el[data-el-kind="BACKUP_SUPPLY_ANALYSIS"] .tw-el-strat').evaluateAll(ns => ns.map(n => n.getBoundingClientRect().top));
    expect(Math.abs(strats[0] - strats[1])).toBeLessThan(2); // side by side
    await expect(page.locator(".isp-turn")).toHaveCount(6);

    // A new IFC version in ACC: the twin is rebuilt and the analyses of the old version are gone (nothing stale is reused).
    expect((await net()).converse.context.electrical.length).toBeGreaterThan(0);
    claude.mock.version = 2;
    await page.evaluate(() => (window as any).__ifcSpatial.checkForUpdate());
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().sync.version === 2 && (window as any).__ifcSpatial.state().phase === "ready", null, { timeout: 120_000 });
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network?.converse?.on === true, null, { timeout: 30_000 });
    expect((await net()).converse.context.electrical).toEqual([]);
  });

  test("E-2 the example conversation: capacity, 13.5 MVA, the other transformer, 15 MVA, which assets move, a report of the analysis, the email; nothing sent", async ({ page }) => {
    test.setTimeout(420_000);
    const latest = (ctx: any, tool: string) => [...ctx.electrical].reverse().find((x: any) => x.tool === tool);
    const { posts, gmailSent, claude } = await reportConverse(page, [
      { match: /How much load can TX-M1/, steps: [() => [["get_transformer_capacity", { assetId: "TX-M1" }]], ({ res }) => [answer(`TX-M1 is rated ${res[0].rated.text}.`, { analysisId: res[0].analysisId })]] },
      { match: /goes to 13\.5 MVA|increases to 15 MVA/, steps: [
        ({ ctx, q }) => [["assess_overload", { assetId: (latest(ctx, "overload") ?? latest(ctx, "capacity")).params.assetId, load: { value: /15/.test(q) ? 15 : 13.5, unit: "MVA" } }]],
        ({ res }) => [answer(`${res[0].vsRating.pct}% of the rating.`, { analysisId: res[0].analysisId })]] },
      { match: /other transformer take the excess/, steps: [
        () => [["find_assets", { text: "main transformer", types: ["TRANSFORMER"] }]],
        ({ ctx, res }) => { const from = latest(ctx, "overload").params.assetId; const other = res[0].items.map((x: any) => x.id).filter((x: string) => x !== from);
          return other.length === 1 ? [["analyse_load_transfer", { fromId: from, toId: other[0] }]] : [["ask_clarification", { question: "Which transformer?" }]]; },
        ({ res }) => [answer(res[0].headline, { analysisId: res[0].analysisId })]] },
      { match: /which assets can be transferred/, steps: [
        ({ ctx }) => { const t = latest(ctx, "transfer"); return [["analyse_load_transfer", { fromId: t.params.fromId, toId: t.params.toId, oneDirection: true }]]; },
        ({ res }) => { const ok = res[0].routes.filter((r: any) => r.capacityStatus === "WITHIN_MODELED_LIMITS"); const ids = [...new Set(ok.flatMap((r: any) => r.consumers))];
          return [["show_on_map", { action: "highlight", assetIds: ids, label: "transferable within modeled limits" }]]; },
        ({ ctx }) => [answer("These consumer groups could move within modeled capacity; each move needs engineering validation.", { analysisId: latest(ctx, "transfer").analysisId })]] },
      { match: /^Prepare a report\.$/, steps: [
        ({ ctx }) => [["create_report", { kind: "ELECTRICAL", request: "Load transfer analysis between the main transformers", analysisId: [...ctx.electrical].reverse().find((x: any) => x.tool === "transfer" && !x.params.oneDirection).analysisId }]],
        ({ res }) => [answer("The report of this analysis is ready.", { reportId: res[0].reportId, responseType: "REPORT_GENERATED" })]] },
      { match: /maintenance team/, steps: [
        ({ ctx }) => [["draft_email", { reportId: ctx.reports.find((r: any) => r.current).reportId, recipientGroup: "Maintenance Team" }]],
        ({ res }) => [answer("The draft is ready for your review; it has not been sent.", { reportId: res[0].reportId, responseType: "EMAIL_DRAFT" })]] },
    ]);
    const card = (kind: string) => page.locator(`${ANSWER} .tw-el[data-el-kind="${kind}"]`);
    await askQ(page, "How much load can TX-M1 handle?");
    await answeredN(page, 1);
    await expect(card("TRANSFORMER_CAPACITY")).toContainText("12 MVA");
    await askQ(page, "What if it goes to 13.5 MVA?");
    await answeredN(page, 2);
    expect(claude.last("assess_overload").input.assetId).toBe("TX-M1");
    await expect(card("OVERLOAD_SIMULATION").locator(".tw-el-gauge figcaption b")).toHaveText("112.5%");
    await askQ(page, "Can the other transformer take the excess?");
    await answeredN(page, 3);
    expect(claude.last("analyse_load_transfer").input).toEqual({ fromId: "TX-M1", toId: "TX-M2" });
    const transfer = claude.last("analyse_load_transfer").result;
    await expect(card("LOAD_TRANSFER_ANALYSIS")).toBeVisible();
    await askQ(page, "What if it increases to 15 MVA?");
    await answeredN(page, 4);
    expect(claude.last("assess_overload").input).toEqual({ assetId: "TX-M1", load: { value: 15, unit: "MVA" } });
    await expect(card("OVERLOAD_SIMULATION").locator(".tw-el-gauge figcaption b")).toHaveText("125%");
    await askQ(page, "Show me which assets can be transferred.");
    await answeredN(page, 5);
    const shown = claude.last("show_on_map").input.assetIds;
    expect(shown.length).toBeGreaterThan(0);
    expect([...(await spatial(page)).network.askIds].sort()).toEqual([...shown].sort());
    // The report: the analysis as calculated (its headline), PDF and Excel, one job.
    await askQ(page, "Prepare a report.");
    await answeredN(page, 6);
    const rep = claude.last("create_report").result;
    expect(rep).toMatchObject({ kind: "ELECTRICAL", status: "COMPLETED" });
    expect(rep.files.map((f: any) => f.type).sort()).toEqual(["PDF", "XLSX"]);
    await expect(page.locator(`${ANSWER} .tw-report[data-report="${rep.reportId}"]`)).toBeVisible();
    await expect(page.locator(`${ANSWER} .tw-report`)).toContainText("Load transfer analysis");
    expect((await page.evaluate(id => fetch(`/api/ifc-spatial/reports/${id}/snapshot?file=seagirt_power_network.ifc`).then(r => r.json()), rep.reportId)).electrical.headline).toBe(transfer.headline);
    await askQ(page, "Send it to the maintenance team.");
    await answeredN(page, 7);
    expect(claude.last("draft_email").result.draft).toMatchObject({ recipientGroup: "Maintenance Team", sent: false, to: 0 });
    expect(claude.last("draft_email").result.draft.attachments.map((a: any) => a.type).sort()).toEqual(["PDF", "XLSX"]);
    await expect(page.locator(`${ANSWER} .tw-mail`)).toBeVisible();
    // "Prepare report" on a card: a report of that analysis, without the model.
    const rounds = claude.rounds.length;
    await page.locator('.tw-el[data-el-kind="TRANSFORMER_CAPACITY"] [data-el-act="report"]').click();
    await answeredN(page, 8);
    await expect(page.locator(`${ANSWER} .tw-report .tw-art`).first()).toBeVisible({ timeout: 60_000 });
    expect(claude.rounds.length).toBe(rounds);
    expect(posts).toHaveLength(2);
    expect(gmailSent).toHaveLength(0);
  });

  test("E-3 documents through the real pipeline: 'why is TX-M2 degraded' reads its ACC inspection reports (docIntel) and the tool returns the digest, not an error", async ({ page }) => {
    test.setTimeout(300_000);
    const { claude } = await reportConverse(page, [
      { match: /Why is TX-M2/, steps: [
        () => [["get_asset", { assetId: "TX-M2" }], ["analyse_asset_documents", { assetId: "TX-M2", focus: "INSPECTION_HISTORY" }], ["analyse_asset_documents", { assetId: "TX-M1", focus: "TECHNICAL_SPECIFICATIONS" }]],
        ({ res }) => [answer(res[1].isError ? "The documents could not be read." : `Latest inspection ${res[1].latestInspection?.date}.`, { assetIds: ["TX-M2"] })]] },
    ]);
    await askQ(page, "Why is TX-M2 degraded?");
    await answeredN(page, 1);
    const docs = claude.calls("analyse_asset_documents");
    for (const d of docs) expect(d.isError, JSON.stringify(d.result)).toBe(false);
    const m2 = docs[0].result, m1 = docs[1].result;
    expect(m2.incomplete).toBeUndefined();
    expect(m2.documents.analysed).toBeGreaterThan(0);
    expect(m2.latestInspection).toMatchObject({ date: "2025-06-01" });
    expect(m2.latestInspection.source).toMatch(/TX-M2_Transformer_Inspection-2025-001_2025-06-01\.pdf p\.\d/);
    expect(m1.specifications.documented).toEqual(expect.arrayContaining([expect.objectContaining({ field: expect.stringMatching(/rat/i) })]));
    expect(m1.actions.map((a: any) => a.action)).toContain("Thermographic inspection of LV connections");
    await expect(page.locator(`${ANSWER} .tw-say`)).toContainText("Latest inspection 2025-06-01");
  });

  // Live evaluation with the real model (SEAGIRT_LIVE_EVAL=1; spends API tokens). Writes the graded turns and the
  // measurements to SEAGIRT_LIVE_EVAL_OUT (default test-results/seagirt-live-eval.json). Asserts nothing about
  // accuracy: it measures. It does assert that no email was sent.
  test("zz live eval", async ({ page, browser }) => {
    test.skip(!process.env.SEAGIRT_LIVE_EVAL, "live evaluation: set SEAGIRT_LIVE_EVAL=1 (uses the Anthropic API)");
    test.setTimeout(3_600_000);
    const runs: any[] = [];
    const fixtures = (process.env.SEAGIRT_LIVE_EVAL_FIXTURES ?? "network,reports").split(",") as ("network" | "reports")[];
    for (const f of fixtures) {
      const p = f === fixtures[0] ? page : await (await browser.newContext()).newPage();
      runs.push(await runLiveEval(p, f));
    }
    const summary = evalSummary(runs);
    const out = process.env.SEAGIRT_LIVE_EVAL_OUT ?? "test-results/seagirt-live-eval.json";
    const { mkdirSync } = await import("node:fs");
    const { dirname } = await import("node:path");
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), model: runs[0]?.model, summary, runs }, null, 2));
    console.log(JSON.stringify(summary, null, 2));
    for (const c of runs.flatMap(r => r.results)) for (const t of c.turns) if (!t.passed) console.log(`FAIL ${c.id} · ${t.q} → ${t.problems.join("; ")}`);
    expect(summary.emailsSent).toBe(0);
  });

  // Audit baseline (ASK_BASELINE=<file>): the five conversations from the conversational-Ask spec, answered by
  // the current code (rules only, Claude reading off). Records what each turn answered; asserts nothing.
  test("zz ask baseline", async ({ page }) => {
    test.skip(!process.env.ASK_BASELINE, "audit only");
    test.setTimeout(600_000);
    await mockSpatial(page);
    await page.setViewportSize({ width: 1600, height: 900 });
    await openTwin(page, "&screen=ifc-spatial");
    await ready(page);
    await openAsk(page);
    const out: any[] = [];
    const askQ = async (conv: string, q: string) => {
      const before = await page.locator(".isp-askp-chat .isp-turn").count();
      await page.fill(".isp-askbar input", q); await page.press(".isp-askbar input", "Enter");
      await page.waitForFunction(n => document.querySelectorAll(".isp-askp-chat .isp-turn").length > n, before, { timeout: 30_000 });
      await page.waitForFunction(() => { const a = (window as any).__ifcSpatial.state().network.answer; return !a || a.status !== "loading"; }, null, { timeout: 60_000 }).catch(() => {});
      await page.waitForTimeout(1500);
      const st = await page.evaluate(() => { const n = (window as any).__ifcSpatial.state().network; return { answer: n.answer, area: Boolean(n.area), askIds: n.askIds?.length ?? null, report: n.report }; });
      const text = (await page.locator(ANSWER).first().innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 420);
      out.push({ conv, q, ...st, text });
    };
    // 2 first, on the fresh view: an area around the western cranes, then the two questions.
    const btn = page.locator(".isp-askp-areabtn");
    await btn.click();
    await page.locator(".isp-askp-areamenu").getByRole("menuitem", { name: "Draw rectangle" }).click();
    const pts = await page.evaluate(list => list.map(id => (window as any).__ifcSpatial.assetScreenPosition(id)), ["STS-04", "STS-05", "STS-06"]);
    const xs = pts.map((p: any) => p.x), ys = pts.map((p: any) => p.y);
    await page.mouse.move(Math.min(...xs) - 28, Math.min(...ys) - 28); await page.mouse.down();
    await page.mouse.move((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2, { steps: 4 });
    await page.mouse.move(Math.max(...xs) + 28, Math.max(...ys) + 28, { steps: 4 }); await page.mouse.up();
    await page.waitForFunction(() => (window as any).__ifcSpatial.state().network.area, null, { timeout: 30_000 });
    await page.waitForTimeout(1500);
    await askQ("2", "Which assets are degraded in this area?");
    await askQ("2", "What needs to be fixed?");
    // The rest on a fresh page, with no area.
    await page.reload();
    await page.waitForFunction(() => (window as any).__seagirt, null, { timeout: 90_000 });
    await ready(page);
    await openAsk(page);
    await askQ("1", "Prepare a transformer report");
    await askQ("1", "Send this report.");
    await askQ("3", "Which machines are not working?");
    await askQ("4", "Is USS-1 supplying power to USS-2?");
    await askQ("5", "How many substations are there?");
    writeFileSync(process.env.ASK_BASELINE!, JSON.stringify(out, null, 2));
  });
});
