import { useCallback, useEffect, useMemo, useRef } from 'react';

import BigNumber from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { IMPL_EVM } from '@onekeyhq/shared/src/engine/engineConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';

import { formatUsdtAmount } from './formatUsdtAmount';
import { networks, permit2, useRenaissNetwork } from './renaissNetwork';

import type { IEIP712TypedData } from './renaissCheckout';
import type { IRenaissNetwork } from './renaissNetwork';
import type { Interface } from '@ethersproject/abi';

let usdtAbi: Interface | undefined;
async function getUsdtAbi() {
  if (!usdtAbi) {
    const { Interface: AbiInterface } = await import('@ethersproject/abi');
    usdtAbi = new AbiInterface([
      'function balanceOf(address owner) view returns(uint256)',
      'function allowance(address owner,address spender) view returns(uint256)',
    ]);
  }
  return usdtAbi;
}

async function readUsdtAmount(
  network: IRenaissNetwork,
  owner: string,
  method: 'balanceOf' | 'allowance',
) {
  const { chainId, usdt } = networks[network];
  const abi = await getUsdtAbi();
  const [response] = await backgroundApiProxy.serviceDApp.proxyRPCCall<unknown>(
    {
      networkId: `evm--${chainId}`,
      origin: 'onekey://renaiss',
      // Preset networks return the JSON-RPC envelope intact across the native bridge.
      skipParseResponse: true,
      request: {
        id: 1,
        jsonrpc: '2.0',
        method: 'eth_call',
        params: [
          {
            to: usdt,
            data: abi.encodeFunctionData(
              method,
              method === 'balanceOf' ? [owner] : [owner, permit2],
            ),
          },
          'latest',
        ],
      },
    },
  );
  const raw =
    response &&
    typeof response === 'object' &&
    'jsonrpc' in response &&
    response.jsonrpc === '2.0' &&
    'id' in response &&
    response.id === 1 &&
    !('error' in response) &&
    'result' in response
      ? response.result
      : response;
  if (typeof raw !== 'string' || !/^0x[\da-f]{64}$/i.test(raw))
    throw new OneKeyLocalError(
      method === 'balanceOf' ? '无法读取 USDT 余额' : '无法读取 USDT 授权额度',
    );
  return new BigNumber(raw.slice(2), 16);
}

export function useRenaissUsdtBalance(network: IRenaissNetwork, owner: string) {
  const { result, run } = usePromiseResult(
    async () => {
      if (!owner) return undefined;
      const raw = await readUsdtAmount(network, owner, 'balanceOf');
      return { network, owner, balance: formatUsdtAmount(raw) };
    },
    [network, owner],
    {
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
      undefinedResultIfError: true,
    },
  );
  return {
    balance:
      result?.owner === owner && result.network === network
        ? result.balance
        : undefined,
    refresh: run,
  };
}

export function useRenaissAccount() {
  const network = useRenaissNetwork();
  const networkId = `evm--${networks[network].chainId}`;
  const { activeAccount } = useActiveAccount({ num: 0 });
  const home = activeAccount.account;
  const ready = activeAccount.ready;
  const direct =
    ready &&
    home?.impl === IMPL_EVM &&
    home.address &&
    accountUtils.isAccountCompatibleWithNetwork({ account: home, networkId }) &&
    (!('connectedAddresses' in home) ||
      home.addressDetail.networkId === networkId)
      ? home
      : undefined;
  const indexedAccountId =
    activeAccount.indexedAccount?.id ?? home?.indexedAccountId;
  const homeAccountId = home?.id;
  const lookup = useMemo(
    () =>
      ready && !direct && (indexedAccountId || homeAccountId)
        ? {
            indexedAccountId,
            accountId: indexedAccountId ? undefined : homeAccountId,
            networkId,
          }
        : undefined,
    [ready, direct, indexedAccountId, homeAccountId, networkId],
  );
  const { result } = usePromiseResult(async () => {
    if (!lookup) return undefined;
    try {
      const deriveType =
        await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork({
          networkId: lookup.networkId,
        });
      const account = await backgroundApiProxy.serviceAccount.getNetworkAccount(
        {
          ...lookup,
          deriveType,
        },
      );
      return { lookup, account };
    } catch {
      return { lookup, account: undefined };
    }
  }, [lookup]);
  const account =
    direct ?? (result?.lookup === lookup ? result?.account : undefined);
  const owner =
    account && /^0x[0-9a-f]{40}$/i.test(account.address) ? account.address : '';
  const accountId = account?.id ?? '';
  const identity = [networkId, accountId, owner].join(':');
  const loading = !ready || Boolean(lookup && result?.lookup !== lookup);
  const walletId = activeAccount.wallet?.id ?? '';
  const resolvedIndexedAccountId = indexedAccountId ?? '';
  return useMemo(
    () => ({
      network,
      networkId,
      accountId,
      indexedAccountId: resolvedIndexedAccountId,
      walletId,
      owner,
      identity,
      loading,
    }),
    [
      network,
      networkId,
      accountId,
      resolvedIndexedAccountId,
      walletId,
      owner,
      identity,
      loading,
    ],
  );
}

