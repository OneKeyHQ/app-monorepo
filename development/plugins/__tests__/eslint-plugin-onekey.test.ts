import { RuleTester } from 'eslint';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const plugin = require('../eslint-plugin-onekey');

const tester = new RuleTester({
  parserOptions: { ecmaVersion: 2022, sourceType: 'module' },
});

describe('onekey/no-direct-runtime-require', () => {
  const rule = 'no-direct-runtime-require';
  tester.run(rule, plugin.rules[rule], {
    valid: [
      "require('@onekeyfe/hd-core/package.json').version;",
      "require('@onekeyfe/hd-core-utils');",
      "require('./localDb');",
      "require('./localDbInstanceMock');",
      'require(dynamicPath);',
    ],
    invalid: [
      "require('@onekeyfe/hd-core');",
      "require('@onekeyfe/hd-core/dist/index');",
      'require(`@onekeyfe/hd-core`);',
    ]
      .map((code) => ({ code, errors: [{ messageId: 'sdk' }] }))
      .concat(
        [
          "require('./localDbInstance');",
          "require('../localDbInstance.native');",
          "require('@onekeyhq/kit-bg/src/dbs/local/localDbInstance.ts');",
        ].map((code) => ({ code, errors: [{ messageId: 'db' }] })),
      ),
  });
});

describe('onekey/no-raw-error', () => {
  tester.run('no-raw-error', plugin.rules['no-raw-error'], {
    valid: [
      { code: `throw new OneKeyLocalError('boom');` },
      { code: `throw new OneKeyError('boom');` },
      { code: `const e = new Error('boom');` },
      { code: `const err = caught; throw err;` },
    ],
    invalid: [
      {
        code: `throw new Error('boom');`,
        errors: [{ message: /OneKeyLocalError or OneKeyError/ }],
      },
      {
        code: `function f() { throw new Error('x'); }`,
        errors: [{ message: /OneKeyLocalError or OneKeyError/ }],
      },
    ],
  });
});

describe('onekey/no-direct-app-update-atom-write', () => {
  const rule = 'no-direct-app-update-atom-write';
  tester.run(rule, plugin.rules[rule], {
    valid: ['appUpdatePersistAtom.get();', 'anotherAtom.set(update);'],
    invalid: [
      'appUpdatePersistAtom.set(update);',
      'appUpdatePersistAtom?.["set"](update);',
      'atoms.appUpdatePersistAtom.set(update);',
      'updateAtom.set(update); import { appUpdatePersistAtom as updateAtom } from "./atoms";',
    ].map((code) => ({
      code,
      errors: [{ message: /Write appUpdatePersistAtom/ }],
    })),
  });
});

describe('onekey/no-app-locale-main-thread', () => {
  tester.run(
    'no-app-locale-main-thread',
    plugin.rules['no-app-locale-main-thread'],
    {
      valid: [
        { code: `intl.formatMessage({ id: 'x' });` },
        { code: `useIntl().formatMessage({ id: 'x' });` },
        { code: `appLocale.intl;` },
        { code: `someOther.intl.formatMessage({ id: 'x' });` },
      ],
      invalid: [
        {
          code: `appLocale.intl.formatMessage({ id: 'x' });`,
          errors: [
            {
              message:
                /Main thread must not use appLocale\.intl\.formatMessage/,
            },
          ],
        },
        {
          code: `const s = appLocale.intl.formatMessage({ id: 'y' });`,
          errors: [
            {
              message:
                /Main thread must not use appLocale\.intl\.formatMessage/,
            },
          ],
        },
      ],
    },
  );
});

