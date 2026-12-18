import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  getLightningInvoiceNetwork,
  normalizeLightningInput,
} from '@onekeyhq/shared/src/utils/lnUrlUtils';
import { EQRCodeHandlerType } from '@onekeyhq/shared/types/qrCode';

import type { ILightningNetworkValue, IQRCodeHandler } from '../type';

const lightningNetwork: IQRCodeHandler<ILightningNetworkValue> = async (
  value,
  options,
) => {
  if (!value) {
    return null;
  }
  const address = normalizeLightningInput(value);
  const invoiceNetwork = getLightningInvoiceNetwork(address);
  if (!invoiceNetwork) {
    return null;
  }

  const networkIds = getNetworkIdsMap();
  const network = await options?.backgroundApi?.serviceNetwork?.getNetwork?.({
    networkId:
      invoiceNetwork === 'testnet'
        ? networkIds.tlightning
        : networkIds.lightning,
  });

  return {
    type: EQRCodeHandlerType.LIGHTNING_NETWORK,
    data: {
      address,
      network,
    },
  };
};

export default lightningNetwork;
