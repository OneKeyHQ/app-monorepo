import { Button, XStack, useDialogInstance } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { openUrlInApp } from '@onekeyhq/shared/src/utils/openUrlUtils';

export function CollectionRenaissActions({ tokenId }: { tokenId: string }) {
  const dialog = useDialogInstance();
  const openRenaiss = async (url: string) => {
    if (platformEnv.isNative || platformEnv.isDesktop) await dialog.close();
    openUrlInApp(url, 'Renaiss', { enableDappBridge: true });
  };

  return (
    <XStack
      width="100%"
      px="$5"
      pt="$2"
      pb="$4"
      gap="$2"
      borderTopWidth={1}
      borderColor="$borderSubdued"
    >
      <Button
        testID="gacha-redeem-card"
        flex={1}
        size="large"
        variant="primary"
        onPress={() => openRenaiss('https://redeem.renaiss.xyz/')}
      >
        兑换实体卡
      </Button>
      <Button
        testID="gacha-list-card"
        flex={1}
        size="large"
        onPress={() =>
          openRenaiss(
            `https://www.renaiss.xyz/card/${encodeURIComponent(tokenId)}`,
          )
        }
      >
        去挂单
      </Button>
    </XStack>
  );
}
