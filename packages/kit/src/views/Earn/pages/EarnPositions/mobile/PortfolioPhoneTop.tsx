import { useIntl } from 'react-intl';

import {
  IconButton,
  Popover,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { formatSharePercent } from '../../../components/desktopHome/earnDesktopHome.utils';
import { usePortfolioValueShares } from '../desktop/EarnPortfolioOverview';

import type { IEarnProtocolView } from './earnPositionModel';
import type {
  IEarnDesktopShare,
  IEarnDesktopShares,
} from '../../../components/desktopHome/earnDesktopHome.utils';

// The home's split's lightness steps, the biggest share brightest: color on
// these pages means status, so the logos tell the protocols apart
const SHARE_COLORS = ['$neutral11', '$neutral9', '$neutral7'] as const;
const REST_SHARE_COLOR = '$neutral5';
type IShareColor = (typeof SHARE_COLORS)[number] | typeof REST_SHARE_COLOR;
const BAR_HEIGHT = 6;
// A share that rounds to nothing still shows
const MIN_SEGMENT_WIDTH = 4;

type IShareEntry = {
  key: string;
  name: string;
  logoURI?: string;
  value: number;
  percent: number;
  color: IShareColor;
};

/**
 * Rewards' figure in its tab, after the name (P150, P159): what Rewards
 * holds, masked with the other amounts. On the Rewards tab an info button
 * after it says what Rewards counts, in the phone's small sheet
 */
export function PortfolioPhoneRewardsFigure({
  value,
  isLoading,
  showInfo,
}: {
  value: string;
  /** Unknown yet: no figure rather than a false zero */
  isLoading: boolean;
  showInfo: boolean;
}) {
  const intl = useIntl();
  const [settings] = useSettingsPersistAtom();
  const label = intl.formatMessage({
    id: ETranslations.referral_earnings__title,
  });
  return (
    <XStack ai="center" gap="$2">
      {isLoading ? null : (
        <YStack testID="earn-my-portfolio-tab-rewards-figure">
          <NumberSizeableTextWrapper
            hideValue
            size="$bodyLgMedium"
            color="$textSubdued"
            formatter="value"
            formatterOptions={{ currency: settings.currencyInfo.symbol }}
            numberOfLines={1}
          >
            {value}
          </NumberSizeableTextWrapper>
        </YStack>
      )}
      {showInfo ? (
        // Its own room, so the tab keeps its height
        <Stack my="$-1">
          <Popover
            title={label}
            placement="bottom-start"
            renderTrigger={
              <IconButton
                testID="earn-my-portfolio-rewards-info"
                aria-label={intl.formatMessage({
                  id: ETranslations.global_info,
                })}
                variant="tertiary"
                size="small"
                icon="InfoCircleOutline"
              />
            }
            renderContent={
              <SizableText px="$pagePadding" py="$4">
                {intl.formatMessage({
                  id: ETranslations.defi_claimable_rewards,
                })}
              </SizableText>
            }
          />
        </Stack>
      ) : null}
    </XStack>
  );
}

function ShareSheetRow({
  share,
  currency,
}: {
  share: IEarnDesktopShare;
  currency: string;
}) {
  return (
    <XStack ai="center" gap="$3" h={56}>
      <Token size="md" tokenImageUri={share.logoURI} />
      <SizableText size="$bodyLgMedium" flex={1} numberOfLines={1}>
        {share.name}
      </SizableText>
      <YStack ai="flex-end">
        <SizableText size="$bodyLgMedium">
          {formatSharePercent(share.percent)}
        </SizableText>
        <NumberSizeableTextWrapper
          hideValue
          size="$bodyMd"
          color="$textSubdued"
          formatter="value"
          formatterOptions={{ currency }}
          numberOfLines={1}
        >
          {String(share.value)}
        </NumberSizeableTextWrapper>
      </YStack>
    </XStack>
  );
}

/**
 * DeFi Assets split by protocol under the filter (P150; D385, D386): the
 * home's bar, thin, and its legend, the biggest three by name and the rest
 * as "N more". A press on either lists every protocol with its share and
 * value (P163). Shares stay when amounts are hidden (P161). With nothing
 * valued yet the bar stays, empty (P157, P406)
 */
export function PortfolioPhoneShares({
  protocols,
}: {
  /** the protocol cards shown, after the network filter */
  protocols: IEarnProtocolView[];
}) {
  const shares = usePortfolioValueShares(protocols);
  return <PortfolioPhoneSharesBar shares={shares} />;
}

/**
 * The split bar and its legend for given shares: My portfolio's (P150) and
 * the phone home's hero (P470), each under its own test IDs
 */
export function PortfolioPhoneSharesBar({
  shares,
  testIDPrefix = 'earn-my-portfolio',
}: {
  shares: IEarnDesktopShares;
  testIDPrefix?: string;
}) {
  const intl = useIntl();
  const [settings] = useSettingsPersistAtom();
  if (!shares.top.length) {
    return (
      <Stack
        testID={`${testIDPrefix}-shares-empty`}
        h={BAR_HEIGHT}
        borderRadius="$full"
        bg="$bgStrong"
        aria-hidden
        pointerEvents="none"
      />
    );
  }
  const entries: IShareEntry[] = shares.top.map((share, index) => ({
    key: share.key,
    name: share.name,
    logoURI: share.logoURI,
    value: share.value,
    percent: share.percent,
    color: SHARE_COLORS[index] ?? REST_SHARE_COLOR,
  }));
  if (shares.rest?.count) {
    entries.push({
      key: 'rest',
      name: intl.formatMessage(
        { id: ETranslations.earn_more__desc },
        { count: shares.rest.count },
      ),
      value: shares.rest.items.reduce((sum, item) => sum + item.value, 0),
      percent: shares.rest.percent,
      color: REST_SHARE_COLOR,
    });
  }
  const title = intl.formatMessage({ id: ETranslations.earn_protocols });
  return (
    <Popover
      title={title}
      renderTrigger={
        <YStack
          testID={`${testIDPrefix}-shares`}
          role="button"
          aria-label={title}
          cursor="pointer"
          userSelect="none"
        >
          <XStack h={BAR_HEIGHT} gap="$1">
            {/* A sum of grow factors below 1 leaves part of the track unused. */}
            {entries.map((entry) => (
              <Stack
                key={entry.key}
                flexGrow={entry.value / shares.total}
                flexBasis={0}
                minWidth={MIN_SEGMENT_WIDTH}
                borderRadius="$full"
                bg={entry.color}
              />
            ))}
          </XStack>
          <XStack mt="$3" jc="space-between" gap="$2">
            {entries.map((entry) => (
              <YStack
                key={entry.key}
                testID={`${testIDPrefix}-share-${entry.key}`}
                gap="$1"
                flexShrink={1}
                minWidth={0}
              >
                <XStack ai="center" gap="$1" minWidth={0}>
                  {entry.logoURI ? (
                    <Token size="xxs" tokenImageUri={entry.logoURI} />
                  ) : null}
                  <SizableText
                    size="$bodyMd"
                    color="$textSubdued"
                    numberOfLines={1}
                    flexShrink={1}
                  >
                    {entry.name}
                  </SizableText>
                </XStack>
                <SizableText size="$bodyMdMedium">
                  {formatSharePercent(entry.percent)}
                </SizableText>
              </YStack>
            ))}
          </XStack>
        </YStack>
      }
      renderContent={
        <YStack px="$pagePadding" pb="$4">
          {[...shares.top, ...(shares.rest?.items ?? [])].map((share) => (
            <ShareSheetRow
              key={share.key}
              share={share}
              currency={settings.currencyInfo.symbol}
            />
          ))}
        </YStack>
      }
    />
  );
}
