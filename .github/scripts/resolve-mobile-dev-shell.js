/* eslint-disable onekey/no-raw-error */

const fs = require('node:fs');

const {
  resolveExactMobileDevShell,
} = require('../../apps/mobile/scripts/mobile-dev-shell-resource');
const {
  getPlatformArtifact,
  getShellCompatibility,
} = require('../../apps/mobile/scripts/native-dev-shell');

async function resolveForCI({
  platform,
  expectedTag,
  compatibilityJson,
  computeCompatibility = getShellCompatibility,
  lookup = resolveExactMobileDevShell,
}) {
  const artifact = getPlatformArtifact(platform);
  if (compatibilityJson && !expectedTag) {
    throw new Error('A pre-resolved shell requires an expected exact tag.');
  }
  const compatibility = compatibilityJson
    ? JSON.parse(compatibilityJson)
    : computeCompatibility({ platform });
  if (
    compatibility?.platform !== platform ||
    compatibility.architecture !== artifact.architecture ||
    compatibility.resourcePlatform !== artifact.resourcePlatform ||
    compatibility.artifactFile !== artifact.artifactFile ||
    !compatibility.exactTag?.endsWith(
      `-${artifact.resourcePlatform}-${artifact.architecture}-${compatibility.shellInputKey}`,
    ) ||
    (expectedTag && compatibility.exactTag !== expectedTag)
  ) {
    throw new Error(
      `Shell compatibility does not match ${platform} and its expected tag.`,
    );
  }
  const result = await lookup({ compatibility });
  if (
    typeof result?.exists !== 'boolean' ||
    result.tag !== compatibility.exactTag
  ) {
    throw new Error('Invalid exact shell lookup result.');
  }
  return { ...result, compatibility };
}

async function main() {
  const { GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env;
  const platform = process.argv[2];
  const { compatibility, exists, ociDigest, tag } = await resolveForCI({
    platform,
    expectedTag: process.env.EXPECTED_SHELL_TAG,
    compatibilityJson: process.env.SHELL_COMPATIBILITY,
  });
  const reference = `ghcr.io/onekeyhq/mobile-dev-shell:${tag}`;
  console.log(`${reference} ${exists ? 'already exists' : 'is missing'}`);
  fs.appendFileSync(
    GITHUB_OUTPUT,
    `exists=${exists}\nrun=${!exists}\ntag=${tag}\ncompatibility=${JSON.stringify(compatibility)}\n`,
  );
  if (GITHUB_STEP_SUMMARY) {
    const exactReference = ociDigest ? `${reference}@${ociDigest}` : reference;
    fs.appendFileSync(
      GITHUB_STEP_SUMMARY,
      `### ${platform} dev shell\n\n- Exact OCI reference: \`${exactReference}\`\n- Already existed: \`${exists}\`\n\n`,
    );
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = { resolveForCI };