describe('onekey/no-non-worklet-call-in-worklet', () => {
  tester.run(
    'no-non-worklet-call-in-worklet',
    plugin.rules['no-non-worklet-call-in-worklet'],
    {
      valid: [
        // Inline arrow only calls a helper that has 'worklet' directive.
        {
          code: `
            function ok() { 'worklet'; return 1; }
            useAnimatedReaction(() => 1, () => { ok(); });
          `,
        },
        // runOnJS escape hatch is allowed inside the worklet body.
        {
          code: `
            function jsOnly() { return 1; }
            useAnimatedReaction(() => 1, () => { runOnJS(jsOnly)(); });
          `,
        },
        // Identifier passed to runOnUI but the target has the directive.
        {
          code: `
            function ok() { 'worklet'; return 1; }
            runOnUI(ok)();
          `,
        },
        // Object handler property points at a worklet-directive function.
        {
          code: `
            function onScroll() { 'worklet'; }
            useAnimatedScrollHandler({ onScroll });
          `,
        },
        // Identifier we can't resolve in this file — skip silently.
        {
          code: `
            useAnimatedReaction(() => 1, () => { unknownExternalHelper(); });
          `,
        },
        // Non-worklet hooks are out of scope.
        {
          code: `
            function notWorklet() { return 1; }
            useEffect(() => { notWorklet(); });
          `,
        },
        // Member-expression call must not collide with a module-scope helper
        // of the same name. obj.format() is unrelated to the local format().
        {
          code: `
            function format() { return 1; }
            useAnimatedReaction(() => 1, () => { obj.format(); });
          `,
        },
        // Component-local helper declared with 'worklet' directive — used
        // inside a worklet hook in the same component is fine.
        {
          code: `
            function MyComponent() {
              function localHelper() { 'worklet'; return 1; }
              useAnimatedStyle(() => ({ width: localHelper() }));
            }
          `,
        },
        // Shadowing: module-scope worklet helper, plus an unrelated
        // non-worklet local with the same name in another component. The
        // worklet hook in ComponentB resolves to the module-scope worklet
        // and must not be flagged. (Scope-based resolution required.)
        {
          code: `
            function helper() { 'worklet'; return 1; }
            function ComponentA() {
              function helper() { return 2; }
              doSomething(helper);
            }
            function ComponentB() {
              useAnimatedStyle(() => ({ width: helper() }));
            }
          `,
        },
      ],
      invalid: [
        // 1) Inline arrow body calls non-worklet helper.
        {
          code: `
            function badInline() { return 1; }
            useAnimatedReaction(() => 1, () => { badInline(); });
          `,
          errors: [
            {
              message:
                /Function 'badInline' is called from a Reanimated worklet \(useAnimatedReaction\)/,
            },
          ],
        },
        // 2) Object handler map — inline arrow property body calls non-worklet helper.
        {
          code: `
            function badObjInline() { return 2; }
            useAnimatedScrollHandler({ onScroll: () => { badObjInline(); } });
          `,
          errors: [
            {
              message:
                /Function 'badObjInline' is called from a Reanimated worklet \(useAnimatedScrollHandler\)/,
            },
          ],
        },
        // 3) Object handler map — shorthand identifier referencing a non-worklet helper.
        {
          code: `
            function badObjId() { return 3; }
            useAnimatedGestureHandler({ onStart: badObjId });
          `,
          errors: [
            {
              message:
                /Function 'badObjId' is passed to a Reanimated worklet hook \(useAnimatedGestureHandler\)/,
            },
          ],
        },
        // 4) Identifier passed directly to runOnUI.
        {
          code: `
            function badIdDirect() { return 4; }
            runOnUI(badIdDirect);
          `,
          errors: [
            {
              message:
                /Function 'badIdDirect' is passed to a Reanimated worklet hook \(runOnUI\)/,
            },
          ],
        },
        // 5) Object property is a function expression that calls a bad helper.
        {
          code: `
            function badInner() { return 5; }
            useAnimatedScrollHandler({
              onBeginDrag: function () { badInner(); },
            });
          `,
          errors: [
            {
              message:
                /Function 'badInner' is called from a Reanimated worklet \(useAnimatedScrollHandler\)/,
            },
          ],
        },
        // 6) Component-local helper without 'worklet' directive — most
        // common React pattern, must NOT slip through. (Regression guard
        // for module-scope-only indexing.)
        {
          code: `
            function MyComponent() {
              function localBad(y) { return y > 100; }
              useAnimatedReaction(() => 1, (v) => { localBad(v); });
            }
          `,
          errors: [
            {
              message:
                /Function 'localBad' is called from a Reanimated worklet \(useAnimatedReaction\)/,
            },
          ],
        },
        // 7) Helper declared inside a custom hook — same shape as (6) but
        // exercises function-variable nesting.
        {
          code: `
            function useThing() {
              const innerBad = () => 7;
              useAnimatedStyle(() => ({ width: innerBad() }));
            }
          `,
          errors: [
            {
              message:
                /Function 'innerBad' is called from a Reanimated worklet \(useAnimatedStyle\)/,
            },
          ],
        },
        // 8) Shadowing: module-scope worklet helper is shadowed by a local
        // non-worklet of the same name. The worklet hook resolves to the
        // local (closer scope), which lacks the directive → must flag.
        {
          code: `
            function helper() { 'worklet'; return 1; }
            function MyComponent() {
              function helper() { return 2; }
              useAnimatedStyle(() => ({ width: helper() }));
            }
          `,
          errors: [
            {
              message:
                /Function 'helper' is called from a Reanimated worklet \(useAnimatedStyle\)/,
            },
          ],
        },
      ],
    },
  );
});

