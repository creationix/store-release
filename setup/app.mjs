#!/usr/bin/env node
// Gets a Flutter app's repository ready to release to both stores. Run it in the repository:
//   node ~/Code/store-release/setup/app.mjs --name "My Game" [--check]
// It adds the workflows and release.sh where there are none, sets the repository's secrets with gh,
// and says what only the store consoles can do. --check changes nothing. Running it again is safe.
//
// ~/.config/store-release.json says where the keys are, once for every app. They stay where they are:
//   { "appleKeyId": "…", "appleIssuer": "…", "appleKey": "~/.appstoreconnect/private_keys/AuthKey_….p8",
//     "androidKey": "~/…/key.properties" }
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative } from "node:path";
import { parseArgs } from "node:util";

export const properties = (text) => Object.fromEntries(text.split("\n").filter((l) => /^\s*[^#\s].*=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]));

/** What the app is, from its own files, and what's wrong with them. */
export function look(root) {
  const skip = new Set(["node_modules", "build", ".git", ".dart_tool"]);
  const find = (dir, deep) => existsSync(join(dir, "pubspec.yaml")) && existsSync(join(dir, "ios")) && existsSync(join(dir, "android")) ? dir
    : deep && readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !skip.has(d.name)).map((d) => find(join(dir, d.name), deep - 1)).find(Boolean);
  const app = find(root, 2);
  if (!app) throw new Error("There's no Flutter app here with ios and android folders.");
  const read = (...path) => { try { return readFileSync(join(app, ...path), "utf8"); } catch { return ""; } };
  const gradle = read("android", "app", "build.gradle.kts") || read("android", "app", "build.gradle"), wrong = [];
  const android = /applicationId\s*=?\s*["']([\w.]+)["']/.exec(gradle)?.[1];
  const ios = [...read("ios", "Runner.xcodeproj", "project.pbxproj").matchAll(/PRODUCT_BUNDLE_IDENTIFIER = "?([\w.-]+)"?;/g)].map((m) => m[1]).find((id) => !id.endsWith(".RunnerTests"));
  if (!android || android.startsWith("com.example")) wrong.push("Set applicationId in android/app/build.gradle.kts: it's for good once it's on Google Play.");
  if (android !== ios) wrong.push(`Give both apps one id: Android has ${android}, iOS has ${ios}.`);
  if (!gradle.includes("key.properties")) wrong.push("android/app/build.gradle.kts doesn't sign with key.properties: copy that part from creationix/monkey-fist.");
  if (!read("ios", "Runner", "Info.plist").includes("ITSAppUsesNonExemptEncryption")) wrong.push("Add ITSAppUsesNonExemptEncryption (false, if it only uses HTTPS) to ios/Runner/Info.plist, or every upload waits for an answer.");
  return { folder: relative(root, app) || ".", id: android, wrong };
}

export const fill = (text, { name, slug, folder, id }) => text.replaceAll("NAME", name).replaceAll("SLUG", slug).replaceAll("FOLDER", folder).replaceAll("APP_ID", id);

function main() {
  const { values: { name, check } } = parseArgs({ options: { name: { type: "string" }, check: { type: "boolean", default: false } } });
  if (!name || !/^[\w' :&!-]{1,30}$/.test(name)) throw new Error("Say the app's name, as testers see it, up to 30 letters: --name \"My Game\"");
  const run = (cmd, args, input) => execFileSync(cmd, args, { encoding: "utf8", input, stdio: ["pipe", "pipe", "inherit"] }).trim();
  const root = run("git", ["rev-parse", "--show-toplevel"]), repo = run("gh", ["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"]);
  const app = { ...look(root), name, slug: repo.split("/")[1] };
  console.log(`${name}: ${app.id}, in ${app.folder}/ of ${repo}`);
  for (const each of app.wrong) console.log(`  FIX  ${each}`);

  const already = existsSync(join(root, ".github/workflows")) && readdirSync(join(root, ".github/workflows")).some((f) => readFileSync(join(root, ".github/workflows", f), "utf8").includes("creationix/store-release/"));
  if (already) console.log("  ok   it calls store-release already");
  else for (const [from, to] of [["release.yml", ".github/workflows/release.yml"], ["stores.yml", ".github/workflows/stores.yml"], ["start-release.yml", ".github/workflows/start-release.yml"], ["release.sh", "release.sh"]]) {
    if (existsSync(join(root, to))) { console.log(`  FIX  ${to} is there, and doesn't call store-release: see template/${from}`); continue; }
    if (!check) {
      mkdirSync(dirname(join(root, to)), { recursive: true });
      writeFileSync(join(root, to), fill(readFileSync(new URL(`../template/${from}`, import.meta.url), "utf8"), app));
      if (to.endsWith(".sh")) chmodSync(join(root, to), 0o755);
    }
    console.log(`  ${check ? "todo" : "made"} ${to}`);
  }

  const home = (path) => path?.replace(/^~/, homedir()), file = join(homedir(), ".config/store-release.json");
  const keys = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const api = (method, path, body) => run("gh", ["api", "-X", method, `repos/${repo}/${path}`, ...(body ? ["--input", "-"] : [])], body && JSON.stringify(body));
  // Each goes to gh on its standard input, so none is in a command's arguments or printed.
  const secret = (key, value, ...where) => run("gh", ["secret", "set", key, "-R", repo, ...where], value);
  if (!check) {
    // Only main and version tags may use the "stores" environment, where Apple's key is.
    api("PUT", "environments/stores", { deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } });
    const have = JSON.parse(api("GET", "environments/stores/deployment-branch-policies")).branch_policies.map((p) => p.name);
    for (const [name, type] of [["main", "branch"], ["v*", "tag"]]) if (!have.includes(name)) api("POST", "environments/stores/deployment-branch-policies", { name, type });
  }
  const android = keys.androidKey && properties(readFileSync(home(keys.androidKey), "utf8"));
  if (!android) console.log(`  FIX  say where the upload key's key.properties is: androidKey in ${file}`);
  else {
    if (!check) { secret("ANDROID_UPLOAD_KEYSTORE", readFileSync(android.storeFile).toString("base64")); secret("ANDROID_UPLOAD_PASSWORD", android.storePassword); }
    console.log(`  ${check ? "todo" : "set "} the Android upload key`);
  }
  if (!keys.appleKey || !keys.appleKeyId || !keys.appleIssuer) console.log(`  FIX  say where the App Store Connect key is: appleKey, appleKeyId and appleIssuer in ${file}`);
  else {
    if (!check) {
      secret("ASC_KEY", readFileSync(home(keys.appleKey), "utf8"), "--env", "stores");
      for (const [key, value] of [["ASC_KEY_ID", keys.appleKeyId], ["ASC_ISSUER_ID", keys.appleIssuer]]) run("gh", ["variable", "set", key, "-R", repo, "--env", "stores", "-b", value]);
    }
    console.log(`  ${check ? "todo" : "set "} the App Store Connect key`);
  }
  console.log(`
Only the stores' own sites can do these, once for each app:
  1. App Store Connect > Apps > + > New App: iOS, bundle identifier ${app.id}. Then its price, and a TestFlight group.
  2. Play Console > Create app: ${name}. Fill in the listing and App content, and make a closed test.
     Its first bundle goes up by hand: the .aab on the GitHub release that ./release.sh makes.
     Then give play-releases@… access to it, if it isn't given every app, and change play-status to completed.
  3. Add it at https://testers.revision.site/admin/#apps, with the same name and ${repo} as its GitHub repository, for the Release button.`);
}

if (process.argv[1] === import.meta.filename) try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
