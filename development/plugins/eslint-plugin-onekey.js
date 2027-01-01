const {
  noUnsafeAndroidFabricFlattening,
  reviewAndroidFabricOpacity,
} = require('./onekey-android-fabric-rule');

/* cspell:words oxlintrc callees quasis */

/**
 * Custom oxlint JS plugin for OneKey-specific lint rules.
 *
 * Usage in .oxlintrc.json:
 *   "jsPlugins": ["./development/plugins/eslint-plugin-onekey.js"]
 *   "rules": { "onekey/no-raw-error": "error" }
 */

// Oxlint's no-restricted-imports handles import() but skips CommonJS calls.
const noDirectRuntimeRequire = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      sdk: 'Load runtime values with await CoreSDKLoader().',
      db: 'Import localDb to run the background check.',
    },
  },
  create(context) {
    return {
      'CallExpression[callee.name="require"]'(node) {
        const name = getStaticStringValue(node.arguments[0]);
        if (!name) return;
        if (
          name !== '@onekeyfe/hd-core/package.json' &&
          /^@onekeyfe\/hd-core(?:\/|$)/.test(name)
        ) {
          context.report({ node, messageId: 'sdk' });
        } else if (/\/localDbInstance(?:\.native)?(?:\.[jt]s)?$/.test(name)) {
          context.report({ node, messageId: 'db' });
        }
      },
    };
  },
};

const noRawError = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow throw new Error(), use OneKeyLocalError or OneKeyError instead',
    },
    schema: [],
  },
  create(context) {
    return {
      'ThrowStatement > NewExpression[callee.name="Error"]'(node) {
        context.report({
          node,
          message:
            'Direct use of "throw new Error" is not allowed. Use OneKeyLocalError or OneKeyError instead.',
        });
      },
    };
  },
};

const noDefaultReactImport = {
  meta: {
    type: 'problem',
    docs: {
      description:
        "Disallow the default React import, use named imports or 'import * as React'",
    },
    schema: [],
  },
  create(context) {
    return {
      ImportDeclaration(node) {
        if (
          node.source.value === 'react' &&
          node.specifiers[0]?.type === 'ImportDefaultSpecifier'
        ) {
          context.report({
            node,
            message: 'Default React import not allowed.',
          });
        }
      },
    };
  },
};

const requireTestid = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Require testID prop on interactive components for QA automation',
    },
    schema: [
      {
        type: 'object',
        properties: {
          components: { type: 'array', items: { type: 'string' } },
        },
      },
    ],
  },
  create(context) {
    const defaultComponents = [
      'Button',
      'IconButton',
      'Input',
      'TextArea',
      'Select',
      'Switch',
      'Checkbox',
      'Radio',
      'Trigger',
      'InteractiveIcon',
    ];
    const components =
      (context.options[0] && context.options[0].components) ||
      defaultComponents;
    return {
      JSXOpeningElement(node) {
        const name =
          node.name.name || (node.name.object && node.name.object.name);
        if (!components.includes(name)) return;
        // Skip member expressions like Select.Item (only check Select itself)
        if (node.name.property) return;
        const hasTestID = node.attributes.some(
          (attr) =>
            attr.type === 'JSXAttribute' &&
            attr.name &&
            attr.name.name === 'testID',
        );
        if (!hasTestID) {
          context.report({
            node,
            message: `<${name}> should have a testID prop for QA automation.`,
          });
        }
      },
    };
  },
};

const noAppLocaleMainThread = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'appLocale.intl is bg-thread only. Main thread should use useIntl() for reactivity.',
    },
    schema: [],
  },
  create(context) {
    return {
      "MemberExpression[object.type='MemberExpression'][object.object.name='appLocale'][object.property.name='intl'][property.name='formatMessage']"(
        node,
      ) {
        context.report({
          node,
          message:
            'Main thread must not use appLocale.intl.formatMessage — it is not reactive and falls back to the raw key when called at module top-level. Use useIntl().formatMessage in components, or pass intl as a parameter from the caller.',
        });
      },
    };
  },
};