export function useRenaissWallet() {
  const account = useRenaissAccount();
  const { network, networkId, accountId, owner, identity } = account;
  const cfg = networks[network];
  const current = useRef(identity);
  current.current = identity;
  useEffect(() => {
    current.current = identity;
    return () => {
      current.current = '';
    };
  }, [identity]);
  const { navigationToMessageConfirmAsync, navigationToTxConfirm } =
    useSignatureConfirm({
      accountId,
      networkId,
    });
  const check = useCallback(() => {
    if (!owner || !accountId)
      throw new OneKeyLocalError('当前首页账户没有可用的 EVM 地址。');
    if (current.current !== identity)
      throw new OneKeyLocalError('钱包账户或网络已更改，请重新确认。');
  }, [owner, accountId, identity]);
  const approve = useCallback(
    async (total: string) => {
      async function sufficient() {
        check();
        return (await readUsdtAmount(network, owner, 'allowance')).gte(total);
      }
      if (await sufficient()) return false;
      check();
      await new Promise<void>((resolve, reject) => {
        void navigationToTxConfirm({
          onBeforeSend: check,
          approvesInfo: [
            {
              owner,
              spender: permit2,
              amount: formatUsdtAmount(total),
              isMax: false,
              tokenInfo: {
                address: cfg.usdt,
                decimals: 18,
                symbol: 'USDT',
                name: 'USDT',
                isNative: false,
              },
            },
          ],
          onSuccess: () => resolve(),
          onFail: reject,
          onConfirmationFail: reject,
          onCancel: () => reject(new OneKeyLocalError('已取消 USDT 授权')),
        }).catch(reject);
      });
      const until = Date.now() + 120_000;
      do {
        if (await sufficient()) return true;
        await timerUtils.wait(1500);
      } while (Date.now() < until);
      throw new OneKeyLocalError('USDT 授权尚未确认，请稍后重试。');
    },
    [check, network, owner, navigationToTxConfirm, cfg.usdt],
  );
  const sign = useCallback(
    async (typed: IEIP712TypedData) => {
      check();
      const message = stringUtils.stableStringify({
        ...typed,
        types: {
          ...typed.types,
          EIP712Domain: [
            { name: 'name', type: 'string' },
            ...(typed.domain.version
              ? [{ name: 'version', type: 'string' }]
              : []),
            { name: 'chainId', type: 'uint256' },
            { name: 'verifyingContract', type: 'address' },
          ],
        },
      });
      return navigationToMessageConfirmAsync({
        accountId,
        networkId,
        unsignedMessage: {
          type: EMessageTypesEth.TYPED_DATA_V4,
          message,
          payload: [owner, message],
        },
      });
    },
    [check, navigationToMessageConfirmAsync, accountId, networkId, owner],
  );
  return useMemo(
    () => ({ ...account, check, approve, sign }),
    [account, check, approve, sign],
  );
}
