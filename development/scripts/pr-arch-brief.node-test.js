'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const {
  ARCH_BRIEF_RULES,
  selectTriggeredRules,
} = require('./arch-brief-rules');
const {
  DEFAULT_MODEL,
  DEFAULT_REASONING_EFFORT,
  SCHEMA_VERSION,
  analyzeArchWithModel,
  buildFindingKey,
  buildFindingLedger,
  buildGateSignals,
  buildInlineReviewComments,
  computeSemanticDigest,
  createRepoTools,
  encodeBriefPayload,
  evaluateGateCompatibility,
  extractArchFacts,
  parseArchBriefComment,
  parseAuthorizedWaivers,
  parseStickyVerifications,
  parsePrDiff,
  renderArchBriefComment,
  shouldRunLlm,
  stableStringify,
} = require('./pr-arch-brief');

test('builds inline review comments only for actionable items anchored in the diff', () => {
  const filePath = 'packages/kit/src/example.ts';
  const otherPath = 'packages/kit/src/other.ts';
  const diffFiles = parsePrDiff(
    [
      `diff --git a/${filePath} b/${filePath}`,
      `--- a/${filePath}`,
      `+++ b/${filePath}`,
      '@@ -4,3 +4,4 @@',
      ' const keep = true;',
      '-const old = true;',
      '+const updated = true;',
      '+const added = true;',
      ' run();',
      '@@ -25 +26,2 @@',
      '-runAgain();',
      '+runLater();',
      '+// A comment is not evidence of a runtime change.',
      `diff --git a/${otherPath} b/${otherPath}`,
      '@@ -0,0 +1 @@',
      '+const added = true;',
    ].join('\n'),
  );
  const item = {
    ruleId: 'ROOT-02',
    status: 'FAIL',
    severity: 'P2',
    title: '状态检查',
    owner: 'fixer',
    files: [filePath],
    changeEvidence: '新增重试入口后，旧状态没有清空。',
    finding: '重试状态不一致',
    directive: '恢复重试入口',
  };
  const anchor = (line, side, quote, anchorPath = filePath) => ({
    path: anchorPath,
    line,
    side,
    quote,
  });
  const comments = buildInlineReviewComments(
    {
      items: [
        { ...item, diffAnchor: anchor(6, 'RIGHT', 'const added = true;') },
        { ...item, diffAnchor: anchor(25, 'LEFT', 'runAgain();') },
        {
          ...item,
          status: 'NEEDS_VERIFY',
          questionForFinder: '确认重试时机',
          diffAnchor: anchor(5, 'RIGHT', 'const updated = true;'),
        },
        {
          ...item,
          status: 'NEEDS_DECISION',
          decisionQuestion: '是否拆分改动？',
          diffAnchor: anchor(26, 'RIGHT', 'runLater();'),
        },
        { ...item, diffAnchor: anchor(25, 'RIGHT', 'runAgain();') },
        { ...item, diffAnchor: anchor(7, 'RIGHT', 'run();') },
        { ...item, diffAnchor: anchor(6, 'RIGHT', 'const updated = true;') },
        {
          ...item,
          diffAnchor: anchor(1, 'RIGHT', 'const added = true;', otherPath),
        },
        {
          ...item,
          diffAnchor: anchor(
            27,
            'RIGHT',
            '// A comment is not evidence of a runtime change.',
          ),
        },
        {
          ...item,
          status: 'NEEDS_VERIFY',
          changeEvidence: null,
          questionForFinder: '核对改动前后的重试状态',
          diffAnchor: anchor(6, 'RIGHT', 'const added = true;'),
        },
        { ...item, diffAnchor: null },
        {
          ...item,
          status: 'PASS',
          diffAnchor: anchor(6, 'RIGHT', 'const added = true;'),
        },
      ],
    },
    diffFiles,
  );

  // NEEDS_DECISION stays in the sticky Architect table + gateSignals (never inline).
  assert.deepEqual(
    comments.map(({ path: commentPath, line, side }) => [
      commentPath,
      line,
      side,
    ]),
    [
      [filePath, 6, 'RIGHT'],
      [filePath, 25, 'LEFT'],
      [filePath, 5, 'RIGHT'],
      [filePath, 6, 'RIGHT'],
    ],
  );
  assert.match(comments[0].body, /ROOT-02:FAIL.*\n[\s\S]+恢复重试入口/);
  assert.match(comments[0].body, /改动依据.*新增重试入口/);
  assert.match(comments[2].body, /待核查.*确认重试时机/);
  assert.match(comments[2].body, /证据可能不足/);
  assert.match(comments[3].body, /onekey-pr-arch-brief-evidence:pending/);
  assert.match(comments[3].body, /请在本线程完整举证/);
  assert.match(comments[3].body, /基线与当前提交.*证实.*排除.*仍待验证/);
});

test('anchors exclude JSX and block comment text on both diff sides', () => {
  const file = 'packages/kit/src/example.tsx';
  const changes = [
    ['RIGHT', 2, '  {/* JSX comment only */}'],
    ['RIGHT', 4, '    current explanation only'],
    ['LEFT', 3, '    old explanation only'],
    ['RIGHT', 6, "  <Text>{'/* a string */'}</Text>"],
    ['RIGHT', 7, '  {/* note */}<Text />'],
  ];
  const diff = parsePrDiff(
    [
      `diff --git a/${file} b/${file}`,
      '@@ -1,5 +1,8 @@',
      ' <View>',
      '+  {/* JSX comment only */}',
      '   {/*',
      '-    old explanation only',
      '+    current explanation only',
      '   */}',
      "+  <Text>{'/* a string */'}</Text>",
      '+  {/* note */}<Text />',
      ' </View>',
    ].join('\n'),
  );
  const items = changes.map(([side, line, quote]) => ({
    ruleId: 'ROOT-02',
    status: 'NEEDS_VERIFY',
    severity: 'P2',
    files: [file],
    diffAnchor: { path: file, line, side, quote },
    finding: 'Review this change.',
    questionForFinder: 'Is behavior preserved?',
  }));
  assert.deepEqual(
    buildInlineReviewComments({ items }, diff).map((comment) => comment.line),
    [6, 7],
  );
});

test('workflow and shell globs do not hide later inline anchors', () => {
  for (const file of [
    '.github/workflows/release.yml',
    'development/scripts/release.sh',
  ]) {
    const lines = [
      '  cp "$release_dir"/* "$publish_dir/"',
      '  # Explain the publish step',
      '  publish_release "$publish_dir"',
    ];
    const diff = parsePrDiff(
      [
        `diff --git a/${file} b/${file}`,
        '@@ -0,0 +1,3 @@',
        ...lines.map((line) => `+${line}`),
      ].join('\n'),
    );
    const items = [2, 3].map((line) => ({
      ruleId: 'BUILD-03',
      status: 'NEEDS_VERIFY',
      severity: 'P2',
      files: [file],
      diffAnchor: { path: file, line, side: 'RIGHT', quote: lines[line - 1] },
      finding: 'The release command changed.',
      questionForFinder: 'Verify the published files.',
    }));
    assert.deepEqual(
      buildInlineReviewComments({ items }, diff).map((comment) => comment.line),
      [3],
      file,
    );
  }
});

test('distinguishes documented import restrictions from source violations', () => {
  const source = 'packages/kit/src/consumer.ts';
  const diffText = [
    ['CLAUDE.md', 'Never import localDbInstance directly.'],
    ['.oxlintrc.json', '"group": ["**/localDbInstance"]'],
    [
      'development/plugins/example.js',
      String.raw`if (/\/localDbInstance$/.test(name)) warn();`,
    ],
    [source, "import db from './localDbInstance';"],
  ]
    .flatMap(([file, line]) => [
      `diff --git a/${file} b/${file}`,
      '@@ -0,0 +1 @@',
      `+${line}`,
    ])
    .join('\n');
  const { signals } = extractArchFacts({ diffText });
  assert.deepEqual(signals.restrictedImportFiles, [source]);
});

test('gates JS/TS, native, and security line detectors by file type without doc/config false positives', () => {
  const docFile = 'docs/validation-guide.md';
  const cursorRuleFile = '.cursor/rules/validation-guide.mdc';
  const jsonFile = '.oxlintrc.json';
  const tsFile = 'packages/kit/src/views/Swap/validator.ts';
  const tsxFile = 'packages/kit/src/views/Swap/ServiceSwap.tsx';
  const jsStubFile = 'packages/kit/src/views/Swap/legacyStub.js';
  const swiftFile = 'apps/mobile/ios/OneKeyWallet/NativeLogger.swift';
  const javaFile =
    'apps/mobile/android/app/src/main/java/so/onekey/app/wallet/StorageHelper.java';
  const htmlFile = 'apps/desktop/app/recovery.html';

  const makeAddedDiff = (file, lines) => [
    `diff --git a/${file} b/${file}`,
    `@@ -0,0 +1,${lines.length} @@`,
    ...lines.map((line) => `+${line}`),
  ];

  const makeDeletedStubDiff = (file, deletedCount, addedLines) => [
    `diff --git a/${file} b/${file}`,
    `@@ -1,${deletedCount} +1,${addedLines.length} @@`,
    ...Array.from({ length: deletedCount }, (_, i) => `-old line ${i + 1}`),
    ...addedLines.map((line) => `+${line}`),
  ];

  const docAndConfigLines = [
    "import { hd } from '@onekeyfe/hd-core';",
    'localDbInstance.get()',
    "console.log('example debug');",
    'defaultLogger.info({ mnemonic, address });',
    'OneKeyLog.info("seed leak example");',
    'try { run(); } catch {}',
    'promise.catch(() => null);',
    "throw new Error('invalid input');",
    "import * as FS from 'expo-file-system';",
    'const store = "onekey-app-storage";',
    'export const atom = globalAtom(0);',
    'setInterval(refresh, 1000);',
    'Content-Security-Policy: file:// eval(x)',
  ];

  const diffText = [
    ...makeAddedDiff(docFile, docAndConfigLines),
    ...makeAddedDiff(cursorRuleFile, docAndConfigLines),
    ...makeDeletedStubDiff('README.md', 16, ['}']),
    ...makeAddedDiff(jsonFile, [
      '"example": "console.log(mnemonic); catch {} localDbInstance"',
      '"storage": "SimpleDbEntity onekey-app-storage"',
      '"atom": "globalAtom(0) setInterval"',
      '"expo": "from \'expo-haptics\'"',
      '"async": "try { throw new Error(\'x\'); }"',
    ]),
    ...makeDeletedStubDiff('config/schema.json', 16, ['}']),
    ...makeAddedDiff(tsFile, [
      "import { hd } from '@onekeyfe/hd-core';",
      "console.log('real prod log');",
      'defaultLogger.info({ address });',
      'try { validate(); } catch {}',
      "throw new Error('bad validation');",
      "import * as FS from 'expo-file-system';",
      'const storage = createMMKV({ id: "onekey-app-storage" });',
      'export const swapAtom = globalAtom(null);',
      'setInterval(pollQuotes, 5000);',
    ]),
    ...makeAddedDiff(tsxFile, [
      'this.pendingMap = new Map();',
      'webPreferences: { contextIsolation: false }',
    ]),
    ...makeDeletedStubDiff(jsStubFile, 16, ['  return null;', '}']),
    ...makeAddedDiff(swiftFile, [
      'OneKeyLog.info("debug mnemonic=\\(mnemonic)")',
      'console.log("not js")',
    ]),
    ...makeAddedDiff(javaFile, [
      'MMKV kv = MMKV.mmkvWithID("onekey-app-storage");',
      'try { load(); } catch (Exception e) {}',
    ]),
    ...makeAddedDiff(htmlFile, [
      '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'">',
      '<script>console.log({ mnemonic });</script>',
    ]),
  ].join('\n');

  const { signals } = extractArchFacts({ diffText });

  assert.deepEqual(signals.restrictedImportFiles, [tsFile]);
  assert.deepEqual(signals.rawConsoleFiles, [tsFile, htmlFile]);
  assert.equal(signals.rawConsoleHits.length, 2);
  assert.deepEqual(signals.sensitiveLogFiles, [tsFile, swiftFile, htmlFile]);
  assert.equal(signals.sensitiveLogHits.length, 3);
  assert.deepEqual(signals.silentCatchFiles, [tsFile, javaFile]);
  assert.equal(signals.silentCatchHits.length, 2);
  assert.deepEqual(signals.asyncErrorFiles, [tsFile]);
  assert.deepEqual(signals.uiThrowFiles, [tsFile]);
  assert.deepEqual(signals.expoOrThirdPartyWrapperFiles, [tsFile]);
  assert.deepEqual(signals.mmkvFiles, [tsFile, javaFile]);
  assert.deepEqual(signals.globalAtomFiles, [tsFile]);
  assert.deepEqual(signals.singletonMutableStateFiles, [tsxFile]);
  assert.deepEqual(signals.pollingOrFocusFiles, [tsFile]);
  assert.deepEqual(signals.securityBoundaryFiles, [tsxFile, htmlFile]);
  assert.deepEqual(signals.deadStubFiles, [jsStubFile]);
});

test('checks only executable inline HTML scripts and reports their original lines', () => {
  const file = 'apps/ext/src/page.html';
  const source = [
    '<p>console.info("body"); catch {}</p>',
    '<!-- <script>console.warn("comment"); catch {}</script>',
    '<script>console.warn("still comment"); catch {}</script> -->',
    '<div data-example="<script>console.log(1); catch {}</script>"></div>',
    '<template><script>console.log("inert template"); catch {}</script></template>',
    '<textarea><script>console.log("text"); catch {}</script></textarea>',
    '<script type="application/ld+json">{"code":"console.log(1); catch {}"}</script>',
    '<script src="external.js">console.log("ignored fallback"); catch {}</script>',
    '<script>console.log("single line"); try { run(); } catch {}</script>',
    '<script type=module>',
    '/* Block comment',
    'console.warn("not executed"); catch {}',
    '*/',
    'console.warn("module");',
    'try { run(); } catch (error) {',
    '}',
    '</script><p>console.log("after script");</p>',
    '<script>console.log("unterminated script"); catch {}',
  ];
  const diffText = [
    `diff --git a/${file} b/${file}`,
    `@@ -0,0 +1,${source.length} @@`,
    ...source.map((line) => `+${line}`),
  ].join('\n');
  const { signals } = extractArchFacts({ diffText });
  assert.deepEqual(signals.rawConsoleHits, [
    {
      file,
      line: 9,
      snippet: 'console.log("single line"); try { run(); } catch {}',
    },
    { file, line: 14, snippet: 'console.warn("module");' },
  ]);
  assert.deepEqual(signals.silentCatchHits, [
    { file, line: 9 },
    { file, line: 15 },
  ]);
});

function commitScanFixture(t, file, source, consumers = {}) {
  const repoRoot = createFixtureRepo(t);
  const headSha = commitScanSources(repoRoot, { ...consumers, [file]: source });
  return { repoRoot, headSha };
}

function commitScanSources(repoRoot, sources) {
  const git = (args) =>
    execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' });
  for (const [name, lines] of Object.entries(sources)) {
    fs.mkdirSync(path.dirname(path.join(repoRoot, name)), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, name), `${lines.join('\n')}\n`);
  }
  git(['add', '--', ...Object.keys(sources)]);
  git(['commit', '-qm', 'Add scanner fixture']);
  return git(['rev-parse', 'HEAD']).trim();
}

function scanLineDiff(file, source, lines) {
  return [
    `diff --git a/${file} b/${file}`,
    ...lines.flatMap((line) => [
      `@@ -${line},0 +${line} @@`,
      `+${source[line - 1]}`,
    ]),
  ].join('\n');
}

test('limits OBS-02 to OneKey runtime code even in a mixed diff', async () => {
  const tools = [
    '.skillshare/skills/1k-bundle-release/scripts/resolve-publish-baseline.cjs',
    '.github/scripts/logger.js',
    'development/scripts/logger.js',
    'tools/logger.ts',
    'apps/mobile/build-bundle.js',
    'apps/desktop/scripts/logger.js',
    'apps/cli/src/cli.ts',
    'packages/kit/scripts/logger.ts',
    'packages/kit/src/logger.test.ts',
    'packages/shared/src/appUpdate/formal/verify-replay.mjs',
    'packages/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions.ts',
    'packages/shared/src/logger/utils/index.ts',
    'apps/desktop/app/logger.ts',
    'packages/components/src/forms/Input/Input.stories.tsx',
    'packages/components/src/composite/DeviceStage/stories/harness.tsx',
    'apps/mobile/harness/globalSetup.mjs',
  ];
  const cliDiff = tools.map((file) =>
    scanLineDiff(file, ['console.error(error.message);'], [1]),
  );
  cliDiff.push(
    scanLineDiff(
      '.skillshare/skills/example/scripts/logger.mjs',
      ['console.warn({ mnemonic });', 'try { run(); } catch {}'],
      [1, 2],
    ),
  );
  const facts = extractArchFacts({ diffText: cliDiff.join('\n') });
  assert.deepEqual(facts.signals.rawConsoleHits, []);
  assert.deepEqual(facts.signals.sensitiveLogFiles, [
    '.skillshare/skills/example/scripts/logger.mjs',
  ]);
  assert.deepEqual(
    facts.signals.silentCatchFiles,
    facts.signals.sensitiveLogFiles,
  );
  assert.ok(!selectTriggeredRules(facts).some(({ id }) => id === 'OBS-02'));

  const runtime = 'packages/kit/src/scripts/example.ts';
  const native = 'apps/mobile/ios/OneKeyWallet/Logger.swift';
  const mixed = extractArchFacts({
    diffText: [
      ...cliDiff,
      scanLineDiff(runtime, ['console.error(error.message);'], [1]),
      scanLineDiff(native, ['log(message)'], [1]),
    ].join('\n'),
  });
  assert.deepEqual(mixed.signals.rawConsoleFiles, [runtime]);
  const rules = selectTriggeredRules(mixed);
  assert.deepEqual(rules.find(({ id }) => id === 'OBS-02')?.files, [
    runtime,
    native,
  ]);
  const brief = await analyzeArchWithModel(mixed, rules, {
    layerAOnly: true,
    apiKey: '',
  });
  const item = brief.items.find(({ ruleId }) => ruleId === 'OBS-02');
  assert.equal(item.status, 'FAIL');
  assert.equal(item.diffAnchor.path, runtime);
});

