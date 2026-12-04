import { useCallback, useEffect, useRef } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import type { IDialogInstance, IDialogShowProps } from '@onekeyhq/components';
import {
  Button,
  Dialog,
  Icon,
  NumberSizeableText,
  Progress,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
  useDialogInstance,
} from '@onekeyhq/components';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { openUrlInApp } from '@onekeyhq/shared/src/utils/openUrlUtils';
import {
  swrCacheUtils,
  swrKeys,
} from '@onekeyhq/shared/src/utils/swrCacheUtils';
import type { ITronAccountResources } from '@onekeyhq/shared/types/tron';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { usePromiseResult } from '../../hooks/usePromiseResult';

const TRON_RESOURCE_DOC_URL = 'https://help.onekey.so/articles/11461319';

// available is already in [0, total], and the bar consumer clamps internally,
// so no extra clamp is needed here.
function getResourcePercentage(available: string, total: string) {
  const totalValue = new BigNumber(total);
  return totalValue.isZero()
    ? 0
    : new BigNumber(available).div(totalValue).times(100).toNumber();
}

function useTronAccountResources({
  accountId,
  networkId,
  pollingInterval,
  suppressErrors = false,
}: {
  accountId: string;
  networkId: string;
  pollingInterval?: number;
  suppressErrors?: boolean;
}) {
  // Per-account cache (OK-64027). On an account switch the hook paints this
  // account's last known figures synchronously — or nothing, for an account
  // never read — so the previous account's values never stand in while the
  // fresh read is in flight, and a revisit does not wait on the network.
  const swrKey = swrKeys.tronAccountResources({ accountId, networkId });

  return usePromiseResult<ITronAccountResources | null>(
    async () => {
      try {
        return await backgroundApiProxy.serviceAccountProfile.fetchTronAccountResources(
          { accountId, networkId },
        );
      } catch (e: unknown) {
        if (suppressErrors && e && typeof e === 'object') {
          // Suppress toast for silent background/polling refreshes.
          // @toastIfError sets autoToast=true before BackgroundApiProxyBase
          // schedules showToastOfError in a 50ms setTimeout. Clearing it here
          // (same object reference) prevents the toast.
          (e as { autoToast?: boolean }).autoToast = false;
          // Keep this account's last known values instead of resetting the
          // figures on a transient network failure. The cache is keyed per
          // account, so a previous account's figures can never leak in.
          // `null`: the read failed and there is nothing to fall back on.
          return swrCacheUtils.get<ITronAccountResources>(swrKey) ?? null;
        }
        throw e;
      }
    },
    [accountId, networkId, suppressErrors, swrKey],
    {
      pollingInterval,
      swrKey,
      // A failed first read must not stand in for the account next time.
      swrShouldPersist: (result) => result !== null,
    },
  );
}

function ResourceDetails({
  name,
  available,
  total,
}: {
  name: string;
  available: string;
  total: string;
}) {
  const percentage = getResourcePercentage(available, total);

  return (
    <YStack gap="$2" flexGrow={1} flexBasis={0}>
      <Progress size="medium" value={percentage} minWidth={0} />
      <XStack justifyContent="space-between">
        <SizableText size="$bodySmMedium">{name}</SizableText>
        <XStack alignItems="center">
          <NumberSizeableText size="$bodySmMedium" formatter="marketCap">
            {available}
          </NumberSizeableText>
          <SizableText size="$bodySmMedium">/</SizableText>
          <NumberSizeableText size="$bodySmMedium" formatter="marketCap">
            {total}
          </NumberSizeableText>
        </XStack>
      </XStack>
    </YStack>
  );
}

