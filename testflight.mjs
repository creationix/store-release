// What TestFlight needs around an upload, which Xcode does itself.
//   node testflight.mjs has <bundle id> <version> <build>              prints yes or no
//   node testflight.mjs release <bundle id> <version> <build> <notes>  waits for Apple, then notes, groups and review
// ASC_KEY (the .p8's text), ASC_KEY_ID and ASC_ISSUER_ID say who's asking.
import { createPrivateKey, sign } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";

export function token({ key, keyId, issuer }, now = Date.now()) {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url"), at = Math.floor(now / 1000);
  const text = `${part({ alg: "ES256", kid: keyId, typ: "JWT" })}.${part({ iss: issuer, iat: at, exp: at + 600, aud: "appstoreconnect-v1" })}`;
  return `${text}.${sign("sha256", Buffer.from(text), { key: createPrivateKey(key), dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}

export function connect(who, { host = "https://api.appstoreconnect.apple.com", every = 30_000, tries = 100, say = console.log } = {}) {
  const ask = async (method, path, body) => {
    // A new token each time: Apple's processing can outlast one.
    const response = await fetch(host + path, { method, headers: { authorization: `Bearer ${token(who)}`, ...(body && { "content-type": "application/json" }) }, body: body && JSON.stringify(body) });
    const text = await response.text();
    if (response.ok) return text ? JSON.parse(text) : {};
    let why = text;
    try { why = JSON.parse(text).errors.map((e) => e.detail ?? e.title).join(" "); } catch {}
    throw Object.assign(new Error(`App Store Connect said no (${response.status}): ${why}`), { status: response.status });
  };
  const query = (path, params) => ask("GET", `${path}?${new URLSearchParams(params)}`);
  const appOf = async (bundleId) => {
    // The filter also matches ids that only start the same.
    const app = (await query("/v1/apps", { "filter[bundleId]": bundleId, limit: 200 })).data.find((a) => a.attributes.bundleId === bundleId);
    if (!app) throw new Error(`App Store Connect has no app ${bundleId}, or this key can't see it.`);
    return app.id;
  };
  const buildOf = async (app, version, build) => (await query("/v1/builds", { "filter[app]": app, "filter[version]": build, "filter[preReleaseVersion.version]": version, limit: 1 })).data[0];

  return {
    has: async (bundleId, version, build) => !!(await buildOf(await appOf(bundleId), version, build)),
    async release(bundleId, version, build, notes) {
      const app = await appOf(bundleId);
      let made;
      for (let i = 0; ; i++) {
        made = await buildOf(app, version, build);
        const state = made?.attributes.processingState;
        if (state === "VALID") break;
        if (state === "FAILED" || state === "INVALID") throw new Error(`Apple couldn't process build ${build} (${state}). Apple emails why.`);
        if (i >= tries) throw new Error(`Apple is still processing build ${build}. Run this again later: it carries on from here.`);
        if (i % 10 === 0) say(`Waiting for Apple to process build ${build}.`);
        await wait(every);
      }
      if (notes) {
        const mine = (await ask("GET", `/v1/builds/${made.id}/betaBuildLocalizations`)).data.find((l) => l.attributes.locale === "en-US");
        if (mine) await ask("PATCH", `/v1/betaBuildLocalizations/${mine.id}`, { data: { type: "betaBuildLocalizations", id: mine.id, attributes: { whatsNew: notes } } });
        else await ask("POST", "/v1/betaBuildLocalizations", { data: { type: "betaBuildLocalizations", attributes: { locale: "en-US", whatsNew: notes }, relationships: { build: { data: { type: "builds", id: made.id } } } } });
      }
      const groups = (await query(`/v1/apps/${app}/betaGroups`, { limit: 200 })).data;
      // Groups that get every build have it already, and refuse to be given it.
      for (const group of groups.filter((g) => !g.attributes.hasAccessToAllBuilds)) {
        await ask("POST", `/v1/betaGroups/${group.id}/relationships/builds`, { data: [{ type: "builds", id: made.id }] });
        say(`Added to ${group.attributes.name}.`);
      }
      if (groups.some((g) => !g.attributes.isInternalGroup)) {
        const asked = (await query("/v1/betaAppReviewSubmissions", { "filter[build]": made.id })).data[0];
        if (!asked) await ask("POST", "/v1/betaAppReviewSubmissions", { data: { type: "betaAppReviewSubmissions", relationships: { build: { data: { type: "builds", id: made.id } } } } });
        say(`Apple's beta review: ${asked?.attributes.betaReviewState ?? "asked for"}.`);
      }
      say(`${version} (build ${build}) is in TestFlight.`);
    },
  };
}

if (process.argv[1] === import.meta.filename) {
  const [task, bundleId, version, build, notes] = process.argv.slice(2);
  const apple = connect({ key: process.env.ASC_KEY, keyId: process.env.ASC_KEY_ID, issuer: process.env.ASC_ISSUER_ID });
  try {
    if (task === "has") console.log((await apple.has(bundleId, version, build)) ? "yes" : "no");
    else if (task === "release") await apple.release(bundleId, version, build, (await readFile(notes, "utf8")).trim());
    else throw new Error("Say has or release.");
  } catch (error) { console.error(`::error::${error.message}`); process.exitCode = 1; }
}