test('includes runtime Tamagui modules without broadening OBS-02 to build configs', () => {
  const runtime = ['tamagui.config.ts', 'tamagui.animations.native.ts'].map(
    (name) => `packages/components/${name}`,
  );
  const files = [...runtime, 'packages/components/babel.config.js'];
  const facts = extractArchFacts({
    diffText: files
      .map((file) => scanLineDiff(file, ['console.log(theme);'], [1]))
      .join('\n'),
  });
  assert.deepEqual(facts.signals.rawConsoleFiles, runtime);
  assert.deepEqual(
    selectTriggeredRules(facts).find(({ id }) => id === 'OBS-02')?.files,
    runtime,
  );
});

test('rejects a model OBS-02 anchored to a release tool in a client logging diff', async () => {
  const tool = 'tools/logger.cjs';
  const quote = 'console.error(error.message);';
  const facts = extractArchFacts({
    diffText: [
      scanLineDiff(tool, [quote], [1]),
      scanLineDiff(
        'packages/components/src/logger.ts',
        ['report(error);'],
        [1],
      ),
    ].join('\n'),
  });
  const rules = selectTriggeredRules(facts);
  assert.ok(rules.some(({ id }) => id === 'OBS-02'));
  const result = {
    summary: { oneLineIntent: 'fixture', overallRisk: 'LOW' },
    items: [
      {
        ruleId: 'OBS-02',
        status: 'FAIL',
        files: [tool],
        diffAnchor: { path: tool, line: 1, side: 'RIGHT', quote },
        changeEvidence: quote,
        directive: 'Use a logger',
      },
    ],
  };
  const brief = await analyzeArchWithModel(facts, rules, {
    apiKey: 'fixture',
    fetchImpl: async () =>
      Response.json({
        status: 'completed',
        output: [
          {
            type: 'message',
            role: 'assistant',
            content: [{ type: 'output_text', text: JSON.stringify(result) }],
          },
        ],
      }),
  });
  assert.ok(['full_llm', 'partial_llm'].includes(brief.mode));
  assert.ok(!brief.items.some(({ ruleId }) => ruleId === 'OBS-02'));
});

test('checks WebView builder templates across hunks and preserves interpolation and line anchors', async (t) => {
  const file = 'packages/kit/src/Pay.native.tsx';
  const source = [
    'function buildBridge(nonce: string): string {',
    '  return `',
    `    var nonce = \${JSON.stringify(nonce)};`,
    '    // console.log({ address }); try { run(); } catch {}',
    '    console.info({ address });',
    '    var note = "console.debug(seed); catch {}";',
    '    try { run(); } catch (error) {}',
    `    var host = \${(() => { console.warn("host log"); return "ok"; })()};`,
    `    console.log("browser"); \${console.log("host")};`,
    '  `;',
    '}',
    'const documentation = `',
    '  console.error({ address }); try { run(); } catch {}',
    '`;',
    'const script = useMemo(() => buildBridge("nonce"), []);',
    'const alias = script;',
    'const view = <WebView injectedJavaScriptBeforeContentLoaded={script} injectedJavaScript={alias} />;',
    'view?.injectJavaScript?.(`console.log("direct");`);',
    'const unused = `console.warn("ordinary template");`;',
    'const sample = "view.injectJavaScript(unused)";',
    '// view.injectJavaScript(unused);',
    'function other(unused: string) { view.injectJavaScript(unused); }',
    'function render() {',
    '  const help = () => { return `console.warn("ordinary help");`; };',
    '  return "true";',
    '}',
    'view.injectJavaScript(render());',
    'const address = lookupAddress();',
    'const serialized = () => `',
    '  /* preceding comment */',
    `  console.log(\${JSON.stringify(address)});`,
    `  console.log("safe"); useValue(\${JSON.stringify(address)});`,
    `  console.log("safe" /* \${JSON.stringify(address)} */);`,
    `  // console.log(\${JSON.stringify(address)});`,
    `  var example = "console.log(\${JSON.stringify(address)});";`,
    `  console.log(\${JSON.stringify(/* address */ nonce)});`,
    '  console.log(',
    `    \${JSON.stringify(address)}`,
    '  );',
    '  /*',
    `    console.log(\${JSON.stringify(address)});`,
    `  */ console.log("value is \${address}");`,
    `  console.log('value is \${JSON.stringify(`,
    '    address,',
    `  )}');`,
    `  // \${JSON.stringify(`,
    '    address,',
    `  )} console.log(\${JSON.stringify(address)});`,
    '`;',
    'view.injectJavaScript(serialized());',
  ];
  const { repoRoot, headSha } = commitScanFixture(t, file, source);
  const diffText = scanLineDiff(
    file,
    source,
    [3, 4, 5, 6, 7, 8, 9, 13, 18, 19, 24],
  );
  // The scanner must use the reviewed commit even when the working copy changes.
  fs.writeFileSync(path.join(repoRoot, file), 'export {};\n');
  const facts = extractArchFacts({ headSha, diffText }, { repoRoot });
  assert.deepEqual(
    facts.signals.rawConsoleHits.map(({ line }) => line),
    [5, 8, 9, 18],
  );
  assert.deepEqual(
    facts.signals.sensitiveLogHits.map(({ line }) => line),
    [5],
  );
  assert.deepEqual(facts.signals.silentCatchHits, [{ file, line: 7 }]);
  const brief = await analyzeArchWithModel(facts, selectTriggeredRules(facts), {
    apiKey: '',
  });
  const observations = buildInlineReviewComments(brief, facts.diffFiles).filter(
    ({ body }) => /onekey-pr-arch-brief-inline:OBS-0[23]:/.test(body),
  );
  assert.deepEqual(
    observations.map(({ path: name, line }) => [name, line]),
    [
      [file, 5],
      [file, 5],
    ],
  );

  const interpolationDiff = scanLineDiff(
    file,
    source,
    [31, 32, 33, 34, 35, 36, 37, 38, 41, 42, 43, 44, 45, 46, 47, 48],
  );
  const interpolated = extractArchFacts(
    { headSha, diffText: interpolationDiff },
    { repoRoot },
  );
  assert.deepEqual(
    interpolated.signals.rawConsoleHits.map(({ line }) => line),
    [31, 32, 33, 36, 37, 42, 43],
  );
  assert.deepEqual(
    interpolated.signals.sensitiveLogHits.map(({ line }) => line),
    [31, 37, 42, 43],
  );
  const interpolationBrief = await analyzeArchWithModel(
    interpolated,
    selectTriggeredRules(interpolated),
    { apiKey: '' },
  );
  for (const ruleId of ['OBS-02', 'OBS-03']) {
    assert.deepEqual(
      interpolationBrief.items.find((item) => item.ruleId === ruleId)
        ?.diffAnchor?.line,
      31,
    );
  }
  const argumentOnly = extractArchFacts(
    { headSha, diffText: scanLineDiff(file, source, [38, 44]) },
    { repoRoot },
  );
  assert.deepEqual(argumentOnly.signals.rawConsoleHits, []);
  assert.deepEqual(
    argumentOnly.signals.sensitiveLogHits.map(({ line }) => line),
    [38, 44],
  );
});

for (const { name, calls } of [
  {
    name: 'expression arrow parameter shadows an outer template',
    calls: [
      'const render = (script: string) => view.injectJavaScript(script);',
      'render("true");',
    ],
  },
  {
    name: 'unresolved destructured and rest parameters still shadow the outer template',
    calls: [
      'const fromObject = ({ text: script }) => view.injectJavaScript(script);',
      'const fromArray = ([script]) => view.injectJavaScript(script);',
      'const fromRest = (...script) => view.injectJavaScript(script[0]);',
      'fromObject({ text: "true" }); fromArray(["true"]); fromRest("true");',
    ],
  },
  {
    name: 'a return value does not inherit arguments from unrelated calls',
    calls: [
      'function identity(value: string) { return value; }',
      'const documentation = identity(script);',
      'view.injectJavaScript(identity("true"));',
      'view.injectJavaScript(identity());',
    ],
  },
]) {
  test(name, () => {
    const file = 'packages/kit/src/Injected.tsx';
    const source = ['const script = `console.warn({ address });`;', ...calls];
    const facts = extractArchFacts({
      diffText: scanLineDiff(
        file,
        source,
        source.map((_, index) => index + 1),
      ),
    });
    assert.deepEqual(facts.signals.rawConsoleHits, []);
    assert.deepEqual(facts.signals.sensitiveLogHits, []);
    const rules = selectTriggeredRules(facts);
    assert.ok(rules.every(({ id }) => id !== 'OBS-02' && id !== 'OBS-03'));
  });
}

test('shares reconverging WebView returns and preserves argument provenance', (t) => {
  const file = 'packages/kit/src/bridge.ts';
  const source = [
    'const injected = `console.info("injected");`;',
    'const unused = `console.info("unused");`;',
    'function build0(value) { function read() { return value; } return read(); }',
    ...Array.from(
      { length: 24 },
      (_, n) =>
        `function build${n + 1}(value) { if (flag) return build${n}(value); return build${n}(value); }`,
    ),
    'const docs = build24(unused);',
    'webview.executeJavaScript(build24(injected));',
  ];
  const { repoRoot, headSha } = commitScanFixture(t, file, source);
  const facts = extractArchFacts(
    { headSha, diffText: scanLineDiff(file, source, [1, 2]) },
    { repoRoot },
  );
  assert.deepEqual(
    facts.signals.rawConsoleHits.map(({ line }) => line),
    [1],
  );
});

test('traces separate calls through nested returns and a committed imported wrapper', async (t) => {
  const file = 'packages/kit/src/Injected.tsx';
  const source = [
    "import { forward as wrapper } from './wrapper';",
    'const first = `console.warn({ address });`;',
    'const second = `console.error({ address });`;',
    'const documentation = `console.log({ address });`;',
    'const identity = value => value;',
    'const render = (value: string) => view.injectJavaScript(wrapper(identity(value)));',
    'function recurse(value: string) { return recurse(value); }',
    'const docs = wrapper(documentation);',
    'const unused = wrapper(identity(documentation));',
    'const list = [render(first), render(second), render(first), render()];',
    'view.injectJavaScript(wrapper(identity(second)));',
    'view.injectJavaScript(recurse(documentation));',
    'const shadow = second => view.injectJavaScript(second)',
    'shadow("true")',
    'view.injectJavaScript(second);',
  ];
  const { repoRoot, headSha } = commitScanFixture(t, file, source, {
    'packages/kit/src/wrapper.ts': [
      'export const forward = (script: string) => pass(script);',
      'function pass(value: string) { return value; }',
    ],
  });
  const diffText = scanLineDiff(file, source, [2, 3, 4]);
  const scan = (sha) =>
    extractArchFacts({ headSha: sha, diffText }, { repoRoot });
  const facts = scan(headSha);
  for (const hits of [
    facts.signals.rawConsoleHits,
    facts.signals.sensitiveLogHits,
  ]) {
    assert.deepEqual(
      hits.map(({ line }) => line),
      [2, 3],
    );
  }
  const brief = await analyzeArchWithModel(facts, selectTriggeredRules(facts), {
    apiKey: '',
  });
  for (const ruleId of ['OBS-02', 'OBS-03']) {
    const anchor = brief.items.find(
      (item) => item.ruleId === ruleId,
    )?.diffAnchor;
    assert.equal(anchor?.path, file);
    assert.equal(anchor?.line, 2);
  }
  fs.writeFileSync(
    path.join(repoRoot, 'packages/kit/src/wrapper.ts'),
    'export function forward(value: string) { return "true"; }\n',
  );
  const git = (...args) =>
    execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' }).trim();
  git('commit', '-qam', 'Stop forwarding the injected argument');
  const changed = scan(git('rev-parse', 'HEAD'));
  assert.deepEqual(
    changed.signals.sensitiveLogHits.map(({ line }) => line),
    [3],
  );
  assert.notEqual(
    computeSemanticDigest(facts, []),
    computeSemanticDigest(changed, []),
  );
});

for (const [name, consumer] of [
  [
    'desktop method',
    [
      "import { SCRIPT as bridge } from './bridge';",
      'webviewEl?.executeJavaScript?.(bridge);',
    ],
  ],
  [
    'native wrapper parameter',
    [
      "import { SCRIPT as bridge } from './bridge';",
      'function injectScript(id: string, script: string) {',
      '  wrapper(id)?.injectJavaScript?.(script);',
      '}',
      'injectScript(tabId, bridge);',
    ],
  ],
  [
    'unrelated module with the same symbol',
    [
      "import { SCRIPT as bridge } from './other';",
      'webviewEl?.executeJavaScript?.(bridge);',
    ],
  ],
]) {
  test(`follows exported browser scripts through a committed ${name}`, async (t) => {
    const file = 'packages/kit/src/bridge.ts';
    const source = [
      'const address = lookupAddress();',
      'export const SCRIPT = `',
      '  window.request().catch(function(){});',
      '  console.warn({ address });',
      `  console.warn(\${JSON.stringify(address)});`,
      '`;',
      `export const TEXT = \`console.warn(\${JSON.stringify(address)});\`;`,
    ];
    const { repoRoot, headSha } = commitScanFixture(t, file, source, {
      'packages/kit/src/consumer.tsx': consumer,
      'packages/kit/src/other.ts': ['export const SCRIPT = "true";'],
    });
    const diffText = scanLineDiff(file, source, [3, 5, 7]);
    const facts = extractArchFacts({ headSha, diffText }, { repoRoot });
    const injected = name !== 'unrelated module with the same symbol';
    assert.deepEqual(
      facts.signals.rawConsoleHits.map(({ line }) => line),
      injected ? [5] : [],
    );
    assert.deepEqual(
      facts.signals.sensitiveLogHits.map(({ line }) => line),
      injected ? [5] : [],
    );
    assert.deepEqual(
      facts.signals.silentCatchHits,
      injected ? [{ file, line: 3 }] : [],
    );
    if (injected) {
      const brief = await analyzeArchWithModel(
        facts,
        selectTriggeredRules(facts),
        {
          apiKey: '',
        },
      );
      for (const ruleId of ['OBS-02', 'OBS-03']) {
        const { path: anchorPath, line } = brief.items.find(
          (item) => item.ruleId === ruleId,
        ).diffAnchor;
        assert.deepEqual({ file: anchorPath, line }, { file, line: 5 });
      }
      const git = (...args) =>
        execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' }).trim();
      fs.writeFileSync(
        path.join(repoRoot, 'packages/kit/src/consumer.tsx'),
        'export {};\n',
      );
      git('commit', '-qam', 'Remove the injection call');
      const unmatched = extractArchFacts(
        { diffText, headSha: git('rev-parse', 'HEAD') },
        { repoRoot },
      );
      assert.deepEqual(unmatched.signals.rawConsoleHits, []);
      assert.equal(unmatched.scanCoverage.status, 'complete');
      assert.notEqual(
        computeSemanticDigest(facts, []),
        computeSemanticDigest(unmatched, []),
      );
    }
    assert.deepEqual(facts.scanCoverage, { status: 'complete', reasons: [] });
  });
}

for (const [extension, parameter] of [
  ['java', 'Exception error'],
  ['kt', 'error: Exception'],
]) {
  test(`triggers OBS-01 for small ${extension} changes with an empty catch`, (t) => {
    const file = `Loader.${extension}`;
    const source = [
      '/*',
      `try { load(); } catch (${parameter}) {}`,
      '*/',
      `try { load(); } catch (${parameter}) { report(error); }`,
      `try { load(); } catch (${parameter}) {`,
      '}',
      `log("catch (${parameter}) {}"); // ignored example`,
      'console.log("JS-only channel");',
    ];
    const { repoRoot, headSha } = commitScanFixture(t, file, source);
    const diffText = scanLineDiff(file, source, [2, 4, 6, 7, 8]);
    const facts = extractArchFacts({ headSha, diffText }, { repoRoot });
    assert.ok(facts.prodAdditions < 40);
    assert.deepEqual(facts.signals.silentCatchHits, [{ file, line: 6 }]);
    assert.deepEqual(facts.signals.rawConsoleHits, []);
    assert.deepEqual(
      selectTriggeredRules(facts).find(({ id }) => id === 'OBS-01')?.files,
      [file],
    );
  });
}

test('uses the committed HTML blob for script context across diff hunks', (t) => {
  const file = 'packages/kit/src/page.html';
  const source = [
    '<script type="module">',
    'console.log("first change");',
    'console.log("unchanged");',
    'console.info("second change"); try { run(); } catch {}',
    '</script>',
    '<p>console.log("HTML text");</p>',
  ];
  const { repoRoot, headSha } = commitScanFixture(t, file, source);
  const lines = [2, 4, 6].map((line) => ({ line, text: source[line - 1] }));
  const diffText = [
    `diff --git a/${file} b/${file}`,
    ...lines.flatMap(({ line, text }) => [
      `@@ -${line},0 +${line} @@`,
      `+${text}`,
    ]),
  ].join('\n');
  const { signals } = extractArchFacts({ headSha, diffText }, { repoRoot });
  assert.deepEqual(signals.rawConsoleHits, [
    { file, line: 2, snippet: source[1] },
    { file, line: 4, snippet: source[3] },
  ]);
  assert.deepEqual(signals.silentCatchHits, [{ file, line: 4 }]);
  assert.deepEqual(
    extractArchFacts({ diffText }, { repoRoot }).signals.rawConsoleHits,
    [],
  );
  const mismatchedDiff = diffText.replace(
    lines[0].text,
    'console.log("diff mismatch");',
  );
  assert.deepEqual(
    extractArchFacts({ headSha, diffText: mismatchedDiff }, { repoRoot })
      .signals.rawConsoleHits,
    [],
  );
});

