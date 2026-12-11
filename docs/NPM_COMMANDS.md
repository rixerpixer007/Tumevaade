# Project npm commands

This is the canonical reference for the npm commands defined by Tumevaade.
Run them from the repository root, where `package.json` is located.
The extension and Android development guides explain the surrounding browser,
device, and release workflows without repeating this command reference.

## Requirements

- Node.js 22.13.0 or newer.
- npm 10 or newer.
- Android Studio and its SDK for commands that invoke Gradle.
- The permanent signing keystore and credentials for a signed Android release.

## Dependency installation

### `npm ci`

Use `npm ci` for a reproducible installation from `package-lock.json`. It
recreates `node_modules`, then npm automatically runs the project's
`postinstall` script. It does not install the browser extension or Android app.

```sh
npm ci
```

Run `npm run` without a script name to let npm list the commands available in
the current checkout.

## Quick command chooser

| Goal                                            | Command                                                   |
| ----------------------------------------------- | --------------------------------------------------------- |
| Install the locked dependencies                 | `npm ci`                                                  |
| Work on the Chromium extension continuously     | `npm run dev`                                             |
| Build the unpacked production extension         | `npm run build`                                           |
| Regenerate extension and Android brand images   | `npm run build:brand`                                     |
| Check generated brand images for staleness      | `npm run check:brand`                                     |
| Regenerate theme CSS outputs                    | `npm run build:theme`                                     |
| Check generated theme CSS for staleness         | `npm run check:theme`                                     |
| Run the main project validation                 | `npm run validate`                                        |
| Create and validate the Chrome release ZIP      | `npm run package`                                         |
| Rebuild Android's bundled web assets            | `npm run build:mobile:web`                                |
| Check and validate Android's bundled web assets | `npm run check:mobile:web && npm run validate:mobile:web` |
| Build a debug APK                               | `npm run build:android:debug`                             |
| Run the complete Android debug validation       | `npm run validate:android`                                |
| Build a signed release APK                      | `npm run build:android:release`                           |

## Background browser commands

See [Background browser testing](BACKGROUND_BROWSER_TESTING.md) for setup,
private profile handling, and the visible-login/headless-testing workflow.

### `npm run browser -- <command>`

Runs the pinned local Playwright CLI in a worktree-specific session. `open`
requires the downloaded full Chromium browser, a running `npm run dev` watcher,
and its `.output/chrome-mv3-dev/` output. It loads that development build
headlessly and creates a private profile, generated CLI configuration, and output under `.local/browser/`. `login`
opens a visible window on genuine Stuudium using that same profile; `close`
stops only this session. Set `TUMEVADE_BROWSER_BUILD=production` when opening to
load `.output/chrome-mv3/` from a prior `npm run build` instead; the development
server is then unnecessary. Other arguments are forwarded to the CLI. These
calls do not start a watcher or rebuild the extension. Commands on a signed-in
session can access or change real school data; use inspection and non-mutating interactions only.

### `npm run test:browser`

Requires a production `npm run build` output and the browser download,
independently of the interactive development default. Runs a deterministic headless
smoke check using a temporary profile and fictional intercepted pages. Tests
the actual extension settings and content injection, auth/origin exclusions,
and profile persistence across restarts. Saves screenshots and a JSON report
under `.local/browser/smoke-results/` and removes its temporary profile even
on failure. It does not access live Stuudium or the persistent login profile.

## Setup lifecycle

### `npm run postinstall`

Runs automatically after `npm ci` and normal dependency installation. It:

1. Builds the theme outputs.
2. Runs `wxt prepare` to generate WXT types and development metadata.

You normally do not run this command directly.

## Brand commands

The three canonical 1024 x 1024 PNG masters are:

- `assets/brand/tumevaade-dark.png`;
- `assets/brand/tumevaade-light.png`;
- `assets/brand/tumevaade-mark.png`.

Replace the appropriate master files instead of editing smaller platform images
directly. The transparent mark must retain an alpha channel.

### `npm run build:brand`

Validates the three master images, then deterministically writes:

- `public/icons/icon-{16,32,48,128}.png`, resized from the dark master for the
  extension manifest, toolbar, and shared settings header;
- `apps/android/app/src/main/res/drawable-nodpi/ic_app_foreground.png`, made by
  centering the transparent mark at 700 x 700 on a transparent 1024 x 1024
  adaptive-icon foreground canvas.

The light master is used directly by documentation rather than producing a
smaller platform image, but the command still validates it as part of the
canonical brand set. After changing a master, run this command before reviewing
or committing the generated platform images.

