'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { selectTriggeredRules } = require('./arch-brief-rules');
const {
  DEFAULT_MODEL,
  DEFAULT_REASONING_EFFORT,
  SCHEMA_VERSION,
  analyzeArchWithModel,
  createRepoTools,
  extractArchFacts,
  parseArchBriefComment,
  renderArchBriefComment,
  shouldRunLlm,
} = require('./pr-arch-brief');

function createFixtureRepo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-arch-brief-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const repo = path.join(dir, 'repo');
  fs.mkdirSync(path.join(repo, 'packages/core/src/secret'), {
    recursive: true,
  });
  fs.mkdirSync(path.join(repo, 'packages/kit/src/views/Earn'), {
    recursive: true,
  });
  fs.mkdirSync(
    path.join(repo, 'packages/components/src/actions/SegmentControl'),
    {
      recursive: true,
    },
  );
  fs.writeFileSync(
    path.join(repo, 'packages/core/src/secret/bip32.ts'),
    'export function deriveKey() { return 1; }\n',
  );
  fs.writeFileSync(
    path.join(repo, 'packages/kit/src/views/Earn/chart.ios.ts'),
    'export const iosChart = true;\n',
  );
  fs.writeFileSync(
    path.join(repo, 'packages/kit/src/views/Earn/chart.android.ts'),
    'export const androidChart = true;\n',
  );
  fs.writeFileSync(
    path.join(repo, 'packages/components/src/actions/SegmentControl/index.tsx'),
    'export function SegmentControl() { return null; }\n',
  );
  fs.writeFileSync(path.join(repo, '.env.local'), 'SECRET_VALUE=123\n');
  fs.writeFileSync(path.join(dir, 'outside.ts'), 'OUTSIDE_SENTINEL\n');
  fs.symlinkSync('../outside.ts', path.join(repo, 'escape.ts'));
  return repo;
}

test('extractArchFacts activates targeted OneKey rules without firing unrelated rules', (t) => {
  const repoRoot = createFixtureRepo(t);
  const diffText = [
    'diff --git a/packages/kit/src/views/Earn/EarnHome.tsx b/packages/kit/src/views/Earn/EarnHome.tsx',
    '--- /dev/null',
    '+++ b/packages/kit/src/views/Earn/EarnHome.tsx',
    '@@ -0,0 +1,4 @@',
    '+import { SegmentControl } from "@onekeyhq/components";',
    '+console.log("debug earn mnemonic", mnemonic);',
    '+export function EarnHome() { return <SegmentControl />; }',
    '+try { fetchEarn(); } catch {}',
    'diff --git a/packages/components/src/actions/SegmentControl/index.tsx b/packages/components/src/actions/SegmentControl/index.tsx',
    '--- a/packages/components/src/actions/SegmentControl/index.tsx',
    '+++ b/packages/components/src/actions/SegmentControl/index.tsx',
    '@@ -1 +1,2 @@',
    ' export function SegmentControl() { return null; }',
    '+export const padding = 12;',
    'diff --git a/packages/kit-bg/src/dbs/simple/entity/SimpleDbEntityEarn.ts b/packages/kit-bg/src/dbs/simple/entity/SimpleDbEntityEarn.ts',
    '--- /dev/null',
    '+++ b/packages/kit-bg/src/dbs/simple/entity/SimpleDbEntityEarn.ts',
    '@@ -0,0 +1,3 @@',
    '+import { SimpleDbEntityBase } from "./SimpleDbEntityBase";',
    '+import { bad } from "@onekeyhq/kit/src/views/Earn/EarnHome";',
    '+export class SimpleDbEntityEarn extends SimpleDbEntityBase {}',
    'diff --git a/packages/kit/src/views/Earn/chart.android.ts b/packages/kit/src/views/Earn/chart.android.ts',
    '--- a/packages/kit/src/views/Earn/chart.android.ts',
    '+++ b/packages/kit/src/views/Earn/chart.android.ts',
    '@@ -1 +1,2 @@',
    ' export const androidChart = true;',
    '+export const regexParsed = true;',
  ].join('\n');

  const facts = extractArchFacts(
    {
      number: 15_075,
      headRefOid: 'head15075',
      title: 'feat: carry forward Earn redesign',
      body: 'Earn redesign with new SimpleDb entity.',
      diffText,
    },
    { repoRoot },
  );

  const triggered = selectTriggeredRules(facts);
  const ids = new Set(triggered.map((rule) => rule.id));

  assert.ok(ids.has('ROOT-01'));
  assert.ok(ids.has('ROOT-03'));
  assert.ok(ids.has('SCOPE-01'));
  assert.ok(ids.has('STOR-01'));
  assert.ok(ids.has('STOR-02'));
  assert.ok(ids.has('STOR-03'));
  assert.ok(ids.has('XPLAT-01'));
  assert.ok(ids.has('XPLAT-03'));
  assert.ok(ids.has('XPLAT-04'));
  assert.ok(ids.has('OBS-02'));
  assert.ok(ids.has('OBS-03'));
  assert.equal(ids.has('BUILD-01'), false);
  assert.equal(ids.has('BUILD-03'), false);

  assert.equal(facts.platformMatrix[0].asymmetric, true);
  assert.deepEqual(facts.platformMatrix[0].missingSiblings, [
    'packages/kit/src/views/Earn/chart.ios.ts',
  ]);
  assert.equal(facts.signals.restrictedImportHits.length, 1);
  assert.equal(facts.signals.rawConsoleHits.length, 1);
  assert.equal(facts.signals.sensitiveLogHits.length, 1);
  assert.equal(shouldRunLlm(facts, triggered), true);
});

