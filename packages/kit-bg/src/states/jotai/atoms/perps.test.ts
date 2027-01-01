import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EHyperLiquidAbstractionMode } from '@onekeyhq/shared/types/hyperliquid';
import { createTradingViewNativeIndicatorSettings } from '@onekeyhq/shared/types/tradingViewNative';

import { EAtomNames, atomsConfig } from '../atomNames';
import { initializePreferences } from '../initializePreferences';
import { buildJotaiStorageKey } from '../jotaiStorage';
import { jotaiDefaultStore } from '../utils/jotaiDefaultStore';

import { hyperLiquidAgentPasswordStatusAtom } from './passwordLock';
import * as perpsAtoms from './perps';
import {
  type IPerpsAccountDisplaySnapshotAtom,
  type IPerpsAccountDisplaySnapshotEntry,
  type ITradingMode,
  getPerpsAccountDisplaySnapshotEntry,
  getPerpsSpotDustingNextState,
  perpsAbstractionModeAtom,
  perpsAccountDisplayReadyAtom,
  perpsAccountLoadingInfoAtom,
  perpsActiveAccountAtom,
  perpsActiveAccountEnableTradingModeAtom,
  perpsActiveAccountMmrAtom,
  perpsActiveAccountStatusAtom,
  perpsActiveAccountStatusInfoAtom,
  perpsActiveAccountSummaryAtom,
  perpsActiveAssetAtom,
  perpsActiveAssetAvailableToTradeAtom,
  perpsActiveAssetDataAtom,
  perpsComputedAccountValueAtom,
  perpsCustomSettingsAtom,
  perpsScopedActiveAssetDataAtom,
  perpsShouldShowEnableTradingButtonAtom,
  perpsSpotBalancesAtom,
  perpsTradingViewIndicatorSettingsPersistAtom,
  tradingModeAtom,
} from './perps';

import type { IAtomNameKeys } from '../atomNames';
import type { IJotaiAtomPro } from '../types';

const now = 1_000_000;

describe('perpsTradingViewIndicatorSettingsPersistAtom', () => {
  const atom = perpsTradingViewIndicatorSettingsPersistAtom.atom();
  const initialSettings = jotaiDefaultStore.get(atom);

  afterEach(() => {
    jotaiDefaultStore.set(atom, initialSettings);
  });

  it('enables only volume when there are no saved indicator settings', () => {
    const settings = jotaiDefaultStore.get(atom);

    expect(
      [...settings.mainIndicators, ...settings.subIndicators]
        .filter((indicator) => indicator.active)
        .map((indicator) => indicator.id),
    ).toEqual(['VOL']);
  });

  it('preserves a saved empty indicator selection', () => {
    jotaiDefaultStore.set(atom, createTradingViewNativeIndicatorSettings());

    expect(jotaiDefaultStore.get(atom).subIndicators).toEqual([]);
  });

  it('keeps volume disabled after the user turns it off', () => {
    jotaiDefaultStore.set(atom, {
      ...createTradingViewNativeIndicatorSettings(),
      subIndicators: [
        {
          active: false,
          id: 'VOL',
          lines: {},
          parameters: {},
          transparency: 50,
        },
      ],
    });

    expect(jotaiDefaultStore.get(atom).subIndicators).toEqual([
      expect.objectContaining({ active: false, id: 'VOL' }),
    ]);
  });
});

describe('recall atom initialization', () => {
  it.each([EAtomNames.perpsRecallProgressAtom])(
    'exports %s for the startup atom registry',
    (name) => {
      expect(perpsAtoms).toHaveProperty(name);
      expect(perpsAtoms).toHaveProperty([name, 'name'], name);
    },
  );
});

describe('tradingModeAtom', () => {
  it('persists the selected trading mode across app restarts', () => {
    expect(
      (tradingModeAtom.atom() as unknown as IJotaiAtomPro<ITradingMode>)
        .persist,
    ).toBe(true);
  });

  // The persisted write path runs `merge({}, initialValue, nextValue)` unless a
  // config opts out. lodash spreads a string into a character-indexed object, so
  // without this the stored mode reads back as {0:'s',1:'p',...} and every
  // `=== 'spot'` check silently fails.
  it('opts out of initial-value merging because the value is a bare string', () => {
    expect(atomsConfig[EAtomNames.tradingModeAtom]?.mergeInitialValue).toBe(
      false,
    );
  });
});

describe('perpsCustomSettingsAtom', () => {
  it('tags fresh and upgraded defaults without rewriting existing choices', () => {
    const native = jest.replaceProperty(platformEnv, 'isNative', true);
    try {
      const key = buildJotaiStorageKey(EAtomNames.perpsCustomSettingsAtom);
      const storage = new Map<string, unknown>();
      initializePreferences(storage);
      expect(storage.get(key)).toEqual({
        mobileTradingMode: 'simple',
        mobileTradingModeOrigin: 'freshDefault',
      });
      storage.set(key, { skipOrderConfirm: true });
      initializePreferences(storage);
      expect(storage.get(key)).toEqual({
        skipOrderConfirm: true,
        mobileTradingModeOrigin: 'upgradeDefault',
      });
      const saved = { mobileTradingMode: 'pro' };
      storage.set(key, saved);
      initializePreferences(storage);
      expect(storage.get(key)).toBe(saved);
      storage.clear();
      storage.set(buildJotaiStorageKey(EAtomNames.settingsPersistAtom), {});
      initializePreferences(storage);
      expect(storage.get(key)).toEqual({
        mobileTradingModeOrigin: 'upgradeDefault',
      });
      storage.clear();
      initializePreferences(storage, true);
      expect(storage.get(key)).toEqual({
        mobileTradingModeOrigin: 'upgradeDefault',
      });
      storage.clear();
      native.replaceValue(false);
      initializePreferences(storage);
      expect(storage.has(key)).toBe(false);
    } finally {
      native.restore();
    }
  });

  it('persists Arbitrum as the initial USDC withdrawal destination', () => {
    const atom = perpsCustomSettingsAtom.atom() as unknown as IJotaiAtomPro<{
      lastUsdcWithdrawDestinationId: string;
    }>;

    expect(atom.persist).toBe(true);
    expect(atom.initialValue.lastUsdcWithdrawDestinationId).toBe('arbitrum');
  });
});

