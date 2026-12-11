import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { waitForTxFinalStatus } from '@onekeyhq/kit/src/utils/waitForTxFinalStatus';
import { getEarnSwapSpender } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnRouter.utils';
import {
  fetchEarnSwapQuote,
  prepareEarnSwap,
  readEarnSwapBalance,
} from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnRouterSwap';
import type { IApproveInfo } from '@onekeyhq/kit-bg/src/vaults/types';
import {
  ArbitrumPYUSD,
  ArbitrumSUSDai,
  ArbitrumUSDC,
  ArbitrumUSDai,
} from '@onekeyhq/shared/src/consts/addresses';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { isWalletSignRejection } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
import {
  ECheckAmountActionType,
  EInternalDappEnum,
  EInternalStakingAction,
} from '@onekeyhq/shared/types/staking';
import type { IStakeTransactionConfirmation } from '@onekeyhq/shared/types/staking';
import type {
  IFetchQuoteResult,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import {
  USD_AI_ARBITRUM_ADDRESSES,
  USD_AI_DEFAULT_USDC_FUNDING_ROUTE,
  createUSDaiFundingPlan,
  reconcileUSDaiFundingRecovery,
} from './planner';
import { runUSDaiFundingFlow } from './runner';
import {
  DEFAULT_USD_AI_ROUTE_LOGOS,
  clearUSDaiFundingRecord,
  formatUSDaiSwapProviderLabel,
  isLifiSwapQuote,
  saveUSDaiFundingRecord,
  useUSDaiFundingRecord,
} from './usdAiFundingStore';

import type {
  IUSDaiFundingAdapter,
  IUSDaiFundingRecord,
  IUSDaiFundingRecoveryDecision,
  TUSDaiFundingRoute,
} from './types';
import type { IUSDaiRouteLogos } from './usdAiFundingStore';

export type TUSDaiRoutePreference =
  | 'auto'
  | 'route_a_direct_susdai'
  | 'route_c_pyusd_mint';

const QUOTE_DEBOUNCE_MS = 350;

function toSwapToken({
  networkId,
  address,
  symbol,
  name,
  decimals,
  logoURI,
}: {
  networkId: string;
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  logoURI: string;
}): ISwapToken {
  return {
    networkId,
    contractAddress: address,
    isNative: false,
    symbol,
    name,
    decimals,
    logoURI,
  };
}

function getTokenMetaByAddress(address: string): {
  symbol: string;
  name: string;
  decimals: number;
} {
  const lower = address.toLowerCase();
  if (lower === USD_AI_ARBITRUM_ADDRESSES.usdc) {
    return { symbol: 'USDC', name: 'USD Coin', decimals: 6 };
  }
  if (lower === USD_AI_ARBITRUM_ADDRESSES.pyusd) {
    return { symbol: 'PYUSD', name: 'PayPal USD', decimals: 6 };
  }
  if (lower === USD_AI_ARBITRUM_ADDRESSES.usdAi) {
    return { symbol: 'USDai', name: 'USDai', decimals: 18 };
  }
  return { symbol: 'sUSDai', name: 'Staked USDai', decimals: 18 };
}

export function useUSDaiTokenMetadata({
  accountId,
  accountAddress,
  networkId,
  usdcLogoURI,
  usdAiLogoURI,
}: {
  accountId: string;
  accountAddress: string;
  networkId: string;
  usdcLogoURI?: string;
  usdAiLogoURI?: string;
}) {
  const [meta, setMeta] = useState<{
    logos: IUSDaiRouteLogos;
    sUSDaiPriceUsd: string;
    pyusdPriceUsd: string;
  }>(() => ({
    logos: {
      usdc: usdcLogoURI || DEFAULT_USD_AI_ROUTE_LOGOS.usdc,
      pyusd: DEFAULT_USD_AI_ROUTE_LOGOS.pyusd,
      usdAi: usdAiLogoURI || DEFAULT_USD_AI_ROUTE_LOGOS.usdAi,
      sUSDai: DEFAULT_USD_AI_ROUTE_LOGOS.sUSDai,
    },
    sUSDaiPriceUsd: '1',
    pyusdPriceUsd: '1',
  }));

  useEffect(() => {
    setMeta((prev) => ({
      ...prev,
      logos: {
        ...prev.logos,
        usdc: usdcLogoURI || prev.logos.usdc,
        usdAi: usdAiLogoURI || prev.logos.usdAi,
      },
    }));
  }, [usdcLogoURI, usdAiLogoURI]);

  useEffect(() => {
    if (!accountId || !accountAddress || !networkId) return undefined;
    let cancelled = false;
    void Promise.all([
      backgroundApiProxy.serviceSwap
        .fetchSwapTokenDetails({
          networkId,
          accountAddress,
          accountId,
          contractAddress: ArbitrumSUSDai,
          currency: USD_CURRENCY_ID,
        })
        .catch(() => undefined),
      backgroundApiProxy.serviceSwap
        .fetchSwapTokenDetails({
          networkId,
          accountAddress,
          accountId,
          contractAddress: ArbitrumPYUSD,
          currency: USD_CURRENCY_ID,
        })
        .catch(() => undefined),
    ]).then(([sUSDaiList, pyusdList]) => {
      if (cancelled) return;
      const sUSDaiDetail = sUSDaiList?.[0];
      const pyusdDetail = pyusdList?.[0];
      setMeta((prev) => ({
        logos: {
          ...prev.logos,
          sUSDai: sUSDaiDetail?.logoURI || prev.logos.sUSDai,
          pyusd: pyusdDetail?.logoURI || prev.logos.pyusd,
        },
        sUSDaiPriceUsd:
          sUSDaiDetail?.price && Number(sUSDaiDetail.price) > 0
            ? String(sUSDaiDetail.price)
            : prev.sUSDaiPriceUsd,
        pyusdPriceUsd:
          pyusdDetail?.price && Number(pyusdDetail.price) > 0
            ? String(pyusdDetail.price)
            : prev.pyusdPriceUsd,
      }));
    });
    return () => {
      cancelled = true;
    };
  }, [accountAddress, accountId, networkId]);

  return meta;
}

export function useUSDaiUsdcQuote({
  accountId,
  accountAddress,
  networkId,
  vault,
  amount,
  preferredRoute,
  logos,
  enabled,
}: {
  accountId: string;
  accountAddress: string;
  networkId: string;
  vault: string;
  amount: string;
  preferredRoute: TUSDaiRoutePreference;
  logos: IUSDaiRouteLogos;
  enabled: boolean;
}) {
  const [quoteState, setQuoteState] = useState<{
    amount: string;
    isQuoting: boolean;
    routeAQuote?: IFetchQuoteResult;
    routeCQuote?: IFetchQuoteResult;
    routeAFailed: boolean;
    routeCFailed: boolean;
    confirmation?: IStakeTransactionConfirmation;
    needsSwapApproval: boolean;
  }>({
    amount: '',
    isQuoting: false,
    routeAFailed: false,
    routeCFailed: false,
    needsSwapApproval: false,
  });

  const parsedAmount = useMemo(() => {
    const num = new BigNumber(amount || '0');
    return num.isFinite() && num.gt(0) ? num.toFixed() : '';
  }, [amount]);

  // Fetch initial zero preview so Est. annual rewards layout is hydrated immediately.
  useEffect(() => {
    if (!enabled || !accountAddress || !networkId || parsedAmount) {
      return undefined;
    }
    let cancelled = false;
    void backgroundApiProxy.serviceStaking
      .getTransactionConfirmation({
        networkId,
        provider: 'usdai',
        symbol: 'USDai',
        vault,
        accountAddress,
        action: ECheckAmountActionType.STAKING,
        amount: '0',
      })
      .then((confirmation) => {
        if (!cancelled) {
          setQuoteState((prev) =>
            prev.amount === '' ? { ...prev, confirmation } : prev,
          );
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [accountAddress, enabled, networkId, parsedAmount, vault]);

  useEffect(() => {
    if (!enabled || !parsedAmount || !accountId || !accountAddress) {
      setQuoteState((prev) => ({
        ...prev,
        amount: '',
        isQuoting: false,
        routeAQuote: undefined,
        routeCQuote: undefined,
        routeAFailed: false,
        routeCFailed: false,
        needsSwapApproval: false,
      }));
      return undefined;
    }

    const abortController = new AbortController();
    let cancelled = false;

    const timer = setTimeout(() => {
      setQuoteState((prev) => ({
        ...prev,
        amount: parsedAmount,
        isQuoting: true,
        routeAFailed: false,
        routeCFailed: false,
      }));

      const usdcSwapToken = toSwapToken({
        networkId,
        address: ArbitrumUSDC,
        symbol: 'USDC',
        name: 'USD Coin',
        decimals: 6,
        logoURI: logos.usdc,
      });
      const sUSDaiSwapToken = toSwapToken({
        networkId,
        address: ArbitrumSUSDai,
        symbol: 'sUSDai',
        name: 'Staked USDai',
        decimals: 18,
        logoURI: logos.sUSDai,
      });
      const pyusdSwapToken = toSwapToken({
        networkId,
        address: ArbitrumPYUSD,
        symbol: 'PYUSD',
        name: 'PayPal USD',
        decimals: 6,
        logoURI: logos.pyusd,
      });
      const swapAccount = {
        accountId,
        networkId,
        address: accountAddress,
      };

      const fetchRouteA =
        preferredRoute === 'route_c_pyusd_mint'
          ? Promise.resolve<IFetchQuoteResult | undefined>(undefined)
          : fetchEarnSwapQuote({
              fromToken: usdcSwapToken,
              toToken: sUSDaiSwapToken,
              amount: parsedAmount,
              account: swapAccount,
              signal: abortController.signal,
              acceptQuote: isLifiSwapQuote,
            }).catch(() => undefined);

      const fetchRouteC =
        preferredRoute === 'route_a_direct_susdai'
          ? Promise.resolve<IFetchQuoteResult | undefined>(undefined)
          : fetchEarnSwapQuote({
              fromToken: usdcSwapToken,
              toToken: pyusdSwapToken,
              amount: parsedAmount,
              account: swapAccount,
              signal: abortController.signal,
            }).catch(() => undefined);

      void Promise.all([fetchRouteA, fetchRouteC]).then(
        async ([routeAQuote, routeCQuote]) => {
          if (cancelled || abortController.signal.aborted) return;

          let chosenRoute: TUSDaiFundingRoute =
            USD_AI_DEFAULT_USDC_FUNDING_ROUTE;
          if (preferredRoute === 'route_c_pyusd_mint') {
            chosenRoute = 'route_c_pyusd_mint';
          } else if (preferredRoute === 'route_a_direct_susdai') {
            chosenRoute = 'route_a_direct_susdai';
          } else if (routeAQuote) {
            chosenRoute = USD_AI_DEFAULT_USDC_FUNDING_ROUTE;
          } else if (routeCQuote) {
            chosenRoute = 'route_c_pyusd_mint';
          }

          const confirmationAmount =
            chosenRoute === 'route_c_pyusd_mint' && routeCQuote?.toAmount
              ? routeCQuote.toAmount
              : parsedAmount;

          const activeQuote =
            chosenRoute === 'route_a_direct_susdai' ? routeAQuote : routeCQuote;
          const spender = activeQuote
            ? getEarnSwapSpender(usdcSwapToken, activeQuote)
            : null;

          const [confirmation, allowanceResp] = await Promise.all([
            backgroundApiProxy.serviceStaking
              .getTransactionConfirmation({
                networkId,
                provider: 'usdai',
                symbol: 'USDai',
                vault,
                accountAddress,
                action: ECheckAmountActionType.STAKING,
                amount: confirmationAmount,
              })
              .catch(() => undefined),
            spender
              ? backgroundApiProxy.serviceSwap
                  .fetchApproveAllowanceForDisplay({
                    accountId,
                    networkId,
                    tokenAddress: ArbitrumUSDC,
                    spenderAddress: spender,
                    walletAddress: accountAddress,
                    amount: parsedAmount,
                  })
                  .catch(() => undefined)
              : Promise.resolve(undefined),
          ]);

          if (cancelled || abortController.signal.aborted) return;

          setQuoteState({
            amount: parsedAmount,
            isQuoting: false,
            routeAQuote,
            routeCQuote,
            routeAFailed:
              preferredRoute !== 'route_c_pyusd_mint' && !routeAQuote,
            routeCFailed:
              preferredRoute !== 'route_a_direct_susdai' && !routeCQuote,
            confirmation,
            needsSwapApproval: Boolean(
              spender && allowanceResp && !allowanceResp.isApproved,
            ),
          });
        },
      );
    }, QUOTE_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      abortController.abort();
    };
  }, [
    accountAddress,
    accountId,
    enabled,
    logos.pyusd,
    logos.sUSDai,
    logos.usdc,
    networkId,
    parsedAmount,
    preferredRoute,
    vault,
  ]);

  const activeRoute: TUSDaiFundingRoute = useMemo(() => {
    if (preferredRoute === 'route_c_pyusd_mint') return 'route_c_pyusd_mint';
    if (preferredRoute === 'route_a_direct_susdai') {
      return 'route_a_direct_susdai';
    }
    if (quoteState.routeAQuote) return 'route_a_direct_susdai';
    if (quoteState.routeCQuote) return 'route_c_pyusd_mint';
    return USD_AI_DEFAULT_USDC_FUNDING_ROUTE;
  }, [preferredRoute, quoteState.routeAQuote, quoteState.routeCQuote]);

  const activeSwapQuote =
    activeRoute === 'route_a_direct_susdai'
      ? quoteState.routeAQuote
      : quoteState.routeCQuote;

  const receiveShareAmount = useMemo(() => {
    if (!parsedAmount || quoteState.amount !== parsedAmount) return '';
    if (activeRoute === 'route_a_direct_susdai') {
      const raw = quoteState.routeAQuote?.toAmount;
      if (!raw) return '';
      const num = new BigNumber(raw);
      if (!num.isFinite() || num.lte(0)) return '';
      return num
        .decimalPlaces(num.gte(1) ? 4 : 6, BigNumber.ROUND_DOWN)
        .toFixed();
    }
    return earnUtils.extractAmountFromText(
      quoteState.confirmation?.receive?.description,
    );
  }, [
    activeRoute,
    parsedAmount,
    quoteState.amount,
    quoteState.confirmation?.receive?.description,
    quoteState.routeAQuote?.toAmount,
  ]);

  const estimatedFeeUsd = useMemo(() => {
    const raw = activeSwapQuote?.fee?.estimatedFeeFiatValue;
    if (raw === undefined || raw === null) return undefined;
    const num = new BigNumber(raw);
    return num.isFinite() && num.gt(0) ? num.toFixed() : undefined;
  }, [activeSwapQuote?.fee?.estimatedFeeFiatValue]);

  const hasNoRoute =
    Boolean(parsedAmount) &&
    !quoteState.isQuoting &&
    quoteState.amount === parsedAmount &&
    !activeSwapQuote;

  return {
    activeRoute,
    activeSwapQuote,
    swapProviderLabel: formatUSDaiSwapProviderLabel(activeSwapQuote),
    receiveShareAmount,
    confirmation: quoteState.confirmation,
    estimatedFeeUsd,
    needsSwapApproval: quoteState.needsSwapApproval,
    isQuoting:
      quoteState.isQuoting ||
      (Boolean(parsedAmount) && quoteState.amount !== parsedAmount),
    hasNoRoute,
    canUseRouteA: Boolean(quoteState.routeAQuote),
    canUseRouteC: Boolean(quoteState.routeCQuote),
  };
}

export function useUSDaiFundingExecution({
  accountId,
  accountAddress,
  networkId,
  vault,
  logos,
  isPaymentIntentCurrent,
  activeSwapQuote,
  onSuccess,
}: {
  accountId: string;
  accountAddress: string;
  networkId: string;
  vault: string;
  logos: IUSDaiRouteLogos;
  isPaymentIntentCurrent: () => boolean;
  activeSwapQuote?: IFetchQuoteResult;
  onSuccess?: (result: {
    route: TUSDaiFundingRoute;
    amount: string;
    receivedAmount?: string;
    txId?: string;
  }) => void;
}) {
  const { navigationToTxConfirm } = useSignatureConfirm({
    accountId,
    networkId,
  });
  const persistedRecord = useUSDaiFundingRecord({
    accountId,
    networkId,
    vault,
  });
  const [isRunning, setIsRunning] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | undefined>();
  const [recoveryDecision, setRecoveryDecision] =
    useState<IUSDaiFundingRecoveryDecision>({ kind: 'none' });
  const mountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  // Reconcile any persisted in-progress funding session on mount / record update.
  useEffect(() => {
    if (!persistedRecord || isRunning || !accountId || !accountAddress) {
      if (!persistedRecord) {
        setRecoveryDecision({ kind: 'none' });
      }
      return undefined;
    }
    let cancelled = false;
    const swapAccount = { accountId, networkId, address: accountAddress };
    void Promise.all([
      readEarnSwapBalance({
        account: swapAccount,
        token: toSwapToken({
          networkId,
          address: ArbitrumPYUSD,
          symbol: 'PYUSD',
          name: 'PayPal USD',
          decimals: 6,
          logoURI: logos.pyusd,
        }),
      }),
      readEarnSwapBalance({
        account: swapAccount,
        token: toSwapToken({
          networkId,
          address: ArbitrumUSDai,
          symbol: 'USDai',
          name: 'USDai',
          decimals: 18,
          logoURI: logos.usdAi,
        }),
      }),
    ]).then(([pyusdBal, usdAiBal]) => {
      if (cancelled) return;
      const decision = reconcileUSDaiFundingRecovery({
        persisted: persistedRecord,
        currentAccountId: accountId,
        currentAccountAddress: accountAddress,
        currentNetworkId: networkId,
        currentPyusdBalance: pyusdBal ?? '0',
        currentUSDaiBalance: usdAiBal ?? '0',
      });
      if (decision.kind === 'completed') {
        clearUSDaiFundingRecord({ accountId, networkId, vault });
        setRecoveryDecision({ kind: 'none' });
        return;
      }
      setRecoveryDecision(decision);
    });
    return () => {
      cancelled = true;
    };
  }, [
    accountAddress,
    accountId,
    isRunning,
    logos.pyusd,
    logos.usdAi,
    networkId,
    persistedRecord,
    vault,
  ]);

  const sendTxAndAwaitBroadcast = useCallback(
    (
      confirmParams: Omit<
        Parameters<typeof navigationToTxConfirm>[0],
        'onSuccess' | 'onFail' | 'onCancel'
      >,
    ) =>
      new Promise<string>((resolve, reject) => {
        let settled = false;
        const finishResolve = (txId: string) => {
          if (settled) return;
          settled = true;
          resolve(txId);
        };
        const finishReject = (err: Error) => {
          if (settled) return;
          settled = true;
          reject(err);
        };
        void navigationToTxConfirm({
          ...confirmParams,
          onSuccess: (results) => {
            const txId = results?.at(-1)?.decodedTx?.txid;
            if (!txId) {
              finishReject(new OneKeyLocalError('Missing transaction hash'));
              return;
            }
            finishResolve(txId);
          },
          onFail: (error) => finishReject(error),
          onCancel: () =>
            finishReject(new OneKeyLocalError('Transaction cancelled')),
        }).catch((err: unknown) => {
          finishReject(
            err instanceof Error ? err : new OneKeyLocalError(String(err)),
          );
        });
      }),
    [navigationToTxConfirm],
  );

  const createAdapter = useCallback(
    (signal: AbortSignal, route: TUSDaiFundingRoute): IUSDaiFundingAdapter => {
      const swapAccount = { accountId, networkId, address: accountAddress };
      return {
        isAccountCurrent: () =>
          mountedRef.current && !signal.aborted && isPaymentIntentCurrent(),
        readTokenBalance: async ({ tokenAddress }) => {
          const meta = getTokenMetaByAddress(tokenAddress);
          const bal = await readEarnSwapBalance({
            account: swapAccount,
            token: toSwapToken({
              networkId,
              address: tokenAddress,
              symbol: meta.symbol,
              name: meta.name,
              decimals: meta.decimals,
              logoURI: '',
            }),
          });
          return bal ?? '0';
        },
        readTokenAllowance: async ({ tokenAddress, spenderAddress }) => {
          const resp =
            await backgroundApiProxy.serviceSwap.fetchApproveAllowanceForDisplay(
              {
                accountId,
                networkId,
                tokenAddress,
                spenderAddress,
                walletAddress: accountAddress,
                amount: '0',
              },
            );
          return resp?.approveAmounted ?? '0';
        },
        executeSwap: async ({ fromTokenAddress, toTokenAddress, amount }) => {
          const fromMeta = getTokenMetaByAddress(fromTokenAddress);
          const toMeta = getTokenMetaByAddress(toTokenAddress);
          const fromToken = toSwapToken({
            networkId,
            address: fromTokenAddress,
            symbol: fromMeta.symbol,
            name: fromMeta.name,
            decimals: fromMeta.decimals,
            logoURI: logos.usdc,
          });
          const toToken = toSwapToken({
            networkId,
            address: toTokenAddress,
            symbol: toMeta.symbol,
            name: toMeta.name,
            decimals: toMeta.decimals,
            logoURI:
              toTokenAddress.toLowerCase() === USD_AI_ARBITRUM_ADDRESSES.sUSDai
                ? logos.sUSDai
                : logos.pyusd,
          });
          const canReuseQuote =
            activeSwapQuote &&
            activeSwapQuote.toTokenInfo?.contractAddress?.toLowerCase() ===
              toTokenAddress.toLowerCase() &&
            new BigNumber(activeSwapQuote.fromAmount ?? '').eq(amount) &&
            (route !== 'route_a_direct_susdai' ||
              isLifiSwapQuote(activeSwapQuote));
          const quote = canReuseQuote
            ? activeSwapQuote
            : await fetchEarnSwapQuote({
                fromToken,
                toToken,
                amount,
                account: swapAccount,
                signal,
                acceptQuote:
                  route === 'route_a_direct_susdai'
                    ? isLifiSwapQuote
                    : undefined,
              });
          const prepared = await prepareEarnSwap({
            quote,
            fromToken,
            toToken,
            amount,
            account: swapAccount,
          });
          const txId = await sendTxAndAwaitBroadcast({
            isInternalSwap: true,
            preserveBatchTxIds: true,
            encodedTx: prepared.execution.encodedTx,
            approvesInfo: prepared.approvesInfo.length
              ? prepared.approvesInfo
              : undefined,
            swapInfo: prepared.execution.swapInfo,
          });
          return { txId };
        },
        executeApprove: async ({ tokenAddress, spenderAddress, amount }) => {
          const meta = getTokenMetaByAddress(tokenAddress);
          const approveInfo: IApproveInfo = {
            owner: accountAddress,
            spender: spenderAddress,
            amount,
            isMax: false,
            tokenInfo: {
              address: tokenAddress,
              decimals: meta.decimals,
              symbol: meta.symbol,
              name: meta.name,
              isNative: false,
            },
          };
          const txId = await sendTxAndAwaitBroadcast({
            approvesInfo: [approveInfo],
          });
          return { txId };
        },
        executeMintUSDai: async ({
          vault: targetVault,
          pyusdAmount,
          inputTokenAddress,
          stakeType,
        }) => {
          const res =
            await backgroundApiProxy.serviceStaking.buildStakeTransaction({
              networkId,
              accountId,
              symbol: 'USDai',
              provider: 'usdai',
              protocolVault: targetVault,
              amount: pyusdAmount,
              stakeType,
              inputTokenAddress,
              expectedAccountAddress: accountAddress,
            });
          const encodedTx =
            await backgroundApiProxy.serviceStaking.buildInternalDappTx({
              accountId,
              networkId,
              tx: res.tx,
              internalDappType: EInternalDappEnum.Staking,
            });
          const txId = await sendTxAndAwaitBroadcast({ encodedTx });
          return { txId };
        },
        executeStakeUSDai: async ({
          vault: targetVault,
          usdAiAmount,
          inputTokenAddress,
          stakeType,
        }) => {
          const res =
            await backgroundApiProxy.serviceStaking.buildStakeTransaction({
              networkId,
              accountId,
              symbol: 'USDai',
              provider: 'usdai',
              protocolVault: targetVault,
              amount: usdAiAmount,
              stakeType,
              inputTokenAddress,
              expectedAccountAddress: accountAddress,
            });
          const encodedTx =
            await backgroundApiProxy.serviceStaking.buildInternalDappTx({
              accountId,
              networkId,
              tx: res.tx,
              internalDappType: EInternalDappEnum.Staking,
              stakingAction: EInternalStakingAction.Stake,
            });
          const txId = await sendTxAndAwaitBroadcast({ encodedTx });
          return { txId, orderId: res.orderId };
        },
        waitForTxConfirmed: async ({ txId }) => {
          const status = await waitForTxFinalStatus({
            accountId,
            networkId,
            txid: txId,
            expectedAccountAddress: accountAddress,
            signal,
          });
          if (status === EOnChainHistoryTxStatus.Failed) {
            throw new OneKeyLocalError('Transaction failed onchain');
          }
          if (status !== EOnChainHistoryTxStatus.Success) {
            throw new OneKeyLocalError(
              'Transaction still pending confirmation',
            );
          }
        },
        onPersist: (nextRecord: IUSDaiFundingRecord) => {
          saveUSDaiFundingRecord(nextRecord);
        },
      };
    },
    [
      accountAddress,
      accountId,
      activeSwapQuote,
      isPaymentIntentCurrent,
      logos.pyusd,
      logos.sUSDai,
      logos.usdc,
      networkId,
      sendTxAndAwaitBroadcast,
    ],
  );

  const execute = useCallback(
    async ({
      route,
      amount,
      resumeRecord,
      resumeAmount,
    }: {
      route: TUSDaiFundingRoute;
      amount: string;
      resumeRecord?: IUSDaiFundingRecord;
      resumeAmount?: string;
    }) => {
      if (isRunning) return;
      setErrorMessage(undefined);
      setIsRunning(true);
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const initialRecord =
          resumeRecord ??
          createUSDaiFundingPlan({
            id: generateUUID(),
            route,
            accountId,
            accountAddress,
            networkId,
            vault,
            amount,
          });
        saveUSDaiFundingRecord(initialRecord);
        const completed = await runUSDaiFundingFlow({
          initialRecord,
          adapter: createAdapter(controller.signal, initialRecord.route),
          resumeAmount,
        });
        clearUSDaiFundingRecord({ accountId, networkId, vault });
        setRecoveryDecision({ kind: 'none' });
        const lastStep = completed.steps.at(-1);
        onSuccess?.({
          route: completed.route,
          amount: completed.initialAmount,
          receivedAmount: lastStep?.receivedAmount,
          txId: lastStep?.txId,
        });
      } catch (error) {
        if (!isWalletSignRejection(error)) {
          setErrorMessage(
            error instanceof Error ? error.message : String(error),
          );
        }
      } finally {
        if (mountedRef.current) {
          setIsRunning(false);
        }
      }
    },
    [
      accountAddress,
      accountId,
      createAdapter,
      isRunning,
      networkId,
      onSuccess,
      vault,
    ],
  );

  const dismissRecovery = useCallback(() => {
    clearUSDaiFundingRecord({ accountId, networkId, vault });
    setRecoveryDecision({ kind: 'none' });
    setErrorMessage(undefined);
  }, [accountId, networkId, vault]);

  return {
    persistedRecord,
    recoveryDecision,
    isRunning,
    errorMessage,
    execute,
    dismissRecovery,
  };
}
