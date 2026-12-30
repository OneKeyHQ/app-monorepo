import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { parse } from '@babel/parser';
import traverse from '@babel/traverse';

import type { NodePath } from '@babel/traverse';

// A result can be returned as data, passed to a generated dispatcher or
// supplied as an input to another rule. The host cannot branch on it.
const projections = new Set([
  'isNeedSyncAppUpdateInfo',
  'recoveryBlocked',
  'shouldUpdateFromReleaseInfo',
  'shouldDownloadRelease',
  'shouldQueuePreparedUpdate',
  'canDownloadCurrentTarget',
  'releaseAction',
  'completionAction',
  'missingBundleRecovery',
  'reconcileStartup',
]);

function hostBranches(source: string, wrappers = new Set(projections)) {
  const errors: number[] = [];
  const seen = new Set<NodePath>();
  const follow = (path: NodePath) => {
    if (seen.has(path)) return;
    seen.add(path);
    const parent = path.parentPath;
    if (!parent) return;
    // Propagate direct returns across functions, methods and imports in the reviewed sources.
    if (parent.isReturnStatement() || parent.isArrowFunctionExpression()) {
      const fn = parent.isArrowFunctionExpression()
        ? parent
        : parent.getFunctionParent();
      if (!fn) return;
      if (fn.isFunctionDeclaration() && fn.node.id)
        wrappers.add(fn.node.id.name);
      if (
        (fn.isClassMethod() || fn.isObjectMethod()) &&
        fn.node.key.type === 'Identifier'
      )
        wrappers.add(fn.node.key.name);
      if (
        fn.parentPath.isVariableDeclarator() &&
        fn.parentPath.node.id.type === 'Identifier'
      )
        wrappers.add(fn.parentPath.node.id.name);
      return;
    }
    if (parent.isVariableDeclarator() && parent.node.id.type === 'Identifier') {
      const binding = parent.scope.getBinding(parent.node.id.name);
      binding?.referencePaths.forEach(follow);
      return;
    }
    if (
      (parent.isLogicalExpression() && path.key === 'right') ||
      parent.isUnaryExpression() ||
      parent.isAwaitExpression() ||
      parent.isTSAsExpression() ||
      parent.isTSNonNullExpression() ||
      parent.isBinaryExpression()
    ) {
      follow(parent);
      return;
    }
    if (
      parent.isSwitchStatement() ||
      (parent.isLogicalExpression() && path.key === 'left') ||
      ((parent.isConditionalExpression() ||
        parent.isIfStatement() ||
        parent.isWhileStatement() ||
        parent.isDoWhileStatement() ||
        parent.isForStatement()) &&
        path.key === 'test')
    ) {
      errors.push(parent.node.loc?.start.line ?? 0);
    }
  };
  traverse(
    parse(source, {
      sourceType: 'module',
      plugins: ['typescript', 'jsx', 'decorators-legacy'],
    }),
    {
      ImportSpecifier(path) {
        const imported = path.node.imported;
        if (imported.type === 'Identifier' && wrappers.has(imported.name))
          wrappers.add(path.node.local.name);
      },
      CallExpression(path) {
        const callee = path.get('callee');
        // Follow the public projections used at asynchronous service boundaries.
        const method = callee.isMemberExpression()
          ? callee.node.property
          : callee.node;
        if (method.type === 'Identifier' && wrappers.has(method.name)) {
          follow(path);
          return;
        }
        if (
          !callee.isMemberExpression() ||
          (!callee.get('object').matchesPattern('Machine.rules') &&
            !callee.get('object').matchesPattern('StartupPolicy.rules'))
        )
          return;
        // Numeric limits are data used to collect clock and counter facts.
        const key = callee.node.property;
        if (
          key.type === 'Identifier' &&
          ['Limits', 'TaskTiming', 'Timing', 'Watchdog'].includes(key.name)
        )
          return;
        follow(path);
      },
    },
  );
  return errors;
}

test('rejects local control flow on rule values, including aliases', () => {
  expect(
    hostBranches(
      'const result=Machine.rules.Route(facts);if(result==="Install") install();',
    ),
  ).toEqual([1]);
  expect(
    hostBranches(
      'const a=Machine.rules.B(f);const b=a;switch(b){default:break}',
    ),
  ).toEqual([1]);
  expect(hostBranches('Machine.rules.B(f)?yes():no()')).toEqual([1]);
  expect(
    hostBranches(
      'async function read(){const due=await service.isNeedSyncAppUpdateInfo();if(due) request()}',
    ),
  ).toEqual([1]);
  expect(
    hostBranches('Machine.act(Machine.rules.Route(facts),actions)'),
  ).toEqual([]);
});