// Reanimated hooks whose function arguments execute on the UI thread.
const WORKLET_HOOKS = new Set([
  'useAnimatedReaction',
  'useAnimatedStyle',
  'useDerivedValue',
  'useAnimatedScrollHandler',
  'useAnimatedGestureHandler',
  'useFrameCallback',
  'useAnimatedProps',
  'runOnUI',
]);

// Calls that are safe inside a worklet body: Reanimated builtins or escape
// hatches that explicitly cross threads.
const WORKLET_SAFE_CALLEES = new Set([
  'runOnJS',
  'runOnUI',
  'scrollTo',
  'measure',
  'cancelAnimation',
  'withTiming',
  'withSpring',
  'withDecay',
  'withSequence',
  'withRepeat',
  'withDelay',
  'interpolate',
  'interpolateColor',
]);

function calleeName(node) {
  if (!node) return null;
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'MemberExpression') return node.property?.name ?? null;
  return null;
}

function hasWorkletDirective(fn) {
  const body = fn?.body;
  if (!body || body.type !== 'BlockStatement') return false;
  const first = body.body[0];
  return (
    first?.type === 'ExpressionStatement' &&
    first.expression?.type === 'Literal' &&
    first.expression.value === 'worklet'
  );
}

const noNonWorkletCallInWorklet = {
  meta: {
    type: 'problem',
    docs: {
      description:
        "Functions called from a Reanimated worklet hook (useAnimatedReaction / useAnimatedStyle / runOnUI / ...) must contain a 'worklet'; directive. Reanimated's babel plugin does not auto-worklet top-level named declarations, and a missing directive crashes the UI thread with C++ \"Object is not a function\".",
    },
    schema: [],
  },
  create(context) {
    const SKIP_AST_KEYS = new Set(['parent', 'loc', 'range', 'start', 'end']);

    function isFunctionLikeNode(n) {
      return (
        n.type === 'FunctionDeclaration' ||
        n.type === 'FunctionExpression' ||
        n.type === 'ArrowFunctionExpression'
      );
    }

    function pushAstChildren(node, stack) {
      for (const k of Object.keys(node)) {
        if (!SKIP_AST_KEYS.has(k)) {
          const v = node[k];
          if (Array.isArray(v)) {
            for (const item of v) if (item) stack.push(item);
          } else if (v && typeof v === 'object' && v.type) {
            stack.push(v);
          }
        }
      }
    }

    function getScope(node) {
      if (context.sourceCode?.getScope) {
        return context.sourceCode.getScope(node);
      }
      return context.getScope();
    }

    // Walk the lexical scope chain to resolve `name` to its declaration.
    // Returns:
    //   true       — function definition with 'worklet'; directive
    //   false      — function definition without the directive (BAD)
    //   undefined  — unresolved (import / global / param / non-function var)
    function resolveFnDirective(name, scope) {
      let s = scope;
      while (s) {
        const v = s.set?.get?.(name);
        if (v) {
          const def = v.defs?.[0];
          if (!def) return undefined;
          if (def.type === 'FunctionName') {
            return hasWorkletDirective(def.node);
          }
          if (def.type === 'Variable') {
            const init = def.node?.init;
            if (
              init &&
              (init.type === 'FunctionExpression' ||
                init.type === 'ArrowFunctionExpression')
            ) {
              return hasWorkletDirective(init);
            }
          }
          return undefined;
        }
        s = s.upper;
      }
      return undefined;
    }

    function reportBadCall(callNode, hookName) {
      // Only bare Identifier callees can collide with a same-named helper.
      // For MemberExpression (obj.foo()) the receiver is independent.
      if (callNode.callee?.type !== 'Identifier') return;
      const name = callNode.callee.name;
      if (!name || WORKLET_SAFE_CALLEES.has(name)) return;
      if (resolveFnDirective(name, getScope(callNode.callee)) === false) {
        context.report({
          node: callNode.callee,
          message:
            `Function '${name}' is called from a Reanimated worklet (${hookName}) ` +
            `but its declaration lacks a "'worklet';" directive. ` +
            `Add the directive to the function body, inline the logic, ` +
            `or wrap the call with runOnJS(). Otherwise the UI thread ` +
            `will crash with "Object is not a function".`,
        });
      }
    }

    function reportBadIdentifierArg(idNode, hookName) {
      const name = idNode?.name;
      if (!name || WORKLET_SAFE_CALLEES.has(name)) return;
      if (resolveFnDirective(name, getScope(idNode)) === false) {
        context.report({
          node: idNode,
          message:
            `Function '${name}' is passed to a Reanimated worklet hook (${hookName}) ` +
            `but its declaration lacks a "'worklet';" directive. ` +
            `Add the directive to the function body, inline the logic, ` +
            `or wrap the call with runOnJS(). Otherwise the UI thread ` +
            `will crash with "Object is not a function".`,
        });
      }
    }

    function walkBodyForBadCalls(fnNode, hookName) {
      const body = fnNode.body;
      const stack = body.type === 'BlockStatement' ? [...body.body] : [body];
      while (stack.length) {
        const cur = stack.pop();
        // Don't descend into nested functions — they own their own context
        // (an inline arrow inside the worklet hook is processed automatically
        // by Reanimated's babel plugin).
        if (cur && typeof cur === 'object' && !isFunctionLikeNode(cur)) {
          if (cur.type === 'CallExpression') {
            reportBadCall(cur, hookName);
          }
          pushAstChildren(cur, stack);
        }
      }
    }

    // Normalize a hook argument into something we can inspect:
    // - inline function/arrow → walk its body
    // - identifier → resolve via scope and report if it lacks 'worklet'
    // - object handler map (useAnimatedScrollHandler / useAnimatedGestureHandler)
    //   → recurse into each property value
    function inspectWorkletArg(arg, hookName) {
      if (!arg || typeof arg !== 'object') return;
      if (isFunctionLikeNode(arg)) {
        walkBodyForBadCalls(arg, hookName);
        return;
      }
      if (arg.type === 'Identifier') {
        reportBadIdentifierArg(arg, hookName);
        return;
      }
      if (arg.type === 'ObjectExpression') {
        for (const prop of arg.properties) {
          if (prop.type === 'Property') {
            inspectWorkletArg(prop.value, hookName);
          }
        }
      }
    }

    return {
      CallExpression(node) {
        const name = calleeName(node.callee);
        if (!name || !WORKLET_HOOKS.has(name)) return;
        for (const arg of node.arguments) {
          inspectWorkletArg(arg, name);
        }
      },
    };
  },
};

