const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const YAML = require('yaml');

function workflow(name) {
  const file = path.join(__dirname, '../workflows', `${name}.yml`);
  return YAML.parse(fs.readFileSync(file, 'utf8'));
}

const fontWorkflow = './.github/workflows/private-fonts.yml';
const artifact = `\${{ needs.private-fonts.outputs.artifact }}`;

for (const [name, children] of Object.entries({
  'release-app-bundles': [
    'desktop-bundle',
    'native-bundle-ios',
    'native-bundle-android',
    'web-bundle',
  ],
  'release-desktop-all': ['renderer'],
})) {
  test(`${name} shares one encrypted artifact without forwarding the font token`, () => {
    const { jobs } = workflow(name);
    const fetches = Object.values(jobs).filter(
      (job) => job.uses === fontWorkflow,
    );
    assert.deepEqual(fetches, [jobs['private-fonts']]);
    for (const id of children) {
      const job = jobs[id];
      assert.ok(job.needs.includes('private-fonts'), id);
      assert.equal(job.with.private_fonts_artifact, artifact, id);
      assert.equal(job.secrets.PRIVATE_FONTS_TOKEN, undefined, id);
      assert.equal(
        job.secrets.PRIVATE_FONTS_ARTIFACT_KEY,
        `\${{ secrets.PRIVATE_FONTS_ARTIFACT_KEY }}`,
        id,
      );
    }
  });
}

for (const [name, consumers] of Object.entries({
  'release-desktop-bundle': ['release-desktop-bundle'],
  'release-native-bundle': ['release-native-bundle'],
  'release-web': ['test-web', 'build-production'],
  'build-desktop-renderer': ['build-renderer'],
})) {
  test(`${name} supports both caller-supplied and standalone font artifacts`, () => {
    const { on, jobs } = workflow(name);
    assert.equal(on.workflow_call.inputs.private_fonts_artifact.default, '');
    assert.equal(
      on.workflow_dispatch?.inputs?.private_fonts_artifact,
      undefined,
    );
    const fetch = jobs['private-fonts'];
    assert.equal(fetch.uses, fontWorkflow);
    assert.equal(
      fetch.secrets.PRIVATE_FONTS_TOKEN,
      `\${{ secrets.PRIVATE_FONTS_TOKEN }}`,
    );
    assert.ok(fetch.if.includes('!inputs.private_fonts_artifact'));
    for (const id of consumers) {
      const job = jobs[id];
      assert.ok(job.needs.includes('private-fonts'));
      assert.ok(job.if.includes('!cancelled()'));
      assert.ok(job.if.includes("needs.private-fonts.result == 'success'"));
      assert.ok(
        job.if.includes(
          "needs.private-fonts.result == 'skipped' && inputs.private_fonts_artifact != ''",
        ),
      );
      assert.equal(
        job.env.PRIVATE_FONTS_ARTIFACT,
        `\${{ inputs.private_fonts_artifact || needs.private-fonts.outputs.artifact }}`,
      );
      const restore = job.steps.find(
        (step) => step.name === 'Restore private fonts',
      );
      assert.equal(restore.with.name, `\${{ env.PRIVATE_FONTS_ARTIFACT }}`);
      assert.equal(restore.with['run-id'], undefined);
      assert.equal(restore.with['github-token'], undefined);
    }
  });
}
