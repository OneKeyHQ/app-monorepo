import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useRoute } from '@react-navigation/core';
import BigNumber from 'bignumber.js';
import { find } from 'lodash';
import { useIntl } from 'react-intl';

import {
  Button,
  HeaderIconButton,
  Notice,
  Page,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import type { IEncodedTxEvm } from '@onekeyhq/core/src/chains/evm/types';
import type { IDecodedTxExtraSol } from '@onekeyhq/core/src/chains/sol/types';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useCustomRpcAvailability } from '@onekeyhq/kit/src/hooks/useCustomRpcAvailability';
import useDappApproveAction from '@onekeyhq/kit/src/hooks/useDappApproveAction';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  useDecodedTxsInitAtom,
  useEffectiveFeePayerAtom,
  useNativeTokenInfoAtom,
  useNativeTokenTransferAmountToUpdateAtom,
  useSendTxStatusAtom,
  useSignatureConfirmActions,
  useTxFeeInfoInitAtom,
  useUnsignedTxsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import type { ITxFeeCustomSave } from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import {
  getDevSettingsNewConfirmLayout,
  useDevSettingsPersistAtom,
  useInscriptionProtectionStateAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { POLLING_INTERVAL_FOR_NATIVE_TOKEN_INFO } from '@onekeyhq/shared/src/consts/walletConsts';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  EModalSignatureConfirmRoutes,
  IModalSignatureConfirmParamList,
  ISignatureConfirmOpening,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EDAppModalPageStatus } from '@onekeyhq/shared/types/dappConnection';
import { ESendFeeStatus } from '@onekeyhq/shared/types/fee';
import { ESendPreCheckTimingEnum } from '@onekeyhq/shared/types/send';
import {
  EParseTxComponentType,
  type IDisplayComponentSimulation,
} from '@onekeyhq/shared/types/signatureConfirm';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';
import { type IDecodedTx } from '@onekeyhq/shared/types/tx';

import { getBorrowTxTitle } from '../../../Borrow/borrowUtils';
import {
  DAppSiteMark,
  shouldHideDAppSiteRiskStyle,
} from '../../../DAppConnection/components/DAppRequestLayout';
import { useRiskDetection } from '../../../DAppConnection/hooks/useRiskDetection';
import {
  ApprovalAmountChoices,
  ApprovalAmountCustom,
  ApprovalAmountPanel,
} from '../../components/ApproveEditor';
import {
  ConfirmFooterProvider,
  ConfirmFooterRoom,
} from '../../components/ConfirmSheet/ConfirmFooterRoom';
import {
  ConfirmModalSizeProvider,
  useConfirmModalSize,
} from '../../components/ConfirmSheet/ConfirmModalSize';
import {
  useConfirmSheetHardwareCap,
  useConfirmSheetScrollProps,
} from '../../components/ConfirmSheet/ConfirmSheetHeight';
import DeFiActionInfo from '../../components/DeFiActionInfo';
import {
  SecurityCheckCard,
  TransactionPreview,
  buildSecurityCheckModel,
} from '../../components/SecurityCheckCard';
import { TxConfirmActions } from '../../components/SignatureConfirmActions';
import {
  TxAdvancedSettings,
  TxDataPage,
  TxMoreRows,
  useTxAdvancedSettings,
  useTxDataGroups,
} from '../../components/SignatureConfirmAdvanced';
import {
  TxConfirmAlert,
  TxCustomRpcNote,
  WalletBackupNote,
  useSiteRequestBackupBlock,
} from '../../components/SignatureConfirmAlert';
import { Address, Network } from '../../components/SignatureConfirmComponents';
import { TxConfirmDetails } from '../../components/SignatureConfirmDetails';
import { TxConfirmExtraInfo } from '../../components/SignatureConfirmExtraInfo';
import { TxTronResourcesRow } from '../../components/SignatureConfirmExtraInfo/ExtraInfoTron';
import { useZcashConfirmAccountAddress } from '../../components/SignatureConfirmExtraInfo/ExtraInfoZcash/useZcashConfirmAccountAddress';
import { getZcashFromSpendAddress } from '../../components/SignatureConfirmExtraInfo/ExtraInfoZcash/zcashConfirmDisplay';
import {
  TxConfirmHeaderRight,
  TxMevProtectionRow,
  getTxConfirmMevProtectionProvider,
} from '../../components/SignatureConfirmHeader';
import { SignatureConfirmLoading } from '../../components/SignatureConfirmLoading';
import {
  SignatureConfirmPageBody,
  getSignatureConfirmPageTitle,
} from '../../components/SignatureConfirmPage';
import {
  SIGNATURE_CONFIRM_LOADING_HEADER,
  SignatureConfirmHeaderTitle,
  getSignatureConfirmSiteHost,
  getSignatureConfirmSiteState,
} from '../../components/SignatureConfirmPage/SignatureConfirmHeaderTitle';
import { WarnedAddressesProvider } from '../../components/SignatureConfirmPage/SignatureConfirmValues';
import { useSignGuardFindingDetails } from '../../components/SignatureConfirmPage/SignGuardFindingDetails';
import { SignGuardFindingsProvider } from '../../components/SignatureConfirmPage/signGuardFindings';
import {
  SignGuardNextRequest,
  SignGuardPush,
  useInPlacePageWithHeaderButton,
} from '../../components/SignatureConfirmPage/SignGuardPush';
import { useInPlaceHeader } from '../../components/SignatureConfirmPage/useInPlaceHeader';
import { useSignGuardVerdict } from '../../components/SignatureConfirmPage/useSignGuardVerdict';
import StakingInfo from '../../components/StakingInfo';
import SwapInfo from '../../components/SwapInfo';
import TaskQueueController from '../../components/TaskQueueController/TaskQueueController';
import TxFeeInfo from '../../components/TxFee';
import { TxFeeChoices, TxFeeCustom } from '../../components/TxFee/TxFeeChoices';
import { usePreCheckTokenBalance } from '../../hooks/usePreCheckTokenBalance';
import { useTransactionSecurityCheck } from '../../hooks/useTransactionSecurityCheck';
import {
  getLocalParseType,
  getLocalTransactionTitle,
} from '../../pageModel/localTransactionRead';
import {
  buildSignatureConfirmPageModel,
  buildTxValueLine,
  buildWalletSendPreviewModel,
  combineSignatureConfirmPageModels,
  getWalletSendPreview,
  keepWalletSendTokenImage,
} from '../../pageModel/signatureConfirmPageModel';
import { getPQFundingPair } from '../../pqTransfer';
import { SignatureConfirmTestIDs } from '../../testIDs';

import { TxConfirmState, useTxConfirmDecodedTxs } from './TxConfirmState';

import type { RouteProp } from '@react-navigation/core';

type ITxConfirmRoute = RouteProp<
  IModalSignatureConfirmParamList,
  EModalSignatureConfirmRoutes.TxConfirm
>;

