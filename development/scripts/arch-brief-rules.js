'use strict';

/**
 * Declarative OneKey PR Architecture Checkup rules.
 *
 * Each rule declares deterministic activation predicates over Layer A facts,
 * sharp OneKey-specific check questions for Layer B (`gpt-6.2-sol`), and
 * default handoff ownership for Finder AI, Fixer AI, or Human Architect.
 */

const DIMENSIONS = {
  intent_root_cause: {
    key: 'intent_root_cause',
    label: 'A. 意图、根因与状态机韧性',
  },
  scope_hygiene: {
    key: 'scope_hygiene',
    label: 'B. 范围纯度、夹带私货与反过度设计',
  },
  storage_topology: {
    key: 'storage_topology',
    label: 'C. 存储选型、状态真源与运行时拓扑',
  },
  cross_platform: {
    key: 'cross_platform',
    label: 'D. 三端同构、跨端一致性与容器边界',
  },
  logging_privacy: {
    key: 'logging_privacy',
    label: 'E. 可观测性、日志规范与安全隐私',
  },
  build_side_effects: {
    key: 'build_side_effects',
    label: 'F. 打包构建、供应链与 CI 缓存',
  },
};

function uniq(items) {
  return [...new Set((items || []).filter(Boolean))];
}

function filesMatching(files, regex) {
  return files.filter((file) => regex.test(file));
}

const TEST_FILE_RE =
  /(?:^|\/)(?:__tests__|__mocks__|e2e|tests?)\/|\.(?:test|spec|node-test|e2e)\.[cm]?[jt]sx?$/i;

const NON_RUNTIME_CLIENT_FILE_RE =
  /(?:^|\/)(?:__fixtures__|__test-utils__|@tests|__generated__|formal|codegen|tools|bin|cli|stories|storybook|harness|benchmarks?)\/|\.(?:stories|story|bench|harness|fixture)\.[cm]?[jt]sx?$|\.(?:mjs|cjs)$/i;

const LOGGER_INFRA_FILE_RE =
  /^(?:packages\/shared\/src\/logger\/|apps\/desktop\/app\/logger(?:\.|\/)|apps\/mobile\/src\/logger(?:\.|\/))/i;

function isRawConsoleRestrictedFile(file) {
  return isClientRuntimeFile(file) && !LOGGER_INFRA_FILE_RE.test(file);
}

// OBS-02 is a client logging policy. Build and release tools have their own output contracts.
function isClientRuntimeFile(file) {
  if (
    typeof file !== 'string' ||
    TEST_FILE_RE.test(file) ||
    NON_RUNTIME_CLIENT_FILE_RE.test(file)
  )
    return false;
  if (file === 'background.js') return true;
  const [root, project, entry, child] = file.split('/');
  if (root === 'packages') {
    // Provider loads the theme and its platform animation modules at runtime.
    return (
      entry === 'src' ||
      entry === 'colors' ||
      (project === 'components' &&
        !child &&
        /^tamagui\.(?:config|animations)(?:\.(?:native|web|ios|android|desktop|ext))?\.[jt]sx?$/.test(
          entry,
        ))
    );
  }
  if (root !== 'apps' || project === 'cli' || project === 'playground')
    return false;
  if (!child)
    return /^(?:App|index|background|startWalletApp|sentry|jsReady)\.[jt]sx?$/.test(
      entry,
    );
  if (entry === 'android') return child !== 'build-logic';
  return [
    'src',
    'app',
    'pages',
    'utils',
    'rendererPreload',
    'native-modules',
    'shims',
    'ios',
  ].includes(entry);
}