test('uses the matching JavaScript blob when a changed template starts before the hunk', (t) => {
  const file = 'packages/kit/src/page.ts';
  const source = [
    'const message = `example',
    'console.log("template text"); try { run(); } catch {}',
    '`;',
    'console.info(message); try { run(); } catch {}',
  ];
  const { repoRoot, headSha } = commitScanFixture(t, file, source);
  const diffText = [
    `diff --git a/${file} b/${file}`,
    '@@ -2,0 +2 @@',
    `+${source[1]}`,
    '@@ -4,0 +4 @@',
    `+${source[3]}`,
  ].join('\n');
  const { signals } = extractArchFacts({ headSha, diffText }, { repoRoot });
  assert.deepEqual(signals.rawConsoleHits, [
    { file, line: 4, snippet: source[3] },
  ]);
  assert.deepEqual(signals.silentCatchHits, [{ file, line: 4 }]);
  assert.deepEqual(
    extractArchFacts({ headSha, diffText }).scanCoverage.reasons,
    [{ reason: 'source_context_unavailable', count: 1 }],
  );
});

for (const [name, reason, size] of [
  ['at the byte limit', null, 1024 * 1024],
  ['just over the byte limit', 'source_too_large', 1024 * 1024 + 1],
  ['beyond the Git output buffer', 'source_too_large', 1024 * 1024 + 128],
  ['binary', 'source_binary'],
  ['unreadable', 'source_read_failed'],
  ['mismatched', 'source_diff_mismatch'],
  ['without a pinned checkout', 'source_context_unavailable'],
]) {
  test(`reports committed HTML coverage when source is ${name}`, (t) => {
    const file = 'packages/kit/src/page.html';
    const source = ['<script>', 'console.log("fixture");', '</script>'];
    const diffText = scanLineDiff(file, source, [2]);
    if (size) {
      const bytes = Buffer.byteLength(`${source.join('\n')}\n`);
      source.push(' '.repeat(size - bytes - 1));
    }
    if (name === 'binary') source.push('\0');
    if (name === 'mismatched') source[1] = 'run();';
    const { repoRoot, headSha } = commitScanFixture(t, file, source);
    const facts = extractArchFacts(
      { diffText, headSha: name === 'unreadable' ? '0'.repeat(40) : headSha },
      { repoRoot: name === 'without a pinned checkout' ? null : repoRoot },
    );
    assert.equal(facts.signals.rawConsoleHits.length, reason ? 0 : 1);
    assert.equal(facts.scanCoverage.status, reason ? 'incomplete' : 'complete');
    assert.deepEqual(
      facts.scanCoverage.reasons,
      reason ? [{ reason, count: 1 }] : [],
    );
  });
}

test('reports failed consumer searches and recovers the injection finding when the object is available', (t) => {
  const file = 'packages/kit/src/bridge.ts';
  const consumer = 'packages/kit/src/consumer.ts';
  const source = ['export const SCRIPT = `', 'console.log("fixture");', '`;'];
  const { repoRoot, headSha } = commitScanFixture(t, file, source, {
    [consumer]: [
      'import { SCRIPT } from "./bridge";',
      'webview.executeJavaScript(SCRIPT);',
    ],
  });
  const pr = { headSha, diffText: scanLineDiff(file, source, [2]) };
  const scan = () => extractArchFacts(pr, { repoRoot });
  const before = scan();
  assert.equal(before.scanCoverage.status, 'complete');
  assert.deepEqual(
    before.signals.rawConsoleHits.map(({ line }) => line),
    [2],
  );

  // Keep the temporary tree and the changed blob readable while grep encounters a missing object.
  const oid = execFileSync('git', ['rev-parse', `HEAD:${consumer}`], {
    cwd: repoRoot,
    encoding: 'utf8',
  }).trim();
  const object = path.join(
    repoRoot,
    '.git',
    'objects',
    oid.slice(0, 2),
    oid.slice(2),
  );
  const backup = `${object}.fixture`;
  fs.renameSync(object, backup);
  const degraded = scan();
  assert.deepEqual(degraded.signals.rawConsoleHits, []);
  assert.deepEqual(degraded.scanCoverage.reasons, [
    { reason: 'consumer_search_failed', count: 1 },
  ]);
  assert.ok(degraded.scanAffectedPaths.has(file));

  fs.renameSync(backup, object);
  const restored = scan();
  assert.deepEqual(restored.scanCoverage, before.scanCoverage);
  assert.deepEqual(
    restored.signals.rawConsoleHits,
    before.signals.rawConsoleHits,
  );
});

test('reports an unavailable import without counting ordinary suffix probes', (t) => {
  const file = 'packages/kit/src/bridge.ts';
  const wrapper = 'packages/kit/src/forward.tsx';
  const source = ['export const SCRIPT = `', 'console.log("fixture");', '`;'];
  const wrapperSource =
    'export function forward(script: string) { return script; }';
  const { repoRoot, headSha } = commitScanFixture(t, file, source, {
    'packages/kit/src/consumer.ts': [
      'import { SCRIPT } from "./bridge";',
      'import { forward } from "./forward";',
      'webview.executeJavaScript(forward(SCRIPT));',
    ],
    [wrapper]: [wrapperSource, ' '.repeat(1024 * 1024)],
  });
  const diffText = scanLineDiff(file, source, [2]);
  const unavailable = extractArchFacts({ headSha, diffText }, { repoRoot });
  assert.deepEqual(unavailable.signals.rawConsoleHits, []);
  assert.deepEqual(unavailable.scanCoverage.reasons, [
    { reason: 'source_too_large', count: 1 },
  ]);
  assert.ok(unavailable.scanAffectedPaths.has(file));

  const restoredHead = commitScanSources(repoRoot, {
    [wrapper]: [wrapperSource],
  });
  const restored = extractArchFacts(
    { headSha: restoredHead, diffText },
    { repoRoot },
  );
  assert.deepEqual(restored.scanCoverage, { status: 'complete', reasons: [] });
  assert.deepEqual(
    restored.signals.rawConsoleHits.map(({ line }) => line),
    [2],
  );
});

test('uses conservative diff fallbacks and never exposes paths in coverage diagnostics', (t) => {
  const repoRoot = createFixtureRepo(t, { initGit: false });
  const contextPath = path.join(repoRoot, 'context.json');
  const file = 'packages/kit/src/fixture-private-marker/page.html';
  const partialDiff = scanLineDiff(file, ['<script>', 'run();'], [2]);
  const diffText = [
    partialDiff,
    ...Array.from({ length: 65 }, (_, index) =>
      scanLineDiff(`page${index}.html`, ['<script>', 'run();'], [2]),
    ),
    `diff --git a/${file} b/${file}`,
    '@@ -1 +1,3 @@',
    ' <script>',
    '+console.log("fixture");',
    '+</script>',
  ].join('\n');
  const facts = extractArchFacts({ diffText });
  assert.deepEqual(
    facts.signals.rawConsoleHits.map(({ line }) => line),
    [2],
  );
  assert.deepEqual(facts.scanCoverage.reasons, [
    { reason: 'source_context_unavailable', count: 64, truncated: true },
  ]);
  const duplicateOnly = extractArchFacts({
    diffText: [partialDiff, partialDiff].join('\n'),
  });
  assert.deepEqual(duplicateOnly.scanCoverage.reasons, [
    { reason: 'source_context_unavailable', count: 1 },
  ]);

  fs.writeFileSync(contextPath, JSON.stringify({ diffText }));
  const { stdout, stderr, status } = spawnSync(
    process.execPath,
    [
      path.join(__dirname, 'pr-arch-brief.js'),
      '--context',
      contextPath,
      '--layer-a-only',
    ],
    { encoding: 'utf8' },
  );
  assert.equal(status, 0);
  assert.equal(
    stderr,
    '[pr-arch-brief] Static scan coverage incomplete: source_context_unavailable=64+\n',
  );
  assert.match(stdout, /静态扫描覆盖.*不完整.*source_context_unavailable=64\+/);
  const { health, summary, gateSignals } = parseArchBriefComment(stdout);
  assert.equal(health.status, 'degraded');
  assert.equal(health.reason, 'static_scan_incomplete');
  assert.doesNotMatch(
    JSON.stringify(health.scanCoverage),
    /fixture-private-marker/,
  );
  assert.equal(summary.scanCoverageStatus, 'incomplete');
  assert.equal(gateSignals.recommendedAction, 'block_hard_redline');
});

test('defers prior findings when the files API provides only patch headers', async () => {
  const file = 'packages/kit/src/theme.ts';
  const analyze = (facts, cache) =>
    analyzeArchWithModel(facts, selectTriggeredRules(facts), {
      apiKey: '',
      layerAOnly: true,
      cache,
    });
  const previous = await analyze(
    extractArchFacts({
      diffText: scanLineDiff(file, ['console.log(theme);'], [1]),
    }),
  );
  const header = `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}`;
  const missing = extractArchFacts({ diffText: header });
  assert.deepEqual(missing.scanCoverage.reasons, [
    { reason: 'source_patch_missing', count: 1 },
  ]);
  assert.ok(missing.scanAffectedPaths.has(file));
  const degraded = await analyze(missing, previous);
  assert.equal(
    degraded.ledger.find(({ ruleId }) => ruleId === 'OBS-02').state,
    'DEFERRED',
  );
  assert.ok(!degraded.gateSignals.resolvedFixes.includes('OBS-02'));

  const files = [
    { path: file, additions: 0, deletions: 0 },
    { path: 'removed.ts', status: 'removed', additions: 0, deletions: 1 },
    { path: 'notes.md', additions: 1 },
  ];
  assert.equal(
    extractArchFacts({ files, diffText: header }).scanCoverage.status,
    'complete',
  );
  files.push({ path: 'omitted.swift', additions: 1 });
  const partial = extractArchFacts({ files, diffText: header });
  assert.deepEqual([...partial.scanAffectedPaths], ['omitted.swift']);
  const truncated = extractArchFacts({
    files: [{ path: file, additions: 2 }],
    diffText: scanLineDiff(file, ['run();'], [1]),
  });
  assert.ok(truncated.scanAffectedPaths.has(file));
});

test('invalidates complete and degraded caches and rechecks deferred findings after recovery', async (t) => {
  const file = 'packages/kit/src/page.html';
  const source = ['<script>', 'console.log("fixture");', '</script>'];
  const { repoRoot, headSha } = commitScanFixture(t, file, source);
  const analyze = (facts, cache) =>
    analyzeArchWithModel(facts, selectTriggeredRules(facts), {
      apiKey: '',
      layerAOnly: true,
      cache,
    });
  const pr = { headSha, diffText: scanLineDiff(file, source, [2]) };
  const complete = extractArchFacts(pr, { repoRoot });
  const incomplete = extractArchFacts(pr);
  const previous = await analyze(complete);
  const { findingKey } = previous.ledger.find(
    ({ ruleId }) => ruleId === 'OBS-02',
  );
  assert.equal(previous.health.status, 'skipped');
  assert.match(renderArchBriefComment(previous), /静态扫描覆盖.*完整/);
  assert.equal((await analyze(complete, previous)).cacheHitType, 'exact');
  const unrelated = buildFindingKey('XPLAT-04', 'packages/kit/src/other.ts');
  previous.ledger.push({
    findingKey: unrelated,
    ruleId: 'XPLAT-04',
    path: 'packages/kit/src/other.ts',
    state: 'OPEN',
  });

  const degraded = await analyze(incomplete, previous);
  assert.notEqual(degraded.cached, true);
  assert.equal(degraded.fallbackReason, 'layer_a_only_flag');
  assert.equal(
    degraded.ledger.find((entry) => entry.findingKey === findingKey).state,
    'DEFERRED',
  );
  assert.equal(
    degraded.ledger.find((entry) => entry.findingKey === unrelated).state,
    'FIXED',
  );
  assert.ok(!degraded.gateSignals.resolvedFixes.includes('OBS-02'));
  const degradedAgain = await analyze(incomplete, degraded);
  assert.notEqual(degradedAgain.cached, true);
  assert.equal(
    degradedAgain.ledger.find((entry) => entry.findingKey === findingKey).state,
    'DEFERRED',
  );

  const restored = await analyze(complete, degradedAgain);
  assert.notEqual(restored.cached, true);
  assert.equal(
    restored.ledger.find((entry) => entry.findingKey === findingKey).state,
    'OPEN',
  );
  source[1] = 'run();';
  const fixedPr = {
    headSha: commitScanSources(repoRoot, { [file]: source }),
    diffText: scanLineDiff(file, source, [2]),
  };
  const fixedFacts = extractArchFacts(fixedPr, { repoRoot });
  const fixed = await analyze(fixedFacts, degradedAgain);
  assert.equal(
    fixed.ledger.find((entry) => entry.findingKey === findingKey).state,
    'FIXED',
  );
  assert.notEqual(
    fixed.semanticDigest,
    (await analyze(extractArchFacts(fixedPr))).semanticDigest,
  );
});

for (const extension of ['js', 'ts', 'html']) {
  test(`distinguishes JavaScript regex, division and template text in ${extension}`, () => {
    const file = `apps/ext/src/page.${extension}`;
    const script = [
      String.raw`const url = /https?:\/\//; console.log(url); try { run(); } catch {}`,
      String.raw`if (ready) /[/*]/.test(url); console.info(url); try { run(); } catch {}`,
      'const ratio = value / divisor; console.warn(ratio); // console.debug("comment"); catch {}',
      'const example = /console.log(1); catch {}/;',
      'const message = `example',
      'console.debug("template text"); try { run(); } catch {}',
      `  \${\`nested \${console.error("interpolation")}\`} example`,
      'console.debug("still template text"); catch {}`; console.info("after template"); try { run(); } catch {}',
    ];
    const offset = Number(extension === 'html');
    const source = offset ? ['<script>', ...script, '</script>'] : script;
    const diffText = [
      `diff --git a/${file} b/${file}`,
      `@@ -0,0 +1,${source.length} @@`,
      ...source.map((line) => `+${line}`),
    ].join('\n');
    const { signals } = extractArchFacts({ diffText });
    assert.deepEqual(
      signals.rawConsoleHits.map(({ file: hitFile, line }) => [hitFile, line]),
      [1, 2, 3, 7, 8].map((line) => [file, line + offset]),
    );
    assert.deepEqual(
      signals.silentCatchHits,
      [1, 2, 8].map((line) => ({ file, line: line + offset })),
    );
  });
}

for (const extension of ['js', 'ts', 'html']) {
  test(`recognizes regex after statement blocks and masks continued strings in ${extension}`, () => {
    const file = `apps/ext/src/page.${extension}`;
    const script = [
      String.raw`function run() {} /https?:\/\//.test(url); console.info(url); try { run(); } catch {}`,
      String.raw`if (ready) {} /[/*]/.test(value); console.log(value); try { run(); } catch {}`,
      'const ratio = function () {} / console.warn(2) / 2; try { run(); } catch {}',
      'const other = { value: 8 } / console.info(2) / 2;',
      "const single = 'example\\",
      'console.log(1); try { run(); } catch {}\\',
      "end'; console.info(single); try { run(); } catch {}",
      'const double = "example\\',
      'console.info("ignored"); try { run(); } catch {}\\'.replaceAll(
        '"',
        '\\"',
      ),
      'end"; console.info(double); try { run(); } catch {}',
      String.raw`label: {} /[/*]/.test(value); console.info(value);`,
      'run()',
      String.raw`{} /[/*]/.test(value); console.info(value);`,
      ...(extension === 'ts'
        ? [
            String.raw`export async function read(): Promise<void> {} /[/*]/.test(value); console.info(value);`,
            String.raw`function record(): { count: number } { return { count: 1 }; } /[/*]/.test(value); console.info(value);`,
          ]
        : []),
    ];
    const offset = Number(extension === 'html');
    const source = offset ? ['<script>', ...script, '</script>'] : script;
    const diffText = [
      `diff --git a/${file} b/${file}`,
      `@@ -0,0 +1,${source.length} @@`,
      ...source.map((line) => `+${line}`),
    ].join('\n');
    const { signals } = extractArchFacts({ diffText });
    const expectedLogs = [1, 2, 3, 4, 7, 10, 11, 13];
    if (extension === 'ts') expectedLogs.push(14, 15);
    assert.deepEqual(
      signals.rawConsoleHits.map(({ line }) => line),
      expectedLogs.map((line) => line + offset),
    );
    assert.deepEqual(
      signals.silentCatchHits,
      [1, 2, 3, 7, 10].map((line) => ({ file, line: line + offset })),
    );
  });
}

