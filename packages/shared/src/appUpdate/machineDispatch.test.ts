import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { parse } from '@babel/parser';
import traverse from '@babel/traverse';

import type { NodePath } from '@babel/traverse';

// A result can be returned as data, passed to a generated dispatcher or
// supplied as an input to another rule. The host cannot branch on it.
function hostBranches(source: string) {
  const errors: number[] = [];
  const seen = new Set<NodePath>();
  const follow = (path: NodePath) => {
    if (seen.has(path)) return;
    seen.add(path);
    const parent = path.parentPath;
    if (!parent) return;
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
      CallExpression(path) {
        const callee = path.get('callee');
        // Follow the public projections used at asynchronous service boundaries.
        const method = callee.isMemberExpression()
          ? callee.node.property
          : callee.node;
        if (
          method.type === 'Identifier' &&
          [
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
          ].includes(method.name)
        ) {
          follow(path);
          return;
        }
        if (
          !callee.isMemberExpression() ||
          !callee.get('object').matchesPattern('Machine.rules')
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

test('update entry points dispatch through Machine', () => {
  const files = [
    'kit/src/provider/Bootstrap.tsx',
    'kit/src/views/AppUpdate/pages/ManualInstall.tsx',
    'shared/src/appUpdate/index.ts',
    'shared/src/appUpdate/policy.ts',
    'shared/src/modules3rdParty/auto-update/index.native.ts',
    ...['ServiceAppUpdate', 'ServiceSetting', 'servicePendingInstallTask'].map(
      (name) => `kit-bg/src/services/${name}.ts`,
    ),
    ...[
      'AppUpdateForeground.tsx',
      'useDownloadPackage.tsx',
      'useAppUpdate.tsx',
      'useDesktopUpdateMenu.desktop.tsx',
      'transferMachine.ts',
      'updateRetry.ts',
      'updateDialogs.tsx',
      'updateStrategy.ts',
    ].map((name) => `kit/src/components/AppUpdate/${name}`),
    'kit/src/components/TabPageHeader/components/UpdateCapsule.desktop.tsx',
    'kit/src/views/AppUpdate/pages/DownloadVerify.tsx',
    'kit/src/views/AppUpdate/dialogs/showFeaturedChangelogDialog.tsx',
    'kit/src/views/AppUpdate/components/UpdatePreviewActionButton/index.tsx',
  ];
  expect(
    files.flatMap((file) =>
      hostBranches(
        readFileSync(resolve(__dirname, '../../..', file), 'utf8'),
      ).map((line) => ({ file, line })),
    ),
  ).toEqual([]);
});
