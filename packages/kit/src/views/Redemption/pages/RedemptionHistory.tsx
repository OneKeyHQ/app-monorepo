import { useCallback, useEffect, useMemo, useState } from 'react';

import { CommonActions, useNavigation } from '@react-navigation/core';
import { useIntl } from 'react-intl';

import {
  Empty,
  Icon,
  IconButton,
  Notice,
  Page,
  SizableText,
  Spinner,
  Stack,
  YStack,
} from '@onekeyhq/components';
import type { IBadgeType, IKeyOfIcons } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { useOneKeyAuth } from '@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import type { IUsePromiseResultReturnWithInitValue } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { RedemptionTestIDs } from '@onekeyhq/kit/src/views/Redemption/testIDs';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IPrizeClaimRecord } from '@onekeyhq/shared/src/referralCode/prizeClaim';
import { EBtcRewardStatus } from '@onekeyhq/shared/src/referralCode/type';
import type {
  IBtcRewardHistoryItem,
  IRedemptionRecordItem,
} from '@onekeyhq/shared/src/referralCode/type';
import { EModalReferFriendsRoutes } from '@onekeyhq/shared/src/routes';
import type { IModalReferFriendsParamList } from '@onekeyhq/shared/src/routes';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';

import { PrizeImage } from '../prize/components/PrizeCard';
import { getPrizeStatusConfig } from '../prize/status';
import {
  formatUsd,
  getBtcRewardStatusConfig,
  isBtcRewardSnapshotStatus,
} from '../utils';

type IUnifiedRecord =
  | {
      kind: 'legacy';
      id: string;
      sortDate: Date;
      data: IRedemptionRecordItem;
    }
  | {
      kind: 'btc';
      id: string;
      sortDate: Date;
      data: IBtcRewardHistoryItem;
    }
  | {
      kind: 'prize';
      id: string;
      sortDate: Date;
      data: IPrizeClaimRecord;
    };

/**
 * Status at the end of a row as plain text. Only a status that needs the
 * user's attention gets a color, so the list stays calm.
 */
function RecordStatusText({
  label,
  badgeType,
}: {
  label: string;
  badgeType: IBadgeType;
}) {
  return (
    <SizableText
      size="$bodyMd"
      color={badgeType === 'critical' ? '$textCritical' : '$textSubdued'}
      flexShrink={0}
    >
      {label}
    </SizableText>
  );
}

/** One tile size for every row, so titles line up across record kinds. */
function RecordIconTile({ name }: { name: IKeyOfIcons }) {
  return (
    <Stack
      w="$10"
      h="$10"
      bg="$bgSubdued"
      borderRadius="$3"
      borderCurve="continuous"
      ai="center"
      jc="center"
    >
      <Icon name={name} size="$5" color="$iconSubdued" />
    </Stack>
  );
}

function PrizeRecordRow({
  record,
  onPress,
}: {
  record: IPrizeClaimRecord;
  onPress: (record: IPrizeClaimRecord) => void;
}) {
  const intl = useIntl();
  const status = getPrizeStatusConfig(record, intl);
  const handlePress = useCallback(() => onPress(record), [onPress, record]);
  return (
    <ListItem
      testID={`${RedemptionTestIDs.historyItem}-${record.claimId}`}
      renderAvatar={
        record.prize.imageUrl ? (
          <PrizeImage uri={record.prize.imageUrl} size="$10" p="$0.5" />
        ) : (
          <RecordIconTile name="GiftOutline" />
        )
      }
      title={record.prize.name || record.campaignTitle}
      subtitle={formatDate(record.submittedAt, { hideSeconds: true })}
      drillIn
      onPress={handlePress}
    >
      <RecordStatusText label={status.label} badgeType={status.badgeType} />
    </ListItem>
  );
}

function LegacyRecordRow({ item }: { item: IRedemptionRecordItem }) {
  const intl = useIntl();
  const isSuccess = item.status === 'success';
  const statusText = intl.formatMessage({
    id: isSuccess
      ? ETranslations.redemption_status_success
      : ETranslations.redemption_status_pending,
  });

  return (
    <ListItem
      renderAvatar={<RecordIconTile name="GiftOutline" />}
      title={item.title}
      subtitle={`${item.description} · ${formatDate(item.redeemedAt, {
        hideSeconds: true,
      })}`}
    >
      <RecordStatusText
        label={statusText}
        badgeType={isSuccess ? 'success' : 'default'}
      />
      {/* Invisible chevron placeholder so the status aligns with drillIn rows. */}
      <ListItem.DrillIn opacity={0} />
    </ListItem>
  );
}