const noDeprecatedBufferConstructor = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow deprecated Buffer constructor calls. Use Buffer.from, Buffer.alloc, or Buffer.allocUnsafe explicitly.',
    },
    schema: [],
  },
  create(context) {
    function reportDeprecatedConstructor(node) {
      context.report({
        node,
        message:
          'Do not use the deprecated Buffer constructor. Use Buffer.from(...), Buffer.alloc(...), or Buffer.allocUnsafe(...) explicitly.',
      });
    }

    function reportInvalidNewBufferApi(node) {
      context.report({
        node,
        message:
          'Do not use new with Buffer APIs. Call Buffer.from(...), Buffer.alloc(...), or Buffer.allocUnsafe(...) directly.',
      });
    }

    return {
      'CallExpression[callee.name="Buffer"]'(node) {
        reportDeprecatedConstructor(node);
      },
      'NewExpression[callee.name="Buffer"]'(node) {
        reportDeprecatedConstructor(node);
      },
      "NewExpression[callee.type='MemberExpression'][callee.object.name='Buffer']"(
        node,
      ) {
        reportInvalidNewBufferApi(node);
      },
    };
  },
};

// Shared MMKV stores (`onekey-app-storage-v1` and `onekey-jotai-states`) are
// frozen (shrink-only) to stop unbounded growth and write amplification.
// Clean file-backed mmap pages can be evicted by the OS, but large shared MMKV
// instances still cause real memory and I/O pressure via:
// 1. Full-file scan + in-memory C++ key index (`m_dic`) on open (anonymous dirty);
// 2. Append-only dirty-page spikes and full write-backs/resizes on frequent writes;
// 3. Whole-blob JSON.parse/JSON.stringify peaks (often 3-8x raw JSON size) and
//    split-runtime (`main` + `bg`) duplication on iOS/Android.
//
// Classify new data by access pattern instead of adding to shared MMKV:
// - Row/table/list/history data -> `tableStore` (SQLite on native / IndexedDB on web)
// - Cold/large rebuildable caches -> `SnapshotCache` (bounded, TTL + LRU)
// - Small, durable, key-addressed KV/maps -> `mapStore` (isolated lazy MMKV / IndexedDB)
const SHARED_MMKV_STORAGE_GUIDANCE =
  'Do not use shared MMKV as a DB: large shared MMKV instances build an in-memory index on open and amplify dirty-page/JSON parse-stringify memory peaks. Classify data by type: use tableStore (SQLite/DB) for row/table/list/history data, SnapshotCache for bounded cold caches, and mapStore (dedicated small MMKV / IndexedDB) for durable small KV state.';

