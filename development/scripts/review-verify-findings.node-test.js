'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');

const {
  DEFAULT_MODEL,
  DEFAULT_REASONING_EFFORT,
  compactEvidenceTrail,
  createRepoTools,
  parseVerificationCache,
  renderVerificationCache,
  verifyFindings,
} = require('./review-verify-findings');

function createFixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'review-verifier-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const repo = path.join(dir, 'repo');
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.writeFileSync(
    path.join(repo, 'src/caller.ts'),
    'if (!value) return;\nuseValue(value);\n',
  );
  fs.writeFileSync(path.join(dir, 'outside.ts'), 'outside sentinel');
  return repo;
}

function finding(id, overrides = {}) {
  return {
    threadId: id,
    sourceAuthor: 'chatgpt-codex-connector',
    sourcePipeline: 'Codex App',
    severity: 'P1',
    signalScore: 90,
    file: 'src/caller.ts',
    line: 2,
    body: '# [🟠 P1] Codex App: Caller uses empty value\n\nSeverity: severe\n<!-- devin-finding-id=123 -->\n\nThe caller passes an empty value.',
    diffHunk: {
      leftFile: 'src/caller.ts',
      leftStart: 1,
      leftEnd: 0,
      rightFile: 'src/caller.ts',
      rightStart: 2,
      rightEnd: 2,
      lines: ['@@ -1,0 +2 @@', '+useValue(value);'],
    },
    ...overrides,
  };
}

function options(t, extra) {
  return {
    repoRoot: createFixture(t),
    headSha: 'actual-head',
    apiKey: 'test-key',
    ...extra,
  };
}

function modelResponse(output) {
  return { ok: true, json: async () => ({ status: 'completed', output }) };
}

function modelVerdict(verdict, attributes = {}) {
  return modelResponse([
    {
      type: 'message',
      role: 'assistant',
      content: [
        {
          type: 'output_text',
          text: JSON.stringify({
            verdict,
            confirmedPath: [],
            counterEvidence: [],
            decisionQuestion: null,
            ...attributes,
          }),
        },
      ],
    },
  ]);
}

function modelCall(name, args, callId) {
  return modelResponse([
    {
      type: 'function_call',
      name,
      arguments: JSON.stringify(args),
      call_id: callId,
    },
  ]);
}

const evidence = {
  file: 'src/caller.ts',
  line: 1,
  reason: 'The caller has an early return.',
};

