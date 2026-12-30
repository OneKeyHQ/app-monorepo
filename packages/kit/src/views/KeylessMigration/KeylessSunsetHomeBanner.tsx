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

import { getKeylessSunsetCopy } from './keylessSunsetCopy';
import { useOpenKeylessMigration } from './useOpenKeylessMigration';

function BaseKeylessSunsetHomeBanner() {
  const intl = useIntl();
  const isKeylessSunset = useKeylessWalletIsSunset();
  const sunsetConfig = useKeylessSunsetConfig();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { openKeylessMigration } = useOpenKeylessMigration();

  const walletId = activeAccount?.wallet?.id;
  const isKeyless = Boolean(
    walletId && accountUtils.isKeylessWallet({ walletId }),
  );

  const copy = useMemo(
    () =>
      getKeylessSunsetCopy({
        locale: intl.locale,
        phase: sunsetConfig?.phase,
        sunsetTimestamp: sunsetConfig?.sunsetTimestamp,
      }),
    [intl.locale, sunsetConfig?.phase, sunsetConfig?.sunsetTimestamp],
  );

  if (!isKeylessSunset || !isKeyless || !walletId) {
    return null;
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
            {copy.title}
          </SizableText>
          <SizableText size="$bodySm" color="$textSubdued">
            {copy.description}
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
          {copy.transferButtonText}
        </Button>
      </XStack>
    </YStack>
  );
}

export const KeylessSunsetHomeBanner = memo(BaseKeylessSunsetHomeBanner);
KeylessSunsetHomeBanner.displayName = 'KeylessSunsetHomeBanner';
