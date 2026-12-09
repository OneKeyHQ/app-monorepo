import { memo, useCallback } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import { SizableText, XStack, YStack } from '@onekeyhq/components';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import type { IEarnAvailableAsset } from '@onekeyhq/shared/types/earn';

import { EARN_PHONE_MAX_CONTENT_WIDTH } from '../../pages/EarnRouter/phone/EarnSheetPhoneLayout';
import { AprText } from '../AprText';
import { renderEarnBonusMark } from '../desktopHome/renderEarnBonusMark';

import type {
  IEarnDesktopNetworkView,
  IEarnHomeListRow,
} from '../desktopHome/earnDesktopHome.utils';

const formatApr = (value: number) => `${value.toFixed(2)}%`;

// With a network picked: the rate of the offers there alone, in the color
// they give it; a dash where nothing there pays
function NetworkAprText({
  asset,
  view,
}: {
  asset: IEarnAvailableAsset;
  view: IEarnDesktopNetworkView;
}) {
  const { aprRange } = view;
  if (!aprRange) {
    return (
      <SizableText size="$bodyLgMedium" color="$textSubdued">
        -
      </SizableText>
    );
  }
  const min = formatApr(aprRange.min);
  const max = formatApr(aprRange.max);
  return (
    <AprText
      hideSuffix
      asset={{
        aprWithoutFee: max,
        rewardUnit: asset.rewardUnit,
        aprInfo: {
          normal: {
            text: min === max ? max : `${min} - ${max}`,
            color: view.aprColor,
          },
        },
      }}
    />
  );
}

/**
 * A token of the phone home's Earn tab (P400): its logo, its symbol and a
 * bonus's mark, what the account deposited in it (masked with every amount)
 * or Fixed rate, and its rate. A press opens the Earn panel on its best
 * offer (P410, P250)
 */
function BasicEarnPhoneTokenRow({
  row,
  view,
  showsFixedRate,
  onPress,
}: {
  row: IEarnHomeListRow;
  /** With a network picked: the row's rate and badges there */
  view?: IEarnDesktopNetworkView;
  /** Off under Fixed Income, where every row would say it */
  showsFixedRate: boolean;
  onPress: (row: IEarnHomeListRow) => void;
}) {
  const intl = useIntl();
  const [settings] = useSettingsPersistAtom();
  const { asset } = row;
  const handlePress = useCallback(() => onPress(row), [onPress, row]);
  let detail: ReactNode = null;
  if (row.isFixedRate) {
    detail = showsFixedRate ? (
      <SizableText size="$bodyMd" color="$textSubdued">
        {intl.formatMessage({ id: ETranslations.defi_fixed_rate })}
      </SizableText>
    ) : null;
  } else if (row.depositedFiatValue > 0) {
    detail = (
      <XStack ai="center" gap="$1">
        <SizableText size="$bodyMd" color="$textSubdued">
          {intl.formatMessage({ id: ETranslations.earn_deposited })}
        </SizableText>
        <NumberSizeableTextWrapper
          hideValue
          size="$bodyMd"
          color="$textSubdued"
          formatter="value"
          formatterOptions={{ currency: settings.currencyInfo.symbol }}
        >
          {row.depositedFiatValue}
        </NumberSizeableTextWrapper>
      </XStack>
    );
  }
  return (
    <XStack
      testID={`earn-phone-row-${row.key}`}
      role="button"
      // The home's column on a wide screen (12-06 Q6)
      w="100%"
      maxWidth={EARN_PHONE_MAX_CONTENT_WIDTH}
      alignSelf="center"
      ai="center"
      gap="$3"
      minHeight="$11"
      py="$2"
      px="$pagePadding"
      userSelect="none"
      pressStyle={{ bg: '$bgActive' }}
      onPress={handlePress}
    >
      <Token size="md" tokenImageUri={asset.logoURI} symbol={asset.symbol} />
      <YStack flex={1} minWidth={0}>
        <XStack ai="center" gap="$2" minWidth={0}>
          <SizableText size="$bodyLgMedium" numberOfLines={1} flexShrink={1}>
            {earnUtils.getDisplaySymbol(asset)}
          </SizableText>
          {renderEarnBonusMark(view ? view.badges : asset.badges)}
        </XStack>
        {detail}
      </YStack>
      <XStack flexShrink={0}>
        {view ? (
          <NetworkAprText asset={asset} view={view} />
        ) : (
          <AprText asset={asset} hideSuffix />
        )}
      </XStack>
    </XStack>
  );
}

export const EarnPhoneTokenRow = memo(BasicEarnPhoneTokenRow);
