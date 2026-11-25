import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useRoute } from '@react-navigation/core';
import BigNumber from 'bignumber.js';
import { find } from 'lodash';
import { useIntl } from 'react-intl';

import {
  Button,
  HeaderIconButton,
  Page,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import type { IDecodedTxExtraSol } from '@onekeyhq/core/src/chains/sol/types';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useCustomRpcAvailability } from '@onekeyhq/kit/src/hooks/useCustomRpcAvailability';
import useDappApproveAction from '@onekeyhq/kit/src/hooks/useDappApproveAction';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  useDecodedTxsInitAtom,
  useEffectiveFeePayerAtom,
  useNativeTokenTransferAmountToUpdateAtom,
  useSendTxStatusAtom,
  useSignatureConfirmActions,
  useTxFeeInfoInitAtom,
  useUnsignedTxsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import type { ITxFeeCustomSave } from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import {
  useDevSettingsPersistAtom,
  useInscriptionProtectionStateAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { POLLING_INTERVAL_FOR_NATIVE_TOKEN_INFO } from '@onekeyhq/shared/src/consts/walletConsts';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { dismissKeyboard } from '@onekeyhq/shared/src/keyboard';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  EModalSignatureConfirmRoutes,
  IModalSignatureConfirmParamList,
  ISignatureConfirmOpening,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { calculateTxExtraFee } from '@onekeyhq/shared/src/utils/feeUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EDAppModalPageStatus } from '@onekeyhq/shared/types/dappConnection';
import { ESendFeeStatus } from '@onekeyhq/shared/types/fee';
import { ESendPreCheckTimingEnum } from '@onekeyhq/shared/types/send';
import {
  EParseTxComponentType,
  type IDisplayComponentSimulation,
} from '@onekeyhq/shared/types/signatureConfirm';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';
import {
  EDecodedTxActionType,
  type IDecodedTx,
} from '@onekeyhq/shared/types/tx';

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
  TxNonceRow,
  useTxDataGroups,
  useTxNonceEditable,
} from '../../components/SignatureConfirmAdvanced';
import {
  TxConfirmAlert,
  TxCustomRpcNote,
  WalletBackupNote,
  useSiteRequestBackupBlock,
} from '../../components/SignatureConfirmAlert';
import { TxConfirmDetails } from '../../components/SignatureConfirmDetails';
import { TxConfirmExtraInfo } from '../../components/SignatureConfirmExtraInfo';
import { TxTronResourcesRow } from '../../components/SignatureConfirmExtraInfo/ExtraInfoTron';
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
import { getSignGuardAllowance } from '../../components/SignatureConfirmPage/signGuardFinding';
import {
  SignGuardNextRequest,
  SignGuardPush,
  useInPlacePageWithHeaderButton,
} from '../../components/SignatureConfirmPage/SignGuardPush';
import { useSignGuardCheckLimit } from '../../components/SignatureConfirmPage/signGuardTiming';
import { useSignGuardDetails } from '../../components/SignatureConfirmPage/useSignGuardDetails';
import { SignatureConfirmProviderMirror } from '../../components/SignatureConfirmProvider/SignatureConfirmProviderMirror';
import StakingInfo from '../../components/StakingInfo';
import SwapInfo from '../../components/SwapInfo';
import TaskQueueController from '../../components/TaskQueueController/TaskQueueController';
import TxFeeInfo from '../../components/TxFee';
import { TxFeeChoices, TxFeeCustom } from '../../components/TxFee/TxFeeChoices';
import { usePreCheckTokenBalance } from '../../hooks/usePreCheckTokenBalance';
import { useTransactionSecurityCheck } from '../../hooks/useTransactionSecurityCheck';
import {
  buildSignatureConfirmPageModel,
  buildWalletSendPreviewModel,
  getAddressRiskEvidence,
  getWalletSendPreview,
  keepWalletSendTokenImage,
} from '../../pageModel/signatureConfirmPageModel';
import { SignatureConfirmTestIDs } from '../../testIDs';

