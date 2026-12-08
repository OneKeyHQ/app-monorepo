import { memo } from 'react';

import type { IStackProps } from '@onekeyhq/components';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { useAccountData } from '@onekeyhq/kit/src/hooks/useAccountData';
import {
  IMPL_ALGO,
  IMPL_COSMOS,
  IMPL_DNX,
  IMPL_SOL,
  IMPL_STARKNET,
  IMPL_TON,
  IMPL_TRON,
  IMPL_XRP,
  IMPL_ZCASH,
} from '@onekeyhq/shared/src/engine/engineConsts';
import type { IServerNetwork } from '@onekeyhq/shared/types';

import TxExtraInfoAlgo from './ExtraInfoAlgo';
import TxExtraInfoCosmos from './ExtraInfoCosmos';
import TxExtraInfoDnx from './ExtraInfoDnx';
import TxExtraInfoSol from './ExtraInfoSol';
import TxExtraInfoStarknet from './ExtraInfoStarknet';
import TxExtraInfoTon from './ExtraInfoTon';
import TxExtraInfoTron from './ExtraInfoTron';
import TxExtraInfoXrp from './ExtraInfoXrp';
import TxExtraInfoZcash from './ExtraInfoZcash';

type IProps = {
  accountId: string;
  networkId: string;
  unsignedTxs: IUnsignedTxPro[];
  // The new page: what a chain adds reads as the page's other lines, its name at the left and its value at the right.
  isRowLayout?: boolean;
};

export function getTxExtraInfo({ impl }: { impl: string }) {
  let component:
    | ((props: {
        accountId: string;
        networkId: string;
        network: IServerNetwork;
        unsignedTxs: IUnsignedTxPro[];
        style?: IStackProps;
        isRowLayout?: boolean;
      }) => React.ReactNode | null)
    | undefined;
  switch (impl) {
    case IMPL_ZCASH:
      component = TxExtraInfoZcash;
      break;
    case IMPL_SOL:
      component = TxExtraInfoSol;
      break;
    case IMPL_TRON:
      component = TxExtraInfoTron;
      break;
    case IMPL_COSMOS:
      component = TxExtraInfoCosmos;
      break;
    case IMPL_TON:
      component = TxExtraInfoTon;
      break;
    case IMPL_DNX:
      component = TxExtraInfoDnx;
      break;
    case IMPL_XRP:
      component = TxExtraInfoXrp;
      break;
    case IMPL_ALGO:
      component = TxExtraInfoAlgo;
      break;
    case IMPL_STARKNET:
      component = TxExtraInfoStarknet;
      break;
    default:
      break;
  }

  return component;
}

function TxConfirmExtraInfo(props: IProps) {
  const { accountId, networkId, unsignedTxs, isRowLayout } = props;
  const { network } = useAccountData({ networkId });
  const TxExtraInfo = getTxExtraInfo({ impl: network?.impl ?? '' });

  if (network && TxExtraInfo) {
    return (
      <TxExtraInfo
        accountId={accountId}
        networkId={networkId}
        network={network}
        unsignedTxs={unsignedTxs}
        isRowLayout={isRowLayout}
      />
    );
  }

  return null;
}

export default memo(TxConfirmExtraInfo);
