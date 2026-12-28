#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const require = createRequire(import.meta.url);
const { parse } = require('@babel/parser');
const traverseModule = require('@babel/traverse');
const traverse = traverseModule.default ?? traverseModule;

const here = fileURLToPath(new URL('.', import.meta.url));
const defaultRoot = resolve(here, '../../../../..');

export const HOST_SOURCE_FILES = [
  'packages/kit/src/provider/Bootstrap.tsx',
  'packages/kit/src/provider/SplashProvider.tsx',
  'packages/kit/src/routes/config/coldStartOnboardingState.ts',
  'packages/kit/src/views/AppUpdate/pages/ManualInstall.tsx',
  'packages/shared/src/appUpdate/index.ts',
  'packages/shared/src/appUpdate/policy.ts',
  'packages/shared/src/modules3rdParty/auto-update/error.ts',
  'packages/shared/src/modules3rdParty/auto-update/index.native.ts',
  'packages/shared/src/modules3rdParty/auto-update/index.desktop.ts',
  'packages/kit-bg/src/desktopApis/DesktopApiAppUpdate.ts',
  'packages/kit-bg/src/services/ServiceAppUpdate.ts',
  'packages/kit-bg/src/services/ServiceSetting.ts',
  'packages/kit-bg/src/services/servicePendingInstallTask.ts',
  'packages/kit-bg/src/services/appUpdateStorage.ts',
  'packages/kit-bg/src/services/appUpdateForeground.ts',
  'packages/kit-bg/src/services/appUpdateQueue.ts',
  'packages/kit/src/components/AppUpdate/AppUpdateForeground.tsx',
  'packages/kit/src/components/AppUpdate/releaseAssessment.ts',
  'packages/kit/src/components/AppUpdate/useDownloadPackage.tsx',
  'packages/kit/src/components/AppUpdate/useAppUpdate.tsx',
  'packages/kit/src/components/AppUpdate/useDesktopUpdateMenu.desktop.tsx',
  'packages/kit/src/components/AppUpdate/transferMachine.ts',
  'packages/kit/src/components/AppUpdate/updateRetry.ts',
  'packages/kit/src/components/AppUpdate/updateDialogs.tsx',
  'packages/kit/src/components/AppUpdate/updateStrategy.ts',
  'packages/kit/src/components/TabPageHeader/components/HeaderUpdateButton.desktop.tsx',
  'packages/kit/src/components/TabPageHeader/components/UpdateCapsule.desktop.tsx',
  'packages/kit/src/components/TabPageHeader/components/UpdateVerifyReceipt.tsx',
  'packages/kit/src/views/AppUpdate/pages/DownloadVerify.tsx',
  'packages/kit/src/views/AppUpdate/dialogs/showFeaturedChangelogDialog.tsx',
  'packages/kit/src/views/AppUpdate/components/UpdatePreviewActionButton/index.tsx',
  'packages/kit/src/views/AppUpdate/components/UpdatePreviewActionButton/index.ext.tsx',
  'packages/kit/src/views/Setting/pages/Tab/CustomElement.tsx',
];

function parseTlaActionRoles(tlaSource) {
  const extractSet = (name) => {
    const regex = new RegExp(`\\b${name}\\s*==\\s*\\{([^}]*)\\}`, 'm');
    const match = regex.exec(tlaSource);
    if (!match) return new Set();
    return new Set(
      [...match[1].matchAll(/"([A-Za-z0-9_]+)"/g)].map((m) => m[1]),
    );
  };
  const reads = extractSet('Reads');
  const views = extractSet('Views');
  const checks = new Map();
  const checksMatch = /\bChecks\s*==\s*\[([^\]]*)\]/m.exec(tlaSource);
  if (checksMatch) {
    for (const m of checksMatch[1].matchAll(
      /\b([A-Za-z0-9_]+)\s*\|->\s*"([A-Za-z0-9_]+)"/g,
    )) {
      checks.set(m[1], m[2]);
    }
  }
  const allActions = new Set([
    ...reads,
    ...views,
    ...checks.keys(),
    ...checks.values(),
  ]);
  for (const m of tlaSource.matchAll(
    /<<\s*"[^"]+"\s*,\s*"([A-Za-z0-9_]+)"\s*>>/g,
  )) {
    if (m[1] !== 'None') allActions.add(m[1]);
  }
  for (const m of tlaSource.matchAll(
    /^\s*\\\*\s+@action\s+([A-Za-z0-9_]+)/gm,
  )) {
    allActions.add(m[1]);
  }
  const roles = {};
  for (const action of allActions) {
    if (views.has(action)) roles[action] = 'view';
    else if (checks.has(action)) roles[action] = 'recoverable';
    else if (reads.has(action)) roles[action] = 'read';
    else roles[action] = 'mutation';
  }
  return { roles, checks: Object.fromEntries(checks), allActions };
}

