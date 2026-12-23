// Puts a signed App Bundle on a Google Play testing track, with its notes.
//   PLAY_TOKEN=… node play.mjs <package> <bundle.aab> <build number> <version> <notes file> [track] [status]
// Running it again for the same build changes nothing that's already right.
import { readFile } from "node:fs/promises";

export const NOTES_LIMIT = 500;

export async function publish({ token, name, bundle, build, version, notes, track = "alpha", status = "completed", host = "https://androidpublisher.googleapis.com", say = console.log }) {
  if (!["alpha", "internal", "beta"].includes(track) && !/^[\w -]+$/.test(track)) throw new Error(`${track} isn't a track.`);
  if (track === "production") throw new Error("This only goes to testing tracks. Promote to production in the Play Console.");
  if ([...notes].length > NOTES_LIMIT) throw new Error(`Play takes ${NOTES_LIMIT} characters of notes; these are ${[...notes].length}.`);
  const app = `/androidpublisher/v3/applications/${name}/edits`;
  const ask = async (method, path, body, type = "application/json") => {
    const response = await fetch(host + path, { method, headers: { authorization: `Bearer ${token}`, ...(body && { "content-type": type }) }, body: body && (type === "application/json" ? JSON.stringify(body) : body) });
    const text = await response.text();
    if (!response.ok) {
      let why = text;
      try { why = JSON.parse(text).error.message; } catch {}
      throw new Error(`Google Play said no (${response.status}): ${why}`);
    }
    return text ? JSON.parse(text) : {};
  };
  const { id } = await ask("POST", app, {});
  const edit = `${app}/${id}`;
  try {
    const has = ((await ask("GET", `${edit}/bundles`)).bundles ?? []).some((b) => b.versionCode === build);
    if (has) say(`Play already has build ${build}.`);
    else {
      const sent = await ask("POST", `/upload${edit}/bundles?uploadType=media`, bundle, "application/octet-stream");
      if (sent.versionCode !== build) throw new Error(`The bundle is build ${sent.versionCode}, not ${build}.`);
      say(`Uploaded build ${build}.`);
    }
    const releases = [{ name: version, versionCodes: [String(build)], status, ...(notes && { releaseNotes: [{ language: "en-US", text: notes }] }) }];
    await ask("PUT", `${edit}/tracks/${encodeURIComponent(track)}`, { track, releases });
    await ask("POST", `${edit}:commit`);
  } catch (error) {
    await ask("DELETE", edit).catch(() => {}); // so a failed try leaves nothing half done
    throw error;
  }
  say(status === "draft" ? `${version} is a draft on Play's ${track} track: roll it out in the Play Console.` : `${version} is sent to Play's ${track} track. Testers get it after Google's review.`);
}

if (process.argv[1] === import.meta.filename) {
  const [name, file, build, version, notes, track, status] = process.argv.slice(2);
  await publish({ token: process.env.PLAY_TOKEN, name, bundle: await readFile(file), build: Number(build), version, notes: (await readFile(notes, "utf8")).trim(), track, status })
    .catch((error) => { console.error(`::error::${error.message}`); process.exitCode = 1; });
}
