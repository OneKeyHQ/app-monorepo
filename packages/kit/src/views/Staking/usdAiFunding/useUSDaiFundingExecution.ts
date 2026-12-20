import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import {
  getEarnSwapDepositAmount,
  getEarnSwapFee,
  getEarnSwapSpender,
} from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnRouter.utils';
import {
  confirmEarnSwap,
  fetchEarnSwapQuote,
  prepareEarnSwap,
  readEarnSwapBalance,
} from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnRouterSwap';
import {
  ArbitrumPYUSD,
  ArbitrumSUSDai,
  ArbitrumUSDC,
} from '@onekeyhq/shared/src/consts/addresses';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import {
  isRequestCanceledError,
  isWalletSignRejection,
} from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import { ECheckAmountActionType } from '@onekeyhq/shared/types/staking';
import type { IStakeTransactionConfirmation } from '@onekeyhq/shared/types/staking';
import type {
  IFetchQuoteResult,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import {
  holdEarnFundingSend,
  listEarnFundingGroup,
  refreshEarnFunding,
  releaseEarnFunding,
  reserveEarnFunding,
  useEarnFundingGroup,
} from '../../Earn/pages/EarnRouter/earnFundingRegistry';
import {
  createEarnSwapRecovery,
  persistEarnSwapHistory,
} from '../../Earn/pages/EarnRouter/earnRouterSwapHistory';
import { isTaskAccountCurrent } from '../../Earn/tasks/taskAccount';

import {
  USD_AI_ARBITRUM_ADDRESSES,
  USD_AI_DEFAULT_USDC_FUNDING_ROUTE,
  USD_AI_FUNDING_SWAP_SOURCE,
  USD_AI_SHARE_TOKEN_METADATA,
  createUSDaiFundingPlan,
} from './planner';
import { runUSDaiFundingFlow } from './runner';
import {
  DEFAULT_USD_AI_ROUTE_LOGOS,
  formatUSDaiSwapProviderLabel,
  getUSDaiProgress,
  isLifiSwapQuote,
  usdAiGroup,
  usdAiScope,
} from './usdAiFundingStore';
import { USDaiCancelled, sendUSDaiContinuation } from './usdAiSend';
import { pendingFunding, settleUSDaiStep } from './usdAiSettlement';

import type {
  IUSDaiFundingAdapter,
  IUSDaiFundingChecks,
  IUSDaiFundingRecord,
  TUSDaiFundingRoute,
  TUSDaiFundingStepKind,
} from './types';
import type { IUSDaiRouteLogos } from './usdAiFundingStore';

export type TUSDaiRoutePreference =
  | 'auto'
  | 'route_a_direct_susdai'
  | 'route_c_pyusd_mint';

const QUOTE_DEBOUNCE_MS = 350;

function reportPreviewError(
  step:
    | 'quoteA'
    | 'quoteC'
    | 'confirmation'
    | 'allowance'
    | 'tokenMetadata.sUSDai'
    | 'tokenMetadata.PYUSD',
  error: unknown,
) {
  const details = error && typeof error === 'object' ? error : undefined;
  const reason = details && 'reason' in details ? details.reason : undefined;
  const name = details && 'name' in details ? details.name : undefined;
  const code = details && 'code' in details ? details.code : undefined;
  if (
    reason === 'cancelled' ||
    reason === 'noRoute' ||
    name === 'AbortError' ||
    isRequestCanceledError(error) ||
    isWalletSignRejection(error)
  )
    return;
  defaultLogger.staking.page.workflowDiagnostic({
    flow: 'funding',
    step: `usdAi.${step}`,
    reason:
      name === 'TimeoutError' || code === 'ETIMEDOUT' || code === 'ECONNABORTED'
        ? 'timeout'
        : 'requestFailed',
  });
}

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
  return USD_AI_SHARE_TOKEN_METADATA;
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
    const fetchMetadata = (symbol: 'sUSDai' | 'PYUSD') =>
      backgroundApiProxy.serviceSwap
        .fetchSwapTokenDetails({
          networkId,
          accountAddress,
          accountId,
          contractAddress: symbol === 'sUSDai' ? ArbitrumSUSDai : ArbitrumPYUSD,
          currency: USD_CURRENCY_ID,
          throwOnError: true,
        })
        .catch((error: unknown) => {
          if (!cancelled) reportPreviewError(`tokenMetadata.${symbol}`, error);
          return undefined;
        });
    void Promise.all([fetchMetadata('sUSDai'), fetchMetadata('PYUSD')]).then(
      ([sUSDaiList, pyusdList]) => {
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
      },
    );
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
    key: string;
    isQuoting: boolean;
    routeAQuote?: IFetchQuoteResult;
    routeCQuote?: IFetchQuoteResult;
    confirmation?: IStakeTransactionConfirmation;
    needsSwapApproval: boolean;
  }>({
    key: '',
    isQuoting: false,
    needsSwapApproval: false,
  });

  const parsedAmount = useMemo(() => {
    const num = new BigNumber(amount || '0');
    return num.isFinite() && num.gt(0) ? num.toFixed() : '';
  }, [amount]);

  const key = [
    accountId,
    accountAddress,
    networkId,
    vault,
    preferredRoute,
    parsedAmount,
  ].join('|');
  const matches = enabled && key === quoteState.key;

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
            prev.key === key ? { ...prev, confirmation } : prev,
          );
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) reportPreviewError('confirmation', error);
      });
    return () => {
      cancelled = true;
    };
  }, [accountAddress, enabled, networkId, parsedAmount, vault, key]);

  useEffect(() => {
    if (!enabled || !parsedAmount || !accountId || !accountAddress) {
      setQuoteState(() => ({
        key,
        isQuoting: false,
        routeAQuote: undefined,
        routeCQuote: undefined,
        needsSwapApproval: false,
      }));
      return undefined;
    }

    const abortController = new AbortController();
    let cancelled = false;

    setQuoteState(() => ({
      key,
      needsSwapApproval: false,
      isQuoting: true,
    }));

    const timer = setTimeout(() => {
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

      const onFailure =
        (step: Parameters<typeof reportPreviewError>[0]) =>
        (error: unknown) => {
          if (!cancelled && !abortController.signal.aborted)
            reportPreviewError(step, error);
          return undefined;
        };
      const fetchRouteA =
        preferredRoute === 'route_c_pyusd_mint'
          ? Promise.resolve<IFetchQuoteResult | undefined>(undefined)
          : fetchEarnSwapQuote({
              fromToken: usdcSwapToken,
              toToken: sUSDaiSwapToken,
              usdAiRoute: 'route_a_direct_susdai',
              amount: parsedAmount,
              account: swapAccount,
              source: USD_AI_FUNDING_SWAP_SOURCE,
              signal: abortController.signal,
              distinguishQuoteErrors: true,
              acceptQuote: isLifiSwapQuote,
            }).catch(onFailure('quoteA'));

      const fetchRouteC =
        preferredRoute === 'route_a_direct_susdai'
          ? Promise.resolve<IFetchQuoteResult | undefined>(undefined)
          : fetchEarnSwapQuote({
              fromToken: usdcSwapToken,
              toToken: pyusdSwapToken,
              usdAiRoute: 'route_c_pyusd_mint',
              amount: parsedAmount,
              account: swapAccount,
              source: USD_AI_FUNDING_SWAP_SOURCE,
              signal: abortController.signal,
              distinguishQuoteErrors: true,
              acceptQuote: isLifiSwapQuote,
            }).catch(onFailure('quoteC'));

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

          const activeQuote =
            chosenRoute === 'route_a_direct_susdai' ? routeAQuote : routeCQuote;
          const spender = activeQuote
            ? getEarnSwapSpender(usdcSwapToken, activeQuote)
            : null;

          const direct = chosenRoute === 'route_a_direct_susdai';
          const project = async () => {
            const output = activeQuote?.toAmount;
            if (!output) return undefined;
            // The direct swap delivers vault shares. The projection API expects
            // underlying USDai, not the USDC input or the sUSDai share count.
            const assets = direct
              ? await backgroundApiProxy.serviceStaking.getUSDaiAssetsForShares(
                  output,
                )
              : output;
            if (cancelled || abortController.signal.aborted) return undefined;
            return backgroundApiProxy.serviceStaking.getTransactionConfirmation(
              {
                networkId,
                provider: 'usdai',
                symbol: 'USDai',
                vault,
                accountAddress,
                action: ECheckAmountActionType.STAKING,
                amount: assets,
              },
            );
          };
          const projection = project().catch(onFailure('confirmation'));
          const allowanceResp = await (spender
            ? backgroundApiProxy.serviceSwap
                .fetchApproveAllowanceForDisplay({
                  accountId,
                  networkId,
                  tokenAddress: ArbitrumUSDC,
                  spenderAddress: spender,
                  walletAddress: accountAddress,
                  amount: parsedAmount,
                })
                .catch(onFailure('allowance'))
            : Promise.resolve(undefined));
          // Route C needs the projected share amount. Route A can show the
          // quote while the optional reward projection is still loading.
          const confirmation = direct ? undefined : await projection;
          if (cancelled || abortController.signal.aborted) return;

          setQuoteState({
            key,
            isQuoting: false,
            routeAQuote,
            routeCQuote,
            confirmation,
            needsSwapApproval: Boolean(
              spender && allowanceResp && !allowanceResp.isApproved,
            ),
          });
          if (direct) {
            const rewards = await projection;
            if (rewards && !cancelled && !abortController.signal.aborted) {
              setQuoteState((prev) =>
                prev.key === key ? { ...prev, confirmation: rewards } : prev,
              );
            }
          }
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
    key,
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

  const selected =
    activeRoute === 'route_a_direct_susdai'
      ? quoteState.routeAQuote
      : quoteState.routeCQuote;
  const activeSwapQuote = matches ? selected : undefined;

  const receiveShareAmount = useMemo(() => {
    if (!parsedAmount || !activeSwapQuote) return '';
    if (activeRoute === 'route_a_direct_susdai') {
      const raw = activeSwapQuote.toAmount;
      if (!raw) return '';
      const num = new BigNumber(raw);
      if (!num.isFinite() || num.lte(0)) return '';
      return num
        .decimalPlaces(num.gte(1) ? 4 : 6, BigNumber.ROUND_DOWN)
        .toFixed();
    }
    const description = quoteState.confirmation?.receive?.description;
    return description ? earnUtils.extractAmountFromText(description) : '';
  }, [
    activeRoute,
    parsedAmount,
    activeSwapQuote,
    quoteState.confirmation?.receive?.description,
  ]);

  const estimatedFeeFiat =
    activeSwapQuote?.fee?.isFreeNetworkFee &&
    !accountUtils.isExternalAccount({ accountId })
      ? 0
      : getEarnSwapFee(activeSwapQuote);

  const hasNoRoute =
    Boolean(parsedAmount) &&
    !quoteState.isQuoting &&
    matches &&
    !activeSwapQuote;

  return {
    activeRoute,
    activeSwapQuote,
    swapProviderLabel: formatUSDaiSwapProviderLabel(activeSwapQuote),
    receiveShareAmount,
    confirmation: matches && !hasNoRoute ? quoteState.confirmation : undefined,
    estimatedFeeFiat,
    needsSwapApproval: matches && quoteState.needsSwapApproval,
    isQuoting:
      enabled && Boolean(parsedAmount) && (quoteState.isQuoting || !matches),
    hasNoRoute,
  };
}

type IUSDaiResume = Extract<
  ReturnType<typeof getUSDaiProgress>,
  { kind: 'resume' }
>;

async function readUSDaiResumeAmount({ record, symbol, amount }: IUSDaiResume) {
  const { accountId, networkId, accountAddress } = record;
  const address =
    symbol === 'PYUSD'
      ? USD_AI_ARBITRUM_ADDRESSES.pyusd
      : USD_AI_ARBITRUM_ADDRESSES.usdAi;
  const token = toSwapToken({
    networkId,
    address,
    ...getTokenMetaByAddress(address),
    logoURI: '',
  });
  const balanceAfter = await readEarnSwapBalance({
    account: { accountId, networkId, address: accountAddress },
    token,
  });
  const balance = new BigNumber(balanceAfter ?? '');
  if (!balance.isFinite() || balance.lt(0)) return null;
  const available = getEarnSwapDepositAmount({
    receivedAmount: amount,
    balanceAfter,
    decimals: token.decimals,
  });
  return available === '0' ? '' : available;
}

export type IUSDaiFundingSuccess = {
  route: TUSDaiFundingRoute;
  amount: string;
  symbol: 'USDC' | 'USDai';
  receivedAmount?: string;
  txId?: string;
};

export function useUSDaiFundingExecution({
  accountId,
  accountAddress,
  networkId,
  vault,
  logos,
  protocolLogoURI,
  isPaymentIntentCurrent,
  beforeSwap,
  validateStakeAmount,
  currencyInfo,
  isDisabled,
  onSuccess,
}: {
  accountId: string;
  accountAddress: string;
  networkId: string;
  vault: string;
  logos: IUSDaiRouteLogos;
  protocolLogoURI?: string;
  isPaymentIntentCurrent: () => boolean;
  isDisabled?: boolean;
  currencyInfo: { id: string; symbol: string };
  onSuccess?: (result: IUSDaiFundingSuccess) => void;
} & IUSDaiFundingChecks) {
  const { navigationToTxConfirm } = useSignatureConfirm({
    accountId,
    networkId,
  });
  const identity = useMemo(
    () => ({ accountId, networkId, accountAddress, vault }),
    [accountId, networkId, accountAddress, vault],
  );
  const group = usdAiGroup(identity);
  const [reload, setReload] = useState(0);
  const rows = useEarnFundingGroup(accountAddress ? group : undefined, reload);
  const progress = useMemo(
    () => (rows ? getUSDaiProgress(identity, rows) : undefined),
    [identity, rows],
  );
  const [running, setRunning] = useState<IUSDaiFundingRecord>();
  const [isRunning, setIsRunning] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string>();
  const recovery = progress?.kind === 'resume' ? progress : undefined;
  const [preview, setPreview] = useState<{
    recovery: IUSDaiResume;
    amount: string | null;
  }>();
  // A refreshed receipt or a changed account invalidates the old spendable amount.
  const resumeAmount =
    preview?.recovery === recovery ? preview?.amount : undefined;
  useEffect(() => {
    if (!recovery || isRunning) return;
    let active = true;
    void readUSDaiResumeAmount(recovery).then(
      (value) => {
        if (active) setPreview({ recovery, amount: value });
      },
      () => {
        if (active) setPreview({ recovery, amount: null });
      },
    );
    return () => {
      active = false;
    };
  }, [isRunning, recovery]);
  const flight = useRef<AbortController | undefined>(undefined);
  const current = useRef<() => boolean>(() => false);
  useLayoutEffect(() => {
    current.current = () => !isDisabled && isPaymentIntentCurrent();
  }, [isDisabled, isPaymentIntentCurrent, group]);
  useLayoutEffect(() => {
    // The old flight's finally must not clear a newer group's operation.
    setIsRunning(false);
    setRunning(undefined);
    setErrorMessage(undefined);
    return () => {
      current.current = () => false;
      flight.current?.abort();
      flight.current = undefined;
    };
  }, [group]);

  function notifySuccess(
    record: IUSDaiFundingRecord,
    rechecked?: { txId: string; credit?: string },
  ) {
    const last = record.steps.at(-1);
    const direct = record.route === 'route_a_direct_susdai';
    // A resumed stake can spend less than the original swap delivered.
    // Settlement also persists the stake input as the final step's credit.
    const amount = direct
      ? record.initialAmount
      : (last?.inputAmount ?? rechecked?.credit);
    if (!amount) throw pendingFunding();
    onSuccess?.({
      route: record.route,
      amount,
      symbol: direct ? 'USDC' : 'USDai',
      receivedAmount: last?.receivedAmount,
      txId: rechecked?.txId ?? last?.txId,
    });
  }

  async function execute({
    route,
    amount,
    dismiss,
  }: {
    route: TUSDaiFundingRoute;
    amount: string;
    dismiss?: boolean;
  }) {
    if (flight.current || !accountAddress || !current.current()) return;
    if (!progress) {
      setReload((old) => old + 1);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    flight.current = controller;
    const isCurrent = () =>
      !signal.aborted && current.current() && isPaymentIntentCurrent();
    const check = () => {
      if (!isCurrent()) throw new USDaiCancelled();
    };
    setIsRunning(true);
    setErrorMessage(undefined);
    try {
      const fresh = getUSDaiProgress(
        identity,
        await listEarnFundingGroup(group),
      );
      check();
      if (
        fresh.kind === 'blocked' ||
        progress.kind !== fresh.kind ||
        ('row' in fresh &&
          (!('row' in progress) || progress.row?.scope !== fresh.row?.scope)) ||
        (fresh.kind === 'resume' &&
          (progress.kind !== 'resume' ||
            progress.txId !== fresh.txId ||
            progress.amount !== fresh.amount))
      )
        throw pendingFunding();
      if (dismiss) {
        if (fresh.kind === 'resume')
          await releaseEarnFunding(fresh.row.scope, fresh.txId, 'funded');
        return;
      }
      if (fresh.kind === 'recheck') {
        const { record, step } = fresh;
        const result = await settleUSDaiStep({ record, kind: step, signal });
        if (
          isCurrent() &&
          (step === 'stake' || record.route === 'route_a_direct_susdai')
        ) {
          notifySuccess(record, result);
        }
        return;
      }
      if (route !== 'route_a_direct_susdai' && route !== 'route_c_pyusd_mint')
        throw pendingFunding();
      const record =
        fresh.kind === 'resume'
          ? fresh.record
          : createUSDaiFundingPlan({
              ...identity,
              id: generateUUID(),
              route,
              amount,
            });
      setRunning(record);
      if (!(await isTaskAccountCurrent(record))) throw new USDaiCancelled();
      check();
      const resume = fresh.kind === 'resume' ? fresh : undefined;
      if (resume) {
        // A changed balance must be shown and confirmed again, even on retry.
        const available = await readUSDaiResumeAmount(resume);
        check();
        if (!available || available !== resumeAmount) {
          if (recovery) setPreview({ recovery, amount: available });
          return;
        }
        if (!(await beforeSwap())) return;
        check();
      }
      const account = { accountId, networkId, address: accountAddress };
      const token = (address: string, logoURI = '') =>
        toSwapToken({
          networkId,
          address,
          ...getTokenMetaByAddress(address),
          logoURI,
        });
      let kind: TUSDaiFundingStepKind = 'swap';
      let sourceTxId = resume?.txId;
      let receipt: { txId: string; credit?: string } | undefined;
      const send = (
        step: Exclude<TUSDaiFundingStepKind, 'swap'>,
        input: string,
        address: string,
        spender?: string,
      ) => {
        check();
        if (!sourceTxId) throw pendingFunding();
        kind = step;
        return sendUSDaiContinuation({
          record,
          kind: step,
          amount: input,
          token: { address, ...getTokenMetaByAddress(address) },
          spender,
          protocolLogoURI,
          fundingTxId: sourceTxId,
          navigationToTxConfirm,
          isCurrent,
          signal,
        });
      };
      const adapter: IUSDaiFundingAdapter = {
        isAccountCurrent: isCurrent,
        assertStakeAmount: async (value, input) => {
          if (!(await validateStakeAmount(value, input)))
            throw new USDaiCancelled();
        },
        onPersist: (next) => {
          if (!signal.aborted) setRunning(next);
        },
        readTokenBalance: async ({ tokenAddress }) => {
          const balance = await readEarnSwapBalance({
            account,
            token: token(tokenAddress),
          });
          if (!balance) throw pendingFunding();
          return balance;
        },
        readTokenAllowance: async ({ tokenAddress, spenderAddress }) => {
          const response =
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
          if (!response?.approveAmounted) throw pendingFunding();
          return response.approveAmounted;
        },
        executeSwap: async ({
          fromTokenAddress,
          toTokenAddress,
          amount: input,
          swapSource: source,
        }) => {
          if (
            route !== 'route_a_direct_susdai' &&
            route !== 'route_c_pyusd_mint'
          )
            throw pendingFunding();
          const direct = route === 'route_a_direct_susdai';
          const fromToken = token(fromTokenAddress, logos.usdc);
          const toToken = token(
            toTokenAddress,
            direct ? logos.sUSDai : logos.pyusd,
          );
          const params = { account, fromToken, toToken, amount: input, source };
          const quote = await fetchEarnSwapQuote({
            ...params,
            signal,
            usdAiRoute: route,
            acceptQuote: isLifiSwapQuote,
          });
          check();
          const expected = new BigNumber(
            quote.minToAmount || quote.toAmount || '',
          );
          if (!expected.isFinite() || expected.lte(0) || !(await beforeSwap()))
            throw new USDaiCancelled();
          check();
          const prepared = await prepareEarnSwap({
            ...params,
            quote,
            usdAiRoute: route,
          });
          check();
          const swapRecovery = createEarnSwapRecovery({
            prepared,
            currencyInfo,
          });
          const fundingKey = usdAiScope(record, 'swap');
          await refreshEarnFunding(fundingKey);
          if (!(await isTaskAccountCurrent(record))) throw new USDaiCancelled();
          check();
          const reservation = reserveEarnFunding(fundingKey, {
            amount: input,
            group,
            startsGroup: true,
          });
          if (!reservation) throw pendingFunding();
          const release = await holdEarnFundingSend(fundingKey);
          const sent = await confirmEarnSwap({
            prepared,
            reservation,
            fundingKey,
            isCurrent,
            signal,
            navigateToConfirm: navigationToTxConfirm,
            onConfirmationEnd: release,
            swapRecovery,
            onAccepted: (txId, data) =>
              persistEarnSwapHistory({
                txId,
                swapInfo: prepared.execution.swapInfo,
                sent: data,
                currencyInfo,
              }),
          });
          const txId = sent?.signedTx?.txid || sent?.decodedTx?.txid;
          if (!txId) throw new USDaiCancelled();
          return { txId };
        },
        executeApprove: ({ tokenAddress, spenderAddress, amount: input }) =>
          send(
            tokenAddress === USD_AI_ARBITRUM_ADDRESSES.pyusd
              ? 'approve_pyusd'
              : 'approve_usdai',
            input,
            tokenAddress,
            spenderAddress,
          ),
        executeMintUSDai: ({ pyusdAmount, inputTokenAddress }) =>
          send('mint_usdai', pyusdAmount, inputTokenAddress),
        executeStakeUSDai: ({ usdAiAmount, inputTokenAddress }) =>
          send('stake', usdAiAmount, inputTokenAddress),
        waitForTxConfirmed: async ({ txId }) => {
          const result = await settleUSDaiStep({
            record,
            kind,
            signal,
            expectedTxId: txId,
          });
          if (kind === 'swap' || kind === 'mint_usdai') {
            sourceTxId = result.txId;
            receipt = { txId, credit: result.credit };
          }
        },
        readReceiptCredit: async ({ txId }) =>
          receipt?.txId === txId ? receipt.credit : undefined,
      };
      const completed = await runUSDaiFundingFlow({
        initialRecord: record,
        adapter,
        resumeAmount: resumeAmount || undefined,
      });
      check();
      notifySuccess(completed);
    } catch (error) {
      if (
        isCurrent() &&
        !(error instanceof USDaiCancelled) &&
        !isWalletSignRejection(error)
      )
        setErrorMessage(error instanceof Error ? error.message : String(error));
    } finally {
      if (flight.current === controller) {
        flight.current = undefined;
        setRunning(undefined);
        setIsRunning(false);
        setReload((old) => old + 1);
      }
    }
  }
  const persistedRecord =
    running ?? (progress && 'record' in progress ? progress.record : undefined);
  return {
    persistedRecord,
    progress,
    resumeAmount,
    isRunning,
    errorMessage,
    execute,
  };
}
