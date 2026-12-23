import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { createServer } from "node:http";
import { test } from "node:test";
import { publish } from "../play.mjs";
import { connect, token } from "../testflight.mjs";

/** A stand-in for a store: `answer(method, path, body)` gives [status, body]. Every call is kept. */
async function store(t, answer) {
  const calls = [];
  const server = createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const text = Buffer.concat(chunks).toString(), url = new URL(req.url, "http://x");
    const body = req.headers["content-type"] === "application/json" ? JSON.parse(text) : text;
    calls.push([req.method, url.pathname, body, url.searchParams]);
    const [status, said] = answer(req.method, url.pathname, body, url.searchParams) ?? [404, { error: { message: "Not here" } }];
    res.writeHead(status, { "content-type": "application/json" }); res.end(said === undefined ? "" : JSON.stringify(said));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r)); t.after(() => server.close());
  return { host: `http://127.0.0.1:${server.address().port}`, calls };
}
const quiet = () => {};
const EDIT = "/androidpublisher/v3/applications/com.a.b/edits/7";
const play = (bundles = [], code = 12, commit = [200, {}]) => (method, path) => {
  if (method === "POST" && path === EDIT.slice(0, -2)) return [200, { id: "7" }];
  if (method === "GET" && path === `${EDIT}/bundles`) return [200, bundles.length ? { bundles } : {}];
  if (path === `/upload${EDIT}/bundles`) return [200, { versionCode: code }];
  if (path === `${EDIT}/tracks/alpha`) return [200, {}];
  if (path === `${EDIT}:commit`) return commit;
  if (method === "DELETE") return [204];
};
const release = { token: "t", name: "com.a.b", bundle: Buffer.from("aab"), build: 12, version: "1.2.0", notes: "New ropes", say: quiet };

test("Play gets the bundle, its notes and a release on the testing track", async (t) => {
  const { host, calls } = await store(t, play());
  await publish({ ...release, host });
  assert.deepEqual(calls.map(([m, p]) => `${m} ${p.split("edits")[1]}`), ["POST ", "GET /7/bundles", "POST /7/bundles", "PUT /7/tracks/alpha", "POST /7:commit"]);
  assert.equal(calls[2][2], "aab");
  assert.deepEqual(calls[3][2], { track: "alpha", releases: [{ name: "1.2.0", versionCodes: ["12"], status: "completed", releaseNotes: [{ language: "en-US", text: "New ropes" }] }] });
});

test("a second run doesn't send a build Play has", async (t) => {
  const { host, calls } = await store(t, play([{ versionCode: 12 }]));
  await publish({ ...release, host });
  assert.ok(!calls.some(([, p]) => p.startsWith("/upload")));
});

test("what Play refuses is said, and its edit is thrown away", async (t) => {
  const { host, calls } = await store(t, play([], 12, [400, { error: { message: "Only draft" } }]));
  await assert.rejects(publish({ ...release, host }), /Play said no \(400\): Only draft/);
  assert.equal(calls.at(-1)[0], "DELETE");
  const other = await store(t, play([], 11));
  await assert.rejects(publish({ ...release, host: other.host }), /build 11, not 12/);
  await assert.rejects(publish({ ...release, notes: "x".repeat(501) }), /500/);
  await assert.rejects(publish({ ...release, track: "production" }), /testing tracks/);
});

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const who = { key: privateKey.export({ type: "pkcs8", format: "pem" }), keyId: "K1", issuer: "I1" };

test("Apple's token is signed as it asks, for ten minutes", () => {
  const [head, body, signature] = token(who, 1_000_000).split("."), read = (s) => JSON.parse(Buffer.from(s, "base64url"));
  assert.deepEqual([read(head).kid, read(body)], ["K1", { iss: "I1", iat: 1000, exp: 1600, aud: "appstoreconnect-v1" }]);
  assert.ok(verify("sha256", Buffer.from(`${head}.${body}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url")));
});

function apple({ states = ["VALID"], notes = [], groups, asked = [] }) {
  let at = 0;
  return (method, path) => {
    if (path === "/v1/apps") return [200, { data: [{ id: "9", attributes: { bundleId: "com.a.b.beta" } }, { id: "1", attributes: { bundleId: "com.a.b" } }] }];
    if (path === "/v1/builds") { const s = states[Math.min(at++, states.length - 1)]; return [200, { data: s ? [{ id: "b", attributes: { processingState: s } }] : [] }]; }
    if (path === "/v1/builds/b/betaBuildLocalizations") return [200, { data: notes }];
    if (path === "/v1/apps/1/betaGroups") return [200, { data: groups }];
    if (method === "GET" && path === "/v1/betaAppReviewSubmissions") return [200, { data: asked }];
    if (path.startsWith("/v1/beta")) return [method === "POST" && path.endsWith("builds") ? 204 : 201, method === "POST" && path.endsWith("builds") ? undefined : { data: {} }];
  };
}
const group = (id, isInternalGroup, hasAccessToAllBuilds) => ({ id, attributes: { name: id, isInternalGroup, hasAccessToAllBuilds } });
const wrote = (calls) => calls.filter(([m]) => m !== "GET").map(([m, p]) => `${m} ${p}`);

test("a build waits for Apple, then gets its notes, groups and review", async (t) => {
  const { host, calls } = await store(t, apple({ states: [undefined, "PROCESSING", "VALID"], groups: [group("team", true, true), group("friends", false, false)] }));
  await connect(who, { host, every: 1, say: quiet }).release("com.a.b", "1.2.0", "12", "New ropes");
  assert.deepEqual(wrote(calls), ["POST /v1/betaBuildLocalizations", "POST /v1/betaGroups/friends/relationships/builds", "POST /v1/betaAppReviewSubmissions"]);
  const asked = calls.find(([, p]) => p === "/v1/builds")[3];
  assert.deepEqual([asked.get("filter[app]"), asked.get("filter[version]"), asked.get("filter[preReleaseVersion.version]")], ["1", "12", "1.2.0"]);
});

test("a second run changes the notes and doesn't ask for review twice; internal groups need none", async (t) => {
  const notes = [{ id: "n", attributes: { locale: "en-US" } }];
  const again = await store(t, apple({ notes, groups: [group("friends", false, false)], asked: [{ attributes: { betaReviewState: "APPROVED" } }] }));
  await connect(who, { host: again.host, say: quiet }).release("com.a.b", "1.2.0", "12", "New");
  assert.deepEqual(wrote(again.calls), ["PATCH /v1/betaBuildLocalizations/n", "POST /v1/betaGroups/friends/relationships/builds"]);
  const inside = await store(t, apple({ notes, groups: [group("team", true, false)] }));
  await connect(who, { host: inside.host, say: quiet }).release("com.a.b", "1.2.0", "12", "New");
  assert.ok(!wrote(inside.calls).some((c) => c.includes("Review")));
});

test("a build Apple can't process, or an app it doesn't have, stops with why", async (t) => {
  const { host } = await store(t, apple({ states: ["INVALID"], groups: [] }));
  const it = connect(who, { host, every: 1, tries: 2, say: quiet });
  await assert.rejects(it.release("com.a.b", "1.2.0", "12", ""), /couldn't process/);
  await assert.rejects(it.has("com.other", "1.2.0", "12"), /no app com.other/);
  const slow = await store(t, apple({ states: ["PROCESSING"], groups: [] }));
  await assert.rejects(connect(who, { host: slow.host, every: 1, tries: 2, say: quiet }).release("com.a.b", "1.2.0", "12", ""), /still processing/);
});