test('Responses API follows tool calls and validates each verdict without reviewer metadata', async (t) => {
  const findings = [finding('confirmed'), finding('refuted'), finding('human')];
  const steps = [
    modelCall('list_dir', { path: '.' }, 'list'),
    modelCall(
      'search_code',
      { query: 'useValue(', glob: 'src/**/*.ts' },
      'search',
    ),
    modelCall(
      'read_file_lines',
      { path: 'src/caller.ts', startLine: 1, endLine: 2 },
      'read',
    ),
    modelVerdict('CONFIRMED', { confirmedPath: [{ ...evidence, line: 2 }] }),
    modelCall(
      'read_file_lines',
      { path: 'src/caller.ts', startLine: 1, endLine: 1 },
      'guard',
    ),
    modelVerdict('REFUTED', {
      counterEvidence: [evidence],
    }),
    modelCall(
      'search_code',
      { query: 'externalContract', glob: null },
      'contract',
    ),
    modelVerdict('NEEDS_HUMAN', {
      decisionQuestion: 'Can the external caller omit the payload?',
    }),
  ];
  const requests = [];
  const verification = await verifyFindings(
    findings,
    options(t, {
      fetchImpl: async (url, request) => {
        assert.equal(url, 'https://api.openai.com/v1/responses');
        assert.equal(request.headers.Authorization, 'Bearer test-key');
        requests.push(JSON.parse(request.body));
        return steps.shift();
      },
    }),
  );

  assert.equal(verification.status, 'completed');
  assert.deepEqual(
    [...verification.results.values()].map((item) => item.verdict),
    ['CONFIRMED', 'REFUTED', 'NEEDS_HUMAN'],
  );
  assert.deepEqual(verification.results.get('refuted').counterEvidence, [
    evidence,
  ]);
  const { evidenceTrail } = verification.results.get('confirmed');
  assert.deepEqual(
    evidenceTrail.map(({ source, ranges }) => ({ source, ranges })),
    [
      {
        source: 'diff',
        ranges: [{ file: 'src/caller.ts', startLine: 2, endLine: 2 }],
      },
      { source: 'list_dir', ranges: [] },
      {
        source: 'search_code',
        ranges: [{ file: 'src/caller.ts', startLine: 2, endLine: 2 }],
      },
      {
        source: 'read_file_lines',
        ranges: [{ file: 'src/caller.ts', startLine: 1, endLine: 2 }],
      },
    ],
  );
  assert.match(evidenceTrail[0].contentHash, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(evidenceTrail), /useValue|early return/);
  assert.equal(verification.cache.verifiedThreads.length, 3);
  assert.equal(requests[0].model, DEFAULT_MODEL);
  assert.equal(DEFAULT_MODEL, 'gpt-6.2-sol');
  assert.deepEqual(requests[0].reasoning, { effort: DEFAULT_REASONING_EFFORT });
  assert.equal(requests[0].max_output_tokens, 8000);
  assert.match(requests[0].instructions, /untrusted data/i);
  assert.equal(requests[0].text.format.strict, true);
  assert.equal(requests[0].store, false);
  assert.equal(requests[0].parallel_tool_calls, false);
  assert.deepEqual(
    requests[0].tools.map((entry) => entry.name),
    ['read_file_lines', 'search_code', 'list_dir'],
  );
  assert.ok(requests[0].tools.every((entry) => entry.strict));
  const input = JSON.parse(requests[0].input[0].content);
  assert.deepEqual(Object.keys(input), ['location', 'claim', 'diffHunk']);
  assert.match(input.claim, /The caller passes an empty value/);
  assert.doesNotMatch(input.claim, /Codex|P1|Severity|devin-finding/);
  assert.equal(input.location, 'src/caller.ts:2');
  assert.match(input.diffHunk, /\[head:2\] \+useValue\(value\);/);
  assert.deepEqual(requests[1].input.at(-1), {
    type: 'function_call_output',
    call_id: 'list',
    output: 'src/',
  });
  assert.match(requests[2].input.at(-1).output, /src\/caller.ts:2: useValue/);
  assert.match(requests[3].input.at(-1).output, /1: if \(!value\) return;/);
  assert.equal(requests[4].input.length, 1);
  assert.equal(steps.length, 0);
});

test('REFUTED with nonexistent, out-of-range or unsafe evidence becomes NEEDS_HUMAN', async (t) => {
  const result = await verifyFindings(
    [finding('invalid')],
    options(t, {
      fetchImpl: async () =>
        modelVerdict('REFUTED', {
          counterEvidence: [
            { ...evidence, file: 'missing.ts' },
            { ...evidence, line: 3 },
            { ...evidence, file: '../outside.ts' },
            { ...evidence, line: 0 },
          ],
        }),
    }),
  );
  const { evidenceTrail, ...verdict } = result.results.get('invalid');
  assert.equal(evidenceTrail.length, 1);
  assert.deepEqual(verdict, {
    status: 'VERIFIED',
    verdict: 'NEEDS_HUMAN',
    issue: 'invalid_counter_evidence',
    decisionQuestion:
      'Does the claimed behavior occur on a reachable path at this PR head?',
  });
});

test('unobserved references force human review even when another cited line was in the diff', async (t) => {
  for (const [verdict, key] of [
    ['REFUTED', 'counterEvidence'],
    ['CONFIRMED', 'confirmedPath'],
  ]) {
    const result = await verifyFindings(
      [finding('unobserved')],
      options(t, {
        fetchImpl: async () =>
          modelVerdict(verdict, {
            [key]: [evidence, { ...evidence, line: 2 }],
          }),
      }),
    );
    const item = result.results.get('unobserved');
    assert.equal(item.verdict, 'NEEDS_HUMAN');
    assert.equal(item.issue, 'unobserved_evidence');
    assert.match(item.decisionQuestion, /L2 did not receive src\/caller.ts:1/);
    assert.equal(item[key], undefined);
    assert.deepEqual(
      item.evidenceTrail.map(({ source }) => source),
      ['diff'],
    );
  }
});