function parsePositiveNativePrice(
  price: number | string | null | undefined,
): number | undefined {
  if (price === null || price === undefined) {
    return undefined;
  }
  if (typeof price === 'string' && !price.trim()) {
    return undefined;
  }
  const parsed = Number(price);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function TxConfirm({ route }: { route: ITxConfirmRoute }) {
  const intl = useIntl();

  const {
    transferPayload,
    sourceInfo,
    unsignedTxs,
    isQueueMode,
    unsignedTxQueue,
    gasAccountScenario,
    opening,
    transactionStep,
    signOnly,
  } = route.params;

  const {
    updateUnsignedTxs,
    updateNativeTokenInfo,
    updatePreCheckTxStatus,
    updateSendFeeStatus,
    updateDecodedTxsInit,
    updateSendTxStatus,
    updateCustomRpcStatus,
  } = useSignatureConfirmActions().current;

  const [inscriptionProtectionState] = useInscriptionProtectionStateAtom();
  const [reactiveUnsignedTxs] = useUnsignedTxsAtom();
  const [decodedTxsInit] = useDecodedTxsInitAtom();
  const [effectiveFeePayer] = useEffectiveFeePayerAtom();
  const [txFeeInfoInit] = useTxFeeInfoInitAtom();
  const txConfirmParamsInit = useRef(false);
  const visitReceiveSelectorRef = useRef<boolean>(false);

  const accountId =
    reactiveUnsignedTxs?.[0]?.accountId ?? route.params.accountId;
  const networkId =
    reactiveUnsignedTxs?.[0]?.networkId ?? route.params.networkId;

  const dappApprove = useDappApproveAction({
    id: sourceInfo?.id ?? '',
    closeWindowAfterResolved: true,
  });

  const { urlSecurityInfo, isRiskCheckFailed, riskDetail } = useRiskDetection({
    origin: sourceInfo?.origin ?? '',
    walletConnectVerifyContext: sourceInfo?.walletConnectVerifyContext,
    isWalletConnectRequest: sourceInfo?.isWalletConnectRequest,
  });

  const {
    decodedTxs: readTxs,
    isBuildingDecodedTxs,
    errorKey,
  } = useTxConfirmDecodedTxs({
    accountId,
    networkId,
    unsignedTxs: reactiveUnsignedTxs,
    transferPayload,
    sourceInfo,
  });
  const currentTxUuid =
    reactiveUnsignedTxs?.[0]?.uuid ?? unsignedTxs?.[0]?.uuid;
  const [devSettings] = useDevSettingsPersistAtom();
  const isNewConfirmLayout = getDevSettingsNewConfirmLayout(devSettings);
  // Today's page shows only what is read now. On the new one, a request read again (its amount edited) stays up as it
  // was last read, the button waiting, rather than going back to its skeleton for a moment.
  const [lastRead, setLastRead] = useState<{
    uuid?: string;
    decodedTxs: IDecodedTx[];
  }>();
  if (readTxs?.length && lastRead?.decodedTxs !== readTxs) {
    setLastRead({ uuid: currentTxUuid, decodedTxs: readTxs });
  }
  const decodedTxs =
    readTxs ?? (isNewConfirmLayout ? lastRead?.decodedTxs : undefined);

  useEffect(() => {
    if (accountId && networkId && reactiveUnsignedTxs?.[0]?.uuid) {
      updateSendTxStatus({
        isInsufficientNativeBalance: false,
        isInsufficientTokenBalance: false,
        fillUpNativeBalance: '0',
        isBaseOnEstimateMaxFee: false,
        maxFeeNative: '0',
      });
      updateSendFeeStatus({
        status: ESendFeeStatus.Idle,
        errMessage: '',
        discountPercent: 0,
      });
      txConfirmParamsInit.current = false;
    }
  }, [
    txConfirmParamsInit,
    reactiveUnsignedTxs,
    accountId,
    networkId,
    updateSendFeeStatus,
    updateSendTxStatus,
  ]);

  const fetchNativeTokenInfo = useCallback(
    async () => {
      const nativeTokenAddress =
        await backgroundApiProxy.serviceToken.getNativeTokenAddress({
          networkId,
        });

      const withCheckInscription =
        await backgroundApiProxy.serviceSetting.getEffectiveInscriptionProtection(
          {
            networkId,
            accountId,
          },
        );
      const tokenResp =
        await backgroundApiProxy.serviceToken.fetchTokensDetails({
          networkId,
          accountId,
          contractList: [nativeTokenAddress],
          withFrozenBalance: true,
          withCheckInscription,
        });
      // Coin-control txs can only spend the user-selected UTXOs, so treat the
      // selected subtotal as the spendable balance. The account-level balance
      // fetched above excludes find-address claimed UTXOs (never aggregated),
      // which would otherwise read as 0 and falsely trip the insufficient
      // native balance checks.
      const balance =
        transferPayload?.selectedUtxoTotalAmount ??
        tokenResp?.[0]?.balanceParsed;
      const normalizedPrice = parsePositiveNativePrice(tokenResp?.[0]?.price);
      updateNativeTokenInfo({
        isLoading: false,
        balance,
        logoURI: tokenResp?.[0]?.info.logoURI ?? '',
        info: tokenResp?.[0]?.info,
        price: normalizedPrice,
        priceCurrency:
          normalizedPrice === undefined ? undefined : tokenResp?.[0]?.currency,
      });
    },
    // The policy state is an intentional invalidation signal; bg computes the final value.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [
      updateNativeTokenInfo,
      accountId,
      networkId,
      inscriptionProtectionState.localEnabled,
      inscriptionProtectionState.serverEnabled,
      transferPayload?.selectedUtxoTotalAmount,
    ],
  );

  usePromiseResult(
    async () => {
      if (!visitReceiveSelectorRef.current) return;
      await fetchNativeTokenInfo();
    },
    [fetchNativeTokenInfo],
    {
      pollingInterval: POLLING_INTERVAL_FOR_NATIVE_TOKEN_INFO,
    },
  );

  useEffect(() => {
    const initTxConfirmParams = async () => {
      if (txConfirmParamsInit.current) return;
      updateNativeTokenInfo({
        isLoading: true,
        balance: '0',
        logoURI: '',
        info: undefined,
        price: undefined,
        priceCurrency: undefined,
      });
      // A page that opened before its request was built checks it once it is.
      if (!unsignedTxs?.length) return;

      try {
        await backgroundApiProxy.serviceSend.precheckUnsignedTxs({
          networkId,
          accountId,
          unsignedTxs,
          precheckTiming: ESendPreCheckTimingEnum.BeforeTransaction,
        });
      } catch (e: any) {
        updatePreCheckTxStatus((e as Error).message);
      }
      await fetchNativeTokenInfo();
      txConfirmParamsInit.current = true;
    };
    void initTxConfirmParams();
  }, [
    updateNativeTokenInfo,
    fetchNativeTokenInfo,
    networkId,
    accountId,
    unsignedTxs,
    updatePreCheckTxStatus,
  ]);

  // Check custom RPC status on page mount using shared hook
  const { isCustomRpcUnavailable, customRpcUrl, isCustomNetwork } =
    useCustomRpcAvailability(networkId);

  // Update custom RPC status atom when detection result changes
  useEffect(() => {
    if (isCustomRpcUnavailable && customRpcUrl && !isCustomNetwork) {
      updateCustomRpcStatus({
        isCustomRpcUnavailable: true,
        customRpcUrl,
        networkId,
      });
    } else {
      updateCustomRpcStatus(null);
    }
  }, [
    isCustomRpcUnavailable,
    customRpcUrl,
    isCustomNetwork,
    networkId,
    updateCustomRpcStatus,
  ]);

  const stakingInfo = useMemo(() => {
    const stakingTx = find(unsignedTxs, 'stakingInfo');
    return stakingTx?.stakingInfo;
  }, [unsignedTxs]);

  const txConfirmTitle = useMemo(() => {
    if (!decodedTxs?.length) {
      return unsignedTxs[0]?.revokeDelegation?.title ?? '';
    }

    if (stakingInfo?.tags?.includes(EEarnLabels.Borrow)) {
      return getBorrowTxTitle({ intl, stakingInfo });
    }

    if (
      decodedTxs &&
      decodedTxs[0] &&
      decodedTxs[0].txDisplay &&
      decodedTxs[0].txDisplay.title
    ) {
      return decodedTxs[0].txDisplay.title;
    }

    return intl.formatMessage({
      id: ETranslations.transaction__transaction_confirm,
    });
  }, [decodedTxs, intl, stakingInfo, unsignedTxs]);

  const [nativeTokenTransferAmountToUpdate] =
    useNativeTokenTransferAmountToUpdateAtom();
  const [{ isSendNativeTokenOnly, isSubmitting }] = useSendTxStatusAtom();
  // The setting alone decides, so the page is new from its first frame, and from before the request is built on a page
  // that opens at once. Several transactions signed together lead each under its number on the same page.
  const isNewLayoutPage = isNewConfirmLayout;
  const isSeveralTxs = (unsignedTxs?.length ?? 0) > 1;
  // A site's request waits for the wallet's backup (S5.2).
  const backupBlock = useSiteRequestBackupBlock({
    accountId,
    isSiteRequest: isNewLayoutPage && Boolean(sourceInfo),
  });
  // One by one (T1.7): where the request on screen stands among those chosen, counted from the first. The next one shows
  // as the page's skeleton, under the same header, until it is read, so the one before never shows under its count.
  const [queueUuids] = useState(() =>
    unsignedTxQueue?.toArray().map((tx) => tx.uuid),
  );
  const queueIndex =
    isQueueMode && queueUuids && currentTxUuid
      ? queueUuids.indexOf(currentTxUuid)
      : -1;
  // Only the new page keeps a row's request up while the next is read; today's page reads it as it always has.
  const isNextRequestReading = Boolean(
    isNewConfirmLayout &&
    isQueueMode &&
    lastRead &&
    lastRead.uuid !== currentTxUuid,
  );
  const { canEditNonce: isNonceEditable, hasTxData } = useTxAdvancedSettings({
    networkId,
  });
  // What the wallet's own send's form knew of its token, while the request is built and read, and after. A page that
  // opened on it keeps the same one, so the request filling the page in doesn't draw the preview again.
  const [openingPreview] = useState(opening?.preview);
  const walletSendKnown = useMemo(
    () =>
      openingPreview ??
      (sourceInfo
        ? undefined
        : getWalletSendPreview({
            transferPayload,
            transferInfo: unsignedTxs?.[0]?.transfersInfo?.[0],
          })),
    [openingPreview, sourceInfo, transferPayload, unsignedTxs],
  );
  // Show more lists the contract a request calls from the transaction itself, which a site may send in lowercase. It is
  // shown in the checksum form the server's addresses are given (EVM only), as today's page shows every address.
  const contractAddress = decodedTxs?.[0]?.to;
  const { result: contractDisplay } = usePromiseResult(async () => {
    if (
      !isNewLayoutPage ||
      !contractAddress ||
      !networkUtils.isEvmNetwork({ networkId })
    ) {
      return undefined;
    }
    const validation =
      await backgroundApiProxy.serviceValidator.localValidateAddress({
        networkId,
        address: contractAddress,
      });
    return validation.isValid
      ? { address: contractAddress, displayAddress: validation.displayAddress }
      : undefined;
  }, [contractAddress, isNewLayoutPage, networkId]);
  // The checksum written for this request's contract only: the next request in a row keeps the one before until its own
  // is read.
  const contractDisplayAddress =
    contractDisplay?.address === contractAddress
      ? contractDisplay?.displayAddress
      : undefined;
  const callData = networkUtils.isEvmNetwork({ networkId })
    ? (reactiveUnsignedTxs?.[0]?.encodedTx as IEncodedTxEvm | undefined)?.data
    : undefined;
  // A custom RPC or an external wallet sends the transaction itself, past the protected relay, so the new page claims no
  // protection for it; until the network's RPC is known, it claims none either. The old header keeps its own rule.
  const { result: isCustomRpcOn } = usePromiseResult(async () => {
    if (!isNewLayoutPage) {
      return false;
    }
    const customRpc =
      await backgroundApiProxy.serviceCustomRpc.getCustomRpcForNetwork(
        networkId,
      );
    return Boolean(customRpc?.rpc && customRpc.enabled);
  }, [isNewLayoutPage, networkId]);
  const isSentOutsideRelay =
    isNewLayoutPage &&
    (isCustomRpcOn !== false || accountUtils.isExternalAccount({ accountId }));
  // MEV protection (T2.5): a row under Show more on the new page, the header's badge on today's.
  const mevProtectionProvider = useMemo(
    () =>
      getTxConfirmMevProtectionProvider({
        decodedTxs,
        unsignedTxs,
        effectiveFeePayer,
        txFeeInfoInit,
        isSentOutsideRelay,
      }),
    [
      decodedTxs,
      unsignedTxs,
      effectiveFeePayer,
      txFeeInfoInit,
      isSentOutsideRelay,
    ],
  );
  const isDeviceSigned =
    accountUtils.isHwAccount({ accountId }) ||
    accountUtils.isQrAccount({ accountId });
  // A shielded Zcash spend leaves from the account's private address, which the From row shows and copies in place of
  // its transparent one, as today's page does.
  const zcashShieldedAddress = useZcashConfirmAccountAddress({
    accountId,
    networkId,
    encodedTx: decodedTxs?.[0]?.encodedTx,
  });
  // Until the request is read and that address with it, or where it can't be, the row offers none: the transparent one
  // is never the one a private payment is asked to.
  const zcashSpendAddress = getZcashFromSpendAddress({
    networkId,
    encodedTx: decodedTxs?.[0]?.encodedTx,
    shieldedAddress: zcashShieldedAddress,
  });
  const [nativeTokenInfo] = useNativeTokenInfoAtom();
  // The network's coin as a line shows it, for an EVM call's own value.
  const txValueToken = useMemo(
    () =>
      nativeTokenInfo.info
        ? {
            info: nativeTokenInfo.info,
            price: nativeTokenInfo.price ?? 0,
            balance: '0',
            balanceParsed: '0',
            fiatValue: '0',
          }
        : undefined,
    [nativeTokenInfo.info, nativeTokenInfo.price],
  );
  const parsedPageModel = useMemo(() => {
    if (!isNewLayoutPage || !decodedTxs?.length) {
      return undefined;
    }
    // Each transaction is read as one request would be; several are then put on one page.
    const isSeveral = decodedTxs.length > 1;
    const groupTitle = decodedTxs[0]?.txDisplay?.title;
    const models = decodedTxs.map((decodedTx, index) => {
      const unsignedTx = reactiveUnsignedTxs?.[index] ?? unsignedTxs?.[index];
      const rent = (
        decodedTx.extraInfo as IDecodedTxExtraSol | null | undefined
      )?.createTokenAccountFee;
      const txCallData =
        index === 0
          ? callData
          : (
              reactiveUnsignedTxs?.[index]?.encodedTx as
                | IEncodedTxEvm
                | undefined
            )?.data;
      const model = buildSignatureConfirmPageModel({
        kind: 'transaction',
        display: decodedTx.txDisplay,
        accountRent: rent
          ? { amount: rent.amount, symbol: rent.symbol }
          : undefined,
        parseType:
          decodedTx.txParseType ?? getLocalParseType({ decodedTx, unsignedTx }),
        isLocalParsed: decodedTx.isLocalParsed,
        networkId,
        accountAddress: decodedTx.signer,
        origin: sourceInfo?.origin,
        toAddress:
          index === 0 ? (contractDisplayAddress ?? decodedTx.to) : decodedTx.to,
        callData: networkUtils.isEvmNetwork({ networkId })
          ? txCallData
          : undefined,
        // One nonce row can't say which of several it is: their nonces stay as they are built, as on today's page.
        isNonceEditable: isNonceEditable && decodedTxs.length === 1,
        hasTxData,
        hasMevProtection: Boolean(mevProtectionProvider),
        isDeviceSigned,
        txValue: networkUtils.isEvmNetwork({ networkId })
          ? buildTxValueLine({
              value: (
                reactiveUnsignedTxs?.[index]?.encodedTx as
                  | IEncodedTxEvm
                  | undefined
              )?.value,
              nativeToken: txValueToken,
              networkId,
            })
          : undefined,
      });
      // Several are decoded on the device, where only the first carries a title and it names them all: each is named
      // by what it does itself, so an approval isn't titled Swap and the swap after it isn't left without a name.
      return isSeveral && decodedTx.isLocalParsed
        ? {
            ...model,
            title: getLocalTransactionTitle({
              decodedTx,
              unsignedTx,
              groupTitle,
            }),
          }
        : model;
    });
    const model = combineSignatureConfirmPageModels(models);
    return walletSendKnown && model
      ? keepWalletSendTokenImage(model, walletSendKnown.tokenInfo)
      : model;
  }, [
    contractDisplayAddress,
    decodedTxs,
    hasTxData,
    isDeviceSigned,
    isNewLayoutPage,
    isNonceEditable,
    mevProtectionProvider,
    networkId,
    callData,
    reactiveUnsignedTxs,
    sourceInfo?.origin,
    txValueToken,
    unsignedTxs,
    walletSendKnown,
  ]);
  const pageModel = isNextRequestReading ? undefined : parsedPageModel;
  // The wallet's own send of a token shows what its form knew while the request is read (S1.3).
  const walletSendPreview = useMemo(() => {
    if (!isNewLayoutPage || pageModel || !walletSendKnown) {
      return undefined;
    }
    return buildWalletSendPreviewModel({
      networkId,
      ...walletSendKnown,
      hasTxData,
      isNonceEditable,
      isDeviceSigned,
    });
  }, [
    hasTxData,
    isDeviceSigned,
    isNewLayoutPage,
    isNonceEditable,
    networkId,
    pageModel,
    walletSendKnown,
  ]);
  const shownModel = pageModel ?? walletSendPreview;

  const pageTitle = useMemo(() => {
    if (walletSendPreview) {
      return getSignatureConfirmPageTitle({
        intl,
        title: walletSendPreview.title,
        fallback: txConfirmTitle ?? '',
      });
    }
    // The next request in a row keeps the title of the one before while it is read: the header stays, only the count moves.
    if (
      !parsedPageModel ||
      !txConfirmTitle ||
      stakingInfo?.tags?.includes(EEarnLabels.Borrow)
    ) {
      return txConfirmTitle;
    }
    return getSignatureConfirmPageTitle({
      intl,
      title: parsedPageModel.title,
      fallback: txConfirmTitle,
    });
  }, [intl, parsedPageModel, stakingInfo, txConfirmTitle, walletSendPreview]);

  const swapInfo = useMemo(() => {
    const swapTx = find(unsignedTxs, 'swapInfo');
    return swapTx?.swapInfo;
  }, [unsignedTxs]);
  // The wallet's own swap that is received on another network than it is sent from: that network.
  const bridgeToNetworkId =
    swapInfo &&
    swapInfo.sender.accountInfo.networkId !==
      swapInfo.receiver.accountInfo.networkId
      ? swapInfo.receiver.accountInfo.networkId
      : undefined;

  const simulationComponents = useMemo(
    () =>
      (decodedTxs ?? [])
        .flatMap((decodedTx) => decodedTx.txDisplay?.components ?? [])
        .filter(
          (component): component is IDisplayComponentSimulation =>
            component.type === EParseTxComponentType.Simulation,
        ),
    [decodedTxs],
  );

  const visibleSimulationComponents = useMemo(
    () =>
      simulationComponents.filter((component) => component.assets.length > 0),
    [simulationComponents],
  );

  // TransactionPreview owns every simulation slot on this page. Empty
  // simulations carry no asset information and must not fall back to the old
  // glowing card in TxConfirmDetails.
  const shouldHideSimulationInDetails = simulationComponents.length > 0;

  const securityCheckRequestKey = useMemo(
    () =>
      (reactiveUnsignedTxs ?? [])
        .map(
          (tx, index) =>
            tx.uuid ?? `${tx.accountId ?? ''}:${tx.networkId ?? ''}:${index}`,
        )
        .join('|'),
    [reactiveUnsignedTxs],
  );

  const {
    result: transactionSecurityInfo,
    isPending: isTransactionSecurityPending,
    isApplicable: isTransactionSecurityApplicable,
    isPrimeUser,
    requestKey: transactionSecurityRequestKey,
    retry: retryTransactionSecurityCheck,
  } = useTransactionSecurityCheck({
    requestKey: securityCheckRequestKey,
    origin: sourceInfo?.origin,
    accountId,
    networkId,
    unsignedTxs: reactiveUnsignedTxs,
  });

  const securityCheckModel = useMemo(
    () =>
      buildSecurityCheckModel({
        kind: 'transaction',
        requestKey: transactionSecurityRequestKey,
        origin: sourceInfo?.origin,
        urlSecurityInfo,
        decodedTxs: readTxs,
        isParserPending: isBuildingDecodedTxs,
        transactionSecurityInfo,
        isTransactionSecurityPending,
        isTransactionSecurityApplicable,
        isPrimeUser,
        checksRequestRisks: isNewConfirmLayout,
        intl,
      }),
    [
      readTxs,
      intl,
      isBuildingDecodedTxs,
      isNewConfirmLayout,
      isPrimeUser,
      isTransactionSecurityApplicable,
      isTransactionSecurityPending,
      sourceInfo?.origin,
      transactionSecurityRequestKey,
      transactionSecurityInfo,
      urlSecurityInfo,
    ],
  );
  const siteHost = getSignatureConfirmSiteHost({
    sourceInfo,
    origin: sourceInfo?.origin,
  });
  const displayComponents = useMemo(
    () => decodedTxs?.flatMap(({ txDisplay }) => txDisplay?.components ?? []),
    [decodedTxs],
  );
  const displayAlerts = useMemo(
    () => decodedTxs?.flatMap(({ txDisplay }) => txDisplay?.alerts ?? []),
    [decodedTxs],
  );
  const signGuardVerdict = useSignGuardVerdict({
    isEnabled: Boolean(pageModel),
    requestKey: securityCheckRequestKey,
    model: securityCheckModel,
    host: siteHost,
    siteDetail: riskDetail,
    isSiteCheckFailed: isRiskCheckFailed,
    components: displayComponents,
    alerts: displayAlerts,
  });
  // The site's mark arrives with what was found about it.
  const siteState = signGuardVerdict
    ? getSignatureConfirmSiteState({
        origin: sourceInfo?.origin,
        urlSecurityInfo,
      })
    : 'none';
  let headerCaption: string | undefined;
  if (queueUuids && queueIndex >= 0) {
    headerCaption = intl.formatMessage(
      { id: ETranslations.tx_confirm_queue_position__desc },
      { current: queueIndex + 1, total: queueUuids.length },
    );
  } else if (transactionStep) {
    headerCaption = intl.formatMessage(
      { id: ETranslations.defi_lending_step_of_total },
      transactionStep,
    );
  }
  const confirmModal = useConfirmModalSize(
    getDevSettingsNewConfirmLayout(devSettings),
  );
  const isWide = confirmModal.isWide;
  const renderRequestTitle = useCallback(
    () => (
      <SignatureConfirmHeaderTitle
        title={pageTitle ?? ''}
        host={siteHost}
        caption={headerCaption}
        siteState={siteState}
        isWide={isWide}
      />
    ),
    [headerCaption, isWide, pageTitle, siteHost, siteState],
  );
  // The network fee's choices open in place of the request (T3.2). Custom pushes its fields over the choices (T3.3); Save
  // goes back to the request.
  const [isFeeChoicesOpen, setIsFeeChoicesOpen] = useState(false);
  const [isFeeCustomOpen, setIsFeeCustomOpen] = useState(false);
  const openFeeChoices = useCallback(() => setIsFeeChoicesOpen(true), []);
  const closeFeeChoices = useCallback(() => {
    setIsFeeChoicesOpen(false);
    setIsFeeCustomOpen(false);
  }, []);
  const openFeeCustom = useCallback(() => setIsFeeCustomOpen(true), []);
  const closeFeeCustom = useCallback(() => setIsFeeCustomOpen(false), []);
  const feeChoicesTitle = intl.formatMessage({
    id: ETranslations.swap_history_detail_network_fee,
  });
  const feeCustomTitle = intl.formatMessage({
    id: ETranslations.content__custom,
  });
  // A site's approval: a tap on its amount opens the choices in place of the request (T4.1); Custom pushes its field
  // over them (T4.2) and Save goes back to the request. The wallet's own approval before a swap does the same with the
  // swap's amount (18.1); its other approvals keep today's dialog.
  // Several transactions keep their approval as it was built, as today's page does: the amount goes into one request.
  const approvalLine = isSeveralTxs
    ? undefined
    : pageModel?.hero.find((line) => line.kind === 'approval');
  const ownApproveInfo = unsignedTxs?.[0]?.approveInfo;
  const swapApprovalNeedNow =
    ownApproveInfo &&
    (ownApproveInfo.swapApproveRes || unsignedTxs?.[0]?.isInternalSwap) &&
    new BigNumber(ownApproveInfo.amount).isGreaterThan(0)
      ? ownApproveInfo.amount
      : undefined;
  // Kept as first asked: an edited amount is written back into the approval's info.
  const [swapApprovalNeed, setSwapApprovalNeed] = useState<string>();
  if (swapApprovalNeed === undefined && swapApprovalNeedNow) {
    setSwapApprovalNeed(swapApprovalNeedNow);
  }
  const editedApproval =
    approvalLine?.kind === 'approval' ? approvalLine.approval : undefined;
  const [isApprovalChoicesOpen, setIsApprovalChoicesOpen] = useState(false);
  const [isApprovalCustomOpen, setIsApprovalCustomOpen] = useState(false);
  const [approvalCustomSave, setApprovalCustomSave] =
    useState<ITxFeeCustomSave>();
  const openApprovalChoices = useCallback(
    () => setIsApprovalChoicesOpen(true),
    [],
  );
  const closeApprovalChoices = useCallback(() => {
    setIsApprovalChoicesOpen(false);
    setIsApprovalCustomOpen(false);
  }, []);
  const openApprovalCustom = useCallback(
    () => setIsApprovalCustomOpen(true),
    [],
  );
  const closeApprovalCustom = useCallback(
    () => setIsApprovalCustomOpen(false),
    [],
  );
  // In the desktop modal, the amount's choices open in a panel anchored under it (the modal is the web's alone, so the
  // amount is an element of the page); elsewhere they open in place.
  const approvalPanelOpenerRef =
    useRef<(anchor: HTMLElement) => void>(undefined);
  const editApproval = useCallback(
    (anchor: TamaguiElement | null) => {
      // An amount being built in, or a request being read again, comes first, as in today's editor.
      if (!decodedTxsInit || isBuildingDecodedTxs) {
        return;
      }
      const openPanel = approvalPanelOpenerRef.current;
      if (isWide && anchor && openPanel) {
        openPanel(anchor as HTMLElement);
        return;
      }
      openApprovalChoices();
    },
    [decodedTxsInit, isBuildingDecodedTxs, isWide, openApprovalChoices],
  );
  const isApprovalAmountShown = Boolean(
    isApprovalChoicesOpen && editedApproval,
  );
  // Show more's Data › opens the raw data in place (S7.2), its copy in the header a frame ahead.
  const {
    isOpen: isDataOpen,
    isHeaderButtonShown: isDataCopyShown,
    open: openData,
    close: closeData,
  } = useInPlacePageWithHeaderButton();
  // Read ahead of Data ›, so the data page pushes in whole rather than as a skeleton that grows once read.
  const txDataGroup = useTxDataGroups({
    accountId,
    networkId,
    isEnabled: isNewLayoutPage,
  });
  // What the data page shows, for the copy in the page's header.
  const [shownTxData, setShownTxData] = useState<string>();
  // The next request in a row starts on itself, with nothing opened in its place.
  const [inPlaceTxUuid, setInPlaceTxUuid] = useState(currentTxUuid);
  if (currentTxUuid !== inPlaceTxUuid) {
    setInPlaceTxUuid(currentTxUuid);
    if (isQueueMode) {
      setIsFeeChoicesOpen(false);
      setIsFeeCustomOpen(false);
      setIsApprovalChoicesOpen(false);
      setIsApprovalCustomOpen(false);
      closeData();
    }
  }
  const dataTitle = intl.formatMessage({ id: ETranslations.transaction_data });
  let pushedPage;
  let inPlacePage:
    | 'feeChoices'
    | 'feeCustom'
    | 'approvalChoices'
    | 'approvalCustom'
    | 'data'
    | 'finding'
    | undefined;
  if (isDataOpen) {
    pushedPage = { title: dataTitle, onBack: closeData };
    inPlacePage = 'data';
  } else if (isApprovalAmountShown) {
    pushedPage = isApprovalCustomOpen
      ? { title: feeCustomTitle, onBack: closeApprovalCustom, depth: 2 }
      : {
          title: intl.formatMessage({
            id: ETranslations.tx_confirm_approval_amount__title,
          }),
          onBack: closeApprovalChoices,
        };
    inPlacePage = isApprovalCustomOpen ? 'approvalCustom' : 'approvalChoices';
  } else if (isFeeChoicesOpen) {
    pushedPage = isFeeCustomOpen
      ? { title: feeCustomTitle, onBack: closeFeeCustom, depth: 2 }
      : { title: feeChoicesTitle, onBack: closeFeeChoices };
    inPlacePage = isFeeCustomOpen ? 'feeCustom' : 'feeChoices';
  }
  const findingDetails = useSignGuardFindingDetails({
    host: siteHost,
    verdict: signGuardVerdict,
    urlSecurityInfo,
    transactionSecurityInfo,
    onRetry: retryTransactionSecurityCheck,
    isRetrying: isTransactionSecurityPending,
  });
  if (!inPlacePage && findingDetails.isOpen) {
    pushedPage = findingDetails.pushedPage;
    inPlacePage = 'finding';
  }
  const inPlaceHeaderProps = useInPlaceHeader({
    // From the wallet send's preview on, so the header is the same one before and after the request is read; the next
    // request in a row keeps it while it is read.
    isEnabled: Boolean(shownModel) || isNextRequestReading,
    renderRequestTitle,
    pushedPage,
  });
  const inPlaceDetails = useMemo(() => {
    if (isDataOpen) {
      return (
        <TxDataPage
          dataGroup={txDataGroup}
          onShownDataChange={setShownTxData}
        />
      );
    }
    if (isApprovalAmountShown && editedApproval) {
      return (
        <SignGuardPush
          page={
            <ApprovalAmountChoices
              accountId={accountId}
              networkId={networkId}
              approval={editedApproval}
              swapNeed={swapApprovalNeed}
              onClose={closeApprovalChoices}
              onOpenCustom={openApprovalCustom}
            />
          }
          details={
            isApprovalCustomOpen ? (
              <ApprovalAmountCustom
                accountId={accountId}
                networkId={networkId}
                approval={editedApproval}
                swapNeed={swapApprovalNeed}
                onSaved={closeApprovalChoices}
                onSaveChange={setApprovalCustomSave}
              />
            ) : null
          }
        />
      );
    }
    if (!isFeeChoicesOpen) {
      return null;
    }
    const feeCustom = <TxFeeCustom onSaved={closeFeeChoices} />;
    return (
      <SignGuardPush
        page={
          <TxFeeChoices
            onClose={closeFeeChoices}
            onOpenCustom={openFeeCustom}
          />
        }
        details={isFeeCustomOpen ? feeCustom : null}
        // The custom fields are the heaviest page pushed here, so in the app they are kept ready behind the choices. On
        // the web their first field takes the focus as it is built, so there they are built as they open.
        standby={platformEnv.isNative ? feeCustom : undefined}
      />
    );
  }, [
    accountId,
    closeApprovalChoices,
    closeFeeChoices,
    editedApproval,
    isApprovalAmountShown,
    isApprovalCustomOpen,
    isDataOpen,
    isFeeChoicesOpen,
    isFeeCustomOpen,
    networkId,
    openApprovalCustom,
    openFeeCustom,
    swapApprovalNeed,
    txDataGroup,
  ]);

  const handleOnClose = (extra?: { flag?: string }) => {
    if (extra?.flag !== EDAppModalPageStatus.Confirmed) {
      dappApprove.reject();
    }
  };

  const pqPair = getPQFundingPair(networkId, unsignedTxs);
  const pqPayment = pqPair?.payment ?? unsignedTxs[0]?.transfersInfo?.[0];
  usePreCheckTokenBalance({
    networkId,
    pqOwnerAmount: pqPayment?.pqAccountAddress
      ? (pqPair?.funding.amount ?? '0')
      : undefined,
    transferPayload,
  });

  useEffect(() => {
    const refreshNativeTokenInfo = () => {
      visitReceiveSelectorRef.current = true;
      void fetchNativeTokenInfo();
    };

    appEventBus.emit(
      EAppEventBusNames.SignatureConfirmContainerMounted,
      undefined,
    );
    appEventBus.on(
      EAppEventBusNames.RefreshNativeTokenInfo,
      refreshNativeTokenInfo,
    );
    return () => {
      updateSendFeeStatus({
        status: ESendFeeStatus.Idle,
        errMessage: '',
        discountPercent: 0,
      });
      appEventBus.off(
        EAppEventBusNames.RefreshNativeTokenInfo,
        refreshNativeTokenInfo,
      );
    };
  }, [fetchNativeTokenInfo, updateSendFeeStatus]);

  // Today's page asks for the backup in a dialog as it opens; the new one says it on the page instead (S5.2).
  useEffect(() => {
    if (sourceInfo && !isNewLayoutPage) {
      const walletId = accountUtils.getWalletIdFromAccountId({
        accountId,
      });
      void backgroundApiProxy.serviceAccount.checkIsWalletNotBackedUp({
        walletId,
      });
    }
  }, [sourceInfo, accountId, isNewLayoutPage]);

  // Pre-warm the device while the user reviews, so Sign can skip Initialize.
  // Fire-and-forget; the service no-ops for non-hardware wallets.
  useEffect(() => {
    if (!accountId) {
      return;
    }
    const walletId = accountUtils.getWalletIdFromAccountId({ accountId });
    void backgroundApiProxy.serviceHardware.preInitializeDeviceForSign({
      walletId,
    });
  }, [accountId]);

  const renderTxConfirmContent = useCallback(() => {
    const delegation = unsignedTxs[0]?.revokeDelegation;
    if (delegation && errorKey) {
      return (
        <YStack gap="$5">
          {delegation.riskReason ? (
            <Notice
              type="critical"
              title={intl.formatMessage({ id: ETranslations.global_risk })}
              description={delegation.riskReason}
            />
          ) : null}
          <Network
            component={{
              type: EParseTxComponentType.Network,
              networkId,
              label: intl.formatMessage({ id: ETranslations.network__network }),
            }}
          />
          <Address
            networkId={networkId}
            component={{
              type: EParseTxComponentType.Address,
              label: intl.formatMessage({
                id: ETranslations.approval__eip7702_current_delegate__title,
              }),
              address: delegation.delegateAddress,
              tags: [],
              isNavigable: true,
            }}
          />
          <Notice
            type="critical"
            title={intl.formatMessage({
              id: intl.messages[errorKey]
                ? errorKey
                : ETranslations.global_an_error_occurred_desc,
            })}
          />
        </YStack>
      );
    }
    if (!isNewLayoutPage && !decodedTxs?.length) {
      return <SignatureConfirmLoading />;
    }
    // The new page is one tree from its skeleton to the request it reads, so the fee's row is never set up twice.
    const isRead = !isNewLayoutPage || Boolean(pageModel);

    // The new page keeps 16 under its header (S1.1).
    const content = (
      <YStack gap="$5" pt={isNewLayoutPage ? '$4' : '$0'}>
        {unsignedTxs[0]?.revokeDelegation?.riskReason ? (
          <Notice
            type="critical"
            title={intl.formatMessage({ id: ETranslations.global_risk })}
            description={unsignedTxs[0].revokeDelegation.riskReason}
          />
        ) : null}
        {isRead ? (
          <TxConfirmAlert
            networkId={networkId}
            accountId={accountId}
            transferPayload={transferPayload}
            gasAccountScenario={gasAccountScenario}
            isNewLayout={isNewLayoutPage}
            isSignTimeCountedDown={!sourceInfo?.origin && !signOnly}
          />
        ) : null}
        {/* The new page carries the site in its header. */}
        {sourceInfo?.origin && !isNewLayoutPage ? (
          <DAppSiteMark
            sourceInfo={sourceInfo}
            origin={sourceInfo.origin}
            urlSecurityInfo={urlSecurityInfo}
            hideRiskStyle={shouldHideDAppSiteRiskStyle(urlSecurityInfo)}
          />
        ) : null}
        {isNewLayoutPage ? null : (
          <SecurityCheckCard
            model={securityCheckModel}
            onRetry={retryTransactionSecurityCheck}
          />
        )}
        {isWide && editedApproval ? (
          <ApprovalAmountPanel
            // The next request in a row starts with the panel closed.
            key={currentTxUuid}
            openerRef={approvalPanelOpenerRef}
            accountId={accountId}
            networkId={networkId}
            approval={editedApproval}
            swapNeed={swapApprovalNeed}
          />
        ) : null}
        {isNewLayoutPage ? (
          <WarnedAddressesProvider result={transactionSecurityInfo}>
            <SignatureConfirmPageBody
              model={shownModel}
              kind="transaction"
              accountId={accountId}
              networkId={networkId}
              approveInfo={unsignedTxs?.[0]?.approveInfo}
              isSendNativeTokenOnly={isSendNativeTokenOnly}
              nativeTokenTransferAmountToUpdate={
                nativeTokenTransferAmountToUpdate
              }
              onEditApproval={
                sourceInfo || swapApprovalNeed ? editApproval : undefined
              }
              renderNetworkNote={() => <TxCustomRpcNote />}
              renderFromNote={
                backupBlock.isNotBackedUp
                  ? () => <WalletBackupNote wallet={backupBlock.wallet} />
                  : undefined
              }
              fromSpendAddress={zcashSpendAddress}
              bridgeToNetworkId={bridgeToNetworkId}
              renderDetails={() => (
                <TxMoreRows
                  accountId={accountId}
                  networkId={networkId}
                  onOpenData={openData}
                />
              )}
              renderFee={() => (
                <>
                  {/* Tron: the energy and bandwidth the fee pays for, right above it. */}
                  <TxTronResourcesRow
                    accountId={accountId}
                    networkId={networkId}
                    unsignedTxs={unsignedTxs}
                  />
                  <TxFeeInfo
                    layout="row"
                    isPageLoading={!shownModel}
                    accountId={accountId}
                    networkId={networkId}
                    useFeeInTx={route.params.useFeeInTx}
                    feeInfoEditable={route.params.feeInfoEditable}
                    transferPayload={transferPayload}
                    gasAccountScenario={gasAccountScenario}
                    onOpenChoices={openFeeChoices}
                  />
                </>
              )}
              renderMev={() => (
                <TxMevProtectionRow provider={mevProtectionProvider} />
              )}
            />
          </WarnedAddressesProvider>
        ) : (
          <>
            {visibleSimulationComponents.length ? (
              <TransactionPreview
                key={securityCheckRequestKey}
                simulationComponents={visibleSimulationComponents}
              />
            ) : null}
            <TxConfirmDetails
              accountId={accountId}
              networkId={networkId}
              hideSimulation={shouldHideSimulationInDetails}
            />
          </>
        )}
        {isRead ? (
          <TxConfirmExtraInfo
            accountId={accountId}
            networkId={networkId}
            unsignedTxs={unsignedTxs}
            isRowLayout={isNewLayoutPage}
          />
        ) : null}
        {isRead ? <DeFiActionInfo unsignedTxs={unsignedTxs} /> : null}
        {isRead && swapInfo ? <SwapInfo data={swapInfo} /> : null}
        {isRead && stakingInfo ? <StakingInfo data={stakingInfo} /> : null}
        {/* The new page keeps the nonce and data under Show more. */}
        {isNewLayoutPage ? null : (
          <TxAdvancedSettings accountId={accountId} networkId={networkId} />
        )}
      </YStack>
    );
    // The new page: its data and the fee's choices open over the request, in the same sheet.
    return isNewLayoutPage ? (
      <>
        <SignGuardPush
          page={
            isQueueMode ? (
              <SignGuardNextRequest
                position={queueIndex}
                isReading={isNextRequestReading}
              >
                {content}
              </SignGuardNextRequest>
            ) : (
              content
            )
          }
          details={inPlaceDetails ?? findingDetails.page}
        />
        <ConfirmFooterRoom page={inPlacePage ?? 'request'} />
      </>
    ) : (
      content
    );
  }, [
    backupBlock.isNotBackedUp,
    backupBlock.wallet,
    zcashSpendAddress,
    bridgeToNetworkId,
    isQueueMode,
    queueIndex,
    inPlacePage,
    isNextRequestReading,
    isNewLayoutPage,
    route.params.useFeeInTx,
    route.params.feeInfoEditable,
    intl,
    decodedTxs,
    errorKey,
    networkId,
    accountId,
    transferPayload,
    gasAccountScenario,
    sourceInfo,
    signOnly,
    urlSecurityInfo,
    visibleSimulationComponents,
    securityCheckRequestKey,
    securityCheckModel,
    transactionSecurityInfo,
    retryTransactionSecurityCheck,
    shouldHideSimulationInDetails,
    unsignedTxs,
    swapInfo,
    stakingInfo,
    pageModel,
    shownModel,
    isSendNativeTokenOnly,
    nativeTokenTransferAmountToUpdate,
    inPlaceDetails,
    findingDetails.page,
    openData,
    openFeeChoices,
    mevProtectionProvider,
    swapApprovalNeed,
    editApproval,
    editedApproval,
    isWide,
    currentTxUuid,
  ]);

  const renderTxQueueController = useCallback(() => {
    // The new page goes one way only: its count sits under the title and Skip in the header (T1.7).
    if (!isQueueMode || isNewLayoutPage) {
      return null;
    }
    return <TaskQueueController taskQueue={unsignedTxQueue} />;
  }, [isNewLayoutPage, isQueueMode, unsignedTxQueue]);

  // Skip keeps this request and brings the next, as today's Cancel does (T1.7); ✕ stops the rest, and the last one has
  // no next to bring.
  const skipQueueRequest = useCallback(() => {
    if (!unsignedTxQueue || unsignedTxQueue.size <= 1) {
      return;
    }
    unsignedTxQueue.removeCurrent();
    if (unsignedTxQueue.current) {
      // The next request is unread from the same render, so the button can't send it before it is read.
      updateDecodedTxsInit(false);
      updateUnsignedTxs([unsignedTxQueue.current]);
    }
  }, [unsignedTxQueue, updateDecodedTxsInit, updateUnsignedTxs]);
  const isQueueSkipShown =
    isNewLayoutPage &&
    Boolean(isQueueMode && unsignedTxQueue && unsignedTxQueue.size > 1) &&
    !inPlacePage;
  const renderQueueSkip = useCallback(
    () => (
      <Button
        testID={SignatureConfirmTestIDs.TaskQueueSkipButton}
        variant="tertiary"
        size="medium"
        // About 34 pt tall: a 44 pt target.
        hitSlop={{ top: 5, bottom: 5, left: 4, right: 4 }}
        // The request on screen is read before it can be kept, and stays while it is sent.
        disabled={isSubmitting || isNextRequestReading}
        onPress={skipQueueRequest}
      >
        {intl.formatMessage({ id: ETranslations.global_skip })}
      </Button>
    ),
    [intl, isNextRequestReading, isSubmitting, skipQueueRequest],
  );

  const shouldRenderHeaderRight = Boolean(mevProtectionProvider);

  const renderHeaderRight = useCallback(() => {
    if (!shouldRenderHeaderRight) {
      return null;
    }

    return (
      <TxConfirmHeaderRight
        decodedTxs={decodedTxs}
        unsignedTxs={unsignedTxs}
        effectiveFeePayer={effectiveFeePayer}
        txFeeInfoInit={txFeeInfoInit}
      />
    );
  }, [
    decodedTxs,
    unsignedTxs,
    effectiveFeePayer,
    txFeeInfoInit,
    shouldRenderHeaderRight,
  ]);

  // The data page's copy sits in the header, across from its ‹, as a message's does.
  const { copyText } = useClipboard();
  const renderDataCopy = useCallback(
    () => (
      <HeaderIconButton
        testID={SignatureConfirmTestIDs.DataViewerCopy}
        aria-label={intl.formatMessage({ id: ETranslations.global_copy })}
        icon="Copy3Outline"
        disabled={!shownTxData}
        onPress={() => {
          if (shownTxData) {
            copyText(shownTxData);
          }
        }}
      />
    ),
    [copyText, intl, shownTxData],
  );

  // The new page's header holds the site; MEV protection is a row there (T2.5), and one by one puts Skip there.
  let headerRight: typeof renderHeaderRight | undefined;
  if (isDataCopyShown) {
    headerRight = renderDataCopy;
  } else if (isQueueSkipShown) {
    headerRight = renderQueueSkip;
  } else if (shouldRenderHeaderRight && !isNewLayoutPage) {
    headerRight = renderHeaderRight;
  }

  // A request that couldn't be read never gets a model: its header says what it is instead of loading forever.
  const isHeaderLoading =
    isNewLayoutPage && !shownModel && !isNextRequestReading && !errorKey;
  const confirmSheetScrollProps = useConfirmSheetScrollProps({
    isHeaderLoading,
  });
  useConfirmSheetHardwareCap(accountId);

  return (
    <ConfirmModalSizeProvider value={confirmModal.contextValue}>
      <ConfirmFooterProvider isEnabled={isNewLayoutPage}>
        <SignGuardFindingsProvider value={findingDetails.renderLines}>
          <Page
            scrollEnabled
            scrollProps={confirmSheetScrollProps}
            // iOS lifts the whole sheet above the keyboard; the page scrolling too would push a field out of view.
            scrollFollowsKeyboard={!confirmSheetScrollProps}
            onClose={handleOnClose}
            safeAreaEnabled
            testID={SignatureConfirmTestIDs.TxConfirmPage}
          >
            <Page.Header
              title={
                transactionStep && pageTitle && !isNewLayoutPage
                  ? `${pageTitle} · ${intl.formatMessage(
                      { id: ETranslations.defi_lending_step_of_total },
                      transactionStep,
                    )}`
                  : pageTitle
              }
              headerRight={headerRight}
              unstable_headerRightItems={undefined}
              {...(isHeaderLoading
                ? SIGNATURE_CONFIRM_LOADING_HEADER
                : inPlaceHeaderProps)}
              {...confirmModal.headerProps}
            />
            <Page.Body testID={SignatureConfirmTestIDs.TxConfirmBody} px="$5">
              {pqPair ? (
                <Notice
                  mb="$3"
                  type="warning"
                  title={
                    intl.locale.startsWith('zh')
                      ? 'Sepolia · 充值和付款'
                      : 'Sepolia · Fund and pay'
                  }
                  description={
                    intl.locale.startsWith('zh')
                      ? `1. 充值 ${pqPair.funding.amount} ETH 至 PQ 账户 ${pqPair.funding.to}\n2. 从 PQ 账户支付 ${pqPair.payment.amount} ETH 至 ${pqPair.payment.to}\n请在 Pro 2 上确认 3 次。充值到账后自动请求付款签名。若取消付款或付款失败，充值的 ETH 会留在 PQ 账户。`
                      : `1. Fund your PQ account ${pqPair.funding.to} with ${pqPair.funding.amount} ETH.\n2. Pay ${pqPair.payment.amount} ETH from that account to ${pqPair.payment.to}.\nReview 3 signatures on Pro 2. Payment starts after funding confirms. If payment fails or you cancel, the ETH stays in your PQ account.`
                  }
                />
              ) : null}
              {!pqPair && pqPayment?.pqAccountAddress ? (
                <Notice
                  mb="$3"
                  type="info"
                  title="Sepolia · Pro 2 PQ"
                  description={
                    intl.locale.startsWith('zh')
                      ? `从 PQ 账户 ${pqPayment.pqAccountAddress} 付款。请通过 USB 连接 Pro 2 并确认两次签名。`
                      : `Your PQ account sends the payment. Review both signatures on your Pro 2 over USB. Contract ${pqPayment.pqAccountAddress}`
                  }
                />
              ) : null}
              {renderTxQueueController()}
              {renderTxConfirmContent()}
            </Page.Body>
            <TxConfirmActions
              {...route.params}
              decodeFailed={Boolean(errorKey)}
              accountId={accountId}
              networkId={networkId}
              isWalletNotBackedUp={backupBlock.isNotBackedUp}
              securityCheckConfirmation={securityCheckModel.confirmation}
              securityCheckAcknowledgementKey={
                securityCheckModel.acknowledgementKey
              }
              isNewLayout={isNewLayoutPage}
              inPlacePage={inPlacePage}
              approvalCustomSave={approvalCustomSave}
              signGuardVerdict={signGuardVerdict}
              signGuardRequestKey={securityCheckRequestKey}
            />
          </Page>
        </SignGuardFindingsProvider>
      </ConfirmFooterProvider>
    </ConfirmModalSizeProvider>
  );
}