// Frozen allowlist of legacy SimpleDb entities stored in `onekey-app-storage-v1`.
// Entries may ONLY be removed as entities are migrated out — never add new entries.
const FROZEN_SIMPLE_DB_ENTITY_NAMES = new Set([
  'LocalNFTs',
  'ReferralCode',
  'ServerNetwork',
  'accountSelector',
  'accountValue',
  'addressBookItems',
  'addressInfo',
  'addressRiskCheck',
  'aggregateToken',
  'allNetworks',
  'appCleanup',
  'appStatus',
  'approval',
  'babylonSync',
  'binanceDeposit',
  'botWallet',
  'broadcastRecords',
  'browserBookmarks',
  'browserCloseTabs',
  'browserRiskWhilteList',
  'browserTabs',
  'btcFreshAddress',
  'btcFreshAddressMeta',
  'chainResource',
  'changeHistory',
  'cloudBackupPasswordCache',
  'cloudSyncAccountIssues',
  'customNetwork',
  'customRpc',
  'customTokens',
  'dappConnection',
  'deFi',
  'defaultWalletSettings',
  'deviceWarranty',
  'feeInfo',
  'firmwareArtifactCache',
  'floatingIconDomainBlockList',
  'floatingIconSettings',
  'hardwarePortfolioSync',
  'hardwareTelemetry',
  'headlessBuyOrders',
  'ipTable',
  'legacyWalletNames',
  'lightning',
  'localHistory',
  'localTokens',
  'marketListingWatchList',
  'marketPresetSettings',
  'marketTokenPreference',
  'marketWatchList',
  'marketWatchListV2',
  'networkSelector',
  'notificationSettings',
  'perp',
  'prime',
  'primeFreeTrial',
  'primeTransfer',
  'privacyChainCache',
  'privacyChainJournal',
  'privacyChainKeys',
  'privacyChainState',
  'privacyChainXmrSent',
  'privacyChainZcashSent',
  'receiveArrivalConfig',
  'recentNetworks',
  'recentRecipients',
  'riskTokenManagement',
  'riskyTokens',
  'rookieGuide',
  'starknetPrivacy',
  'swapConfigs',
  'swapHistory',
  'swapNetworksSort',
  'swapProSelectToken',
  'universalSearch',
  'v4MigrationResult',
  'walletBanner',
  'walletConnectPay',
  'walletStatus',
]);

