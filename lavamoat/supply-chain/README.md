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
- Review Git dependencies against the immutable commit and the locked packed
  checksum. The existing reviewed branch descriptor is accepted only with its
  specific locked locator and checksum, not as permission for future versions.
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

### Optional build-tool platform packages

`platform-binaries.json` covers the exact optional npm distributions from the
locked esbuild, Sentry CLI and SWC wrappers. The tree hashes were generated from
npm registry tarballs after checking each tarball against its published
`dist.integrity`, not from an installed dependency snapshot. To review an
update, get the exact tarball from that version's npm registry metadata, verify
its published integrity, extract the npm package in an empty directory without
running lifecycle scripts, and use `platformBinaryDigest` from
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
