import { Button, Page } from '@onekeyhq/components';
import type { IKeylessMigrationAssetItem as IAsset } from '@onekeyhq/shared/types/keylessMigration';

import { TransferTotals } from './TransferTotals';

import type { ITransferCopy } from './transferCopy';

export function TransferResultFooter({
  copy,
  chosen,
  failedCount,
  busy,
  preparingNative,
  onRetry,
  onNative,
  onReviewAssets,
}: {
  copy: ITransferCopy;
  chosen: IAsset[];
  failedCount: number;
  busy?: boolean;
  preparingNative?: boolean;
  onRetry: (items: IAsset[]) => void;
  onNative?: () => void;
  onReviewAssets: () => void;
}) {
  // The native risk dialog already offers a route back to the full inventory.
  const retryPrimary = failedCount > 0 && !onNative;
  const review = (
    <Button
      size="medium"
      textEllipsis
      $md={{ flexGrow: 1, px: '$2' }}
      variant={retryPrimary ? 'secondary' : 'primary'}
      testID={onNative ? 'migration-native-review' : 'migration-back-to-assets'}
      disabled={busy || preparingNative}
      loading={!!preparingNative}
      onPress={onNative ?? onReviewAssets}
    >
      {onNative ? copy.continueNative : copy.reviewAssets}
    </Button>
  );
  const retry = failedCount ? (
    <Button
      size="medium"
      textEllipsis
      $md={{ flexGrow: 1, px: '$2' }}
      variant={retryPrimary ? 'primary' : 'secondary'}
      testID="keyless-migration-retry-btn"
      disabled={!chosen.length || busy}
      onPress={() => onRetry(chosen)}
    >
      {copy.retry}
    </Button>
  ) : undefined;
  return (
    <Page.FooterActions
      gap="$2"
      $md={{ px: '$4', py: '$3', minHeight: '$14' }}
      buttonContainerProps={{ justifyContent: 'flex-end', flexShrink: 0 }}
      cancelButton={retryPrimary ? review : retry}
      confirmButton={retryPrimary ? retry : review}
    >
      {failedCount ? (
        <TransferTotals items={chosen} total={failedCount} copy={copy} />
      ) : null}
    </Page.FooterActions>
  );
}
