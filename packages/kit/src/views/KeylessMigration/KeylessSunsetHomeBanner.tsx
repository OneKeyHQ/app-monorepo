import { memo, useMemo } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Icon,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import {
  useKeylessSunsetConfig,
  useKeylessWalletIsSunset,
} from '@onekeyhq/kit/src/components/KeylessWallet/useKeylessWallet';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import { useOpenKeylessMigration } from './useOpenKeylessMigration';

function BaseKeylessSunsetHomeBanner() {
  const intl = useIntl();
  const isZh = intl.locale.toLowerCase().startsWith('zh');
  const isKeylessSunset = useKeylessWalletIsSunset();
  const sunsetConfig = useKeylessSunsetConfig();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { openKeylessMigration } = useOpenKeylessMigration();

  const walletId = activeAccount?.wallet?.id;
  const isKeyless = Boolean(
    walletId && accountUtils.isKeylessWallet({ walletId }),
  );

  const remainingDays = useMemo(() => {
    if (!sunsetConfig?.sunsetTimestamp) {
      return undefined;
    }
    const diffMs = sunsetConfig.sunsetTimestamp - Date.now();
    if (diffMs <= 0) return 0;
    return Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  }, [sunsetConfig?.sunsetTimestamp]);

  if (!isKeylessSunset || !isKeyless || !walletId) {
    return null;
  }

  const isRetired = sunsetConfig?.phase === EKeylessSunsetPhase.Retired;
  let title: string;
  if (isRetired) {
    title = isZh
      ? 'Keyless 云端恢复已下线'
      : 'Keyless cloud recovery has retired';
  } else if (isZh) {
    title =
      remainingDays !== undefined
        ? `Keyless 钱包将于 ${remainingDays} 天后下线`
        : 'Keyless 钱包即将下线';
  } else {
    title =
      remainingDays !== undefined
        ? `Keyless wallet sunsets in ${remainingDays} days`
        : 'Keyless wallet is being retired';
  }

  let subtitle: string;
  if (isRetired) {
    subtitle = isZh
      ? '当前钱包仅支持转出，请立即一键转移全部资产至新钱包。'
      : 'Send-only mode active. Transfer all assets to a new wallet now.';
  } else {
    subtitle = isZh
      ? '收款功能已停用，请尽快一键转移全部资产至软件或硬件钱包。'
      : 'Receiving is disabled. Transfer your assets to a software or hardware wallet.';
  }

  return (
    <YStack px="$pagePadding" pt="$3" testID="keyless-sunset-home-banner">
      <XStack
        bg="$bgCautionSubdued"
        borderColor="$borderCaution"
        borderWidth={1}
        borderRadius="$3"
        p="$3"
        gap="$3"
        alignItems="center"
      >
        <Icon name="ErrorOutline" color="$iconCaution" size="$5" />
        <YStack flex={1} gap="$0.5">
          <SizableText size="$bodyMdMedium" color="$text">
            {title}
          </SizableText>
          <SizableText size="$bodySm" color="$textSubdued">
            {subtitle}
          </SizableText>
        </YStack>
        <Button
          size="small"
          variant="primary"
          testID="keyless-sunset-home-banner-cta"
          onPress={() => {
            void openKeylessMigration({ sourceWalletId: walletId });
          }}
        >
          {isZh ? '一键转移资产' : 'Transfer Assets'}
        </Button>
      </XStack>
    </YStack>
  );
}

export const KeylessSunsetHomeBanner = memo(BaseKeylessSunsetHomeBanner);
KeylessSunsetHomeBanner.displayName = 'KeylessSunsetHomeBanner';
