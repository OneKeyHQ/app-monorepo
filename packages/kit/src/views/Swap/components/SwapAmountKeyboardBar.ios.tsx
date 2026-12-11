import { useId } from 'react';

import { InputAccessoryView } from 'react-native';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { SwapAmountInputAccessoryViewID } from '@onekeyhq/shared/types/swap/types';

import { PercentageStageOnKeyboard } from './PercentageStageOnKeyboard';

import type { ISwapAmountKeyboardBarProps } from './SwapAmountKeyboardBar';

// The ID for the amount's text field and its bar. `enabled` is false while
// the host has no text field to attach to. iPad has no percentage entry yet,
// so it stays out.
export function useSwapAmountKeyboardBarID(
  enabled: boolean,
): string | undefined {
  // Per mount: a recycled native input must not keep the bar of the card it
  // showed before, and two amount inputs must not share one.
  const nativeID = `${SwapAmountInputAccessoryViewID}-${useId()}`;
  return enabled && platformEnv.isNativeIOSPhone ? nativeID : undefined;
}

// Mount this together with the text field: a bar mounted before its field
// never attaches.
export function SwapAmountKeyboardBar({
  nativeID,
  disabled,
  onSelectPercentageStage,
  stageList,
}: ISwapAmountKeyboardBarProps) {
  if (!nativeID) return null;
  return (
    <InputAccessoryView nativeID={nativeID}>
      <PercentageStageOnKeyboard
        disabled={disabled}
        onSelectPercentageStage={onSelectPercentageStage}
        stageList={stageList}
      />
    </InputAccessoryView>
  );
}