function getCalleeText(node) {
  if (!node) return '';
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'ThisExpression') return 'this';
  if (
    node.type === 'MemberExpression' ||
    node.type === 'OptionalMemberExpression'
  ) {
    const obj = getCalleeText(node.object);
    const prop =
      !node.computed && node.property.type === 'Identifier'
        ? node.property.name
        : '';
    return obj && prop ? `${obj}.${prop}` : prop || obj;
  }
  if (
    node.type === 'CallExpression' ||
    node.type === 'OptionalCallExpression'
  ) {
    return getCalleeText(node.callee);
  }
  return '';
}

function matchesCallPattern(text, pat) {
  if (pat.endsWith('.')) return text.includes(pat);
  return text === pat || text.endsWith(`.${pat}`);
}

function extractEnumMember(node) {
  if (!node) return null;
  if (node.type === 'StringLiteral') return node.value;
  if (
    node.type === 'MemberExpression' &&
    !node.computed &&
    node.property.type === 'Identifier'
  ) {
    return node.property.name;
  }
  return null;
}

// Expand finite, immutable choices. Unknown expressions must not create
// entrypoints just because another host uses the same command.
function entryChoices(path) {
  const { node } = path;
  const member = extractEnumMember(node);
  if (member) return [member];
  if (path.isConditionalExpression()) {
    return [
      ...new Set([
        ...entryChoices(path.get('consequent')),
        ...entryChoices(path.get('alternate')),
      ]),
    ];
  }
  if (!path.isIdentifier()) return [];
  const binding = path.scope.getBinding(node.name);
  if (!binding?.constant) return [];
  if (binding.path.isVariableDeclarator()) {
    const init = binding.path.get('init');
    if (init.isConditionalExpression()) return entryChoices(init);
    if (
      init.isMemberExpression() &&
      init.node.computed &&
      getCalleeText(init.node.object) === 'PolicyState' &&
      getCalleeText(init.node.property) === 'Machine.rules.WithdrawSeed'
    ) {
      return ['Pending', 'Ready', 'RetryDownload', 'Recovery'];
    }
  }
  const annotation = binding.identifier.typeAnnotation?.typeAnnotation;
  if (annotation?.type !== 'TSUnionType') return [];
  return annotation.types.flatMap((type) => {
    const name = type.typeName;
    return name?.type === 'TSQualifiedName' && name.left.name === 'PolicyEvent'
      ? [name.right.name]
      : [];
  });
}

function enclosingFunctionName(path) {
  let cur = path.getFunctionParent();
  while (cur) {
    if (cur.isFunctionDeclaration() && cur.node.id) return cur.node.id.name;
    if (
      (cur.isClassMethod() || cur.isObjectMethod()) &&
      cur.node.key.type === 'Identifier'
    ) {
      return cur.node.key.name;
    }
    if (
      cur.parentPath?.isVariableDeclarator() &&
      cur.parentPath.node.id.type === 'Identifier'
    ) {
      return cur.parentPath.node.id.name;
    }
    if (
      cur.parentPath?.isObjectProperty() &&
      cur.parentPath.node.key.type === 'Identifier'
    ) {
      return cur.parentPath.node.key.name;
    }
    cur = cur.getFunctionParent();
  }
  return 'module';
}

