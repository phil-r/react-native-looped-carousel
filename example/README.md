# Looped Carousel Expo Go example

This one-screen example uses [Expo SDK 58](https://docs.expo.dev/versions/v58.0.0/). Use Bun 1.4.5, Node.js 24 (24.3.0 or later), and Expo Go for SDK 58.

## Run locally

From the repository root:

```sh
cd example
bun install --frozen-lockfile
bun run start
```

Scan the QR code with Expo Go, or press `i` for the iOS simulator or `a` for an Android emulator.

The `file:..` dependency installs a copy of the parent checkout into this app’s `node_modules`, not the published carousel. No install is needed at the repository root.

After editing the library, stop Metro, rerun `bun install --frozen-lockfile` in `example/`, then restart with `bun run start --clear`. If the installed copy is stale, delete `example/node_modules` and reinstall. If the root package’s dependencies change, run `bun install` in `example/` without `--frozen-lockfile` to update its lockfile.

## Run in Expo Snack

The [five original demos](../README.md#demo) now run on SDK 58. Their sources are in [`snacks/`](snacks/). Once `0.2.0-beta.2` is published, select SDK 58, copy the demo source into `App.js`, and add these dependencies:

| Package | Version |
| --- | --- |
| `react-native-looped-carousel` | `0.2.0-beta.2` |
| `react-native-safe-area-context` | `~5.11.1` |

In Snack’s `package.json`, include the `~`. The editor compares the declared dependency string to the SDK recommendation, so `5.11.1` alone triggers a warning.

To recreate the [Snack version of the local example](https://snack.expo.dev/@phil/looped-carousel-beta), use [`src/app.js`](src/app.js) with the same dependencies.

## What to try in the local example

- Wait on slide 1: the carousel stays put because autoplay is off.
- Tap **Go to slide 2** from slide 1 or 3. The button calls `animateToPage(1)` on the carousel ref, and the counter should show `2 / 3`.
- Swipe forward from slide 3 to slide 1, then swipe backward to slide 3. Check that the counter wraps in both directions.
