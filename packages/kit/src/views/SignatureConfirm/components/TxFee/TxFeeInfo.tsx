import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { RefObject } from 'react';

import BigNumber from 'bignumber.js';
import { isEmpty, isNil } from 'lodash';
import { useIntl } from 'react-intl';

import {
  Badge,
  Button,
  DashText,
  Dialog,
  Icon,
  Notice,
  NumberSizeableText,
  SizableText,
  Skeleton,
  Stack,
  Toast,
  XStack,
  YStack,
  useTheme,
  useThemeName,
} from '@onekeyhq/components';
import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import type { IEncodedTxAptos } from '@onekeyhq/core/src/chains/aptos/types';
import type { IEncodedTxBtc } from '@onekeyhq/core/src/chains/btc/types';
import type { IEncodedTxDot } from '@onekeyhq/core/src/chains/dot/types';
import type { IEncodedTxEvm } from '@onekeyhq/core/src/chains/evm/types';
import type { IDecodedTxExtraTron } from '@onekeyhq/core/src/chains/tron/types';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  useCustomFeeAtom,
  useDecodedTxsAtom,
  useEffectiveFeePayerAtom,
  useExtraFeeInfoAtom,
  useGasAccountTemporarilyDisabledAtom,
  useGasAccountUiStateAtom,
  useIsGasAccountSubmitResultUnknown,
  useIsSinglePresetAtom,
  useMegafuelEligibleAtom,
  useNativeTokenInfoAtom,
  useNativeTokenTransferAmountToUpdateAtom,
  usePayWithTokenInfoAtom,
  useSendFeeStatusAtom,
  useSendSelectedFeeAtom,
  useSendTxStatusAtom,
  useSignatureConfirmActions,
  useTokenTransferAmountAtom,
  useTronResourceRentalInfoAtom,
  useTxAdvancedSettingsAtom,
  useTxFeeInfoInitAtom,
  useUnsignedTxsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import type { ITxFeeChoice } from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import { SignatureConfirmTestIDs } from '@onekeyhq/kit/src/views/SignatureConfirm/testIDs';
import { getStarknetPrivacyFeeDisplay } from '@onekeyhq/kit/src/views/StarknetPrivacy/utils/starknetPrivacyUtils';
import {
  applyEvmThorSwapGasLimit,
  getEvmThorSwapGasLimit,
} from '@onekeyhq/kit/src/views/Swap/utils/swapGasUtils';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { ITransferPayload } from '@onekeyhq/kit-bg/src/vaults/types';
import {
  tronTokenAddressMainnet,
  tronTokenAddressTestnet,
} from '@onekeyhq/shared/src/consts/chainConsts';
import {
  BATCH_APPROVE_GAS_FEE_RATIO_FOR_SWAP,
  BATCH_SEND_TXS_FEE_DOWN_RATIO_FOR_TOTAL,
  BATCH_SEND_TXS_FEE_UP_RATIO_FOR_APPROVE,
  BATCH_SEND_TXS_FEE_UP_RATIO_FOR_SWAP,
} from '@onekeyhq/shared/src/consts/walletConsts';
import {
  IMPL_APTOS,
  IMPL_SOL,
  IMPL_STARKNET,
} from '@onekeyhq/shared/src/engine/engineConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type {
  IOneKeyError,
  IOneKeyRpcError,
} from '@onekeyhq/shared/src/errors/types/errorTypes';
import { EGasAccountRequestStage } from '@onekeyhq/shared/src/errors/utils/gasAccountErrorUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import chainValueUtils from '@onekeyhq/shared/src/utils/chainValueUtils';
import {
  calculateFeeForSend,
  calculateTotalFeeRange,
  getFeeIcon,
  getFeeLabel,
} from '@onekeyhq/shared/src/utils/feeUtils';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { ALGO_TX_MIN_FEE } from '@onekeyhq/shared/types/algo';
import {
  EFeeType,
  ESendFeeStatus,
  ETronResourceRentalPayType,
  GAS_ACCOUNT_DISABLED_SCENARIOS,
} from '@onekeyhq/shared/types/fee';
import type {
  IFeeInfoUnit,
  IFeeSelectorItem,
  IGasAccountDisabledScenario,
  IGasAccountScenario,
  IGasPayer,
  IMultiTxsFeeSelectorItem,
} from '@onekeyhq/shared/types/fee';

import {
  EGasAccountErrorStrategy,
  getGasAccountErrorEntryForError,
  getGasAccountErrorMessageKey,
} from '../../constants/gasAccountErrorCodes';
import { useOneKeyIdIdentityChange } from '../../hooks/useOneKeyIdIdentityChange';
import { usePreCheckFeeInfo } from '../../hooks/usePreCheckFeeInfo';
import {
  isGasAccountQuoteEligible,
  resolveSponsorPayerState,
} from '../../utils/gasAccountPayerSelection';
import { useConfirmValueSize } from '../ConfirmSheet/ConfirmModalSize';
import { useFeeTokenTopUp } from '../SignatureConfirmAlert/TxConfirmAlert';
import {
  SignatureConfirmRow,
  SignatureConfirmSkeletonRow,
  SignatureConfirmValueText,
  useSignatureConfirmValueAlign,
} from '../SignatureConfirmPage/SignatureConfirmRow';

import {
  buildPresetMultiTxsFee,
  getPickedPresetIndex,
} from './presetFeeInfoUtils';
import { TxFeeMenu } from './TxFeeChoices';
import { TxFeeEditor } from './TxFeeEditor';
import { TxFeeSelectorTrigger } from './TxFeeSelectorTrigger';

import type { ITxFeeEditorProps } from './TxFeeEditor';

type IProps = {
  accountId: string;
  networkId: string;
  useFeeInTx?: boolean;
  feeInfoEditable?: boolean;
  tableLayout?: boolean;
  feeInfoWrapperProps?: React.ComponentProps<typeof Stack>;
  transferPayload?: ITransferPayload;
  gasAccountScenario?: IGasAccountScenario;
  // The new confirm page shows the fee as one of its rows; a tap on it opens the choices.
  layout?: 'row';
  // The request itself is still being read: the row is a skeleton, like the rest of the page.
  isPageLoading?: boolean;
  // The new page lists the choices in place (T3.2) instead of today's dialog.
  onOpenChoices?: () => void;
};

// The fee refreshes in place: its digits keep one width so the row doesn't jiggle.
const ROW_TABULAR_NUMS: ['tabular-nums'] = ['tabular-nums'];
const SPONSORED_COUPON_INFO_WIDTH = 56;
const SPONSORED_COUPON_SEPARATOR_STROKE = 2;
const SPONSORED_COUPON_CUTOUT_SIZE = 18;
const SPONSORED_COUPON_CUTOUT_OFFSET = SPONSORED_COUPON_CUTOUT_SIZE / 2;
const SPONSORED_FEES_HELP_CENTER_URL =
  'https://help.onekey.so/articles/14994693';

// A fee is read in its decimals: an estimate without them can't be shown or totalled. It fails as an estimate does (the
// fee row says so and offers Retry, the button waits) rather than throwing while the row renders, which takes the whole
// app down.
function hasFeeDecimals(
  common: { feeDecimals?: number; nativeDecimals?: number } | undefined,
) {
  return (
    typeof common?.feeDecimals === 'number' &&
    typeof common?.nativeDecimals === 'number'
  );
}

function buildGasAccountIdempotencyKey(quoteId?: string) {
  return quoteId ? `gas-account:${quoteId}` : '';
}

function isGasAccountDisabledScenario(
  scenario?: IGasAccountScenario,
): scenario is IGasAccountDisabledScenario {
  return GAS_ACCOUNT_DISABLED_SCENARIOS.includes(
    scenario as IGasAccountDisabledScenario,
  );
}

