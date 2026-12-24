# Store releases

Sends a released version of Tim Caswell's Flutter games to their testers on Google Play and TestFlight, with notes on what changed.
It never publishes to the public: that's done by hand in each store's console.

## Releasing a game

1. Write the version's notes at <https://testers.revision.site/admin/#releases> (500 characters at most, which is Play's limit).
2. Press **Release** there. It releases what's on GitHub's `main`: tests it, sets the version, tags it with those notes, and starts the
   builds. If the tests fail, nothing is tagged. Run `git pull` afterwards.

The game's release script does the same from a checkout, without the page: `./release.sh 1.2.0`.

GitHub then builds the game, makes the GitHub release, uploads the App Bundle to Play's closed test, and builds, signs and uploads
the iOS app, waits for Apple to process it, sets its notes, gives it to every TestFlight group and asks for beta review.

If one store fails, run the game's **Stores** workflow by hand with the version, for that store alone. It skips what's already done.

## Adding an app

It needs to be a Flutter app with the same id in both stores. In its repository, run

```sh
node ~/Code/store-release/setup/app.mjs --name "My Game"
```

That checks the app's ids and signing, adds its workflows and `release.sh`, sets its secrets, and lists what's left: making the
app in each store's console, and its first Play bundle, which Google takes only by hand. `--check` shows all that without changing
anything.

An app that builds its own GitHub release can call only `stores.yml`, as Monkey Fist and Conquest do. Its release needs
`<slug>-X.Y.Z.aab`, and its build number has to be the commit count. For the button, it needs a `start-release.yml` like the one in
`template/`, with `builds` naming its workflow for a version tag, which has to have `workflow_dispatch` too.

## Setting up, once for every app

1. **Google:** run `setup/google.sh` in [Cloud Shell](https://shell.cloud.google.com), and put the two lines it prints in `google.env`.
   In Play Console, under Users and permissions, invite the service account with "Release apps to testing tracks" for every app.
2. **Apple:** in App Store Connect, under Users and Access, Integrations, make a team key with the Admin role. Keep the file in
   `~/.appstoreconnect/private_keys/`.
3. Say where the keys are in `~/.config/store-release.json`, as described in `setup/app.mjs`.

## How it's kept safe

- Building runs an app's packages, so it happens in jobs that can't reach the stores. Only the two upload jobs can. Building for
  Android does have the upload key, which Google can replace if it ever leaks.
- Google: no key. It trusts only `stores.yml` at `v1`, run by creationix's repositories, and lends it a short-lived token. Play then takes only
  bundles signed with the app's upload key.
- Apple: an API key, in each repository's `stores` environment, which only `main` and `v*` tags may use. It needs the Admin role,
  because signing with the certificate Apple keeps does. Pull requests from forks can't use it.
- The Release button uses a GitHub token kept in the owner's browser, which can only run Actions on the games' repositories. With it, someone
  could send `main` to testers, but not change code or read a key.
- Nothing here publishes to the public, or can: `play.mjs` refuses the production track.
- Apps call this at `v1`. Move that tag only for changes meant to reach every app.

Tests: `node --test test/*.test.mjs`, and `actionlint` for the workflows.