// Any persisted atom holding a primitive hits the same lodash-merge trap, so the
// opt-out is asserted for the whole class rather than one atom at a time.
describe('persisted primitive atoms', () => {
  it('never merge the initial value into the stored value', () => {
    const primitiveAtoms: IAtomNameKeys[] = [EAtomNames.tradingModeAtom];
    for (const name of primitiveAtoms) {
      expect(atomsConfig[name]?.mergeInitialValue).toBe(false);
    }
  });
});

function buildEntry({
  accountAddress,
  accountId = 'account-1',
  indexedAccountId = 'indexed-1',
  deriveType = 'default',
  updatedAt = now,
}: {
  accountAddress: `0x${string}`;
  accountId?: string | null;
  indexedAccountId?: string | null;
  deriveType?: IPerpsAccountDisplaySnapshotEntry['account']['deriveType'];
  updatedAt?: number;
}): IPerpsAccountDisplaySnapshotEntry {
  return {
    account: {
      accountAddress,
      accountId,
      indexedAccountId,
      deriveType,
    },
    accountValue: `${accountAddress}-value`,
    withdrawable: '100',
    activeAsset: {
      coin: 'BTC',
      leverage: {
        type: 'cross',
        value: 25,
      },
      updatedAt,
    },
    availableToTrade: {
      coin: 'BTC',
      value: '10',
      updatedAt,
    },
    updatedAt,
  };
}

describe('getPerpsAccountDisplaySnapshotEntry', () => {
  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(now);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('does not fall back to the latest account snapshot without an account match', () => {
    const snapshot: IPerpsAccountDisplaySnapshotAtom = {
      entries: {
        '0xabc': buildEntry({ accountAddress: '0xabc' }),
      },
    };

    expect(
      getPerpsAccountDisplaySnapshotEntry({
        snapshot,
      }),
    ).toBeUndefined();
  });

  it('does not match the same indexed account with a different derive type', () => {
    const snapshot: IPerpsAccountDisplaySnapshotAtom = {
      entries: {
        '0xabc': buildEntry({
          accountAddress: '0xabc',
          indexedAccountId: 'indexed-1',
          deriveType: 'ledgerLive',
        }),
      },
    };

    expect(
      getPerpsAccountDisplaySnapshotEntry({
        snapshot,
        indexedAccountId: 'indexed-1',
        deriveType: 'default',
      }),
    ).toBeUndefined();
  });

  it('does not match the same derive type with a different indexed account', () => {
    const snapshot: IPerpsAccountDisplaySnapshotAtom = {
      entries: {
        '0xabc': buildEntry({
          accountAddress: '0xabc',
          indexedAccountId: 'indexed-1',
          deriveType: 'default',
        }),
      },
    };

    expect(
      getPerpsAccountDisplaySnapshotEntry({
        snapshot,
        indexedAccountId: 'indexed-2',
        deriveType: 'default',
      }),
    ).toBeUndefined();
  });

  it('does not return expired entries', () => {
    const snapshot: IPerpsAccountDisplaySnapshotAtom = {
      entries: {
        '0xabc': buildEntry({
          accountAddress: '0xabc',
          updatedAt: now - 101,
        }),
      },
    };

    expect(
      getPerpsAccountDisplaySnapshotEntry({
        snapshot,
        accountAddress: '0xabc',
        maxAgeMs: 100,
      }),
    ).toBeUndefined();
  });

  it('uses the address entry as the fast path when account metadata matches', () => {
    const entry = buildEntry({
      accountAddress: '0xabc',
      indexedAccountId: 'indexed-1',
    });
    const snapshot: IPerpsAccountDisplaySnapshotAtom = {
      entries: {
        '0xabc': entry,
        '0xdef': buildEntry({
          accountAddress: '0xdef',
          indexedAccountId: 'indexed-2',
          updatedAt: now + 1,
        }),
      },
    };

    expect(
      getPerpsAccountDisplaySnapshotEntry({
        snapshot,
        accountAddress: '0xABC',
        indexedAccountId: 'indexed-1',
        deriveType: 'default',
      }),
    ).toBe(entry);
  });

  it('requires an address match before reusing a connected wallet snapshot', () => {
    const accountId = 'external--60--injected--wallet';
    const entry = buildEntry({
      accountAddress: '0xabc',
      accountId,
      indexedAccountId: null,
    });
    const snapshot = { entries: { '0xabc': entry } };
    const lookup = (accountAddress?: string) =>
      getPerpsAccountDisplaySnapshotEntry({
        snapshot,
        accountId,
        accountAddress,
      });

    expect(lookup('0xABC')).toBe(entry);
    expect(lookup('0xdef')).toBeUndefined();
    expect(lookup()).toBeUndefined();
  });

  it('falls back to the newest matching account entry', () => {
    const oldEntry = buildEntry({
      accountAddress: '0xabc',
      accountId: 'account-1',
      updatedAt: now - 50,
    });
    const latestEntry = buildEntry({
      accountAddress: '0xdef',
      accountId: 'account-1',
      updatedAt: now,
    });
    const snapshot: IPerpsAccountDisplaySnapshotAtom = {
      entries: {
        '0xabc': oldEntry,
        '0xdef': latestEntry,
      },
    };

    expect(
      getPerpsAccountDisplaySnapshotEntry({
        snapshot,
        accountId: 'account-1',
        deriveType: 'default',
      }),
    ).toBe(latestEntry);
  });
});