describe('onekey/no-new-simple-db-entity', () => {
  tester.run(
    'no-new-simple-db-entity',
    plugin.rules['no-new-simple-db-entity'],
    {
      valid: [
        // Frozen legacy entity is still allowed until migrated out.
        {
          code: `
            export class SimpleDbEntityPerp extends SimpleDbEntityBase {
              entityName = 'perp';
            }
          `,
        },
        // Non-SimpleDbEntityBase classes are unaffected.
        {
          code: `
            export class SomeOtherClass extends OtherBase {
              entityName = 'brandNew';
            }
          `,
        },
      ],
      invalid: [
        {
          code: `
            export class SimpleDbEntityNewFeature extends SimpleDbEntityBase {
              entityName = 'brandNewEntity';
            }
          `,
          errors: [
            {
              message:
                /onekey-app-storage-v1.*frozen.*brandNewEntity.*SQLite\/DB/s,
            },
          ],
        },
        {
          code: `
            export class SimpleDbEntityDynamic extends SimpleDbEntityBase {
              entityName = dynamicName;
            }
          `,
          errors: [
            {
              message: /onekey-app-storage-v1.*frozen.*<dynamic>/,
            },
          ],
        },
        {
          code: `
            export class SimpleDbEntityMissingName extends SimpleDbEntityBase {}
          `,
          errors: [
            {
              message: /onekey-app-storage-v1.*frozen.*<dynamic>/,
            },
          ],
        },
      ],
    },
  );
});

describe('onekey/no-new-persisted-jotai-atom', () => {
  tester.run(
    'no-new-persisted-jotai-atom',
    plugin.rules['no-new-persisted-jotai-atom'],
    {
      valid: [
        // Frozen legacy persisted atom is still allowed until migrated out.
        {
          code: `
            export const atom = globalAtom({
              persist: true,
              name: EAtomNames.settingsPersistAtom,
              initialValue: {},
            });
          `,
        },
        // Non-persisted global atoms are always allowed.
        {
          code: `
            export const atom = globalAtom({
              name: EAtomNames.brandNewEphemeralAtom,
              initialValue: {},
            });
          `,
        },
        {
          code: `
            export const atom = globalAtom({
              persist: false,
              name: EAtomNames.brandNewEphemeralAtom,
              initialValue: {},
            });
          `,
        },
      ],
      invalid: [
        {
          code: `
            export const atom = globalAtom({
              persist: true,
              name: EAtomNames.brandNewPersistAtom,
              initialValue: {},
            });
          `,
          errors: [
            {
              message:
                /onekey-jotai-states.*frozen.*brandNewPersistAtom.*SQLite\/DB/s,
            },
          ],
        },
        {
          code: `
            export const atom = globalAtom({
              persist: true,
              name: 'brandNewStringAtom',
              initialValue: {},
            });
          `,
          errors: [
            {
              message: /onekey-jotai-states.*frozen.*brandNewStringAtom/,
            },
          ],
        },
        {
          code: `
            export const atom = globalAtom({
              persist: shouldPersist,
              name: EAtomNames.brandNewDynamicAtom,
              initialValue: {},
            });
          `,
          errors: [
            {
              message: /onekey-jotai-states.*frozen.*brandNewDynamicAtom/,
            },
          ],
        },
      ],
    },
  );
});

describe('onekey/no-default-react-import', () => {
  const rule = 'no-default-react-import';
  tester.run(rule, plugin.rules[rule], {
    valid: [
      "import { useState } from 'react';",
      "import * as React from 'react';",
      "import { default as React } from './react';",
      "import ReactDOM from 'react-dom';",
      "import 'react';",
    ],
    invalid: [
      "import React from 'react';",
      "import React, { useState } from 'react';",
      "import React, * as ReactNamespace from 'react';",
    ].map((code) => ({
      code,
      errors: [{ message: 'Default React import not allowed.' }],
    })),
  });
});

