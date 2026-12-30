// The published CLI caps each TLC trace file at 4 MiB. Only partition the
// protocol's starting states. Keep the full graph and all command domains.
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { verifyBindings } from '@onekeyfe/tla-decision-codegen/lib/bindings.js';
import {
  evaluate,
  flowModel,
  replayModel,
} from '@onekeyfe/tla-decision-codegen/lib/export.js';
import {
  verifyBoundaries,
  writeReview,
} from '@onekeyfe/tla-decision-codegen/lib/inspect.js';
import { render } from '@onekeyfe/tla-decision-codegen/lib/render.js';
import {
  domainLimit,
  readTable,
} from '@onekeyfe/tla-decision-codegen/lib/table.js';
import { allTargets } from '@onekeyfe/tla-decision-codegen/lib/targets.js';
import { verify } from '@onekeyfe/tla-decision-codegen/lib/verify.js';

import { extractHostMap } from './extract-host-map.mjs';

const [, , tmp, report] = process.argv;
const here = fileURLToPath(new URL('.', import.meta.url));
const name = 'UpdatePolicyDecisions';
const input = join(here, 'UpdatePolicy.tla');
const pkg = 'generated.decisions';
const evidence = {};
const policy = evaluate(input, 'UpdatePolicy', tmp, evidence);
assert(evidence.boundaries, 'Missing CommandBoundaries');
const json = readFileSync(join(tmp, `${name}.json`), 'utf8');
const data = readTable(json, policy);
const { entries } = verifyBindings(
  data,
  join(report, 'bindings.jsonl'),
  undefined,
  true,
);
const required = readFileSync(join(here, 'required-entries.txt'), 'utf8')
  .trim()
  .split(/\r?\n/);
for (const entry of required) {
  assert(entries.includes(entry), `Lost command binding: ${entry}`);
}
const flow = flowModel(input, 'UpdatePolicy', tmp, true);
verifyBoundaries(flow, evidence.boundaries);

// policy.sh already compared the generated TypeScript in tmp with the App source.
const graph = { ...data };
delete graph.rules;
const native = render(name, pkg, graph, json, ['swift', 'kotlin']);
for (const [file, source] of Object.entries(native)) {
  writeFileSync(join(tmp, file), source);
}

// Match the CLI's step bound using the entire transition table.
const active = policy.rows.filter(
  ([s, , next, a]) => s !== next || a !== 'None',
);
const limit = Math.min(domainLimit, Math.max(6, active.length + 1));
const count = Math.min(5, policy.initialStates.length);
const traces = [];
for (let i = 0; i < count; i += 1) {
  const states = policy.initialStates.filter((_, index) => index % count === i);
  const dir = join(tmp, `batch-${i}`);
  mkdirSync(dir);
  copyFileSync(input, join(dir, 'UpdatePolicy.tla'));
  const file = join(dir, 'Batch.tla');
  writeFileSync(
    file,
    `---- MODULE Batch ----
P == INSTANCE UpdatePolicy
InitialStates == {${states.map((s) => JSON.stringify(s)).join(',')}}
Events == P!Events
Effects == P!Effects
Decide(s,e) == P!Decide(s,e)
Resume(a) == P!Resume(a)
Outcomes(a) == P!Outcomes(a)
====`,
  );
  const batch = replayModel(file, 'Batch', dir, limit);
  console.log('TLC replay batch', i + 1, states, batch.length);
  traces.push(...batch);
}

// verify asserts the full initial state × command product and every fault cut.
verify(tmp, name, pkg, policy, traces, flow, limit, allTargets);
const hostMap = extractHostMap({
  policyName: 'UpdatePolicy',
  tlaPath: input,
  bindingsPath: join(report, 'bindings.jsonl'),
});
writeReview(
  input,
  'UpdatePolicy',
  tmp,
  { policy, evidence },
  flow,
  allTargets,
  report,
  process.env.UPDATE_POLICY_BASELINE || undefined,
  hostMap,
);
console.log('UpdatePolicy replay passed for TypeScript, Swift and Kotlin');
