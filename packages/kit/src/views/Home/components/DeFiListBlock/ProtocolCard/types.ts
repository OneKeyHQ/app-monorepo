import type { IProtocolPositionProviderDisplayInfo } from '@onekeyhq/kit/src/components/DeFi/ProtocolPositionActionButton';
import type { IProtocolPositionActionSuccessParams } from '@onekeyhq/kit/src/components/DeFi/ProtocolPositionActionDialog';
import type {
  IDeFiProtocolDisplayInfo,
  ILocalizedProtocolCategoryGroup,
} from '@onekeyhq/kit/src/utils/defiPositionUtils';
import type {
  IDeFiProtocol,
  IDeFiSupportedProtocolAction,
} from '@onekeyhq/shared/types/defi';

export type IProtocolCardHandle = {
  expand: () => void;
  collapse: () => void;
  getAnchor: () => HTMLElement | null;
};

export type IProtocolCardProps = {
  accountId?: string;
  indexedAccountId?: string;
  protocol: IDeFiProtocol;
  protocolDisplayInfo: IDeFiProtocolDisplayInfo;
  providerDisplayInfo?: IProtocolPositionProviderDisplayInfo;
  isAllNetworks?: boolean;
  currencySymbol: string;
  positionCountText: string;
  priceUnavailableLabel: string;
  partialPriceUnavailableLabel: string;
  categoryGroups: ILocalizedProtocolCategoryGroup[];
  supportedActions: IDeFiSupportedProtocolAction[];
  onActionSuccess?: (
    params: IProtocolPositionActionSuccessParams,
  ) => void | Promise<void>;
};