function buildExcerpt(lines, startLine, endLine, maxLines = 10) {
  const from = Math.max(1, startLine);
  const to = Math.min(lines.length, Math.min(endLine, from + maxLines - 1));
  const slice = lines.slice(from - 1, to);
  const indents = slice
    .filter((l) => l.trim().length > 0)
    .map((l) => l.match(/^\s*/)?.[0].length ?? 0);
  const trimBy = indents.length ? Math.min(...indents) : 0;
  const body = slice.map((l) => l.slice(trimBy)).join('\n');
  return endLine > to ? `${body}\n  // ...` : body;
}

const STORAGE_PATTERNS = [
  ['updateStore.set', '改写 updateStore 持久化状态'],
  ['appStorage.setItem', '写入 appStorage 本地键值'],
  ['replacePendingTask', '更新/清除 pendingInstallTask 队列记录'],
  ['clearPendingTaskWithLog', '清理 pendingInstallTask 队列记录'],
  ['clearPendingInstallTask', '清除待安装队列任务'],
  ['clearPendingForTarget', '按目标清理待安装队列任务'],
  ['syncPendingInstallTaskWithReleaseInfo', '生成或同步持久化待安装任务'],
  ['scheduleRollbackToBuiltinTask', '写入退回内置包持久化任务'],
  ['markTaskFailed', '将持久化任务标记为失败并计算退避'],
  ['resetTargetControlState', '重置目标忽略与全流程重试计数'],
  ['resetDownloadAttemptBudget', '重置下载尝试预算计数'],
  ['resetUnlocked', '重置更新 Store 至初始快照'],
  ['completionStore.', '读写完成回执标记 (completionStore)'],
  ['recoverMissingDiff', '清理失效增量包回执并回退状态'],
  ['chargeRecovery', '扣减整流程恢复重试配额'],
];

const UI_PATTERNS = [
  ['Dialog.show', '弹出模态对话框 (Dialog.show)'],
  ['Toast.', '弹出 Toast 轻提示'],
  ['showUpdateError', '展示更新错误提示'],
  ['promptIncomplete', '弹出「更新未完成」重试对话框'],
  ['onForceUpdate', '触发强制更新拦截弹窗'],
  ['showForce', '打开强制更新拦截页'],
  ['showFeaturedChangelogDialog', '弹出版本更新日志弹窗'],
  ['showAppUpdateDialog', '弹出应用更新提示弹窗'],
  ['openUrl', '打开外部浏览器或商店链接'],
];

const NESTED_MACHINE_PATTERNS = [
  [
    'processPendingInstallTask',
    'Pending:Startup',
    '嵌套执行冷启动待安装队列状态机',
  ],
  ['readyToInstall', 'Ready:DispatchReady', '跨服务触发就绪分发与入队状态机'],
  ['dispatchReady', 'Ready:DispatchReady', '触发就绪分发与队列持久化状态机'],
  ['queueBuiltin', 'Recovery:Check', '触发退回内置包入队状态机'],
  ['runReleaseAssessment', 'Assess:Check', '委托统一发布检查评估状态机'],
  ['subcommand', 'Assess:Renew', '嵌套启动签名链接刷新子状态机'],
  [
    'refreshTransferMetadata',
    'RetryDownload:Refresh',
    '重读发布元数据并复核版本锁',
  ],
  ['reconcileForeground', 'Assess:Check', '前台挂载后继续检查与恢复编排'],
  [
    'checkDesktopRecovery',
    'Ready:InstallNow',
    '探测桌面端未完成的下载/安装恢复',
  ],
];

const EVENT_BUS_PATTERNS = [
  ['appEventBus.emit', '广播全局 EventBus 异步事件'],
  ['retireTransferCommandSessions', '仅作废未完成的传输及重试命令会话'],
  ['cancelTransfer', '中止在途下载/验签传输任务'],
];

