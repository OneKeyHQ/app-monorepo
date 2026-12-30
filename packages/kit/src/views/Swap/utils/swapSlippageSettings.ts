import { settingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { ISettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ESwapSlippageSegmentKey } from '@onekeyhq/shared/types/swap/types';

const SWAP_SLIPPAGE_SETTINGS_KEYS = [
  'swapSlippagePercentageMode',
  'swapSlippagePercentageCustomValue',
] as const satisfies ReadonlyArray<keyof ISettingsAtom>;

type ISetSwapSettings = (
  update: (prev: ISettingsAtom) => ISettingsAtom,
) => void;

export function updateSwapSettings({
  setSettings,
  update,
  keys,
  onSettled,
}: {
  setSettings: ISetSwapSettings;
  update: (prev: ISettingsAtom) => ISettingsAtom;
  keys: ReadonlyArray<keyof ISettingsAtom>;
  onSettled?: (resolved: boolean) => void;
}) {
  if (
    !platformEnv.isNativeAndroid ||
    !platformEnv.enableNativeBackgroundThread
  ) {
    setSettings(update);
    onSettled?.(true);
    return;
  }
  // Recipient and slippage share one atom. Protect only the keys owned by
  // this write so concurrent bg updates to sibling flags still land.
  void settingsAtom.updateOptimistic(update, { keys }).then(
    () => {
      onSettled?.(true);
    },
    () => {
      onSettled?.(false);
      defaultLogger.app.error.log('Swap settings update failed');
    },
  );
}

// All global slippage editors must share the same ordering on Android.
// A plain proxy save can otherwise look like an older settings broadcast.
export function updateSwapSlippageSettings({
  setSettings,
  mode,
  customValue,
  onSettled,
}: {
  setSettings: ISetSwapSettings;
  mode: ESwapSlippageSegmentKey;
  customValue?: number;
  onSettled?: (resolved: boolean) => void;
}) {
  updateSwapSettings({
    setSettings,
    keys: SWAP_SLIPPAGE_SETTINGS_KEYS,
    onSettled,
    update: (previous) => ({
      ...previous,
      swapSlippagePercentageMode: mode,
      swapSlippagePercentageCustomValue:
        mode === ESwapSlippageSegmentKey.CUSTOM && customValue !== undefined
          ? customValue
          : previous.swapSlippagePercentageCustomValue,
    }),
  });
}