const jsxTester = new RuleTester({
  parserOptions: {
    ecmaVersion: 2022,
    sourceType: 'module',
    ecmaFeatures: { jsx: true },
  },
});

describe('onekey/no-unsafe-android-fabric-flattening', () => {
  jsxTester.run(
    'no-unsafe-android-fabric-flattening',
    plugin.rules['no-unsafe-android-fabric-flattening'],
    {
      valid: [
        // Stabilized with Android collapsable guard (PR #14850 fix pattern).
        {
          filename: 'DustSweepFilters.tsx',
          code: `
            <XStack
              collapsable={platformEnv.isNativeAndroid ? false : undefined}
              collapsableChildren={platformEnv.isNativeAndroid ? false : undefined}
              cursor={selecting ? undefined : 'not-allowed'}
              pointerEvents={selecting ? 'auto' : 'none'}
            />
          `,
        },
        // Stabilized with unconditional collapsable={false}.
        {
          filename: 'Panel.tsx',
          code: `<View collapsable={false} pointerEvents={enabled ? 'auto' : 'none'} />`,
        },
        // Static platform-gated expression never changes at runtime.
        {
          filename: 'AppStateLock.tsx',
          code: `<Stack pointerEvents={platformEnv.isNative ? undefined : 'auto'} />`,
        },
        // Dynamic cursor gated off on Android native stays undefined on Android.
        {
          filename: 'WebCursorRow.tsx',
          code: `<XStack cursor={platformEnv.isNative ? undefined : (disabled ? 'not-allowed' : undefined)} />`,
        },
        {
          filename: 'WebCursorRow2.tsx',
          code: `<XStack cursor={!platformEnv.isNative && disabled ? 'not-allowed' : undefined} />`,
        },
        // Both branches keep formsStackingContext=true (non-auto cursors).
        {
          filename: 'ButtonRow.tsx',
          code: `<XStack cursor={disabled ? 'not-allowed' : 'pointer'} />`,
        },
        // Both branches keep formsStackingContext=false.
        {
          filename: 'Overlay.tsx',
          code: `<YStack pointerEvents={passthrough ? 'box-none' : 'auto'} />`,
        },
        // Permanent stacking context via Android-native RN props.
        {
          filename: 'Card.tsx',
          code: `<Stack overflow="hidden" pointerEvents={enabled ? 'auto' : 'none'} />`,
        },
        ...[
          'overflow={"scroll"}',
          'cursor="default"',
          'position="absolute" zIndex={0}',
          'zIndex={0}',
          'collapsable={!platformEnv.isNativeAndroid}',
          'collapsable={platformEnv.isNativeAndroid && false}',
          'accessible={true}',
          'nativeID={"panel"}',
          'id="panel"',
          'nativeID="panel" id={undefined}',
        ].map((props) => ({
          code: `<Stack ${props} pointerEvents={open ? 'auto' : 'none'} />`,
        })),
        ...[
          `<View {...forwardedProps} collapsable={false} pointerEvents={open ? 'auto' : 'none'} />`,
          `<View pointerEvents={open ? 'auto' : 'none'} {...{ pointerEvents: 'none' }} />`,
          `<View collapsable={false} {...(open ? { top: 0 } : { left: 0 })} pointerEvents={open ? 'auto' : 'none'} />`,
          `<View {...{ pointerEvents: open ? 'auto' : 'none', ...{ collapsable: false } }} />`,
          `<View {...forwardedProps} />`,
          `<View cursor={open ? 'context-menu' : 'default'} />`,
          `<View cursor={open ? 'all-scroll-invalid' : 'auto'} />`,
          `<View cursor={!platformEnv.isNativeAndroid && open ? 'pointer' : undefined} />`,
          `const desktop = wide && !platformEnv.isNative;
            <Stack cursor={desktop && open ? 'pointer' : undefined} />`,
          `<Stack position="relative" zIndex={0} style={{ opacity: 1 }} pointerEvents={open ? 'auto' : 'none'} />`,
          `<View {...(open ? { pointerEvents: 'auto' } : { pointerEvents: 'box-none' })} />`,
          `<View {...(open ? { collapsable: false } : { collapsable: false })} pointerEvents={open ? 'auto' : 'none'} />`,
          `<View {...(open && { pointerEvents: 'none' })} pointerEvents="auto" />`,
          `const hover = { backgroundColor: 'red' }; <Stack cursor="default" hoverStyle={open ? hover : undefined} pointerEvents={open ? 'auto' : 'none'} />`,
        ].map((code) => ({ code })),
        {
          filename:
            'TradingView/TradingViewNative/web/TradingViewNativeNavigationControls.tsx',
          code: `<XStack pointerEvents={open ? 'box-none' : 'none'} />`,
        },
        {
          filename:
            'TradingView/TradingViewNative/web/TradingViewNativePriceScaleControls.tsx',
          code: `<XStack pointerEvents={open ? 'auto' : 'none'} />`,
        },
        {
          filename: 'MarketBanner/MarketBannerDesktopScroller.tsx',
          code: `<Stack pointerEvents={open ? 'auto' : 'none'} />`,
        },
        {
          filename:
            'TabPageHeader/components/WebAccountPanel/atoms/WebAccountPanelListItem.tsx',
          code: `<XStack cursor={open ? 'pointer' : undefined} />`,
        },
        // Web/Desktop/Extension/test/stories files are skipped.
        {
          filename: 'DesktopToolbar.desktop.tsx',
          code: `<XStack cursor={selecting ? undefined : 'not-allowed'} pointerEvents={selecting ? 'auto' : 'none'} />`,
        },
        {
          filename: 'WebPanel.web.tsx',
          code: `<Stack pointerEvents={ready ? 'auto' : 'none'} />`,
        },
      ],
      invalid: [
        // Exact PR #14850 DustSweepFilters regression.
        {
          filename: 'DustSweepFilters.tsx',
          code: `
            <XStack
              cursor={selecting ? undefined : 'not-allowed'}
              pointerEvents={selecting ? 'auto' : 'none'}
            />
          `,
          errors: [
            { message: /Dynamic `cursor` on <XStack>/ },
            { message: /Dynamic `pointerEvents` on <XStack>/ },
          ],
        },
        // Exact PR #14850 DustSweepSelection regression.
        {
          filename: 'DustSweepSelection.tsx',
          code: `<Stack pointerEvents={selecting ? 'auto' : 'none'} />`,
          errors: [{ message: /Dynamic `pointerEvents` on <Stack>/ }],
        },
        // collapsable={true} does not prevent flattening.
        {
          filename: 'BadGuard.tsx',
          code: `<View collapsable={true} pointerEvents={visible ? 'auto' : 'none'} />`,
          errors: [{ message: /Dynamic `pointerEvents` on <View>/ }],
        },
        ...[
          'collapsable',
          'collapsable={undefined}',
          'collapsable={"false"}',
          'collapsable={disableFlattening}',
          'collapsable={platformEnv.isNativeIOS ? false : undefined}',
          'collapsable={platformEnv.isNative && condition ? false : undefined}',
          'collapsable={platformEnv[isNativeAndroid] ? false : undefined}',
          'collapsable={false} collapsable={true}',
          'collapsable={false} {...unknown}',
          'collapsable={false} {...{ collapsable: undefined }}',
          'nativeID="panel" id=""',
          'id="" nativeID="panel"',
          'nativeID="panel" id={unstable}',
          'overflow="hidden" {...{ overflow: "visible" }}',
          'overflow="visible"',
          'cursor="auto"',
          'cursor="unsupported-cursor"',
          'position="static" zIndex={0}',
          'position="absolute" zIndex="0"',
          'position="absolute" zIndex={0} style={{ position: "static" }}',
          'overflow="hidden" $gtMd={{ overflow: "visible" }}',
          'overflow="hidden" ov="visible"',
          'zIndex={0} pos="static"',
          'zIndex={0} style={{ pos: "static" }}',
          'cursor="default" cur="auto"',
        ].map((props) => ({
          code: `<Stack ${props} pointerEvents={open ? 'auto' : 'none'} />`,
          errors: [{ message: /Dynamic `pointerEvents` on <Stack>/ }],
        })),
        ...[
          `<View overflow="hidden" pointerEvents={open ? 'auto' : 'none'} />`,
          `<View pointerEvents="none" {...{ pointerEvents: open ? 'auto' : 'none' }} />`,
          `<View {...(open && { pointerEvents: 'none' })} />`,
          `<View {...(open ? { pointerEvents: 'none' } : { pointerEvents: 'auto' })} />`,
          `<View collapsable={false} {...(open && { collapsable: true })} pointerEvents={open ? 'auto' : 'none'} />`,
          `<View {...{ pointerEvents: open ? 'auto' : 'none' }} {...unknown} />`,
          `<View {...{ collapsable: false, ...unknown, pointerEvents: open ? 'auto' : 'none' }} />`,
          `const props = { collapsable: false };
            props.collapsable = true;
            <View {...props} pointerEvents={open ? 'auto' : 'none'} />`,
          `const props = { pointerEvents: open ? 'auto' : 'none' };
            const pointerEvents = props.pointerEvents;
            <View {...props} />;`,
          `const base = { pointerEvents: open ? 'auto' : 'none' };
            const props = { ...base };
            function nested(base) { return <View {...props} />; }`,
        ].map((code) => ({
          code,
          errors: [{ message: /Dynamic `pointerEvents` on <View>/ }],
        })),
        ...[
          `<XStack onPress={() => {}} cursor={active ? undefined : 'pointer'} />`,
          `<XStack cursor={active ? 'unknown-cursor' : 'pointer'} />`,
          `<XStack cursor="pointer" {...{ cursor: active ? 'auto' : 'pointer' }} />`,
        ].map((code) => ({
          code,
          errors: [{ message: /Dynamic `cursor` on <XStack>/ }],
        })),
        {
          filename:
            'TradingView/TradingViewNative/native/TradingViewNativeNavigationControls.tsx',
          code: `<XStack pointerEvents={open ? 'box-none' : 'none'} />`,
          errors: [{ message: /Dynamic `pointerEvents` on <XStack>/ }],
        },
        {
          filename: 'Feature/web/Shared.tsx',
          code: `<View pointerEvents={open ? 'box-none' : 'none'} />`,
          errors: [{ message: /Dynamic `pointerEvents` on <View>/ }],
        },
        // Animated.View is also a Fabric container.
        {
          filename: 'AnimatedPanel.tsx',
          code: `<Animated.View pointerEvents={open ? 'auto' : 'none'} />`,
          errors: [{ message: /Dynamic `pointerEvents` on <Animated\.View>/ }],
        },
      ],
    },
  );
});