const NATIVE_PATTERNS = [
  ['prepareQuitInstall', '设置/撤回桌面端退出自动安装钩子'],
  ['installPackage', '调用宿主 OS 安装器执行安装'],
  ['applyPendingTask', '执行底层安装包/Bundle 切换交接'],
  ['BundleUpdate.', '调用原生热更 BundleUpdate 接口'],
  ['AppUpdate.', '调用原生整包 AppUpdate 接口'],
  ['openStore', '拉起操作系统应用商店'],
  ['restartApp', '请求重启宿主应用进程'],
  ['relaunch', '重新拉起桌面端宿主进程'],
];

function scanHandlerAst(targetPath, classMethods, actionName) {
  const effects = [];
  const rulesUsed = new Set();
  const portals = [];
  const seenEffects = new Set();
  let forwarding = false;

  const recordEffect = (kind, call, label, line, portalEntry) => {
    const sig = `${kind}:${call}`;
    if (!seenEffects.has(sig)) {
      seenEffects.add(sig);
      effects.push({ kind, call, label, line });
    }
    if (portalEntry && !portals.some((p) => p.entry === portalEntry)) {
      portals.push({ entry: portalEntry, via: call, label });
    }
  };

  const inspectSubtree = (nodePath, depth = 0) => {
    if (!nodePath || depth > 1) return;
    const visitCall = (callPath) => {
      const callee = callPath.node.callee;
      const text = getCalleeText(callee);
      const line = callPath.node.loc?.start.line ?? 0;
      if (!text) return;

      if (
        depth === 0 &&
        actionName &&
        (text === `options.on${actionName}` ||
          text.endsWith(`.on${actionName}`))
      ) {
        forwarding = true;
      }

      // Machine.rules.<Rule> / Machine.flow('<Rule>')
      if (
        (text.startsWith('Machine.rules.') ||
          text.startsWith('StartupPolicy.rules.')) &&
        (callee.type === 'MemberExpression' ||
          callee.type === 'OptionalMemberExpression') &&
        callee.property.type === 'Identifier'
      ) {
        rulesUsed.add(callee.property.name);
      } else if (
        (text === 'Machine.flow' || text === 'StartupPolicy.flow') &&
        callPath.node.arguments[0]?.type === 'StringLiteral'
      ) {
        rulesUsed.add(callPath.node.arguments[0].value);
      }

      for (const [pat, label] of STORAGE_PATTERNS) {
        if (matchesCallPattern(text, pat))
          recordEffect('storage', pat, label, line);
      }
      for (const [pat, label] of UI_PATTERNS) {
        if (matchesCallPattern(text, pat)) recordEffect('ui', pat, label, line);
      }
      for (const [pat, portal, label] of NESTED_MACHINE_PATTERNS) {
        if (matchesCallPattern(text, pat)) {
          recordEffect('nestedMachine', pat, label, line, portal);
        }
      }
      for (const [pat, label] of EVENT_BUS_PATTERNS) {
        if (matchesCallPattern(text, pat)) {
          let detail = label;
          let portal;
          const arg0 = callPath.node.arguments[0];
          const ev = extractEnumMember(arg0);
          if (ev) {
            detail = `${label} (${ev})`;
            if (ev === 'StartAutoDownloadUpdate') portal = 'Assess:Transfer';
          }
          recordEffect(
            'eventBus',
            ev ? `${pat}:${ev}` : pat,
            detail,
            line,
            portal,
          );
        }
      }
      for (const [pat, label] of NATIVE_PATTERNS) {
        if (matchesCallPattern(text, pat))
          recordEffect('nativeHandoff', pat, label, line);
      }

      // Follow 1-hop local helper or this.<method>() inside the same file
      if (depth === 0) {
        if (callee.type === 'Identifier') {
          const binding = callPath.scope.getBinding(callee.name);
          if (binding?.path) inspectSubtree(binding.path, 1);
        } else if (
          (callee.type === 'MemberExpression' ||
            callee.type === 'OptionalMemberExpression') &&
          callee.object.type === 'ThisExpression' &&
          callee.property.type === 'Identifier' &&
          classMethods.has(callee.property.name)
        ) {
          inspectSubtree(classMethods.get(callee.property.name), 1);
        }
      }
    };

    if (nodePath.isCallExpression() || nodePath.isOptionalCallExpression()) {
      visitCall(nodePath);
    }
    nodePath.traverse({
      'CallExpression|OptionalCallExpression': visitCall,
    });
  };

  if (targetPath.isIdentifier()) {
    const binding = targetPath.scope.getBinding(targetPath.node.name);
    if (binding?.path) inspectSubtree(binding.path, 0);
  } else {
    inspectSubtree(targetPath, 0);
  }

  return {
    effects,
    rulesUsed: [...rulesUsed],
    portals,
    forwarding: forwarding && effects.length === 0 && rulesUsed.size === 0,
  };
}

