const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');

const {
  areVersionsDifferent,
  normalizeVersion,
} = require('./package-versions');

test('normalizes file: archive specifiers relative to each workspace manifest', () => {
  const rootDir = path.resolve('/repo');
  const rootPkg = path.join(rootDir, 'package.json');
  const mobilePkg = path.join(rootDir, 'apps', 'mobile', 'package.json');

  assert.equal(
    normalizeVersion(
      'file:lavamoat/supply-chain/vendor/reown-appkit-ethers5-react-native.tgz',
      rootPkg,
      rootDir,
    ),
    'file:lavamoat/supply-chain/vendor/reown-appkit-ethers5-react-native.tgz',
  );
  assert.equal(
    normalizeVersion(
      'file:../../lavamoat/supply-chain/vendor/reown-appkit-ethers5-react-native.tgz',
      mobilePkg,
      rootDir,
    ),
    'file:lavamoat/supply-chain/vendor/reown-appkit-ethers5-react-native.tgz',
  );

  assert.equal(
    areVersionsDifferent(
      [
        {
          version:
            'file:lavamoat/supply-chain/vendor/reown-appkit-ethers5-react-native.tgz',
          file: rootPkg,
        },
        {
          version:
            'file:../../lavamoat/supply-chain/vendor/reown-appkit-ethers5-react-native.tgz',
          file: mobilePkg,
        },
      ],
      rootDir,
    ),
    false,
  );
});

test('flags file: specifiers that resolve to different archives', () => {
  const rootDir = path.resolve('/repo');
  const rootPkg = path.join(rootDir, 'package.json');
  const mobilePkg = path.join(rootDir, 'apps', 'mobile', 'package.json');

  assert.equal(
    areVersionsDifferent(
      [
        {
          version:
            'file:lavamoat/supply-chain/vendor/reown-appkit-ethers5-react-native.tgz',
          file: rootPkg,
        },
        {
          version: 'file:../../lavamoat/supply-chain/vendor/avsc.tgz',
          file: mobilePkg,
        },
      ],
      rootDir,
    ),
    true,
  );
});