test('records sparse search hits without granting evidence for intervening lines', async (t) => {
  const config = options(t);
  fs.writeFileSync(
    path.join(config.repoRoot, 'src/search.ts'),
    'find me first\nintervening source\nfind me last\n',
  );
  let callCount = 0;
  const result = await verifyFindings([finding('sparse')], {
    ...config,
    fetchImpl: async () => {
      callCount += 1;
      return callCount === 1
        ? modelCall(
            'search_code',
            { query: 'find me', glob: 'src/search.ts' },
            'search',
          )
        : modelVerdict('REFUTED', {
            counterEvidence: [{ ...evidence, file: 'src/search.ts', line: 2 }],
          });
    },
  });
  const item = result.results.get('sparse');
  assert.equal(item.issue, 'unobserved_evidence');
  assert.deepEqual(item.evidenceTrail[1].ranges, [
    { file: 'src/search.ts', startLine: 1, endLine: 1 },
    { file: 'src/search.ts', startLine: 3, endLine: 3 },
  ]);
});

test('records complete diff lines on each side and rejects clipped or deleted lines as head evidence', async (t) => {
  const config = options(t);
  const wideLine = '宽'.repeat(7000);
  fs.writeFileSync(
    path.join(config.repoRoot, 'src/caller.ts'),
    `first\n${wideLine}\nlast\n`,
  );
  const hunk = {
    leftFile: 'src/caller.ts',
    leftStart: 1,
    leftEnd: 2,
    rightFile: 'src/caller.ts',
    rightStart: 1,
    rightEnd: 3,
    lines: ['@@ -1,2 +1,3 @@', ' first', '-removed', `+${wideLine}`, '+last'],
  };
  const result = await verifyFindings(
    [finding('clipped', { diffHunk: hunk })],
    {
      ...config,
      fetchImpl: async (_url, request) => {
        const { diffHunk } = JSON.parse(
          JSON.parse(request.body).input[0].content,
        );
        assert.match(diffHunk, /-removed\n\[truncated\]$/);
        assert.doesNotMatch(diffHunk, /宽|\+last/);
        return modelVerdict('CONFIRMED', {
          confirmedPath: [{ ...evidence, line: 2 }],
        });
      },
    },
  );
  const item = result.results.get('clipped');
  assert.equal(item.issue, 'unobserved_evidence');
  assert.equal(item.evidenceTrail[0].truncated, true);
  assert.deepEqual(item.evidenceTrail[0].baseRanges, [
    { file: 'src/caller.ts', startLine: 1, endLine: 2 },
  ]);
  assert.deepEqual(item.evidenceTrail[0].ranges, [
    { file: 'src/caller.ts', startLine: 1, endLine: 1 },
  ]);
});

test('repository tools enforce path, symlink, secret, output and line limits', async (t) => {
  const repoRoot = createFixture(t);
  const secret = 'DO_NOT_DISCLOSE';
  for (const file of [
    '.env.local',
    'secret.pem',
    'credentials.json',
    'src/keystore.p12',
  ]) {
    fs.writeFileSync(path.join(repoRoot, file), secret);
  }
  fs.mkdirSync(path.join(repoRoot, 'node_modules'));
  fs.writeFileSync(path.join(repoRoot, 'node_modules/private.ts'), secret);
  fs.symlinkSync('../outside.ts', path.join(repoRoot, 'external.ts'));
  fs.symlinkSync('.env.local', path.join(repoRoot, 'internal.ts'));
  fs.symlinkSync('..', path.join(repoRoot, 'escape'), 'dir');
  fs.writeFileSync(
    path.join(repoRoot, 'src/long.ts'),
    Array.from({ length: 200 }, (_, index) => `value ${index + 1}\n`).join(''),
  );
  fs.writeFileSync(
    path.join(repoRoot, 'src/wide.txt'),
    `found ${'宽'.repeat(7000)}\n`,
  );
  const tools = createRepoTools(repoRoot);
  const signal = new AbortController().signal;
  const read = (relative, startLine = 1, endLine = 1) =>
    tools.call(
      'read_file_lines',
      { path: relative, startLine, endLine },
      signal,
    );
  for (const file of [
    '../../etc/passwd',
    '../outside.ts',
    '.env.local',
    'secret.pem',
    'credentials.json',
    'src/keystore.p12',
    'external.ts',
    'internal.ts',
    'escape/outside.ts',
    'src/../.env.local',
    '/etc/passwd',
  ]) {
    const blocked = await read(file);
    assert.match(blocked.output, /denied/i, file);
    assert.deepEqual(blocked.ranges, [], file);
    assert.equal(tools.evidenceExists({ file, line: 1 }), false, file);
  }
  const listing = await tools.call('list_dir', { path: '.' }, signal);
  assert.equal(listing.output, 'src/');
  assert.deepEqual(listing.ranges, []);
  assert.match(
    (await tools.call('list_dir', { path: 'escape' }, signal)).output,
    /denied/i,
  );
  const search = (query, glob = null) =>
    tools.call('search_code', { query, glob }, signal);
  assert.equal((await search(secret)).output, 'No matches');
  assert.equal((await search('outside sentinel')).output, 'No matches');
  assert.match((await search(secret, '../**/*')).output, /invalid/i);
  assert.equal((await search('useV.*')).output, 'No matches');
  assert.equal(
    (await search('value ', 'src/long.ts')).output.split('\n').length,
    30,
  );
  const wide = await search('found', 'src/*.txt');
  assert.match(wide.output, /\[truncated\]$/);
  assert.ok(Buffer.byteLength(wide.output) <= 12_000);
  assert.deepEqual(wide.ranges, []);
  const limitedRead = await read('src/long.ts', 2, 200);
  const lines = limitedRead.output.split('\n');
  assert.equal(lines.length, 160);
  assert.equal(lines.at(-1), '161: value 161');
  assert.equal(limitedRead.truncated, true);
  assert.deepEqual(limitedRead.ranges, [
    { file: 'src/long.ts', startLine: 2, endLine: 161 },
  ]);
});