describe('onekey/review-android-fabric-opacity', () => {
  const errors = [{ message: /opacity.*Android Fabric/ }];
  jsxTester.run(
    'review-android-fabric-opacity',
    plugin.rules['review-android-fabric-opacity'],
    {
      valid: [
        '<YStack opacity={busy ? 0.5 : 0.8}><Text /></YStack>',
        '<Stack opacity={busy ? 1 : undefined}><Text /></Stack>',
        '<Stack opacity={platformEnv.isNativeAndroid ? 1 : 0.4}><Text /></Stack>',
        '<Stack opacity={busy ? 0.5 : 1} />',
        '<Stack opacity={animatedValue}><Text /></Stack>',
        '<Animated.View style={{ opacity: busy ? 0.5 : 1 }}><Text /></Animated.View>',
        '<Stack opacity={busy ? 0.5 : 1} style={{ opacity: 1 }}><Text /></Stack>',
        '<Stack opacity={busy ? 0.5 : 1} pointerEvents="none"><Text /></Stack>',
        '<Stack opacity={busy ? 0.5 : 1} overflow="hidden"><Text /></Stack>',
        '<Stack opacity={busy ? 0.5 : 1} {...{ opacity: 1 }}><Text /></Stack>',
        '<Stack opacity={busy ? 0.5 : 1} collapsable={platformEnv.isNativeAndroid ? false : undefined}><Text /></Stack>',
        '<Stack transition="quick" opacity={busy ? 0.4 : 1}><Text /></Stack>',
        {
          filename: 'Panel.ios.tsx',
          code: '<Stack opacity={busy ? 0.5 : 1}><Text /></Stack>',
        },
        {
          filename: 'Panel.web.tsx',
          code: '<Stack opacity={busy ? 0.5 : 1}><Text /></Stack>',
        },
      ],
      invalid: [
        {
          code: '<YStack testID="amount" opacity={busy ? 0.5 : 1}><Text /></YStack>',
          errors,
        },
        {
          code: '<View style={{ opacity: ready ? 1 : 0 }}><Switch /></View>',
          errors,
        },
        {
          code: 'const props = { opacity: busy ? 0.4 : undefined }; <XStack {...props}><Text /></XStack>',
          errors,
        },
        {
          code: '<Stack {...(busy && { opacity: 0.4 })}><Text /></Stack>',
          errors,
        },
      ],
    },
  );
});