// Frozen allowlist of legacy persisted Jotai atoms stored in `onekey-jotai-states`.
// Entries may ONLY be removed as atoms are migrated out — never add new entries.
const FROZEN_PERSISTED_JOTAI_ATOM_NAMES = new Set([
  'addressBookPersistAtom',
  'allNetworksPersistAtom',
  'appUpdatePersistAtom',
  'bannerCloseIdsAtom',
  'borrowSelectedMarketAtom',
  'bulkExportHistorySupportedNetworksPersistAtom',
  'cloudBackupPersistAtom',
  'currencyPersistAtom',
  'demoPriceAtom',
  'demoPriceInfoAtom',
  'desktopBluetoothAtom',
  'devSettingsPersistAtom',
  'dustSweepPreferencesPersistAtom',
  'firmwareUpdateDevSettingsPersistAtom',
  'firmwareUpdatesDetectStatusPersistAtom',
  'galleryPersistAtom',
  'inscriptionProtectionControlPersistAtom',
  'keylessBackendShareV2MigrationPersistAtom',
  'keylessLastCancelVerifyPinTimeAtom',
  'marketBannerListSortAtom',
  'marketDesktopLayoutAtom',
  'marketDetailChartDisplayModePersistAtom',
  'marketDetailChartModePersistAtom',
  'marketDetailPositionTabPersistAtom',
  'marketDetailWatchlistSidebarPersistAtom',
  'marketHomePreferencesAtom',
  'marketSelectedTabAtom',
  'marketTokenSelectorConfigAtom',
  'marketTradingViewChartSettingsPersistAtom',
  'marketTradingViewIndicatorSettingsPersistAtom',
  'marketTradingViewSubIndicatorCountPersistAtom',
  'notificationsAtom',
  'notificationsDevSettingsPersistAtom',
  'osEndOfSupportNoticePersistAtom',
  'passwordPersistAtom',
  'passwordPersistManualLockStateAtom',
  'perpTokenFavoritesPersistAtom',
  'perpTokenSelectorConfigPersistAtom',
  'perpsAccountDisplaySnapshotAtom',
  'perpsActiveAssetAtom',
  'perpsCommonConfigPersistAtom',
  'perpsCustomSettingsAtom',
  'perpsDepositOrderAtom',
  'perpsFavoritesOrderPersistAtom',
  'perpsFooterTickerModePersistAtom',
  'perpsLastUsedLeverageAtom',
  'perpsLayoutStateAtom',
  'perpsTradingPreferencesAtom',
  'perpsTradingViewChartSettingsPersistAtom',
  'perpsTradingViewIndicatorSettingsPersistAtom',
  'perpsTradingViewMultiChartPersistAtom',
  'perpsUnifoldActiveRecipientAtom',
  'perpsUnifoldDepositTrackingAtom',
  'perpsUserConfigPersistAtom',
  'primeCloudSyncPersistAtom',
  'primeGiftClaimSourcePersistAtom',
  'primeGiftEligibilityPersistAtom',
  'primeMasterPasswordPersistAtom',
  'primePersistAtom',
  'receivePreferencesPersistAtom',
  'settingsFiatPaySiteWhitelistPersistAtom',
  'settingsPersistAtom',
  'settingsTronRentalPersistAtom',
  'settingsValuePersistAtom',
  'spotActiveAssetAtom',
  'spotTokenFavoritesPersistAtom',
  'spotTokenSelectorConfigPersistAtom',
  'spotlightPersistAtom',
  'swapStockIssuerPreferencePersistAtom',
  'swapTradingViewChartSettingsPersistAtom',
  'swapTradingViewIndicatorSettingsPersistAtom',
  'termsConsentPersistAtom',
  'tokenSelectorFilterPersistAtom',
  'tradingModeAtom',
  'translateSettingsPersistAtom',
  'v4migrationPersistAtom',
]);

function getStaticPropertyKey(prop) {
  if (!prop || prop.computed) return null;
  if (prop.key && prop.key.type === 'Identifier') return prop.key.name;
  if (
    prop.key &&
    prop.key.type === 'Literal' &&
    typeof prop.key.value === 'string'
  ) {
    return prop.key.value;
  }
  return null;
}

function getStaticStringValue(node) {
  if (!node) return null;
  if (node.type === 'Literal' && typeof node.value === 'string') {
    return node.value;
  }
  if (
    node.type === 'TemplateLiteral' &&
    node.expressions.length === 0 &&
    node.quasis.length === 1
  ) {
    return node.quasis[0].value.cooked;
  }
  return null;
}

function isSimpleDbEntityBase(superClass) {
  if (!superClass) return false;
  if (superClass.type === 'Identifier') {
    return superClass.name === 'SimpleDbEntityBase';
  }
  if (
    superClass.type === 'MemberExpression' &&
    !superClass.computed &&
    superClass.property &&
    superClass.property.type === 'Identifier'
  ) {
    return superClass.property.name === 'SimpleDbEntityBase';
  }
  return false;
}

