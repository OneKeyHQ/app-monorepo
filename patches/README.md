# How to patch a package

- First remove the `resolutions` field from package.json
- Then run `npx patch-package package-name` (note: must use npx instead of yarn) to generate the patch normally
- Finally revert the removal of `resolutions` field

## `@onekeyfe/*` packages

Patches to `@onekeyfe/*` packages (including npm aliases of them) may only change `.js`/`.jsx`/`.ts`/`.tsx` files. `yarn lint:onekeyfe-patches` enforces this.

For native code (Objective-C, Swift, Java, Kotlin, C/C++) and native build files:

- **Debugging:** edit the files directly in `node_modules`, then rebuild the native shell with `yarn workspace @onekeyhq/mobile dev-shell --platform <android|ios> --shell local`. The default `--shell auto` does not notice edits inside `node_modules` and reuses a cached shell.
- **Submitting:** open a PR in [OneKeyHQ/app-modules](https://github.com/OneKeyHQ/app-modules), publish a new release, then upgrade the dependency here. Do not commit the native change as a patch.
- **Undoing without upgrading:** delete `apps/mobile/out-dir-bundle/dev-shell/local-cache/<platform>`, otherwise `--shell auto` keeps installing the local debug build.

## Supply-chain CI platforms

`validate-lavamoat-supply-chain` checks **host dependency installation**, not
Web/iOS/Android application behavior. Its full matrix is Linux x64, Linux ARM64,
macOS and Windows; it also verifies Electron runtime dependencies on those hosts.

For PRs, `.github/scripts/ci-patch-platforms.py` inspects the files targeted inside
each changed root patch in both the base and head revisions. Reviewed application
packages with only JS/TS source or declaration targets use Linux x64 alone. This
retains immutable installation with archive verification, patch application,
install-policy tests, supply-chain admission, binary checks and Git provenance.
Existing lint, unit tests and application build checks still run separately.

Native code, package metadata, install/build tooling, unknown packages or targets,
and unreadable patches retain the full matrix. JS suffixes alone are insufficient:
`@electron/rebuild` and install-policy tooling also use JavaScript. Application
packages eligible for Linux-only checks are explicitly listed in the script; add
new entries only after reviewing their install/build entry points. A patch with
mixed native and JS targets remains on the full matrix, including native targets
removed by a patch edit. Desktop workspace patches also retain the full matrix.

Scheduled and manual runs always verify all four hosts. Mobile native code needs
its corresponding iOS/Android build checks; the desktop host matrix does not
replace those checks.
