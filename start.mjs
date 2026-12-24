// Turns main into a release: sets the version, commits, and tags it with its notes for testers.
//   VERSION=1.2.0 NOTES="…" NAME="My Game" FOLDER=app node start.mjs <the app's repository>
// Pushing is the workflow's, so this can be tried anywhere. Prints "made", or "already" if this version was
// tagged before, so that a release that stopped halfway can go on.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const parts = (version) => version.split(".").map(Number);
export const newer = (a, b) => { const [x, y] = [parts(a), parts(b)], i = x.findIndex((n, at) => n !== y[at]); return i >= 0 && x[i] > y[i]; };

export function start(root, { version, notes, name, folder }) {
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const words = (notes ?? "").replaceAll("\r\n", "\n").trim();
  if (!/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}$/.test(version ?? "")) throw new Error("The version must be X.Y.Z.");
  if (!words) throw new Error("Write the notes for testers first.");
  if ([...words].length > 500) throw new Error(`Google Play takes 500 characters of notes; these are ${[...words].length}.`);
  if (git("tag", "-l", `v${version}`)) return "already";

  const file = join(root, folder, "pubspec.yaml"), text = readFileSync(file, "utf8"), was = /^version: *(\d+\.\d+\.\d+)/m.exec(text)?.[1];
  if (!was) throw new Error(`${folder}/pubspec.yaml has no version line.`);
  if (!newer(version, was)) throw new Error(`${version} isn't newer than ${was}, which main has now.`);
  // The build number is the commit count, so a later release always builds higher, as both stores require.
  const build = Number(git("rev-list", "--count", "HEAD")) + 1;
  writeFileSync(file, text.replace(/^version: .*$/m, `version: ${version}+${build}`));

  // An app that asks its testers to share what they play lists the builds only testers have.
  // It's at the top of the app's site, which may be a folder of the repository.
  for (const testing of [join(root, "testing.json"), join(root, "site/testing.json")]) {
    if (!existsSync(testing)) continue;
    const list = JSON.parse(readFileSync(testing, "utf8"));
    list.builds = [...new Set([...(list.builds ?? []), build])];
    writeFileSync(testing, `${JSON.stringify(list)}\n`);
  }
  git("commit", "-qam", `Release ${version}`, "-m", `${name} ${version}, build ${build}, from the testers app.`);
  git("tag", "-a", `v${version}`, "--cleanup=verbatim", "-m", `${name} ${version}`, "-m", words);
  return "made";
}

if (process.argv[1] === import.meta.filename) {
  const { VERSION: version, NOTES: notes, NAME: name, FOLDER: folder } = process.env;
  try { console.log(start(process.argv[2], { version, notes, name, folder })); } catch (error) { console.error(`::error::${error.message}`); process.exitCode = 1; }
}