function TxFeeInfo(props: IProps) {
  const {
    accountId,
    networkId,
    useFeeInTx,
    feeInfoEditable = true,
    feeInfoWrapperProps,
    transferPayload,
    gasAccountScenario,
    layout,
    isPageLoading,
    onOpenChoices,
  } = props;
  const gasAccountDisabledByScenario =
    isGasAccountDisabledScenario(gasAccountScenario);
  const intl = useIntl();
  const valueSize = useConfirmValueSize();
  const valueAlign = useSignatureConfirmValueAlign();
  const theme = useTheme();
  const themeName = useThemeName();
  const feeInTxUpdated = useRef(false);
  const tronRentalUpdated = useRef(false);
  const lastTxUuidRef = useRef<string | undefined>(undefined);
  const [sendSelectedFee] = useSendSelectedFeeAtom();
  const [customFee] = useCustomFeeAtom();
  const [settings] = useSettingsPersistAtom();
  const [sendFeeStatus] = useSendFeeStatusAtom();
  const [nativeTokenInfo] = useNativeTokenInfoAtom();
  const [unsignedTxs] = useUnsignedTxsAtom();
  const [isSinglePreset] = useIsSinglePresetAtom();
  const [nativeTokenTransferAmountToUpdate] =
    useNativeTokenTransferAmountToUpdateAtom();
  const [sendTxStatus] = useSendTxStatusAtom();
  const [txAdvancedSettings] = useTxAdvancedSettingsAtom();
  const [extraFeeInfo] = useExtraFeeInfoAtom();
  const [{ decodedTxs }] = useDecodedTxsAtom();
  const [tronResourceRentalInfo] = useTronResourceRentalInfoAtom();
  const [payWithTokenInfo] = usePayWithTokenInfoAtom();
  const [tokenTransferAmount] = useTokenTransferAmountAtom();
  const [megafuelEligible] = useMegafuelEligibleAtom();
  const [effectiveFeePayer] = useEffectiveFeePayerAtom();
  const [gasAccountTemporarilyDisabled] =
    useGasAccountTemporarilyDisabledAtom();
  const [gasAccountUiState] = useGasAccountUiStateAtom();
  const [txFeeInfoInit] = useTxFeeInfoInitAtom();
  const currentTxUuid = unsignedTxs[0]?.uuid;
  // OK-64746: set by TxConfirmActions after a result-unknown Gas Account
  // send of this tx. The attempted quote / nonce must stay as they are from
  // then on, so every path that would re-estimate below is held while this
  // is true.
  const gasAccountSubmitResultUnknown =
    useIsGasAccountSubmitResultUnknown(currentTxUuid);
  const gasAccountSubmitResultUnknownRef = useRef(
    gasAccountSubmitResultUnknown,
  );
  gasAccountSubmitResultUnknownRef.current = gasAccountSubmitResultUnknown;
  // Last applied estimate; an estimate still in flight when the latch is set
  // hands this back so nothing on screen changes.
  const lastEstimateResultRef = useRef<unknown>(undefined);
  const feeRequestIdRef = useRef(0);
  const currentTxUuidRef = useRef<string | undefined>(currentTxUuid);
  currentTxUuidRef.current = currentTxUuid;
  const {
    isResourceRentalNeeded,
    isResourceRentalEnabled,
    payTokenInfo,
    payType,
    isSwapTrxEnabled,
  } = tronResourceRentalInfo;
  const {
    updateSendSelectedFeeInfo,
    updateSendFeeStatus,
    updateSendTxStatus,
    updateFeeChoices,
    updateFeeCustomSave,
    updateCustomFee,
    updateSendSelectedFee,
    updateIsSinglePreset,
    updateTxAdvancedSettings,
    updateTronResourceRentalInfo,
    resetTronResourceRentalInfo,
    updatePayWithTokenInfo,
    resetPayWithTokenInfo,
    updateMegafuelEligible,
    resetMegafuelEligible,
    updateEffectiveFeePayer,
    resetGasAccountTemporarilyDisabled,
    updateGasAccountTemporarilyDisabled,
    updateGasAccountUiState,
    resetGasAccountUiState,
    updateTxFeeInfoInit,
    resetTxFeeState,
  } = useSignatureConfirmActions().current;

  // OK-64746: a sponsored quote is bound to the OneKey ID member it was
  // estimated for and Prime re-checks that identity at execute time. When the
  // user logs in / out or switches account while this page is open, drop the
  // old quote and re-estimate so the send carries a quote for the current
  // session. Gated to flows that request sponsorship and held while a submit
  // is in flight: the submit error handler classifies a Gas Account rejection
  // through the quote's payer wiring, and the hook delivers the change as
  // soon as the attempt ends, so a failed attempt never retries the previous
  // identity's quote.
  const reEstimateForIdentityChange = useCallback(() => {
    resetGasAccountUiState();
    updateTxFeeInfoInit(false);
    updateSendFeeStatus({
      status: ESendFeeStatus.Loading,
      errMessage: '',
      discountPercent: 0,
    });
    appEventBus.emit(EAppEventBusNames.EstimateTxFeeRetry, undefined);
  }, [resetGasAccountUiState, updateSendFeeStatus, updateTxFeeInfoInit]);
  const isCustomFeeSelected = sendSelectedFee.feeType === EFeeType.Custom;
  const reEstimateOnCustomFeeExitRef = useRef(false);
  useOneKeyIdIdentityChange({
    enabled:
      !gasAccountDisabledByScenario &&
      !gasAccountTemporarilyDisabled &&
      !gasAccountSubmitResultUnknown &&
      !sendTxStatus.isSubmitting,
    onChange: () => {
      if (!isCustomFeeSelected) {
        reEstimateForIdentityChange();
        return;
      }
      // The estimate poll is paused while a custom fee is selected (see
      // `overrideIsFocused`), so `run()` is a no-op and asking for a
      // re-estimate now would only leave `txFeeInfoInit` false and the
      // confirm button disabled. A quote can still be active here: a
      // dApp-supplied fee is applied as a custom fee after the first
      // estimate, which may have returned one. Drop it right away so the
      // send goes out user-paid with the custom fee instead of carrying the
      // previous identity's quote, and re-estimate once a preset is selected.
      if (effectiveFeePayer === 'gasAccount') {
        updateEffectiveFeePayer('user');
      }
      resetGasAccountUiState();
      updateGasAccountUiState({ payer: 'user' });
      reEstimateOnCustomFeeExitRef.current = true;
    },
  });
  useEffect(() => {
    if (
      isCustomFeeSelected ||
      gasAccountSubmitResultUnknown ||
      sendTxStatus.isSubmitting ||
      !reEstimateOnCustomFeeExitRef.current
    ) {
      return;
    }
    reEstimateOnCustomFeeExitRef.current = false;
    reEstimateForIdentityChange();
  }, [
    gasAccountSubmitResultUnknown,
    isCustomFeeSelected,
    reEstimateForIdentityChange,
    sendTxStatus.isSubmitting,
  ]);

  const isMultiTxs = unsignedTxs.length > 1;
  // External-wallet accounts sign and broadcast through the connected wallet,
  // which estimates and charges its own network fee, so OneKey sponsorship
  // never actually applies. The estimate handler strips the sponsor state at
  // the source for them (payer forced to 'user', eligibility reset, zeroed
  // megafuel gas price restored from `originalGasPrice`), so every downstream
  // consumer — fee display, balance precheck, confirm button, history flags —
  // behaves like a regular user-paid tx; the component-level `!isExternalAccount`
  // gates below are defense-in-depth for transient pre-estimate state
  // (OK-61254).
  const isExternalAccount = useMemo(
    () => accountUtils.isExternalAccount({ accountId }),
    [accountId],
  );
  const gasAccountQuote = gasAccountUiState.gasAccountQuote;
  const gasAccountMaxFee = gasAccountQuote?.maxFee ?? '0';
  const isGasAccountEligible =
    gasAccountUiState.gasAccountEligible && !!gasAccountQuote?.quoteId;
  const isGasAccountSelected =
    !isExternalAccount &&
    isGasAccountEligible &&
    gasAccountUiState.selectedPayer === 'gasAccount';
  const isMegafuelSponsored =
    !isExternalAccount &&
    (effectiveFeePayer === 'megafuel' || megafuelEligible.sponsorable);
  const isGasAccountSponsored =
    !isExternalAccount && effectiveFeePayer === 'gasAccount';
  const isPayerManagedByService = isMegafuelSponsored || isGasAccountSponsored;
  // The sponsor atoms are reset for external accounts, so remember the raw
  // server eligibility separately to drive the promo hint next to the fee.
  const [externalSponsorPromoEligible, setExternalSponsorPromoEligible] =
    useState(false);
  const showExternalSponsorPromoHint =
    isExternalAccount && externalSponsorPromoEligible;
  const isDarkMode = /dark/.test(themeName);
  const gasSponsoredAccentColor = theme.bgAccent.val;
  const sponsoredCouponBgColor = theme.brand3.val;
  const sponsoredCouponTextColor = theme.text.val;
  const sponsoredCouponSubTextColor = theme.textSubdued.val;
  const sponsoredCouponIconBgColor = isDarkMode
    ? theme.brand8.val
    : gasSponsoredAccentColor;
  const sponsoredCouponSeparatorColor = theme.borderSubdued.val;

  // For non-HD wallets, approve&swap transactions will be sent as separate consecutive transactions,
  // each requiring individual confirmation
  // (HD wallets only need to display one transaction confirmation page containing all information)
  // The fee for this swap transaction cannot be estimated via RPC,
  // it must be calculated based on the previous approve transaction fee
  const isLastSwapTxWithFeeInfo = useMemo(
    () =>
      unsignedTxs.length === 1 &&
      unsignedTxs[0].swapInfo &&
      unsignedTxs[0].feeInfo,
    [unsignedTxs],
  );

  const isSingleTxWithFeesInfo = useMemo(
    () => unsignedTxs.length === 1 && unsignedTxs[0].feesInfo,
    [unsignedTxs],
  );

  const isSecondApproveTxWithFeeInfo = useMemo(
    () =>
      unsignedTxs.length === 1 &&
      unsignedTxs[0].approveInfo &&
      unsignedTxs[0].feeInfo,
    [unsignedTxs],
  );

  const { result: [vaultSettings, network, defaultCustomFeeInfo] = [] } =
    usePromiseResult(async () => {
      const account = await backgroundApiProxy.serviceAccount.getAccount({
        accountId,
        networkId,
      });

      if (!account) return;

      return Promise.all([
        backgroundApiProxy.serviceNetwork.getVaultSettings({ networkId }),
        backgroundApiProxy.serviceNetwork.getNetwork({ networkId }),
        backgroundApiProxy.serviceGas.getCustomFeeInfo({ networkId }),
      ]);
    }, [accountId, networkId]);

  const { result, run, setResult, setStopPolling } = usePromiseResult(
    async () => {
      const staleResult = {
        r: undefined,
        e: undefined,
        m: undefined,
      };

      if (!unsignedTxs || unsignedTxs.length === 0) {
        return staleResult;
      }

      feeRequestIdRef.current += 1;
      const requestId = feeRequestIdRef.current;
      const requestTxUuid = unsignedTxs[0]?.uuid;
      const getStaleResult = () =>
        requestId !== feeRequestIdRef.current ||
        requestTxUuid !== currentTxUuidRef.current
          ? staleResult
          : undefined;

      try {
        await backgroundApiProxy.serviceGas.abortEstimateFee();

        if (getStaleResult()) {
          return staleResult;
        }

        // Don't reset discountPercent: polling re-enters every tick and a
        // transient 0 would flicker the TRON rental "减免 X%" label and the
        // "优惠发送" button text. A downstream effect refreshes it from
        // originalTotalFiat / totalFiat once the new estimate lands.
        updateSendFeeStatus({
          status: ESendFeeStatus.Loading,
          errMessage: '',
        });

        const presetMultiTxsFee =
          useFeeInTx && !feeInfoEditable
            ? buildPresetMultiTxsFee(unsignedTxs)
            : undefined;

        if (presetMultiTxsFee) {
          const { estimateFeeParams: e } =
            await backgroundApiProxy.serviceGas.buildEstimateFeeParams({
              accountId,
              networkId,
              encodedTx: unsignedTxs[0].encodedTx,
            });
          if (getStaleResult()) {
            return staleResult;
          }

          updateEffectiveFeePayer('user');
          resetGasAccountUiState();
          resetMegafuelEligible();
          updateGasAccountUiState({ payer: 'user' });
          updateSendFeeStatus({
            status: ESendFeeStatus.Success,
            errMessage: '',
          });
          updateTxFeeInfoInit(true);
          updateTxAdvancedSettings({ dataChanged: false });
          return {
            r: undefined,
            e,
            m: presetMultiTxsFee,
          };
        }

        if (isMultiTxs) {
          const vs = await backgroundApiProxy.serviceNetwork.getVaultSettings({
            networkId,
          });
          if (getStaleResult()) {
            return staleResult;
          }
          if (vs?.supportBatchEstimateFee?.[networkId]) {
            try {
              const encodedTxList = unsignedTxs.map((tx) => tx.encodedTx);
              const multiTxsFeeResult =
                await backgroundApiProxy.serviceGas.batchEstimateFee({
                  accountId,
                  networkId,
                  encodedTxs: encodedTxList,
                });
              if (getStaleResult()) {
                return staleResult;
              }
              if (!hasFeeDecimals(multiTxsFeeResult?.common)) {
                throw new OneKeyLocalError(
                  intl.formatMessage({
                    id: ETranslations.send_estimated_gas_failure,
                  }),
                );
              }
              updateSendFeeStatus({
                status: ESendFeeStatus.Success,
                errMessage: '',
              });
              updateTxFeeInfoInit(true);
              return {
                r: undefined,
                e: undefined,
                m: multiTxsFeeResult,
              };
            } catch (e) {
              console.error(e);
              // fallback to single tx estimate fee
            }
          }
        }

        const accountAddress =
          await backgroundApiProxy.serviceAccount.getAccountAddressForApi({
            networkId,
            accountId,
          });
        if (getStaleResult()) {
          return staleResult;
        }

        const { encodedTx, estimateFeeParams: e } =
          await backgroundApiProxy.serviceGas.buildEstimateFeeParams({
            accountId,
            networkId,
            encodedTx: unsignedTxs[0].encodedTx,
          });
        if (getStaleResult()) {
          return staleResult;
        }

        if (isSingleTxWithFeesInfo) {
          const r = unsignedTxs[0].feesInfo;
          if (getStaleResult()) {
            return staleResult;
          }
          if (!hasFeeDecimals(r?.common)) {
            throw new OneKeyLocalError(
              intl.formatMessage({
                id: ETranslations.send_estimated_gas_failure,
              }),
            );
          }
          updateSendFeeStatus({
            status: ESendFeeStatus.Success,
            errMessage: '',
          });
          updateTxFeeInfoInit(true);
          updateTxAdvancedSettings({ dataChanged: false });
          return {
            r,
            e,
            m: undefined,
          };
        }

        if (
          (isLastSwapTxWithFeeInfo || isSecondApproveTxWithFeeInfo) &&
          unsignedTxs[0].feeInfo
        ) {
          const r = unsignedTxs[0].feeInfo;
          if (getStaleResult()) {
            return staleResult;
          }
          if (!hasFeeDecimals(r.common)) {
            throw new OneKeyLocalError(
              intl.formatMessage({
                id: ETranslations.send_estimated_gas_failure,
              }),
            );
          }
          updateSendFeeStatus({
            status: ESendFeeStatus.Success,
            errMessage: '',
          });
          updateTxFeeInfoInit(true);
          updateTxAdvancedSettings({ dataChanged: false });
          return {
            r: {
              ...r,
              gas: r.gas ? [r.gas] : undefined,
              gasEIP1559: r.gasEIP1559 ? [r.gasEIP1559] : undefined,
              feeUTXO: r.feeUTXO ? [r.feeUTXO] : undefined,
              feeTron: r.feeTron ? [r.feeTron] : undefined,
              feeSol: r.feeSol ? [r.feeSol] : undefined,
              feeCkb: r.feeCkb ? [r.feeCkb] : undefined,
              feeAlgo: r.feeAlgo ? [r.feeAlgo] : undefined,
              feeDot: r.feeDot ? [r.feeDot] : undefined,
              feeBudget: r.feeBudget ? [r.feeBudget] : undefined,
              feeNeoN3: r.feeNeoN3 ? [r.feeNeoN3] : undefined,
              feeStarknet: r.feeStarknet ? [r.feeStarknet] : undefined,
            },
            e,
          };
        }

        let lockedUserNonceValue: number | undefined;
        if (txAdvancedSettings.nonce) {
          lockedUserNonceValue = Number(txAdvancedSettings.nonce);
        } else if (typeof unsignedTxs[0].nonce === 'number') {
          lockedUserNonceValue = unsignedTxs[0].nonce;
        } else if (vaultSettings?.nonceRequired) {
          // Submit resolves an unset nonce via `serviceSend.getNextNonce`
          // before broadcast. The backend binds sponsor quotes to this
          // locked nonce, so estimate must mirror the same resolution —
          // otherwise the quote drifts against the broadcast nonce
          // (typically for users with local pending txs, where
          // `max(pending+1, chain)` differs from the chain nonce the
          // backend defaults to) and triggers a 40209 NONCE_CHANGED
          // refresh loop.
          try {
            lockedUserNonceValue =
              await backgroundApiProxy.serviceSend.getNextNonce({
                accountId,
                networkId,
                accountAddress,
              });
          } catch (nonceErr) {
            // Degrade to the pre-fix behavior for this attempt; a
            // downstream 40209 would still route through the Refresh
            // strategy, so the flow stays recoverable.
            console.warn(
              '[GasAccount] pre-estimate nonce lock failed',
              nonceErr,
            );
            lockedUserNonceValue = undefined;
          }
          if (getStaleResult()) {
            return staleResult;
          }
        }
        const lockedUserNonce = Number.isFinite(lockedUserNonceValue)
          ? lockedUserNonceValue
          : undefined;

        const r = await backgroundApiProxy.serviceGas.estimateFee({
          accountId,
          networkId,
          encodedTx,
          accountAddress,
          transfersInfo: unsignedTxs[0].transfersInfo,
          lockedUserNonce,
          gasAccountEnabled:
            !gasAccountDisabledByScenario && !gasAccountTemporarilyDisabled,
          scenario: gasAccountDisabledByScenario
            ? undefined
            : gasAccountScenario,
        });
        // An estimate that was already in flight when the send failed with a
        // result-unknown code must not replace the attempted quote / locked
        // nonce (or anything else on screen).
        if (gasAccountSubmitResultUnknownRef.current) {
          return lastEstimateResultRef.current as typeof staleResult;
        }
        // L3 scenario gate telemetry: surface frontend contract bugs. Both
        // reasons indicate a client-side mismatch with the backend enum; log
        // to console so it shows up in dev/staging. Backend already records
        // `admission_*` events for this, so we don't double-report here.
        // `scenario_disabled_*` is a policy outcome and stays silent per
        // product decision.
        if (
          r.gasAccountScenarioReason === 'scenario_missing' ||
          r.gasAccountScenarioReason === 'scenario_unknown'
        ) {
          console.error(
            '[GasAccount] scenario gate rejected request',
            r.gasAccountScenarioReason,
            { scenario: gasAccountScenario, networkId },
          );
        }
        if (getStaleResult()) {
          return staleResult;
        }
        if (!hasFeeDecimals(r?.common)) {
          throw new OneKeyLocalError(
            intl.formatMessage({
              id: ETranslations.send_estimated_gas_failure,
            }),
          );
        }

        const customRpcInfo =
          r.megafuelEligible || r.gasAccountEligible || r.payer === 'gasAccount'
            ? await backgroundApiProxy.serviceCustomRpc.getCustomRpcForNetwork(
                networkId,
              )
            : undefined;
        if (getStaleResult()) {
          return staleResult;
        }

        const isCustomRpcEnabled = !!(
          customRpcInfo?.rpc && customRpcInfo?.enabled
        );
        // Multi-tx flows fall through to this single-tx estimate path when
        // `batchEstimateFee` is unavailable or fails. The single-tx estimate
        // can return sponsor eligibility (gasAccount / megafuel) for the
        // first tx, but `ServiceSend.batchSignAndSendTransaction` strips
        // `gasAccountUiState` for any batch (a quote is bound to one user tx
        // via payloadHash + locked nonce). Surfacing sponsor UI here would
        // show "0 network fee" / sponsor badge while the actual broadcast
        // falls back to user-paid.
        const sponsorDisabledForBatch = isMultiTxs;
        // Private Send is treated exactly like a normal send for sponsorship:
        // its deposit tx is an ordinary transfer broadcast through the same
        // send-transaction endpoint, so both megafuel (eligibility returned
        // by the estimate for this very tx) and Gas Account (admitted by the
        // backend via scenario='privateSend', OK-59993) apply as-is.
        //
        // `gasAccountTemporarilyDisabled` narrows only the gas-account path.
        // Megafuel is an independent sponsor mechanism and should still be
        // honored when the server indicates `payer='megafuel'`, even when a
        // frontend scenario disables Gas Account.
        //
        // Display payer and submit wiring are derived together from the
        // post-filtered sponsor state so they cannot drift.
        const serverPayer: IGasPayer = r.payer ?? 'user';
        const {
          effectiveFeePayer: nextEffectiveFeePayer,
          selectedPayer: nextSelectedPayer,
        } = resolveSponsorPayerState({
          serverPayer,
          megafuelSponsorable: !!r.megafuelEligible?.sponsorable,
          gasAccountQuoteEligible: isGasAccountQuoteEligible({
            gasAccountEligible: r.gasAccountEligible,
            gasAccountQuote: r.gasAccountQuote,
          }),
          isCustomRpcEnabled,
          sponsorDisabledForBatch,
          sponsorDisabledForExternalAccount: isExternalAccount,
          gasAccountDisabledByScenario,
          gasAccountTemporarilyDisabled,
        });
        updateEffectiveFeePayer(nextEffectiveFeePayer);

        // The sponsor state below is stripped for external accounts, so keep
        // the raw eligibility around for the promo hint before it is cleared.
        setExternalSponsorPromoEligible(
          isExternalAccount && !!r.megafuelEligible?.sponsorable,
        );
        if (
          r.megafuelEligible &&
          !sponsorDisabledForBatch &&
          !isExternalAccount
        ) {
          // if custom rpc is enabled, disable megafuel eligible
          if (isCustomRpcEnabled) {
            r.megafuelEligible = undefined;
            r.gas = r.gas?.map((gas) => ({
              ...gas,
              gasPrice: gas.originalGasPrice ?? gas.gasPrice,
            }));
            updateMegafuelEligible({
              sponsorable: false,
              sponsorName: '',
            });
          } else {
            updateMegafuelEligible(r.megafuelEligible);
          }
        } else {
          if (sponsorDisabledForBatch || isExternalAccount) {
            // Megafuel zeroes `gasPrice` in the estimate (real price kept in
            // `originalGasPrice`); restore it so the regular fee UI and the
            // native-balance precheck operate on the real fee.
            r.megafuelEligible = undefined;
            r.gas = r.gas?.map((gas) => ({
              ...gas,
              gasPrice: gas.originalGasPrice ?? gas.gasPrice,
            }));
          }
          resetMegafuelEligible();
        }

        if (
          isCustomRpcEnabled ||
          gasAccountTemporarilyDisabled ||
          sponsorDisabledForBatch ||
          isExternalAccount ||
          gasAccountDisabledByScenario
        ) {
          resetGasAccountUiState();
          if (isCustomRpcEnabled) {
            updateGasAccountUiState({
              payer: 'user',
              sponsorDisabledByCustomRpc: true,
            });
          } else if (
            gasAccountTemporarilyDisabled ||
            sponsorDisabledForBatch ||
            isExternalAccount ||
            gasAccountDisabledByScenario
          ) {
            // The default state already flags `selectedPayer='user'`,
            // `gasAccountEligible=false`, `idempotencyKey=''`; only the
            // explicit `payer='user'` is worth setting so downstream
            // consumers see a concrete value instead of `undefined`.
            updateGasAccountUiState({ payer: 'user' });
          }
        } else if (r.gasAccountEligible && r.gasAccountQuote) {
          resetGasAccountTemporarilyDisabled();
          // `updateGasAccountUiState` merges and drops undefined fields, so a
          // quote that arrives without `gasAccountSkipReason` / scenario
          // reason / locked nonce would otherwise keep the values written by
          // an earlier self-paid estimate (e.g. the transient skip reason
          // returned right after a login) and leak them into analytics.
          resetGasAccountUiState();
          updateGasAccountUiState({
            payer: r.payer,
            gasAccountEligible: true,
            gasAccountQuote: r.gasAccountQuote,
            selectedPayer: nextSelectedPayer,
            lockedUserNonce,
            idempotencyKey:
              nextSelectedPayer === 'gasAccount'
                ? buildGasAccountIdempotencyKey(r.gasAccountQuote.quoteId)
                : '',
            gasAccountScenarioReason: r.gasAccountScenarioReason,
            gasAccountSkipReason: r.gasAccountSkipReason,
            sponsorDisabledByCustomRpc: false,
          });
        } else {
          resetGasAccountUiState();
          // L3 reason is observational: record it so downstream consumers
          // (and Grafana-equivalent telemetry) can distinguish policy gate
          // from transient chain failure. Do NOT set
          // `gasAccountTemporarilyDisabled` — scenario gate is not a
          // fallback-worthy condition, retrying won't flip it. The member
          // skip reason (OK-64746) is recorded the same way for analytics.
          if (r.gasAccountScenarioReason || r.gasAccountSkipReason) {
            updateGasAccountUiState({
              payer: 'user',
              gasAccountScenarioReason: r.gasAccountScenarioReason,
              gasAccountSkipReason: r.gasAccountSkipReason,
            });
          }
        }

        // if gasEIP1559 returns 5 gas level, then pick the 1st, 3rd and 5th as default gas level
        // these five levels are also provided as predictions on the custom fee page for users to choose
        if (r.gasEIP1559 && r.gasEIP1559.length === 5) {
          r.gasEIP1559 = [r.gasEIP1559[0], r.gasEIP1559[2], r.gasEIP1559[4]];
        } else if (r.gasEIP1559) {
          r.gasEIP1559 = r.gasEIP1559.slice(0, 3);
        }

        // update tron resource rental fee info
        if (r.feeTron && r.feeTron[0]) {
          if (r.feeTron[0].createOrderParams) {
            const {
              createOrderParams,
              saveTRX,
              info,
              payWithUSDT,
              balances,
              tokenPrices,
            } = r.feeTron[0];

            const tokenAddress = network?.isTestnet
              ? tronTokenAddressTestnet[info.payCoinCode]
              : tronTokenAddressMainnet[info.payCoinCode];

            updateTronResourceRentalInfo({
              isResourceRentalNeeded: true,
              isResourceRentalEnabled: tronRentalUpdated.current
                ? undefined
                : true,
              payType: payWithUSDT
                ? ETronResourceRentalPayType.Token
                : ETronResourceRentalPayType.Native,
              payTokenInfo: {
                symbol: info?.payCoinCode ?? '',
                price: tokenPrices[tokenAddress] ?? '0',
                trxRatio: info?.ratio ?? '0',
                exchangeFee: info?.exchangeFee ?? 0,
                payTxFeeAmount: new BigNumber(info?.payCoinAmt ?? 0)
                  .minus(info?.purchaseTRXFee ?? 0)
                  .toFixed(),
                payPurchaseTrxAmount: new BigNumber(
                  info?.purchaseTRXFee ?? 0,
                ).toFixed(),
                extraTrxNum: info?.extraTrxNum ?? 0,
                totalAmount: new BigNumber(info?.payCoinAmt ?? 0).toFixed(),
              },
              saveTRX,
              createOrderParams,
              resourcePrice: {
                price: info.orderPrice,
                minutes: info.pledgeMinute,
              },
            });

            tronRentalUpdated.current = true;

            if (payWithUSDT) {
              // Preserve the enabled state derived from resource rental config.
              updatePayWithTokenInfo({
                address: tokenAddress,
                balance: balances[tokenAddress] ?? '0',
                symbol: info.payCoinCode,
              });
            } else {
              resetPayWithTokenInfo();
            }
          } else {
            resetTronResourceRentalInfo();
            resetPayWithTokenInfo();
            tronRentalUpdated.current = false;
          }
        } else {
          resetTronResourceRentalInfo();
          resetPayWithTokenInfo();
          tronRentalUpdated.current = false;
        }

        updateSendFeeStatus({
          status: ESendFeeStatus.Success,
          errMessage: '',
        });
        updateTxFeeInfoInit(true);
        updateTxAdvancedSettings({ dataChanged: false });
        return {
          r,
          e,
          m: undefined,
        };
      } catch (e) {
        if (getStaleResult()) {
          return staleResult;
        }

        // Mirror the submit-flow strategy table (see
        // `handleGasAccountSubmitError` in TxConfirmActions). Estimate polls on
        // an interval that may request gas account sponsorship unless disabled
        // by scenario or temporary fallback. A sponsor-side failure (e.g.
        // 40_218 SPONSOR_UNAVAILABLE) that isn't classified here would loop:
        // every tick re-asks for a sponsor and gets the same error. Classifying
        // the error and flipping `gasAccountTemporarilyDisabled` forces the
        // next tick onto the user-paid path.
        const gasAccountEntry = getGasAccountErrorEntryForError(
          e,
          EGasAccountRequestStage.Estimate,
        );
        if (
          gasAccountEntry &&
          !gasAccountTemporarilyDisabled &&
          (gasAccountEntry.strategy === EGasAccountErrorStrategy.Fallback ||
            gasAccountEntry.strategy === EGasAccountErrorStrategy.Hint)
        ) {
          if (e) {
            (e as IOneKeyError).autoToast = false;
          }
          updateEffectiveFeePayer('user');
          updateGasAccountTemporarilyDisabled(true);
          resetGasAccountUiState();
          updateGasAccountUiState({ payer: 'user' });
          resetMegafuelEligible();
          updateTxFeeInfoInit(false);
          updateSendFeeStatus({
            status: ESendFeeStatus.Loading,
            errMessage: '',
            discountPercent: 0,
          });
          if (!gasAccountEntry.suppressToast) {
            const message = intl.formatMessage({
              id: getGasAccountErrorMessageKey(
                gasAccountEntry,
                EGasAccountRequestStage.Estimate,
              ),
            });
            // The new page says why under the fee it now shows (T3.7).
            if (layout === 'row') {
              updateSendTxStatus({ sponsorFallbackReason: message });
            } else {
              Toast.warning({ title: message });
            }
          }
          appEventBus.emit(EAppEventBusNames.EstimateTxFeeRetry, undefined);
          return staleResult;
        }
        if (
          gasAccountEntry &&
          gasAccountEntry.strategy === EGasAccountErrorStrategy.Refresh
        ) {
          if (e) {
            (e as IOneKeyError).autoToast = false;
          }
          resetGasAccountUiState();
          resetMegafuelEligible();
          updateTxFeeInfoInit(false);
          updateSendFeeStatus({
            status: ESendFeeStatus.Loading,
            errMessage: '',
            discountPercent: 0,
          });
          // The new page refreshes the fee in place, and its button says so (T3.6).
          if (!gasAccountEntry.suppressToast && layout !== 'row') {
            Toast.warning({
              title: intl.formatMessage({
                id: getGasAccountErrorMessageKey(
                  gasAccountEntry,
                  EGasAccountRequestStage.Estimate,
                ),
              }),
            });
          }
          appEventBus.emit(EAppEventBusNames.EstimateTxFeeRetry, undefined);
          return staleResult;
        }

        const apiError = e as IOneKeyError;
        // The new page says a fee it can't estimate, and why, under its fee row (T3.8): no toast on top of it.
        if (layout === 'row' && apiError) {
          apiError.autoToast = false;
        }
        // Server-driven stop: when the backend marks an error with
        // `stopPolling: true` (e.g. allowance shortage, expired swap quote),
        // retrying with the same input will keep failing. Pause future ticks
        // so the message stays visible without spamming the endpoint. Polling
        // auto-resumes when deps (unsignedTxs/accountId/...) change.
        if (apiError?.data?.stopPolling === true) {
          // Suppress the global error toast — the inline fee error already
          // carries the same message and stays visible after polling stops,
          // so a transient toast on top would be redundant. Mirrors the
          // sponsor-fallback branches above.
          apiError.autoToast = false;
          setStopPolling(true);
        }

        updateTxFeeInfoInit(true);
        updateTxAdvancedSettings({ dataChanged: false });
        updateSendFeeStatus({
          status: ESendFeeStatus.Error,
          // Clear discount here because the loading reset above intentionally
          // preserves it for no-flicker polling; the downstream recompute effect
          // only depends on fee/rental inputs, so an error path would otherwise
          // strand the TRON rental "减免 X%" / "优惠发送" badge over an Error UI.
          discountPercent: 0,
          // Inner JSON-RPC error first so `execution reverted: ...` from the
          // upstream node survives the OneKey API response wrapper — the outer
          // `translatedMessage/message` is generic server-side packaging text
          // and would otherwise hide the real RPC failure reason from the user.
          errMessage:
            (e as { data: { data: IOneKeyRpcError } }).data?.data?.res?.error
              ?.message ??
            apiError?.data?.translatedMessage ??
            apiError?.data?.message ??
            apiError?.message ??
            (e as Error).message ??
            e,
        });
        // The previous estimate may have populated sponsor state (badge, quote)
        // or the external-account promo hint. Clear them together with the
        // payer so a stale "free" UI never survives a failed re-estimate and
        // misleads the user or leaks an expired quote into submit.
        updateEffectiveFeePayer('user');
        resetGasAccountUiState();
        resetMegafuelEligible();
        setExternalSponsorPromoEligible(false);
      }
    },
    [
      accountId,
      isExternalAccount,
      isLastSwapTxWithFeeInfo,
      isMultiTxs,
      isSecondApproveTxWithFeeInfo,
      isSingleTxWithFeesInfo,
      feeInfoEditable,
      network?.isTestnet,
      networkId,
      unsignedTxs,
      useFeeInTx,
      gasAccountTemporarilyDisabled,
      gasAccountDisabledByScenario,
      resetGasAccountTemporarilyDisabled,
      updateGasAccountTemporarilyDisabled,
      resetGasAccountUiState,
      resetMegafuelEligible,
      resetPayWithTokenInfo,
      resetTronResourceRentalInfo,
      updateEffectiveFeePayer,
      updateGasAccountUiState,
      updateMegafuelEligible,
      updatePayWithTokenInfo,
      updateSendFeeStatus,
      updateTronResourceRentalInfo,
      updateTxAdvancedSettings,
      updateTxFeeInfoInit,
      txAdvancedSettings.nonce,
      vaultSettings?.nonceRequired,
      gasAccountScenario,
      intl,
      layout,
      updateSendTxStatus,
    ],
    {
      watchLoading: true,
      pollingInterval: vaultSettings?.estimatedFeePollingInterval
        ? timerUtils.getTimeDurationMs({
            seconds: vaultSettings?.estimatedFeePollingInterval,
          })
        : undefined,
      // Also paused after a result-unknown Gas Account send: a fresh
      // estimate would replace the attempted quote / locked nonce.
      overrideIsFocused: (isPageFocused) =>
        isPageFocused &&
        sendSelectedFee.feeType !== EFeeType.Custom &&
        !sendTxStatus.isSubmitting &&
        !gasAccountSubmitResultUnknown,
    },
  );

  const { r: txFee, e: estimateFeeParams, m: multiTxsFee } = result ?? {};
  lastEstimateResultRef.current = result;

  const txFeeCommon = txFee?.common ?? multiTxsFee?.common;
  const gasAccountFeeNative = useMemo(() => {
    if (!network) {
      return '0';
    }

    return chainValueUtils.convertChainValueToAmount({
      value: gasAccountMaxFee || '0',
      network,
    });
  }, [gasAccountMaxFee, network]);
  const gasAccountFeeFiat = useMemo(
    () =>
      new BigNumber(gasAccountFeeNative || 0).times(
        txFeeCommon?.nativeTokenPrice ?? 0,
      ),
    [gasAccountFeeNative, txFeeCommon?.nativeTokenPrice],
  );
  const isGasAccountFree = isGasAccountSponsored;

  const openFeeEditorEnabled =
    !isLastSwapTxWithFeeInfo &&
    !isSecondApproveTxWithFeeInfo &&
    (!!vaultSettings?.editFeeEnabled || !!vaultSettings?.checkFeeDetailEnabled);

  const minimumGasLimit = isMultiTxs
    ? undefined
    : getEvmThorSwapGasLimit({
        networkId,
        buildTx: unsignedTxs[0]?.swapInfo?.swapBuildResData,
        isSponsored: isPayerManagedByService,
      });

  const feeSelectorItems: IFeeSelectorItem[] = useMemo(() => {
    const items = [];
    const useDappFeeAndNotEditFee =
      vaultSettings?.editFeeEnabled && !feeInfoEditable && useFeeInTx;
    // dApp-built SOL txs are passed through unmodified (OK-64196), so show the
    // priority fee the tx actually carries instead of the server estimate. Also
    // applied to the base-fee-only fallback so a missing server preset cannot
    // hide that priority fee from the display and balance checks.
    const applySolPriorityFeeInTx = (feeInfo: IFeeInfoUnit) => {
      if (!useDappFeeAndNotEditFee || network?.impl !== IMPL_SOL) {
        return;
      }
      const computeUnitPriceInTx =
        estimateFeeParams?.estimateFeeParamsSol?.computeUnitPriceInTx;
      if (!isNil(computeUnitPriceInTx)) {
        feeInfo.feeSol = {
          ...feeInfo.feeSol,
          computeUnitPrice: computeUnitPriceInTx,
        };
      }
    };
    if (txFee) {
      const feeLength =
        txFee.gasEIP1559?.length ||
        txFee.gas?.length ||
        txFee.feeUTXO?.length ||
        txFee.feeTron?.length ||
        txFee.feeSol?.length ||
        txFee.feeCkb?.length ||
        txFee.feeAlgo?.length ||
        txFee.feeDot?.length ||
        txFee.feeBudget?.length ||
        txFee.feeNeoN3?.length ||
        txFee.feeStarknet?.length ||
        0;

      for (let i = 0; i < feeLength; i += 1) {
        const feeInfo: IFeeInfoUnit = {
          common: txFee?.common,
          gas: txFee.gas?.[i],
          gasEIP1559: txFee.gasEIP1559?.[i],
          feeUTXO: txFee.feeUTXO?.[i],
          feeTron: txFee.feeTron?.[i],
          feeSol: txFee.feeSol?.[i],
          feeCkb: txFee.feeCkb?.[i],
          feeAlgo: txFee.feeAlgo?.[i],
          feeDot: txFee.feeDot?.[i],
          feeBudget: txFee.feeBudget?.[i],
          feeNeoN3: txFee.feeNeoN3?.[i],
          feeStarknet: txFee.feeStarknet?.[i],
        };

        if (useDappFeeAndNotEditFee && network) {
          const { tip } = unsignedTxs[0].encodedTx as IEncodedTxDot;
          const feeDecimals = feeInfo.common?.feeDecimals;
          if (feeInfo.feeDot && tip && typeof feeDecimals === 'number') {
            // Only the fee display is affected on sendConfirm page
            feeInfo.feeDot = {
              ...feeInfo.feeDot,
              extraTipInDot: new BigNumber(tip)
                .shiftedBy(-feeDecimals)
                .toFixed(),
            };
          }

          if (
            network &&
            network.impl === IMPL_APTOS &&
            unsignedTxs.length > 0
          ) {
            const { gas_unit_price: aptosGasPrice } = unsignedTxs[0]
              .encodedTx as IEncodedTxAptos;
            // use dApp fee
            if (aptosGasPrice) {
              const gasPrice = chainValueUtils.convertChainValueToGwei({
                value: aptosGasPrice,
                network,
              });

              feeInfo.gas = {
                ...feeInfo.gas,
                gasPrice,
                gasLimit: feeInfo.gas?.gasLimit ?? '1',
              };
            }
          }

          applySolPriorityFeeInTx(feeInfo);
        }

        items.push({
          label: intl.formatMessage({
            id: getFeeLabel({
              feeType: EFeeType.Standard,
              presetIndex: i,
              isSinglePreset,
            }),
          }),
          icon: getFeeIcon({
            feeType: EFeeType.Standard,
            presetIndex: i,
            isSinglePreset,
          }),
          value: i,
          feeInfo,
          type: EFeeType.Standard,
        });
      }

      // only have base fee fallback
      if (items.length === 0) {
        const fallbackFeeInfo: IFeeInfoUnit = {
          common: txFee.common,
        };
        applySolPriorityFeeInTx(fallbackFeeInfo);
        items.push({
          label: intl.formatMessage({
            id: getFeeLabel({ feeType: EFeeType.Standard, presetIndex: 0 }),
          }),
          icon: getFeeIcon({ feeType: EFeeType.Standard, presetIndex: 0 }),
          value: 1,
          feeInfo: fallbackFeeInfo,
          type: EFeeType.Standard,
        });
      }

      updateIsSinglePreset(items.length === 1);

      if (vaultSettings?.editFeeEnabled && feeInfoEditable && !isMultiTxs) {
        let customFeeInfo: IFeeInfoUnit = {
          common: txFee.common,
        };

        if (txFee.gas && !isEmpty(txFee.gas)) {
          customFeeInfo.gas = {
            ...(txFee.gas[sendSelectedFee.presetIndex] ?? txFee.gas[0]),
            ...customFee?.gas,
          };
        }

        if (txFee.gasEIP1559 && !isEmpty(txFee.gasEIP1559)) {
          customFeeInfo.gasEIP1559 = {
            ...(txFee.gasEIP1559[sendSelectedFee.presetIndex] ??
              txFee.gasEIP1559[0]),
            ...customFee?.gasEIP1559,
          };
        }

        if (txFee.feeUTXO && !isEmpty(txFee.feeUTXO)) {
          customFeeInfo.feeUTXO = {
            ...(txFee.feeUTXO[sendSelectedFee.presetIndex] ?? txFee.feeUTXO[0]),
            ...customFee?.feeUTXO,
          };
        }

        if (txFee.feeSol && !isEmpty(txFee.feeSol)) {
          customFeeInfo.feeSol = {
            ...(txFee.feeSol[sendSelectedFee.presetIndex] ?? txFee.feeSol[0]),
            ...customFee?.feeSol,
          };
        }

        if (txFee.feeCkb && !isEmpty(txFee.feeCkb)) {
          customFeeInfo.feeCkb = {
            ...(txFee.feeCkb[sendSelectedFee.presetIndex] ?? txFee.feeCkb[0]),
            ...customFee?.feeCkb,
          };
        }

        if (txFee.feeAlgo && !isEmpty(txFee.feeAlgo)) {
          customFeeInfo.feeAlgo = {
            ...(txFee.feeAlgo[sendSelectedFee.presetIndex] ?? txFee.feeAlgo[0]),
            ...(customFee?.feeAlgo ?? {
              minFee: ALGO_TX_MIN_FEE,
              baseFee: ALGO_TX_MIN_FEE,
            }),
          };
        }

        if (txFee.feeDot && !isEmpty(txFee.feeDot)) {
          customFeeInfo.feeDot = {
            ...(txFee.feeDot[sendSelectedFee.presetIndex] ?? txFee.feeDot[0]),
            ...(customFee?.feeDot ?? { extraTipInDot: '0' }),
          };
        }

        if (txFee.feeBudget && !isEmpty(txFee.feeBudget)) {
          customFeeInfo.feeBudget = {
            ...(txFee.feeBudget[sendSelectedFee.presetIndex] ??
              txFee.feeBudget[0]),
            ...customFee?.feeBudget,
          };
        }

        if (txFee.feeNeoN3 && !isEmpty(txFee.feeNeoN3)) {
          customFeeInfo.feeNeoN3 = {
            ...(txFee.feeNeoN3[sendSelectedFee.presetIndex] ??
              txFee.feeNeoN3[0]),
            ...customFee?.feeNeoN3,
          };
        }

        const estimatedStarknetFee =
          txFee.feeStarknet?.[sendSelectedFee.presetIndex] ??
          txFee.feeStarknet?.[0];
        if (estimatedStarknetFee) {
          const bounds = customFee?.feeStarknet ?? estimatedStarknetFee;
          customFeeInfo.feeStarknet = {
            ...estimatedStarknetFee,
            l1Gas: bounds.l1Gas,
            l2Gas: bounds.l2Gas,
            l1DataGas: bounds.l1DataGas,
          };
        }

        if (network && !feeInTxUpdated.current) {
          let originalFeeChanged = false;

          const defaultCustomFeeEnabled =
            !estimatedStarknetFee &&
            defaultCustomFeeInfo?.enabled &&
            defaultCustomFeeInfo?.feeInfo;

          // Saved custom fee has the highest priority
          if (defaultCustomFeeEnabled) {
            customFeeInfo = {
              ...customFeeInfo,
              ...defaultCustomFeeInfo.feeInfo,

              // for gas & gasEIP1559, always use latest gasLimit
              gas: customFeeInfo.gas
                ? {
                    ...customFeeInfo.gas,
                    gasPrice: defaultCustomFeeInfo.feeInfo.gas?.gasPrice ?? '',
                  }
                : undefined,
              gasEIP1559: customFeeInfo.gasEIP1559
                ? {
                    ...customFeeInfo.gasEIP1559,
                    baseFeePerGas:
                      defaultCustomFeeInfo.feeInfo.gasEIP1559?.baseFeePerGas ??
                      customFeeInfo.gasEIP1559?.baseFeePerGas ??
                      '',
                    maxFeePerGas:
                      defaultCustomFeeInfo.feeInfo.gasEIP1559?.maxFeePerGas ??
                      customFeeInfo.gasEIP1559?.maxFeePerGas ??
                      '',
                    maxPriorityFeePerGas:
                      defaultCustomFeeInfo.feeInfo.gasEIP1559
                        ?.maxPriorityFeePerGas ??
                      customFeeInfo.gasEIP1559?.maxPriorityFeePerGas ??
                      '',
                    confidence:
                      defaultCustomFeeInfo.feeInfo.gasEIP1559?.confidence ??
                      customFeeInfo.gasEIP1559?.confidence ??
                      0,
                    gasPrice:
                      defaultCustomFeeInfo.feeInfo.gasEIP1559?.gasPrice ??
                      customFeeInfo.gasEIP1559?.gasPrice ??
                      '',
                  }
                : undefined,

              feeBudget: customFeeInfo.feeBudget
                ? {
                    ...customFeeInfo.feeBudget,
                    gasPrice:
                      defaultCustomFeeInfo.feeInfo.feeBudget?.gasPrice ??
                      customFeeInfo.feeBudget?.gasPrice ??
                      '',
                  }
                : undefined,
            };

            originalFeeChanged = true;
          } else if (useFeeInTx) {
            const selectedFeeResult = calculateTotalFeeRange({
              feeInfo: customFeeInfo,
              txSize: unsignedTxs?.[0]?.txSize ?? 0,
              estimateFeeParams,
            });

            const {
              gas,
              gasLimit,
              gasPrice,
              maxFeePerGas,
              maxPriorityFeePerGas,
            } = unsignedTxs[0].encodedTx as IEncodedTxEvm;

            const limit = gasLimit || gas;
            if (
              maxFeePerGas &&
              maxPriorityFeePerGas &&
              customFeeInfo.gasEIP1559
            ) {
              customFeeInfo.gasEIP1559 = {
                ...customFeeInfo.gasEIP1559,
                maxFeePerGas: chainValueUtils.convertChainValueToGwei({
                  value: maxFeePerGas,
                  network,
                }),
                maxPriorityFeePerGas: chainValueUtils.convertChainValueToGwei({
                  value: maxPriorityFeePerGas,
                  network,
                }),
                gasLimit: limit ?? customFeeInfo.gasEIP1559?.gasLimit,
                gasLimitForDisplay:
                  limit ?? customFeeInfo.gasEIP1559?.gasLimitForDisplay,
              };
              originalFeeChanged = true;
            } else if (gasPrice && customFeeInfo.gas) {
              customFeeInfo.gas = {
                ...customFeeInfo.gas,
                gasPrice: chainValueUtils.convertChainValueToGwei({
                  value: gasPrice,
                  network,
                }),
                gasLimit: limit ?? customFeeInfo.gas?.gasLimit,
                gasLimitForDisplay:
                  limit ?? customFeeInfo.gas?.gasLimitForDisplay,
              };
              originalFeeChanged = true;
            } else if (limit) {
              if (customFeeInfo.gasEIP1559) {
                customFeeInfo.gasEIP1559 = {
                  ...customFeeInfo.gasEIP1559,
                  gasLimit: limit,
                  gasLimitForDisplay: limit,
                };
                originalFeeChanged = true;
              }
              if (customFeeInfo.gas) {
                customFeeInfo.gas = {
                  ...customFeeInfo.gas,
                  gasLimit: limit,
                  gasLimitForDisplay: limit,
                };
                originalFeeChanged = true;
              }
            }

            const dappFeeResult = calculateTotalFeeRange({
              feeInfo: customFeeInfo,
              txSize: unsignedTxs?.[0]?.txSize ?? 0,
              estimateFeeParams,
            });

            console.log('selectedFeeResult >>>>>>>>>>>>>', selectedFeeResult);
            console.log('dappFeeResult >>>>>>>>>>>>>', dappFeeResult);

            if (new BigNumber(dappFeeResult.max).gte(selectedFeeResult.max)) {
              originalFeeChanged = false;
            }
          }

          if (originalFeeChanged) {
            updateSendSelectedFee({
              feeType: EFeeType.Custom,
              presetIndex: 0,
              source:
                useFeeInTx && !defaultCustomFeeEnabled ? 'dapp' : 'wallet',
            });
            updateCustomFee(customFeeInfo);
          }

          feeInTxUpdated.current = true;
        }

        items.push({
          label: intl.formatMessage({
            id: getFeeLabel({ feeType: EFeeType.Custom }),
          }),
          icon: getFeeIcon({ feeType: EFeeType.Custom }),
          value: items.length,
          feeInfo: customFeeInfo,
          type: EFeeType.Custom,
        });
      }

      if (
        vaultSettings?.editFeeEnabled &&
        useFeeInTx &&
        !feeInfoEditable &&
        !isMultiTxs
      ) {
        const customFeeInfo: IFeeInfoUnit = {
          common: txFee.common,
        };

        if (txFee.feeUTXO && !isEmpty(txFee.feeUTXO)) {
          customFeeInfo.feeUTXO = {
            ...txFee.feeUTXO[sendSelectedFee.presetIndex],
            ...customFee?.feeUTXO,
          };
        }

        if (!feeInTxUpdated.current) {
          const { fee } = unsignedTxs[0].encodedTx as IEncodedTxBtc;

          if (txFee.feeUTXO && fee) {
            customFeeInfo.feeUTXO = {
              feeValue: fee,
            };

            updateSendSelectedFee({
              feeType: EFeeType.Custom,
              presetIndex: 0,
              source: 'dapp',
            });

            updateCustomFee(customFeeInfo);
          }

          feeInTxUpdated.current = true;
        }

        items.push({
          label: intl.formatMessage({
            id: getFeeLabel({ feeType: EFeeType.Custom }),
          }),
          icon: getFeeIcon({ feeType: EFeeType.Custom }),
          value: items.length,
          feeInfo: customFeeInfo,
          type: EFeeType.Custom,
        });
      }

      return isMultiTxs
        ? items
        : items.map((item) => ({
            ...item,
            feeInfo: applyEvmThorSwapGasLimit({
              networkId,
              buildTx: unsignedTxs[0]?.swapInfo?.swapBuildResData,
              gasInfo: item.feeInfo,
              isSponsored: isPayerManagedByService,
            }),
          }));
    }

    return [];
  }, [
    txFee,
    updateIsSinglePreset,
    vaultSettings?.editFeeEnabled,
    feeInfoEditable,
    isMultiTxs,
    networkId,
    isPayerManagedByService,
    useFeeInTx,
    network,
    intl,
    isSinglePreset,
    unsignedTxs,
    sendSelectedFee.presetIndex,
    customFee?.gas,
    customFee?.gasEIP1559,
    customFee?.feeUTXO,
    customFee?.feeSol,
    customFee?.feeCkb,
    customFee?.feeAlgo,
    customFee?.feeDot,
    customFee?.feeBudget,
    customFee?.feeNeoN3,
    customFee?.feeStarknet,
    defaultCustomFeeInfo?.enabled,
    defaultCustomFeeInfo?.feeInfo,
    estimateFeeParams,
    updateSendSelectedFee,
    updateCustomFee,
  ]);

  const multiTxsFeeSelectorItems: IMultiTxsFeeSelectorItem[] = useMemo(() => {
    const items = [];

    if (multiTxsFee) {
      const feeItem = multiTxsFee.txFees[0];
      const feeLength =
        feeItem.gasEIP1559?.length ||
        feeItem.gas?.length ||
        feeItem.feeStarknet?.length ||
        0;

      for (let i = 0; i < feeLength; i += 1) {
        const feeInfos: IFeeInfoUnit[] = multiTxsFee.txFees.map((fee) => ({
          common: multiTxsFee.common,
          gas: fee.gas?.[i],
          gasEIP1559: fee.gasEIP1559?.[i],
          feeStarknet: fee.feeStarknet?.[i],
        }));

        items.push({
          label: intl.formatMessage({
            id: getFeeLabel({
              feeType: EFeeType.Standard,
              presetIndex: i,
              isSinglePreset,
            }),
          }),
          icon: getFeeIcon({
            feeType: EFeeType.Standard,
            presetIndex: i,
            isSinglePreset,
          }),
          value: i,
          feeInfos,
          type: EFeeType.Standard,
        });
      }

      updateIsSinglePreset(items.length === 1);

      return items;
    }

    return [];
  }, [multiTxsFee, updateIsSinglePreset, intl, isSinglePreset]);

  // What a fee costs across the request's transactions. The selected fee and each of the new page's choices are
  // counted the same way.
  const computeFeeTotals = useCallback(
    (selectedFeeInfos: IFeeInfoUnit[]) => {
      const feeInfos: {
        feeInfo: IFeeInfoUnit;
        total: string;
        totalMin: string;
        totalNative: string;
        totalNativeMin: string;
        totalFiat: string;
        totalFiatMin: string;
        totalNativeForDisplay: string;
        totalFiatForDisplay: string;
        totalNativeMinForDisplay: string;
        totalFiatMinForDisplay: string;
        originalTotalNative?: string;
        originalTotalFiat?: string;
      }[] = [];

      let baseGasLimit =
        selectedFeeInfos[0].gas?.gasLimit ??
        selectedFeeInfos[0].gasEIP1559?.gasLimit;

      let total = new BigNumber(0);
      let totalMin = new BigNumber(0);
      let totalNative = new BigNumber(0);
      let totalNativeMin = new BigNumber(0);
      let totalFiat = new BigNumber(0);
      let totalFiatMin = new BigNumber(0);
      let totalNativeForDisplay = new BigNumber(0);
      let totalNativeMinForDisplay = new BigNumber(0);
      let totalFiatForDisplay = new BigNumber(0);
      let totalFiatMinForDisplay = new BigNumber(0);
      let originalTotalNative: BigNumber | undefined;
      let originalTotalFiat: BigNumber | undefined;

      for (let i = 0; i < unsignedTxs.length; i += 1) {
        const selectedFeeInfo = selectedFeeInfos[i];

        const unsignedTx = unsignedTxs[i];
        let specialGasLimit: string | undefined;

        // build second approve tx fee info base on first approve fee info
        if (
          !selectedFeeInfo &&
          ((isMultiTxs && unsignedTx.approveInfo && i !== 0) ||
            isSecondApproveTxWithFeeInfo)
        ) {
          specialGasLimit = new BigNumber(baseGasLimit ?? 0)
            .times(BATCH_SEND_TXS_FEE_UP_RATIO_FOR_APPROVE)
            .toFixed();
          baseGasLimit = specialGasLimit;
        }
        // build swap tx fee info base on first approve fee info
        else if (
          (isLastSwapTxWithFeeInfo || !selectedFeeInfo) &&
          (isLastSwapTxWithFeeInfo || isMultiTxs) &&
          unsignedTx.swapInfo &&
          (selectedFeeInfos[0].gas || selectedFeeInfos[0].gasEIP1559)
        ) {
          const swapInfo = unsignedTx.swapInfo;
          const internalSwapGasLimit =
            swapInfo.swapBuildResData.result.gasLimit;
          const internalSwapRoutes =
            swapInfo.swapBuildResData.result.routesData;

          if (!isNil(internalSwapGasLimit)) {
            specialGasLimit = new BigNumber(internalSwapGasLimit).toFixed();
          } else if (internalSwapRoutes && internalSwapRoutes.length > 0) {
            const allRoutesLength = internalSwapRoutes.reduce(
              (acc, cur) => acc.plus(cur.subRoutes?.flat().length ?? 1),
              new BigNumber(0),
            );
            specialGasLimit = new BigNumber(baseGasLimit ?? 0)
              .times(
                allRoutesLength
                  .plus(BATCH_SEND_TXS_FEE_UP_RATIO_FOR_SWAP)
                  .plus(BATCH_APPROVE_GAS_FEE_RATIO_FOR_SWAP),
              )
              .toFixed();
          } else {
            specialGasLimit = new BigNumber(baseGasLimit ?? 0)
              .times(BATCH_SEND_TXS_FEE_UP_RATIO_FOR_SWAP)
              .plus(BATCH_APPROVE_GAS_FEE_RATIO_FOR_SWAP)
              .toFixed();
          }
        }

        const baseSelectedFeeInfo = selectedFeeInfo ?? selectedFeeInfos[0];

        let txFeeInfo = {
          ...baseSelectedFeeInfo,
          gas: baseSelectedFeeInfo.gas
            ? {
                ...baseSelectedFeeInfo.gas,
                gasLimit: specialGasLimit ?? baseSelectedFeeInfo.gas?.gasLimit,
                gasLimitForDisplay:
                  specialGasLimit ??
                  baseSelectedFeeInfo.gas?.gasLimitForDisplay,
              }
            : undefined,
          gasEIP1559: baseSelectedFeeInfo.gasEIP1559
            ? {
                ...baseSelectedFeeInfo.gasEIP1559,
                gasLimit:
                  specialGasLimit ?? baseSelectedFeeInfo.gasEIP1559?.gasLimit,
                gasLimitForDisplay:
                  specialGasLimit ??
                  baseSelectedFeeInfo.gasEIP1559?.gasLimitForDisplay,
              }
            : undefined,
        };
        if (!isMultiTxs) {
          txFeeInfo = applyEvmThorSwapGasLimit({
            networkId,
            buildTx: unsignedTx.swapInfo?.swapBuildResData,
            gasInfo: txFeeInfo,
            isSponsored: isPayerManagedByService,
          });
        }

        const feeResult = calculateFeeForSend({
          feeInfo: txFeeInfo,
          nativeTokenPrice: txFeeCommon?.nativeTokenPrice ?? 0,
          txSize: unsignedTx.txSize,
          estimateFeeParams,
        });

        total = total.plus(feeResult.total);
        totalMin = totalMin.plus(feeResult.totalMin);
        totalNative = totalNative.plus(feeResult.totalNative);
        totalNativeMin = totalNativeMin.plus(feeResult.totalNativeMin);
        totalFiat = totalFiat.plus(feeResult.totalFiat);
        totalFiatMin = totalFiatMin.plus(feeResult.totalFiatMin);
        totalNativeForDisplay = totalNativeForDisplay.plus(
          feeResult.totalNativeForDisplay,
        );
        totalNativeMinForDisplay = totalNativeMinForDisplay.plus(
          feeResult.totalNativeMinForDisplay,
        );
        totalFiatForDisplay = totalFiatForDisplay.plus(
          feeResult.totalFiatForDisplay,
        );
        totalFiatMinForDisplay = totalFiatMinForDisplay.plus(
          feeResult.totalFiatMinForDisplay,
        );

        if (!isNil(feeResult.originalTotalNative)) {
          originalTotalNative = (originalTotalNative ?? new BigNumber(0)).plus(
            feeResult.originalTotalNative,
          );
        }

        if (!isNil(feeResult.originalTotalFiat)) {
          originalTotalFiat = (originalTotalFiat ?? new BigNumber(0)).plus(
            feeResult.originalTotalFiat,
          );
        }

        feeInfos.push({
          feeInfo: txFeeInfo,
          total: feeResult.total,
          totalMin: feeResult.totalMin,
          totalNative: feeResult.totalNative,
          totalNativeMin: feeResult.totalNativeMin,
          totalNativeMinForDisplay: feeResult.totalNativeMinForDisplay,
          totalFiat: feeResult.totalFiat,
          totalFiatMin: feeResult.totalFiatMin,
          totalFiatMinForDisplay: feeResult.totalFiatMinForDisplay,
          totalNativeForDisplay: feeResult.totalNativeForDisplay,
          totalFiatForDisplay: feeResult.totalFiatForDisplay,
          originalTotalNative: feeResult.originalTotalNative,
          originalTotalFiat: feeResult.originalTotalFiat,
        });
      }

      // Due to the tendency to use higher fee estimates for approve&swap multi-txs to ensure success,
      // we adjust the displayed fee to be closer to the actual on-chain cost for the user
      if (
        isEmpty(multiTxsFeeSelectorItems) &&
        isMultiTxs &&
        unsignedTxs.some((tx) => tx.approveInfo) &&
        unsignedTxs.some((tx) => tx.swapInfo)
      ) {
        totalNativeForDisplay = totalNativeForDisplay.times(
          BATCH_SEND_TXS_FEE_DOWN_RATIO_FOR_TOTAL,
        );
        totalFiatForDisplay = totalFiatForDisplay.times(
          BATCH_SEND_TXS_FEE_DOWN_RATIO_FOR_TOTAL,
        );
      }

      return {
        feeInfos,
        total: total.toFixed(),
        totalMin: totalMin.toFixed(),
        totalNative: totalNative.toFixed(),
        totalNativeMin: totalNativeMin.toFixed(),
        totalFiat: totalFiat.toFixed(),
        totalFiatMin: totalFiatMin.toFixed(),
        totalNativeForDisplay: totalNativeForDisplay.toFixed(),
        totalNativeMinForDisplay: totalNativeMinForDisplay.toFixed(),
        totalFiatForDisplay: totalFiatForDisplay.toFixed(),
        totalFiatMinForDisplay: totalFiatMinForDisplay.toFixed(),
        originalTotalNative: originalTotalNative?.toFixed(),
        originalTotalFiat: originalTotalFiat?.toFixed(),
      };
    },
    [
      estimateFeeParams,
      isLastSwapTxWithFeeInfo,
      isMultiTxs,
      isPayerManagedByService,
      isSecondApproveTxWithFeeInfo,
      multiTxsFeeSelectorItems,
      networkId,
      txFeeCommon?.nativeTokenPrice,
      unsignedTxs,
    ],
  );

  const { selectedFee } = useMemo(() => {
    let selectedFeeInfos: IFeeInfoUnit[] = [];

    if (isEmpty(feeSelectorItems) && isEmpty(multiTxsFeeSelectorItems))
      return {};

    if (!isEmpty(multiTxsFeeSelectorItems)) {
      if (sendSelectedFee.feeType === EFeeType.Custom) {
        selectedFeeInfos =
          multiTxsFeeSelectorItems[multiTxsFeeSelectorItems.length - 1]
            .feeInfos;
      } else {
        selectedFeeInfos =
          multiTxsFeeSelectorItems[
            getPickedPresetIndex(
              multiTxsFeeSelectorItems,
              sendSelectedFee.presetIndex,
            )
          ].feeInfos;
      }
    } else if (sendSelectedFee.feeType === EFeeType.Custom) {
      selectedFeeInfos = [
        feeSelectorItems[feeSelectorItems.length - 1].feeInfo,
      ];
    } else {
      selectedFeeInfos = [
        feeSelectorItems[
          getPickedPresetIndex(feeSelectorItems, sendSelectedFee.presetIndex)
        ].feeInfo,
      ];
    }

    return { selectedFee: computeFeeTotals(selectedFeeInfos) };
  }, [
    computeFeeTotals,
    feeSelectorItems,
    multiTxsFeeSelectorItems,
    sendSelectedFee.feeType,
    sendSelectedFee.presetIndex,
  ]);

  const handleApplyFeeInfo = useCallback(
    ({
      feeType,
      presetIndex,
      customFeeInfo,
      source,
    }: {
      feeType: EFeeType;
      presetIndex: number;
      customFeeInfo: IFeeInfoUnit;
      source?: 'dapp' | 'wallet';
    }) => {
      if (feeType === EFeeType.Custom) {
        updateSendSelectedFee({
          feeType: EFeeType.Custom,
          presetIndex: 0,
          source,
        });
        updateCustomFee(customFeeInfo);
      } else {
        updateSendSelectedFee({
          feeType,
          presetIndex,
        });
        void backgroundApiProxy.serviceGas.updateFeePresetIndex({
          networkId,
          presetIndex,
        });
      }
    },
    [networkId, updateCustomFee, updateSendSelectedFee],
  );

  useLayoutEffect(() => {
    if (!currentTxUuid || lastTxUuidRef.current === currentTxUuid) {
      return;
    }

    lastTxUuidRef.current = currentTxUuid;
    feeRequestIdRef.current += 1;
    feeInTxUpdated.current = false;
    tronRentalUpdated.current = false;
    setResult(undefined);
    resetTxFeeState();
    updateSendFeeStatus({
      status: ESendFeeStatus.Loading,
      errMessage: '',
      discountPercent: 0,
    });
    void backgroundApiProxy.serviceGas.abortEstimateFee();
  }, [currentTxUuid, resetTxFeeState, setResult, updateSendFeeStatus]);

  useEffect(() => {
    if (selectedFee && !isEmpty(selectedFee.feeInfos)) {
      updateSendSelectedFeeInfo(selectedFee);
    }
  }, [selectedFee, updateSendSelectedFeeInfo]);

  useEffect(() => {
    if (!isNil(vaultSettings?.defaultFeePresetIndex)) {
      updateSendSelectedFee({
        feeType: EFeeType.Standard,
        presetIndex: vaultSettings?.defaultFeePresetIndex,
        source: 'wallet',
      });
    }
  }, [
    currentTxUuid,
    networkId,
    updateSendSelectedFee,
    vaultSettings?.defaultFeePresetIndex,
  ]);

  useEffect(() => {
    if (!txFeeInfoInit) return;

    if (isGasAccountSelected) {
      // Gas Account sponsorship only covers the network fee, not the
      // principal native amount being transferred or chain-specific extra
      // fees paid from the user's native balance (e.g. Solana SPL token
      // account creation rent). Still validate that the user holds enough
      // native balance for `amountToUpdate + extraFee`, otherwise the
      // top-up alert disappears and Confirm becomes clickable until the
      // submit fails on chain.
      if (nativeTokenInfo.isLoading || !nativeTokenInfo) return;

      const requiredNativeBalance = new BigNumber(
        nativeTokenTransferAmountToUpdate.amountToUpdate ?? 0,
      ).plus(extraFeeInfo.feeNative ?? 0);
      const fillUpNativeBalance = requiredNativeBalance.minus(
        nativeTokenInfo.balance ?? 0,
      );
      const decodedTx = decodedTxs[0];
      let isInsufficientNativeBalance =
        nativeTokenTransferAmountToUpdate.isMaxSend
          ? false
          : requiredNativeBalance.gt(nativeTokenInfo.balance ?? 0);
      if (decodedTx && decodedTx.isPsbt) {
        isInsufficientNativeBalance = false;
      }

      updateSendTxStatus({
        isInsufficientNativeBalance,
        isInsufficientTokenBalance: false,
        fillUpNativeBalance: fillUpNativeBalance
          .sd(4, BigNumber.ROUND_UP)
          .toFixed(),
        fillUpTokenBalance: '0',
        isBaseOnEstimateMaxFee: false,
        maxFeeNative: '0',
      });
      return;
    }

    if (payWithTokenInfo.enabled) {
      let requiredTokenBalance = new BigNumber(tokenTransferAmount ?? 0);

      if (
        isResourceRentalNeeded &&
        isResourceRentalEnabled &&
        payType === ETronResourceRentalPayType.Token
      ) {
        if (isSwapTrxEnabled) {
          requiredTokenBalance = requiredTokenBalance.plus(
            payTokenInfo?.totalAmount ?? 0,
          );
        } else {
          requiredTokenBalance = requiredTokenBalance.plus(
            payTokenInfo?.payTxFeeAmount ?? 0,
          );
        }
      }

      const isInsufficientTokenBalance = requiredTokenBalance.gt(
        payWithTokenInfo.balance ?? 0,
      );

      const fillUpTokenBalance = requiredTokenBalance.minus(
        payWithTokenInfo.balance ?? 0,
      );

      updateSendTxStatus({
        isInsufficientNativeBalance: false,
        isInsufficientTokenBalance,
        fillUpTokenBalance: fillUpTokenBalance
          .sd(4, BigNumber.ROUND_UP)
          .toFixed(),
      });
    } else {
      if (nativeTokenInfo.isLoading || !nativeTokenInfo) return;

      let totalFeeNative = selectedFee?.totalNative;

      if (
        isResourceRentalNeeded &&
        isResourceRentalEnabled &&
        payType === ETronResourceRentalPayType.Native
      ) {
        totalFeeNative = payTokenInfo?.totalAmount;
      }

      const requiredNativeBalance = new BigNumber(
        nativeTokenTransferAmountToUpdate.amountToUpdate ?? 0,
      )
        .plus(totalFeeNative ?? 0)
        .plus(extraFeeInfo.feeNative ?? 0);

      const fillUpNativeBalance = requiredNativeBalance.minus(
        nativeTokenInfo.balance ?? 0,
      );

      const decodedTx = decodedTxs[0];

      let isInsufficientNativeBalance =
        nativeTokenTransferAmountToUpdate.isMaxSend
          ? false
          : requiredNativeBalance.gt(nativeTokenInfo.balance ?? 0);

      if (decodedTx && decodedTx.isPsbt) {
        isInsufficientNativeBalance = false;
      }

      updateSendTxStatus({
        isInsufficientTokenBalance: false,
        isInsufficientNativeBalance,
        fillUpNativeBalance: fillUpNativeBalance
          .sd(4, BigNumber.ROUND_UP)
          .toFixed(),
        isBaseOnEstimateMaxFee:
          selectedFee?.totalNativeMinForDisplay !== totalFeeNative,
        maxFeeNative: new BigNumber(totalFeeNative ?? 0)
          .sd(4, BigNumber.ROUND_UP)
          .toFixed(),
      });
    }
  }, [
    decodedTxs,
    txFeeInfoInit,
    extraFeeInfo.feeNative,
    isGasAccountSelected,
    isResourceRentalEnabled,
    isResourceRentalNeeded,
    isSwapTrxEnabled,
    nativeTokenInfo,
    nativeTokenInfo.balance,
    nativeTokenInfo.isLoading,
    nativeTokenTransferAmountToUpdate,
    payTokenInfo?.payTxFeeAmount,
    payTokenInfo?.totalAmount,
    payType,
    payWithTokenInfo.balance,
    payWithTokenInfo.enabled,
    selectedFee,
    tokenTransferAmount,
    updateSendFeeStatus,
    updateSendTxStatus,
  ]);

  useEffect(() => {
    appEventBus.emit(EAppEventBusNames.TxFeeInfoChanged, {
      feeSelectorItems,
    });
  }, [feeSelectorItems]);

  useEffect(() => {
    const callback = () => {
      // Nothing may re-estimate after a result-unknown Gas Account send.
      if (gasAccountSubmitResultUnknownRef.current) return;
      // setStopPolling(false) clears any prior server-driven stop AND
      // resurrects the polling chain (the finally-block guard kills it once
      // stopPollingRef flips true). It returns true in that case, meaning a
      // fresh run already fired — so we must NOT call run() again or we'd
      // race two concurrent estimateFee requests against the backend
      // (vault.estimateFee doesn't accept the AbortController signal, so
      // cancellation isn't reliable). When no stop was active, the explicit
      // run() still covers gas-account fallback paths that emit the same
      // event without ever stopping the chain.
      const resumed = setStopPolling(false);
      if (!resumed) {
        void run();
      }
    };
    appEventBus.on(EAppEventBusNames.EstimateTxFeeRetry, callback);
    return () => {
      appEventBus.off(EAppEventBusNames.EstimateTxFeeRetry, callback);
    };
  }, [run, setStopPolling]);

  useEffect(() => {
    if (currentTxUuid) {
      updateTxFeeInfoInit(false);
    }
  }, [currentTxUuid, updateTxFeeInfoInit]);

  const renderGasAccountSummary = useCallback(() => {
    if (!isGasAccountSelected || isGasAccountFree) {
      return null;
    }

    return (
      <XStack alignItems="center" gap="$2" flexWrap="wrap">
        <NumberSizeableText
          size={valueSize}
          color="$text"
          formatter="balance"
          formatterOptions={{
            tokenSymbol: txFeeCommon?.nativeSymbol,
            keepLeadingZero: true,
          }}
        >
          {gasAccountFeeNative}
        </NumberSizeableText>
        {gasAccountFeeFiat.gt(0) ? (
          <SizableText size="$bodyMd" color="$textSubdued">
            (
            <NumberSizeableText
              size="$bodyMd"
              color="$textSubdued"
              formatter="value"
              formatterOptions={{
                currency: settings.currencyInfo.symbol,
              }}
            >
              {gasAccountFeeFiat.toFixed()}
            </NumberSizeableText>
            )
          </SizableText>
        ) : null}
      </XStack>
    );
  }, [
    gasAccountFeeFiat,
    gasAccountFeeNative,
    isGasAccountFree,
    isGasAccountSelected,
    settings.currencyInfo.symbol,
    txFeeCommon?.nativeSymbol,
    valueSize,
  ]);

  const shouldShowFreeBadge = isMegafuelSponsored || isGasAccountSponsored;
  const sponsoredInfoTitle = intl.formatMessage({
    id: ETranslations.wallet_fee_sponsorship__title,
  });
  const sponsoredCouponSubtitle = intl.formatMessage({
    id: ETranslations.wallet_sponsored_by_onekey__title,
  });
  const sponsoredCouponTitle = intl.formatMessage({
    id: ETranslations.wallet_zero_network_fee__title,
  });
  const sponsoredInfoDescription = intl.formatMessage({
    id: ETranslations.wallet_sponsorship_availability_rules__desc,
  });
  const sponsoredConfirmationDelayDescription = intl.formatMessage({
    id: ETranslations.wallet_sponsored_tx_confirmation_may_take_longer__desc,
  });
  const sponsoredLearnMoreText = intl.formatMessage({
    id: ETranslations.wallet_learn_about_sponsored_fees__action,
  });
  const sponsoredSummaryTitle = intl.formatMessage({
    id: ETranslations.wallet_onekey_sponsored__title,
  });
  const sponsoredSavedFeeFiatValue = useMemo(() => {
    const savedFeeFiat =
      selectedFee?.originalTotalFiat ?? selectedFee?.totalFiatMinForDisplay;

    if (!savedFeeFiat || new BigNumber(savedFeeFiat).lt(0.01)) {
      return '';
    }

    return numberFormat(savedFeeFiat, {
      formatter: 'value',
      formatterOptions: {
        currency: settings.currencyInfo.symbol,
      },
    });
  }, [
    selectedFee?.originalTotalFiat,
    selectedFee?.totalFiatMinForDisplay,
    settings.currencyInfo.symbol,
  ]);
  const sponsoredSummaryDescription = intl.formatMessage(
    {
      id: sponsoredSavedFeeFiatValue
        ? ETranslations.wallet_saved_network_fee_you_pay_zero__desc
        : ETranslations.wallet_you_pay_zero_network_fee__desc,
    },
    {
      amount: sponsoredSavedFeeFiatValue,
    },
  );
  const handleOpenSponsoredFeesHelpCenter = useCallback(() => {
    openUrlExternal(SPONSORED_FEES_HELP_CENTER_URL);
  }, []);

  const renderSponsoredCoupon = useCallback(
    () => (
      <Stack position="relative" alignSelf="stretch">
        <XStack overflow="hidden" borderRadius="$5" bg={sponsoredCouponBgColor}>
          <XStack
            flex={1}
            px="$3.5"
            py="$3"
            gap="$3"
            alignItems="center"
            minWidth={0}
          >
            <Stack
              width={42}
              height={42}
              borderRadius="$full"
              bg={sponsoredCouponIconBgColor}
              alignItems="center"
              justifyContent="center"
              flexShrink={0}
            >
              <Icon name="GiftSolid" size="$4.5" color="$iconOnColor" />
            </Stack>
            <Stack flex={1} minWidth={0} gap="$1">
              <SizableText
                size="$headingMd"
                color={sponsoredCouponTextColor}
                numberOfLines={1}
              >
                {sponsoredCouponTitle}
              </SizableText>
              <SizableText
                size="$bodySmMedium"
                color={sponsoredCouponSubTextColor}
                numberOfLines={1}
              >
                {sponsoredCouponSubtitle}
              </SizableText>
            </Stack>
          </XStack>
          <Stack
            width={SPONSORED_COUPON_INFO_WIDTH}
            position="relative"
            alignItems="center"
            justifyContent="center"
          >
            <Stack
              position="absolute"
              left={-(SPONSORED_COUPON_SEPARATOR_STROKE / 2)}
              top="$3"
              bottom="$3"
              borderLeftWidth={SPONSORED_COUPON_SEPARATOR_STROKE}
              borderStyle="dashed"
              borderColor={sponsoredCouponSeparatorColor}
              opacity={0.52}
            />
            <Stack
              width={28}
              height={28}
              borderRadius="$full"
              alignItems="center"
              justifyContent="center"
              cursor="pointer"
              onPress={handleOpenSponsoredFeesHelpCenter}
              hoverStyle={{ opacity: 0.72 }}
              pressStyle={{ opacity: 0.56 }}
            >
              <Icon name="InfoCircleOutline" size="$4.5" color="$iconSubdued" />
            </Stack>
          </Stack>
        </XStack>
        <Stack
          position="absolute"
          right={SPONSORED_COUPON_INFO_WIDTH - SPONSORED_COUPON_CUTOUT_OFFSET}
          top={-SPONSORED_COUPON_CUTOUT_OFFSET}
          width={SPONSORED_COUPON_CUTOUT_SIZE}
          height={SPONSORED_COUPON_CUTOUT_SIZE}
          borderRadius="$full"
          bg="$bg"
          pointerEvents="none"
        />
        <Stack
          position="absolute"
          right={SPONSORED_COUPON_INFO_WIDTH - SPONSORED_COUPON_CUTOUT_OFFSET}
          bottom={-SPONSORED_COUPON_CUTOUT_OFFSET}
          width={SPONSORED_COUPON_CUTOUT_SIZE}
          height={SPONSORED_COUPON_CUTOUT_SIZE}
          borderRadius="$full"
          bg="$bg"
          pointerEvents="none"
        />
      </Stack>
    ),
    [
      handleOpenSponsoredFeesHelpCenter,
      sponsoredCouponBgColor,
      sponsoredCouponIconBgColor,
      sponsoredCouponSeparatorColor,
      sponsoredCouponSubTextColor,
      sponsoredCouponTitle,
      sponsoredCouponSubtitle,
      sponsoredCouponTextColor,
    ],
  );

  const handleShowSponsoredInfo = useCallback(() => {
    const dialogInstance = Dialog.show({
      title: sponsoredInfoTitle,
      showFooter: false,
      showCancelButton: false,
      renderContent: (
        <Stack gap="$4">
          {renderSponsoredCoupon()}
          <Stack px="$1" gap="$3">
            <SizableText size="$bodySm" color="$textSubdued">
              {sponsoredInfoDescription}
            </SizableText>
            <SizableText size="$bodySm" color="$textSubdued">
              {sponsoredConfirmationDelayDescription}
            </SizableText>
            <SizableText
              size="$bodySmMedium"
              color="$text"
              textDecorationLine="underline"
              cursor="pointer"
              alignSelf="flex-start"
              hoverStyle={{ opacity: 0.8 }}
              pressStyle={{ opacity: 0.7 }}
              onPress={handleOpenSponsoredFeesHelpCenter}
            >
              {sponsoredLearnMoreText}
            </SizableText>
          </Stack>
          <Button
            testID={SignatureConfirmTestIDs.TxFeeSponsoredGotItButton}
            size="medium"
            onPress={() => {
              void dialogInstance?.close?.();
            }}
          >
            {intl.formatMessage({ id: ETranslations.global_got_it })}
          </Button>
        </Stack>
      ),
    });
    return dialogInstance;
  }, [
    handleOpenSponsoredFeesHelpCenter,
    intl,
    renderSponsoredCoupon,
    sponsoredConfirmationDelayDescription,
    sponsoredInfoDescription,
    sponsoredInfoTitle,
    sponsoredLearnMoreText,
  ]);

  const renderSponsoredSummary = useCallback(
    () => (
      <XStack
        alignItems="center"
        gap="$3"
        cursor="pointer"
        onPress={handleShowSponsoredInfo}
        hoverStyle={{ opacity: 0.9 }}
        pressStyle={{ opacity: 0.82 }}
      >
        <Stack flex={1} minWidth={0} gap="$1">
          <DashText
            size="$bodyMd"
            color="$textSubdued"
            dashThickness={0.5}
            cursor="pointer"
          >
            {sponsoredSummaryTitle}
          </DashText>
          <SizableText size="$headingSm" color="$textInteractive">
            {sponsoredSummaryDescription}
          </SizableText>
        </Stack>
      </XStack>
    ),
    [
      handleShowSponsoredInfo,
      sponsoredSummaryDescription,
      sponsoredSummaryTitle,
    ],
  );

  // What the fee editor works on: today's dialog, and the new page's custom fields.
  const feeEditorProps = useMemo<ITxFeeEditorProps>(
    () => ({
      networkId,
      minimumGasLimit,
      feeSelectorItems: isEmpty(feeSelectorItems)
        ? multiTxsFeeSelectorItems.map((item) => ({
            ...item,
            feeInfo: item.feeInfos[0],
          }))
        : feeSelectorItems,
      selectedFee: selectedFee?.feeInfos?.[0],
      sendSelectedFee,
      unsignedTxs,
      originalCustomFee:
        minimumGasLimit && customFee
          ? (feeSelectorItems.find((item) => item.type === EFeeType.Custom)
              ?.feeInfo ?? customFee)
          : customFee,
      onApplyFeeInfo: handleApplyFeeInfo,
      estimateFeeParams,
    }),
    [
      customFee,
      estimateFeeParams,
      feeSelectorItems,
      handleApplyFeeInfo,
      multiTxsFeeSelectorItems,
      minimumGasLimit,
      networkId,
      selectedFee?.feeInfos,
      sendSelectedFee,
      unsignedTxs,
    ],
  );
  const handlePress = useCallback(() => {
    Dialog.show({
      title: intl.formatMessage({
        id: ETranslations.swap_history_detail_network_fee,
      }),
      isAsync: true,
      showFooter: false,
      disableDrag: platformEnv.isNative,
      dismissOnOverlayPress: !platformEnv.isNative,
      renderContent: <TxFeeEditor {...feeEditorProps} />,
    });
  }, [feeEditorProps, intl]);
  const renderCustomFee = useCallback(
    (onSaved: () => void) => (
      <TxFeeEditor
        {...feeEditorProps}
        sendSelectedFee={{ ...sendSelectedFee, feeType: EFeeType.Custom }}
        layout="rows"
        onSaveChange={updateFeeCustomSave}
        onSaved={onSaved}
      />
    ),
    [feeEditorProps, sendSelectedFee, updateFeeCustomSave],
  );

  const showFeeEditor =
    vaultSettings?.editFeeEnabled &&
    feeInfoEditable &&
    !isPayerManagedByService &&
    !(isMultiTxs && vaultSettings.impl === IMPL_STARKNET);

  const renderFeeEditor = useCallback(() => {
    if (!showFeeEditor) {
      return null;
    }

    if (sendFeeStatus.errMessage) return null;

    if (!txFeeInfoInit) {
      return (
        <Stack py="$1">
          <Skeleton height="$3" width="$12" />
        </Stack>
      );
    }

    if (!openFeeEditorEnabled) {
      return (
        <SizableText size="$bodyMdMedium">
          {intl.formatMessage({
            id: getFeeLabel({
              feeType: sendSelectedFee.feeType,
              presetIndex: sendSelectedFee.presetIndex,
              isSinglePreset,
            }),
          })}
        </SizableText>
      );
    }

    return (
      <TxFeeSelectorTrigger
        onPress={handlePress}
        disabled={
          sendFeeStatus.status === ESendFeeStatus.Error || !txFeeInfoInit
        }
      />
    );
  }, [
    handlePress,
    intl,
    isSinglePreset,
    openFeeEditorEnabled,
    sendFeeStatus.errMessage,
    sendFeeStatus.status,
    sendSelectedFee.feeType,
    sendSelectedFee.presetIndex,
    showFeeEditor,
    txFeeInfoInit,
  ]);

  // Protocol fees are already part of decoded native spending. Add them only
  // to the displayed fee total, leaving gas estimates and balance checks intact.
  const starknetNetworkFee =
    txFeeInfoInit &&
    sendFeeStatus.status !== ESendFeeStatus.Error &&
    selectedFee?.feeInfos.length &&
    selectedFee.feeInfos.every(({ feeInfo }) => !!feeInfo.feeStarknet)
      ? selectedFee.totalNativeMinForDisplay
      : undefined;
  const privacyFeeDisplay = useMemo(
    () =>
      network?.impl === IMPL_STARKNET
        ? getStarknetPrivacyFeeDisplay({
            extraInfos: decodedTxs.map((tx) => tx.extraInfo),
            decimals: network.feeMeta.decimals,
            networkFeeNative: starknetNetworkFee,
            nativeTokenPrice: txFeeCommon?.nativeTokenPrice,
          })
        : undefined,
    [
      decodedTxs,
      network?.impl,
      network?.feeMeta.decimals,
      starknetNetworkFee,
      txFeeCommon?.nativeTokenPrice,
    ],
  );
  const displayedTotalNative = privacyFeeDisplay
    ? privacyFeeDisplay.totalNative
    : selectedFee?.totalNativeMinForDisplay;
  const displayedTotalFiat = privacyFeeDisplay
    ? privacyFeeDisplay.totalFiat
    : selectedFee?.totalFiatMinForDisplay;

  const renderTotalNative = useCallback(() => {
    if (isPayerManagedByService) {
      return null;
    }

    if (isResourceRentalNeeded && isResourceRentalEnabled && payTokenInfo) {
      let payTokenAmount = payTokenInfo.totalAmount;

      if (payType === ETronResourceRentalPayType.Token && !isSwapTrxEnabled) {
        payTokenAmount = payTokenInfo.payTxFeeAmount;
      }

      return (
        <NumberSizeableText
          size="$bodyMd"
          color="$text"
          formatter="balance"
          formatterOptions={{
            tokenSymbol: payTokenInfo.symbol,
            keepLeadingZero: true,
          }}
        >
          {payTokenAmount ?? '-'}
        </NumberSizeableText>
      );
    }

    return (
      <NumberSizeableText
        size="$bodyMd"
        color="$text"
        formatter="balance"
        formatterOptions={{
          tokenSymbol: txFeeCommon?.nativeSymbol,
          keepLeadingZero: true,
        }}
      >
        {displayedTotalNative ?? '-'}
      </NumberSizeableText>
    );
  }, [
    isPayerManagedByService,
    isResourceRentalEnabled,
    isResourceRentalNeeded,
    isSwapTrxEnabled,
    payTokenInfo,
    payType,
    displayedTotalNative,
    txFeeCommon?.nativeSymbol,
  ]);

  const renderTotalFiat = useCallback(() => {
    if (isPayerManagedByService) {
      return null;
    }

    if (isResourceRentalNeeded && isResourceRentalEnabled && payTokenInfo) {
      let payTokenAmount = payTokenInfo.totalAmount;

      if (payType === ETronResourceRentalPayType.Token && !isSwapTrxEnabled) {
        payTokenAmount = payTokenInfo.payTxFeeAmount;
      }

      const totalFiat = new BigNumber(payTokenAmount ?? 0).times(
        payTokenInfo.price ?? 0,
      );

      return (
        <SizableText size="$bodyMd" color="$textSubdued">
          (
          <NumberSizeableText
            size="$bodyMd"
            color="$text"
            formatter="value"
            formatterOptions={{
              currency: settings.currencyInfo.symbol,
            }}
          >
            {totalFiat.toFixed() ?? '-'}
          </NumberSizeableText>
          )
        </SizableText>
      );
    }

    return (
      <SizableText size="$bodyMd" color="$textSubdued">
        (
        <NumberSizeableText
          size="$bodyMd"
          color="$text"
          formatter="value"
          formatterOptions={{
            currency: settings.currencyInfo.symbol,
          }}
        >
          {displayedTotalFiat ?? '-'}
        </NumberSizeableText>
        )
      </SizableText>
    );
  }, [
    isPayerManagedByService,
    displayedTotalFiat,
    isResourceRentalNeeded,
    isResourceRentalEnabled,
    payTokenInfo,
    settings.currencyInfo.symbol,
    payType,
    isSwapTrxEnabled,
  ]);

  const renderOriginalFeeInfo = useCallback(() => {
    if (shouldShowFreeBadge) {
      return null;
    }

    if (
      (!isResourceRentalNeeded || !isResourceRentalEnabled) &&
      !transferPayload?.isTronResourceAutoClaimed &&
      !isPayerManagedByService
    ) {
      return null;
    }

    const textColor = '$textSubdued';

    let totalNative = isPayerManagedByService
      ? (selectedFee?.originalTotalNative ??
        selectedFee?.totalNativeMinForDisplay)
      : selectedFee?.totalNativeMinForDisplay;

    let totalFiat = isPayerManagedByService
      ? (selectedFee?.originalTotalFiat ?? selectedFee?.totalFiatMinForDisplay)
      : selectedFee?.totalFiatMinForDisplay;

    if (
      transferPayload?.isTronResourceAutoClaimed &&
      transferPayload?.txOriginalFee
    ) {
      totalNative = transferPayload?.txOriginalFee.totalNative;
      totalFiat = transferPayload?.txOriginalFee.totalFiat;
    }

    const nativeText = (
      <NumberSizeableText
        size="$bodyMd"
        color={textColor}
        formatter="balance"
        formatterOptions={{
          tokenSymbol: txFeeCommon?.nativeSymbol,
          keepLeadingZero: true,
        }}
      >
        {totalNative ?? '-'}
      </NumberSizeableText>
    );
    const fiatText = (
      <NumberSizeableText
        size="$bodyMd"
        color={textColor}
        formatter="value"
        formatterOptions={{
          currency: settings.currencyInfo.symbol,
        }}
      >
        {totalFiat ?? '-'}
      </NumberSizeableText>
    );
    // The new page's row puts the money first, as it does for the fee itself.
    const isMoneyFirst = layout === 'row';
    return (
      <XStack alignItems="center">
        <SizableText
          size="$bodyMd"
          color={textColor}
          textDecorationLine="line-through"
          textDecorationColor={textColor}
          textDecorationStyle="solid"
        >
          {isMoneyFirst ? (
            <>
              {fiatText} ({nativeText})
            </>
          ) : (
            <>
              {nativeText}({fiatText})
            </>
          )}
        </SizableText>
        {sendFeeStatus.discountPercent &&
        sendFeeStatus.discountPercent > 0 &&
        !shouldShowFreeBadge ? (
          <Badge badgeSize="sm" badgeType="success">
            <Badge.Text>
              {sendFeeStatus.discountPercent === 100
                ? intl.formatMessage({
                    id: ETranslations.prime_status_free,
                  })
                : intl.formatMessage(
                    {
                      id: ETranslations.wallet_discount_number,
                    },
                    { number: `${sendFeeStatus.discountPercent}%` },
                  )}
            </Badge.Text>
          </Badge>
        ) : null}
      </XStack>
    );
  }, [
    layout,
    isResourceRentalNeeded,
    isResourceRentalEnabled,
    transferPayload?.isTronResourceAutoClaimed,
    transferPayload?.txOriginalFee,
    isPayerManagedByService,
    selectedFee?.originalTotalNative,
    selectedFee?.totalNativeMinForDisplay,
    selectedFee?.originalTotalFiat,
    selectedFee?.totalFiatMinForDisplay,
    txFeeCommon?.nativeSymbol,
    settings.currencyInfo.symbol,
    intl,
    shouldShowFreeBadge,
    sendFeeStatus.discountPercent,
  ]);

  useEffect(() => {
    if (txAdvancedSettings.dataChanged) {
      updateTxFeeInfoInit(false);
    }
  }, [
    txAdvancedSettings.dataChanged,
    updateSendSelectedFee,
    updateTxAdvancedSettings,
    updateTxFeeInfoInit,
  ]);

  useEffect(() => {
    let originalTotalFiat = selectedFee?.totalFiatMinForDisplay;
    let totalFiat = selectedFee?.totalFiatMinForDisplay;

    if (
      transferPayload?.isTronResourceAutoClaimed &&
      transferPayload?.txOriginalFee
    ) {
      originalTotalFiat = transferPayload?.txOriginalFee.totalFiat;
    }

    if (isResourceRentalNeeded && isResourceRentalEnabled && payTokenInfo) {
      let payTokenAmount = payTokenInfo.totalAmount;

      if (payType === ETronResourceRentalPayType.Token && !isSwapTrxEnabled) {
        payTokenAmount = payTokenInfo.payTxFeeAmount;
      }

      totalFiat = new BigNumber(payTokenAmount ?? 0)
        .times(payTokenInfo.price ?? 0)
        .toFixed();
    }

    if (isPayerManagedByService) {
      totalFiat = '0';
    }

    if (
      !isNil(originalTotalFiat) &&
      !isNil(totalFiat) &&
      new BigNumber(originalTotalFiat ?? 0).gt(0)
    ) {
      const discountPercent = new BigNumber(originalTotalFiat ?? 0)
        .minus(totalFiat ?? 0)
        .dividedBy(originalTotalFiat ?? 0)
        .multipliedBy(100)
        .dp(0)
        .toNumber();

      updateSendFeeStatus({
        discountPercent,
      });
      return;
    }

    updateSendFeeStatus({
      discountPercent: 0,
    });
  }, [
    isResourceRentalEnabled,
    isResourceRentalNeeded,
    isPayerManagedByService,
    isSwapTrxEnabled,
    payTokenInfo,
    payType,
    selectedFee?.totalFiatMinForDisplay,
    transferPayload?.isTronResourceAutoClaimed,
    transferPayload?.txOriginalFee,
    updateSendFeeStatus,
  ]);

  const renderFeeSummary = useCallback(() => {
    if (shouldShowFreeBadge) {
      return null;
    }

    if (isGasAccountSelected) {
      return renderGasAccountSummary();
    }

    return (
      <XStack gap="$1" alignItems="center">
        {txFeeInfoInit ? (
          renderTotalNative()
        ) : (
          <Stack py="$1">
            <Skeleton height="$3" width="$24" />
          </Stack>
        )}
        {txFeeInfoInit && !isNil(displayedTotalFiat) ? renderTotalFiat() : null}
      </XStack>
    );
  }, [
    isGasAccountSelected,
    renderGasAccountSummary,
    renderTotalFiat,
    renderTotalNative,
    displayedTotalFiat,
    shouldShowFreeBadge,
    txFeeInfoInit,
  ]);

  // The new page's fee row puts the money first, as its choices do, on one line: the coin follows it in brackets.
  const renderRowFeeSummary = useCallback(() => {
    if (shouldShowFreeBadge) {
      return null;
    }
    if (isGasAccountSelected) {
      return renderGasAccountSummary();
    }
    if (isPayerManagedByService) {
      return null;
    }
    let native = displayedTotalNative;
    let symbol = txFeeCommon?.nativeSymbol;
    let fiat = displayedTotalFiat;
    if (isResourceRentalNeeded && isResourceRentalEnabled && payTokenInfo) {
      native =
        payType === ETronResourceRentalPayType.Token && !isSwapTrxEnabled
          ? payTokenInfo.payTxFeeAmount
          : payTokenInfo.totalAmount;
      symbol = payTokenInfo.symbol;
      fiat = new BigNumber(native ?? 0)
        .times(payTokenInfo.price ?? 0)
        .toFixed();
    }
    // Worth nothing in money while it costs some coin: no price behind it, so the coin alone, never "$0.00".
    const hasPrice =
      !isNil(fiat) &&
      !(new BigNumber(fiat).isZero() && new BigNumber(native ?? 0).gt(0));
    const nativeText = (
      <NumberSizeableText
        size={hasPrice ? '$bodyMd' : valueSize}
        color={hasPrice ? '$textSubdued' : '$text'}
        formatter="balance"
        formatterOptions={{ tokenSymbol: symbol, keepLeadingZero: true }}
        fontVariant={ROW_TABULAR_NUMS}
      >
        {native ?? '-'}
      </NumberSizeableText>
    );
    if (!hasPrice) {
      return nativeText;
    }
    return (
      <XStack alignItems="center" gap="$1">
        <NumberSizeableText
          size={valueSize}
          formatter="value"
          formatterOptions={{ currency: settings.currencyInfo.symbol }}
          fontVariant={ROW_TABULAR_NUMS}
        >
          {fiat}
        </NumberSizeableText>
        <SizableText size="$bodyMd" color="$textSubdued">
          ({nativeText})
        </SizableText>
      </XStack>
    );
  }, [
    isGasAccountSelected,
    isPayerManagedByService,
    isResourceRentalEnabled,
    isResourceRentalNeeded,
    isSwapTrxEnabled,
    payTokenInfo,
    payType,
    renderGasAccountSummary,
    displayedTotalFiat,
    displayedTotalNative,
    settings.currencyInfo.symbol,
    shouldShowFreeBadge,
    txFeeCommon?.nativeSymbol,
    valueSize,
  ]);

  // The new page's fee row says what stands in the fee's way under it, in place of today's alerts over the page.
  const isRowLayout = layout === 'row';
  // The site's own fee, kept from when it is the one picked, so the choices list it first even after another is picked.
  const customSelectorItem = feeSelectorItems.find(
    (item) => item.type === EFeeType.Custom,
  );
  const [dappSuggestedFee, setDappSuggestedFee] = useState<IFeeInfoUnit>();
  useEffect(() => {
    if (
      isRowLayout &&
      sendSelectedFee.feeType === EFeeType.Custom &&
      sendSelectedFee.source === 'dapp' &&
      customSelectorItem?.feeInfo
    ) {
      setDappSuggestedFee(customSelectorItem.feeInfo);
    }
  }, [
    customSelectorItem?.feeInfo,
    isRowLayout,
    sendSelectedFee.feeType,
    sendSelectedFee.source,
  ]);
  const feeChoices = useMemo<ITxFeeChoice[]>(() => {
    if (!isRowLayout) {
      return [];
    }
    const totalsOf = (feeInfos: IFeeInfoUnit[]) => {
      const totals = computeFeeTotals(feeInfos);
      return {
        totalNative: totals.totalNativeMinForDisplay,
        totalFiat: totals.totalFiatMinForDisplay,
      };
    };
    const isCustomPicked = sendSelectedFee.feeType === EFeeType.Custom;
    // The choices come from where the fee in use does. Several transactions estimated together share one speed: each
    // choice is what all of them cost at it, as today's editor offers them. A network that estimates them one by one
    // (outside batch estimation) gives the single fee's presets, as for one transaction.
    if (!isEmpty(multiTxsFeeSelectorItems)) {
      const pickedIndex = getPickedPresetIndex(
        multiTxsFeeSelectorItems,
        sendSelectedFee.presetIndex,
      );
      return multiTxsFeeSelectorItems.map((item, index) => ({
        key: String(index),
        label: item.label,
        isSelected: !isCustomPicked && pickedIndex === index,
        ...totalsOf(item.feeInfos),
      }));
    }
    const isDappPicked = isCustomPicked && sendSelectedFee.source === 'dapp';
    const pickedPresetIndex = getPickedPresetIndex(
      feeSelectorItems,
      sendSelectedFee.presetIndex,
    );
    const choices: ITxFeeChoice[] = [];
    if (dappSuggestedFee) {
      choices.push({
        key: 'dapp',
        label: intl.formatMessage({
          id: ETranslations.network_fee_suggested_by_dapp_label,
        }),
        isSelected: isDappPicked,
        ...totalsOf([dappSuggestedFee]),
      });
    }
    feeSelectorItems.forEach((item, index) => {
      if (item.type === EFeeType.Custom) {
        return;
      }
      choices.push({
        key: String(index),
        label: item.label,
        isSelected: !isCustomPicked && pickedPresetIndex === index,
        ...totalsOf([item.feeInfo]),
      });
    });
    if (customSelectorItem) {
      const isOwnCustomPicked = isCustomPicked && !isDappPicked;
      choices.push({
        key: 'custom',
        label: intl.formatMessage({ id: ETranslations.content__custom }),
        isSelected: isOwnCustomPicked,
        isCustom: true,
        // In use, Custom says what it costs like the others; otherwise it only opens its fields.
        ...(isOwnCustomPicked ? totalsOf([customSelectorItem.feeInfo]) : null),
      });
    }
    return choices;
  }, [
    computeFeeTotals,
    customSelectorItem,
    dappSuggestedFee,
    feeSelectorItems,
    intl,
    isRowLayout,
    multiTxsFeeSelectorItems,
    sendSelectedFee.feeType,
    sendSelectedFee.presetIndex,
    sendSelectedFee.source,
  ]);
  const pickFeeChoice = useCallback(
    (key: string) => {
      if (key === 'dapp') {
        if (dappSuggestedFee) {
          handleApplyFeeInfo({
            feeType: EFeeType.Custom,
            presetIndex: 0,
            customFeeInfo: dappSuggestedFee,
            source: 'dapp',
          });
        }
        return;
      }
      const index = Number(key);
      if (!isEmpty(multiTxsFeeSelectorItems)) {
        const multiItem = multiTxsFeeSelectorItems[index];
        if (multiItem) {
          handleApplyFeeInfo({
            feeType: multiItem.type,
            presetIndex: index,
            customFeeInfo: multiItem.feeInfos[0],
          });
        }
        return;
      }
      const item = feeSelectorItems[index];
      if (item) {
        handleApplyFeeInfo({
          feeType: item.type,
          presetIndex: index,
          customFeeInfo: item.feeInfo,
        });
      }
    },
    [
      dappSuggestedFee,
      feeSelectorItems,
      handleApplyFeeInfo,
      multiTxsFeeSelectorItems,
    ],
  );
  useEffect(() => {
    if (!isRowLayout) {
      return;
    }
    updateFeeChoices(
      feeChoices.length
        ? {
            choices: feeChoices,
            nativeSymbol: txFeeCommon?.nativeSymbol ?? '',
            onPick: pickFeeChoice,
            renderCustom: renderCustomFee,
          }
        : undefined,
    );
  }, [
    feeChoices,
    isRowLayout,
    pickFeeChoice,
    renderCustomFee,
    txFeeCommon?.nativeSymbol,
    updateFeeChoices,
  ]);
  const [stickyFeeError, setStickyFeeError] = useState('');
  useEffect(() => {
    if (!isRowLayout) {
      return;
    }
    // A retry clears the message while it runs; the row keeps it until an estimate lands.
    if (
      sendFeeStatus.status === ESendFeeStatus.Error &&
      sendFeeStatus.errMessage
    ) {
      setStickyFeeError(sendFeeStatus.errMessage);
    } else if (
      sendFeeStatus.status === ESendFeeStatus.Success ||
      sendFeeStatus.status === ESendFeeStatus.Idle
    ) {
      setStickyFeeError('');
    }
  }, [isRowLayout, sendFeeStatus.errMessage, sendFeeStatus.status]);
  // A sponsored fee that refreshes keeps its two lines while it does (T3.6).
  const [wasSponsored, setWasSponsored] = useState(false);
  useEffect(() => {
    if (shouldShowFreeBadge) {
      setWasSponsored(true);
    } else if (txFeeInfoInit) {
      setWasSponsored(false);
    }
  }, [shouldShowFreeBadge, txFeeInfoInit]);
  // Sponsored again, the reason it was paid no longer stands.
  useEffect(() => {
    if (shouldShowFreeBadge && sendTxStatus.sponsorFallbackReason) {
      updateSendTxStatus({ sponsorFallbackReason: '' });
    }
  }, [
    sendTxStatus.sponsorFallbackReason,
    shouldShowFreeBadge,
    updateSendTxStatus,
  ]);
  const topUpFeeToken = useFeeTokenTopUp({
    accountId,
    networkId,
    transferPayload,
  });
  // Unusually high (T3.9): the pre-send check runs on the fee before the tap, so the row and the button can say so. Only a
  // fee the check flags says so; one it couldn't check says nothing here, and the check at the tap still asks.
  const { checkFeeInfoVerdict } = usePreCheckFeeInfo();
  const overflowFee = selectedFee?.feeInfos?.[0];
  const overflowFeeAmount = overflowFee?.totalNative;
  const overflowFeeSymbol = overflowFee?.feeInfo?.common?.nativeSymbol ?? '';
  const overflowEncodedTx = unsignedTxs[0]?.encodedTx;
  const isOverflowCheckable = Boolean(
    isRowLayout &&
    txFeeInfoInit &&
    !isMultiTxs &&
    !isPayerManagedByService &&
    gasAccountUiState.selectedPayer !== 'gasAccount' &&
    overflowFeeAmount &&
    overflowEncodedTx,
  );
  // A fee that moves a little with each estimate keeps its answer; a pick that changes it asks again. Only the latest
  // check's answer lands.
  const lastOverflowCheckRef = useRef<{ amount: string; symbol: string }>(
    undefined,
  );
  const overflowCheckIdRef = useRef(0);
  useEffect(() => {
    if (!isOverflowCheckable || !overflowFeeAmount || !overflowEncodedTx) {
      overflowCheckIdRef.current += 1;
      lastOverflowCheckRef.current = undefined;
      updateSendTxStatus({ isFeeOverflow: false, feeOverflowKey: '' });
      return;
    }
    const last = lastOverflowCheckRef.current;
    if (
      last &&
      last.symbol === overflowFeeSymbol &&
      new BigNumber(overflowFeeAmount)
        .minus(last.amount)
        .abs()
        .lte(new BigNumber(last.amount).times(0.05))
    ) {
      return;
    }
    lastOverflowCheckRef.current = {
      amount: overflowFeeAmount,
      symbol: overflowFeeSymbol,
    };
    overflowCheckIdRef.current += 1;
    const checkId = overflowCheckIdRef.current;
    const key = `${overflowFeeAmount} ${overflowFeeSymbol}`;
    const land = (isOverflow: boolean) => {
      if (overflowCheckIdRef.current === checkId) {
        updateSendTxStatus({ isFeeOverflow: isOverflow, feeOverflowKey: key });
      }
    };
    void checkFeeInfoVerdict({
      accountId,
      networkId,
      feeAmount: overflowFeeAmount,
      feeSymbol: overflowFeeSymbol,
      encodedTx: overflowEncodedTx,
    })
      .then((verdict) => land(verdict === 'overflow'))
      .catch(() => land(false));
  }, [
    accountId,
    checkFeeInfoVerdict,
    isOverflowCheckable,
    networkId,
    overflowEncodedTx,
    overflowFeeAmount,
    overflowFeeSymbol,
    updateSendTxStatus,
  ]);

  if (isRowLayout) {
    if (isPageLoading) {
      return <SignatureConfirmSkeletonRow labelWidth={80} valueWidth={120} />;
    }
    const isRowEditable = Boolean(
      showFeeEditor &&
      !sendFeeStatus.errMessage &&
      openFeeEditorEnabled &&
      txFeeInfoInit &&
      sendFeeStatus.status !== ESendFeeStatus.Error,
    );
    const nativeSymbol =
      txFeeCommon?.nativeSymbol ?? nativeTokenInfo.info?.symbol ?? '';
    let value;
    let note = null;
    if (stickyFeeError) {
      // Couldn't be estimated: no number, and Retry under it (T3.8).
      value = (
        <SizableText size="$bodyMd" color="$textSubdued">
          —
        </SizableText>
      );
      note = (
        <Notice
          type="critical"
          title={intl.formatMessage({
            id: ETranslations.tx_confirm_fee_could_not_estimate__title,
          })}
          description={stickyFeeError}
          action={{
            primary: intl.formatMessage({ id: ETranslations.global_retry }),
            primaryTestID: SignatureConfirmTestIDs.TxFeeRowRetry,
            isPrimaryLoading: sendFeeStatus.status === ESendFeeStatus.Loading,
            onPrimaryPress: () =>
              appEventBus.emit(EAppEventBusNames.EstimateTxFeeRetry, undefined),
          }}
        />
      );
    } else if (shouldShowFreeBadge) {
      // Sponsored: the fee it would have been (in money, as the row writes fees), struck through, Free, and who pays
      // (T3.5).
      const sponsoredFiat =
        selectedFee?.originalTotalFiat ?? selectedFee?.totalFiatMinForDisplay;
      value = (
        <YStack alignItems={valueAlign.items} gap="$0.5">
          <XStack alignItems="baseline" gap="$1.5">
            <SizableText
              size="$bodyMd"
              color="$textSubdued"
              textDecorationLine="line-through"
              textDecorationColor="$textSubdued"
            >
              {isNil(sponsoredFiat) ? (
                <NumberSizeableText
                  size="$bodyMd"
                  color="$textSubdued"
                  formatter="balance"
                  formatterOptions={{
                    tokenSymbol: nativeSymbol,
                    keepLeadingZero: true,
                  }}
                >
                  {selectedFee?.originalTotalNative ??
                    selectedFee?.totalNativeMinForDisplay ??
                    '0'}
                </NumberSizeableText>
              ) : (
                <NumberSizeableText
                  size="$bodyMd"
                  color="$textSubdued"
                  formatter="value"
                  formatterOptions={{ currency: settings.currencyInfo.symbol }}
                >
                  {sponsoredFiat}
                </NumberSizeableText>
              )}
            </SizableText>
            <SignatureConfirmValueText>
              {intl.formatMessage({
                id: ETranslations.tx_confirm_fee_free__title,
              })}
            </SignatureConfirmValueText>
          </XStack>
          <SizableText size="$bodySm" color="$textSuccess">
            {sponsoredCouponSubtitle}
          </SizableText>
        </YStack>
      );
    } else if (txFeeInfoInit) {
      // A Tron fee that renting energy, or resources the account had, brought down: what it is, with how much less it is
      // in a green badge before it, then what it would have been, struck, under it.
      const isRentalCut = Boolean(
        isResourceRentalNeeded && isResourceRentalEnabled && payTokenInfo,
      );
      // Rent paid in a token is offered only when the account lacks the coin, and costs more than the coin would: the
      // coin fee is no price the user could pay, so it is neither struck nor called a saving. The fee alone, in the token.
      const isRentPaidInToken =
        isRentalCut && payType === ETronResourceRentalPayType.Token;
      const isClaimedCut = Boolean(
        transferPayload?.isTronResourceAutoClaimed &&
        transferPayload?.txOriginalFee,
      );
      // The free energy lasts some ten minutes from the page's opening. Once it has run out, the fee polled again is back
      // to what it was before: nothing is saved, so the row rolls to the fee the user pays, nothing struck through (T3.7).
      const isClaimedEnergySpent =
        isClaimedCut &&
        !isRentalCut &&
        !isPayerManagedByService &&
        !new BigNumber(selectedFee?.totalNativeMinForDisplay ?? 0).lt(
          transferPayload?.txOriginalFee?.totalNative ?? 0,
        );
      let feeCut: JSX.Element | null = null;
      if (isRentPaidInToken || isClaimedEnergySpent) {
        feeCut = renderRowFeeSummary();
      } else if ((isRentalCut || isClaimedCut) && !isPayerManagedByService) {
        const originalFiat = isClaimedCut
          ? transferPayload?.txOriginalFee?.totalFiat
          : selectedFee?.totalFiatMinForDisplay;
        const originalNative = isClaimedCut
          ? transferPayload?.txOriginalFee?.totalNative
          : selectedFee?.totalNativeMinForDisplay;
        const hasOriginalPrice =
          !isNil(originalFiat) && !new BigNumber(originalFiat).isZero();
        const discount = sendFeeStatus.discountPercent ?? 0;
        const originalNativeText = (
          <NumberSizeableText
            size="$bodyMd"
            color="$textSubdued"
            formatter="balance"
            formatterOptions={{
              tokenSymbol: nativeSymbol,
              keepLeadingZero: true,
            }}
          >
            {originalNative ?? '0'}
          </NumberSizeableText>
        );
        feeCut = (
          <YStack alignItems={valueAlign.items} gap="$0.5">
            <XStack alignItems="center" gap="$1.5">
              {discount > 0 ? (
                // Solid green with white words, not the pale tint: the saving is the news on this line. In capitals, as a
                // price tag's "39% OFF" reads; the words stay as written for a screen reader.
                <Badge badgeSize="sm" badgeType="success" bg="$bgSuccessStrong">
                  <Badge.Text color="$textOnColor" textTransform="uppercase">
                    {discount === 100
                      ? intl.formatMessage({
                          id: ETranslations.prime_status_free,
                        })
                      : intl.formatMessage(
                          { id: ETranslations.wallet_discount_number },
                          { number: `${discount}%` },
                        )}
                  </Badge.Text>
                </Badge>
              ) : null}
              {renderRowFeeSummary()}
            </XStack>
            <SizableText
              size="$bodyMd"
              color="$textSubdued"
              textDecorationLine="line-through"
              textDecorationColor="$textSubdued"
            >
              {hasOriginalPrice ? (
                <>
                  <NumberSizeableText
                    size="$bodyMd"
                    color="$textSubdued"
                    formatter="value"
                    formatterOptions={{
                      currency: settings.currencyInfo.symbol,
                    }}
                  >
                    {originalFiat}
                  </NumberSizeableText>{' '}
                  ({originalNativeText})
                </>
              ) : (
                originalNativeText
              )}
            </SizableText>
          </YStack>
        );
      }
      value = (
        <>
          {feeCut ?? (
            <>
              {renderRowFeeSummary()}
              {renderOriginalFeeInfo()}
            </>
          )}
          {/* Unusually high: said on the fee before the tap (T3.9). */}
          {sendTxStatus.isFeeOverflow ? (
            <XStack
              alignItems="center"
              gap="$1"
              px="$2"
              py="$0.5"
              borderRadius="$1"
              bg="$bgStrong"
            >
              <Icon name="GasSolid" size="$4" color="$iconSubdued" />
              <SizableText size="$bodySmMedium" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.tx_confirm_fee_unusually_high_tag__title,
                })}
              </SizableText>
            </XStack>
          ) : null}
          {/* Not sponsored after all: the fee to pay, and why (T3.7). */}
          {sendTxStatus.sponsorFallbackReason ? (
            <SizableText
              size="$bodySm"
              color="$textSubdued"
              textAlign={valueAlign.text}
            >
              {sendTxStatus.sponsorFallbackReason}
            </SizableText>
          ) : null}
        </>
      );
      // Not enough to pay it: how much more, and the top-up a tap away (T3.1).
      if (
        sendTxStatus.isInsufficientNativeBalance ||
        sendTxStatus.isInsufficientTokenBalance
      ) {
        const isTokenFee =
          payWithTokenInfo.enabled && sendTxStatus.isInsufficientTokenBalance;
        // Written out as the fee above it is (0.00000178, not 0.0₅178).
        const formatAmount = (amountValue: string | undefined) =>
          numberFormat(amountValue ?? '0', {
            formatter: 'balance',
            formatterOptions: { keepLeadingZero: true },
          });
        const amount = isTokenFee
          ? `${formatAmount(sendTxStatus.fillUpTokenBalance)} ${payWithTokenInfo.symbol ?? ''}`
          : `${formatAmount(sendTxStatus.fillUpNativeBalance)} ${nativeSymbol}`;
        // What tops the balance up is the action, where there is a way to.
        note = (
          <Notice
            type="critical"
            title={intl.formatMessage(
              { id: ETranslations.tx_confirm_fee_add_at_least__title },
              { amount },
            )}
            description={
              !isTokenFee && sendTxStatus.isBaseOnEstimateMaxFee
                ? intl.formatMessage(
                    { id: ETranslations.tx_confirm_fee_covers_up_to__desc },
                    {
                      amount: `${formatAmount(sendTxStatus.maxFeeNative)} ${nativeSymbol}`,
                    },
                  )
                : undefined
            }
            {...(topUpFeeToken
              ? {
                  action: {
                    primary: intl.formatMessage({
                      id: ETranslations.global_top_up,
                    }),
                    onPrimaryPress: topUpFeeToken,
                  },
                }
              : null)}
          />
        );
      }
    } else if (wasSponsored) {
      // A sponsored fee refreshing in place (T3.6).
      value = (
        <YStack alignItems={valueAlign.items} gap="$2.5" pt="$1" pb="$0.5">
          <Skeleton width={120} height="$3" radius={8} />
          <Skeleton width={96} height={10} radius={8} />
        </YStack>
      );
    } else {
      // The rest of the page is read; the fee fills in place (S1.2).
      value = <Skeleton width={120} height="$3" radius={8} />;
    }
    const networkFeeLabel = intl.formatMessage({
      id: privacyFeeDisplay
        ? ETranslations.fee_expected_fee
        : ETranslations.swap_history_detail_network_fee,
    });
    // A TRX send to an address TRON has never seen: the whole fee is what activating it costs, said under the dashed
    // label as the page's other words that explain themselves. Only for a fee paid in TRX as it stands.
    const rowFeeNative = selectedFee?.totalNativeMinForDisplay;
    const activationNote =
      !isRowEditable &&
      !stickyFeeError &&
      !shouldShowFreeBadge &&
      !isGasAccountSelected &&
      !isPayerManagedByService &&
      !(isResourceRentalNeeded && isResourceRentalEnabled) &&
      decodedTxs.length === 1 &&
      (decodedTxs[0]?.extraInfo as IDecodedTxExtraTron | null | undefined)
        ?.isRecipientInactive &&
      new BigNumber(rowFeeNative ?? 0).gt(0)
        ? intl.formatMessage(
            { id: ETranslations.tx_confirm_tron_activation_fee__desc },
            {
              amount: `${numberFormat(rowFeeNative ?? '0', {
                formatter: 'balance',
                formatterOptions: { keepLeadingZero: true },
              })} ${nativeSymbol}`,
            },
          )
        : undefined;
    // In the desktop modal, the fee's choices drop down under its value; elsewhere they are pushed in place.
    const renderRow = (
      rowOnPress: (() => void) | undefined,
      valueRef?: RefObject<TamaguiElement | null>,
    ) => (
      <SignatureConfirmRow
        label={
          activationNote ? (
            <DashText
              size="$bodyMd"
              color="$textSubdued"
              dashOverlay
              tooltip={activationNote}
            >
              {networkFeeLabel}
            </DashText>
          ) : (
            networkFeeLabel
          )
        }
        onPress={rowOnPress}
        valueRef={valueRef}
        trailingIcon="ChevronGrabberVerOutline"
        // The label reads with the money, the fee's first line, as To's does with its address.
        alignTop
      >
        {value}
        {showExternalSponsorPromoHint ? (
          <SizableText
            size="$bodySm"
            color="$textInteractive"
            textAlign={valueAlign.text}
          >
            {intl.formatMessage({
              id: ETranslations.wallet_zero_network_fee_with_onekey_wallet__desc,
            })}
          </SizableText>
        ) : null}
      </SignatureConfirmRow>
    );
    return (
      <YStack>
        {isRowEditable && onOpenChoices ? (
          <TxFeeMenu onOpenPage={onOpenChoices}>{renderRow}</TxFeeMenu>
        ) : (
          renderRow(isRowEditable ? handlePress : undefined)
        )}
        {note ? <YStack pb="$3">{note}</YStack> : null}
      </YStack>
    );
  }

  return (
    <Stack {...feeInfoWrapperProps}>
      {shouldShowFreeBadge ? (
        renderSponsoredSummary()
      ) : (
        <>
          <XStack gap="$2" alignItems="center" flexWrap="wrap" pb="$1">
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: privacyFeeDisplay
                  ? ETranslations.fee_expected_fee
                  : ETranslations.global_est_network_fee,
              })}
            </SizableText>
            {showFeeEditor && !sendFeeStatus.errMessage ? (
              <SizableText size="$bodyMd" color="$textSubdued">
                •
              </SizableText>
            ) : null}
            {renderFeeEditor()}
          </XStack>
          {renderOriginalFeeInfo()}
          {renderFeeSummary()}
          {showExternalSponsorPromoHint ? (
            <SizableText size="$bodyMd" color="$textInteractive" pt="$1">
              {intl.formatMessage({
                id: ETranslations.wallet_zero_network_fee_with_onekey_wallet__desc,
              })}
            </SizableText>
          ) : null}
        </>
      )}
    </Stack>
  );
}
export default memo(TxFeeInfo);
