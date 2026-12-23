import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import * as policy from '../stateMachine.generated.ts';

const dir = process.argv[2];
const oracle = JSON.parse(readFileSync(join(dir, 'oracle.json'), 'utf8'));
const quote = (value) => `"${value}"`;
const set = (items) => `{${items.map(quote).join(', ')}}`;
const checks = [`UpdateStatuses = ${set(oracle.states)}`];

assert.deepEqual(Object.values(policy.EAppUpdateStatus), oracle.states);
for (const [key, [label, states]] of oracle.groups) {
  assert.deepEqual(policy[`APP_UPDATE_${key}_STATUSES`], new Set(states));
  checks.push(`${label} = ${set(states)}`);
}

for (const { from, timeout, cancel, unverified, verified } of oracle.rows) {
  const s = quote(from);
  assert.equal(policy.APP_UPDATE_TIMEOUT[from] ?? null, timeout);
  assert.equal(policy.APP_UPDATE_CANCEL[from] ?? null, cancel);
  checks.push(`TimeoutTarget(${s}) = ${quote(timeout ?? 'invalid')}`);
  checks.push(`CancelTarget(${s}) = ${quote(cancel ?? 'invalid')}`);
  checks.push(`Targets(${s}) = ${set(verified)}`);
  for (const to of oracle.states) {
    assert.equal(
      policy.isLegalAppUpdateTransition(from, to),
      verified.includes(to),
    );
    for (const fact of [false, true]) {
      const allowed = (fact ? verified : unverified).includes(to);
      assert.equal(
        policy.canCommitAppUpdate(from, to, fact),
        allowed,
        [from, to, fact].join(' '),
      );
      checks.push(
        `Commit(${[s, quote(to), fact ? 'TRUE' : 'FALSE'].join(
          ', ',
        )}) = ${quote(allowed ? to : 'invalid')}`,
      );
    }
  }
}

for (const [used, allowed] of oracle.retry.entries()) {
  assert.equal(policy.canRetryAppUpdate(used), allowed);
  checks.push(`CanRetry(${used}) = ${allowed ? 'TRUE' : 'FALSE'}`);
}

// TLC evaluates the actual generated operators against Lean's answers in a
// one-state model, independently of which transitions the concurrent model visits.
writeFileSync(
  join(dir, 'PolicyParity.tla'),
  [
    '---- MODULE PolicyParity ----',
    'EXTENDS UpdatePolicy',
    'VARIABLE dummy',
    'Init == dummy = 0',
    'Next == UNCHANGED dummy',
    'Parity ==',
    ...checks.map((check) => `  /\\ ${check}`),
    '====',
  ].join('\n'),
);
writeFileSync(
  join(dir, 'PolicyParity.cfg'),
  'INIT Init\nNEXT Next\nINVARIANT Parity\n',
);
