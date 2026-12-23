#!/bin/sh
# Releases NAME: ./release.sh 1.2.0
# Sets the version, commits, tags it with its notes for testers, and pushes. GitHub does the rest.
# Write the notes first: https://testers.revision.site/admin/#releases
set -eu
version=${1:?usage: ./release.sh X.Y.Z}
echo "$version" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' || { echo "The version must be X.Y.Z." >&2; exit 1; }
cd "$(git rev-parse --show-toplevel)"
[ "$(git branch --show-current)" = main ] || { echo "Release from main." >&2; exit 1; }
git diff --quiet && git diff --cached --quiet || { echo "Commit or set aside your changes first." >&2; exit 1; }
if git rev-parse -q --verify "refs/tags/v$version" >/dev/null; then echo "v$version already exists." >&2; exit 1; fi

notes=$(node agent.mjs --call testers read_news '{}' | node -e '
  const [app, version] = process.argv.slice(1);
  const news = JSON.parse(require("node:fs").readFileSync(0, "utf8")).find((n) => n.app_name === app && n.version === version);
  if (!news) { console.error(`Write the notes for ${app} ${version} first: https://testers.revision.site/admin/#releases`); process.exit(1); }
  if ([...news.words].length > 500) { console.error("Google Play takes 500 characters of notes; these are " + [...news.words].length + "."); process.exit(1); }
  console.log(news.words);' "NAME" "$version")

# The build number is the commit count, so a later release always builds higher, as both stores require.
build=$(( $(git rev-list --count HEAD) + 1 ))
sed -i.bak -E "s/^version: .*/version: $version+$build/" FOLDER/pubspec.yaml && rm FOLDER/pubspec.yaml.bak
git commit -qa -m "Release $version"
git tag -a "v$version" --cleanup=verbatim -m "NAME $version" -m "$notes"
if git remote get-url revision >/dev/null 2>&1; then git push revision main "v$version"; fi
git push origin main "v$version"
echo "Released $version (build $build)."