The extension `dev` and `build` commands and the Android mobile-web build invoke
the brand build automatically. To refresh complete consumable artifacts, use
`npm run build` for the unpacked extension and `npm run build:android:debug` for
the debug APK. Running `npm run build:brand` by itself updates the tracked image
sources but does not rebuild an existing `.output/chrome-mv3/` production
extension.

### `npm run check:brand`

Generates the expected platform images in memory and compares their bytes with
the tracked outputs without writing files. A failure identifies the missing or
stale image and tells you to run `npm run build:brand`.

## Theme commands

The canonical source is `src/theme/modules/*.css`.

### `npm run build:theme`

Validates palette/catalog consistency, parses the canonical modules in filename order, and writes
`src/generated/theme.css`, the ignored, activation-gated stylesheet used by the
extension and mobile asset builds.

Run it after changing a canonical theme module unless `npm run dev` is already
watching those files.

The build also writes `src/generated/critical.css`, deriving startup color scheme,
canvas and secondary text colors from the same palette tokens. Theme metadata
lives in `src/shared/themes.ts`; no separate startup color list is maintained.

### `npm run watch:theme`

Watches the canonical theme modules and theme catalog, then reruns the theme build after a change.
It stays active until stopped with `Control+C`.

This command does not perform an initial build. Use `npm run build:theme` first
when the outputs might be missing or stale. `npm run dev` already combines that
initial build with this watcher.

### `npm run check:theme`

Rebuilds the expected theme content in memory and compares it with
`src/generated/theme.css` and `src/generated/critical.css`. It does not write files. A failure means a
generated stylesheet is missing or stale and should be regenerated with
`npm run build:theme`.

## Chromium extension commands

### `npm run dev`

Builds the brand assets and theme, then runs two long-lived processes together:

- the theme watcher;
- WXT's Chrome development builder.

It writes the unpacked development extension to:

```text
.output/chrome-mv3-dev/
```

Keep the command running while editing and stop it with `Control+C`. This folder
is separate from the production build. Reloading a browser extension installed
from `.output/chrome-mv3/` will not pick up development output.

### `npm run build`

Regenerates brand assets and theme outputs, then creates the unpacked Chrome
Manifest V3 production extension with WXT at:

```text
.output/chrome-mv3/
```

This is a one-time build, not a watcher.

### `npm run validate:build`

Validates the existing `.output/chrome-mv3/` build. It checks the Manifest V3
shape, version, narrow permissions and host access, entrypoints, icons, options
startup gate, theme content, activation gating, and absence of development or
sensitive files.

It does not create the production build. Run `npm run build` first, or use
`npm run validate`, which runs both in the correct order.

### `npm run package`

Builds the production extension, asks WXT to create its Chrome ZIP, and verifies
that the archive contains exactly the production-build files with no unsafe,
source, documentation, dependency, environment, or source-map entries.

The uploadable artifact is:

```text
.output/tumevaade-<version>-chrome.zip
```

The version comes from `package.json`. Packaging does not publish or upload the
extension.

### Update the project version

`npm run release:bump -- <version> [all|extension|android]` updates the central
`release/version.properties` and npm version mirrors, records the platform
selection in `release/prepared.json`, and provides a version-specific notes file
under `release/notes/`. The default target is `all`. Selecting Android also
increments its version code. The resulting change can be reviewed and committed
before publication through the [T3 action](RELEASE_AUTOMATION_PLAN.md).

`npm run version:check` detects invalid versions or stale npm mirrors without
writing files. `npm run version:sync` repairs npm mirrors after a manual edit to
the central file. Extension and mobile builds check versions automatically.