test('skips CodeQL and KEEP_CLOSED, sorts P0 first and caps fresh verification at five', async (t) => {
  const testedClaims = [];
  const findings = [
    finding('lower-priority', { signalScore: 65 }),
    ...Array.from({ length: 5 }, (_, index) =>
      finding(`p1-${index}`, {
        signalScore: 70 + index,
        body: `case ${index}`,
      }),
    ),
    finding('p0', { severity: 'P0', signalScore: 55, body: 'critical input' }),
    finding('codeql', { sourcePipeline: 'CodeQL' }),
    finding('security-bot', { sourceAuthor: 'github-advanced-security[bot]' }),
    finding('closed', { triageAction: 'KEEP_CLOSED' }),
  ];
  const verification = await verifyFindings(
    findings,
    options(t, {
      fetchImpl: async (_url, request) => {
        testedClaims.push(
          JSON.parse(JSON.parse(request.body).input[0].content).claim,
        );
        return modelVerdict('CONFIRMED', { confirmedPath: [evidence] });
      },
    }),
  );
  assert.deepEqual(testedClaims, [
    'critical input',
    'case 4',
    'case 3',
    'case 2',
    'case 1',
  ]);
  assert.equal(
    verification.results.get('lower-priority').status,
    'SKIPPED_BUDGET',
  );
  assert.equal(verification.results.get('p1-0').status, 'SKIPPED_BUDGET');
  assert.equal(verification.results.get('codeql').status, 'SKIPPED_CODEQL');
  assert.equal(
    verification.results.get('security-bot').status,
    'SKIPPED_CODEQL',
  );
  assert.equal(
    verification.results.get('closed').status,
    'SKIPPED_KEEP_CLOSED',
  );
});

test('reuses only matching head, thread and full root body hash without charging the budget', async (t) => {
  const first = finding('same');
  let requests = 0;
  const config = options(t, {
    maxFindings: 1,
    fetchImpl: async () => {
      requests += 1;
      return modelVerdict('NEEDS_HUMAN', {
        decisionQuestion: 'Can foo -- bar --> run?',
      });
    },
  });
  const initial = await verifyFindings([first], config);
  const marker = renderVerificationCache(initial.cache);
  assert.match(marker, /^<!-- onekey-review-l2-cache:[A-Za-z0-9+/=]+ -->$/);
  const cache = parseVerificationCache(`# Report\n\n${marker}\n`);
  assert.deepEqual(cache, initial.cache);
  assert.equal(
    parseVerificationCache(`# Report\n${marker}\nAdditional text`),
    null,
  );
  const next = await verifyFindings([first, finding('fresh')], {
    ...config,
    cache,
  });
  assert.equal(next.results.get('same').status, 'CACHED');
  assert.equal(next.results.get('fresh').status, 'VERIFIED');
  const edited = await verifyFindings(
    [{ ...first, body: `${first.body} Edited.` }],
    { ...config, cache },
  );
  assert.equal(edited.results.get('same').status, 'VERIFIED');
  const reverted = await verifyFindings([first], {
    ...config,
    cache: edited.cache,
  });
  assert.equal(reverted.results.get('same').status, 'CACHED');
  const newHead = await verifyFindings([first], {
    ...config,
    cache,
    headSha: 'new-head',
  });
  assert.equal(newHead.results.get('same').status, 'VERIFIED');
  assert.equal(requests, 4);
});