const ARCH_BRIEF_RULES = [
  // =========================================================================
  // A. Intent, Root Cause & State-Machine Resilience (ROOT-*)
  // =========================================================================
  {
    id: 'ROOT-01',
    dimension: 'intent_root_cause',
    title: '治本 vs 绕过',
    defaultOwner: 'architect',
    defaultSeverity: 'P1',
    question:
      'Explain in one clear sentence what this PR actually does, and assess whether it fixes the underlying root cause or applies a surface workaround (silent catch, UI mask, or retry patch).',
    verifyHint:
      'Trace the failure origin vs the changed call site to confirm the root cause is addressed.',
    match(facts) {
      return {
        matched: facts.changedFiles.length > 0,
        reasons: ['baseline_always_check'],
        files: facts.changedFiles.slice(0, 8),
      };
    },
  },
  {
    id: 'ROOT-02',
    dimension: 'intent_root_cause',
    title: '异常态自愈与重试可达性',
    defaultOwner: 'finder',
    defaultSeverity: 'P1',
    question:
      'On download, extraction, hash check, network, IndexedDB, or storage failure, can the state machine get stuck in an intermediate state, block the UI, or strip the user of a clean retry path?',
    verifyHint:
      'Inspect every error/catch branch and verify state transitions reset cleanly to a retryable state.',
    match(facts) {
      const files = uniq([
        ...filesMatching(
          facts.changedFiles,
          /(?:update|ota|download|install|indexeddb|migration|recovery|sync|retry|state[-_]?machine)/i,
        ),
        ...facts.signals.silentCatchFiles,
        ...facts.signals.asyncErrorFiles,
      ]);
      return {
        matched: files.length > 0,
        reasons:
          files.length > 0 ? ['async_or_state_recovery_paths_touched'] : [],
        files,
      };
    },
  },
  {
    id: 'ROOT-03',
    dimension: 'intent_root_cause',
    title: '回合并 / 迁移语义一致性',
    defaultOwner: 'finder',
    defaultSeverity: 'P1',
    question:
      'For this back-merge, cherry-pick, or carry-forward PR, verify whether synced logic preserves original semantics without dropped commits, reverted fixes, or broken conflict resolutions.',
    verifyHint:
      'Compare carried-forward hunks against the referenced source branch/PR intent.',
    match(facts) {
      const isBackMerge =
        /\b(?:back[- ]?merge|cherry[- ]?pick|carry\s+forward|sync\s+release|hotfix)\b|同步热更|回合并/i.test(
          `${facts.title}\n${facts.body}`,
        );
      return {
        matched: isBackMerge,
        reasons: isBackMerge ? ['back_merge_or_carry_forward_pr'] : [],
        files: isBackMerge ? facts.changedFiles.slice(0, 10) : [],
      };
    },
  },

  // =========================================================================
  // B. Scope Purity, Piggybacked Changes & Anti-Bloat (SCOPE-*)
  // =========================================================================
  {
    id: 'SCOPE-01',
    dimension: 'scope_hygiene',
    title: '底层 / 公共模块夹带核查',
    defaultOwner: 'architect',
    defaultSeverity: 'P1',
    question:
      'This PR touches shared UI primitives, bundler/CI config, or core wallet/crypto paths alongside feature changes. Are those low-level edits strictly required for this PR, or should they be split into a standalone prerequisite PR?',
    verifyHint:
      'Check whether the PR title/scope justifies modifying shared components, rspack/CI, or core wallet code.',
    match(facts) {
      const featureFiles = filesMatching(
        facts.changedFiles,
        /^packages\/kit\/src\/views\//,
      );
      const piggyback = uniq([
        ...facts.boundaries.sharedComponents,
        ...facts.boundaries.buildConfig,
        ...facts.boundaries.coreCrypto,
      ]);
      const isMixed =
        (featureFiles.length > 0 && piggyback.length > 0) ||
        (facts.boundaries.sharedComponents.length > 0 &&
          facts.boundaries.storage.length > 0);
      return {
        matched: isMixed,
        reasons: isMixed
          ? ['feature_pr_touches_shared_or_core_boundaries']
          : [],
        files: piggyback,
      };
    },
  },
  {
    id: 'SCOPE-02',
    dimension: 'scope_hygiene',
    title: '死代码与旧壳 / 旧构建残留',
    defaultOwner: 'fixer',
    defaultSeverity: 'P2',
    question:
      'After replacing or migrating an old implementation, did the PR leave empty stub hooks/providers, unused legacy files, or deprecated compatibility branches (e.g. legacy webpack or old shell fallbacks)?',
    verifyHint:
      'Search callers of modified/emptied exports and verify deprecated branches are removed.',
    match(facts) {
      const files = uniq([
        ...facts.signals.deadStubFiles,
        ...filesMatching(
          facts.changedFiles,
          /(?:legacy|deprecated|webpack|compat|fallback|old[A-Z])/i,
        ),
      ]);
      const isLargeDeletion = facts.deletions >= 120;
      return {
        matched: files.length > 0 || isLargeDeletion,
        reasons: uniq([
          files.length > 0 ? 'legacy_or_empty_stub_detected' : '',
          isLargeDeletion ? 'large_replacement_or_deletion' : '',
        ]),
        files: files.length > 0 ? files : facts.changedFiles.slice(0, 8),
      };
    },
  },
  {
    id: 'SCOPE-03',
    dimension: 'scope_hygiene',
    title: '重复造轮子 vs 复用自有能力',
    defaultOwner: 'finder',
    defaultSeverity: 'P1',
    question:
      'Does this PR introduce a third-party/Expo wrapper or duplicate non-trivial business/validation logic where OneKey shared packages or native app-modules already provide a reusable capability?',
    verifyHint:
      'Search existing helpers in packages/shared, packages/components, and app-modules before accepting duplicate code.',
    match(facts) {
      const addedHelpers = filesMatching(
        facts.addedFiles,
        /(?:utils?|helper|validator|validation|parser|sdk|native|bridge)/i,
      );
      const files = uniq([
        ...addedHelpers,
        ...facts.signals.expoOrThirdPartyWrapperFiles,
      ]);
      return {
        matched: files.length > 0 || facts.additions >= 400,
        reasons: uniq([
          addedHelpers.length > 0 ? 'new_helper_or_wrapper_files_added' : '',
          facts.signals.expoOrThirdPartyWrapperFiles.length > 0
            ? 'third_party_or_expo_native_wrapper_added'
            : '',
          facts.additions >= 400 ? 'large_new_code_footprint' : '',
        ]),
        files: files.length > 0 ? files : facts.addedFiles.slice(0, 8),
      };
    },
  },
  {
    id: 'SCOPE-04',
    dimension: 'scope_hygiene',
    title: '过度防御校验与抛错中断渲染',
    defaultOwner: 'finder',
    defaultSeverity: 'P1',
    question:
      'Do new validation/parser guards throw exceptions on non-fatal edge inputs that could crash or abort component rendering instead of degrading safely?',
    verifyHint:
      'Inspect newly added throw statements inside UI/component/validation code paths.',
    match(facts) {
      const files = uniq([
        ...filesMatching(
          facts.changedFiles,
          /(?:validation|validator|schema|parser)/i,
        ),
        ...facts.signals.uiThrowFiles,
      ]);
      return {
        matched: files.length > 0,
        reasons: files.length > 0 ? ['validation_or_ui_throw_added'] : [],
        files,
      };
    },
  },
  {
    id: 'SCOPE-05',
    dimension: 'scope_hygiene',
    title: 'PR 体积可审计性与过度测试',
    defaultOwner: 'architect',
    defaultSeverity: 'P1',
    inlinePolicy: 'sticky_only',
    question:
      'This PR is very large or test-heavy. Can it be split by concern for safe human review, and are there obscure edge-case tests disconnected from real product behavior?',
    verifyHint:
      'Review file groupings to propose clean split boundaries and trim non-value synthetic tests.',
    match(facts) {
      const isHuge = facts.additions + facts.deletions >= 1000;
      const isTestHeavy =
        facts.testAdditions >= 300 &&
        facts.prodAdditions > 0 &&
        facts.testAdditions > facts.prodAdditions * 2.5;
      return {
        matched: isHuge || isTestHeavy,
        reasons: uniq([
          isHuge ? `huge_pr_${facts.additions + facts.deletions}_lines` : '',
          isTestHeavy
            ? `high_test_to_prod_ratio_${facts.testAdditions}_vs_${facts.prodAdditions}`
            : '',
        ]),
        files: facts.changedFiles.slice(0, 10),
      };
    },
  },
  {
    id: 'SCOPE-06',
    dimension: 'scope_hygiene',
    title: '多问题混杂与主线纯度',
    defaultOwner: 'architect',
    defaultSeverity: 'P1',
    inlinePolicy: 'sticky_only',
    question:
      'Does this PR bundle multiple unrelated Jira tickets or disparate product feature domains into one diff, or drift away from the PR title/core objective?',
    verifyHint:
      'Verify whether the linked tickets and touched view/service domains belong to one cohesive change or should be split into focused PRs.',
    match(facts) {
      const purity = facts.prPurity || {
        jiraKeys: [],
        featureDomains: [],
        sampleFiles: [],
        isSyncOrReleasePr: false,
      };
      if (purity.isSyncOrReleasePr) {
        return { matched: false, reasons: [], files: [] };
      }
      const jiraCount = purity.jiraKeys.length;
      const domainCount = purity.featureDomains.length;
      const bundledTickets = jiraCount >= 3;
      const multiTicketMultiDomain = jiraCount >= 2 && domainCount >= 2;
      const broadDomainSpread = domainCount >= 4;
      const matched =
        bundledTickets || multiTicketMultiDomain || broadDomainSpread;
      return {
        matched,
        reasons: matched
          ? uniq([
              bundledTickets ? `bundled_jira_tickets_${jiraCount}` : '',
              multiTicketMultiDomain
                ? `multi_ticket_${jiraCount}_across_${domainCount}_domains`
                : '',
              broadDomainSpread ? `multi_domain_spread_${domainCount}` : '',
            ])
          : [],
        files:
          purity.sampleFiles.length > 0
            ? purity.sampleFiles
            : facts.changedFiles.slice(0, 10),
      };
    },
  },

  // =========================================================================
  // C. Storage Selection, State Source of Truth & Runtime Topology (STOR-*)
  // =========================================================================
  {
    id: 'STOR-01',
    dimension: 'storage_topology',
    title: '大 MMKV 隔离红线',
    defaultOwner: 'fixer',
    defaultSeverity: 'P1',
    question:
      'Are new or expanded SimpleDb/MMKV entities writing into the frozen shared MMKV store (onekey-app-storage-v1 / onekey-jotai-states) instead of an isolated MMKV instance, SQLite tableStore (for list/tabular data), or Realm?',
    verifyHint:
      'Check SimpleDbEntity registration, MMKV instance ID, and oxlint MMKV freeze rules.',
    match(facts) {
      const files = uniq([
        ...facts.boundaries.storage,
        ...facts.signals.mmkvFiles,
      ]);
      return {
        matched: files.length > 0,
        reasons: files.length > 0 ? ['simpledb_or_mmkv_touched'] : [],
        files,
      };
    },
  },
  {
    id: 'STOR-02',
    dimension: 'storage_topology',
    title: '数据可丢弃性与迁移成本',
    defaultOwner: 'architect',
    defaultSeverity: 'P1',
    question:
      'Can this cached/persisted data be safely dropped and rebuilt (avoiding heavy migration code), or is it critical user data requiring versioned migration and a LOCAL_DB_VERSION bump?',
    verifyHint:
      'Check packages/kit-bg/src/dbs/local/consts.ts if Realm or IndexedDB schema/indexes changed.',
    match(facts) {
      const files = uniq([
        ...facts.boundaries.storage,
        ...filesMatching(
          facts.changedFiles,
          /(?:dbs\/local\/|realm|indexeddb|migration|sqlite)/i,
        ),
      ]);
      return {
        matched: files.length > 0,
        reasons:
          files.length > 0 ? ['persistent_schema_or_entity_changed'] : [],
        files,
      };
    },
  },
  {
    id: 'STOR-03',
    dimension: 'storage_topology',
    title: 'bg vs main 真源与 Split-Heap 一致性',
    defaultOwner: 'finder',
    defaultSeverity: 'P1',
    question:
      'On split-runtime targets (iOS/Android/Extension where main and bg have isolated JS heaps), which side is the single source of truth? Can stale main snapshots overwrite bg state or hit startup readiness races?',
    verifyHint:
      'Trace state sync direction between packages/kit-bg and packages/kit across cold start.',
    match(facts) {
      const touchesBg = facts.packages.includes('kit-bg');
      const touchesMain = facts.packages.includes('kit');
      const files = uniq([
        ...facts.signals.globalAtomFiles,
        ...filesMatching(
          facts.changedFiles,
          /(?:provider|registry|bootstrap|startup|preload|snapshot|mirror)/i,
        ),
      ]);
      const matched = (touchesBg && touchesMain) || files.length > 0;
      return {
        matched,
        reasons: uniq([
          touchesBg && touchesMain ? 'crosses_kit_bg_and_kit_boundary' : '',
          files.length > 0 ? 'global_atom_or_startup_sync_touched' : '',
        ]),
        files:
          files.length > 0
            ? files
            : filesMatching(
                facts.changedFiles,
                /^packages\/(?:kit-bg|kit)\//,
              ).slice(0, 8),
      };
    },
  },
  {
    id: 'STOR-04',
    dimension: 'storage_topology',
    title: '状态作用域最小化与单例可变状态',
    defaultOwner: 'finder',
    defaultSeverity: 'P2',
    question:
      'Is any single-consumer state unnecessarily hoisted into a global Jotai atom, or does a singleton Service/Manager introduce mutable instance fields that can leak across accounts or concurrent calls?',
    verifyHint:
      'Inspect new globalAtom definitions and mutable class fields on Service*/Manager* singletons.',
    match(facts) {
      const files = uniq([
        ...facts.signals.globalAtomFiles,
        ...facts.signals.singletonMutableStateFiles,
      ]);
      return {
        matched: files.length > 0,
        reasons: uniq([
          facts.signals.globalAtomFiles.length > 0
            ? 'global_atom_added_or_modified'
            : '',
          facts.signals.singletonMutableStateFiles.length > 0
            ? 'singleton_service_or_manager_modified'
            : '',
        ]),
        files,
      };
    },
  },
  {
    id: 'STOR-05',
    dimension: 'storage_topology',
    title: 'N+1 查询与焦点唤醒请求风暴',
    defaultOwner: 'finder',
    defaultSeverity: 'P1',
    question:
      'Does list rendering/querying perform per-item async validation (N+1), or do focus/visibility/interval hooks fire unthrottled concurrent requests that can cause battery drain or thermal throttling?',
    verifyHint:
      'Check loops calling async services and focus/AppState/interval listeners for throttling or caching.',
    match(facts) {
      const files = uniq([
        ...facts.signals.pollingOrFocusFiles,
        ...filesMatching(
          facts.changedFiles,
          /(?:ServiceAddressBook|Market|Watchlist|Polling|Prewarm|Sync)/i,
        ),
      ]);
      return {
        matched: files.length > 0,
        reasons:
          files.length > 0 ? ['polling_focus_or_list_sync_detected'] : [],
        files,
      };
    },
  },

  // =========================================================================
  // D. Cross-Platform Isomorphism & Container Boundaries
  // =========================================================================
  {
    id: 'XPLAT-01',
    dimension: 'cross_platform',
    title: '三端同构与平台实现对称性',
    defaultOwner: 'finder',
    defaultSeverity: 'P1',
    question:
      'Can platform-divergent code be unified into one isomorphic implementation? Watch for asymmetric platform edits (e.g. Android-only without iOS), brittle hand-rolled regex JSON parsing, or mismatched prop semantics across platforms.',
    verifyHint:
      'Compare sibling .ios/.android/.native/.desktop/.web files for behavioral parity.',
    match(facts) {
      const asymmetric = facts.platformMatrix
        .filter((group) => group.asymmetric)
        .flatMap((group) => group.files);
      const allPlatformFiles = facts.platformMatrix.flatMap(
        (group) => group.files,
      );
      return {
        matched: allPlatformFiles.length > 0,
        reasons: uniq([
          asymmetric.length > 0 ? 'asymmetric_platform_files_modified' : '',
          allPlatformFiles.length > 0 ? 'platform_specific_files_modified' : '',
        ]),
        files: asymmetric.length > 0 ? asymmetric : allPlatformFiles,
      };
    },
  },
  {
    id: 'XPLAT-02',
    dimension: 'cross_platform',
    title: '容器与独立入口隔离',
    defaultOwner: 'architect',
    defaultSeverity: 'P1',
    inlinePolicy: 'sticky_only',
    question:
      'For desktop floating windows, tray windows, or embedded webviews, should this feature use a dedicated lightweight entry or bridge-free WebView instead of reusing the full main App container or DApp WebView?',
    verifyHint:
      'Check BrowserWindow / tray entry points and WebView JSBridge injection boundaries.',
    match(facts) {
      const files = filesMatching(
        facts.changedFiles,
        /(?:webview|floating|always[-_]?on[-_]?top|tray|BrowserWindow|apps\/desktop\/src-electron\/|Discovery)/i,
      );
      return {
        matched: files.length > 0,
        reasons:
          files.length > 0
            ? ['desktop_window_tray_or_webview_container_touched']
            : [],
        files,
      };
    },
  },
  {
    id: 'XPLAT-03',
    dimension: 'cross_platform',
    title: '公共 UI 组件与样式爆破面',
    defaultOwner: 'finder',
    defaultSeverity: 'P1',
    question:
      'Could changes to shared UI components, Pager, TabBar, Toast, or NativeList regress layout, touch targets, overlap, swipe-back gestures, or Android/iOS Fabric rendering on unrelated screens?',
    verifyHint:
      'Search all callers of the modified shared component across packages/kit.',
    match(facts) {
      const files = uniq([
        ...facts.boundaries.sharedComponents,
        ...filesMatching(
          facts.changedFiles,
          /(?:Pager|TabBar|Toast|NativeList|SegmentControl|Collapsible)/i,
        ),
      ]);
      return {
        matched: files.length > 0,
        reasons:
          files.length > 0 ? ['shared_ui_or_navigation_primitive_touched'] : [],
        files,
      };
    },
  },
  {
    id: 'XPLAT-04',
    dimension: 'cross_platform',
    title: '包分层与受限导入红线',
    defaultOwner: 'fixer',
    defaultSeverity: 'P0',
    question:
      'Does any import violate OneKey package hierarchy (shared -> components/core -> kit-bg -> kit -> apps) or directly import @onekeyfe/hd-core / localDbInstance?',
    verifyHint:
      'Load @onekeyfe/hd-core via CoreSDKLoader() and use localDb instead of localDbInstance.',
    match(facts) {
      const files = facts.signals.restrictedImportFiles;
      return {
        matched: files.length > 0,
        reasons:
          files.length > 0 ? ['restricted_or_hierarchy_import_detected'] : [],
        files,
        staticVerdict: files.length > 0 ? 'FAIL' : undefined,
      };
    },
  },

  // =========================================================================
  // E. Observability, Logging Standards & Security/Privacy (OBS-*)
  // =========================================================================
  {
    id: 'OBS-01',
    dimension: 'logging_privacy',
    title: '排障日志完备性',
    defaultOwner: 'fixer',
    defaultSeverity: 'P2',
    question:
      'If this feature fails, hangs, or misbehaves in production, are existing logs sufficient to reconstruct the full flow and failure reason without silent catch blocks?',
    verifyHint:
      'Inspect critical error/fallback branches for structured diagnostic logging.',
    match(facts) {
      const nonTrivialProd = facts.prodAdditions >= 40;
      const hasSilentCatch = facts.signals.silentCatchFiles.length > 0;
      return {
        matched: nonTrivialProd || hasSilentCatch,
        reasons: uniq([
          nonTrivialProd ? 'non_trivial_production_logic_added' : '',
          hasSilentCatch ? 'silent_catch_block_added' : '',
        ]),
        files:
          facts.signals.silentCatchFiles.length > 0
            ? facts.signals.silentCatchFiles
            : facts.changedFiles.slice(0, 8),
      };
    },
  },
  {
    id: 'OBS-02',
    dimension: 'logging_privacy',
    title: '端侧日志通道规范',
    defaultOwner: 'fixer',
    defaultSeverity: 'P1',
    question:
      'Does production code emit raw console.* logs instead of defaultLogger / OneKeyLog (native) / electron-log (desktop), or buffer logs unboundedly in memory?',
    verifyHint:
      'Replace raw console calls with OneKey scoped loggers and avoid in-memory log arrays.',
    match(facts) {
      const files = uniq([
        ...facts.signals.rawConsoleFiles,
        ...filesMatching(
          facts.changedFiles.filter(isRawConsoleRestrictedFile),
          /(?:logger|electron-log|OneKeyLog|src-electron\/|ios\/|android\/)/i,
        ),
      ]);
      return {
        matched: files.length > 0,
        reasons: uniq([
          facts.signals.rawConsoleFiles.length > 0
            ? 'raw_console_added_in_production_code'
            : '',
          files.length > facts.signals.rawConsoleFiles.length
            ? 'native_or_desktop_logging_surface_touched'
            : '',
        ]),
        files,
      };
    },
  },
  {
    id: 'OBS-03',
    dimension: 'logging_privacy',
    title: '日志 / 埋点 / 报错隐私脱敏',
    defaultOwner: 'finder',
    defaultSeverity: 'P0',
    question:
      'Could any log statement, Sentry breadcrumb, analytics payload, or error message leak sensitive user data (mnemonic, seed, private key, PIN, raw address, balance, token, or xpub)?',
    verifyHint:
      'Audit every added log/analytics/error serialization call for sensitive fields and redact them.',
    match(facts) {
      const files = uniq([
        ...facts.signals.sensitiveLogFiles,
        ...filesMatching(
          facts.changedFiles,
          /(?:analytics|telemetry|sentry|logger|LogToServer)/i,
        ),
      ]);
      return {
        matched: files.length > 0,
        reasons: uniq([
          facts.signals.sensitiveLogFiles.length > 0
            ? 'sensitive_keyword_near_log_or_telemetry'
            : '',
          files.length > facts.signals.sensitiveLogFiles.length
            ? 'analytics_or_sentry_path_touched'
            : '',
        ]),
        files,
      };
    },
  },
  {
    id: 'OBS-04',
    dimension: 'logging_privacy',
    title: '安全边界、IPC、CSP 与远程动态 JS',
    defaultOwner: 'finder',
    defaultSeverity: 'P0',
    inlinePolicy: 'fail_only',
    question:
      'Does this PR weaken CSP/SRI, load remote dynamic scripts, expose new Electron IPC channels, bypass auth/PIN/signing checks, or move hardware-wallet communication out of background?',
    verifyHint:
      'Verify IPC allowlists, CSP directives, signing guards, and background isolation.',
    match(facts) {
      const files = uniq([
        ...facts.boundaries.coreCrypto,
        ...facts.signals.securityBoundaryFiles,
      ]);
      return {
        matched: files.length > 0,
        reasons:
          files.length > 0 ? ['security_ipc_csp_or_signing_path_touched'] : [],
        files,
      };
    },
  },

  // =========================================================================
  // F. Build, Bundle, Supply Chain & CI Cache (BUILD-*)
  // =========================================================================
  {
    id: 'BUILD-01',
    dimension: 'build_side_effects',
    title: '线上打包、构建速度与包体积',
    defaultOwner: 'finder',
    defaultSeverity: 'P1',
    inlinePolicy: 'sticky_only',
    question:
      'Could bundler/config/dependency changes break production packaging, slow CI builds, introduce dual bundler maintenance (webpack vs rspack), or bloat bundle size?',
    verifyHint:
      'Inspect rspack/metro/babel configs and check whether new dependencies inflate main/bg bundles.',
    match(facts) {
      const files = facts.boundaries.buildConfig;
      return {
        matched: files.length > 0,
        reasons: files.length > 0 ? ['bundler_or_build_config_touched'] : [],
        files,
      };
    },
  },
  {
    id: 'BUILD-02',
    dimension: 'build_side_effects',
    title: '依赖供应链与原生隐私 API 声明',
    defaultOwner: 'finder',
    defaultSeverity: 'P1',
    inlinePolicy: 'sticky_only',
    question:
      'Are newly added/upgraded dependencies reviewed and free of supply-chain issues, and do native changes implicitly trigger Apple PrivacyInfo required-reason APIs or extra permissions?',
    verifyHint:
      'Check package.json/yarn.lock diffs, Podfile/gradle changes, and iOS PrivacyInfo declarations.',
    match(facts) {
      const files = filesMatching(
        facts.changedFiles,
        /(?:^|\/)(?:package\.json|yarn\.lock|Podfile(?:\.lock)?|build\.gradle|AndroidManifest\.xml|Info\.plist|PrivacyInfo\.xcprivacy)$/i,
      );
      return {
        matched: files.length > 0,
        reasons:
          files.length > 0 ? ['dependency_or_native_manifest_touched'] : [],
        files,
      };
    },
  },
  {
    id: 'BUILD-03',
    dimension: 'build_side_effects',
    title: 'CI 工作流、Dev 缓存命中与触发参数锁定',
    defaultOwner: 'finder',
    defaultSeverity: 'P1',
    question:
      'Could workflow or prebundle script changes invalidate Android Dev Shell / iOS Simulator / Metro Dev / Web Embed cache hits, or leave downstream triggers/reruns without pinned commit/env parameters?',
    verifyHint:
      'Verify cache key inputs, workflow_dispatch/rerun ref pinning, and secret isolation.',
    match(facts) {
      const files = filesMatching(
        facts.changedFiles,
        /(?:^\.github\/workflows\/|dev-vendor|prebundle|dev-shell|native-dev-shell)/i,
      );
      return {
        matched: files.length > 0,
        reasons:
          files.length > 0 ? ['ci_workflow_or_dev_cache_script_touched'] : [],
        files,
      };
    },
  },
];