describe('getPerpsSpotDustingNextState', () => {
  it('keeps a confirmed local mutation during the live reconcile grace window', () => {
    const localState = getPerpsSpotDustingNextState({
      prev: undefined,
      accountAddress: '0xabc',
      optOut: true,
      source: 'local',
      updatedAt: now,
      liveReconcileGraceMs: 100,
    });

    expect(
      getPerpsSpotDustingNextState({
        prev: localState,
        accountAddress: '0xabc',
        optOut: false,
        source: 'live',
        updatedAt: now + 50,
        liveReconcileGraceMs: 100,
      }),
    ).toBe(localState);
  });

  it('accepts live confirmation and clears the local mutation', () => {
    const localState = getPerpsSpotDustingNextState({
      prev: undefined,
      accountAddress: '0xabc',
      optOut: true,
      source: 'local',
      updatedAt: now,
      liveReconcileGraceMs: 100,
    });

    expect(
      getPerpsSpotDustingNextState({
        prev: localState,
        accountAddress: '0xabc',
        optOut: true,
        source: 'live',
        updatedAt: now + 50,
        liveReconcileGraceMs: 100,
      }),
    ).toEqual({
      accountAddress: '0xabc',
      optOut: true,
      source: 'live',
      updatedAt: now + 50,
      localMutation: undefined,
    });
  });

  it('accepts contradictory live data after the grace window', () => {
    const localState = getPerpsSpotDustingNextState({
      prev: undefined,
      accountAddress: '0xabc',
      optOut: true,
      source: 'local',
      updatedAt: now,
      liveReconcileGraceMs: 100,
    });

    expect(
      getPerpsSpotDustingNextState({
        prev: localState,
        accountAddress: '0xabc',
        optOut: false,
        source: 'live',
        updatedAt: now + 100,
        liveReconcileGraceMs: 100,
      }),
    ).toEqual({
      accountAddress: '0xabc',
      optOut: false,
      source: 'live',
      updatedAt: now + 100,
      localMutation: undefined,
    });
  });
});

describe('perpsActiveAccountStatusAtom', () => {
  afterEach(() => {
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      accountId: null,
      indexedAccountId: null,
      deriveType: 'default',
      accountAddress: null,
    });
    jotaiDefaultStore.set(perpsActiveAccountStatusInfoAtom.atom(), undefined);
    jotaiDefaultStore.set(perpsAbstractionModeAtom.atom(), undefined);
  });

  it('ignores cached abstraction mode when deriving canTrade', () => {
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      accountId: 'account-1',
      indexedAccountId: 'indexed-1',
      deriveType: 'default',
      accountAddress: '0xabc',
    });
    jotaiDefaultStore.set(perpsActiveAccountStatusInfoAtom.atom(), {
      accountAddress: '0xabc',
      details: {
        activatedOk: true,
        agentOk: true,
        referralCodeOk: true,
        builderFeeOk: true,
        internalRebateBoundOk: true,
        abstractionOk: false,
      },
    });
    jotaiDefaultStore.set(perpsAbstractionModeAtom.atom(), {
      accountAddress: '0xabc',
      mode: EHyperLiquidAbstractionMode.UNIFIED_ACCOUNT,
      source: 'cache',
    });

    expect(jotaiDefaultStore.get(perpsActiveAccountStatusAtom.atom())).toEqual(
      expect.objectContaining({
        canTrade: false,
      }),
    );
  });

  it('uses live abstraction mode to update canTrade immediately', () => {
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      accountId: 'account-1',
      indexedAccountId: 'indexed-1',
      deriveType: 'default',
      accountAddress: '0xabc',
    });
    jotaiDefaultStore.set(perpsActiveAccountStatusInfoAtom.atom(), {
      accountAddress: '0xabc',
      details: {
        activatedOk: true,
        agentOk: true,
        referralCodeOk: true,
        builderFeeOk: true,
        internalRebateBoundOk: true,
        abstractionOk: false,
      },
    });
    jotaiDefaultStore.set(perpsAbstractionModeAtom.atom(), {
      accountAddress: '0xabc',
      mode: EHyperLiquidAbstractionMode.UNIFIED_ACCOUNT,
      source: 'live',
    });

    expect(jotaiDefaultStore.get(perpsActiveAccountStatusAtom.atom())).toEqual(
      expect.objectContaining({
        canTrade: true,
      }),
    );
  });
});