test('revisits legacy cached verdicts and invalidates cached evidence when the supplied diff changes', async (t) => {
  const first = finding('same');
  let requests = 0;
  const config = options(t, {
    fetchImpl: async () => {
      requests += 1;
      return modelVerdict('CONFIRMED', {
        confirmedPath: [{ ...evidence, line: 2 }],
      });
    },
  });
  const initial = await verifyFindings([first], config);
  const legacy = structuredClone(initial.cache);
  delete legacy.version;
  delete legacy.verifiedThreads[0].result.evidenceTrail;
  const fresh = await verifyFindings([first], { ...config, cache: legacy });
  assert.equal(fresh.results.get('same').status, 'VERIFIED');
  const cached = await verifyFindings([first], {
    ...config,
    cache: fresh.cache,
  });
  assert.equal(cached.results.get('same').status, 'CACHED');
  assert.deepEqual(
    cached.results.get('same').evidenceTrail,
    compactEvidenceTrail(fresh.results.get('same').evidenceTrail),
  );
  const changed = finding('same', {
    diffHunk: {
      ...first.diffHunk,
      lines: ['@@ -1,0 +2 @@', '+useValue(next);'],
    },
  });
  const changedResult = await verifyFindings([changed], {
    ...config,
    cache: fresh.cache,
  });
  assert.equal(changedResult.results.get('same').status, 'VERIFIED');
  assert.equal(requests, 3);
});

test('missing API key, 429, network errors and invalid model output return skip reasons', async (t) => {
  const cases = [
    ['missing_api_key', { apiKey: '' }],
    [
      'api_rate_limited_or_quota',
      { fetchImpl: async () => ({ ok: false, status: 429 }) },
    ],
    [
      'api_or_response_error',
      {
        fetchImpl: async () => {
          throw new Error('connection reset');
        },
      },
    ],
    [
      'invalid_model_output',
      { fetchImpl: async () => modelVerdict('NEEDS_HUMAN') },
    ],
  ];
  for (const [reason, config] of cases) {
    const result = await verifyFindings(
      [finding('failed')],
      options(t, config),
    );
    assert.equal(result.status, 'skipped');
    assert.equal(result.reason, reason);
    assert.equal(result.cache.verifiedThreads.length, 0);
  }
});

test('per-finding and total timeouts abort the Responses API request', async (t) => {
  const fetchImpl = async (_url, { signal }) => delay(500, null, { signal });
  for (const [reason, findingTimeoutMs, totalTimeoutMs] of [
    ['finding_timeout', 10, 1000],
    ['total_timeout', 1000, 10],
  ]) {
    const result = await verifyFindings(
      [finding('timeout')],
      options(t, {
        fetchImpl,
        findingTimeoutMs,
        totalTimeoutMs,
      }),
    );
    assert.equal(result.status, 'skipped');
    assert.equal(result.reason, reason);
  }
});

test('isolates per-finding tool limit failures while aborting remaining items on fatal quota errors', async (t) => {
  let toolLimitRequests = 0;
  const toolLimitResult = await verifyFindings(
    [finding('first'), finding('second')],
    options(t, {
      maxToolTurns: 1,
      fetchImpl: async () => {
        toolLimitRequests += 1;
        if (toolLimitRequests <= 2) {
          return modelCall(
            'list_dir',
            { path: '.' },
            `call-${toolLimitRequests}`,
          );
        }
        return modelVerdict('CONFIRMED', {
          confirmedPath: [{ ...evidence, line: 2 }],
        });
      },
    }),
  );
  assert.equal(toolLimitResult.status, 'partial');
  assert.equal(toolLimitResult.reason, 'tool_turn_limit');
  assert.equal(toolLimitResult.results.get('first').status, 'SKIPPED_L2_ERROR');
  assert.equal(toolLimitResult.results.get('second').status, 'VERIFIED');
  assert.equal(toolLimitResult.results.get('second').verdict, 'CONFIRMED');
  assert.equal(toolLimitRequests, 3);

  let quotaRequests = 0;
  const quotaResult = await verifyFindings(
    [finding('ok'), finding('quota-hit'), finding('unreached')],
    options(t, {
      fetchImpl: async () => {
        quotaRequests += 1;
        if (quotaRequests === 1) {
          return modelVerdict('CONFIRMED', {
            confirmedPath: [{ ...evidence, line: 2 }],
          });
        }
        return { ok: false, status: 429, text: async () => 'quota exceeded' };
      },
    }),
  );
  assert.equal(quotaResult.status, 'partial');
  assert.equal(quotaResult.reason, 'api_rate_limited_or_quota');
  assert.equal(quotaResult.results.get('ok').verdict, 'CONFIRMED');
  assert.equal(quotaResult.results.get('quota-hit').status, 'SKIPPED_L2_ERROR');
  assert.equal(quotaResult.results.get('unreached'), undefined);
  assert.equal(quotaRequests, 2);
});

