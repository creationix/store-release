import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fill, look, properties } from "../setup/app.mjs";

function repo(t, files) {
  const root = mkdtempSync(join(tmpdir(), "store-")); t.after(() => rmSync(root, { recursive: true }));
  for (const [path, text] of Object.entries(files)) { mkdirSync(join(root, path, ".."), { recursive: true }); writeFileSync(join(root, path), text); }
  return root;
}
const good = { "app/pubspec.yaml": "", "app/android/app/build.gradle.kts": 'file("key.properties")\napplicationId = "com.a.b"',
  "app/ios/Runner.xcodeproj/project.pbxproj": "PRODUCT_BUNDLE_IDENTIFIER = com.a.b.RunnerTests;\nPRODUCT_BUNDLE_IDENTIFIER = com.a.b;", "app/ios/Runner/Info.plist": "ITSAppUsesNonExemptEncryption" };

test("an app is found by its own files, and what would stop a release is said", (t) => {
  assert.deepEqual(look(repo(t, good)), { folder: "app", id: "com.a.b", wrong: [] });
  const { wrong } = look(repo(t, { ...good, "app/android/app/build.gradle.kts": 'applicationId = "com.example.b"', "app/ios/Runner/Info.plist": "" }));
  assert.equal(wrong.length, 4);
  assert.throws(() => look(repo(t, { "pubspec.yaml": "" })), /no Flutter app/);
});
test("the templates are filled in, with nothing left over", () => {
  for (const file of ["release.yml", "stores.yml", "start-release.yml", "release.sh"]) {
    const text = fill(readFileSync(new URL(`../template/${file}`, import.meta.url), "utf8"), { name: "My Game", slug: "my-game", folder: "app", id: "com.a.b" });
    assert.doesNotMatch(text, /\bNAME\b|SLUG|FOLDER|APP_ID/, file);
  }
});
test("a password with an equals sign is read whole", () => assert.deepEqual(properties("# c\na=b=c\n x = y"), { a: "b=c", x: "y" }));