function BtcRewardRecordRow({
  record,
  onPress,
  statusConfigs,
}: {
  record: IBtcRewardHistoryItem;
  onPress: (item: IBtcRewardHistoryItem) => void;
  statusConfigs: ReturnType<typeof getBtcRewardStatusConfig>;
}) {
  const statusConfig =
    statusConfigs[record.status] ?? statusConfigs[EBtcRewardStatus.Wait];
  const handlePress = useCallback(() => onPress(record), [onPress, record]);
  const hasBtcSnapshot = isBtcRewardSnapshotStatus(record.status);
  const hasBtcAmount = hasBtcSnapshot && record.btcAmount;
  const displayDate = formatDate(
    hasBtcAmount ? record.paidAt || record.submittedAt : record.submittedAt,
    { hideSeconds: true },
  );

  const title = hasBtcAmount
    ? `${record.btcAmount} cbBTC`
    : formatUsd(record.rewardUsd);
  const subtitle = hasBtcAmount
    ? `${formatUsd(record.rewardUsd)} · ${displayDate}`
    : displayDate;

  return (
    <ListItem
      renderAvatar={<RecordIconTile name="TicketOutline" />}
      title={title}
      subtitle={subtitle}
      drillIn
      onPress={handlePress}
    >
      <RecordStatusText
        label={statusConfig.label}
        badgeType={statusConfig.badgeType}
      />
    </ListItem>
  );
}

/** The records of one source; `null` marks a failed load, not an empty list. */
interface IRecordSourceResult<T> {
  items: T[] | null;
}

async function loadRecordSource<T>(
  load: () => Promise<T[] | null>,
): Promise<IRecordSourceResult<T>> {
  try {
    return { items: await load() };
  } catch {
    return { items: null };
  }
}

/**
 * Keeps the last loaded records on screen while a source fails. They are only
 * taken from results the hook accepted, so a slow, older request it discards
 * cannot overwrite them.
 */
function useRecordSource<T>({
  result,
  isLoading,
  run,
}: IUsePromiseResultReturnWithInitValue<IRecordSourceResult<T>>) {
  const [lastItems, setLastItems] = useState<T[]>([]);
  useEffect(() => {
    if (result.items) setLastItems(result.items);
  }, [result.items]);
  return {
    items: result.items ?? lastItems,
    isFailed: result.items === null,
    // The loading flag starts undefined, so wait for it to settle to false.
    isSettled: isLoading === false,
    reload: run,
  };
}

/**
 * A detail page shows the claim it was opened with. When the list below it
 * finishes a refresh, hand that page the refreshed claim too.
 */
function useSyncOpenedPrizeClaim(claims: IPrizeClaimRecord[]) {
  const navigation = useNavigation();
  useEffect(() => {
    const detail = navigation
      .getState()
      ?.routes.find(
        ({ name }) => name === EModalReferFriendsRoutes.PrizeClaimDetail,
      );
    if (!detail) return;
    const opened =
      detail.params as IModalReferFriendsParamList[EModalReferFriendsRoutes.PrizeClaimDetail];
    const record = claims.find(
      ({ claimId }) => claimId === opened.record.claimId,
    );
    if (!record) return;
    navigation.dispatch({
      ...CommonActions.setParams({ record }),
      source: detail.key,
    });
  }, [claims, navigation]);
}

