import assert from 'node:assert/strict';
import test from 'node:test';

import {
  computeRebaseFallbackStats,
  evaluateAmplification,
} from './check-bloat.mjs';

test('computeRebaseFallbackStats preserves exact net delta across rebased snapshots', () => {
  const origStats = {
    entries: [
      { file: 'packages/kit/src/a.ts', added: 100, deleted: 20, net: 80 },
      { file: 'packages/kit/src/reverted.ts', added: 40, deleted: 5, net: 35 },
    ],
    untrackedFiles: [],
  };
  const currentStats = {
    entries: [
      { file: 'packages/kit/src/a.ts', added: 290, deleted: 20, net: 270 },
      { file: 'packages/kit/src/new.ts', added: 50, deleted: 0, net: 50 },
    ],
    untrackedFiles: [],
  };

  const fallback = computeRebaseFallbackStats(origStats, currentStats);
  // a.ts: +190/-0 (net +190), new.ts: +50/-0 (net +50), reverted.ts: +5/-40 (net -35)
  assert.equal(fallback.added, 245);
  assert.equal(fallback.deleted, 40);
  assert.equal(fallback.net, 205);
  assert.equal(fallback.fileCount, 3);
  assert.equal(fallback.hotspots[0].file, 'packages/kit/src/a.ts');
  assert.equal(fallback.hotspots[0].net, 190);
});

test('evaluateAmplification avoids false zero-baseline trigger on deletion-heavy refactor PRs', () => {
  // PR #14911-like refactor: pre-review diff deleted more lines than it added (origNet <= 0),
  // followed by +219/-36 (net +183) follow-up additions.
  const deletionHeavy = evaluateAmplification({
    origNet: -500,
    origAdded: 400,
    origDeleted: 900,
    fixAdded: 219,
    fixDeleted: 36,
    fixNet: 183,
  });
  assert.equal(deletionHeavy.origNet, 0);
  assert.equal(deletionHeavy.baselineScale, 900);
  assert.equal(deletionHeavy.amplificationRatio, 0.203);
  assert.equal(deletionHeavy.triggered, false);

  // True zero-baseline PR (0 original target-code lines) still triggers when growth is large and low-deletion.
  const trueZero = evaluateAmplification({
    origNet: 0,
    origAdded: 0,
    origDeleted: 0,
    fixAdded: 200,
    fixDeleted: 10,
    fixNet: 190,
  });
  assert.equal(trueZero.amplificationRatio, null);
  assert.equal(trueZero.triggered, true);
});
