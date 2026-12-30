import { type ReactNode, useCallback, useEffect, useRef } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Dialog,
  Icon,
  SizableText,
  Spinner,
  XStack,
  YStack,
} from '@onekeyhq/components';
import {
  useActiveTradeInstrumentAtom,
  useTradingLoadingAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { usePerpsSimpleDraftAtom } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import {
  usePerpsActiveAccountAtom,
  usePerpsCustomSettingsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';

import { usePerpsSavedTradingUiMode } from '../../hooks/usePerpsTradingUiMode';
import { PerpsProviderMirror } from '../../PerpsProviderMirror';

import { TradingModeOptions } from './TradingModeOptions';

export function useSimpleScope() {
  const [account] = usePerpsActiveAccountAtom();
  const [instrument] = useActiveTradeInstrumentAtom();
  return `${account.accountId ?? account.indexedAccountId ?? ''}:${account.accountAddress?.toLowerCase() ?? ''}:${instrument.coin}`;
}

export function PerpsMobileMode({
  children,
}: {
  children: (mode: 'simple' | 'pro') => ReactNode;
}) {
  const mode = usePerpsSavedTradingUiMode();
  const scope = useSimpleScope();
  const [draft, setDraft] = usePerpsSimpleDraftAtom();
  useEffect(() => {
    if (draft && draft.scope !== scope) void setDraft(undefined);
  }, [draft, scope, setDraft]);
  if (!mode)
    return (
      <YStack flex={1} alignItems="center" justifyContent="center">
        <Spinner />
      </YStack>
    );
  return <YStack flex={1}>{children(mode)}</YStack>;
}

export function PerpsMobileModeSelector() {
  const intl = useIntl();
  const [settings, setSettings] = usePerpsCustomSettingsAtom();
  const [submitting] = useTradingLoadingAtom();
  const disabled = submitting;
  const dialogRef = useRef<ReturnType<typeof Dialog.show> | undefined>(
    undefined,
  );
  const select = useCallback(
    (mode: 'simple' | 'pro', selectorId: string) => {
      void dialogRef.current?.close();
      const fromMode = settings.mobileTradingMode ?? 'pro';
      if (fromMode !== mode) {
        defaultLogger.perp.common.perpTradingModeSwitch({
          fromMode,
          toMode: mode,
          source: 'modeSelector',
          selectorId,
        });
      }
      setSettings((prev) =>
        prev.mobileTradingMode === mode
          ? prev
          : {
              ...prev,
              mobileTradingMode: mode,
              mobileTradingModeSource: 'modeSelector',
            },
      );
    },
    [setSettings, settings.mobileTradingMode],
  );
  const open = useCallback(() => {
    if (disabled || dialogRef.current) return;
    const selectorId = generateUUID();
    defaultLogger.perp.common.perpTradingModeSelectorOpen({
      selectorId,
      tradingUiMode: settings.mobileTradingMode ?? 'pro',
    });
    dialogRef.current = Dialog.show({
      title: intl.formatMessage({ id: ETranslations.perp_simple_mode__title }),
      showFooter: false,
      boundedSheetLayout: true,
      contentContainerProps: { px: '$0', pb: '$2' },
      renderContent: (
        <PerpsProviderMirror>
          <TradingModeOptions
            selectorId={selectorId}
            onSelect={(mode) => select(mode, selectorId)}
          />
        </PerpsProviderMirror>
      ),
      onClose: () => {
        dialogRef.current = undefined;
      },
    });
  }, [disabled, intl, select, settings.mobileTradingMode]);
  return (
    <Button
      testID="perps-mode-switch"
      size="small"
      variant="tertiary"
      px="$1"
      mx="$0"
      my="$0"
      disabled={disabled}
      childrenAsText={false}
      onPress={open}
    >
      <XStack alignItems="center" gap="$1">
        <SizableText size="$bodyMdMedium" color="$textSubdued">
          {intl.formatMessage({
            id:
              settings.mobileTradingMode === 'simple'
                ? ETranslations.perp_simple_easy__title
                : ETranslations.dexmarket_pro,
          })}
        </SizableText>
        <Icon name="ChevronDownSmallOutline" size="$4.5" color="$iconSubdued" />
      </XStack>
    </Button>
  );
}