function ResourceDetailsContent({
  accountId,
  networkId,
}: {
  accountId: string;
  networkId: string;
}) {
  const intl = useIntl();
  const dialogInstance = useDialogInstance();
  const { result } = useTronAccountResources({
    accountId,
    networkId,
  });

  return (
    <Stack gap="$5">
      <XStack justifyContent="flex-start">
        <Button
          testID="resource-dialog-instance-btn"
          flex={1}
          textAlign="left"
          justifyContent="flex-start"
          size="small"
          variant="tertiary"
          icon="QuestionmarkOutline"
          onPress={() => {
            openUrlInApp(TRON_RESOURCE_DOC_URL);
            void dialogInstance.close();
          }}
        >
          {intl.formatMessage({
            id: ETranslations.global_energy_bandwidth_learn,
          })}
        </Button>
      </XStack>
      {result ? (
        <XStack gap="$4" flex={1}>
          <ResourceDetails
            name={intl.formatMessage({ id: ETranslations.global_energy })}
            total={result.energyTotal}
            available={result.energyAvailable}
          />
          <ResourceDetails
            name={intl.formatMessage({ id: ETranslations.global_bandwidth })}
            total={result.netTotal}
            available={result.netAvailable}
          />
        </XStack>
      ) : (
        <Skeleton h="$7" flex={1} width="100%" />
      )}
    </Stack>
  );
}

export function showTronResourceDetailsDialog({
  accountId,
  networkId,
  ...dialogProps
}: IDialogShowProps & {
  accountId: string;
  networkId: string;
}) {
  return Dialog.show({
    // eslint-disable-next-line onekey/no-app-locale-main-thread
    title: appLocale.intl.formatMessage({
      id: ETranslations.global_energy_bandwidth,
    }),
    // eslint-disable-next-line onekey/no-app-locale-main-thread
    description: appLocale.intl.formatMessage({
      id: ETranslations.global_energy_bandwidth_desc,
    }),
    icon: 'FlashOutline',
    renderContent: (
      <ResourceDetailsContent accountId={accountId} networkId={networkId} />
    ),
    showCancelButton: false,
    // eslint-disable-next-line onekey/no-app-locale-main-thread
    onConfirmText: appLocale.intl.formatMessage({
      id: ETranslations.global_ok,
    }),
    onConfirm: async ({ close }) => {
      await close();
    },
    ...dialogProps,
  });
}

// The summary line is 24 tall; this makes it a 44 touch target without moving
// anything: 6 above reaches the total's own press area and stops there, 14
// below stays clear of the row underneath.
const SUMMARY_HIT_SLOP = { top: 6, bottom: 14 };

// With nothing staked the total is 0, and "0 / 0" reads as broken data: the
// available amount then stands alone.
function hasResourceTotal(total: string) {
  return new BigNumber(total).gt(0);
}

function describeResource(name: string, available: string, total: string) {
  return hasResourceTotal(total)
    ? `${name} ${available} / ${total}`
    : `${name} ${available}`;
}

// The name and the total recede so the amount still available carries it.
function ResourceFigure({
  name,
  available,
  total,
}: {
  name: string;
  available: string;
  total: string;
}) {
  return (
    <XStack alignItems="center" gap="$1">
      <SizableText size="$bodyMdMedium" color="$textSubdued">
        {name}
      </SizableText>
      <NumberSizeableText size="$bodyMdMedium" formatter="marketCap">
        {available}
      </NumberSizeableText>
      {hasResourceTotal(total) ? (
        <>
          <SizableText size="$bodyMdMedium" color="$textSubdued">
            /
          </SizableText>
          <NumberSizeableText
            size="$bodyMdMedium"
            color="$textSubdued"
            formatter="marketCap"
          >
            {total}
          </NumberSizeableText>
        </>
      ) : null}
    </XStack>
  );
}