function checkSources(sources: Record<string, string>) {
  const wrappers = new Set(projections);
  let count;
  do {
    count = wrappers.size;
    Object.values(sources).forEach((source) => hostBranches(source, wrappers));
  } while (count !== wrappers.size);
  return Object.entries(sources).flatMap(([file, source]) =>
    hostBranches(source, wrappers).map((line) => ({ file, line })),
  );
}

test('follows imported rules through wrappers and async aliases', () => {
  expect(
    checkSources({
      'consumer':
        "import {eligible as ok} from './policy'; async function launch(){const result=await ok(); if(result)install()}",
      'policy': 'export const eligible=async()=>service.allowed()',
      'service': 'class Service{allowed(){return Machine.rules.Admit(facts)}}',
    }),
  ).toEqual([{ file: 'consumer', line: 1 }]);
});

test('update entry points dispatch through Machine', () => {
  const files = [
    'kit/src/provider/Bootstrap.tsx',
    'kit/src/provider/SplashProvider.tsx',
    'kit/src/routes/config/coldStartOnboardingState.ts',
    'kit/src/views/AppUpdate/pages/ManualInstall.tsx',
    'shared/src/appUpdate/index.ts',
    'shared/src/appUpdate/policy.ts',
    'shared/src/modules3rdParty/auto-update/error.ts',
    'shared/src/modules3rdParty/auto-update/index.native.ts',
    'shared/src/modules3rdParty/auto-update/index.desktop.ts',
    ...[
      'ServiceAppUpdate',
      'ServiceSetting',
      'servicePendingInstallTask',
      'appUpdateStorage',
      'appUpdateForeground',
      'appUpdateQueue',
    ].map((name) => `kit-bg/src/services/${name}.ts`),
    ...[
      'AppUpdateForeground.tsx',
      'releaseAssessment.ts',
      'useDownloadPackage.tsx',
      'useAppUpdate.tsx',
      'useDesktopUpdateMenu.desktop.tsx',
      'transferMachine.ts',
      'updateRetry.ts',
      'updateDialogs.tsx',
      'updateStrategy.ts',
      'useDesktopUpdateHandoff.ts',
      'openDesktopUpdateDetails.desktop.tsx',
    ].map((name) => `kit/src/components/AppUpdate/${name}`),
    'kit/src/components/TabPageHeader/components/HeaderUpdateButton.desktop.tsx',
    'kit/src/components/TabPageHeader/components/UpdateCapsule.desktop.tsx',
    'kit/src/components/TabPageHeader/components/UpdateVerifyReceipt.tsx',
    'kit/src/views/AppUpdate/pages/DownloadVerify.tsx',
    'kit/src/views/AppUpdate/dialogs/showFeaturedChangelogDialog.tsx',
    'kit/src/views/AppUpdate/components/UpdatePreviewActionButton/index.tsx',
    'kit/src/views/AppUpdate/components/UpdatePreviewActionButton/index.ext.tsx',
    'kit/src/views/Setting/pages/Tab/CustomElement.tsx',
  ];
  expect(
    checkSources(
      Object.fromEntries(
        files.map((file) => [
          file,
          readFileSync(resolve(__dirname, '../../..', file), 'utf8'),
        ]),
      ),
    ),
  ).toEqual([]);
});

test('web header, action center and settings keep OTA dispatch behind the platform boundary', () => {
  for (const file of [
    'components/TabPageHeader/components/HeaderUpdateButton.tsx',
    'views/Setting/pages/Tab/CustomElement.tsx',
    'components/AppUpdate/index.web-only.ts',
    'components/MoreActionButton/index.tsx',
  ]) {
    const source = readFileSync(
      resolve(__dirname, '../../../kit/src', file),
      'utf8',
    );
    const imports = parse(source, {
      sourceType: 'module',
      plugins: ['typescript', 'jsx'],
    }).program.body.flatMap((node) =>
      node.type === 'ImportDeclaration' && node.importKind !== 'type'
        ? [node.source.value]
        : [],
    );
    expect(
      imports.filter((path) =>
        /appUpdate\/(formal|policy)|AppUpdate\/updateStrategy|^\.\/updateStrategy$|\.desktop$/.test(
          path,
        ),
      ),
    ).toEqual([]);
  }
});
