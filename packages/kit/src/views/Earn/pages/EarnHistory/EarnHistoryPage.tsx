import { useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';
import { Platform } from 'react-native';

import {
  Empty,
  Icon,
  IconButton,
  NumberSizeableText,
  Page,
  SectionList,
  Select,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type {
  IIconButtonProps,
  IKeyOfIcons,
  ISelectRenderTriggerProps,
} from '@onekeyhq/components';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { openExplorerAddressUrl } from '@onekeyhq/kit/src/utils/explorerUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EModalAssetDetailRoutes } from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { formatTime } from '@onekeyhq/shared/src/utils/dateUtils';
import type { IEarnAlert } from '@onekeyhq/shared/types/staking';

import { BorrowTestIDs } from '../../../Borrow/testIDs';
import {
  PageFrame,
  SimpleSpinnerSkeleton,
  isErrorState,
  isLoadingState,
} from '../../../Staking/components/PageFrame';
import { EarnAlert } from '../../../Staking/components/ProtocolDetails/EarnAlert';
import { capitalizeString } from '../../../Staking/utils/utils';
import { useIsEarnDesktopDesign } from '../../hooks/useEarnLayout';

import { useLendingHistory, useVaultHistory } from './useEarnHistory';

import type {
  IEarnHistoryFilterItem,
  IEarnHistoryRow,
  IEarnHistorySection,
} from './earnHistoryData';
import type {
  IEarnHistoryState,
  ILendingHistoryParams,
  IVaultHistoryParams,
} from './useEarnHistory';

export type IEarnHistoryKind = 'lending' | 'vault';

export type IEarnHistorySource =
  | ({ kind: 'lending' } & ILendingHistoryParams)
  | ({ kind: 'vault' } & IVaultHistoryParams);

// One row per transaction, 60 tall (D430, P438)
const ROW_HEIGHT = 60;

// Under the phone design the small link reaches 44 pt by its hitSlop on
// native; the web has no hitSlop, so there it takes that size, its margin
// (IconButton's own for this padding) keeping the line's height
const PHONE_WEB_LINK_TARGET = Platform.select<
  Pick<IIconButtonProps, 'p' | 'm'> | undefined
>({
  web: { p: '$3', m: -13 },
  default: undefined,
});

const KIND_UI: Record<
  IEarnHistoryKind,
  { filterTestID: string; rowTestID?: string; fallbackIcon: IKeyOfIcons }
> = {
  lending: {
    filterTestID: BorrowTestIDs.historyFilterSelect,
    rowTestID: BorrowTestIDs.historyListItem,
    fallbackIcon: 'ClockTimeHistoryOutline',
  },
  vault: {
    filterTestID: 'staking-handle-select-change-select',
    fallbackIcon: 'GlobusOutline',
  },
};

const HistoryRowSkeleton = () => (
  <ListItem>
    <Skeleton h="$10" w="$10" radius="round" />
    <YStack flex={1} gap="$1">
      <Skeleton h="$4" w={120} borderRadius="$2" />
      <Skeleton h="$3" w={90} borderRadius="$2" />
    </YStack>
    <YStack alignItems="flex-end" gap="$1">
      <Skeleton h="$4" w={80} borderRadius="$2" />
      <Skeleton h="$3" w={60} borderRadius="$2" />
    </YStack>
  </ListItem>
);

const LendingHistorySkeleton = ({ hideFilter }: { hideFilter: boolean }) => (
  <YStack>
    {!hideFilter ? (
      <XStack px="$5" pb="$2">
        <XStack h="$12" alignItems="center">
          <Skeleton h="$4" w={140} borderRadius="$2" />
        </XStack>
      </XStack>
    ) : null}
    <Stack pt="$2">
      <HistoryRowSkeleton />
    </Stack>
  </YStack>
);

function EarnHistoryFilter({
  testID,
  items,
  value,
  onChange,
}: {
  testID: string;
  items: IEarnHistoryFilterItem[];
  value: string;
  onChange: (value: string) => void;
}) {
  const intl = useIntl();
  const filterLabel = intl.formatMessage({ id: ETranslations.global_filter });
  const renderTrigger = useCallback(
    ({ label }: ISelectRenderTriggerProps) => (
      // 48 tall on every platform: the 44 pt target needs no hitSlop
      <XStack
        testID={`${testID}-trigger`}
        role="button"
        aria-label={label ? `${filterLabel}, ${label}` : filterLabel}
        h="$12"
        ai="center"
        gap="$2"
      >
        <Icon name="Filter2Outline" size="$4" color="$iconSubdued" />
        <SizableText size="$bodyMd" color="$textSubdued">
          {label}
        </SizableText>
        <Icon name="ChevronDownSmallOutline" size="$4" color="$iconSubdued" />
      </XStack>
    ),
    [filterLabel, testID],
  );
  return (
    <XStack px="$5">
      <Select
        testID={testID}
        value={value}
        items={items}
        onChange={onChange}
        title={intl.formatMessage({ id: ETranslations.global_filter_by })}
        renderTrigger={renderTrigger}
      />
    </XStack>
  );
}

function RebateAddress({
  address,
  networkId,
}: {
  address: string;
  networkId?: string;
}) {
  const intl = useIntl();
  const isDesktopDesign = useIsEarnDesktopDesign();
  const handleOpen = useCallback(() => {
    void openExplorerAddressUrl({ networkId, address, openInExternal: true });
  }, [address, networkId]);
  return (
    <XStack gap="$1.5" ai="center">
      <SizableText size="$bodyMd" color="$textSubdued">
        {accountUtils.shortenAddress({
          address,
          leadingLength: 6,
          trailingLength: 6,
        })}
      </SizableText>
      <IconButton
        testID="staking-subtitle-icon-btn"
        icon="OpenOutline"
        size="small"
        variant="tertiary"
        {...(isDesktopDesign ? undefined : PHONE_WEB_LINK_TARGET)}
        aria-label={intl.formatMessage({
          id: ETranslations.global_view_in_blockchain_explorer,
        })}
        onPress={handleOpen}
      />
    </XStack>
  );
}

function EarnHistoryRowItem({
  row,
  testID,
  fallbackIcon,
  provider,
  rebate,
  onPress,
}: {
  row: IEarnHistoryRow;
  testID?: string;
  fallbackIcon: IKeyOfIcons;
  provider?: string;
  rebate?: IEarnHistoryState['rebate'];
  onPress: (row: IEarnHistoryRow) => void;
}) {
  const handlePress = useCallback(() => onPress(row), [onPress, row]);
  const subtitle = useMemo(() => {
    if (rebate) {
      return (
        <RebateAddress address={rebate.address} networkId={rebate.networkId} />
      );
    }
    const time = row.timestamp
      ? formatTime(new Date(row.timestamp), {
          hideSeconds: true,
          hideMilliseconds: true,
        })
      : '';
    const providerName = provider ? capitalizeString(provider) : '';
    if (time && providerName) {
      // The time and the protocol as two words 8 apart (D430, P438)
      return (
        <XStack gap="$2">
          <SizableText size="$bodyMd" color="$textSubdued">
            {time}
          </SizableText>
          <SizableText size="$bodyMd" color="$textSubdued">
            {providerName}
          </SizableText>
        </XStack>
      );
    }
    return time || providerName || undefined;
  }, [provider, rebate, row.timestamp]);

  return (
    <ListItem
      testID={testID}
      minHeight={ROW_HEIGHT}
      avatarProps={{
        src: row.logoURI,
        borderRadius: '$full',
        fallbackProps: {
          w: '$10',
          h: '$10',
          bg: '$bgStrong',
          justifyContent: 'center',
          alignItems: 'center',
          children: <Icon name={fallbackIcon} />,
        },
        cornerImageProps: row.networkLogoURI
          ? { src: row.networkLogoURI }
          : undefined,
      }}
      title={row.title}
      subtitle={subtitle}
      onPress={handlePress}
    >
      {row.amount !== undefined ? (
        <NumberSizeableText
          size="$bodyLgMedium"
          formatter="balance"
          color={row.direction === 'receive' ? '$textSuccess' : undefined}
          formatterOptions={{
            tokenSymbol: row.tokenSymbol,
            showPlusMinusSigns: true,
          }}
        >
          {`${row.direction === 'send' ? '-' : ''}${row.amount}`}
        </NumberSizeableText>
      ) : null}
    </ListItem>
  );
}

const keyExtractor = (row: IEarnHistoryRow) => row.key;

function EarnHistoryView({
  kind,
  title,
  alerts,
  accountId,
  provider,
  history,
}: {
  kind: IEarnHistoryKind;
  title?: string;
  alerts?: IEarnAlert[];
  accountId: string;
  provider?: string;
  history: IEarnHistoryState;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const {
    result,
    isLoading,
    run,
    filterType,
    onFilterTypeChange,
    hideFilter,
    rebate,
  } = history;
  const { filterTestID, rowTestID, fallbackIcon } = KIND_UI[kind];

  const handleRefresh = useCallback(() => {
    void run();
  }, [run]);
  // Each history keeps the loading state it had
  const LoadingSkeleton = useCallback(
    () =>
      kind === 'lending' ? (
        <LendingHistorySkeleton hideFilter={hideFilter} />
      ) : (
        <SimpleSpinnerSkeleton />
      ),
    [hideFilter, kind],
  );
  const handleRowPress = useCallback(
    (row: IEarnHistoryRow) => {
      navigation.push(EModalAssetDetailRoutes.HistoryDetails, {
        networkId: row.networkId,
        accountId,
        transactionHash: row.txHash,
        historyTx: row.historyTx,
        isAllNetworks: false,
      });
    },
    [accountId, navigation],
  );
  const renderItem = useCallback(
    ({ item }: { item: IEarnHistoryRow }) => (
      <EarnHistoryRowItem
        row={item}
        testID={rowTestID}
        fallbackIcon={fallbackIcon}
        provider={provider}
        rebate={rebate}
        onPress={handleRowPress}
      />
    ),
    [fallbackIcon, handleRowPress, provider, rebate, rowTestID],
  );
  const renderSectionHeader = useCallback(
    ({ section }: { section: IEarnHistorySection }) => (
      <SectionList.SectionHeader
        title={section.title}
        titleProps={{ color: section.isPending ? '$textCaution' : undefined }}
        justifyContent="space-between"
      />
    ),
    [],
  );
  const emptyTitle = intl.formatMessage({
    id: ETranslations.global_no_transactions_yet,
  });
  const emptyDescription = intl.formatMessage({
    id: ETranslations.global_no_transactions_yet_desc,
  });

  return (
    <Page scrollEnabled>
      <Page.Header
        title={
          title || intl.formatMessage({ id: ETranslations.global_history })
        }
      />
      <Page.Body>
        <PageFrame
          LoadingSkeleton={LoadingSkeleton}
          error={isErrorState({ result, isLoading })}
          loading={isLoadingState({ result, isLoading })}
          onRefresh={handleRefresh}
        >
          {alerts?.length ? (
            <YStack px="$5">
              <EarnAlert alerts={alerts} />
            </YStack>
          ) : null}
          {result ? (
            <YStack flex={1}>
              {!hideFilter ? (
                <EarnHistoryFilter
                  testID={filterTestID}
                  items={result.filterItems}
                  value={filterType}
                  onChange={onFilterTypeChange}
                />
              ) : null}
              <SectionList
                estimatedItemSize={ROW_HEIGHT}
                sections={result.sections}
                renderItem={renderItem}
                renderSectionHeader={renderSectionHeader}
                keyExtractor={keyExtractor}
                contentContainerStyle={{
                  pb: '$12',
                }}
                ListEmptyComponent={
                  kind === 'lending' ? (
                    <Empty
                      pt={40}
                      illustration="BookPencil"
                      title={emptyTitle}
                      description={emptyDescription}
                    />
                  ) : (
                    <Empty
                      pt={40}
                      icon="ClockTimeHistoryOutline"
                      title={emptyTitle}
                      description={emptyDescription}
                    />
                  )
                }
              />
            </YStack>
          ) : null}
        </PageFrame>
      </Page.Body>
    </Page>
  );
}

type IEarnHistoryPageProps = {
  source: IEarnHistorySource;
  title?: string;
  alerts?: IEarnAlert[];
};

function LendingHistoryPage({
  source,
  ...rest
}: Omit<IEarnHistoryPageProps, 'source'> & { source: ILendingHistoryParams }) {
  const history = useLendingHistory(source);
  return (
    <EarnHistoryView
      {...rest}
      kind="lending"
      accountId={source.accountId}
      provider={source.provider}
      history={history}
    />
  );
}

function VaultHistoryPage({
  source,
  ...rest
}: Omit<IEarnHistoryPageProps, 'source'> & { source: IVaultHistoryParams }) {
  const history = useVaultHistory(source);
  return (
    <EarnHistoryView
      {...rest}
      kind="vault"
      accountId={source.accountId}
      provider={source.provider}
      history={history}
    />
  );
}

// The one History page (P438, D430) both panels' History opens: a lending
// market's transactions or a vault's, by day, newest first
export function EarnHistoryPage({ source, ...rest }: IEarnHistoryPageProps) {
  return source.kind === 'lending' ? (
    <LendingHistoryPage {...rest} source={source} />
  ) : (
    <VaultHistoryPage {...rest} source={source} />
  );
}
