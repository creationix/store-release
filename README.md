# Store releases

Sends a released version of Tim Caswell's Flutter games to their testers on Google Play and TestFlight, with notes on what changed.
It never publishes to the public: that's done by hand in each store's console.

## Releasing a game

1. Write the version's notes at <https://testers.revision.site/admin/#releases> (500 characters at most, which is Play's limit).
2. Run the game's release script with the version. It puts those notes in the version's tag and pushes it.

GitHub then builds the game, makes the GitHub release, uploads the App Bundle to Play's closed test, and builds, signs and uploads
the iOS app, waits for Apple to process it, sets its notes, gives it to every TestFlight group and asks for beta review.

If one store fails, run the game's **Stores** workflow by hand with the version, for that store alone. It skips what's already done.

## How it's kept safe

- Building runs the games' packages, so it happens in a job that can't reach the stores. Only the two upload jobs use the `stores`
  environment, which each game allows only from `main` and `v*` tags. Pull requests from forks can't use it.
- Google: no key. GitHub proves which repository and environment is asking, and Google lends the job a short-lived token.
- Apple: an App Store Connect API key. It needs the Admin role, because signing with the certificate Apple keeps does.
- Games call this at `v1`. Move that tag only for changes meant to reach every game.

## Adding a game

It needs a Flutter app with the same id in both stores, an upload key for Android, a GitHub release for each version with `<slug>-X.Y.Z.aab`,
and the commit count as its build number. Then:

1. Once in each store: make the app. Play takes a new app's first bundle only by hand, in the console.
2. Add its repository to `setup/google.sh` and run that again; run `setup/github.sh` for it; set its `ASC_KEY`.
3. Copy `.github/workflows/stores.yml` from creationix/monkey-fist, change its settings, and call it after the release is made.

Tests: `node --test test/*.test.mjs`.
