# Install-time dependency admission

This policy only governs Yarn installation. It does not enable LavaMoat
runtime compartments or change any default production bundler or build command.

- Keep `enableScripts: false`. Only versions that are explicitly approved in
  `install-scripts.json` and marked `built: true` in the root manifest may run
  dependency lifecycle hooks. The policy ties the decision to the locked
  locator, checksum, lifecycle commands and implicit native build behavior.
- Keep ordinary fallback installers disabled where the locked host package
  already supplies the binary. A checksum-less package with a permitted hook
  must have a reviewed archive digest and a closed set of published file
  hashes. Do not approve a hash from an unexplained CI failure.
- Use the [reviewed prepacked artifacts](vendor/README.md) in place of the four
  previous Git dependencies. This prevents Yarn from running external project
  preparation before the packed checksum is checked. Do not reintroduce remote
  Git resolution for these dependencies.
- Document why each lifecycle script is needed or denied. Review package
  source, version, new code executed by the hook, and the lockfile together.
  `yarn supply-chain inventory` is an inventory, not an approval tool.
- For emergency release-age exceptions, prefer `package@version` over a
  package-wide exception. Resolutions updated without a new lockfile descriptor
  are still checked.

Verify after a clean `yarn install --immutable` with
`yarn lavamoat:supply-chain:check`, `yarn lavamoat:supply-chain:binaries`,
and `yarn lavamoat:supply-chain:test`. The standalone EAS CLI project keeps
its own policy and does not run the app workspace's post-install setup.

### Optional build-tool and checksum-less platform packages

`platform-binaries.json` covers the exact optional npm distributions from the
locked esbuild, Sentry CLI, SWC, and Rspack binding wrappers **plus every other
checksum-less `@npm:` package in `yarn.lock`** (unless already pinned by
`fileHashes` + `archiveSha512` in `install-scripts.json`). The tree hashes were
generated from npm registry tarballs after checking each tarball against its
published `dist.integrity`, not from an installed dependency snapshot. To review
an update, get the exact tarball from that version's npm registry metadata,
verify its published integrity, extract the npm package in an empty directory
without running lifecycle scripts, and use `platformBinaryDigest` from
`development/lavamoat/supply-chain.cjs` on the extracted package directory.
The digest covers the sorted relative file paths and SHA-256 content hashes.

### Bluetooth HCI archive provenance

The [2.2.5 npm tarball](https://registry.npmjs.org/@stoprocent/bluetooth-hci-socket/-/bluetooth-hci-socket-2.2.5.tgz)
has published integrity
`sha512-uP/Hflt7zRKt9W5WgMyRn4I5V3Z/PjTc28qCya6A3N99Sc1vqrQn4XRx1oYc5L/Qk7d4SRHNF0J2jWvOSVq6bw==`.
The 35 files in the tarball match the root policy. Installing that exact
version with Yarn 4.18.1, `compressionLevel: mixed`, scripts disabled and a
fresh cache with the mirror disabled produces the ZIP SHA-512 recorded in
`install-scripts.json`. The archive is a Yarn ZIP, not the npm tarball.
The Desktop release app has its own lockfile and its own 2.2.6 approval.

The check also covers the published JS wrappers and uses Node resolution
without loading them to confirm that their executable or native binding comes
from a verified location. Wrapper-local fallback files and custom paths
(`ESBUILD_BINARY_PATH`, `SENTRY_BINARY_PATH`, `SWC_BINARY_PATH`,
`NAPI_RS_NATIVE_LIBRARY_PATH`, and forced WASI) are not covered by the npm
approvals and are rejected at install time.
Privileged release, daily-build, and cache-refresh jobs use
`install-dependencies` in `strict` mode (clean checkout, no restored installed
tree) backed by offline LavaMoat platform-binary verification. `Cache Refresh`
on `x` and `validate-lavamoat-supply-chain` additionally run
`yarn install --immutable --check-cache` against remote registries, and `Cache
Refresh` publishes a clean, verified Linux SquashFS snapshot that unprivileged
read-only PR check workflows (`01-lint`, `02-unittest`, and
`Startup Graph Budget Check`) may opt into via `mode: snapshot`.

### Reproduce the published hashes

`platform-binaries-integrity.json` records the npm `dist.integrity` for each
wrapper and platform locator. From the repo, run
`python3 development/lavamoat/verify-platform-provenance.py` to recompute
the recorded hashes against official npm tarballs without executing any package
code. The audit downloads all reviewed variants, not just this host's packages.

The [Desktop Bluetooth HCI 2.2.6 tarball](https://registry.npmjs.org/@stoprocent/bluetooth-hci-socket/-/bluetooth-hci-socket-2.2.6.tgz)
is pinned separately in `apps/desktop/app/lavamoat/supply-chain/install-scripts.json`.
To reproduce the Yarn ZIP, use a fresh Linux x64 project with
`@stoprocent/bluetooth-hci-socket: "2.2.6"` as an exact dependency,
`packageManager: "yarn@4.18.1"`, and these settings:

```yaml
enableScripts: false
enableGlobalCache: false
enableMirror: false
compressionLevel: mixed
```

Run `yarn install --mode=skip-build` there. Pass its freshly downloaded
`.yarn/cache/@stoprocent-bluetooth-hci-socket-npm-2.2.6-*-10.zip` to the audit
with `--desktop-zip`. This verifies the ZIP SHA-512 and compares its 35 files
with the npm tarball and the Desktop file allowlist.
