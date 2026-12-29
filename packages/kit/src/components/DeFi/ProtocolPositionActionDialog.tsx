import { Dialog, type useInPageDialog } from '@onekeyhq/components';
import LazyLoad from '@onekeyhq/shared/src/lazyLoad';
import type {
  IDeFiAsset,
  IResolvedDeFiPositionAction,
} from '@onekeyhq/shared/types/defi';

import type { IProtocolPositionActionSuccessParams } from './ProtocolPositionActionDialogShared';

export type { IProtocolPositionActionSuccessParams } from './ProtocolPositionActionDialogShared';

// The lazy content imports the shared implementation directly so its segment
// does not depend on this entry segment.
const ProtocolPositionActionAnchor = LazyLoad(async () => {
  const { ProtocolPositionActionAnchor: Component } =
    await import('./ProtocolPositionActionDialogContent');
  return { default: Component };
});

const ProtocolPositionActionAmountInput = LazyLoad(async () => {
  const { ProtocolPositionActionAmountInput: Component } =
    await import('./ProtocolPositionActionDialogContent');
  return { default: Component };
});

const ProtocolPositionActionDialogContent = LazyLoad(async () => {
  const { ProtocolPositionActionDialogContent: Component } =
    await import('./ProtocolPositionActionDialogContent');
  return { default: Component };
});

function showProtocolPositionActionDialog({
  accountId,
  networkId,
  action,
  hasRewards,
  hasDebts,
  rewardAssets,
  onSuccess,
  dialog,
}: {
  accountId: string;
  networkId: string;
  action: IResolvedDeFiPositionAction;
  hasRewards?: boolean;
  hasDebts?: boolean;
  rewardAssets?: IDeFiAsset[];
  onSuccess?: (
    params: IProtocolPositionActionSuccessParams,
  ) => void | Promise<void>;
  dialog?: ReturnType<typeof useInPageDialog>;
}) {
  const DialogInstance = dialog ?? Dialog;
  DialogInstance.show({
    showFooter: false,
    renderContent: (
      <ProtocolPositionActionDialogContent
        accountId={accountId}
        networkId={networkId}
        action={action}
        hasRewards={hasRewards}
        hasDebts={hasDebts}
        rewardAssets={rewardAssets}
        onSuccess={onSuccess}
      />
    ),
  });
}

export {
  ProtocolPositionActionAmountInput,
  ProtocolPositionActionAnchor,
  ProtocolPositionActionDialogContent,
  showProtocolPositionActionDialog,
};
