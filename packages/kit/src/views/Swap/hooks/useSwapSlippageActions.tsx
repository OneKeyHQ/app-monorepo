import { useCallback, useMemo, useRef } from 'react';

import { useIntl } from 'react-intl';
import { Dimensions } from 'react-native';

import type { IDialogInstance } from '@onekeyhq/components';
import { Dialog } from '@onekeyhq/components';
import { getOverlayWidthClass } from '@onekeyhq/components/src/hooks/useOverlayWidthClass';
import { useSettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type { ISwapSlippageSegmentItem } from '@onekeyhq/shared/types/swap/types';
import {
  ESwapDirectionType,
  ESwapSlippageSegmentKey,
} from '@onekeyhq/shared/types/swap/types';

import SlippageSettingDialog from '../../../components/SlippageSettingDialog';
import {
  useSwapMevConfigAtom,
  useSwapSlippageDialogOpeningAtom,
} from '../../../states/jotai/contexts/swap';

import { useSwapAddressInfo } from './useSwapAccount';
import { useSwapSlippagePercentageModeInfo } from './useSwapState';

export function useSwapSlippageActions({
  fromQuoteDetails = false,
}: { fromQuoteDetails?: boolean } = {}) {
  const intl = useIntl();
  const { slippageItem, autoValue } = useSwapSlippagePercentageModeInfo();
  const [, setSwapSlippageDialogOpening] = useSwapSlippageDialogOpeningAtom();
  const [swapMevConfig] = useSwapMevConfigAtom();
  const [, setSettings] = useSettingsAtom();
  const swapFromAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM);
  const isMEV = useMemo(() => {
    return (
      !accountUtils.isExternalWallet({
        walletId: swapFromAddressInfo.accountInfo?.wallet?.id,
      }) &&
      swapMevConfig.swapMevNetConfig.includes(
        swapFromAddressInfo.accountInfo?.network?.id ?? '',
      )
    );
  }, [
    swapFromAddressInfo.accountInfo?.wallet?.id,
    swapFromAddressInfo.accountInfo?.network?.id,
    swapMevConfig.swapMevNetConfig,
  ]);
  const dialogRef = useRef<ReturnType<typeof Dialog.show> | null>(null);
  const slippageOnSave = useCallback(
    (item: ISwapSlippageSegmentItem, close: IDialogInstance['close']) => {
      setSettings((v) => ({ ...v, swapSlippagePercentageMode: item.key }));
      if (item.key === ESwapSlippageSegmentKey.CUSTOM) {
        setSettings((v) => ({
          ...v,
          swapSlippagePercentageMode: item.key,
          swapSlippagePercentageCustomValue: item.value,
        }));
      }
      void close({ flag: 'save' });
    },
    [setSettings],
  );
  const onSlippageHandleClick = useCallback(() => {
    const { width, height } = Dimensions.get('window');
    const useSheetLayout =
      fromQuoteDetails &&
      !!platformEnv.isNativeAndroid &&
      getOverlayWidthClass(width) !== 'expanded';
    // Budget room for the MEV explanation and decimal keyboard on short phones.
    const sheetLayout = useSheetLayout ? { compact: height < 800 } : undefined;
    dialogRef.current = Dialog.show({
      boundedSheetLayout: useSheetLayout,
      fixedHeaderFooterHeight: useSheetLayout ? 'auto' : undefined,
      contentContainerProps: sheetLayout?.compact ? { pb: '$2' } : undefined,
      title: intl.formatMessage({ id: ETranslations.slippage_tolerance_title }),
      renderContent: (
        <SlippageSettingDialog
          swapSlippage={slippageItem}
          autoValue={autoValue}
          onSave={slippageOnSave}
          isMEV={isMEV}
          sheetLayout={sheetLayout}
        />
      ),
      onOpen: () => {
        setSwapSlippageDialogOpening({ status: true });
      },
      onClose: (extra) => {
        setSwapSlippageDialogOpening({ status: false, flag: extra?.flag });
      },
    });
  }, [
    autoValue,
    intl,
    isMEV,
    setSwapSlippageDialogOpening,
    slippageItem,
    slippageOnSave,
    fromQuoteDetails,
  ]);
  return {
    onSlippageHandleClick,
    slippageOnSave,
    slippageItem,
  };
}