// One line under the home total: energy and bandwidth, opening the details.
export function TronResourceSummary({
  accountId,
  networkId,
}: {
  accountId: string;
  networkId: string;
}) {
  const intl = useIntl();
  const resourceDialogInstance = useRef<IDialogInstance | null>(null);
  const { result, run } = useTronAccountResources({
    accountId,
    networkId,
    pollingInterval: 30_000,
    suppressErrors: true,
  });

  const handlePress = useCallback(() => {
    if (resourceDialogInstance.current) return;
    resourceDialogInstance.current = showTronResourceDetailsDialog({
      accountId,
      networkId,
      onClose: () => {
        resourceDialogInstance.current = null;
        void run();
      },
    });
  }, [accountId, networkId, run]);

  const handleKeyDown = useCallback(
    (event: { key: string; preventDefault: () => void }) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        handlePress();
      }
    },
    [handlePress],
  );

  // VoiceOver and TalkBack open the details with their activate gesture.
  const handleAccessibilityAction = useCallback(
    (event: { nativeEvent: { actionName: string } }) => {
      if (event.nativeEvent.actionName === 'activate') {
        handlePress();
      }
    },
    [handlePress],
  );

  useEffect(() => {
    const handler = () => void run({ triggerByDeps: true });
    appEventBus.on(EAppEventBusNames.AccountDataUpdate, handler);
    appEventBus.on(EAppEventBusNames.HistoryTxStatusChanged, handler);
    return () => {
      appEventBus.off(EAppEventBusNames.AccountDataUpdate, handler);
      appEventBus.off(EAppEventBusNames.HistoryTxStatusChanged, handler);
    };
  }, [run]);

  // No read has landed for this account yet: keep the skeleton rather than
  // painting a 0/0 placeholder for the first frames (OK-64027). It holds the
  // line's 20 so nothing below moves when the figures arrive.
  if (result === undefined) {
    return <Skeleton w={200} h={20} />;
  }

  const energyName = intl.formatMessage({ id: ETranslations.global_energy });
  const bandwidthName = intl.formatMessage({
    id: ETranslations.global_bandwidth,
  });
  // The read failed with nothing cached: keep the way into the details.
  const fallbackName = intl.formatMessage({
    id: ETranslations.global_energy_bandwidth,
  });
  const label = result
    ? [
        describeResource(
          energyName,
          result.energyAvailable,
          result.energyTotal,
        ),
        describeResource(bandwidthName, result.netAvailable, result.netTotal),
      ].join(', ')
    : fallbackName;
  const infoIcon = (
    <Icon name="InfoCircleOutline" size="$4" color="$iconSubdued" />
  );

  return (
    <XStack
      testID="tron-resource-summary"
      alignItems="center"
      flexWrap="wrap"
      columnGap="$3"
      borderRadius="$3"
      // On a pill this short the rounded ends need room past the text and
      // the icon; the negative margin keeps the text on the total's edge.
      px="$2"
      py="$0.5"
      mx="$-2"
      my="$-0.5"
      cursor="default"
      userSelect="none"
      focusable
      hoverStyle={{ bg: '$bgHover' }}
      pressStyle={{ bg: '$bgActive' }}
      focusVisibleStyle={{
        outlineColor: '$focusRing',
        outlineWidth: 2,
        outlineOffset: 0,
        outlineStyle: 'solid',
      }}
      onPress={handlePress}
      // A pressable stack rather than Button: the web <button> element resets
      // the app's tabular figures, and these digits change as they poll.
      role="button"
      aria-label={label}
      {...(platformEnv.isNative
        ? {
            hitSlop: SUMMARY_HIT_SLOP,
            // One element for screen readers, read as its label.
            accessible: true,
            accessibilityActions: [{ name: 'activate' }],
            onAccessibilityAction: handleAccessibilityAction,
          }
        : { tabIndex: 0, onKeyDown: handleKeyDown })}
    >
      {result ? (
        <>
          <ResourceFigure
            name={energyName}
            available={result.energyAvailable}
            total={result.energyTotal}
          />
          {/* The icon stays with the last figure if the line wraps. */}
          <XStack alignItems="center" gap="$1.5">
            <ResourceFigure
              name={bandwidthName}
              available={result.netAvailable}
              total={result.netTotal}
            />
            {infoIcon}
          </XStack>
        </>
      ) : (
        <XStack alignItems="center" gap="$1.5">
          <SizableText size="$bodyMdMedium" color="$textSubdued">
            {fallbackName}
          </SizableText>
          {infoIcon}
        </XStack>
      )}
      {platformEnv.isNative ? null : (
        // Web has no hitSlop, so this reaches past the line instead.
        <Stack
          position="absolute"
          left={0}
          right={0}
          top={-SUMMARY_HIT_SLOP.top}
          bottom={-SUMMARY_HIT_SLOP.bottom}
          aria-hidden
        />
      )}
    </XStack>
  );
}