const noNewSimpleDbEntity = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Freeze SimpleDbEntityBase subclasses (onekey-app-storage-v1) so the shared MMKV store can only shrink, never grow.',
    },
    schema: [],
  },
  create(context) {
    function checkClass(node) {
      if (node.abstract || !isSimpleDbEntityBase(node.superClass)) return;

      const bodyItems = (node.body && node.body.body) || [];
      const entityNameProp = bodyItems.find(
        (member) =>
          member.type === 'PropertyDefinition' &&
          getStaticPropertyKey(member) === 'entityName',
      );
      const entityName = entityNameProp
        ? getStaticStringValue(entityNameProp.value)
        : null;

      if (entityName && FROZEN_SIMPLE_DB_ENTITY_NAMES.has(entityName)) {
        return;
      }

      const label = entityName ? `"${entityName}"` : '<dynamic>';
      context.report({
        node: entityNameProp || node,
        message: `Shared MMKV store "onekey-app-storage-v1" is frozen (shrink-only): do not add new SimpleDbEntityBase subclass ${label}. ${SHARED_MMKV_STORAGE_GUIDANCE}`,
      });
    }

    return {
      ClassDeclaration: checkClass,
      ClassExpression: checkClass,
    };
  },
};

function isGlobalAtomCallee(callee) {
  if (!callee) return false;
  if (callee.type === 'Identifier') {
    return callee.name === 'globalAtom';
  }
  if (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.property &&
    callee.property.type === 'Identifier'
  ) {
    return callee.property.name === 'globalAtom';
  }
  return false;
}

function extractAtomName(nameNode) {
  if (!nameNode) return null;
  const staticStr = getStaticStringValue(nameNode);
  if (staticStr) return staticStr;
  if (
    nameNode.type === 'MemberExpression' &&
    !nameNode.computed &&
    nameNode.object &&
    nameNode.object.type === 'Identifier' &&
    nameNode.object.name === 'EAtomNames' &&
    nameNode.property &&
    nameNode.property.type === 'Identifier'
  ) {
    return nameNode.property.name;
  }
  return null;
}

const noNewPersistedJotaiAtom = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Freeze persisted globalAtom declarations (onekey-jotai-states) so the shared MMKV store can only shrink, never grow.',
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        if (!isGlobalAtomCallee(node.callee)) return;
        const firstArg = node.arguments && node.arguments[0];
        if (!firstArg || firstArg.type !== 'ObjectExpression') return;

        const persistProp = firstArg.properties.find(
          (prop) =>
            prop.type === 'Property' &&
            getStaticPropertyKey(prop) === 'persist',
        );
        if (!persistProp) return;

        const persistVal = persistProp.value;
        if (
          (persistVal.type === 'Literal' && persistVal.value === false) ||
          (persistVal.type === 'Identifier' && persistVal.name === 'undefined')
        ) {
          return;
        }

        const nameProp = firstArg.properties.find(
          (prop) =>
            prop.type === 'Property' && getStaticPropertyKey(prop) === 'name',
        );
        const atomName = nameProp ? extractAtomName(nameProp.value) : null;

        if (atomName && FROZEN_PERSISTED_JOTAI_ATOM_NAMES.has(atomName)) {
          return;
        }

        const label = atomName ? `"${atomName}"` : '<dynamic>';
        context.report({
          node: persistProp,
          message: `Shared MMKV store "onekey-jotai-states" is frozen (shrink-only): do not add new persisted globalAtom ${label}. ${SHARED_MMKV_STORAGE_GUIDANCE}`,
        });
      },
    };
  },
};

function getMemberName(node) {
  return node.computed
    ? getStaticStringValue(node.property)
    : node.property.name;
}

const noDirectAppUpdateAtomWrite = {
  meta: {
    type: 'problem',
    schema: [],
  },
  create(context) {
    const atomName = 'appUpdatePersistAtom';
    const atomNames = new Set([atomName]);
    return {
      Program(node) {
        for (const statement of node.body) {
          if (statement.type === 'ImportDeclaration') {
            for (const specifier of statement.specifiers) {
              if (
                specifier.type === 'ImportSpecifier' &&
                specifier.imported.name === atomName
              ) {
                atomNames.add(specifier.local.name);
              }
            }
          }
        }
      },
      CallExpression({ callee }) {
        if (
          callee.type !== 'MemberExpression' ||
          getMemberName(callee) !== 'set'
        ) {
          return;
        }
        const { object } = callee;
        if (
          (object.type === 'Identifier' && atomNames.has(object.name)) ||
          (object.type === 'MemberExpression' &&
            getMemberName(object) === atomName)
        ) {
          context.report({
            node: callee,
            message:
              'Write appUpdatePersistAtom through the BG appUpdateStorage adapter.',
          });
        }
      },
    };
  },
};