test('decodes executable script types and skips classic HTML-style JavaScript comments', () => {
  const file = 'apps/ext/src/page.html';
  const source = [
    '<script type="text&#47;javascript">',
    '<!-- console.info({ mnemonic }); try { run(); } catch {}',
    '  /* classic comment */ --> console.info({ mnemonic }); try { run(); } catch {}',
    'console.log("classic"); try { run(); } catch {}',
    '</script>',
    '<script TYPE=&#109odule>console.info("module"); try { run(); } catch {}</script>',
    '<script type="text&sol;javascript">console.info("named");</script>',
    '<script language="java&#x73;cript">console.info("language");</script>',
    '<script type="application&#47;json">console.info("data"); try { run(); } catch {}</script>',
    '<script type="text&#47;javascript" src="external.js">console.info("external");</script>',
    '<script type="&nbsp;module">console.info("not HTML whitespace");</script>',
  ];
  const diffText = [
    `diff --git a/${file} b/${file}`,
    `@@ -0,0 +1,${source.length} @@`,
    ...source.map((line) => `+${line}`),
  ].join('\n');
  const { signals } = extractArchFacts({ diffText });
  assert.deepEqual(
    signals.rawConsoleHits.map(({ line }) => line),
    [4, 6, 7, 8],
  );
  assert.deepEqual(
    signals.silentCatchHits,
    [4, 6].map((line) => ({ file, line })),
  );
  assert.deepEqual(signals.sensitiveLogHits, []);
});

for (const extension of ['tsx', 'html']) {
  test(`anchors executable code beside comments at the original lines in ${extension}`, async () => {
    const file = `apps/ext/src/page.${extension}`;
    const html = extension === 'html';
    const source = [
      html ? '<script>' : 'function run() {}',
      '/* leading comment */ console.log({ address }); try { run(); } catch {}',
      'run(); // console.warn({ address }); try { run(); } catch {}',
      'run(); /* console.warn({ address }); catch {} */',
      '/* across lines',
      '*/ console.info({ address }); try { run(); } catch {}',
      'const message = "console.debug({ address }); catch {}";',
      'try { run(); } catch {',
      '  /* explanation only */',
      '}',
      html
        ? '</script>'
        : 'const view = <View>{/* console.info({ address }); catch {} */}</View>;',
    ];
    const diffText = [
      `diff --git a/${file} b/${file}`,
      `@@ -0,0 +1,${source.length} @@`,
      ...source.map((line) => `+${line}`),
    ].join('\n');
    const facts = extractArchFacts({ diffText });
    const { signals } = facts;
    assert.deepEqual(signals.rawConsoleHits, [
      {
        file,
        line: 2,
        snippet: 'console.log({ address }); try { run(); } catch {}',
      },
      {
        file,
        line: 6,
        snippet: 'console.info({ address }); try { run(); } catch {}',
      },
    ]);
    assert.deepEqual(signals.silentCatchHits, [
      { file, line: 2 },
      { file, line: 6 },
      { file, line: 8 },
    ]);
    assert.deepEqual(
      signals.sensitiveLogHits.map(({ line }) => line),
      [2, 6],
    );

    const brief = await analyzeArchWithModel(
      facts,
      selectTriggeredRules(facts),
      { apiKey: '' },
    );
    const inline = buildInlineReviewComments(brief, facts.diffFiles);
    const observations = inline.filter(({ body }) =>
      /onekey-pr-arch-brief-inline:OBS-0[123]:/.test(body),
    );
    assert.deepEqual(
      observations
        .map(({ body, line }) => [body.match(/OBS-0[123]/)[0], line])
        .toSorted(),
      [
        ['OBS-01', 2],
        ['OBS-02', 2],
        ['OBS-03', 2],
      ],
    );

    const commentOnlyDiff = [
      `diff --git a/${file} b/${file}`,
      `@@ -1,${source.length - 1} +1,${source.length} @@`,
      ...source.map((line, index) => `${index === 8 ? '+' : ' '}${line}`),
    ].join('\n');
    assert.deepEqual(
      extractArchFacts({ diffText: commentOnlyDiff }).signals.silentCatchHits,
      [],
    );
  });
}

test('semantic digest invalidates when extracted signal files change on the same diff', () => {
  const diffText = [
    'diff --git a/docs/guide.md b/docs/guide.md',
    '@@ -0,0 +1 @@',
    '+console.log("example");',
  ].join('\n');
  const factsFiltered = extractArchFacts({
    title: 'docs: add guide',
    body: 'guide',
    diffText,
  });
  const factsLegacy = {
    ...factsFiltered,
    signals: {
      ...factsFiltered.signals,
      rawConsoleFiles: ['docs/guide.md'],
    },
  };
  const rules = selectTriggeredRules(factsFiltered);
  assert.notEqual(
    computeSemanticDigest(factsFiltered, rules),
    computeSemanticDigest(factsLegacy, rules),
  );

  const file = 'apps/ext/src/page.html';
  const diff = [
    `diff --git a/${file} b/${file}`,
    '@@ -0,0 +1,4 @@',
    '+<script>',
    '+console.log({ address });',
    '+console.log({ balance });',
    '+</script>',
  ].join('\n');
  const executable = extractArchFacts({ diffText: diff });
  const executableRules = selectTriggeredRules(executable);
  for (const key of ['rawConsoleHits', 'sensitiveLogHits']) {
    const fewerHits = {
      ...executable,
      signals: {
        ...executable.signals,
        [key]: executable.signals[key].slice(0, 1),
      },
    };
    assert.notEqual(
      computeSemanticDigest(executable, executableRules),
      computeSemanticDigest(fewerHits, executableRules),
      key,
    );
  }
});

test('keeps static redlines and unanswered privacy and security checks', async () => {
  const logging = 'packages/components/src/actions/fixture.ts';
  const restricted = 'packages/kit-bg/src/fixture.ts';
  const security = 'packages/core/src/secret/fixture.ts';
  const diffText = [
    `diff --git a/${restricted} b/${restricted}`,
    '@@ -0,0 +1 @@',
    "+import { hd } from '@onekeyfe/hd-core';",
    `diff --git a/${logging} b/${logging}`,
    '@@ -0,0 +1,2 @@',
    "+console.log('fixture');",
    '+defaultLogger.info({ address });',
    `diff --git a/${security} b/${security}`,
    '@@ -0,0 +1 @@',
    '+export const fixture = true;',
  ].join('\n');
  const facts = extractArchFacts({ diffText });
  const rules = selectTriggeredRules(facts);
  const result = {
    summary: { oneLineIntent: 'fixture', overallRisk: 'LOW' },
    contextForFinders: {},
    items: [
      { ruleId: 'XPLAT-04', status: 'PASS', files: [restricted] },
      { ruleId: 'OBS-02', status: 'FAIL', files: [logging], diffAnchor: null },
    ],
  };
  const brief = await analyzeArchWithModel(facts, rules, {
    apiKey: 'fixture',
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        status: 'completed',
        output: [
          {
            type: 'message',
            role: 'assistant',
            content: [{ type: 'output_text', text: JSON.stringify(result) }],
          },
        ],
      }),
    }),
  });
  const items = new Map(brief.items.map((item) => [item.ruleId, item]));
  assert.equal(items.get('XPLAT-04').status, 'FAIL');
  assert.equal(items.get('OBS-02').status, 'FAIL');
  assert.equal(items.get('OBS-03').status, 'NEEDS_VERIFY');
  assert.equal(items.get('OBS-04').status, 'NEEDS_VERIFY');
  assert.equal(items.get('OBS-04').diffAnchor, null);
  assert.equal(buildInlineReviewComments(brief, facts.diffFiles).length, 3);
});

test('CLI marks a concrete privacy lead for publication on a low-risk PR', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-arch-privacy-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const input = path.join(dir, 'context.json');
  const output = path.join(dir, 'brief.json');
  const file = 'packages/kit/src/views/fixture.ts';
  for (const [line, publish] of [
    ['defaultLogger.info({ address });', true],
    ["defaultLogger.info('fixture');", false],
  ]) {
    const diffText = [
      `diff --git a/${file} b/${file}`,
      '@@ -0,0 +1 @@',
      `+${line}`,
    ].join('\n');
    fs.writeFileSync(input, JSON.stringify({ diffText }), 'utf8');
    execFileSync(process.execPath, [
      path.join(__dirname, 'pr-arch-brief.js'),
      '--context',
      input,
      '--layer-a-only',
      '--out-json',
      output,
    ]);
    const brief = JSON.parse(fs.readFileSync(output, 'utf8'));
    assert.equal(brief.summary.overallRisk, 'LOW');
    assert.equal(brief.hasAnchoredPrivacyLead, publish);
  }
});

function createFixtureRepo(t, { initGit = true } = {}) {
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
  if (initGit) {
    execFileSync('git', ['init', '-q'], { cwd: repo });
    execFileSync('git', ['config', 'user.email', 'test@onekey.so'], {
      cwd: repo,
    });
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repo });
    execFileSync('git', ['add', 'packages'], { cwd: repo });
    execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd: repo });
  }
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
  const { repoRoot, headSha } = commitScanFixture(
    t,
    'packages/kit-bg/src/dbs/simple/entity/SimpleDbEntityEarn.ts',
    [
      'export class SimpleDbEntityEarn {}',
      'export const store = "onekey-app-storage-v1";',
    ],
    {
      'packages/components/src/actions/SegmentControl/index.tsx': [
        'export function SegmentControl() { return null; }',
        'export const compact = true;',
      ],
    },
  );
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
      headRefOid: headSha,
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
                name: 'read_pr_diff',
                arguments: JSON.stringify({
                  path: 'packages/components/src/actions/SegmentControl/index.tsx',
                  startLine: 1,
                  endLine: 8,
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
                    items: triggered.map((rule) => {
                      if (rule.id === 'STOR-01') {
                        return {
                          ruleId: 'STOR-01',
                          status: 'FAIL',
                          severity: 'P1',
                          owner: 'fixer',
                          files: [
                            'packages/kit-bg/src/dbs/simple/entity/SimpleDbEntityEarn.ts',
                          ],
                          diffAnchor: {
                            path: 'packages/kit-bg/src/dbs/simple/entity/SimpleDbEntityEarn.ts',
                            line: 2,
                            side: 'RIGHT',
                            quote:
                              'export const store = "onekey-app-storage-v1";',
                          },
                          changeEvidence: '新增实体指向已有的共享存储。',
                          finding: 'SimpleDbEntityEarn 写入共享大 MMKV。',
                          directive:
                            '迁移到独立 MMKV instance 或 SQLite tableStore。',
                          questionForFinder: null,
                          decisionQuestion: null,
                          verifyHint: '检查 onekey-app-storage-v1 冻结规则。',
                        };
                      }
                      if (rule.id === 'XPLAT-03') {
                        return {
                          ruleId: 'XPLAT-03',
                          status: 'NEEDS_VERIFY',
                          severity: 'P1',
                          owner: 'finder',
                          files: [
                            'packages/components/src/actions/SegmentControl/index.tsx',
                          ],
                          diffAnchor: {
                            path: 'packages/components/src/actions/SegmentControl/index.tsx',
                            line: 2,
                            side: 'RIGHT',
                            quote: 'export const compact = true;',
                          },
                          changeEvidence:
                            '新增共享组件的 compact 选项，需要核对调用方。',
                          finding: '修改了公共 SegmentControl 样式。',
                          directive: null,
                          questionForFinder:
                            '检查 Swap / Market / Wallet 调用方布局是否回归。',
                          decisionQuestion: null,
                          verifyHint: '全仓搜索 SegmentControl 调用方。',
                        };
                      }
                      if (rule.id === 'SCOPE-01') {
                        return {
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
                        };
                      }
                      return {
                        ruleId: rule.id,
                        status: 'PASS',
                        severity: 'P2',
                        owner: rule.defaultOwner,
                        files: rule.files,
                        finding: `${rule.title} 通过检查。`,
                        directive: null,
                        questionForFinder: null,
                        decisionQuestion: null,
                        verifyHint: '无额外动作。',
                      };
                    }),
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
  assert.match(
    requests[1].input.at(-1).output,
    /\[head:2\] \+export const compact/,
  );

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
  const inlineComments = buildInlineReviewComments(
    cachedBrief,
    facts.diffFiles,
  );
  assert.equal(inlineComments.length, 2);
  assert.equal(inlineComments[1].line, 2);
  assert.match(inlineComments[1].body, /XPLAT-03:NEEDS_VERIFY/);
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

  const incomplete = extractArchFacts(
    { headSha: '0'.repeat(40), diffText },
    { repoRoot },
  );
  const rateLimited = await analyzeArchWithModel(incomplete, triggered, {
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
  assert.equal(rateLimited.health.reason, 'api_rate_limited');
  assert.deepEqual(rateLimited.health.scanCoverage.reasons, [
    { reason: 'source_read_failed', count: 1 },
  ]);
});

test('git repo tools exclude untracked local credentials, fail closed without git, and support brace globs', async (t) => {
  const nonGitDir = createFixtureRepo(t, { initGit: false });
  assert.equal(createRepoTools(nonGitDir), null);

  const repoRoot = createFixtureRepo(t);
  assert.equal(
    createRepoTools(repoRoot, { commitRef: 'nonexistent-ref' }),
    null,
  );

  fs.mkdirSync(path.join(repoRoot, 'development/perf-ci'), { recursive: true });
  fs.writeFileSync(
    path.join(repoRoot, 'development/perf-ci/config.local.json'),
    '{"webhook":"SLACK_LOCAL_SECRET_TOKEN"}\n',
  );

  const tools = createRepoTools(repoRoot);
  const signal = new AbortController().signal;

  const committed = await tools.call(
    'read_file_lines',
    { path: 'packages/core/src/secret/bip32.ts', startLine: 1, endLine: 3 },
    signal,
  );
  assert.match(committed, /1: export function deriveKey/);

  const untrackedRead = await tools.call(
    'read_file_lines',
    { path: 'development/perf-ci/config.local.json', startLine: 1, endLine: 3 },
    signal,
  );
  assert.match(untrackedRead, /denied/i);

  const untrackedSearch = await tools.call(
    'search_code',
    { query: 'SLACK_LOCAL_SECRET_TOKEN', glob: null },
    signal,
  );
  assert.equal(untrackedSearch, 'No matches');

  const rootDir = await tools.call('list_dir', { path: '.' }, signal);
  assert.equal(rootDir, 'packages/');

  // #6: trailing slash returned by list_dir is accepted on reuse.
  const subDir = await tools.call('list_dir', { path: 'packages/' }, signal);
  assert.match(subDir, /core\//);

  // #5: filename-only glob matches nested files in committed tree.
  const filenameGlobSearch = await tools.call(
    'search_code',
    { query: 'deriveKey', glob: '*.ts' },
    signal,
  );
  assert.match(
    filenameGlobSearch,
    /packages\/core\/src\/secret\/bip32\.ts:1: export function deriveKey/,
  );

  // #1/#4: scoped path glob matches cleanly without null bytes.
  const scopedSearch = await tools.call(
    'search_code',
    { query: 'deriveKey', glob: 'packages/core/**/*.ts' },
    signal,
  );
  assert.equal(scopedSearch.includes('\0'), false);
  assert.match(scopedSearch, /packages\/core\/src\/secret\/bip32\.ts:1:/);

  // Brace globs (not expanded by git :(glob)) work for directory, recursive, basename, and package alternations.
  for (const braceGlob of [
    'packages/core/src/secret/*.{ts,tsx}',
    '**/*.{ts,tsx}',
    '*.{ts,tsx}',
    'packages/{core,kit}/src/**/*.ts',
  ]) {
    const braceRes = await tools.call(
      'search_code',
      { query: 'deriveKey', glob: braceGlob },
      signal,
    );
    assert.match(
      braceRes,
      /packages\/core\/src\/secret\/bip32\.ts:1: export function deriveKey/,
      `expected brace glob ${braceGlob} to match bip32.ts`,
    );
  }
  const nonMatchingBrace = await tools.call(
    'search_code',
    { query: 'deriveKey', glob: 'packages/core/src/secret/*.{tsx,jsx}' },
    signal,
  );
  assert.equal(nonMatchingBrace, 'No matches');

  // When Git tree indexing fails, Layer B omits repository tools instead of reading the working tree.
  const requests = [];
  const diffText = [
    'diff --git a/packages/kit-bg/src/dbs/simple/entity/SimpleDbEntityEarn.ts b/packages/kit-bg/src/dbs/simple/entity/SimpleDbEntityEarn.ts',
    '--- /dev/null',
    '+++ b/packages/kit-bg/src/dbs/simple/entity/SimpleDbEntityEarn.ts',
    '@@ -0,0 +1,2 @@',
    '+export class SimpleDbEntityEarn {}',
  ].join('\n');
  const facts = extractArchFacts(
    { number: 202, headRefOid: 'h202', title: 'feat: earn', diffText },
    { repoRoot: nonGitDir },
  );
  const triggered = selectTriggeredRules(facts);
  await analyzeArchWithModel(facts, triggered, {
    repoRoot: nonGitDir,
    apiKey: 'mock-key',
    fetchImpl: async (_url, req) => {
      requests.push(JSON.parse(req.body));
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
                      oneLineIntent: 'Earn entity.',
                      rootCauseAssessment: 'root_cause',
                      rootCauseRationale: 'Checked from diff.',
                      overallRisk: 'LOW',
                    },
                    items: triggered.map((rule) => ({
                      ruleId: rule.id,
                      status: 'PASS',
                      severity: 'P2',
                      owner: rule.defaultOwner,
                      files: rule.files,
                      finding: 'OK',
                      directive: null,
                      questionForFinder: null,
                      decisionQuestion: null,
                      verifyHint: 'None',
                    })),
                    contextForFinders: {
                      runtimeScope: 'bg',
                      touchedBoundaries: ['storage_or_mmkv'],
                      focusAreas: [],
                      outOfScope: [],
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
  assert.equal(requests.length, 1);
  assert.equal(requests[0].tools, undefined);
});

test('does not infer nonexistent platform siblings without --repo and uses deterministic stableStringify', () => {
  const diffText = [
    'diff --git a/packages/kit/src/views/Onboarding/PixelShimmer.web.tsx b/packages/kit/src/views/Onboarding/PixelShimmer.web.tsx',
    '--- a/packages/kit/src/views/Onboarding/PixelShimmer.web.tsx',
    '+++ b/packages/kit/src/views/Onboarding/PixelShimmer.web.tsx',
    '@@ -1 +1,2 @@',
    ' export const a = 1;',
    '+export const b = 2;',
  ].join('\n');
  const factsWithoutRepo = extractArchFacts(
    {
      number: 201,
      baseRefOid: 'b1',
      headRefOid: 'h1',
      title: 'fix: shimmer',
      diffText,
    },
    { repoRoot: null },
  );
  assert.equal(factsWithoutRepo.platformMatrix[0].asymmetric, false);
  assert.deepEqual(factsWithoutRepo.platformMatrix[0].missingSiblings, []);

  assert.equal(
    stableStringify({ b: 1, a: { d: 2, c: 3 } }),
    stableStringify({ a: { c: 3, d: 2 }, b: 1 }),
  );
});

test('handles ++/-- hunk lines, allows hd-core import type, detects web-only asymmetry, standalone try/catch, static owner routing, cache invalidation, rule coverage, and compaction', async (t) => {
  const repoRoot = createFixtureRepo(t);
  fs.writeFileSync(
    path.join(repoRoot, 'packages/kit/src/views/Earn/notify.web.ts'),
    'export const web = 1;\n',
  );
  fs.writeFileSync(
    path.join(repoRoot, 'packages/kit/src/views/Earn/notify.native.ts'),
    'export const native = 1;\n',
  );
  fs.writeFileSync(
    path.join(repoRoot, 'packages/kit/src/views/Earn/notify.desktop.ts'),
    'export const desktop = 1;\n',
  );

  const diffText = [
    'diff --git a/packages/kit/src/views/Earn/notify.web.ts b/packages/kit/src/views/Earn/notify.web.ts',
    '--- a/packages/kit/src/views/Earn/notify.web.ts',
    '+++ b/packages/kit/src/views/Earn/notify.web.ts',
    '@@ -1 +1,6 @@',
    ' export const web = 1;',
    '+++counter;',
    '+import type { PROTO } from "@onekeyfe/hd-core";',
    '+try {',
    '+  runTask().catch((err) => handle(err));',
    '+} catch (e) { report(e); }',
    'diff --git a/packages/kit-bg/src/dbs/simple/entity/SimpleDbEntityEarn.ts b/packages/kit-bg/src/dbs/simple/entity/SimpleDbEntityEarn.ts',
    '--- /dev/null',
    '+++ b/packages/kit-bg/src/dbs/simple/entity/SimpleDbEntityEarn.ts',
    '@@ -0,0 +1,2 @@',
    '+export class SimpleDbEntityEarn {}',
  ].join('\n');

  const parsedFiles = parsePrDiff(diffText);
  const webFile = parsedFiles.find((f) => f.path.endsWith('notify.web.ts'));
  assert.equal(webFile.addedLines[0].text, '++counter;');
  assert.equal(webFile.addedLines[0].line, 2);

  const facts = extractArchFacts(
    {
      number: 200,
      baseRefOid: 'base-v1',
      headRefOid: 'head-v1',
      title: 'feat: notify web',
      body: '',
      diffText,
    },
    { repoRoot },
  );
  const triggered = selectTriggeredRules(facts);
  const ids = new Set(triggered.map((r) => r.id));

  assert.equal(ids.has('XPLAT-04'), false);
  assert.ok(ids.has('ROOT-02'));
  assert.equal(facts.platformMatrix[0].asymmetric, true);
  assert.deepEqual(facts.platformMatrix[0].missingSiblings.toSorted(), [
    'packages/kit/src/views/Earn/notify.desktop.ts',
    'packages/kit/src/views/Earn/notify.native.ts',
  ]);

  const staticBrief = await analyzeArchWithModel(facts, triggered, {
    repoRoot,
    apiKey: '',
  });
  const stor01 = staticBrief.items.find((i) => i.ruleId === 'STOR-01');
  assert.equal(stor01.status, 'NEEDS_VERIFY');
  assert.equal(stor01.owner, 'finder');

  const focusedBrief = await analyzeArchWithModel(facts, triggered, {
    repoRoot,
    apiKey: 'mock-key',
    fetchImpl: async () => ({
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
                    oneLineIntent: 'Web notify update.',
                    rootCauseAssessment: 'root_cause',
                    rootCauseRationale: 'Direct update.',
                    overallRisk: 'HIGH',
                  },
                  items: [
                    {
                      ruleId: 'ROOT-01',
                      status: 'PASS',
                      severity: 'P2',
                      owner: 'architect',
                      files: ['packages/kit/src/views/Earn/notify.web.ts'],
                      finding: 'Looks focused.',
                      directive: null,
                      questionForFinder: null,
                      decisionQuestion: null,
                      verifyHint: 'None.',
                    },
                    {
                      ruleId: 'ROOT-02',
                      status: 'FAIL',
                      severity: 'P0',
                      owner: 'fixer',
                      files: ['packages/kit/src/views/Earn/notify.web.ts'],
                      diffAnchor: {
                        path: 'packages/kit/src/views/Earn/notify.web.ts',
                        line: 4,
                        side: 'RIGHT',
                        quote: 'incorrect quote',
                      },
                      changeEvidence: 'Claims a changed failure path.',
                      finding: 'Potential retry regression.',
                      directive: 'Fix the retry.',
                      verifyHint: 'Inspect the retry path.',
                    },
                    {
                      ruleId: 'STOR-01',
                      status: 'FAIL',
                      severity: 'P0',
                      owner: 'fixer',
                      files: [
                        'packages/kit-bg/src/dbs/simple/entity/SimpleDbEntityEarn.ts',
                      ],
                      diffAnchor: {
                        path: 'packages/kit-bg/src/dbs/simple/entity/SimpleDbEntityEarn.ts',
                        line: 1,
                        side: 'RIGHT',
                        quote: 'export class SimpleDbEntityEarn {}',
                      },
                      changeEvidence: null,
                      finding: 'Potential storage regression.',
                      directive: 'Fix storage.',
                      verifyHint: 'Inspect the runtime ownership.',
                    },
                  ],
                  contextForFinders: {
                    runtimeScope: 'both (main + bg)',
                    touchedBoundaries: ['storage_or_mmkv'],
                    focusAreas: ['XPLAT-01'],
                    outOfScope: [],
                  },
                }),
              },
            ],
          },
        ],
      }),
    }),
  });
  assert.equal(focusedBrief.mode, 'full_llm');
  assert.deepEqual(
    focusedBrief.items.map((item) => item.ruleId),
    ['ROOT-01', 'ROOT-02', 'STOR-01'],
  );
  assert.equal(focusedBrief.items[1].status, 'NEEDS_VERIFY');
  assert.equal(focusedBrief.items[1].severity, 'P2');
  assert.equal(focusedBrief.items[1].directive, null);
  assert.equal(focusedBrief.items[1].diffAnchor, null);
  assert.equal(focusedBrief.items[2].status, 'NEEDS_VERIFY');
  assert.equal(focusedBrief.items[2].severity, 'P2');
  assert.equal(focusedBrief.items[2].diffAnchor.line, 1);
  assert.equal(focusedBrief.summary.overallRisk, 'MEDIUM');
  const pendingEvidence = buildInlineReviewComments(
    focusedBrief,
    facts.diffFiles,
  );
  assert.equal(pendingEvidence.length, 1);
  assert.match(pendingEvidence[0].body, /STOR-01:NEEDS_VERIFY/);
  assert.match(pendingEvidence[0].body, /请在本线程完整举证/);

  const fakeCached = {
    ...staticBrief,
    mode: 'full_llm',
    baseSha: 'base-old',
    inputDigest: 'stale-digest',
    semanticDigest: 'stale-semantic-digest',
  };
  const refreshed = await analyzeArchWithModel(facts, triggered, {
    repoRoot,
    cache: fakeCached,
    apiKey: '',
  });
  assert.notEqual(refreshed.cached, true);

  const hugeText = 'X'.repeat(4000);
  const oversizedBrief = {
    ...staticBrief,
    items: Array.from({ length: 12 }, (_, idx) => ({
      ruleId: `STOR-${idx}`,
      dimension: 'storage_topology',
      title: 'MMKV isolation',
      status: idx % 2 === 0 ? 'FAIL' : 'NEEDS_VERIFY',
      severity: 'P1',
      owner: idx % 2 === 0 ? 'fixer' : 'finder',
      files: ['a.ts', 'b.ts', 'c.ts', 'd.ts'],
      finding: `Finding ${idx}: ${hugeText}`,
      directive: idx % 2 === 0 ? `Directive ${idx}: ${hugeText}` : null,
      questionForFinder: idx % 2 === 1 ? `Question ${idx}: ${hugeText}` : null,
      decisionQuestion: null,
      verifyHint: `Verify ${idx}: ${hugeText}`,
    })),
  };
  const encoded = encodeBriefPayload(oversizedBrief);
  const decoded = parseArchBriefComment(
    `\n<!-- onekey-arch-brief-json:${encoded} -->`,
  );
  assert.ok(decoded.items[0].directive.startsWith('Directive 0:'));
  assert.ok(decoded.items[1].questionForFinder.startsWith('Question 1:'));
  assert.ok(decoded.items[0].verifyHint.startsWith('Verify 0:'));
});