describe('perpsActiveAccountEnableTradingModeAtom', () => {
  beforeEach(() => {
    jotaiDefaultStore.set(hyperLiquidAgentPasswordStatusAtom.atom(), {
      isPasswordSet: true,
      requiresPasswordSetupOrVerify: false,
    });
  });

  afterEach(() => {
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      accountId: null,
      indexedAccountId: null,
      deriveType: 'default',
      accountAddress: null,
    });
    jotaiDefaultStore.set(perpsAccountLoadingInfoAtom.atom(), {
      selectAccountLoading: false,
      enableTradingLoading: false,
      enableTradingTriggered: false,
      enableTradingStatusPending: false,
    });
  });

  it('lets software accounts auto-enable from the order panel', () => {
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      accountId: "hd-1--m/44'/60'/0'/0/0",
      indexedAccountId: 'hd-1--0',
      deriveType: 'default',
      accountAddress: '0xabc',
    });

    expect(
      jotaiDefaultStore.get(perpsActiveAccountEnableTradingModeAtom.atom()),
    ).toEqual({
      isSoftwareAccount: true,
      isHardwareAccount: false,
      canAutoEnableInOrderPanel: true,
      requiresEnableTradingDialogInOrderPanel: false,
      requiresExplicitEnableTrading: false,
    });
  });

  it('routes software accounts through the dialog when agent password verification is required', () => {
    jotaiDefaultStore.set(hyperLiquidAgentPasswordStatusAtom.atom(), {
      isPasswordSet: true,
      requiresPasswordSetupOrVerify: true,
    });
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      accountId: "hd-1--m/44'/60'/0'/0/0",
      indexedAccountId: 'hd-1--0',
      deriveType: 'default',
      accountAddress: '0xabc',
    });

    expect(
      jotaiDefaultStore.get(perpsActiveAccountEnableTradingModeAtom.atom()),
    ).toEqual({
      isSoftwareAccount: true,
      isHardwareAccount: false,
      canAutoEnableInOrderPanel: false,
      requiresEnableTradingDialogInOrderPanel: true,
      requiresExplicitEnableTrading: true,
    });
  });

  it('keeps software order-panel auto-enable available while account loading settles', () => {
    jotaiDefaultStore.set(perpsAccountLoadingInfoAtom.atom(), {
      selectAccountLoading: true,
      enableTradingLoading: false,
      enableTradingTriggered: false,
      enableTradingStatusPending: false,
    });
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      accountId: "hd-1--m/44'/60'/0'/0/0",
      indexedAccountId: 'hd-1--0',
      deriveType: 'default',
      accountAddress: '0xabc',
    });

    expect(
      jotaiDefaultStore.get(perpsActiveAccountEnableTradingModeAtom.atom()),
    ).toEqual({
      isSoftwareAccount: true,
      isHardwareAccount: false,
      canAutoEnableInOrderPanel: true,
      requiresEnableTradingDialogInOrderPanel: false,
      requiresExplicitEnableTrading: false,
    });
  });

  it('routes hardware accounts through the order-panel enable dialog', () => {
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      accountId: "hw-1--m/44'/60'/0'/0/0",
      indexedAccountId: 'hw-1--0',
      deriveType: 'default',
      accountAddress: '0xabc',
    });

    expect(
      jotaiDefaultStore.get(perpsActiveAccountEnableTradingModeAtom.atom()),
    ).toEqual({
      isSoftwareAccount: false,
      isHardwareAccount: true,
      canAutoEnableInOrderPanel: false,
      requiresEnableTradingDialogInOrderPanel: true,
      requiresExplicitEnableTrading: true,
    });
  });

  it('routes external accounts through the order-panel enable dialog path', () => {
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      accountId: 'external--60--injected--wallet',
      indexedAccountId: null,
      deriveType: 'default',
      accountAddress: '0xabc',
    });

    expect(
      jotaiDefaultStore.get(perpsActiveAccountEnableTradingModeAtom.atom()),
    ).toEqual({
      isSoftwareAccount: false,
      isHardwareAccount: false,
      canAutoEnableInOrderPanel: false,
      requiresEnableTradingDialogInOrderPanel: true,
      requiresExplicitEnableTrading: true,
    });
  });
});

