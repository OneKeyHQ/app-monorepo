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