function parseBindingsCoverage(bindingsPath) {
  const cells = {};
  const outcomes = {};
  const recoveries = {};
  if (!bindingsPath || !existsSync(bindingsPath)) {
    return { available: false, cells, outcomes, recoveries };
  }
  const raw = readFileSync(bindingsPath, 'utf8').trim();
  if (!raw) return { available: false, cells, outcomes, recoveries };
  for (const line of raw.split('\n')) {
    const parsed = JSON.parse(line);
    const trace = parsed[1];
    if (Array.isArray(trace)) {
      for (const step of trace) {
        const [state, event, action, result, , recovery] = step;
        const cellKey = `${state}:${event}`;
        cells[cellKey] = (cells[cellKey] ?? 0) + 1;
        if (action) {
          const outKey = `${action}:${result ?? '-'}`;
          outcomes[outKey] = (outcomes[outKey] ?? 0) + 1;
          if (recovery) recoveries[action] = (recoveries[action] ?? 0) + 1;
        }
      }
    }
  }
  return { available: true, cells, outcomes, recoveries };
}

export function extractHostMap({
  rootDir = defaultRoot,
  policyName = 'UpdatePolicy',
  tlaPath = resolve(here, `${policyName}.tla`),
  bindingsPath,
} = {}) {
  const tlaSource = existsSync(tlaPath) ? readFileSync(tlaPath, 'utf8') : '';
  const { roles, checks, allActions } = parseTlaActionRoles(tlaSource);
  const actions = {};
  const rules = {};
  const entries = {};

  const addEntry = (key, record) => {
    if (!entries[key]) entries[key] = [];
    if (
      !entries[key].some(
        (r) => r.file === record.file && r.line === record.line,
      )
    ) {
      entries[key].push(record);
    }
  };

  const existingFiles = HOST_SOURCE_FILES.filter((relFile) =>
    existsSync(resolve(rootDir, relFile)),
  );
  for (const relFile of existingFiles) {
    const absFile = resolve(rootDir, relFile);
    const source = readFileSync(absFile, 'utf8');
    const lines = source.split(/\r?\n/);
    const ast = parse(source, {
      sourceType: 'module',
      plugins: ['typescript', 'jsx', 'decorators-legacy'],
    });

    const classMethods = new Map();
    traverse(ast, {
      ClassMethod(path) {
        if (path.node.key.type === 'Identifier') {
          classMethods.set(path.node.key.name, path);
        }
      },
    });

    traverse(ast, {
      CallExpression(path) {
        const calleeText = getCalleeText(path.node.callee);
        const line = path.node.loc?.start.line ?? 0;
        const endLine = path.node.loc?.end.line ?? line;

        // 1. MachineRules / StartupPolicy.rules usages
        const isPolicyMatch =
          policyName === 'StartupPolicy'
            ? calleeText.startsWith('StartupPolicy.')
            : calleeText.startsWith('Machine.');
        if (isPolicyMatch) {
          let ruleName = null;
          let kind = 'rules';
          if (
            (calleeText.endsWith('.flow') ||
              calleeText === 'Machine.flow' ||
              calleeText === 'StartupPolicy.flow') &&
            path.node.arguments[0]?.type === 'StringLiteral'
          ) {
            ruleName = path.node.arguments[0].value;
            kind = 'flow';
          } else if (
            calleeText.includes('.rules.') &&
            path.node.callee.type === 'MemberExpression' &&
            path.node.callee.property.type === 'Identifier'
          ) {
            ruleName = path.node.callee.property.name;
            kind = 'rules';
          }
          if (ruleName) {
            if (!rules[ruleName]) rules[ruleName] = [];
            rules[ruleName].push({
              file: relFile,
              line,
              kind,
              context: enclosingFunctionName(path),
              excerpt: buildExcerpt(lines, line, endLine, 7),
            });
          }
        }

        if (policyName === 'StartupPolicy') return;

        // 2. Stateful machine entrypoints
        const baseName = calleeText.split('.').pop();
        if (
          baseName === 'runFromSnapshot' ||
          baseName === 'runSnapshotResult' ||
          baseName === 'runLocal' ||
          baseName === 'createOwner'
        ) {
          const args = path.get('arguments');
          if (args.length < 2) return;
          const seeds = entryChoices(args[0]);
          const commands = entryChoices(args[1]);
          const fnContext = enclosingFunctionName(path);
          const record = {
            file: relFile,
            line,
            callee: baseName,
            context: fnContext,
            excerpt: buildExcerpt(lines, line, Math.min(endLine, line + 8), 8),
          };
          for (const seed of seeds) {
            for (const cmd of commands) {
              addEntry(`${seed}:${cmd}`, {
                ...record,
                ...(seeds.length > 1 && { dynamicSeed: seeds.join('|') }),
              });
            }
          }
        } else if (
          baseName === 'runCommand' ||
          baseName === 'runCommandResult' ||
          baseName === 'subcommand'
        ) {
          const cmd = extractEnumMember(path.node.arguments[0]);
          if (cmd) {
            addEntry(`Assess:${cmd}`, {
              file: relFile,
              line,
              callee: baseName,
              context: enclosingFunctionName(path),
              excerpt: buildExcerpt(
                lines,
                line,
                Math.min(endLine, line + 8),
                8,
              ),
            });
          }
        } else if (baseName === 'runTransferMachine') {
          addEntry('Assess:Transfer', {
            file: relFile,
            line,
            callee: 'runTransferMachine',
            context: enclosingFunctionName(path),
            excerpt: buildExcerpt(lines, line, Math.min(endLine, line + 8), 8),
          });
        }
      },

      // 3. Action handler definitions (on<Action>)
      'ObjectProperty|ObjectMethod'(path) {
        if (policyName === 'StartupPolicy') return;
        const keyNode = path.node.key;
        if (path.node.computed || keyNode.type !== 'Identifier') return;
        const propName = keyNode.name;
        if (!propName.startsWith('on') || propName.length <= 2) return;
        const actionName = propName.slice(2);
        if (!allActions.has(actionName)) return;

        const line = path.node.loc?.start.line ?? 0;
        const endLine = path.node.loc?.end.line ?? line;
        const valuePath = path.isObjectMethod() ? path : path.get('value');
        const { effects, rulesUsed, portals, forwarding } = scanHandlerAst(
          valuePath,
          classMethods,
          actionName,
        );

        // If value is an identifier pointing to a local function, prefer showing its body too
        let excerptStart = line;
        let excerptEnd = endLine;
        if (valuePath.isIdentifier()) {
          const binding = valuePath.scope.getBinding(valuePath.node.name);
          if (binding?.path?.node.loc) {
            excerptStart = binding.path.node.loc.start.line;
            excerptEnd = binding.path.node.loc.end.line;
          }
        }

        if (!actions[actionName]) {
          actions[actionName] = {
            role: roles[actionName] ?? 'mutation',
            resume: checks[actionName] ?? null,
            sites: [],
            warnings: [],
            portals: [],
            rulesUsed: [],
          };
        }
        const entry = actions[actionName];
        entry.sites.push({
          file: relFile,
          line,
          context: enclosingFunctionName(path),
          forwarding,
          effects,
          rulesUsed,
          portals,
          excerpt: buildExcerpt(lines, excerptStart, excerptEnd, 10),
        });
        for (const r of rulesUsed) {
          if (!entry.rulesUsed.includes(r)) entry.rulesUsed.push(r);
        }
        for (const p of portals) {
          if (!entry.portals.some((x) => x.entry === p.entry)) {
            entry.portals.push(p);
          }
        }
      },
    });
  }

  // Synthesize implicit-operation warnings per action
  const isReadLikeName = (name) => /^(Read|Check|Inspect|Assess)/.test(name);

  for (const [actionName, info] of Object.entries(actions)) {
    const warnings = [];
    const allEffects = info.sites.flatMap((s) => s.effects);
    const hasKind = (k) => allEffects.some((e) => e.kind === k);

    if (
      isReadLikeName(actionName) &&
      (hasKind('ui') || hasKind('storage') || hasKind('eventBus'))
    ) {
      const detail = allEffects
        .filter((e) => ['ui', 'storage', 'eventBus'].includes(e.kind))
        .map((e) => e.label)
        .filter((v, i, a) => a.indexOf(v) === i)
        .join('、');
      warnings.push({
        kind: 'read_side_effect',
        title: '读取/检查动作内含隐式副作用',
        detail: `${actionName} 命名属于读取/探测，但宿主实现中包含：${detail}`,
      });
    } else if (
      info.role !== 'view' &&
      !/^(Show|Notify|OpenStore|Dismiss)/.test(actionName) &&
      hasKind('ui')
    ) {
      const uiLabels = allEffects
        .filter((e) => e.kind === 'ui')
        .map((e) => e.label)
        .filter((v, i, a) => a.indexOf(v) === i)
        .join('、');
      warnings.push({
        kind: 'implicit_ui',
        title: '非视图动作夹带隐式 UI 弹窗/提示',
        detail: `${actionName} 在状态转移之外触发了：${uiLabels}`,
      });
    }

    if (hasKind('nestedMachine') || info.portals.length > 0) {
      const portalDesc = info.portals
        .map((p) => `${p.via} → ${p.entry}`)
        .join('；');
      warnings.push({
        kind: 'nested_flow',
        title: '隐式跨流 / 套娃状态机联动',
        detail: portalDesc || '动作内部嵌套调用了其他状态机流程',
      });
    }

    // Polymorphic check: distinct effect profiles across concrete implementation sites
    const concreteSites = info.sites.filter((s) => !s.forwarding);
    if (concreteSites.length >= 2) {
      const signatures = new Set(
        concreteSites.map((s) =>
          [
            ...new Set(s.effects.map((e) => `${e.kind}:${e.call}`)),
            ...s.rulesUsed.map((r) => `rule:${r}`),
          ]
            .toSorted()
            .join('|'),
        ),
      );
      if (signatures.size >= 2) {
        warnings.push({
          kind: 'polymorphic',
          title: `同名动作存在 ${concreteSites.length} 处不同宿主实现`,
          detail: `不同调用入口下的副作用或判定规则不一致（请逐一核对下方 ${concreteSites.length} 处实现卡片）`,
        });
      }
    }

    info.warnings = warnings;
  }

  const coverage = parseBindingsCoverage(bindingsPath);

  return {
    policyName,
    generatedBy:
      'extract-host-map.mjs (deterministic Babel AST + bindings.jsonl)',
    scannedFiles: HOST_SOURCE_FILES.length,
    actions,
    rules,
    entries,
    coverage,
  };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { values } = parseArgs({
    options: {
      root: { type: 'string' },
      policy: { type: 'string', default: 'UpdatePolicy' },
      tla: { type: 'string' },
      bindings: { type: 'string' },
      out: { type: 'string' },
    },
  });
  const rootDir = values.root ? resolve(values.root) : defaultRoot;
  const policyName = values.policy ?? 'UpdatePolicy';
  const tlaPath = values.tla
    ? resolve(values.tla)
    : resolve(here, `${policyName}.tla`);
  const result = extractHostMap({
    rootDir,
    policyName,
    tlaPath,
    bindingsPath: values.bindings ? resolve(values.bindings) : undefined,
  });
  const json = `${JSON.stringify(result, null, 2)}\n`;
  if (values.out) {
    writeFileSync(resolve(values.out), json);
  } else {
    process.stdout.write(json);
  }
}