describe('perpsShouldShowEnableTradingButtonAtom', () => {
  afterEach(() => {
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      accountId: null,
      indexedAccountId: null,
      deriveType: 'default',
      accountAddress: null,
    });
    jotaiDefaultStore.set(perpsActiveAccountStatusInfoAtom.atom(), undefined);
    jotaiDefaultStore.set(perpsAccountLoadingInfoAtom.atom(), {
      selectAccountLoading: false,
      enableTradingLoading: false,
      enableTradingTriggered: false,
      enableTradingStatusPending: false,
    });
    jotaiDefaultStore.set(perpsAbstractionModeAtom.atom(), undefined);
  });

  it('does not reserve the explicit CTA layout for software order-panel auto-enable', () => {
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      accountId: "hd-1--m/44'/60'/0'/0/0",
      indexedAccountId: 'hd-1--0',
      deriveType: 'default',
      accountAddress: '0xabc',
    });
    jotaiDefaultStore.set(perpsActiveAccountStatusInfoAtom.atom(), {
      accountAddress: '0xabc',
      details: {
        activatedOk: true,
        agentOk: false,
        referralCodeOk: true,
        builderFeeOk: false,
        internalRebateBoundOk: false,
        abstractionOk: false,
      },
    });

    expect(
      jotaiDefaultStore.get(perpsShouldShowEnableTradingButtonAtom.atom()),
    ).toBe(false);
  });

  it('does not reserve the explicit CTA layout while software live status is pending', () => {
    jotaiDefaultStore.set(perpsAccountLoadingInfoAtom.atom(), {
      selectAccountLoading: true,
      enableTradingLoading: false,
      enableTradingTriggered: false,
      enableTradingStatusPending: false,
    });
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      accountId: "hd-1--m/44'/60'/0'/0/0",
      indexedAccountId: 'hd-1--0',
      deriveType: 'default',
      accountAddress: '0xabc',
    });

    expect(
      jotaiDefaultStore.get(perpsShouldShowEnableTradingButtonAtom.atom()),
    ).toBe(false);
  });

  it('does not reserve the explicit CTA layout for hardware order-panel dialog enable', () => {
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      accountId: "hw-1--m/44'/60'/0'/0/0",
      indexedAccountId: 'hw-1--0',
      deriveType: 'default',
      accountAddress: '0xabc',
    });
    jotaiDefaultStore.set(perpsActiveAccountStatusInfoAtom.atom(), {
      accountAddress: '0xabc',
      details: {
        activatedOk: true,
        agentOk: false,
        referralCodeOk: true,
        builderFeeOk: false,
        internalRebateBoundOk: false,
        abstractionOk: false,
      },
    });

    expect(
      jotaiDefaultStore.get(perpsShouldShowEnableTradingButtonAtom.atom()),
    ).toBe(false);
  });

  it('does not reserve the explicit CTA layout for external dialog-enable accounts', () => {
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      accountId: 'external--60--injected--wallet',
      indexedAccountId: null,
      deriveType: 'default',
      accountAddress: '0xabc',
    });
    jotaiDefaultStore.set(perpsActiveAccountStatusInfoAtom.atom(), {
      accountAddress: '0xabc',
      details: {
        activatedOk: true,
        agentOk: false,
        referralCodeOk: true,
        builderFeeOk: false,
        internalRebateBoundOk: false,
        abstractionOk: false,
      },
    });

    expect(
      jotaiDefaultStore.get(perpsShouldShowEnableTradingButtonAtom.atom()),
    ).toBe(false);
  });

  it('hides the explicit enable-trading CTA after the account can trade', () => {
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      accountId: "hd-1--m/44'/60'/0'/0/0",
      indexedAccountId: 'hd-1--0',
      deriveType: 'default',
      accountAddress: '0xabc',
    });
    jotaiDefaultStore.set(perpsActiveAccountStatusInfoAtom.atom(), {
      accountAddress: '0xabc',
      details: {
        activatedOk: true,
        agentOk: true,
        referralCodeOk: true,
        builderFeeOk: true,
        internalRebateBoundOk: true,
        abstractionOk: true,
      },
    });

    expect(
      jotaiDefaultStore.get(perpsShouldShowEnableTradingButtonAtom.atom()),
    ).toBe(false);
  });
});

