import { addHexPrefix, isValidAddress } from '@ethereumjs/util';
import { cloneDeep, isNil } from 'lodash';

import type { IEncodedTxEvm } from '@onekeyhq/core/src/chains/evm/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import numberUtils from '@onekeyhq/shared/src/utils/numberUtils';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';

import type {
  ISignMessageParams,
  ISignTransactionParams,
} from '../../../vaults/types';

function parseSendTransactionParams({
  params,
}: {
  params: ISignTransactionParams;
}) {
  const { signOnly } = params;
  if (signOnly) {
    throw new OneKeyLocalError(
      'KeyringExternal signTransaction ERROR: signOnly not supported for WalletConnect.',
    );
  }

  const method: 'eth_signTransaction' | 'eth_sendTransaction' = signOnly
    ? 'eth_signTransaction'
    : 'eth_sendTransaction';
  const tx = cloneDeep(params.unsignedTx.encodedTx as IEncodedTxEvm);
  // TODO remove number nonce cause Metamask throw error: 'e.startsWith is not a function'
  if (!isNil(tx.nonce)) {
    tx.nonce = numberUtils.numberToHex(tx.nonce);
  }
  const callParams = [tx];

  return {
    method,
    callParams,
  };
}

function isSigningAddress(value: unknown) {
  return typeof value === 'string' && isValidAddress(addHexPrefix(value));
}

function parseSignMessageParams({
  params,
}: {
  params: Pick<ISignMessageParams, 'messages'>;
}) {
  const firstMessageInfo = params.messages[0];

  let method:
    | 'personal_sign'
    | 'eth_sign'
    | 'eth_signTypedData'
    | 'eth_signTypedData_v3'
    | 'eth_signTypedData_v4'
    | undefined;
  if (firstMessageInfo.type === EMessageTypesEth.PERSONAL_SIGN) {
    method = 'personal_sign';
  } else if (firstMessageInfo.type === EMessageTypesEth.ETH_SIGN) {
    method = 'eth_sign';
  } else if (firstMessageInfo.type === EMessageTypesEth.TYPED_DATA_V1) {
    method = 'eth_signTypedData';
  } else if (firstMessageInfo.type === EMessageTypesEth.TYPED_DATA_V3) {
    method = 'eth_signTypedData_v3';
  } else if (firstMessageInfo.type === EMessageTypesEth.TYPED_DATA_V4) {
    method = 'eth_signTypedData_v4';
  }

  const callParams = firstMessageInfo?.payload || [];

  if (!method) {
    throw new OneKeyLocalError(
      `KeyringExternal signMessage ERROR: method not support, ${firstMessageInfo.type}`,
    );
  }
  let messageData: unknown;
  if (Array.isArray(callParams)) {
    const [first, second] = callParams as unknown[];
    if (method === 'personal_sign') {
      messageData = first;
    } else if (method === 'eth_sign') {
      messageData = second;
    } else if (isSigningAddress(first)) {
      messageData = second;
    } else if (isSigningAddress(second)) {
      // The legacy typed-data RPC accepts data first and can select V4.
      messageData = first;
    }
  }
  return {
    method,
    callParams,
    messageData,
  };
}

export default {
  parseSendTransactionParams,
  parseSignMessageParams,
};