test('createRepoTools allows tracked wallet secret source files while blocking env and symlink escapes', async (t) => {
  const repoRoot = createFixtureRepo(t);
  const tools = createRepoTools(repoRoot);
  const signal = new AbortController().signal;

  const secretSrc = await tools.call(
    'read_file_lines',
    {
      path: 'packages/core/src/secret/bip32.ts',
      startLine: 1,
      endLine: 5,
    },
    signal,
  );
  assert.match(secretSrc, /1: export function deriveKey/);

  const searchRes = await tools.call(
    'search_code',
    { query: 'deriveKey', glob: 'packages/**/*.ts' },
    signal,
  );
  assert.match(searchRes, /packages\/core\/src\/secret\/bip32\.ts:1:/);

  const envBlocked = await tools.call(
    'read_file_lines',
    { path: '.env.local', startLine: 1, endLine: 2 },
    signal,
  );
  assert.match(envBlocked, /denied/i);

  const symlinkBlocked = await tools.call(
    'read_file_lines',
    { path: 'escape.ts', startLine: 1, endLine: 2 },
    signal,
  );
  assert.match(symlinkBlocked, /denied/i);
});

test('Layer B runs tool loop with gpt-6.2-sol and renders round-trip Finder/Fixer protocol', async (t) => {
  const repoRoot = createFixtureRepo(t);
  const diffText = [
    'diff --git a/packages/kit-bg/src/dbs/simple/entity/SimpleDbEntityEarn.ts b/packages/kit-bg/src/dbs/simple/entity/SimpleDbEntityEarn.ts',
    '--- /dev/null',
    '+++ b/packages/kit-bg/src/dbs/simple/entity/SimpleDbEntityEarn.ts',
    '@@ -0,0 +1,2 @@',
    '+export class SimpleDbEntityEarn {}',
    '+export const store = "onekey-app-storage-v1";',
    'diff --git a/packages/components/src/actions/SegmentControl/index.tsx b/packages/components/src/actions/SegmentControl/index.tsx',
    '--- a/packages/components/src/actions/SegmentControl/index.tsx',
    '+++ b/packages/components/src/actions/SegmentControl/index.tsx',
    '@@ -1 +1,2 @@',
    ' export function SegmentControl() { return null; }',
    '+export const compact = true;',
  ].join('\n');

  const facts = extractArchFacts(
    {
      number: 15_075,
      headRefOid: 'abc123456789',
      title: 'feat: Earn redesign',
      body: '',
      diffText,
    },
    { repoRoot },
  );
  const triggered = selectTriggeredRules(facts);
  const requests = [];
  let callIndex = 0;

  const brief = await analyzeArchWithModel(facts, triggered, {
    repoRoot,
    apiKey: 'mock-key',
    fetchImpl: async (_url, request) => {
      const payload = JSON.parse(request.body);
      requests.push(payload);
      callIndex += 1;
      if (callIndex === 1) {
        return {
          ok: true,
          json: async () => ({
            status: 'completed',
            output: [
              {
                type: 'function_call',
                name: 'search_code',
                arguments: JSON.stringify({
                  query: 'SegmentControl',
                  glob: 'packages/**/*.tsx',
                }),
                call_id: 'call-1',
              },
            ],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          status: 'completed',
          output: [
            {
              type: 'message',
              role: 'assistant',
              content: [
                {
                  type: 'output_text',
                  text: JSON.stringify({
                    summary: {
                      oneLineIntent: '重构 Earn 页面并新增独立数据实体。',
                      rootCauseAssessment: 'root_cause',
                      rootCauseRationale:
                        '新增数据层拆分读取，但存储选型违规。',
                      overallRisk: 'HIGH',
                    },
                    items: [
                      {
                        ruleId: 'STOR-01',
                        status: 'FAIL',
                        severity: 'P1',
                        owner: 'fixer',
                        files: [
                          'packages/kit-bg/src/dbs/simple/entity/SimpleDbEntityEarn.ts',
                        ],
                        finding: 'SimpleDbEntityEarn 写入共享大 MMKV。',
                        directive:
                          '迁移到独立 MMKV instance 或 SQLite tableStore。',
                        questionForFinder: null,
                        decisionQuestion: null,
                        verifyHint: '检查 onekey-app-storage-v1 冻结规则。',
                      },
                      {
                        ruleId: 'XPLAT-03',
                        status: 'NEEDS_VERIFY',
                        severity: 'P1',
                        owner: 'finder',
                        files: [
                          'packages/components/src/actions/SegmentControl/index.tsx',
                        ],
                        finding: '修改了公共 SegmentControl 样式。',
                        directive: null,
                        questionForFinder:
                          '检查 Swap / Market / Wallet 调用方布局是否回归。',
                        decisionQuestion: null,
                        verifyHint: '全仓搜索 SegmentControl 调用方。',
                      },
                      {
                        ruleId: 'SCOPE-01',
                        status: 'NEEDS_DECISION',
                        severity: 'P1',
                        owner: 'architect',
                        files: [
                          'packages/components/src/actions/SegmentControl/index.tsx',
                        ],
                        finding: '业务 PR 夹带公共组件改动 <!-- evil -->。',
                        directive: null,
                        questionForFinder: null,
                        decisionQuestion:
                          '是否要求将 SegmentControl 改动拆出独立 PR？',
                        verifyHint: '确认改动范围边界。',
                      },
                      {
                        ruleId: 'ROOT-01',
                        status: 'PASS',
                        severity: 'P2',
                        owner: 'architect',
                        files: [
                          'packages/kit-bg/src/dbs/simple/entity/SimpleDbEntityEarn.ts',
                        ],
                        finding: '核心设计目标明确。',
                        directive: null,
                        questionForFinder: null,
                        decisionQuestion: null,
                        verifyHint: '无额外动作。',
                      },
                    ],
                    contextForFinders: {
                      runtimeScope: 'both (main + bg)',
                      touchedBoundaries: [
                        'shared_ui_component',
                        'storage_or_mmkv',
                      ],
                      focusAreas: ['MMKV isolation', 'SegmentControl callers'],
                      outOfScope: ['Legacy Earn routes'],
                    },
                  }),
                },
              ],
            },
          ],
        }),
      };
    },
  });

  assert.equal(requests[0].model, DEFAULT_MODEL);
  assert.equal(DEFAULT_MODEL, 'gpt-6.2-sol');
  assert.deepEqual(requests[0].reasoning, { effort: DEFAULT_REASONING_EFFORT });
  assert.equal(brief.schema, SCHEMA_VERSION);
  assert.equal(brief.mode, 'full_llm');
  assert.equal(requests.length, 2);

  const md = renderArchBriefComment(brief);
  assert.match(md, /Fixer 必改架构红线/);
  assert.match(md, /Finder 定向侦察线索/);
  assert.match(md, /Architect 待拍板决策/);
  assert.match(md, /已通过的架构检查项/);
  assert.match(md, /`shared_ui_component` · `storage_or_mmkv`/);
  assert.doesNotMatch(md, /<!-- evil -->/);
  assert.match(md, /<!-- onekey-arch-brief-json:[A-Za-z0-9+/=]+ -->$/);

  const parsed = parseArchBriefComment(md);
  assert.deepEqual(parsed, brief);

  // Same-head cached full_llm brief reuses result without making any API request.
  const cachedBrief = await analyzeArchWithModel(facts, triggered, {
    repoRoot,
    cache: parsed,
    apiKey: 'mock-key',
    fetchImpl: async () => {
      throw new Error('Unexpected API call on same-head cache hit');
    },
  });
  assert.equal(cachedBrief.cached, true);
  assert.equal(cachedBrief.headSha, brief.headSha);
  assert.equal(cachedBrief.mode, 'full_llm');
});

test('falls back cleanly to Layer A brief when API key is missing or rate-limited', async (t) => {
  const repoRoot = createFixtureRepo(t);
  const diffText = [
    'diff --git a/packages/kit-bg/src/dbs/simple/entity/SimpleDbEntityEarn.ts b/packages/kit-bg/src/dbs/simple/entity/SimpleDbEntityEarn.ts',
    '--- /dev/null',
    '+++ b/packages/kit-bg/src/dbs/simple/entity/SimpleDbEntityEarn.ts',
    '@@ -0,0 +1,2 @@',
    '+import { bad } from "@onekeyfe/hd-core";',
    '+export class SimpleDbEntityEarn {}',
  ].join('\n');
  const facts = extractArchFacts(
    { number: 99, headRefOid: 'sha99', title: 'feat: earn', diffText },
    { repoRoot },
  );
  const triggered = selectTriggeredRules(facts);

  const missingKey = await analyzeArchWithModel(facts, triggered, {
    repoRoot,
    apiKey: '',
  });
  assert.equal(missingKey.mode, 'layer_a_only');
  assert.equal(missingKey.fallbackReason, 'missing_api_key');
  assert.equal(
    missingKey.items.find((item) => item.ruleId === 'XPLAT-04')?.status,
    'FAIL',
  );

  const rateLimited = await analyzeArchWithModel(facts, triggered, {
    repoRoot,
    apiKey: 'mock-key',
    fetchImpl: async () => ({
      ok: false,
      status: 429,
      text: async () => 'rate limit',
    }),
  });
  assert.equal(rateLimited.mode, 'layer_a_only');
  assert.equal(rateLimited.fallbackReason, 'api_rate_limited');
});
