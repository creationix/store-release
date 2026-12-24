import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { newer, start } from "../start.mjs";

function repo(t, files = {}) {
  const root = mkdtempSync(join(tmpdir(), "start-")); t.after(() => rmSync(root, { recursive: true }));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  mkdirSync(join(root, "app")); mkdirSync(join(root, "site"));
  for (const [path, text] of Object.entries({ "app/pubspec.yaml": "name: a\nversion: 1.2.0+1\nflutter:\n", ...files })) writeFileSync(join(root, path), text);
  git("init", "-qb", "main"); git("config", "user.name", "T"); git("config", "user.email", "t@example.com"); git("config", "commit.gpgsign", "false"); git("config", "tag.gpgsign", "false");
  git("add", "."); git("commit", "-qm", "One");
  return { root, git, read: (path) => readFileSync(join(root, path), "utf8") };
}
const ask = { version: "1.10.0", notes: "• New ropes\r\n# not a comment\n$(boom) `x`\n", name: "My Game", folder: "app" };

test("main becomes a tagged release, with its notes as they were written", (t) => {
  const { root, git, read } = repo(t, { "testing.json": '{"builds":[1]}\n' });
  assert.equal(start(root, ask), "made");
  assert.equal(read("app/pubspec.yaml"), "name: a\nversion: 1.10.0+2\nflutter:\n");
  assert.equal(git("rev-list", "--count", "HEAD"), "2");
  assert.equal(read("testing.json"), '{"builds":[1,2]}\n');
  assert.equal(git("tag", "-l", "--format=%(contents:body)", "v1.10.0"), "• New ropes\n# not a comment\n$(boom) `x`");
  assert.equal(git("status", "--porcelain"), "");
  // Going on after a stop changes nothing more.
  assert.equal(start(root, ask), "already");
  assert.equal(git("rev-list", "--count", "HEAD"), "2");
});
test("testing.json is found in the folder that's the app's site", (t) => {
  const { root, read } = repo(t, { "site/testing.json": '{"builds":[]}\n' });
  start(root, ask);
  assert.equal(read("site/testing.json"), '{"builds":[2]}\n');
});
test("what can't be released is refused, and nothing changes", (t) => {
  const { root, git } = repo(t);
  for (const [over, why] of [[{ version: "1.2" }, /X\.Y\.Z/], [{ version: "1.3.0;ls" }, /X\.Y\.Z/], [{ version: "1.2.0" }, /isn't newer/], [{ version: "1.1.9" }, /isn't newer/], [{ notes: " \n" }, /Write the notes/], [{ notes: "é".repeat(501) }, /these are 501/]]) assert.throws(() => start(root, { ...ask, ...over }), why);
  assert.equal(git("status", "--porcelain") + git("tag"), "");
  assert.equal(git("rev-list", "--count", "HEAD"), "1");
});
test("versions compare as numbers", () => {
  assert.ok(newer("1.10.0", "1.9.9") && newer("2.0.0", "1.9.9") && !newer("1.9.9", "1.10.0") && !newer("1.0.0", "1.0.0"));
});