test('CLI skips stale runs when --expected-head-sha does not match PR head', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-arch-stale-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ctxPath = path.join(dir, 'context.json');
  const outJson = path.join(dir, 'out.json');
  fs.writeFileSync(
    ctxPath,
    JSON.stringify({
      number: 15_104,
      baseRefOid: 'base1',
      headRefOid: 'new-head-sha',
      title: 'feat: test',
      body: '',
      files: [],
      diffText: '',
    }),
  );
  execFileSync(
    process.execPath,
    [
      path.join(__dirname, 'pr-arch-brief.js'),
      '--context',
      ctxPath,
      '--expected-head-sha',
      'old-event-sha',
      '--out-json',
      outJson,
    ],
    { encoding: 'utf8' },
  );
  const written = JSON.parse(fs.readFileSync(outJson, 'utf8'));
  assert.equal(written.stale, true);
  assert.match(written.staleReason, /event_head_mismatch/);
});

test('workflow report publisher deduplicates inline comments by trusted bot (ruleId, path) across rewordings, line shifts, and outdated threads', async () => {
  const workflowText = fs.readFileSync(
    path.join(__dirname, '../../.github/workflows/pr-arch-brief.yml'),
    'utf8',
  );
  assert.match(workflowText, /^      - edited$/m);
  const scriptMatch = workflowText.match(/script:\s*\|\n([\s\S]+)$/);
  assert.ok(scriptMatch, 'Expected report github-script block in workflow');
  const scriptBody = scriptMatch[1]
    .split('\n')
    .map((line) => line.replace(/^ {12}/, ''))
    .join('\n');

  const pathA = 'packages/kit/src/views/Send/AutoSizeInput.native.tsx';
  const pathB =
    'packages/kit/src/components/AmountKeypad/AmountKeypadPanel.tsx';
  const pathC = 'packages/kit/src/views/Swap/SwapAmountKeypad.native.tsx';
  const existingComments = [
    {
      user: { login: 'github-actions[bot]', type: 'Bot' },
      in_reply_to_id: null,
      path: pathA,
      line: null, // outdated/resolved thread on GitHub REST API
      body: '<!-- onekey-pr-arch-brief-inline:XPLAT-01:NEEDS_VERIFY -->\nOld wording',
    },
    {
      // Spoofed non-bot user pasting the marker must NOT suppress bot comment on pathB
      user: { login: 'spoof-user', type: 'User' },
      in_reply_to_id: null,
      path: pathB,
      line: 98,
      body: '<!-- onekey-pr-arch-brief-inline:XPLAT-03:NEEDS_VERIFY -->\nSpoofed root',
    },
    {
      user: { login: 'github-actions[bot]', type: 'Bot' },
      in_reply_to_id: 123, // reply, not a root comment
      path: pathC,
      line: 42,
      body: '<!-- onekey-pr-arch-brief-inline:XPLAT-01:NEEDS_VERIFY -->\nReply only',
    },
  ];
  const obs = (status, line) => ({
    path: pathA,
    line,
    side: 'RIGHT',
    body: `<!-- onekey-pr-arch-brief-inline:OBS-04:${status} -->`,
  });
  existingComments.push({
    ...obs('NEEDS_VERIFY', null),
    user: existingComments[0].user,
  });
  const briefPayload = {
    headSha: 'head-pub-1',
    stale: false,
    inlineComments: [
      obs('FAIL', 70),
      obs('FAIL', 71),
      {
        path: pathA,
        line: 134,
        side: 'RIGHT',
        body: '<!-- onekey-pr-arch-brief-inline:XPLAT-01:NEEDS_VERIFY -->\nBrand new reworded body',
      },
      {
        path: pathB,
        line: 98,
        side: 'RIGHT',
        body: '<!-- onekey-pr-arch-brief-inline:XPLAT-03:NEEDS_VERIFY -->\nFirst bot comment on pathB',
      },
      {
        path: pathB,
        line: 102,
        side: 'RIGHT',
        body: '<!-- onekey-pr-arch-brief-inline:XPLAT-03:NEEDS_VERIFY -->\nDuplicate within same batch',
      },
      {
        path: pathC,
        line: 42,
        side: 'RIGHT',
        body: '<!-- onekey-pr-arch-brief-inline:XPLAT-01:NEEDS_VERIFY -->\nSame rule on different path',
      },
    ],
  };

  let createdReview = null;
  const fakeFs = {
    readFileSync(filePath) {
      if (filePath === '/tmp/pr-arch-brief.json') {
        return JSON.stringify(briefPayload);
      }
      if (filePath === '/tmp/pr-arch-brief.md') {
        return '<!-- onekey-pr-arch-brief -->\nsummary';
      }
      assert.fail(`Unexpected read: ${filePath}`);
    },
  };
  const fakeGithub = {
    async paginate(fn) {
      return fn();
    },
    rest: {
      issues: {
        listComments: async () => [],
        createComment: async () => ({
          data: { id: 1, html_url: 'https://example.test/pr#1' },
        }),
        updateComment: async () => ({}),
      },
      pulls: {
        get: async () => ({
          data: { state: 'open', draft: false, head: { sha: 'head-pub-1' } },
        }),
        listReviewComments: async () => existingComments,
        createReview: async (payload) => {
          createdReview = payload;
        },
        createReviewComment: async () => {},
      },
    },
  };
  const fakeCore = {
    info: () => {},
    warning: () => {},
    summary: {
      addRaw() {
        return this;
      },
      write: async () => {},
    },
  };

  const runner = vm.runInNewContext(
    `(async ({ require, process, context, github, core }) => {\n${scriptBody}\n})`,
    {},
  );
  const publish = () =>
    runner({
      require: (id) => (id === 'fs' ? fakeFs : require(id)),
      process: { env: { SHOULD_POST: 'true' } },
      context: {
        repo: { owner: 'OneKeyHQ', repo: 'app-monorepo' },
        payload: {
          pull_request: { number: 15_180, head: { sha: 'head-pub-1' } },
        },
      },
      github: fakeGithub,
      core: fakeCore,
    });

  await publish();
  assert.ok(createdReview, 'Expected workflow publisher to submit review');
  assert.deepEqual(
    Array.from(createdReview.comments, (c) => [c.path, c.line]),
    [
      [pathA, 70],
      [pathB, 98],
      [pathC, 42],
    ],
  );
  existingComments.push(
    ...createdReview.comments.map((c) => ({
      ...c,
      user: existingComments[0].user,
    })),
  );
  createdReview = null;
  await publish();
  assert.equal(createdReview, null);
});