const RULE_INLINE_POLICY_BY_ID = new Map(
  ARCH_BRIEF_RULES.map((rule) => [rule.id, rule.inlinePolicy || 'inline']),
);

function getRuleInlinePolicy(ruleId) {
  return RULE_INLINE_POLICY_BY_ID.get(ruleId) || 'inline';
}

function selectTriggeredRules(facts) {
  const triggered = [];
  for (const rule of ARCH_BRIEF_RULES) {
    const result = rule.match(facts);
    if (result?.matched) {
      triggered.push({
        id: rule.id,
        dimension: rule.dimension,
        title: rule.title,
        defaultOwner: rule.defaultOwner,
        defaultSeverity: rule.defaultSeverity,
        inlinePolicy: rule.inlinePolicy || 'inline',
        question: rule.question,
        verifyHint: rule.verifyHint,
        reasons: result.reasons || [],
        files: uniq(result.files || []).slice(0, 12),
        ...(result.staticVerdict && { staticVerdict: result.staticVerdict }),
      });
    }
  }
  return triggered;
}

module.exports = {
  DIMENSIONS,
  ARCH_BRIEF_RULES,
  TEST_FILE_RE,
  isClientRuntimeFile,
  isRawConsoleRestrictedFile,
  getRuleInlinePolicy,
  selectTriggeredRules,
};