import type { RouteProp } from '@react-navigation/core';

// A display the app built itself has no server type; its own decode says what the request does.
function getLocalParseType(decodedTx: IDecodedTx) {
  switch (decodedTx.actions?.[0]?.type) {
    case EDecodedTxActionType.ASSET_TRANSFER:
      return 'send';
    case EDecodedTxActionType.TOKEN_APPROVE:
      return 'approveToken';
    default:
      return undefined;
  }
}

function TxConfirm() {
  const route =
    useRoute<
      RouteProp<
        IModalSignatureConfirmParamList,
        EModalSignatureConfirmRoutes.TxConfirm
      >
    >();

  const intl = useIntl();

  const {
    transferPayload,
    sourceInfo,
    unsignedTxs,
    isQueueMode,
    unsignedTxQueue,
    gasAccountScenario,
    opening,
  } = route.params;

  const {
    updateDecodedTxs,
    updateUnsignedTxs,
    updateNativeTokenInfo,
    updatePreCheckTxStatus,
    updateSendFeeStatus,
    updateExtraFeeInfo,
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

  const { urlSecurityInfo, isRiskCheckPending, isRiskCheckFailed } =
    useRiskDetection({
      origin: sourceInfo?.origin ?? '',
      walletConnectVerifyContext: sourceInfo?.walletConnectVerifyContext,
      isWalletConnectRequest: sourceInfo?.isWalletConnectRequest,
    });

  const { result: decodedTxs, isLoading: isBuildingDecodedTxs } =
    usePromiseResult(
      async () => {
        updateDecodedTxs({
          isBuildingDecodedTxs: true,
        });

        if (!reactiveUnsignedTxs || reactiveUnsignedTxs.length === 0) {
          return [];
        }
        const r =
          await backgroundApiProxy.serviceSignatureConfirm.buildDecodedTxs({
            accountId,
            networkId,
            unsignedTxs: reactiveUnsignedTxs,
            transferPayload,
            sourceInfo,
          });

        let extraFeeNativeTotal = new BigNumber(0);
        for (const [index, decodedTx] of r.entries()) {
          const extraFeeNative = calculateTxExtraFee({
            decodedTx,
            solanaRent: reactiveUnsignedTxs[index]?.solanaRent,
          });
          extraFeeNativeTotal = extraFeeNativeTotal.plus(extraFeeNative);
        }

        updateExtraFeeInfo({ feeNative: extraFeeNativeTotal.toFixed() });

        updateDecodedTxs({
          decodedTxs: r,
          isBuildingDecodedTxs: false,
        });

        updateDecodedTxsInit(true);

        return r;
      },
      [
        updateDecodedTxs,
        reactiveUnsignedTxs,
        accountId,
        networkId,
        transferPayload,
        sourceInfo,
        updateExtraFeeInfo,
        updateDecodedTxsInit,
      ],
      {
        watchLoading: true,
      },
    );

  useEffect(() => {
    if (accountId && networkId && reactiveUnsignedTxs?.[0]?.uuid) {
      updateDecodedTxs({
        decodedTxs: [],
        isBuildingDecodedTxs: false,
      });
      updateDecodedTxsInit(false);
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
    updateDecodedTxs,
    updateDecodedTxsInit,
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
      updateNativeTokenInfo({
        isLoading: false,
        balance,
        logoURI: tokenResp?.[0]?.info.logoURI ?? '',
        info: tokenResp?.[0]?.info,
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
    if ((!decodedTxs || decodedTxs.length === 0) && !decodedTxsInit) {
      return '';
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
  }, [decodedTxs, intl, decodedTxsInit, stakingInfo]);

  const [devSettings] = useDevSettingsPersistAtom();
  const [nativeTokenTransferAmountToUpdate] =
    useNativeTokenTransferAmountToUpdateAtom();
  const [{ isSendNativeTokenOnly, isSubmitting }] = useSendTxStatusAtom();
  const isNewConfirmLayout = Boolean(
    devSettings.enabled && devSettings.settings?.newConfirmLayout,
  );
  // The new layout reads one request; several in a row keep today's list. It is known from the request before it is
  // read, so the page is new from its first frame, and from before the request is built on a page that opens at once.
  const isNewLayoutPage =
    isNewConfirmLayout &&
    (Boolean(opening) || unsignedTxs?.length === 1) &&
    (!decodedTxs?.length || decodedTxs.length === 1);
  // A site's request waits for the wallet's backup (S5.2).
  const backupBlock = useSiteRequestBackupBlock({
    accountId,
    isSiteRequest: isNewLayoutPage && Boolean(sourceInfo),
  });
  // One by one (T1.7): where the request on screen stands among those chosen, counted from the first. The next one shows
  // as the page's skeleton, under the same header, until it is read, so the one before never shows under its count.
  const currentTxUuid =
    reactiveUnsignedTxs?.[0]?.uuid ?? unsignedTxs?.[0]?.uuid;
  const [queueUuids] = useState(() =>
    unsignedTxQueue?.toArray().map((tx) => tx.uuid),
  );
  const queueIndex =
    isQueueMode && queueUuids && currentTxUuid
      ? queueUuids.indexOf(currentTxUuid)
      : -1;
  const [queueItem, setQueueItem] = useState<{
    uuid?: string;
    readBefore?: IDecodedTx[];
  }>({ uuid: currentTxUuid });
  if (isQueueMode && currentTxUuid !== queueItem.uuid) {
    setQueueItem({ uuid: currentTxUuid, readBefore: decodedTxs });
  }
  const isNextRequestReading = Boolean(
    queueItem.readBefore && decodedTxs === queueItem.readBefore,
  );
  const { canEditNonce: isNonceEditable, vaultSettings } = useTxNonceEditable({
    networkId,
  });
  const hasTxData = Boolean(vaultSettings?.canEditData);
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
  const { result: contractDisplayAddress } = usePromiseResult(async () => {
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
    return validation.isValid ? validation.displayAddress : undefined;
  }, [contractAddress, isNewLayoutPage, networkId]);
  const parsedPageModel = useMemo(() => {
    const decodedTx = decodedTxs?.[0];
    if (!isNewLayoutPage || !decodedTx) {
      return undefined;
    }
    const rent = (decodedTx.extraInfo as IDecodedTxExtraSol | null | undefined)
      ?.createTokenAccountFee;
    const model = buildSignatureConfirmPageModel({
      kind: 'transaction',
      display: decodedTx.txDisplay,
      accountRent: rent
        ? { amount: rent.amount, symbol: rent.symbol }
        : undefined,
      parseType: decodedTx.txParseType ?? getLocalParseType(decodedTx),
      isLocalParsed: decodedTx.isLocalParsed,
      networkId,
      accountAddress: decodedTx.signer,
      origin: sourceInfo?.origin,
      toAddress: contractDisplayAddress ?? decodedTx.to,
      isNonceEditable,
      hasTxData,
      isDeviceSigned:
        accountUtils.isHwAccount({ accountId }) ||
        accountUtils.isQrAccount({ accountId }),
    });
    return walletSendKnown
      ? keepWalletSendTokenImage(model, walletSendKnown.tokenInfo)
      : model;
  }, [
    accountId,
    contractDisplayAddress,
    decodedTxs,
    hasTxData,
    isNewLayoutPage,
    isNonceEditable,
    networkId,
    sourceInfo?.origin,
    walletSendKnown,
  ]);
  const pageModel = isNextRequestReading ? undefined : parsedPageModel;
  // The wallet's own send of a token shows what its form knew while the request is read (S1.3).
  const walletSendPreview = useMemo(() => {
    if (!isNewLayoutPage || pageModel || !walletSendKnown) {
      return undefined;
    }
    return buildWalletSendPreviewModel({ networkId, ...walletSendKnown });
  }, [isNewLayoutPage, networkId, pageModel, walletSendKnown]);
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

  const signGuardAllowance = useMemo(
    () => getSignGuardAllowance({ kind: 'transaction', pageModel }),
    [pageModel],
  );
  const securityCheckModel = useMemo(
    () =>
      buildSecurityCheckModel({
        kind: 'transaction',
        requestKey: transactionSecurityRequestKey,
        origin: sourceInfo?.origin,
        urlSecurityInfo,
        decodedTxs,
        isParserPending: !decodedTxsInit || isBuildingDecodedTxs,
        transactionSecurityInfo,
        isTransactionSecurityPending,
        isTransactionSecurityApplicable,
        isPrimeUser,
        isSiteCheckFailed: isRiskCheckFailed,
        hasAllowance: Boolean(signGuardAllowance),
        intl,
      }),
    [
      decodedTxs,
      decodedTxsInit,
      intl,
      isBuildingDecodedTxs,
      isPrimeUser,
      isRiskCheckFailed,
      isTransactionSecurityApplicable,
      isTransactionSecurityPending,
      signGuardAllowance,
      sourceInfo?.origin,
      transactionSecurityRequestKey,
      transactionSecurityInfo,
      urlSecurityInfo,
    ],
  );
  const isSignGuardPastLimit = useSignGuardCheckLimit({
    isChecking: Boolean(pageModel) && securityCheckModel.isPending,
    requestKey: securityCheckRequestKey,
  });
  // What the check left unchecked keeps a grey shield on the site line: still running past the limit, or failed.
  const isSiteCheckIncomplete =
    Boolean(pageModel) &&
    ((isSignGuardPastLimit && isRiskCheckPending) || isRiskCheckFailed);
  const siteState = getSignatureConfirmSiteState({
    urlSecurityInfo,
    isCheckIncomplete: isSiteCheckIncomplete,
  });
  const siteHost = getSignatureConfirmSiteHost({
    sourceInfo,
    origin: sourceInfo?.origin,
  });
  const queueCaption =
    queueUuids && queueIndex >= 0
      ? intl.formatMessage(
          { id: ETranslations.tx_confirm_queue_position__desc },
          { current: queueIndex + 1, total: queueUuids.length },
        )
      : undefined;
  const confirmModal = useConfirmModalSize(
    Boolean(devSettings.enabled && devSettings.settings?.newConfirmLayout),
  );
  const isWide = confirmModal.isWide;
  const renderRequestTitle = useCallback(
    (openDetails?: () => void) => (
      <SignatureConfirmHeaderTitle
        title={pageTitle ?? ''}
        host={siteHost}
        caption={queueCaption}
        siteState={siteState}
        isWide={isWide}
        onPressSite={openDetails}
      />
    ),
    [isWide, pageTitle, queueCaption, siteHost, siteState],
  );
  // The network fee's choices open in place of the request (T3.2); an unusually high fee opens them with the reason and
  // a hold to go ahead anyway (T3.10). Custom pushes its fields over the choices (T3.3); Save goes back to the request.
  const [feeChoicesMode, setFeeChoicesMode] = useState<'pick' | 'highFee'>();
  const [isFeeCustomOpen, setIsFeeCustomOpen] = useState(false);
  const openFeeChoices = useCallback(() => setFeeChoicesMode('pick'), []);
  const reviewHighFee = useCallback(() => setFeeChoicesMode('highFee'), []);
  const closeFeeChoices = useCallback(() => {
    setFeeChoicesMode(undefined);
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
  const approvalLine = pageModel?.hero.find((line) => line.kind === 'approval');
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
      const openPanel = approvalPanelOpenerRef.current;
      if (isWide && anchor && openPanel) {
        openPanel(anchor as HTMLElement);
        return;
      }
      openApprovalChoices();
    },
    [isWide, openApprovalChoices],
  );
  const isApprovalAmountShown = Boolean(
    isApprovalChoicesOpen && editedApproval,
  );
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
  // MEV protection's ⓘ opens what it is in place on a phone (T2.5); a wider screen floats it by the row.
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
      setFeeChoicesMode(undefined);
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
  } else if (feeChoicesMode) {
    pushedPage = isFeeCustomOpen
      ? { title: feeCustomTitle, onBack: closeFeeCustom, depth: 2 }
      : { title: feeChoicesTitle, onBack: closeFeeChoices };
    inPlacePage = isFeeCustomOpen ? 'feeCustom' : 'feeChoices';
  }
  const addressRisk = useMemo(
    () => getAddressRiskEvidence(shownModel),
    [shownModel],
  );
  const signGuardDetails = useSignGuardDetails({
    model: securityCheckModel,
    addressRisk,
    // From the wallet send's preview on, so the header is the same one before and after the request is read; the next
    // request in a row keeps it while it is read.
    isEnabled: Boolean(shownModel) || isNextRequestReading,
    isPastCheckLimit: isSignGuardPastLimit,
    allowance: signGuardAllowance,
    origin: sourceInfo?.origin,
    renderRequestTitle,
    pushedPage,
    requestKey: isQueueMode ? currentTxUuid : undefined,
    isWide,
  });
  const inPlaceDetails = useMemo(() => {
    if (signGuardDetails.details) {
      return signGuardDetails.details;
    }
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
    if (!feeChoicesMode) {
      return null;
    }
    const feeCustom = <TxFeeCustom onSaved={closeFeeChoices} />;
    return (
      <SignGuardPush
        page={
          <TxFeeChoices
            isHighFeeReview={feeChoicesMode === 'highFee'}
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
    feeChoicesMode,
    isApprovalAmountShown,
    isApprovalCustomOpen,
    isDataOpen,
    isFeeCustomOpen,
    networkId,
    openApprovalCustom,
    openFeeCustom,
    signGuardDetails.details,
    swapApprovalNeed,
    txDataGroup,
  ]);

  const handleOnClose = (extra?: { flag?: string }) => {
    if (extra?.flag !== EDAppModalPageStatus.Confirmed) {
      dappApprove.reject();
    }
  };

  usePreCheckTokenBalance({
    networkId,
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

  useEffect(() => {
    dismissKeyboard();
    updateUnsignedTxs(unsignedTxs);
  }, [unsignedTxs, updateUnsignedTxs]);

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
    if (
      !isNewLayoutPage &&
      (isBuildingDecodedTxs || !decodedTxs || decodedTxs.length === 0) &&
      !decodedTxsInit
    ) {
      return <SignatureConfirmLoading />;
    }
    // The new page is one tree from its skeleton to the request it reads, so the fee's row is never set up twice.
    const isRead = !isNewLayoutPage || Boolean(pageModel);

    // The new page keeps 16 under its header (S1.1).
    const content = (
      <YStack gap="$5" pt={isNewLayoutPage ? '$4' : '$0'}>
        {isRead ? (
          <TxConfirmAlert
            networkId={networkId}
            accountId={accountId}
            transferPayload={transferPayload}
            gasAccountScenario={gasAccountScenario}
            isNewLayout={isNewLayoutPage}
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
            renderDetails={() => (
              <TxMoreRows
                accountId={accountId}
                networkId={networkId}
                onOpenData={openData}
              />
            )}
            renderNonce={() => (
              <TxNonceRow accountId={accountId} networkId={networkId} />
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
                {/* MEV protection is how the fee's transaction is sent, so it sits under the fee (T2.5). */}
                <TxMevProtectionRow provider={mevProtectionProvider} />
              </>
            )}
          />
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
    // The new page: SignGuard's details push in over the request, in the same sheet.
    return isNewLayoutPage ? (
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
        details={inPlaceDetails}
      />
    ) : (
      content
    );
  }, [
    backupBlock.isNotBackedUp,
    backupBlock.wallet,
    isQueueMode,
    queueIndex,
    isNextRequestReading,
    isNewLayoutPage,
    route.params.useFeeInTx,
    route.params.feeInfoEditable,
    isBuildingDecodedTxs,
    decodedTxs,
    networkId,
    accountId,
    transferPayload,
    gasAccountScenario,
    sourceInfo,
    urlSecurityInfo,
    visibleSimulationComponents,
    securityCheckRequestKey,
    securityCheckModel,
    retryTransactionSecurityCheck,
    shouldHideSimulationInDetails,
    unsignedTxs,
    swapInfo,
    stakingInfo,
    decodedTxsInit,
    pageModel,
    shownModel,
    isSendNativeTokenOnly,
    nativeTokenTransferAmountToUpdate,
    inPlaceDetails,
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
    !inPlacePage &&
    !signGuardDetails.isDetailsOpen;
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
  const isDataCopyInHeader = isDataCopyShown && !signGuardDetails.isDetailsOpen;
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

  // The new page's header holds SignGuard's shield; MEV protection is a row there (T2.5), and one by one puts Skip there.
  let headerRight: typeof renderHeaderRight | undefined;
  if (isDataCopyInHeader) {
    headerRight = renderDataCopy;
  } else if (isQueueSkipShown) {
    headerRight = renderQueueSkip;
  } else if (shouldRenderHeaderRight && !isNewLayoutPage) {
    headerRight = renderHeaderRight;
  }

  const confirmSheetScrollProps = useConfirmSheetScrollProps();
  useConfirmSheetHardwareCap(accountId);

  return (
    <ConfirmModalSizeProvider value={confirmModal.contextValue}>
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
          title={pageTitle}
          headerRight={headerRight}
          unstable_headerRightItems={undefined}
          {...(isNewLayoutPage && !shownModel && !isNextRequestReading
            ? SIGNATURE_CONFIRM_LOADING_HEADER
            : signGuardDetails.headerProps)}
          {...confirmModal.headerProps}
        />
        <Page.Body testID={SignatureConfirmTestIDs.TxConfirmBody} px="$5">
          {renderTxQueueController()}
          {renderTxConfirmContent()}
        </Page.Body>
        <TxConfirmActions
          {...route.params}
          accountId={accountId}
          networkId={networkId}
          isWalletNotBackedUp={backupBlock.isNotBackedUp}
          securityCheckConfirmation={securityCheckModel.confirmation}
          securityCheckAcknowledgementKey={
            securityCheckModel.acknowledgementKey
          }
          isSecurityCheckNothingFound={securityCheckModel.isNothingFound}
          isNewLayout={isNewLayoutPage}
          inPlacePage={signGuardDetails.isDetailsOpen ? undefined : inPlacePage}
          approvalCustomSave={approvalCustomSave}
          isHighFeeReview={feeChoicesMode === 'highFee'}
          onReviewHighFee={reviewHighFee}
          signGuard={signGuardDetails.footer}
          securityCheckRiskKey={securityCheckModel.riskKey}
          isSignGuardPastLimit={isSignGuardPastLimit}
        />
      </Page>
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
    };
  }, [initialOpening]);
}

function TxConfirmRoute() {
  const route =
    useRoute<
      RouteProp<
        IModalSignatureConfirmParamList,
        EModalSignatureConfirmRoutes.TxConfirm
      >
    >();
  useConfirmOpening(route.params.opening);
  return <TxConfirm />;
}

const TxConfirmWithProvider = memo(() => (
  <SignatureConfirmProviderMirror>
    <TxConfirmRoute />
  </SignatureConfirmProviderMirror>
));
TxConfirmWithProvider.displayName = 'TxConfirmWithProvider';

export default TxConfirmWithProvider;