test('reuses semantic cache across base merges, relocates shifted diff anchors, and refreshes ledger without LLM calls', async (t) => {
  const filePath = 'packages/components/src/primitives/Button/index.tsx';
  const kitPath =
    'packages/kit/src/views/Send/pages/SendAmountInput/SendAmountInputContainer.tsx';
  const repoRoot = createFixtureRepo(t);
  const headAtOffset = (offset) =>
    commitScanSources(repoRoot, {
      [filePath]: [
        ...Array(offset - 1).fill(''),
        'export function Button() {',
        '  const haptic = usePressHaptic();',
        '}',
      ],
      [kitPath]: [
        'export const Panel = () => null;',
        'export const useKeypad = () => true;',
      ],
    });
  const makeDiff = (offset) =>
    [
      `diff --git a/${filePath} b/${filePath}`,
      `--- a/${filePath}`,
      `+++ b/${filePath}`,
      `@@ -${offset},1 +${offset},2 @@`,
      ' export function Button() {',
      '+  const haptic = usePressHaptic();',
      `diff --git a/${kitPath} b/${kitPath}`,
      `--- a/${kitPath}`,
      `+++ b/${kitPath}`,
      '@@ -1,1 +1,2 @@',
      ' export const Panel = () => null;',
      '+export const useKeypad = () => true;',
    ].join('\n');

  const factsV1 = extractArchFacts(
    {
      number: 15_157,
      baseRefOid: 'base-1',
      headRefOid: headAtOffset(10),
      title: 'feat: button press haptic',
      body: 'Adds press haptic provider',
      diffText: makeDiff(10),
    },
    { repoRoot },
  );
  const rulesV1 = selectTriggeredRules(factsV1);
  let apiCalls = 0;
  const briefV1 = await analyzeArchWithModel(factsV1, rulesV1, {
    apiKey: 'mock-key',
    fetchImpl: async () => {
      apiCalls += 1;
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
                      oneLineIntent: 'Add haptic context to Button',
                      rootCauseAssessment: 'root_cause',
                      rootCauseRationale: 'Direct context wiring',
                      overallRisk: 'MEDIUM',
                    },
                    items: [
                      {
                        ruleId: 'SCOPE-01',
                        status: 'NEEDS_DECISION',
                        severity: 'P1',
                        owner: 'architect',
                        files: [filePath],
                        diffAnchor: {
                          path: filePath,
                          line: 11,
                          side: 'RIGHT',
                          quote: 'const haptic = usePressHaptic();',
                        },
                        changeEvidence: 'Button reads haptic context.',
                        finding: '基础 Button 新增触感上下文依赖。',
                        directive: null,
                        questionForFinder: null,
                        decisionQuestion:
                          '是否接受 Button 全局读取触感 Context？',
                        verifyHint: '核对 Button 影响面。',
                      },
                    ],
                    contextForFinders: {
                      runtimeScope: 'main',
                      touchedBoundaries: ['shared_ui_component'],
                      focusAreas: ['Button'],
                      outOfScope: [],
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
  assert.equal(apiCalls, 1);
  assert.equal(briefV1.health.status, 'ok');
  assert.equal(briefV1.gateSignals.recommendedAction, 'review_decisions');
  assert.equal(briefV1.gateSignals.openDecisions.length, 1);
  // NEEDS_DECISION must not emit inline comments.
  assert.equal(buildInlineReviewComments(briefV1, factsV1.diffFiles).length, 0);

  // Simulate `Merge branch 'x'`: baseSha, headSha, and line numbers all shift (+40 lines),
  // while the PR's semantic diff is identical + an OWNER replies `Approve SCOPE-01`.
  const factsV2 = extractArchFacts(
    {
      number: 15_157,
      baseRefOid: 'base-2-after-merge-x',
      headRefOid: headAtOffset(50),
      title: 'feat: button press haptic',
      body: 'Adds press haptic provider',
      diffText: makeDiff(50),
    },
    { repoRoot },
  );
  const rulesV2 = selectTriggeredRules(factsV2);
  assert.equal(
    computeSemanticDigest(factsV1, rulesV1),
    computeSemanticDigest(factsV2, rulesV2),
  );

  const waivers = parseAuthorizedWaivers([
    {
      user: { login: 'random-bot', type: 'Bot' },
      author_association: 'NONE',
      body: 'Approve SCOPE-01: should be ignored',
    },
    {
      user: { login: 'huhuanming', type: 'User' },
      author_association: 'OWNER',
      body: 'Approve SCOPE-01: acceptable tradeoff for keypad slot CTA',
    },
  ]);
  assert.equal(waivers.length, 1);
  assert.equal(waivers[0].by, 'huhuanming');

  const briefV2 = await analyzeArchWithModel(factsV2, rulesV2, {
    cache: { ...briefV1, runCount: 2 },
    priorContext: { waivers, reviewThreads: [], totalReviewThreads: 1 },
    apiKey: 'mock-key',
    fetchImpl: async () => {
      assert.fail('Semantic cache hit must not call LLM API');
    },
  });
  assert.equal(briefV2.cached, true);
  assert.equal(briefV2.cacheHitType, 'semantic');
  assert.equal(briefV2.headSha, factsV2.headSha);
  assert.equal(briefV2.runCount, 3);
  assert.equal(briefV2.prStage, 'converging');
  const sameHead = await analyzeArchWithModel(factsV2, rulesV2, {
    cache: briefV2,
    apiKey: 'mock-key',
    fetchImpl: async () => assert.fail('Same head should reuse the cache'),
  });
  assert.equal(sameHead.cacheHitType, 'exact');
  assert.equal(sameHead.runCount, 3);
  assert.equal(sameHead.prStage, 'converging');
  assert.equal(briefV2.items[0].diffAnchor.line, 51);
  assert.equal(briefV2.gateSignals.openDecisions.length, 0);
  assert.equal(briefV2.gateSignals.waived.length, 1);
  assert.equal(briefV2.gateSignals.recommendedAction, 'pass');
  const renderedV2 = renderArchBriefComment(briefV2);
  assert.match(renderedV2, /语义缓存命中/);
  assert.match(renderedV2, /架构账本记录/);
  assert.match(renderedV2, /WAIVED/);
  // Waived decision must not still appear in the active Architect table.
  assert.doesNotMatch(renderedV2, /Architect 待拍板决策/);
});

test('retries with fallbackModel on quota exhaustion and degrades cleanly to Layer A with health + gateSignals', async () => {
  const filePath = 'packages/components/src/primitives/Button/index.tsx';
  const diffText = [
    `diff --git a/${filePath} b/${filePath}`,
    '--- /dev/null',
    '@@ -0,0 +1,2 @@',
    '+export const Button = () => null;',
    '+export const ButtonPressHapticProvider = () => null;',
  ].join('\n');
  const facts = extractArchFacts({
    number: 15_200,
    baseRefOid: 'b1',
    headRefOid: 'h1',
    title: 'feat: button provider',
    body: '',
    diffText,
  });
  const rules = selectTriggeredRules(facts);

  // Case 1: primary hits quota_exhausted -> fallbackModel succeeds.
  const attemptedModels = [];
  const recovered = await analyzeArchWithModel(facts, rules, {
    apiKey: 'mock-key',
    model: 'gpt-6.2-sol',
    fallbackModel: 'gpt-5-mini',
    fetchImpl: async (_url, init) => {
      const payload = JSON.parse(init.body);
      attemptedModels.push(payload.model);
      if (payload.model === 'gpt-6.2-sol') {
        return {
          ok: false,
          status: 429,
          text: async () => '{"error":{"code":"insufficient_quota"}}',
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
                      oneLineIntent: 'Fallback model brief',
                      rootCauseAssessment: 'root_cause',
                      rootCauseRationale: 'Checked via fallback model.',
                      overallRisk: 'MEDIUM',
                    },
                    items: [],
                    contextForFinders: {
                      runtimeScope: 'main',
                      touchedBoundaries: ['shared_ui_component'],
                      focusAreas: [],
                      outOfScope: [],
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
  assert.deepEqual(attemptedModels, ['gpt-6.2-sol', 'gpt-5-mini']);
  assert.equal(recovered.mode, 'full_llm');
  assert.equal(recovered.model, 'gpt-5-mini');
  assert.equal(recovered.health.status, 'ok');
  assert.equal(recovered.health.fallbackAttempted, true);

  // Case 2: both primary and fallback exhaust quota -> Layer A degraded with explicit health.
  const degraded = await analyzeArchWithModel(facts, rules, {
    apiKey: 'mock-key',
    model: 'gpt-6.2-sol',
    fallbackModel: 'gpt-5-mini',
    fetchImpl: async () => ({
      ok: false,
      status: 429,
      text: async () => '{"error":{"code":"insufficient_quota"}}',
    }),
  });
  assert.equal(degraded.mode, 'layer_a_only');
  assert.equal(degraded.fallbackReason, 'quota_exhausted');
  assert.equal(degraded.health.status, 'degraded');
  assert.equal(degraded.health.reason, 'quota_exhausted');
  assert.equal(degraded.health.fallbackAttempted, true);
  assert.equal(degraded.gateSignals.recommendedAction, 'degraded_fallback');
  assert.match(renderArchBriefComment(degraded), /降级/);
});

test('suppresses SCOPE-05 split nagging in converging stage and tracks FIXED/OPEN ledger + gate compatibility CLI', async (t) => {
  const filePath = 'packages/kit/src/views/Send/AutoSizeInput.native.tsx';
  const diffText = [
    `diff --git a/${filePath} b/${filePath}`,
    '--- /dev/null',
    '@@ -0,0 +1,2 @@',
    '+export const a = 1;',
    '+export const b = 2;',
  ].join('\n');
  const facts = extractArchFacts({
    number: 15_201,
    baseRefOid: 'b1',
    headRefOid: 'h2',
    title: 'feat: large converging PR',
    body: '',
    diffText,
  });
  // Synthetic rules for converging-stage filtering and acknowledged thread tracking
  const syntheticRules = [
    {
      id: 'SCOPE-05',
      dimension: 'scope_hygiene',
      title: 'PR 体积可审计性与过度测试',
      defaultOwner: 'architect',
      defaultSeverity: 'P1',
      reasons: ['large_diff'],
      files: [filePath],
      question: '是否拆 PR？',
      verifyHint: '拆 PR',
    },
    {
      id: 'XPLAT-01',
      dimension: 'cross_platform',
      title: '三端同构与平台实现对称性',
      defaultOwner: 'finder',
      defaultSeverity: 'P1',
      reasons: ['platform_asymmetry'],
      files: [filePath],
      question: '核查两端行为',
      verifyHint: '真机验证',
    },
  ];
  const priorCache = {
    schema: SCHEMA_VERSION,
    runCount: 2,
    ledger: [
      {
        findingKey: buildFindingKey('SCOPE-03', 'packages/kit/src/old.ts'),
        ruleId: 'SCOPE-03',
        path: 'packages/kit/src/old.ts',
        state: 'OPEN',
        summary: 'Old cross-view dependency',
      },
      {
        findingKey: buildFindingKey('SCOPE-05', 'PR'),
        ruleId: 'SCOPE-05',
        path: null,
        state: 'OPEN',
        summary: 'Large PR size',
      },
    ],
  };
  const priorContext = {
    totalReviewThreads: 12,
    commitCount: 20,
    waivers: [],
    reviewThreads: [
      {
        path: filePath,
        author: 'github-actions',
        authorType: 'Bot',
        isArchBrief: true,
        ruleId: 'XPLAT-01',
        isResolved: true,
        latestReply: 'Conclusion: 证实 (by design) due to RN Android IME.',
        latestReplyAuthor: 'franco-chan',
        latestReplyAuthorType: 'User',
        latestReplyAuthorAssociation: 'MEMBER',
      },
    ],
  };

  const brief = await analyzeArchWithModel(facts, syntheticRules, {
    cache: priorCache,
    priorContext,
    layerAOnly: true,
  });
  assert.equal(brief.prStage, 'converging');
  assert.equal(
    brief.items.some((item) => item.ruleId === 'SCOPE-05'),
    false,
  );
  // SCOPE-05 was skipped in converging stage so it must be DEFERRED, never FIXED.
  assert.deepEqual(brief.gateSignals.resolvedFixes, ['SCOPE-03']);
  assert.equal(
    brief.ledger.find((entry) => entry.ruleId === 'SCOPE-05')?.state,
    'DEFERRED',
  );
  assert.equal(brief.gateSignals.acknowledgedRisks.length, 0);
  assert.equal(brief.gateSignals.openVerifications[0].ruleId, 'XPLAT-01');
  assert.match(renderArchBriefComment(brief), /#### 🔍 Finder/);

  // Verify gate compatibility helper (including same-head semantic mismatch) and CLI --gate-report
  const exactGate = evaluateGateCompatibility(brief, { headSha: 'h2' });
  assert.equal(exactGate.compatible, true);
  assert.equal(exactGate.matchType, 'exact_head');
  const mismatchGate = evaluateGateCompatibility(brief, {
    headSha: 'h2',
    semanticDigest: 'different-pr-body-digest',
  });
  assert.equal(mismatchGate.compatible, false);
  assert.equal(mismatchGate.matchType, 'semantic_mismatch');
  const staleGate = evaluateGateCompatibility(brief, { headSha: 'h-other' });
  assert.equal(staleGate.compatible, false);
  assert.equal(staleGate.matchType, 'stale');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-arch-gate-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mdPath = path.join(dir, 'brief.md');
  fs.writeFileSync(mdPath, renderArchBriefComment(brief), 'utf8');
  const cliOut = execFileSync(
    process.execPath,
    [
      path.join(__dirname, 'pr-arch-brief.js'),
      '--parse-comment-file',
      mdPath,
      '--gate-report',
      '--expected-head-sha',
      'h2',
    ],
    { encoding: 'utf8' },
  );
  const parsedGate = JSON.parse(cliOut);
  assert.equal(parsedGate.compatible, true);
  assert.equal(parsedGate.matchType, 'exact_head');
  assert.equal(parsedGate.health.status, 'skipped');
  assert.deepEqual(parsedGate.gateSignals.resolvedFixes, ['SCOPE-03']);
});

test('enforces strict bot origin, authorized conclusive replies, and explicit approval for decisions in buildFindingLedger', () => {
  const decisionPath = 'packages/components/src/primitives/Button/index.tsx';
  const verifyPath = 'packages/kit/src/views/Send/AutoSizeInput.native.tsx';
  const items = [
    {
      ruleId: 'SCOPE-01',
      status: 'NEEDS_DECISION',
      severity: 'P1',
      owner: 'architect',
      files: [decisionPath],
      finding: 'Button context change',
      decisionQuestion: 'Approve Button provider?',
    },
    {
      ruleId: 'XPLAT-01',
      status: 'NEEDS_VERIFY',
      severity: 'P1',
      owner: 'finder',
      files: [verifyPath],
      diffAnchor: {
        path: verifyPath,
        line: 1,
        side: 'RIGHT',
        quote: 'paste();',
      },
      finding: 'Android paste asymmetry',
      questionForFinder: 'Verify single-digit paste',
    },
  ];

  const [published] = buildInlineReviewComments(
    { items },
    parsePrDiff(
      `diff --git a/${verifyPath} b/${verifyPath}\n@@ -0,0 +1 @@\n+paste();`,
    ),
  );
  const root = { ...published, originalCommit: 'h2', isOutdated: false };
  const reply = {
    author: 'github-actions',
    authorType: 'Bot',
    ruleId: 'XPLAT-01',
    latestReply: '结论：排除',
    latestReplyAuthor: 'reviewer',
    latestReplyAuthorAssociation: 'MEMBER',
    latestReplyAuthorType: 'User',
  };
  for (const override of [
    { isOutdated: true },
    { originalCommit: 'h1' },
    { body: 'different risk' },
    { line: 2 },
    { side: 'LEFT' },
    { author: 'spoof-user', authorType: 'User' },
    { latestReply: '结论：证实 reproduced' },
  ]) {
    const ledger = buildFindingLedger(items, {
      headSha: 'h2',
      priorContext: { reviewThreads: [{ ...root, ...reply, ...override }] },
    });
    assert.equal(ledger[1].state, 'OPEN');
  }

  const state = (latestReply) =>
    buildFindingLedger(items, {
      headSha: 'h2',
      priorContext: { reviewThreads: [{ ...root, ...reply, latestReply }] },
    })[1].state;
  const longItem = { ...items[1], finding: 'Detailed evidence. '.repeat(1500) };
  const cached = JSON.parse(
    Buffer.from(encodeBriefPayload({ items: [longItem] }), 'base64').toString(),
  );
  const diff = parsePrDiff(
    `diff --git a/${verifyPath} b/${verifyPath}\n@@ -0,0 +1 @@\n+paste();`,
  );
  const [original] = buildInlineReviewComments({ items: [longItem] }, diff);
  const [retried] = buildInlineReviewComments(cached, diff);
  assert.notEqual(original.body, retried.body);
  const cachedState = (body) =>
    buildFindingLedger(cached.items, {
      headSha: 'h2',
      priorContext: { reviewThreads: [{ ...root, ...reply, body }] },
    })[0].state;
  assert.equal(cachedState(original.body), 'ACKNOWLEDGED');
  assert.equal(cachedState(retried.body), 'ACKNOWLEDGED');
  assert.equal(cachedState(`${retried.body} changed`), 'OPEN');
  for (const verdict of [
    '结论：**排除**',
    '结论：已排除',
    '结论：排除；该路径已验证',
    '结论：证实\n复查后修正\n结论：已排除',
    '起初未排除\n已排除。',
    'evidence\n排除; 已验证',
    'evidence\n排除',
    '结论是「排除」',
    '**结论**：排除',
    'Conclusion: this is a false positive',
    '结论：排除\nThe pending promise is cancelled on unmount.',
    'Conclusion: false positive\nPreviously unconfirmed on Android.',
    'Conclusion: false positive\nHowever, previously unconfirmed on Android.',
    'Conclusion: false positive\nBut the pending promise is cancelled.',
    'Conclusion: false positive\nBut pending promises are cancelled.',
    'Conclusion: false positive\nHowever, pending requests are discarded.',
    'Conclusion: false positive\nHowever, pending review requests are discarded.',
    'Conclusion: false positive\n> However, verification is still pending.',
    'Conclusion: false positive\n“However, verification is still pending.”',
    '结论：排除\n此前仍待验证，已完成复查。',
    '**结论：**\n已排除。',
    'Conclusion:\n\n> unconfirmed\nfalse positive',
  ]) {
    assert.equal(state(verdict), 'ACKNOWLEDGED', verdict);
  }
  for (const verdict of [
    '结论：**未排除**',
    '结论：不能排除',
    '结论：尚未排除；需复查',
    '结论：不排除',
    '结论：排除不了',
    '结论：已排除；仍待验证',
    '结论：证实，重复扣款可复现\n排除：网络重试，离线也可复现',
    '结论：已排除\n仍待验证：设备路径',
    '结论：仍待验证\n已排除；仅排除网络重试',
    '仍待验证\n排除：网络重试',
    'Pending verification\n排除：网络重试',
    'Pending further checks\n排除：网络重试',
    '结论：排除\nVerdict: pending investigation',
    '结论：已排除\nVerification is still pending.',
    'Conclusion: false positive\nHowever, verification is still pending.',
    'Conclusion: false positive\nBut verification remains pending.',
    'Conclusion: false positive\nPending further checks.',
    'Conclusion: false positive\nPending further verification.',
    'Conclusion: false positive\nHowever, pending Android verification.',
    'Conclusion: false positive\nVerification remains pending until QA signs off.',
    'Conclusion: false positive\nVerification remains pending on Android.',
    'Conclusion: false positive\nYet— the finding remains unconfirmed.',
    'Conclusion: false positive\nHowever, pending verification on Android.',
    'Conclusion: false positive\nBut unconfirmed on Android.',
    'Conclusion: false positive\nYet—unverified on Android.',
    '结论：排除\n仍不能排除另一路径',
    '结论：排除\nVerdict: unconfirmed',
    '**结论：**\n证实\n排除：网络重试',
    '**结论：**\n> 已排除。',
    '已排除。\n但仍不能排除另一路径',
    '排除；已验证\n仍待验证：设备路径',
    '证据不足\n> 已排除。',
    'Conclusion: this is not a false positive',
    '仍待验证',
    '证实',
    '> 结论：排除',
  ]) {
    assert.equal(state(verdict), 'OPEN', verdict);
  }

  // 1. Ordinary resolved reply on bot thread cannot close NEEDS_DECISION;
  //    spoofed user thread or unauthorized/inconclusive reply cannot close NEEDS_VERIFY.
  const ledgerBlocked = buildFindingLedger(items, {
    headSha: 'h2',
    priorContext: {
      waivers: [],
      reviewThreads: [
        {
          path: decisionPath,
          author: 'github-actions',
          authorType: 'Bot',
          ruleId: 'SCOPE-01',
          isResolved: true,
          latestReply: 'This stays as is for this pull request.',
          latestReplyAuthor: 'author-dev',
          latestReplyAuthorType: 'User',
          latestReplyAuthorAssociation: 'MEMBER',
        },
        {
          ...root,
          author: 'external-user',
          authorType: 'User',
          isArchBrief: true, // spoofed flag must be ignored
          ruleId: 'XPLAT-01',
          isResolved: true,
          latestReply: '结论：证实 (by design)',
          latestReplyAuthor: 'maintainer',
          latestReplyAuthorType: 'User',
          latestReplyAuthorAssociation: 'OWNER',
        },
        {
          ...root,
          author: 'github-actions',
          authorType: 'Bot',
          ruleId: 'XPLAT-01',
          isResolved: false,
          latestReply: '仍待验证：尚未完成调用链核查。',
          latestReplyAuthor: 'maintainer',
          latestReplyAuthorType: 'User',
          latestReplyAuthorAssociation: 'MEMBER',
        },
        {
          ...root,
          author: 'github-actions',
          authorType: 'Bot',
          ruleId: 'XPLAT-01',
          isResolved: false,
          latestReply: 'Not confirmed on Android yet; 未证实.',
          latestReplyAuthor: 'maintainer',
          latestReplyAuthorType: 'User',
          latestReplyAuthorAssociation: 'MEMBER',
        },
        {
          ...root,
          author: 'github-actions',
          authorType: 'Bot',
          ruleId: 'XPLAT-01',
          isResolved: false,
          latestReply: '结论：排除',
          latestReplyAuthor: 'untrusted-commenter',
          latestReplyAuthorType: 'User',
          latestReplyAuthorAssociation: 'NONE',
        },
      ],
    },
  });
  assert.equal(
    ledgerBlocked.find((e) => e.ruleId === 'SCOPE-01').state,
    'OPEN',
  );
  assert.equal(
    ledgerBlocked.find((e) => e.ruleId === 'XPLAT-01').state,
    'OPEN',
  );

  // 2. Long >400-char evidence mentioning past uncertainty but ending in Conclusion: 排除
  //    followed by a thank-you reply still settles.
  const longEvidence = `Previously unconfirmed on Android.\n${'Evidence details from source trace. '.repeat(12)}\nConclusion: 排除 (by design)`;
  const ledgerSettled = buildFindingLedger(items, {
    headSha: 'h2',
    priorContext: {
      waivers: [],
      reviewThreads: [
        {
          ...root,
          author: 'github-actions',
          authorType: 'Bot',
          ruleId: 'XPLAT-01',
          isResolved: true,
          latestReply: 'Thanks for confirming!',
          latestReplyAuthor: 'author-dev',
          latestReplyAuthorType: 'User',
          latestReplyAuthorAssociation: 'MEMBER',
          replies: [
            {
              body: longEvidence,
              author: 'reviewer-dev',
              authorType: 'User',
              authorAssociation: 'MEMBER',
            },
            {
              body: 'Thanks for confirming!',
              author: 'author-dev',
              authorType: 'User',
              authorAssociation: 'MEMBER',
            },
          ],
        },
      ],
    },
  });
  const settledVerification = ledgerSettled.find(
    (e) => e.ruleId === 'XPLAT-01',
  );
  assert.equal(settledVerification.state, 'ACKNOWLEDGED');
  assert.equal(settledVerification.resolvedBy, 'reviewer-dev');
  assert.match(settledVerification.resolutionNote, /Conclusion: 排除/);

  // 3. Authorized retraction after an earlier conclusive verdict reopens to OPEN.
  const ledgerRetracted = buildFindingLedger(items, {
    headSha: 'h2',
    priorContext: {
      waivers: [],
      reviewThreads: [
        {
          ...root,
          author: 'github-actions',
          authorType: 'Bot',
          ruleId: 'XPLAT-01',
          isResolved: false,
          latestReply: 'Conclusion: 仍待验证 — need real device recheck.',
          latestReplyAuthor: 'reviewer-dev',
          latestReplyAuthorType: 'User',
          latestReplyAuthorAssociation: 'MEMBER',
          replies: [
            {
              body: 'Conclusion: 排除 (by design)',
              author: 'reviewer-dev',
              authorType: 'User',
              authorAssociation: 'MEMBER',
            },
            {
              body: 'Conclusion: 仍待验证 — need real device recheck.',
              author: 'reviewer-dev',
              authorType: 'User',
              authorAssociation: 'MEMBER',
            },
          ],
        },
      ],
    },
  });
  assert.equal(
    ledgerRetracted.find((e) => e.ruleId === 'XPLAT-01').state,
    'OPEN',
  );
});

test('compaction keeps every current rule ahead of historical ledger entries', () => {
  const items = ARCH_BRIEF_RULES.map(({ id: ruleId, title }) => ({
    ruleId,
    title,
    status: 'NEEDS_VERIFY',
    severity: 'P1',
    owner: 'finder',
    files: ['a.ts'],
    finding: '核查风险'.repeat(100),
    questionForFinder: 'verify this issue'.repeat(20),
  }));
  const ruleId = items.at(-1).ruleId;
  const ledger = buildFindingLedger(items, {
    cache: {
      ledger: [
        {
          findingKey: 'ROOT-01:previous.ts',
          ruleId: 'ROOT-01',
          state: 'FIXED',
        },
      ],
    },
    priorContext: { waivers: [{ ruleId, by: 'owner', reason: 'reviewed' }] },
  });
  const brief = {
    schema: SCHEMA_VERSION,
    items,
    ledger,
    gateSignals: buildGateSignals({ items }, ledger),
  };
  const decoded = parseArchBriefComment(
    `\n<!-- onekey-arch-brief-json:${encodeBriefPayload(brief)} -->`,
  );
  assert.equal(
    decoded.ledger.find((e) => e.ruleId === ruleId)?.state,
    'WAIVED',
  );
  assert.equal(decoded.gateSignals.openVerifications.length, items.length - 1);
});

test('compacts 24-rule Chinese briefs within embedded byte limit and reconstructs gateSignals on parse', async () => {
  const chineseDesc =
    '跨平台金额输入路径在状态切换与异步刷新后可能产生显示值与提交值不一致的风险，需要结合调用链与真机行为核查边界条件。';
  const statuses = ['FAIL', 'NEEDS_VERIFY', 'NEEDS_DECISION'];
  const ownersByStatus = {
    FAIL: 'fixer',
    NEEDS_VERIFY: 'finder',
    NEEDS_DECISION: 'architect',
  };
  const items = Array.from({ length: 24 }, (_, idx) => {
    const id = `RULE-${String(idx + 1).padStart(2, '0')}`;
    const status = statuses[idx % 3];
    return {
      ruleId: id,
      dimension: 'scope_hygiene',
      title: `架构规则检查项 ${idx + 1}`,
      status,
      severity: 'P1',
      owner: ownersByStatus[status],
      files: [
        `packages/kit/src/views/Module${idx + 1}/Component${idx + 1}.tsx`,
      ],
      diffAnchor: null,
      changeEvidence: chineseDesc,
      finding: `${id}: ${chineseDesc}`,
      directive: status === 'FAIL' ? `修复指令：${chineseDesc}` : null,
      questionForFinder:
        status === 'NEEDS_VERIFY' ? `核查问题：${chineseDesc}` : null,
      decisionQuestion:
        status === 'NEEDS_DECISION' ? `待决问题：${chineseDesc}` : null,
      verifyHint: `验证方式：${chineseDesc}`,
    };
  });
  const ledger = buildFindingLedger(items);
  const brief = {
    schema: SCHEMA_VERSION,
    prNumber: 15_180,
    baseSha: 'base-sha',
    headSha: 'head-sha',
    inputDigest: 'in-digest',
    semanticDigest: 'sem-digest',
    prStage: 'early',
    runCount: 1,
    mode: 'full_llm',
    model: DEFAULT_MODEL,
    fallbackReason: null,
    health: {
      status: 'ok',
      mode: 'full_llm',
      reason: null,
      primaryModel: DEFAULT_MODEL,
      usedModel: DEFAULT_MODEL,
      fallbackAttempted: false,
      priorContextIncomplete: false,
      priorContextWarnings: [],
    },
    summary: {
      oneLineIntent: chineseDesc,
      rootCauseAssessment: 'root_cause',
      rootCauseRationale: chineseDesc,
      overallRisk: 'HIGH',
    },
    stats: {
      changedFiles: 24,
      additions: 1200,
      deletions: 300,
      packages: ['kit', 'components'],
      triggeredRuleCount: 24,
    },
    items,
    ledger,
    contextForFinders: {
      runtimeScope: 'both (main + bg)',
      touchedBoundaries: ['shared_ui_component', 'storage_or_mmkv'],
      focusAreas: items.map((i) => `${i.ruleId}: ${chineseDesc}`),
      outOfScope: [chineseDesc],
    },
  };
  brief.gateSignals = evaluateGateCompatibility(brief).gateSignals;

  const encoded = encodeBriefPayload(brief);
  assert.ok(
    encoded.length <= 28_000,
    `Expected compacted payload <= 28000 bytes, got ${encoded.length}`,
  );
  const markdown = renderArchBriefComment(brief);
  assert.ok(
    markdown.length < 65_536,
    `Expected rendered markdown < 65536 chars, got ${markdown.length}`,
  );
  const decoded = parseArchBriefComment(markdown);
  assert.ok(
    decoded,
    '24-rule Chinese brief must round-trip via parseArchBriefComment',
  );
  assert.equal(decoded.health.status, 'ok');
  assert.equal(decoded.gateSignals.hardBlockers.length, 8);
  assert.equal(decoded.gateSignals.openVerifications.length, 8);
  assert.equal(decoded.gateSignals.openDecisions.length, 8);

  // Verify compactedMinimal cache payloads are never reused as a full analysis cache hit.
  const minimalCache = {
    ...brief,
    compactedMinimal: true,
    items: brief.items.map((item) => ({
      ruleId: item.ruleId,
      status: item.status,
      severity: item.severity,
      owner: item.owner,
      files: item.files.slice(0, 1),
      finding: item.finding.slice(0, 24),
    })),
  };
  const notReused = await analyzeArchWithModel(
    extractArchFacts({
      number: 15_180,
      baseRefOid: 'base-sha',
      headRefOid: 'head-sha',
      title: 'feat: minimal cache guard',
      body: '',
      diffText: '',
    }),
    [],
    { cache: minimalCache, layerAOnly: true },
  );
  assert.notEqual(notReused.cached, true);
});

test('invalidates semantic cache when an inspected non-diff dependency changes across base merge', async (t) => {
  const prFile = 'packages/components/src/primitives/Button/index.tsx';
  const callerFile = 'packages/kit/src/views/Send/caller.ts';
  const source = ['export function Button() {', '  return 1;', '}'];
  const { repoRoot, headSha } = commitScanFixture(t, prFile, source, {
    [callerFile]: ['export const useCaller = () => "v1";'],
  });
  const shiftedHead = commitScanSources(repoRoot, {
    [prFile]: [...Array(24).fill(''), ...source],
  });
  const scan = (head, base, offset) =>
    extractArchFacts(
      {
        number: 15_210,
        baseRefOid: base,
        headRefOid: head,
        title: 'feat: button',
        diffText: [
          `diff --git a/${prFile} b/${prFile}`,
          `--- a/${prFile}`,
          `+++ b/${prFile}`,
          `@@ -${offset},1 +${offset},2 @@`,
          ' export function Button() {',
          '+  return 1;',
        ].join('\n'),
      },
      { repoRoot },
    );
  const facts1 = scan(headSha, 'base-a', 1);
  const rules1 = selectTriggeredRules(facts1);

  let llmCalls = 0;
  const mockFetch = async (_url, init) => {
    llmCalls += 1;
    const req = JSON.parse(init.body);
    const hasToolOutput = req.input.some(
      (entry) => entry.type === 'function_call_output',
    );
    if (!hasToolOutput) {
      return {
        ok: true,
        json: async () => ({
          status: 'completed',
          output: [
            {
              type: 'function_call',
              call_id: 'call_read_caller',
              name: 'read_file_lines',
              arguments: JSON.stringify({
                path: callerFile,
                startLine: 1,
                endLine: 5,
              }),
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
                    oneLineIntent: 'Button update',
                    rootCauseAssessment: 'root_cause',
                    rootCauseRationale: 'Checked caller.',
                    overallRisk: 'LOW',
                  },
                  items: [],
                  contextForFinders: {
                    runtimeScope: 'main',
                    touchedBoundaries: ['shared_ui_component'],
                    focusAreas: [],
                    outOfScope: [],
                  },
                }),
              },
            ],
          },
        ],
      }),
    };
  };

  const first = await analyzeArchWithModel(facts1, rules1, {
    repoRoot,
    apiKey: 'mock-key',
    fetchImpl: mockFetch,
  });
  assert.equal(llmCalls, 2);
  assert.equal(first.inspectedContext.length, 1);
  assert.equal(first.inspectedContext[0].path, callerFile);

  // Case A: base merge shifts line numbers only; inspected caller file is unchanged -> cache HIT.
  const factsShiftOnly = scan(shiftedHead, 'base-b', 25);
  const reused = await analyzeArchWithModel(
    factsShiftOnly,
    selectTriggeredRules(factsShiftOnly),
    {
      repoRoot,
      cache: first,
      apiKey: 'mock-key',
      fetchImpl: async () => {
        assert.fail(
          'Expected semantic cache hit when inspected file is unchanged',
        );
      },
    },
  );
  assert.equal(reused.cached, true);
  assert.equal(reused.cacheHitType, 'semantic');

  // Case B: base merge modifies the non-diff caller file that Layer B inspected -> cache INVALIDATED.
  const updatedHead = commitScanSources(repoRoot, {
    [callerFile]: ['export const useCaller = () => "v2-breaking";'],
  });
  const factsUpdated = scan(updatedHead, 'base-c', 25);
  const rerun = await analyzeArchWithModel(
    factsUpdated,
    selectTriggeredRules(factsUpdated),
    {
      repoRoot,
      cache: first,
      apiKey: 'mock-key',
      fetchImpl: mockFetch,
    },
  );
  assert.notEqual(rerun.cached, true);
  assert.equal(llmCalls, 4);
});

test('marks priorContextIncomplete in health when CLI receives unreadable prior-context-file', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-arch-prior-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ctxPath = path.join(dir, 'context.json');
  const badPriorPath = path.join(dir, 'bad-prior.json');
  const outJson = path.join(dir, 'out.json');
  fs.writeFileSync(
    ctxPath,
    JSON.stringify({
      number: 15_220,
      baseRefOid: 'b1',
      headRefOid: 'h1',
      title: 'feat: test incomplete prior',
      body: '',
      files: [],
      diffText: '',
    }),
  );
  fs.writeFileSync(badPriorPath, '{broken json', 'utf8');
  execFileSync(
    process.execPath,
    [
      path.join(__dirname, 'pr-arch-brief.js'),
      '--context',
      ctxPath,
      '--prior-context-file',
      badPriorPath,
      '--layer-a-only',
      '--out-json',
      outJson,
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const written = JSON.parse(fs.readFileSync(outJson, 'utf8'));
  assert.equal(written.health.priorContextIncomplete, true);
  assert.deepEqual(written.health.priorContextWarnings, [
    'prior_context_file_parse_failed',
  ]);
});

test('sticky policies suppress even anchored leads and preserve evidenced OBS-04 failures', () => {
  const file = 'apps/desktop/src-electron/window.ts';
  const quote = 'export const ipcOpen = true;';
  const diff = parsePrDiff(
    [`diff --git a/${file} b/${file}`, '@@ -0,0 +1 @@', `+${quote}`].join('\n'),
  );
  const item = {
    files: [file],
    finding: 'Review the added entry.',
    changeEvidence: quote,
    directive: 'Restrict access.',
    questionForFinder: 'Verify the entry.',
    diffAnchor: { path: file, line: 1, side: 'RIGHT', quote },
  };
  const items = [
    'BUILD-01',
    'BUILD-02',
    'XPLAT-02',
    'SCOPE-05',
    'SCOPE-06',
    'OBS-04',
  ].flatMap((ruleId) =>
    ['FAIL', 'NEEDS_VERIFY'].map((status) => ({ ...item, ruleId, status })),
  );
  const comments = buildInlineReviewComments({ items }, diff);
  assert.equal(comments.length, 1);
  assert.match(comments[0].body, /onekey-pr-arch-brief-inline:OBS-04:FAIL/);
});

test('SCOPE-06 groups domains, ignores duplicate keys and exempts syncs', () => {
  const files = ['Perp', 'Swap', 'Earn', 'Market'].map(
    (view) => `packages/kit/src/views/${view}/page.tsx`,
  );
  const detect = (title, paths = files) =>
    selectTriggeredRules(extractArchFacts({ title, files: paths })).find(
      (r) => r.id === 'SCOPE-06',
    );
  assert.equal(detect('fix: independent changes').inlinePolicy, 'sticky_only');
  assert.ok(detect('fix: OK-1 OK-2', files.slice(0, 2)));
  assert.equal(detect('fix: OK-1 ok-1', files.slice(0, 2)), undefined);
  assert.equal(
    detect('chore: sync release/v6.8.0 round 4 to x (OK-1 OK-2 OK-3)'),
    undefined,
  );
});

test('SCOPE-06 groups UI and related services and exempts GitHub reverts', () => {
  const files = [
    'packages/kit/src/views/Swap/a.ts',
    ...['Swap', 'AccountSelector', 'AccountProfile'].map(
      (name) => `packages/kit-bg/src/services/Service${name}.ts`,
    ),
  ];
  const matches = (title) =>
    selectTriggeredRules(extractArchFacts({ files, title })).some(
      (rule) => rule.id === 'SCOPE-06',
    );
  assert.equal(matches('feat: swap'), false);
  assert.equal(matches('Revert "feat: swap (OK-1 OK-2 OK-3)"'), false);
  assert.equal(matches('feat: swap (OK-1 OK-2 OK-3)'), true);
});

test('same-head edits refresh SCOPE-06 without advancing the review stage', async () => {
  const tickets = 'OK-1 OK-2 OK-3';
  const analyze = (title, body, cache) => {
    const facts = extractArchFacts({
      title,
      body,
      headSha: 'h1',
      files: ['a.ts'],
    });
    return analyzeArchWithModel(facts, selectTriggeredRules(facts), {
      layerAOnly: true,
      cache,
    });
  };
  const bundled = (brief) =>
    brief.gateSignals.openDecisions.some((item) => item.ruleId === 'SCOPE-06');
  const opened = await analyze(tickets, '');
  const removed = await analyze('fix: labels', '', opened);
  const restored = await analyze('fix: labels', tickets, removed);
  assert.equal(bundled(opened), true);
  assert.equal(bundled(removed), false);
  assert.equal(bundled(restored), true);
});

test('small multi-ticket changes reach the sticky brief on first review', async () => {
  const facts = extractArchFacts({
    title: 'fix: labels (OK-1 OK-2 OK-3)',
    files: ['packages/kit/src/views/Swap/label.ts'],
    diffText: '',
  });
  const brief = await analyzeArchWithModel(facts, selectTriggeredRules(facts), {
    apiKey: '',
  });
  assert.equal(brief.summary.overallRisk, 'LOW');
  const workflow = fs.readFileSync(
    path.join(__dirname, '../../.github/workflows/pr-arch-brief.yml'),
    'utf8',
  );
  const predicate = workflow.match(/SHOULD_POST=\$\(node -p '([\s\S]+?)'\)/)[1];
  const shouldPost = (b) =>
    vm.runInNewContext(predicate, {
      require: () => ({ readFileSync: () => JSON.stringify(b) }),
    });
  assert.equal(shouldPost(brief), 'true');
  assert.equal(
    shouldPost({ ...brief, gateSignals: { openDecisions: [] }, items: [] }),
    'false',
  );
});

test('sticky verification is specific to the current head, trusted reviewer, finding and status', async () => {
  const head = '1234567890abcdef'.repeat(2);
  const item = {
    ruleId: 'OBS-04',
    status: 'NEEDS_VERIFY',
    files: ['a.ts'],
    severity: 'P1',
    finding: 'Review origin',
    diffAnchor: null,
  };
  const context = {
    headSha: head,
    files: ['a.ts'],
    diffText: [
      'diff --git a/a.ts b/a.ts',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/a.ts',
      '@@ -0,0 +1 @@',
      '+run();',
    ].join('\n'),
  };
  const facts = extractArchFacts(context);
  const brief = await analyzeArchWithModel(facts, selectTriggeredRules(facts), {
    apiKey: '',
  });
  const render = (entry) =>
    renderArchBriefComment({ ...brief, items: [entry], ledger: [] });
  const command = render(item).match(/Verify [^\x60]+?(?= <证实)/)[0];
  const member = {
    user: { login: 'owner', type: 'User' },
    author_association: 'MEMBER',
    body: `${command} 排除 origin is checked`,
  };
  const state = (comments, entry = item, sha = head) =>
    buildFindingLedger([entry], {
      headSha: sha,
      priorContext: {
        stickyVerifications: parseStickyVerifications(comments, sha),
      },
    })[0].state;
  assert.equal(state([member]), 'ACKNOWLEDGED');
  const priorContext = JSON.parse(
    JSON.stringify({
      stickyVerifications: parseStickyVerifications([member], head),
    }),
  );
  const otherHead = head.slice(0, 12) + 'f'.repeat(28);
  const storedState = (headSha, overrides = {}) =>
    buildFindingLedger([{ ...item, ...overrides }], {
      headSha,
      priorContext,
    })[0].state;
  assert.equal(storedState(head), 'ACKNOWLEDGED');
  assert.equal(storedState(otherHead), 'OPEN');
  assert.equal(storedState(undefined), 'OPEN');
  assert.equal(storedState(head, { status: 'FAIL' }), 'OPEN');

  let cache = { ...brief, items: [item], ledger: [] };
  for (const [headSha, cacheHitType, verifyState] of [
    [head, 'exact', 'ACKNOWLEDGED'],
    [otherHead, 'semantic', 'OPEN'],
  ]) {
    const revision = extractArchFacts({ ...context, headSha });
    const hit = await analyzeArchWithModel(
      revision,
      selectTriggeredRules(revision),
      {
        cache,
        priorContext,
        layerAOnly: true,
        apiKey: '',
      },
    );
    assert.equal(hit.cacheHitType, cacheHitType);
    assert.deepEqual(
      hit.ledger.map((entry) => entry.state),
      [verifyState],
    );
    cache = hit;
  }

  delete priorContext.stickyVerifications[0].headSha;
  assert.equal(storedState(head), 'OPEN');
  const verify = (suffix) => ({ ...member, body: `${command} ${suffix}` });
  for (const evidence of ['排除 checked\nsecond line', '排除\r\nchecked']) {
    assert.equal(state([verify(evidence)]), 'ACKNOWLEDGED');
  }
  assert.equal(
    state([verify(`排除 checked\n${command} 证实 reproduced`)]),
    'OPEN',
  );
  const ledger = buildFindingLedger([item], {
    headSha: head,
    priorContext: {
      stickyVerifications: parseStickyVerifications(
        [member, verify('证实 reproduced')],
        head,
      ),
    },
  });
  const active = { ...brief, items: [item], ledger };
  assert.equal(buildGateSignals(active, ledger).openVerifications.length, 1);
  assert.match(renderArchBriefComment(active), /#### 🔍 Finder/);
  assert.equal(
    state([member], { ...item, finding: 'different origin risk' }),
    'OPEN',
  );
  assert.equal(
    state([member], { ...item, changeEvidence: 'new evidence' }),
    'OPEN',
  );
  assert.equal(
    state([
      {
        ...member,
        body: `${command} 排除 unverified origins are rejected by verifyOrigin()`,
      },
    ]),
    'ACKNOWLEDGED',
  );
  assert.equal(
    state([
      { ...member, body: 'Verify 1234567890ab OBS-04:a.ts 排除 old format' },
    ]),
    'OPEN',
  );
  const inline = {
    ...item,
    ruleId: 'ROOT-02',
    questionForFinder: 'Check call',
    finding: 'long finding '.repeat(2000),
    diffAnchor: { path: 'a.ts', line: 1, side: 'RIGHT', quote: 'run();' },
  };
  const [published] = buildInlineReviewComments(
    { items: [inline] },
    parsePrDiff('diff --git a/a.ts b/a.ts\n@@ -0,0 +1 @@\n+run();'),
  );
  const thread = {
    ...published,
    originalCommit: head,
    isOutdated: false,
    author: 'github-actions',
    authorType: 'Bot',
    ruleId: inline.ruleId,
    replies: [
      {
        body: '结论：排除',
        authorType: 'User',
        authorAssociation: 'MEMBER',
        createdAt: '2026-01-02T00:00:00Z',
      },
    ],
  };
  const cachedInline = parseArchBriefComment(render(inline)).items[0];
  const inlineState = (entry, sha, comments = []) =>
    buildFindingLedger([entry], {
      headSha: sha,
      priorContext: {
        reviewThreads: [thread],
        stickyVerifications: parseStickyVerifications(comments, sha),
      },
    })[0].state;
  assert.ok(cachedInline.finding.length < inline.finding.length);
  assert.equal(inlineState(cachedInline, head), 'ACKNOWLEDGED');
  const inlineCommand = render(inline).match(/Verify [^\x60]+?(?= <证实)/)[0];
  for (const [createdAt, expected] of [
    ['2026-01-01T00:00:00Z', 'ACKNOWLEDGED'],
    ['2026-01-02T00:00:00Z', 'OPEN'],
    ['2026-01-03T00:00:00Z', 'OPEN'],
  ]) {
    const confirmed = {
      ...member,
      body: `${inlineCommand} 证实 reproduced`,
      created_at: createdAt,
    };
    assert.equal(inlineState(cachedInline, head, [confirmed]), expected);
  }
  assert.equal(
    inlineState({ ...inline, finding: 'different risk' }, head),
    'OPEN',
  );
  const next = 'f'.repeat(40);
  const nextBrief = renderArchBriefComment({
    ...brief,
    headSha: next,
    items: [cachedInline],
    ledger: [],
  });
  const nextCommand = nextBrief.match(/Verify [^\x60]+?(?= <证实)/)[0];
  const exclusion = { ...member, body: `${nextCommand} 排除 checked` };
  assert.equal(inlineState(cachedInline, next), 'OPEN');
  assert.equal(inlineState(cachedInline, next, [exclusion]), 'ACKNOWLEDGED');
  assert.equal(
    inlineState(cachedInline, next, [
      exclusion,
      { ...member, body: `${nextCommand} 证实 reproduced` },
    ]),
    'OPEN',
  );
  const large = { ...item, finding: 'long finding '.repeat(2000) };
  const text = render(large);
  const cached = parseArchBriefComment(text).items[0];
  assert.ok(cached.finding.length < large.finding.length);
  assert.equal(
    state(
      [
        {
          ...member,
          body: `${text.match(/Verify [^\x60]+?(?= <证实)/)[0]} 排除 checked`,
        },
      ],
      cached,
    ),
    'ACKNOWLEDGED',
  );
  assert.equal(state([member], item, 'abc'), 'OPEN');
  assert.equal(state([member], { ...item, files: ['b.ts'] }), 'OPEN');
  assert.equal(state([member], { ...item, status: 'FAIL' }), 'OPEN');
  assert.equal(state([{ ...member, author_association: 'NONE' }]), 'OPEN');
  assert.equal(
    state([{ ...member, user: { login: 'bot', type: 'Bot' } }]),
    'OPEN',
  );
  assert.equal(
    state([
      member,
      {
        ...member,
        body: `${command} 仍待验证 need evidence`,
      },
    ]),
    'OPEN',
  );
});

test('SCOPE-06 limits bump exemptions to version syncs', () => {
  const flagged = (title) =>
    selectTriggeredRules(
      extractArchFacts({
        title: `${title} (OK-1 OK-2 OK-3)`,
      }),
    ).some((rule) => rule.id === 'SCOPE-06');
  assert.ok(flagged('fix: bump retry limit'));
  assert.ok(flagged('chore: bump retry limit to 3'));
  assert.equal(flagged('chore: bump app version to 6.9.0'), false);
});

test('SCOPE-06 reads distinct keys and standard revert markers from the full description', () => {
  const context = {
    title: 'fix: OK-1',
    body: `${'x'.repeat(2100)} ok-1 OK-2 OK-3`,
  };
  const facts = extractArchFacts(context);
  assert.deepEqual(facts.prPurity.jiraKeys, ['OK-1', 'OK-2', 'OK-3']);
  assert.ok(selectTriggeredRules(facts).some((rule) => rule.id === 'SCOPE-06'));
  const reverted = extractArchFacts({
    ...context,
    body: `${context.body}\nThis reverts commit ${'a'.repeat(40)}.`,
  });
  assert.equal(
    selectTriggeredRules(reverted).some((rule) => rule.id === 'SCOPE-06'),
    false,
  );
});

test('SCOPE-06 attributes shared services to their product regardless of file order', () => {
  const service = (name) => `packages/kit-bg/src/services/Service${name}.ts`;
  const view = (name) => `packages/kit/src/views/${name}/hook.ts`;
  const domains = (...files) =>
    extractArchFacts({ title: 'fix: OK-1 OK-2', files }).prPurity
      .featureDomains;
  const perps = service('HyperLiquid/ServiceHyperliquidExchange');
  assert.deepEqual(domains(service('Swap'), perps), ['Perp', 'Swap']);
  assert.deepEqual(domains(perps, view('PerpTrade')), ['Perp']);
  const staking = service('Staking');
  assert.deepEqual(domains(staking, view('Borrow')), ['Borrow']);
  assert.deepEqual(domains(view('Borrow'), staking, view('Earn')), [
    'Borrow',
    'Earn',
  ]);
  assert.deepEqual(domains(staking), ['Earn']);
});

test('SCOPE-06 counts FiatCrypto and separates product changes from shared views', () => {
  const service = 'packages/kit-bg/src/services/ServiceFiatCrypto.ts';
  const view = (file) => `packages/kit/src/views/${file}`;
  const fiat = view('FiatCrypto/pages/HeadlessBuy/index.tsx');
  const borrow = view('Borrow/hooks/useBorrowConfirmationScope.ts');
  const staking = view('Staking/hooks/useCommittedEarnScopeGuard.ts');
  const earn = view('Earn/pages/EarnPayWithTokenSelect/index.tsx');
  const chain = view('ChainSelector/hooks/useChainSelector.ts');
  const swapSelector = view(
    'Swap/components/SwapTokenSelectorDesktop/index.tsx',
  );
  const swap = view('Swap/pages/SwapMainLand/index.tsx');
  const market = view('Market/index.tsx');

  for (const [files, expected] of [
    [
      [borrow, earn, swap],
      ['Borrow', 'Earn', 'Swap'],
    ],
    [
      [borrow, earn, swap, service],
      ['Borrow', 'Earn', 'FiatCrypto', 'Swap'],
    ],
    [[service, fiat], ['FiatCrypto']],
    [[borrow, staking], ['Borrow']],
    [[earn, chain, swapSelector], ['Earn']],
    [[swapSelector], ['Swap']],
    [
      [borrow, view('Staking/pages/Stake/index.tsx')],
      ['Borrow', 'Earn'],
    ],
    [
      [earn, chain, swapSelector, swap, market, borrow],
      ['Borrow', 'Earn', 'Market', 'Swap'],
    ],
  ]) {
    const facts = extractArchFacts({ files });
    assert.deepEqual(facts.prPurity.featureDomains, expected);
    assert.deepEqual(
      extractArchFacts({ files: files.toReversed() }).prPurity,
      facts.prPurity,
    );
    assert.equal(
      selectTriggeredRules(facts).some((rule) => rule.id === 'SCOPE-06'),
      expected.length >= 4,
    );
  }
});

test('SCOPE-06 distinguishes Earn-only hooks from shared Borrow dependencies', () => {
  const hooks = 'packages/kit/src/views/Staking/hooks';
  const borrow =
    'packages/kit/src/views/Borrow/hooks/useBorrowConfirmationScope.ts';
  const registration = `${hooks}/useEarnRegistrationTask.ts`;
  const borrowApi = `${hooks}/useBorrowApiParams.ts`;
  for (const [files, expected, body, flagged] of [
    [[borrow, registration], ['Borrow', 'Earn'], 'OK-2', true],
    [[borrow, registration], ['Borrow', 'Earn'], 'ok-1', false],
    [[registration], ['Earn'], 'OK-2', false],
    [[borrowApi], ['Earn'], 'OK-2', false],
    [[borrow, borrowApi, registration], ['Borrow', 'Earn'], 'OK-2', true],
    [[borrow, borrowApi], ['Borrow'], 'OK-2', false],
    ...['useCommittedEarnScopeGuard', 'useEarnAccount', 'useUtilsHooks'].map(
      (hook) => [[borrow, `${hooks}/${hook}.ts`], ['Borrow'], 'OK-2', false],
    ),
  ]) {
    for (const ordered of [files, files.toReversed()]) {
      const facts = extractArchFacts({
        title: 'fix: OK-1',
        body,
        files: ordered,
      });
      assert.deepEqual(facts.prPurity.featureDomains, expected);
      assert.equal(
        selectTriggeredRules(facts).some((rule) => rule.id === 'SCOPE-06'),
        flagged,
      );
    }
  }
});

test('legacy replies cannot settle sticky or fail-only leads after a push', () => {
  for (const ruleId of ['BUILD-01', 'OBS-04']) {
    const [entry] = buildFindingLedger(
      [
        {
          ruleId,
          status: 'NEEDS_VERIFY',
          files: ['a.ts'],
          finding: 'new lead',
        },
      ],
      {
        priorContext: {
          reviewThreads: [
            {
              path: 'a.ts',
              ruleId,
              author: 'github-actions',
              authorType: 'Bot',
              isOutdated: true,
              latestReply: 'Conclusion: false positive',
              latestReplyAuthor: 'owner',
              latestReplyAuthorType: 'User',
              latestReplyAuthorAssociation: 'MEMBER',
            },
          ],
        },
      },
    );
    assert.equal(entry.state, 'OPEN');
  }
});
