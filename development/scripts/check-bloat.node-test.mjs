import assert from 'node:assert/strict';
import test from 'node:test';

import { evaluateAmplification } from './check-bloat.mjs';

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