describe('perpsComputedAccountValueAtom withdrawable', () => {
  const ADDR = '0xabc';

  function seedAtoms(mode: EHyperLiquidAbstractionMode) {
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      accountId: 'account-1',
      indexedAccountId: 'indexed-1',
      deriveType: 'default',
      accountAddress: ADDR,
    });
    jotaiDefaultStore.set(perpsAbstractionModeAtom.atom(), {
      accountAddress: ADDR,
      mode,
      source: 'live',
    });
    const summary = {
      accountAddress: ADDR,
      accountValue: '900',
      totalMarginUsed: undefined,
      crossAccountValue: '900',
      crossMaintenanceMarginUsed: undefined,
      isolatedMarginUsed: undefined,
      totalNtlPos: undefined,
      totalRawUsd: undefined,
      // Per-dex perp withdrawable (not meaningful in unified/PM); set != USDC
      // available below to prove the computed value never reads it.
      withdrawable: '500',
      totalUnrealizedPnl: undefined,
    } as const;
    jotaiDefaultStore.set(perpsActiveAccountSummaryAtom.atom(), summary);
    jotaiDefaultStore.set(perpsSpotBalancesAtom.atom(), {
      accountAddress: ADDR,
      spotTotalUsd: '1000',
      balances: [
        { coin: 'USDC', token: 0, total: '200', hold: '50', entryNtl: '0' },
        { coin: 'HYPE', token: 1, total: '20', hold: '0', entryNtl: '0' },
      ],
    });
    return summary;
  }

  afterEach(() => {
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      accountId: null,
      indexedAccountId: null,
      deriveType: 'default',
      accountAddress: null,
    });
    jotaiDefaultStore.set(perpsAbstractionModeAtom.atom(), undefined);
    jotaiDefaultStore.set(perpsActiveAccountSummaryAtom.atom(), undefined);
    jotaiDefaultStore.set(perpsActiveAccountStatusInfoAtom.atom(), undefined);
    jotaiDefaultStore.set(perpsSpotBalancesAtom.atom(), undefined);
  });

  it('not activated account: returns zero and does not keep account value loading', () => {
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      accountId: 'account-1',
      indexedAccountId: 'indexed-1',
      deriveType: 'default',
      accountAddress: ADDR,
    });
    jotaiDefaultStore.set(perpsActiveAccountStatusInfoAtom.atom(), {
      accountAddress: ADDR,
      details: {
        activatedOk: false,
        agentOk: false,
        referralCodeOk: false,
        builderFeeOk: false,
        internalRebateBoundOk: false,
        abstractionOk: false,
      },
    });

    expect(jotaiDefaultStore.get(perpsComputedAccountValueAtom.atom())).toEqual(
      {
        accountValue: '0',
        withdrawable: '0',
        availableUsdc: '0',
        isLoading: false,
      },
    );
    seedAtoms(EHyperLiquidAbstractionMode.DISABLED);
    expect(
      jotaiDefaultStore.get(perpsComputedAccountValueAtom.atom())
        .mainDexWithdrawable,
    ).toBe('0');
  });

  it('activation unknown (check pending/failed): keeps loading instead of confirmed zero', () => {
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      accountId: 'account-1',
      indexedAccountId: 'indexed-1',
      deriveType: 'default',
      accountAddress: ADDR,
    });
    jotaiDefaultStore.set(perpsActiveAccountStatusInfoAtom.atom(), {
      accountAddress: ADDR,
      details: {
        activatedOk: undefined,
        agentOk: false,
        referralCodeOk: false,
        builderFeeOk: false,
        internalRebateBoundOk: false,
        abstractionOk: false,
      },
    });

    expect(jotaiDefaultStore.get(perpsComputedAccountValueAtom.atom())).toEqual(
      {
        accountValue: undefined,
        withdrawable: undefined,
        availableUsdc: undefined,
        isLoading: true,
      },
    );
  });

  it.each([
    EHyperLiquidAbstractionMode.DISABLED,
    EHyperLiquidAbstractionMode.DEX_ABSTRACTION,
  ])('waits for both sides of the same %s account total', (mode) => {
    const summary = seedAtoms(mode);
    const perp = { ...summary, accountValue: '100', usdcWithdrawable: '88' };
    const spot = {
      accountAddress: summary.accountAddress,
      spotTotalUsd: '12',
      balances: [],
    };
    const expectBalance = (
      total: string | undefined,
      available: string | undefined,
    ) => {
      expect(
        jotaiDefaultStore.get(perpsComputedAccountValueAtom.atom()),
      ).toMatchObject({
        accountValue: total,
        availableUsdc: available,
        isLoading: total === undefined,
      });
    };
    jotaiDefaultStore.set(perpsActiveAccountSummaryAtom.atom(), undefined);
    jotaiDefaultStore.set(perpsSpotBalancesAtom.atom(), spot);
    expectBalance(undefined, undefined);
    jotaiDefaultStore.set(perpsActiveAccountSummaryAtom.atom(), {
      ...perp,
      accountAddress: '0xdef',
    });
    expectBalance(undefined, undefined);
    jotaiDefaultStore.set(perpsActiveAccountSummaryAtom.atom(), perp);
    expectBalance('112', '88');
    jotaiDefaultStore.set(perpsSpotBalancesAtom.atom(), undefined);
    expectBalance(undefined, '88');

    const account = jotaiDefaultStore.get(perpsActiveAccountAtom.atom());
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      ...account,
      accountAddress: '0xdef',
    });
    jotaiDefaultStore.set(perpsAbstractionModeAtom.atom(), {
      accountAddress: '0xdef',
      mode,
      source: 'live',
    });
    jotaiDefaultStore.set(perpsSpotBalancesAtom.atom(), spot);
    expectBalance(undefined, undefined);
    const nextPerp = {
      ...perp,
      accountAddress: '0xdef' as const,
      accountValue: '70',
      usdcWithdrawable: '55',
    };
    jotaiDefaultStore.set(perpsActiveAccountSummaryAtom.atom(), nextPerp);
    expectBalance(undefined, '55');
    const nextSpot = {
      ...spot,
      accountAddress: nextPerp.accountAddress,
      spotTotalUsd: '4',
    };
    jotaiDefaultStore.set(perpsSpotBalancesAtom.atom(), nextSpot);
    expectBalance('74', '55');

    jotaiDefaultStore.set(perpsSpotBalancesAtom.atom(), {
      ...nextSpot,
      spotTotalUsd: '0',
    });
    jotaiDefaultStore.set(perpsActiveAccountSummaryAtom.atom(), {
      ...nextPerp,
      accountValue: '0',
      usdcWithdrawable: '0',
    });
    expectBalance('0', '0');
  });

  it('unified account: withdrawable = USDC available (total - hold)', () => {
    seedAtoms(EHyperLiquidAbstractionMode.UNIFIED_ACCOUNT);
    jotaiDefaultStore.set(perpsActiveAccountSummaryAtom.atom(), undefined);
    expect(jotaiDefaultStore.get(perpsComputedAccountValueAtom.atom())).toEqual(
      {
        accountValue: '1000',
        accountHealthEquityUsd: '1000',
        hasOutcomeBalances: false,
        withdrawable: '150',
        availableUsdc: '150',
        isLoading: false,
      },
    );
  });

  it.each([
    [EHyperLiquidAbstractionMode.UNIFIED_ACCOUNT, '150'],
    [EHyperLiquidAbstractionMode.PORTFOLIO_MARGIN, '150'],
    [EHyperLiquidAbstractionMode.DISABLED, '500'],
    [EHyperLiquidAbstractionMode.DEX_ABSTRACTION, '500'],
  ] as const)(
    'excludes only outcome equity from health and preserves withdrawal in %s',
    (mode, withdrawable) => {
      seedAtoms(mode);
      const read = () =>
        jotaiDefaultStore.get(perpsComputedAccountValueAtom.atom());
      const before = read();
      const spot = jotaiDefaultStore.get(perpsSpotBalancesAtom.atom());
      jotaiDefaultStore.set(perpsSpotBalancesAtom.atom(), {
        accountAddress: ADDR,
        spotTotalUsd: '4000',
        spotTokenTotalUsd: '1000',
        balances: [
          ...(spot?.balances ?? []),
          { coin: '+1', total: '6000', hold: '0', entryNtl: '0' },
        ],
      });
      const after = read();
      expect(Number(after.accountValue) - Number(before.accountValue)).toBe(
        3000,
      );
      expect(before.hasOutcomeBalances).toBe(false);
      expect(after.hasOutcomeBalances).toBe(true);
      for (const value of [before, after]) {
        expect(value.accountHealthEquityUsd).toBe(before.accountValue);
        expect(value.withdrawable).toBe(withdrawable);
      }
    },
  );

  // PM uses the same spot-side USDC proxy as unified; the per-dex
  // summary.withdrawable (500) is not meaningful and must not be used.
  it('portfolio margin: withdrawable = spot-side USDC, NOT per-dex summary', () => {
    seedAtoms(EHyperLiquidAbstractionMode.PORTFOLIO_MARGIN);
    expect(jotaiDefaultStore.get(perpsComputedAccountValueAtom.atom())).toEqual(
      {
        accountValue: '1000',
        accountHealthEquityUsd: '1000',
        hasOutcomeBalances: false,
        withdrawable: '150',
        availableUsdc: '150',
        isLoading: false,
      },
    );
  });
});