`npm run release:android:metadata -- <signed.apk>` verifies the APK package,
version and signature using Android SDK tools and prepares the APK, checksum,
and candidate updater manifest in `.output/release/android/`. It does not
change `release/android.json`. See
[Android releases](MOBILE_DEVELOPMENT.md#15-automated-android-releases) for the
automated workflow and signing configuration.

## Android web-asset commands

Android bundles generated web assets under the ignored directory
`apps/android/app/src/main/assets/mobile/`. Never edit that directory directly.

### `npm run build:mobile:web`

Builds brand assets and theme CSS, then recreates Android's bundled bootstrap,
critical and complete theme CSS, platform CSS, settings-menu CSS, settings page, shared
configuration, and SHA-256 asset manifest.

Run it after changing shared TypeScript, settings UI, supported sites, themes,
preferences, or CSS that Android consumes.

### `npm run check:mobile:web`

Checks the generated theme CSS, generates the expected Android web assets in a
temporary directory, and compares their filenames and bytes with the existing
bundled assets. It does not update the bundled directory.

Use `npm run build:mobile:web` if the assets are missing or stale.

### `npm run validate:mobile:web`

Validates the existing bundled assets and their hashes. It requires the assets
to have been built already. Among other boundaries, it rejects source maps,
TypeScript files, development startup code, localhost or remote settings
scripts, non-exact HTTPS origins, and WebExtension API dependencies in the
mobile bootstrap.

This command checks safety and structure; `npm run check:mobile:web` separately
checks reproducibility and freshness.

## Android app commands

The Android commands use the repository's Gradle Wrapper. The helper locates
Android Studio's Java runtime and the Android SDK through the standard macOS
locations or `JAVA_HOME`, `ANDROID_SDK_ROOT`, and `ANDROID_HOME`.

### `npm run build:android:debug`

Rebuilds the mobile web assets and assembles a debug APK:

```text
apps/android/app/build/outputs/apk/debug/app-debug.apk
```

The APK uses a local debug signature and the application ID
`io.github.rixerpixer007.stuudium.debug`, and appears as
**Tumevaade [DEBUG]** so it can be installed beside the release app. It is
for development only.

### `npm run test:android`

Rebuilds the mobile web assets and runs the Kotlin debug unit tests through the
Gradle `:app:testDebugUnitTest` task. It does not run Android lint or assemble
an APK.

### `npm run validate:android`

Rebuilds and validates the mobile web assets, then runs Android lint, Kotlin
debug unit tests, and debug APK assembly. The Gradle tasks are:

```text
:app:lintDebug :app:testDebugUnitTest :app:assembleDebug
```

This is the main automated check for Kotlin, Android resources, the Android
manifest, Gradle configuration, or other Android app changes. It does not build
a release-signed APK or replace physical-device testing.

### `npm run build:android:release`

Builds the signed release APK through the maintainer-facing signing wrapper. It
expects the permanent keystore outside the repository, uses the standard
keystore path and alias unless overridden, and prompts without echoing when the
keystore password is not already provided.

Optional configuration variables are:

- `SINU_STUUDIUM_KEYSTORE_PATH`;
- `SINU_STUUDIUM_KEY_ALIAS`;
- `SINU_STUUDIUM_KEYSTORE_PASSWORD`;
- `SINU_STUUDIUM_KEY_PASSWORD`.

Do not put passwords in shell history, committed files, issues, or logs. The
result is:

```text
apps/android/app/build/outputs/apk/release/app-release.apk
```

See [MOBILE_DEVELOPMENT.md](MOBILE_DEVELOPMENT.md) for keystore policy, device
installation, and release verification.

### `npm run build:android:release:configured`

Rebuilds and validates the mobile web assets, then invokes the Gradle
`:app:assembleRelease` task. This lower-level command expects every required
signing variable to be configured already and fails when the signing setup is
incomplete.

Use `npm run build:android:release` for the normal interactive maintainer
workflow. The configured variant exists so the wrapper and controlled
automation can invoke the final build without another prompt.

## Formatting, linting, types, and tests

### `npm run format`

Runs Prettier in write mode across the repository. It changes supported files
to match the project's formatting rules.

### `npm run format:check`

Checks Prettier formatting without changing files.

### `npm run lint`

Runs ESLint across the repository and allows no warnings.

### `npm run typecheck`

Runs the TypeScript compiler with `--noEmit`, so it reports type errors without
creating build output.

### `npm test` or `npm run test`

Runs the complete Vitest suite once.

### `npm run test:settings-menu`

Runs only `tests/settings-menu.test.ts`. Use it for quick feedback while
changing the injected settings-menu feature; run the broader checks before
handoff when the change affects more than that isolated behavior.

### `npm run test:watch`

Starts Vitest in watch mode and reruns affected tests as files change. It stays
active until stopped with `Control+C`.

## Combined validation

### `npm run validate`

Runs generated brand/theme/mobile freshness checks, mobile asset validation,
formatting, linting, type checking, all unit tests, a production extension build,
and production build validation. `package.json` owns the exact sequence.

This command may create or replace `.output/chrome-mv3/` through its production
build step. It does not run Android lint or Kotlin tests, assemble an APK,
create the Chrome ZIP, build a signed Android release, or perform browser/device
testing.

Choose the minimum checks from [VERIFICATION.md](VERIFICATION.md). Those tiers
are authoritative; this document defines the commands, not a second check matrix.