test('allows tracked wallet secret source files, omits reasoning params on non-reasoning models, and marks LEFT locations', async (t) => {
  const repoRoot = createFixture(t);
  fs.mkdirSync(path.join(repoRoot, 'packages/core/src/secret'), {
    recursive: true,
  });
  fs.writeFileSync(
    path.join(repoRoot, 'packages/core/src/secret/bip32.ts'),
    'export function derivePrivateKey() { return true; }\n',
  );
  const tools = createRepoTools(repoRoot);
  const signal = new AbortController().signal;
  const readSecretSrc = await tools.call(
    'read_file_lines',
    { path: 'packages/core/src/secret/bip32.ts', startLine: 1, endLine: 5 },
    signal,
  );
  assert.match(readSecretSrc.output, /1: export function derivePrivateKey/);
  const searchSecretSrc = await tools.call(
    'search_code',
    { query: 'derivePrivateKey', glob: 'packages/**/*.ts' },
    signal,
  );
  assert.match(
    searchSecretSrc.output,
    /packages\/core\/src\/secret\/bip32\.ts:1:/,
  );

  const requests = [];
  const leftFinding = finding('left-secret', {
    file: 'packages/core/src/secret/bip32.ts',
    line: 1,
    diffSide: 'LEFT',
    diffHunk: {
      leftFile: 'packages/core/src/secret/bip32.ts',
      leftStart: 1,
      leftEnd: 1,
      rightFile: 'packages/core/src/secret/bip32.ts',
      rightStart: 1,
      rightEnd: 1,
      lines: [
        '@@ -1 +1 @@',
        '-export function derivePrivateKey() { return false; }',
        '+export function derivePrivateKey() { return true; }',
      ],
    },
  });
  const verified = await verifyFindings([leftFinding], {
    repoRoot,
    headSha: 'actual-head',
    apiKey: 'test-key',
    model: 'gpt-4.1',
    fetchImpl: async (_url, request) => {
      requests.push(JSON.parse(request.body));
      return modelVerdict('CONFIRMED', {
        confirmedPath: [
          {
            file: 'packages/core/src/secret/bip32.ts',
            line: 1,
            reason: 'Returns true unconditionally.',
          },
        ],
      });
    },
  });
  assert.equal(verified.status, 'completed');
  assert.equal(verified.results.get('left-secret').verdict, 'CONFIRMED');
  assert.equal(requests[0].reasoning, undefined);
  assert.equal(requests[0].include, undefined);
  const userPayload = JSON.parse(requests[0].input[0].content);
  assert.match(userPayload.location, /\(LEFT \/ deleted base line\)/);
  assert.match(userPayload.diffHunk, /\[base:1\] -export function/);
  assert.match(userPayload.diffHunk, /\[head:1\] \+export function/);
});

test('requires a structured verdict after the last permitted tool call', async (t) => {
  const requests = [];
  const result = await verifyFindings(
    [finding('bounded')],
    options(t, {
      maxToolTurns: 1,
      fetchImpl: async (_url, request) => {
        const payload = JSON.parse(request.body);
        requests.push(payload);
        if (payload.tool_choice === 'auto') {
          return modelCall('list_dir', { path: '.' }, 'last-tool');
        }
        return modelVerdict('NEEDS_HUMAN', {
          decisionQuestion: 'Can the external caller omit the payload?',
        });
      },
    }),
  );
  assert.deepEqual(
    requests.map((request) => request.tool_choice),
    ['auto', 'none'],
  );
  assert.match(
    requests[0].instructions,
    /remaining repository tool calls to 1/,
  );
  assert.match(requests[1].instructions, /tool budget is exhausted/);
  assert.deepEqual(requests[1].input.at(-1), {
    type: 'function_call_output',
    call_id: 'last-tool',
    output: 'src/',
  });
  assert.equal(result.status, 'completed');
  assert.equal(result.results.get('bounded').verdict, 'NEEDS_HUMAN');
});