// A page that opened before its request was built (S1.3, S1.1) waits for it here, and the built request fills the same
// page in: nothing on it is set up again. One that couldn't be built closes the page; a page left first lets the request
// know.
function useConfirmOpening(opening: ISignatureConfirmOpening | undefined) {
  const navigation = useAppNavigation();
  const navigationRef = useRef(navigation);
  navigationRef.current = navigation;
  const [initialOpening] = useState(opening);
  useEffect(() => {
    if (!initialOpening) {
      return undefined;
    }
    let isMounted = true;
    let isSettled = false;
    void initialOpening.request.then(
      (built) => {
        if (!isMounted) {
          return;
        }
        isSettled = true;
        if (built) {
          navigationRef.current.setParams({ ...built, opening: undefined });
        } else {
          navigationRef.current.pop();
        }
      },
      // A site's request that couldn't be prepared: the page stays until it is closed.
      () => {},
    );
    return () => {
      isMounted = false;
      if (!isSettled) {
        initialOpening.onLeave();
      }
      initialOpening.onClosed?.();
    };
  }, [initialOpening]);
}

const TxConfirmWithProvider = memo(() => {
  const route = useRoute<ITxConfirmRoute>();
  useConfirmOpening(route.params.opening);
  return (
    <TxConfirmState unsignedTxs={route.params.unsignedTxs}>
      <TxConfirm route={route} />
    </TxConfirmState>
  );
});
TxConfirmWithProvider.displayName = 'TxConfirmWithProvider';

export default TxConfirmWithProvider;