function RedemptionHistoryContent() {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const statusConfigs = useMemo(() => getBtcRewardStatusConfig(intl), [intl]);
  const recoverTitle = intl.formatMessage({
    id: ETranslations.redemption_btc_recover_title,
  });

  const { isLoggedIn } = useOneKeyAuth();

  const legacy = useRecordSource<IRedemptionRecordItem>(
    usePromiseResult(
      () =>
        loadRecordSource(async () => {
          if (!isLoggedIn) return [];
          defaultLogger.referral.redemption.loadHistory();
          const result =
            await backgroundApiProxy.serviceReferralCode.getRedemptionRecords();
          return result?.items ?? [];
        }),
      [isLoggedIn],
      { watchLoading: true, initResult: { items: [] } },
    ),
  );

  const btc = useRecordSource<IBtcRewardHistoryItem>(
    usePromiseResult(
      () =>
        loadRecordSource(async () => {
          const result =
            await backgroundApiProxy.serviceReferralCode.btcRewardHistory({
              pageSize: 100,
            });
          return result.success ? result.data.data : null;
        }),
      [],
      { watchLoading: true, initResult: { items: [] } },
    ),
  );

  // Prize claims are tied to this device (no login), localized by the server.
  const prize = useRecordSource<IPrizeClaimRecord>(
    usePromiseResult(
      () =>
        loadRecordSource(async () => {
          const result =
            await backgroundApiProxy.serviceReferralCode.getPrizeClaims();
          return result.success ? result.data : null;
        }),
      [],
      {
        watchLoading: true,
        initResult: { items: [] },
        // Shipping and review happen later; coming back from a detail page
        // shows the current status.
        revalidateOnFocus: true,
      },
    ),
  );

  useSyncOpenedPrizeClaim(prize.items);

  const unifiedRecords = useMemo<IUnifiedRecord[]>(() => {
    const legacyRecords = legacy.items.map<IUnifiedRecord>((item) => ({
      kind: 'legacy',
      id: item._id,
      sortDate: new Date(item.redeemedAt),
      data: item,
    }));
    const btcRecords = btc.items.map<IUnifiedRecord>((record) => ({
      kind: 'btc',
      id: record.code,
      sortDate: new Date(record.submittedAt),
      data: record,
    }));
    const prizeRecords = prize.items.map<IUnifiedRecord>((record) => ({
      kind: 'prize',
      id: record.claimId,
      sortDate: new Date(record.submittedAt),
      data: record,
    }));
    return [...legacyRecords, ...btcRecords, ...prizeRecords].toSorted(
      (a, b) => b.sortDate.getTime() - a.sortDate.getTime(),
    );
  }, [legacy.items, btc.items, prize.items]);

  const handlePrizePress = useCallback(
    (record: IPrizeClaimRecord) => {
      navigation.push(EModalReferFriendsRoutes.PrizeClaimDetail, { record });
    },
    [navigation],
  );

  const handleRecordPress = useCallback(
    (item: IBtcRewardHistoryItem) => {
      navigation.push(EModalReferFriendsRoutes.BtcRewardDetail, { item });
    },
    [navigation],
  );

  const handleRecoverPress = useCallback(() => {
    navigation.push(EModalReferFriendsRoutes.BtcRewardRecover);
  }, [navigation]);

  const renderHeaderRight = useCallback(
    () => (
      <IconButton
        testID={RedemptionTestIDs.btcRewardRecoverEntryBtn}
        title={recoverTitle}
        variant="tertiary"
        icon="ListSearchOutline"
        onPress={handleRecoverPress}
      />
    ),
    [handleRecoverPress, recoverTitle],
  );

  const failedSources = [legacy, btc, prize].filter(
    (source) => source.isFailed,
  );
  const handleRetry = () => {
    failedSources.forEach((source) => void source.reload());
  };
  let failedMessageId = ETranslations.subsidy_records_partial__msg;
  if (failedSources.length === 1 && prize.isFailed) {
    failedMessageId = ETranslations.redemption_prize_history_load_failed__msg;
  } else if (
    btc.isFailed &&
    prize.isFailed &&
    (!isLoggedIn || legacy.isFailed)
  ) {
    failedMessageId = ETranslations.referral_perks_load_failed__msg;
  }

  const isInitialSettled = legacy.isSettled && btc.isSettled && prize.isSettled;
  // Only the first load shows the spinner; refreshes keep the list on screen.
  const [hasLoaded, setHasLoaded] = useState(false);
  useEffect(() => {
    if (isInitialSettled) setHasLoaded(true);
  }, [isInitialSettled]);

  const renderContent = () => {
    if (!hasLoaded) {
      return (
        <YStack flex={1} justifyContent="center" alignItems="center" py="$20">
          <Spinner size="large" />
        </YStack>
      );
    }

    // A failed request must not read as "nothing here".
    if (unifiedRecords.length === 0 && failedSources.length) {
      return (
        <YStack flex={1} justifyContent="center" alignItems="center" py="$10">
          <Empty
            icon="CloudOffOutline"
            title={intl.formatMessage({ id: failedMessageId })}
            buttonProps={{
              testID: RedemptionTestIDs.prizeHistoryRetryBtn,
              children: intl.formatMessage({ id: ETranslations.global_retry }),
              onPress: handleRetry,
            }}
          />
        </YStack>
      );
    }

    if (unifiedRecords.length === 0) {
      return (
        <YStack flex={1} justifyContent="center" alignItems="center" py="$10">
          <Empty
            icon="TicketOutline"
            title={intl.formatMessage({
              id: ETranslations.redemption_no_redemptions_yet,
            })}
            description={intl.formatMessage({
              id: ETranslations.redemption_no_redemptions_message,
            })}
            buttonProps={{
              testID: RedemptionTestIDs.btcRewardRecoverEmptyBtn,
              children: recoverTitle,
              onPress: handleRecoverPress,
            }}
          />
        </YStack>
      );
    }

    return (
      <YStack py="$2">
        {failedSources.length ? (
          <Notice
            mx="$5"
            mb="$2"
            type="warning"
            title={intl.formatMessage({ id: failedMessageId })}
            action={{
              primary: intl.formatMessage({ id: ETranslations.global_retry }),
              onPrimaryPress: handleRetry,
              primaryTestID: RedemptionTestIDs.prizeHistoryRetryBtn,
            }}
          />
        ) : null}
        {unifiedRecords.map((record) => {
          if (record.kind === 'legacy') {
            return <LegacyRecordRow key={record.id} item={record.data} />;
          }
          if (record.kind === 'prize') {
            return (
              <PrizeRecordRow
                key={record.id}
                record={record.data}
                onPress={handlePrizePress}
              />
            );
          }
          return (
            <BtcRewardRecordRow
              key={record.id}
              record={record.data}
              onPress={handleRecordPress}
              statusConfigs={statusConfigs}
            />
          );
        })}
      </YStack>
    );
  };

  return (
    <Page scrollEnabled>
      <Page.Header
        title={intl.formatMessage({
          id: ETranslations.redemption_history_title,
        })}
        headerRight={renderHeaderRight}
      />
      <Page.Body>{renderContent()}</Page.Body>
    </Page>
  );
}

export default function RedemptionHistory() {
  return <RedemptionHistoryContent />;
}