describe('perpsActiveAccountMmrAtom', () => {
  const ADDR = '0xabc';

  function seedAtoms(params: {
    mode?: EHyperLiquidAbstractionMode;
    spotAddress?: `0x${string}`;
  }) {
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      accountId: 'account-1',
      indexedAccountId: 'indexed-1',
      deriveType: 'default',
      accountAddress: ADDR,
    });
    jotaiDefaultStore.set(
      perpsAbstractionModeAtom.atom(),
      params.mode
        ? { accountAddress: ADDR, mode: params.mode, source: 'live' }
        : undefined,
    );
    jotaiDefaultStore.set(perpsActiveAccountSummaryAtom.atom(), {
      accountAddress: ADDR,
      accountValue: '10.768008',
      totalMarginUsed: '10.46045',
      crossAccountValue: '10.768008',
      crossMaintenanceMarginUsed: '5.230225',
      isolatedMarginUsed: '0',
      totalNtlPos: undefined,
      totalRawUsd: undefined,
      withdrawable: undefined,
      totalUnrealizedPnl: undefined,
    });
    jotaiDefaultStore.set(perpsSpotBalancesAtom.atom(), {
      accountAddress: params.spotAddress ?? ADDR,
      spotTotalUsd: '550',
      balances: [
        {
          coin: 'USDC',
          token: 0,
          total: '513.85341389',
          hold: '10.46045',
          entryNtl: '0',
        },
      ],
    });
  }

  afterEach(() => {
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      accountId: null,
      indexedAccountId: null,
      deriveType: 'default',
      accountAddress: null,
    });
    jotaiDefaultStore.set(perpsAbstractionModeAtom.atom(), undefined);
    jotaiDefaultStore.set(perpsActiveAccountSummaryAtom.atom(), undefined);
    jotaiDefaultStore.set(perpsSpotBalancesAtom.atom(), undefined);
    jotaiDefaultStore.set(perpsActiveAccountStatusInfoAtom.atom(), undefined);
  });

  it('shows zero only after the selected account is confirmed inactive', () => {
    const account = {
      accountId: 'account-1',
      indexedAccountId: 'indexed-1',
      deriveType: 'default',
      accountAddress: ADDR,
    } as const;
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), account);
    const ratio = perpsActiveAccountMmrAtom.atom();
    expect(jotaiDefaultStore.get(ratio).status).toBe('loading');

    jotaiDefaultStore.set(perpsActiveAccountStatusInfoAtom.atom(), {
      accountAddress: ADDR,
      details: {
        activatedOk: false,
        agentOk: false,
        referralCodeOk: false,
        builderFeeOk: false,
        internalRebateBoundOk: false,
        abstractionOk: false,
      },
    });
    expect(jotaiDefaultStore.get(ratio)).toEqual({
      status: 'ready',
      mmr: '0',
      mmrPercent: '0.00',
    });

    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      ...account,
      accountAddress: '0xdef',
    });
    expect(jotaiDefaultStore.get(ratio).status).toBe('loading');
  });

  it('rates a unified account against its spot USDC, not the perp-side hold', () => {
    seedAtoms({ mode: EHyperLiquidAbstractionMode.UNIFIED_ACCOUNT });

    expect(
      jotaiDefaultStore.get(perpsActiveAccountMmrAtom.atom()),
    ).toMatchObject({ status: 'ready', mmrPercent: '1.02' });
  });

  it('stays loading while the account mode is unknown', () => {
    seedAtoms({});

    expect(jotaiDefaultStore.get(perpsActiveAccountMmrAtom.atom())).toEqual({
      status: 'loading',
      mmr: null,
      mmrPercent: null,
    });
  });

  it("does not rate against another account's spot balance", () => {
    seedAtoms({
      mode: EHyperLiquidAbstractionMode.UNIFIED_ACCOUNT,
      spotAddress: '0xother',
    });

    expect(
      jotaiDefaultStore.get(perpsActiveAccountMmrAtom.atom()),
    ).toMatchObject({ status: 'loading' });
  });

  it('is unavailable under portfolio margin', () => {
    seedAtoms({ mode: EHyperLiquidAbstractionMode.PORTFOLIO_MARGIN });

    expect(
      jotaiDefaultStore.get(perpsActiveAccountMmrAtom.atom()),
    ).toMatchObject({ status: 'unavailable', mmrPercent: null });
  });

  it('shows nothing without an active account', () => {
    expect(jotaiDefaultStore.get(perpsActiveAccountMmrAtom.atom())).toEqual({
      status: 'ready',
      mmr: null,
      mmrPercent: null,
    });
  });
});

