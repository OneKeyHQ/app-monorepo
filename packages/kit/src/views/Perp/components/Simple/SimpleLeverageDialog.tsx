import { useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Dialog,
  Icon,
  SizableText,
  Toast,
  XStack,
  YStack,
  useDialogInstance,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useHyperliquidActions } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { usePerpsSimplePendingLeverageAtom } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import {
  usePerpsActiveAccountAtom,
  usePerpsActiveAssetAtom,
  usePerpsActiveAssetDataAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { isLeverageUpdateNotApplied } from '@onekeyhq/shared/src/utils/hyperLiquidErrorResolver';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { IHex } from '@onekeyhq/shared/types/hyperliquid/sdk';

import {
  LEVERAGE_RECONCILE_INTERVAL_MS,
  LEVERAGE_WRITE_TTL_MS,
  getLiveOrderAssetData,
  getSimpleLeverageRequests,
  reconcileSimpleLeverage,
  replaceSimplePendingLeverage,
  sameLeverage,
} from '../../hooks/useLiquidationPrice';
import { PerpsAccountSelectorProviderMirror } from '../../PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../../PerpsProviderMirror';
import { PERP_MOBILE_DIALOG_CONTENT_CONTAINER_PROPS } from '../PerpDialogLayout';
import { TradingGuardWrapper } from '../TradingGuardWrapper';

import { LeverageRuler } from './LeverageRuler';

import type { IntlShape } from 'react-intl';

type ISettings = {
  scope: string;
  coin: string;
  accountAddress: IHex;
  assetId: number;
  leverage: number;
  mode: 'cross' | 'isolated';
  maxLeverage: number;
  onlyIsolated: boolean;
};

function SimpleLeverageContent({ settings }: { settings: ISettings }) {
  const intl = useIntl();
  const [value, setValue] = useState(settings.leverage);
  const [mode, setMode] = useState(
    settings.onlyIsolated ? 'isolated' : settings.mode,
  );
  const [pending, setPendingLeverage] = usePerpsSimplePendingLeverageAtom();
  const scopedPending = pending[settings.scope];
  const loading = scopedPending?.writing ?? false;
  const [account] = usePerpsActiveAccountAtom();
  const [asset] = usePerpsActiveAssetAtom();
  const [data] = usePerpsActiveAssetDataAtom();
  const actions = useHyperliquidActions();
  const dialog = useDialogInstance();
  const current =
    account.accountAddress?.toLowerCase() ===
      settings.accountAddress.toLowerCase() &&
    asset.coin === settings.coin &&
    asset.assetId === settings.assetId &&
    data?.coin === settings.coin &&
    data?.accountAddress?.toLowerCase() ===
      settings.accountAddress.toLowerCase();
  const disabled = loading || !current;
  const confirm = async () => {
    const live = getLiveOrderAssetData(settings.coin, settings.accountAddress);
    const requests = getSimpleLeverageRequests();
    const previous = requests?.[settings.scope];
    if (
      !current ||
      !live ||
      !requests ||
      previous?.writing ||
      previous?.expiresAfter !== undefined
    )
      return;
    const target = { value, type: mode };
    if (!previous && sameLeverage(target, live.leverage)) {
      await dialog.close();
      return;
    }
    const request = { target, writing: true };
    replaceSimplePendingLeverage(
      setPendingLeverage,
      settings.scope,
      previous,
      request,
    );
    const restorePrevious = () =>
      replaceSimplePendingLeverage(
        setPendingLeverage,
        settings.scope,
        request,
        previous,
      );
    const waitForTargetFrame = (expiresAfter?: number) => {
      const next = {
        target,
        writing: false,
        frameAtAck: getLiveOrderAssetData(
          settings.coin,
          settings.accountAddress,
        ),
        expiresAfter,
      };
      replaceSimplePendingLeverage(
        setPendingLeverage,
        settings.scope,
        request,
        next,
      );
      return next;
    };
    const book = await backgroundApiProxy.serviceHyperliquid
      .fetchL2BookByCoin({ coin: settings.coin })
      .catch(() => undefined);
    if (!book || !Number.isSafeInteger(book.time) || book.time <= 0) {
      restorePrevious();
      Toast.error({
        title: intl.formatMessage({ id: ETranslations.perp_offline }),
      });
      return;
    }
    const deadline = timerUtils.wait(LEVERAGE_RECONCILE_INTERVAL_MS);
    const expiresAfter = book.time + LEVERAGE_WRITE_TTL_MS;
    try {
      await actions.current.updateLeverage({
        tradingUiMode: 'simple',
        asset: settings.assetId,
        expectedAccountAddress: settings.accountAddress,
        expiresAfter,
        leverage: value,
        isCross: mode === 'cross',
      });
    } catch (error) {
      if (isLeverageUpdateNotApplied(error)) {
        restorePrevious();
        return;
      }
      await deadline;
      const next = waitForTargetFrame(expiresAfter);
      await reconcileSimpleLeverage(settings, next, setPendingLeverage);
      return;
    }
    waitForTargetFrame();
    await dialog.close();
  };
  return (
    <YStack gap="$4">
      <XStack gap="$3" mb="$4">
        {(['cross', 'isolated'] as const).map((option) => (
          <YStack
            key={option}
            testID={`perps-simple-margin-mode-${option}`}
            flex={1}
            minHeight={48}
            px="$4"
            py="$2"
            alignItems="center"
            justifyContent="center"
            borderRadius="$3"
            borderWidth={1}
            borderColor={mode === option ? '$borderActive' : '$borderSubdued'}
            bg="$bg"
            accessibilityRole="radio"
            accessibilityState={{
              checked: mode === option,
              disabled: disabled || settings.onlyIsolated,
            }}
            disabled={disabled || settings.onlyIsolated}
            onPress={() => setMode(option)}
          >
            <SizableText
              size="$bodyMdMedium"
              fontWeight="600"
              color={
                disabled || (settings.onlyIsolated && option === 'cross')
                  ? '$textDisabled'
                  : '$text'
              }
            >
              {intl.formatMessage({
                id:
                  option === 'cross'
                    ? ETranslations.perp_trade_cross
                    : ETranslations.perp_trade_isolated,
              })}
            </SizableText>
          </YStack>
        ))}
      </XStack>
      <XStack alignItems="baseline">
        <YStack flex={1} flexBasis={0} minWidth={0} />
        <SizableText
          size="$heading3xl"
          fontSize={48}
          lineHeight={56}
          fontVariant={['tabular-nums']}
        >
          {value}
        </SizableText>
        <XStack flex={1} flexBasis={0} minWidth={0} alignItems="baseline">
          <SizableText
            size="$headingXl"
            fontSize={24}
            lineHeight={32}
            fontWeight="500"
            color="$textSubdued"
            ml="$1"
          >
            ×
          </SizableText>
        </XStack>
      </XStack>
      <YStack gap="$2" pt="$2">
        <LeverageRuler
          value={value}
          max={settings.maxLeverage}
          disabled={disabled || settings.maxLeverage <= 1}
          accessibilityLabel={intl.formatMessage({
            id: ETranslations.perp_leverage,
          })}
          onChange={setValue}
        />
      </YStack>
      {settings.onlyIsolated ? (
        <XStack gap="$1" alignItems="center">
          <Icon
            name="InfoCircleSolid"
            size="$3.5"
            color="$iconSubdued"
            flexShrink={0}
          />
          <SizableText size="$bodySm" color="$textSubdued" flexShrink={1}>
            {intl.formatMessage({
              id: ETranslations.perp_simple_isolated_only__desc,
            })}
          </SizableText>
        </XStack>
      ) : null}
      <YStack pt="$4">
        <TradingGuardWrapper buttonSize="large">
          <Button
            testID="perps-simple-leverage-confirm"
            variant="primary"
            size="large"
            disabled={disabled || scopedPending?.expiresAfter !== undefined}
            loading={loading}
            onPress={confirm}
          >
            {intl.formatMessage({
              id: current
                ? ETranslations.global_confirm
                : ETranslations.perp_simple_reopen_settings__action,
            })}
          </Button>
        </TradingGuardWrapper>
      </YStack>
    </YStack>
  );
}

export function showSimpleLeverageDialog(
  settings: ISettings,
  intl: IntlShape,
  onClose?: () => void,
) {
  return Dialog.show({
    onClose,
    title: intl.formatMessage({ id: ETranslations.perp_leverage }),
    showFooter: false,
    contentContainerProps: PERP_MOBILE_DIALOG_CONTENT_CONTAINER_PROPS,
    renderContent: (
      <PerpsAccountSelectorProviderMirror>
        <PerpsProviderMirror>
          <SimpleLeverageContent settings={settings} />
        </PerpsProviderMirror>
      </PerpsAccountSelectorProviderMirror>
    ),
  });
}