// What a notice says is not pressed: its action is. Something pressable in its
// content would be a second action, and in a notice that is pressed as a whole
// it would sit inside another pressable.
const PRESS_PROPS = new Set([
  'onPress',
  'onPressIn',
  'onLongPress',
  'onClick',
  'href',
]);
const NOTICE_CONTENT_PROPS = new Set(['descriptionComponent', 'renderTitle']);
// Alert is the name Notice had before, still exported for a release.
const NOTICE_NAMES = new Set(['Notice', 'Alert']);

function isNoticeContent(node) {
  return (
    node.type === 'JSXAttribute' &&
    node.name &&
    NOTICE_CONTENT_PROPS.has(node.name.name) &&
    node.parent &&
    node.parent.type === 'JSXOpeningElement' &&
    node.parent.name &&
    NOTICE_NAMES.has(node.parent.name.name)
  );
}

const noticeContentNoPress = {
  meta: {
    type: 'problem',
    docs: {
      description:
        "Disallow pressable elements in a Notice's content; give the Notice an action instead",
    },
    schema: [],
  },
  create(context) {
    return {
      JSXAttribute(node) {
        if (!node.name || !PRESS_PROPS.has(node.name.name)) return;
        for (let parent = node.parent; parent; parent = parent.parent) {
          if (isNoticeContent(parent)) {
            context.report({
              node,
              message:
                "Nothing in a Notice's content can be pressed. Give the Notice an action instead.",
            });
            return;
          }
        }
      },
    };
  },
};

// The names Notice and its types had before they were renamed.
const RENAMED_NOTICE_EXPORTS = new Map([
  ['Alert', 'Notice'],
  ['AlertGroup', 'NoticeGroup'],
  ['IAlertProps', 'INoticeProps'],
  ['IAlertType', 'INoticeType'],
  ['IAlertTypeProps', 'INoticeTypeProps'],
  ['IAlertLayoutProps', 'INoticeLayoutProps'],
]);

const noRenamedNoticeImport = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Disallow the Alert names from @onekeyhq/components; use the Notice ones that replaced them',
    },
    schema: [],
  },
  create(context) {
    return {
      ImportDeclaration(node) {
        if (node.source.value !== '@onekeyhq/components') return;
        for (const specifier of node.specifiers) {
          const name =
            specifier.type === 'ImportSpecifier'
              ? specifier.imported.name
              : undefined;
          const next = name && RENAMED_NOTICE_EXPORTS.get(name);
          if (next) {
            context.report({
              node: specifier,
              message: `${name} was renamed to ${next}.`,
            });
          }
        }
      },
    };
  },
};

const plugin = {
  meta: { name: 'onekey' },
  rules: {
    'notice-content-no-press': noticeContentNoPress,
    'no-renamed-notice-import': noRenamedNoticeImport,
    'no-unsafe-android-fabric-flattening': noUnsafeAndroidFabricFlattening,
    'review-android-fabric-opacity': reviewAndroidFabricOpacity,
    'no-direct-runtime-require': noDirectRuntimeRequire,
    'no-raw-error': noRawError,
    'no-default-react-import': noDefaultReactImport,
    'require-testid': requireTestid,
    'no-app-locale-main-thread': noAppLocaleMainThread,
    'no-non-worklet-call-in-worklet': noNonWorkletCallInWorklet,
    'no-deprecated-buffer-constructor': noDeprecatedBufferConstructor,
    'no-new-simple-db-entity': noNewSimpleDbEntity,
    'no-new-persisted-jotai-atom': noNewPersistedJotaiAtom,
    'no-direct-app-update-atom-write': noDirectAppUpdateAtomWrite,
  },
};

module.exports = plugin;