describe('perpsAccountDisplayReadyAtom', () => {
  it('keeps the same object while the ready flags are unchanged', () => {
    jotaiDefaultStore.set(perpsActiveAccountAtom.atom(), {
      accountAddress: '0xabc',
      accountId: null,
      indexedAccountId: null,
      deriveType: 'default',
    });
    jotaiDefaultStore.set(perpsActiveAccountStatusInfoAtom.atom(), undefined);
    const first = jotaiDefaultStore.get(perpsAccountDisplayReadyAtom.atom());
    // A new summary push that leaves every flag as it was.
    jotaiDefaultStore.set(perpsActiveAccountSummaryAtom.atom(), {
      accountAddress: '0xother',
      accountValue: '1',
      totalMarginUsed: undefined,
      crossAccountValue: undefined,
      crossMaintenanceMarginUsed: undefined,
      isolatedMarginUsed: undefined,
      totalNtlPos: undefined,
      totalRawUsd: undefined,
      withdrawable: undefined,
      totalUnrealizedPnl: undefined,
    });
    expect(jotaiDefaultStore.get(perpsAccountDisplayReadyAtom.atom())).toBe(
      first,
    );

    jotaiDefaultStore.set(perpsActiveAccountStatusInfoAtom.atom(), {
      accountAddress: '0xabc',
      details: {
        activatedOk: true,
        agentOk: true,
        referralCodeOk: true,
        builderFeeOk: true,
        internalRebateBoundOk: true,
        abstractionOk: true,
      },
    });
    const next = jotaiDefaultStore.get(perpsAccountDisplayReadyAtom.atom());
    expect(next).not.toBe(first);
    expect(next.statusReady).toBe(true);
  });
});

describe('perpsActiveAssetAvailableToTradeAtom', () => {
  const account = perpsActiveAccountAtom.atom();
  const asset = perpsActiveAssetAtom.atom();
  const raw = perpsActiveAssetDataAtom.atom();
  const initialAccount = jotaiDefaultStore.get(account);
  const initialAsset = jotaiDefaultStore.get(asset);
  const initialData = jotaiDefaultStore.get(raw);
  const data = {
    accountAddress: '0xabc',
    coin: 'BTC',
    assetId: 0,
    leverage: { type: 'cross', value: 10 },
    maxTradeSzs: ['1', '1'],
    availableToTrade: ['15', '15'],
    markPx: '100',
  } as NonNullable<Awaited<ReturnType<typeof perpsActiveAssetDataAtom.get>>>;

  beforeEach(() => {
    jotaiDefaultStore.set(account, {
      ...initialAccount,
      accountAddress: '0xABC',
    });
    jotaiDefaultStore.set(asset, { ...initialAsset, coin: 'BTC' });
    jotaiDefaultStore.set(raw, data);
  });

  afterEach(() => {
    jotaiDefaultStore.set(raw, initialData);
    jotaiDefaultStore.set(asset, initialAsset);
    jotaiDefaultStore.set(account, initialAccount);
  });

  it('stops exposing the previous capacity when the address or coin changes', () => {
    const available = perpsActiveAssetAvailableToTradeAtom.atom();
    const scoped = perpsScopedActiveAssetDataAtom.atom();
    expect(jotaiDefaultStore.get(scoped)).toBe(data);
    expect(jotaiDefaultStore.get(available)).toEqual(['15', '15']);
    jotaiDefaultStore.set(account, {
      ...initialAccount,
      accountAddress: '0xdef',
    });
    expect(jotaiDefaultStore.get(scoped)).toBeUndefined();
    expect(jotaiDefaultStore.get(available)).toBeUndefined();
    jotaiDefaultStore.set(raw, { ...data, accountAddress: '0xdef' });
    expect(jotaiDefaultStore.get(available)).toEqual(['15', '15']);
    jotaiDefaultStore.set(asset, { ...initialAsset, coin: 'xyz:BTC' });
    expect(jotaiDefaultStore.get(scoped)).toBeUndefined();
    expect(jotaiDefaultStore.get(available)).toBeUndefined();
    jotaiDefaultStore.set(raw, {
      ...data,
      accountAddress: '0xdef',
      coin: 'xyz:BTC',
    });
    expect(jotaiDefaultStore.get(available)).toEqual(['15', '15']);
    jotaiDefaultStore.set(account, { ...initialAccount, accountAddress: null });
    expect(jotaiDefaultStore.get(available)).toBeUndefined();
  });

  it('keeps the same tuple while a push only moves the mark price', () => {
    const first = jotaiDefaultStore.get(
      perpsActiveAssetAvailableToTradeAtom.atom(),
    );
    expect(first).toEqual(['15', '15']);

    jotaiDefaultStore.set(perpsActiveAssetDataAtom.atom(), {
      ...data,
      markPx: '101',
      maxTradeSzs: ['0.99', '0.99'],
      availableToTrade: ['15', '15'],
    });
    expect(
      jotaiDefaultStore.get(perpsActiveAssetAvailableToTradeAtom.atom()),
    ).toBe(first);

    jotaiDefaultStore.set(perpsActiveAssetDataAtom.atom(), {
      ...data,
      availableToTrade: ['14', '15'],
    });
    expect(
      jotaiDefaultStore.get(perpsActiveAssetAvailableToTradeAtom.atom()),
    ).toEqual(['14', '15']);
  });
});
