/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import {
  type ReactNode,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useRoute } from '@react-navigation/core';
import BigNumber from 'bignumber.js';
import { isNil } from 'lodash';
import { useIntl } from 'react-intl';

import type { IPageNavigationProp } from '@onekeyhq/components';
import {
  Button,
  Form,
  Icon,
  Notice,
  Page,
  ScrollView,
  SizableText,
  Skeleton,
  TextArea,
  Toast,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import {
  type IFormMode,
  type IReValidateMode,
  useForm,
} from '@onekeyhq/components/src/hooks/useForm';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import {
  AddressInputField,
  type IAddressInputValue,
} from '@onekeyhq/kit/src/components/AddressInput';
import { renderAddressSecurityHeaderRightButton } from '@onekeyhq/kit/src/components/AddressInput/AddressSecurityHeaderRightButton';
import { confirmCexDepositIfUnsupported } from '@onekeyhq/kit/src/components/AddressInput/confirmCexDepositIfUnsupported';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { useOneKeyAuth } from '@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { useAccountData } from '@onekeyhq/kit/src/hooks/useAccountData';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { useValidateMemoField } from '@onekeyhq/kit/src/hooks/useValidateMemoField';
import { isAddressOwnedByDeactivatedBotWallet } from '@onekeyhq/kit/src/utils/botWalletAccountUtils';
import { SendTestIDs } from '@onekeyhq/kit/src/views/Send/testIDs';
import type {
  IChainValue,
  IQRCodeHandlerParseResult,
} from '@onekeyhq/kit-bg/src/services/ServiceScanQRCode/utils/parseQRCode/type';
import {
  useInscriptionProtectionStateAtom,
  usePqDemoSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { ITransferInfo } from '@onekeyhq/kit-bg/src/vaults/types';
import { IMPL_EVM, IMPL_ZCASH } from '@onekeyhq/shared/src/engine/engineConsts';
import {
  OneKeyInternalError,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import type { IOneKeyErrorI18nInfo } from '@onekeyhq/shared/src/errors/types/errorTypes';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  IModalSendParamList,
  IModalSignatureConfirmParamList,
} from '@onekeyhq/shared/src/routes';
import {
  EModalRoutes,
  EModalSendRoutes,
  EModalSignatureConfirmRoutes,
} from '@onekeyhq/shared/src/routes';
import { EModalAddressRiskCheckRoutes } from '@onekeyhq/shared/src/routes/addressRiskCheck';
import { EPrimeFeatures } from '@onekeyhq/shared/src/routes/prime';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import {
  getBadgeQueryTokenAddress,
  getCexDepositWarningFacts,
} from '@onekeyhq/shared/src/utils/cexDepositSupportUtils';
import hexUtils from '@onekeyhq/shared/src/utils/hexUtils';
import {
  getUnsupportedMemoAddressMessageKey,
  isMemoSupportedForAddress,
} from '@onekeyhq/shared/src/utils/memoAddressPolicyUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { IZcashMemoEncoding } from '@onekeyhq/shared/src/utils/zcashMemo';
import { encodeZcashMemo } from '@onekeyhq/shared/src/utils/zcashMemo';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import { EInputAddressChangeType } from '@onekeyhq/shared/types/address';
import type { IAccountNFT } from '@onekeyhq/shared/types/nft';
import { EQRCodeHandlerType } from '@onekeyhq/shared/types/qrCode';
import type { IToken, ITokenFiat } from '@onekeyhq/shared/types/token';

import { HomeTokenListProviderMirror } from '../../../Home/components/HomeTokenListProvider/HomeTokenListProviderMirror';
import {
  isPrimeFreeTrialTravelMode,
  usePrimeFeatureAccess,
} from '../../../Prime/hooks/usePrimeFeatureAccess';
import { getAccountIdOnNetwork } from '../../../ScanQrCode/utils/getAccountIdOnNetwork';
import { parseOnChainAmount } from '../../../ScanQrCode/utils/parseOnChainAmount';
import { validateStarknetPrivacyRecipient } from '../../../StarknetPrivacy/utils/starknetPrivacySend';
import { BinanceDepositEntry } from '../../components/BinanceDeposit/BinanceDepositEntry';
import { BinanceDepositRecipientCard } from '../../components/BinanceDeposit/BinanceDepositRecipientCard';
import { useBinanceDepositRecipient } from '../../components/BinanceDeposit/useBinanceDepositRecipient';
import { SendConfirmProviderMirror } from '../../components/SendConfirmProvider/SendConfirmProviderMirror';

import { looksLikeListedAddress } from './recipientListAddressUtils';
import RecipientQuickSelect from './RecipientQuickSelect';
import {
  getSendAddressRiskCheckButtonState,
  normalizeOptionalRecipientText,
  shouldReviewQuickSelectRecipient,
  shouldSkipAmountInputForNFT,
  shouldSkipResolvedRecipientUpdate,
} from './recipientSelectionUtils';
import { useWebDappRecipientOptions } from './useWebDappRecipientOptions';

import type { IRecipientQuickSelectTab } from './recipientQuickSelectTabUtils';
import type { RouteProp } from '@react-navigation/core';
import type { TextInputInstance, ViewInstance } from 'react-native';

type IFocusVisibilityRequest = (
  field: Pick<ViewInstance, 'measureInWindow'> | null,
) => void;

function getFocusedInputMeasurement(
  target: unknown,
): Pick<ViewInstance, 'measureInWindow'> | null {
  if (!target || typeof target !== 'object') {
    return null;
  }
  if (
    'measureInWindow' in target &&
    typeof target.measureInWindow === 'function'
  ) {
    return target as Pick<ViewInstance, 'measureInWindow'>;
  }
  if (
    'getBoundingClientRect' in target &&
    typeof target.getBoundingClientRect === 'function'
  ) {
    const element = target as HTMLElement;
    return {
      measureInWindow: (callback) => {
        const rect = element.getBoundingClientRect();
        callback(rect.left, rect.top, rect.width, rect.height);
      },
    };
  }
  return null;
}

interface IFormValues {
  accountId: string;
  networkId: string;
  to: IAddressInputValue;
  amount: string;
  nftAmount: string;
  memo: string;
  memoEncoding: IZcashMemoEncoding;
  paymentId: string;
  note: string;
  txMessage: string;
}

type IQuickSelectRecipient = {
  address: string;
  memo?: string;
  note?: string;
  quickSelectTab?: 'recent' | 'account' | 'addressBook';
  isSearchMode?: boolean;
  searchKeyLength?: number;
  matchCount?: number;
};

type ISendInputFlowParamList = IModalSendParamList &
  IModalSignatureConfirmParamList;
type ISendDataInputRouteName =
  | EModalSendRoutes.SendDataInput
  | EModalSignatureConfirmRoutes.TxDataInput;
type ISendAmountInputParams =
  IModalSignatureConfirmParamList[EModalSignatureConfirmRoutes.TxAmountInput];
const addressRiskCheckInteractionProps = {
  hoverStyle: { bg: '$transparent', opacity: 0.7 },
  pressStyle: { bg: '$transparent', opacity: 0.5 },
} as const;

function SendDataInputContainer() {
  const intl = useIntl();
  const media = useMedia();
  // Every text field on the page takes the large size on phones.
  const fieldSize = media.gtMd ? 'medium' : 'large';
  const [inscriptionProtectionState] = useInscriptionProtectionStateAtom();

  const navigation =
    useAppNavigation<IPageNavigationProp<ISendInputFlowParamList>>();

  const addressInputChangeType = useRef(EInputAddressChangeType.Manual);
  const memoInputRef = useRef<TextInputInstance>(null);
  const paymentIdInputRef = useRef<TextInputInstance>(null);
  const noteInputRef = useRef<TextInputInstance>(null);
  const isNavigatingRef = useRef(false);
  const addressRiskContinuePendingRef = useRef(false);
  const navigateToAmountInputRef = useRef<(() => Promise<void>) | undefined>(
    undefined,
  );
  const route =
    useRoute<RouteProp<ISendInputFlowParamList, ISendDataInputRouteName>>();
  const amountInputRouteName =
    route.name === EModalSendRoutes.SendDataInput
      ? EModalSendRoutes.SendAmountInput
      : EModalSignatureConfirmRoutes.TxAmountInput;

  const { serviceNFT, serviceToken } = backgroundApiProxy;

  const {
    networkId,
    accountId,
    isNFT,
    token,
    nfts,
    address,
    amount: sendAmount = '',
    onSuccess,
    onFail,
    onCancel,
    isAllNetworks,
    localWalletSourcePool,
    starknetPrivacyKind,
  } = route.params;
  const nft = nfts?.[0];
  const [tokenInfo, setTokenInfo] = useState(token);

  const [currentAccount, setCurrentAccount] = useState({
    accountId,
    networkId,
  });
  const binanceDeposit = useBinanceDepositRecipient({
    accountId: currentAccount.accountId,
    networkId: currentAccount.networkId,
    token: tokenInfo,
    isNFT,
  });
  const binanceDepositSnapshot = binanceDeposit.snapshot;
  const binanceDestination =
    binanceDepositSnapshot?.phase === 'authorized'
      ? binanceDepositSnapshot.destination
      : undefined;
  const addressRiskContextRef = useRef<{
    networkId: string;
    address?: string;
  }>({ networkId });
  // A risk check granted after the send page closed must not push its
  // result over the page the user went to.
  const isUnmountedRef = useRef(false);
  useEffect(() => {
    isUnmountedRef.current = false;
    return () => {
      isUnmountedRef.current = true;
    };
  }, []);

  const { hiddenTabs: recipientHiddenTabs, keylessWalletsOnly } =
    useWebDappRecipientOptions();
  const { isPrimeActive, isPrimeSubscriptionActive } = useOneKeyAuth();
  const { getCachedAccess, ensureFeatureAccess } = usePrimeFeatureAccess();

  const { result: addressRiskSupport } = usePromiseResult(
    async () => {
      const requestedNetworkId = currentAccount.networkId;
      const supported = platformEnv.isWebDappMode
        ? false
        : await backgroundApiProxy.serviceAddressRiskCheck.apiIsNetworkSupported(
            { networkId: requestedNetworkId },
          );
      return { networkId: requestedNetworkId, supported };
    },
    [currentAccount.networkId],
    { initResult: { networkId: '', supported: false } },
  );
  const [quickSelectActiveTab, setQuickSelectActiveTab] =
    useState<IRecipientQuickSelectTab>('recent');
  const [hasQuickSelectMatches, setHasQuickSelectMatches] = useState(false);
  const [quickSelectAddresses, setQuickSelectAddresses] = useState<string[]>(
    [],
  );
  const isQuickSelectLookalike = useCallback(
    (candidate: string) =>
      looksLikeListedAddress(quickSelectAddresses, candidate),
    [quickSelectAddresses],
  );
  const [scannedAmount, setScannedAmount] = useState('');
  // Skip-amount paths (ERC-721, fixed Lightning invoice) build the unsigned
  // tx inside this handler, which can take seconds on mobile — the Next
  // button needs a visible loading state during that wait.
  const [isSubmitting, setIsSubmitting] = useState(false);

  const pushAmountInput = useCallback(
    (params: ISendAmountInputParams) => {
      if (amountInputRouteName === EModalSendRoutes.SendAmountInput) {
        navigation.push(EModalSendRoutes.SendAmountInput, params);
        return;
      }
      navigation.push(EModalSignatureConfirmRoutes.TxAmountInput, params);
    },
    [amountInputRouteName, navigation],
  );

  const {
    account,
    network,
    vaultSettings,
    deriveType: senderDeriveType,
  } = useAccountData({
    accountId: currentAccount.accountId,
    networkId: currentAccount.networkId,
  });
  const badgeQueryTokenAddress = getBadgeQueryTokenAddress({
    isNFT,
    isNative: tokenInfo?.isNative,
    tokenAddress: tokenInfo?.address,
    nativeTokenAddress:
      vaultSettings?.networkInfo[currentAccount.networkId]
        ?.nativeTokenAddress ??
      vaultSettings?.networkInfo.default.nativeTokenAddress,
  });
  const signatureConfirm = useSignatureConfirm({
    accountId: currentAccount.accountId,
    networkId: currentAccount.networkId,
  });
  const [pqDemoSettings] = usePqDemoSettingsPersistAtom();
  const isPQDemoActiveOnNetwork = Boolean(
    pqDemoSettings?.enabled && network?.impl === IMPL_EVM,
  );

  useEffect(() => {
    void backgroundApiProxy.serviceHardware.getPqDemoSettings?.();
  }, []);

  // Prefetch the private-send support flag while the user is still picking a
  // recipient, so the Regular/Private switch on the amount page can render
  // without a visible delay. Fire-and-forget: the result lands in the
  // ServiceSwap memo cache and the amount page issues the same (deduped)
  // call; failures are silent because the amount page retries on its own.
  useEffect(() => {
    if (
      starknetPrivacyKind ||
      isNFT ||
      !tokenInfo ||
      !account?.address ||
      networkUtils.isLightningNetworkByNetworkId(currentAccount.networkId)
    ) {
      return;
    }
    void backgroundApiProxy.serviceSwap
      .checkTokenPrivateSendSupported({
        networkId: currentAccount.networkId,
        contractAddress: tokenInfo.address,
        accountAddress: account.address,
        accountId: currentAccount.accountId,
      })
      .catch(() => {});
  }, [
    account?.address,
    currentAccount.accountId,
    currentAccount.networkId,
    isNFT,
    starknetPrivacyKind,
    tokenInfo,
  ]);

  const [
    displayMemoForm,
    displayPaymentIdForm,
    memoMaxLength,
    numericOnlyMemo,
    displayNoteForm,
    noteMaxLength,
  ] = useMemo(() => {
    return [
      vaultSettings?.withMemo,
      vaultSettings?.withPaymentId,
      vaultSettings?.memoMaxLength,
      vaultSettings?.numericOnlyMemo,
      vaultSettings?.withNote,
      vaultSettings?.noteMaxLength,
    ];
  }, [vaultSettings]);

  // Algo uses Note instead of Memo; history memos should map to the note field
  const isNoteOnlyChain = displayNoteForm && !displayMemoForm;
  const isZcashMemo = network?.impl === IMPL_ZCASH;
  const [showZcashMemoAdvanced, setShowZcashMemoAdvanced] = useState(false);

  const { result: [tokenDetails] = [] } = usePromiseResult(
    async () => {
      if (!account?.id || !network?.id) return;
      if (!token && !nft) {
        throw new OneKeyInternalError('token and nft info are both missing.');
      }

      let nftResp: IAccountNFT[] | undefined;
      let tokenResp:
        | ({
            info: IToken;
          } & ITokenFiat)[]
        | undefined;

      if (isNFT && nft) {
        nftResp = await serviceNFT.fetchNFTDetails({
          accountId: account.id,
          networkId: network.id,
          nfts: [
            {
              collectionAddress: nft.collectionAddress,
              itemId: nft.itemId,
            },
          ],
        });
      } else if (!isNFT && tokenInfo) {
        const withCheckInscription =
          await backgroundApiProxy.serviceSetting.getEffectiveInscriptionProtection(
            {
              networkId: network.id,
              accountId: account.id,
            },
          );
        tokenResp = await serviceToken.fetchTokensDetails({
          networkId: network.id,
          accountId: account.id,
          contractList: [tokenInfo.address],
          withFrozenBalance: true,
          withCheckInscription,
        });
      }

      const frozenBalanceSettings =
        await backgroundApiProxy.serviceSend.getFrozenBalanceSetting({
          networkId: network.id,
          tokenDetails: tokenResp?.[0],
        });

      return [tokenResp?.[0], nftResp?.[0], frozenBalanceSettings];
    },
    // The policy state is an intentional invalidation signal; bg computes the final value.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [
      account,
      isNFT,
      network,
      nft,
      serviceNFT,
      serviceToken,
      token,
      tokenInfo,
      inscriptionProtectionState.localEnabled,
      inscriptionProtectionState.serverEnabled,
    ],
    { watchLoading: true, alwaysSetState: true },
  );

  if (tokenDetails && isNil(tokenDetails?.balanceParsed)) {
    tokenDetails.balanceParsed = new BigNumber(tokenDetails.balance)
      .shiftedBy(tokenDetails.info.decimals * -1)
      .toFixed();
  }
  const formOptions = useMemo(
    () => ({
      defaultValues: {
        accountId,
        networkId,
        to: { raw: address } as IAddressInputValue,
        amount: sendAmount,
        nftAmount: sendAmount || '1',
        memo: '',
        memoEncoding: 'utf8' as IZcashMemoEncoding,
        paymentId: '',
        note: '',
        txMessage: '',
      },
      mode: 'onChange' as IFormMode,
      reValidateMode: 'onBlur' as IReValidateMode,
    }),
    [accountId, address, networkId, sendAmount],
  );

  const form = useForm<IFormValues>(formOptions);

  const memoValue = form.watch('memo') as string | undefined;
  const memoEncoding = form.watch('memoEncoding');
  const noteValue = form.watch('note') as string | undefined;
  const paymentIdValue = form.watch('paymentId') as string | undefined;
  // Don't include isValidating — async memo validation (XRP vault) would
  // otherwise make the Next button flicker on every keystroke (OK-52883).
  // handleNavigateToAmountInput awaits form.trigger() as the final guard, so
  // it's safe to keep the button enabled while async validation is pending.
  const isNextDisabled = Boolean(
    form.formState.errors.memo ||
    form.formState.errors.paymentId ||
    form.formState.errors.note,
  );

  const toValue = form.watch('to') as IAddressInputValue | undefined;
  const toPending = toValue?.pending;
  const toResolved = toValue?.resolved;
  const recipientAccountRef = useRef(currentAccount);
  recipientAccountRef.current = currentAccount;
  const toAddressRaw = toValue?.raw;
  const hasMemoAddressPolicy = Boolean(vaultSettings?.memoAddressPolicy);
  const memoSupportedForAddress = isMemoSupportedForAddress({
    vaultSettings,
    address: toResolved,
  });
  const shouldShowMemoForm = Boolean(
    displayMemoForm && memoSupportedForAddress,
  );
  useEffect(() => {
    if (hasMemoAddressPolicy && !toPending && !memoSupportedForAddress) {
      if (form.getValues('memo')) {
        form.setValue('memo', '', { shouldValidate: true });
      }
      if (form.formState.errors.memo) {
        form.clearErrors('memo');
      }
      if (isZcashMemo) {
        form.setValue('memoEncoding', 'utf8');
        setShowZcashMemoAdvanced(false);
      }
      return;
    }
    if (isZcashMemo && memoSupportedForAddress) {
      void form.trigger('memo');
    }
  }, [
    form,
    hasMemoAddressPolicy,
    isZcashMemo,
    memoEncoding,
    memoSupportedForAddress,
    toPending,
  ]);
  const toSimilarAddress = toValue?.similarAddress;
  // Only drives the Prime badge; free-trial access is checked on press.
  const isPrimeUser = Boolean(isPrimeSubscriptionActive);
  const addressRiskCheckAccessStatus = getCachedAccess(
    EPrimeFeatures.AddressRiskCheck,
  ).status;
  // A logged-in free user with no uses left also presses to check (the press
  // shows the exhausted feedback), and a logged-out user logs in on the press
  // and is checked right after, so the button waits for an address as well.
  const canRunAddressRiskCheck =
    isPrimeUser ||
    (!isPrimeFreeTrialTravelMode() &&
      (addressRiskCheckAccessStatus === 'available' ||
        addressRiskCheckAccessStatus === 'exhausted' ||
        addressRiskCheckAccessStatus === 'loginRequired'));
  addressRiskContextRef.current = {
    networkId: currentAccount.networkId,
    address: toResolved,
  };
  const addressRiskCheckButtonState = platformEnv.isWebDappMode
    ? 'hidden'
    : getSendAddressRiskCheckButtonState({
        currentNetworkId: currentAccount.networkId,
        supportNetworkId: addressRiskSupport.networkId,
        isSupported: addressRiskSupport.supported,
        canRunCheck: canRunAddressRiskCheck,
        resolvedAddress: toResolved,
        isPending: toPending,
      });

  // The button stays on screen, so it shows the gate's loading itself and
  // ignores presses until the gate settled.
  const addressRiskAccessPendingRef = useRef(false);
  const [isAddressRiskAccessPending, setIsAddressRiskAccessPending] =
    useState(false);
  const handleAddressRiskCheck = useCallback(async () => {
    if (
      addressRiskCheckButtonState !== 'enabled' ||
      addressRiskAccessPendingRef.current
    ) {
      return;
    }
    defaultLogger.prime.subscription.primeEntryClick({
      featureName: EPrimeFeatures.AddressRiskCheck,
      entryPoint: 'sendAddressInput',
      isPrimeActive: !!isPrimeActive,
    });
    const contextAtPress = {
      networkId: currentAccount.networkId,
      address: toResolved,
    };
    // In the extension popup the login is handed off to the expand tab
    // without a continuation: this form state dies with the popup.
    addressRiskAccessPendingRef.current = true;
    setIsAddressRiskAccessPending(true);
    let access: Awaited<ReturnType<typeof ensureFeatureAccess>>;
    try {
      access = await ensureFeatureAccess({
        featureId: EPrimeFeatures.AddressRiskCheck,
        networkId: currentAccount.networkId,
        isContextValid: () =>
          !isUnmountedRef.current &&
          addressRiskContextRef.current.networkId ===
            contextAtPress.networkId &&
          addressRiskContextRef.current.address === contextAtPress.address,
        showLoading: false,
      });
    } finally {
      addressRiskAccessPendingRef.current = false;
      setIsAddressRiskAccessPending(false);
    }
    if (!access.granted || !contextAtPress.address) {
      return;
    }
    const checkedContext = {
      networkId: contextAtPress.networkId,
      address: contextAtPress.address,
      entryPoint: 'sendAddressInput' as const,
    };
    navigation.pushModal(EModalRoutes.AddressRiskCheckModal, {
      screen: EModalAddressRiskCheckRoutes.AddressRiskCheckResult,
      params: {
        checkRequest: checkedContext,
        showMoreAnalysis: false,
        onContinue: async () => {
          if (
            isNavigatingRef.current ||
            addressRiskContinuePendingRef.current
          ) {
            return;
          }
          addressRiskContinuePendingRef.current = true;
          setIsSubmitting(true);
          try {
            if (platformEnv.isNative) {
              await timerUtils.wait(350);
            }
            const currentContext = addressRiskContextRef.current;
            if (
              currentContext.networkId === checkedContext.networkId &&
              currentContext.address === checkedContext.address
            ) {
              await navigateToAmountInputRef.current?.();
            }
          } finally {
            if (addressRiskContinuePendingRef.current) {
              addressRiskContinuePendingRef.current = false;
              setIsSubmitting(false);
            }
          }
        },
      },
    });
  }, [
    addressRiskCheckButtonState,
    currentAccount.networkId,
    ensureFeatureAccess,
    isPrimeActive,
    navigation,
    toResolved,
  ]);

  let addressRiskCheckLabelAddon: ReactNode = null;
  if (addressRiskCheckButtonState === 'loading') {
    addressRiskCheckLabelAddon = (
      <Skeleton width={88} height={20} radius="round" />
    );
  } else if (addressRiskCheckButtonState === 'enabled') {
    addressRiskCheckLabelAddon = (
      <Button
        testID={SendTestIDs.addressRiskCheckButton}
        size="small"
        variant="tertiary"
        childrenAsText={false}
        cursor="default"
        {...addressRiskCheckInteractionProps}
        loading={isAddressRiskAccessPending}
        onPress={() => {
          void handleAddressRiskCheck();
        }}
      >
        <SizableText size="$bodyMdMedium" color="$textSubdued">
          {intl.formatMessage({
            id: ETranslations.address_risk_check_check_risk__action,
          })}
        </SizableText>
        {!isPrimeUser ? (
          <Icon name="PrimeOutline" size="$4" ml="$1.5" color="$iconSubdued" />
        ) : null}
      </Button>
    );
  }

  const onScanResult = useCallback(
    async (result: IQRCodeHandlerParseResult<IChainValue>) => {
      if (
        result.type === EQRCodeHandlerType.UNKNOWN ||
        !result?.data?.network
      ) {
        return;
      }
      const tokenAddress = result?.data?.tokenAddress;
      const scanNetworkId =
        result?.data?.network?.id || currentAccount.networkId;
      if (
        result.type === EQRCodeHandlerType.LIGHTNING_NETWORK &&
        scanNetworkId !== form.getValues('networkId')
      ) {
        return;
      }
      const scanAccountId =
        (await getAccountIdOnNetwork({
          account,
          network: result.data.network,
        })) || currentAccount?.accountId;

      if (scanAccountId) {
        let scanToken: IToken | null = null;
        if (tokenAddress) {
          scanToken = await backgroundApiProxy.serviceToken.getToken({
            networkId: scanNetworkId,
            accountId: scanAccountId,
            tokenIdOnNetwork: tokenAddress,
          });
        }
        if (!scanToken) {
          scanToken = await backgroundApiProxy.serviceToken.getNativeToken({
            networkId: scanNetworkId,
            accountId: scanAccountId,
          });
        }
        if (scanToken) {
          const amountFromScan = await parseOnChainAmount(result, scanToken);
          if (amountFromScan) {
            setScannedAmount(amountFromScan);
          }
          const formNetworkId = form.getValues('networkId');
          if (formNetworkId === scanNetworkId) {
            if (currentAccount.accountId && scanNetworkId) {
              setCurrentAccount({
                accountId: currentAccount.accountId,
                networkId: scanNetworkId,
              });
              setTokenInfo(scanToken);
            }
          }
        }
      }
    },
    [account, currentAccount.accountId, currentAccount.networkId, form],
  );

  const navigateToAmountInputCore = useCallback(async () => {
    setIsSubmitting(true);
    try {
      // Use already-watched toResolved instead of re-getting from form
      if (!toResolved) return;

      // Reject sending to a deactivated Bot Wallet account. The helper covers
      // the BTC fresh-address fallback so the regular index miss does not
      // silently let the deactivated Bot Wallet through.
      const isDeactivatedBotReceiver =
        await isAddressOwnedByDeactivatedBotWallet({
          networkId: currentAccount.networkId,
          address: toResolved,
        });
      if (isDeactivatedBotReceiver) {
        Toast.error({
          title: '该 Bot 钱包已停用，无法作为接收地址',
        });
        return;
      }

      // Validate memo/paymentId/note fields before navigating
      const isValid = await form.trigger();
      if (!isValid) return;

      const toVal = form.getValues('to') as IAddressInputValue | undefined;
      // The recipient may have changed while the checks above were awaited;
      // only warn about and continue with the recipient this attempt started on.
      if (toVal?.resolved !== toResolved) return;
      if (starknetPrivacyKind === 'transfer') {
        if (
          currentAccount.accountId !== accountId ||
          currentAccount.networkId !== networkId
        )
          return;
        const message = await validateStarknetPrivacyRecipient(
          intl,
          networkId,
          toResolved,
        );
        if (
          isUnmountedRef.current ||
          form.getValues('to')?.resolved !== toResolved ||
          recipientAccountRef.current.accountId !== currentAccount.accountId ||
          recipientAccountRef.current.networkId !== currentAccount.networkId
        )
          return;
        if (message) {
          form.setError('to', { type: 'validate', message });
          return;
        }
      }
      const { canProceed, hasAcknowledgedWarning } =
        await confirmCexDepositIfUnsupported({
          intl,
          isNFT,
          networkId: currentAccount.networkId,
          tokenSymbol: tokenInfo?.symbol,
          networkName: network?.name,
          page: 'address',
          cexSupportedInfo: toVal?.cexSupportedInfo,
          exchangeDisplayName: toVal?.exchangeDisplayName,
        });
      if (!canProceed) return;

      defaultLogger.transaction.send.addressInput({
        addressInputMethod: addressInputChangeType.current,
      });

      const rawMemoValue = form.getValues('memo');
      // Zcash memo whitespace is part of the on-chain payload.
      const nextMemoValue = isZcashMemo ? rawMemoValue : rawMemoValue?.trim();
      const nextPaymentIdValue = form.getValues('paymentId');
      const nextNoteValue = form.getValues('note');

      // Reuse the matching amount-input route for the active modal stack.

      const isLightning = networkUtils.isLightningNetworkByNetworkId(
        currentAccount.networkId,
      );

      // For Lightning invoices, decode the invoice to extract embedded amount
      let invoiceAmount: string | undefined;
      let isInvoiceAmountLocked = false;
      if (isLightning && toResolved) {
        try {
          const isZeroAmount =
            await backgroundApiProxy.serviceLightning.isZeroAmountInvoice({
              paymentRequest: toResolved,
              networkId: currentAccount.networkId,
              accountId: currentAccount.accountId,
            });
          if (!isZeroAmount) {
            const decoded =
              await backgroundApiProxy.serviceLightning.decodedInvoice({
                paymentRequest: toResolved,
                networkId: currentAccount.networkId,
                accountId: currentAccount.accountId,
              });
            const sats =
              decoded.satoshis ??
              (decoded.millisatoshis
                ? Math.floor(Number(decoded.millisatoshis) / 1000)
                : undefined);
            if (sats && sats > 0) {
              invoiceAmount = String(sats);
              isInvoiceAmountLocked = true;
            }
          }
        } catch {
          // If decoding fails, let user enter amount manually
        }
      }

      // For fixed-amount Lightning invoices, skip amount page and go to confirm
      if (isInvoiceAmountLocked && invoiceAmount && account) {
        const transfersInfo: ITransferInfo[] = [
          {
            from: account.address,
            to: toResolved,
            amount: invoiceAmount,
            tokenInfo: tokenInfo ?? undefined,
          },
        ];
        await signatureConfirm.navigationToTxConfirm({
          transfersInfo,
          sameModal: true,
          onSuccess,
          onFail,
          onCancel,
          transferPayload: {
            amountToSend: invoiceAmount,
            isMaxSend: false,
            isNFT: false,
            originalRecipient: toResolved,
            isToContract: false,
          },
          isInternalTransfer: true,
        });
        return;
      }

      // ERC-721 NFTs are 1-of-1 so there is nothing to enter on the amount
      // page — skip straight to confirm with a fixed quantity of 1 (OK-53248).
      const nftItem = nfts?.[0];
      if (
        nftItem &&
        shouldSkipAmountInputForNFT({
          isNFT,
          nft: nftItem,
        }) &&
        account
      ) {
        const transfersInfo: ITransferInfo[] = [
          {
            from: account.address,
            to: toResolved,
            amount: '1',
            nftInfo: {
              nftId: nftItem.itemId,
              nftAddress: nftItem.collectionAddress,
              nftType: nftItem.collectionType,
            },
            memo: nextMemoValue || undefined,
            paymentId: nextPaymentIdValue || undefined,
            note: nextNoteValue || undefined,
          },
        ];
        await signatureConfirm.navigationToTxConfirm({
          transfersInfo,
          sameModal: true,
          onSuccess,
          onFail,
          onCancel,
          transferPayload: {
            amountToSend: '1',
            isMaxSend: false,
            isNFT: true,
            originalRecipient: toResolved,
            isToContract: !!toVal?.isContract,
            memo: nextMemoValue || undefined,
            paymentId: nextPaymentIdValue || undefined,
            note: nextNoteValue || undefined,
          },
          isInternalTransfer: true,
        });
        return;
      }

      pushAmountInput({
        starknetPrivacyKind,
        networkId: currentAccount.networkId,
        accountId: currentAccount.accountId,
        isNFT,
        token: tokenInfo,
        nfts,
        recipientAddress: toResolved,
        recipientMemo: nextMemoValue || undefined,
        recipientMemoEncoding: isZcashMemo
          ? form.getValues('memoEncoding')
          : undefined,
        recipientPaymentId: nextPaymentIdValue || undefined,
        recipientNote: nextNoteValue || undefined,
        recipientIsContract: toVal?.isContract,
        amount: invoiceAmount || scannedAmount || sendAmount || undefined,
        isInvoiceAmountLocked,
        isAllNetworks,
        hasAcknowledgedCexDepositWarning: hasAcknowledgedWarning,
        localWalletSourcePool:
          currentAccount.accountId === accountId &&
          currentAccount.networkId === networkId
            ? localWalletSourcePool
            : undefined,
        onSuccess,
        onFail,
        onCancel,
      });
    } catch (e) {
      console.error('Navigate to amount input failed:', e);
    } finally {
      setIsSubmitting(false);
    }
  }, [
    account,
    toResolved,
    form,
    pushAmountInput,
    starknetPrivacyKind,
    signatureConfirm,
    scannedAmount,
    sendAmount,
    currentAccount.networkId,
    currentAccount.accountId,
    isNFT,
    tokenInfo,
    nfts,
    isAllNetworks,
    accountId,
    networkId,
    localWalletSourcePool,
    onSuccess,
    onFail,
    onCancel,
    intl,
    network?.name,
    isZcashMemo,
  ]);

  // The recipient and its tag come from the released Binance destination
  // only; nothing on this page can edit them.
  const handleBinanceDepositNext = useCallback(() => {
    if (!binanceDepositSnapshot || !binanceDestination) {
      return;
    }
    // Carried on to the send's confirm event.
    defaultLogger.transaction.send.addressInput({
      addressInputMethod: 'binanceDeposit',
    });
    pushAmountInput({
      networkId: currentAccount.networkId,
      accountId: currentAccount.accountId,
      isNFT,
      token: tokenInfo,
      nfts,
      recipientAddress: binanceDestination.address,
      recipientMemo: binanceDestination.addressTag,
      amount: sendAmount || undefined,
      isAllNetworks,
      localWalletSourcePool:
        currentAccount.accountId === accountId &&
        currentAccount.networkId === networkId
          ? localWalletSourcePool
          : undefined,
      binanceDeposit: {
        localId: binanceDepositSnapshot.localId,
        networkId: binanceDepositSnapshot.networkId,
        cryptoCurrency: binanceDepositSnapshot.cryptoCurrency,
        minAmount: binanceDestination.minAmount,
      },
      onSuccess,
      onFail,
      onCancel,
    });
  }, [
    accountId,
    binanceDepositSnapshot,
    binanceDestination,
    currentAccount.accountId,
    currentAccount.networkId,
    localWalletSourcePool,
    networkId,
    isAllNetworks,
    isNFT,
    nfts,
    onCancel,
    onFail,
    onSuccess,
    pushAmountInput,
    sendAmount,
    tokenInfo,
  ]);

  const handleNavigateToAmountInput = useCallback(async () => {
    if (isNavigatingRef.current || addressRiskContinuePendingRef.current) {
      return;
    }
    isNavigatingRef.current = true;
    try {
      await navigateToAmountInputCore();
    } finally {
      isNavigatingRef.current = false;
    }
  }, [navigateToAmountInputCore]);

  useEffect(() => {
    navigateToAmountInputRef.current = navigateToAmountInputCore;
    return () => {
      navigateToAmountInputRef.current = undefined;
    };
  }, [navigateToAmountInputCore]);

  const validateMemoField = useValidateMemoField({
    networkId: currentAccount.networkId,
    accountId: currentAccount.accountId,
    numericOnlyMemo,
    supportMemoValidation: vaultSettings?.supportMemoValidation,
    tokenAddress: tokenInfo?.address,
  });

  const validateRecipientMemo = useCallback(
    (value: string) => {
      const unsupportedMemoKey = getUnsupportedMemoAddressMessageKey({
        vaultSettings,
        address: toResolved,
        memo: value,
      });
      if (unsupportedMemoKey) {
        return intl.formatMessage({ id: unsupportedMemoKey });
      }
      if (!isZcashMemo) return validateMemoField(value);
      try {
        encodeZcashMemo(value, memoEncoding);
        return undefined;
      } catch (error) {
        if (error instanceof OneKeyLocalError && error.key) {
          return intl.formatMessage(
            { id: error.key },
            (error as OneKeyLocalError<IOneKeyErrorI18nInfo>).info,
          );
        }
        return error instanceof Error
          ? error.message
          : intl.formatMessage({ id: ETranslations.global_hex_data_error });
      }
    },
    [
      intl,
      isZcashMemo,
      memoEncoding,
      toResolved,
      validateMemoField,
      vaultSettings,
    ],
  );

  const renderMemoForm = useCallback(
    (requestFocusVisibility: IFocusVisibilityRequest) => {
      if (!shouldShowMemoForm) return null;
      const maxLength = memoMaxLength || 256;
      const isNumericMemo = Boolean(numericOnlyMemo);
      let memoInputLines = 2;
      if (isNumericMemo) {
        memoInputLines = memoValue?.length ? 2 : 1;
      }
      return (
        <>
          <Form.Field
            label={intl.formatMessage({ id: ETranslations.send_tag })}
            optional
            name="memo"
            labelAddon={
              memoValue ? (
                <SizableText
                  size="$bodyMd"
                  color="$textSubdued"
                  cursor="pointer"
                  hoverStyle={{ color: '$text' }}
                  onPress={() =>
                    form.setValue('memo', '', {
                      shouldValidate: true,
                    })
                  }
                >
                  {intl.formatMessage({ id: ETranslations.global_clear })}
                </SizableText>
              ) : undefined
            }
            rules={{
              maxLength: isZcashMemo
                ? undefined
                : {
                    value: maxLength,
                    message: intl.formatMessage(
                      {
                        id: ETranslations.dapp_connect_msg_description_can_be_up_to_int_characters,
                      },
                      {
                        number: maxLength,
                      },
                    ),
                  },
              validate: validateRecipientMemo,
            }}
          >
            <TextArea
              ref={memoInputRef}
              onFocus={() => requestFocusVisibility(memoInputRef.current)}
              testID={SendTestIDs.memoTextarea}
              numberOfLines={memoInputLines}
              size={fieldSize}
              placeholder={
                isZcashMemo && memoEncoding === 'hex'
                  ? 'ff000102'
                  : intl.formatMessage({
                      id: ETranslations.send_tag_placeholder,
                    })
              }
              keyboardType={
                isNumericMemo && platformEnv.isNative ? 'number-pad' : undefined
              }
              autoCapitalize={isZcashMemo ? 'none' : undefined}
              autoCorrect={isZcashMemo ? false : undefined}
            />
          </Form.Field>
          {isZcashMemo ? (
            <YStack gap="$2" mt="$2">
              <Button
                testID="zcash-memo-advanced"
                alignSelf="flex-start"
                size="small"
                variant="tertiary"
                iconAfter={
                  showZcashMemoAdvanced
                    ? 'ChevronTopSmallOutline'
                    : 'ChevronDownSmallOutline'
                }
                onPress={() => setShowZcashMemoAdvanced((value) => !value)}
              >
                {intl.formatMessage({ id: ETranslations.global_advanced })}
              </Button>
              {showZcashMemoAdvanced ? (
                <XStack gap="$2">
                  {(['utf8', 'hex'] as const).map((encoding) => (
                    <Button
                      testID={`zcash-memo-encoding-${encoding}`}
                      key={encoding}
                      size="small"
                      variant={
                        memoEncoding === encoding ? 'primary' : 'secondary'
                      }
                      onPress={() => form.setValue('memoEncoding', encoding)}
                    >
                      {encoding === 'utf8' ? 'UTF-8' : 'HEX'}
                    </Button>
                  ))}
                </XStack>
              ) : null}
            </YStack>
          ) : null}
        </>
      );
    },
    [
      shouldShowMemoForm,
      form,
      intl,
      fieldSize,
      memoMaxLength,
      memoValue,
      numericOnlyMemo,
      validateRecipientMemo,
      isZcashMemo,
      memoEncoding,
      showZcashMemoAdvanced,
    ],
  );

  const renderPaymentIdForm = useCallback(
    (requestFocusVisibility: IFocusVisibilityRequest) => {
      if (!displayPaymentIdForm) return null;
      return (
        <>
          <XStack pt="$5" />
          <Form.Field
            label="Payment ID"
            optional
            name="paymentId"
            labelAddon={
              paymentIdValue ? (
                <SizableText
                  size="$bodyMd"
                  color="$textSubdued"
                  cursor="pointer"
                  hoverStyle={{ color: '$text' }}
                  onPress={() =>
                    form.setValue('paymentId', '', {
                      shouldValidate: true,
                    })
                  }
                >
                  {intl.formatMessage({ id: ETranslations.global_clear })}
                </SizableText>
              ) : undefined
            }
            rules={{
              validate: (value) => {
                if (!value) return undefined;
                if (
                  !hexUtils.isHexString(hexUtils.addHexPrefix(value)) ||
                  hexUtils.stripHexPrefix(value).length !== 64
                ) {
                  return intl.formatMessage({
                    id: ETranslations.form_payment_id_error_text,
                  });
                }
              },
            }}
          >
            <TextArea
              ref={paymentIdInputRef}
              onFocus={() => requestFocusVisibility(paymentIdInputRef.current)}
              testID={SendTestIDs.paymentIdTextarea}
              numberOfLines={2}
              size={fieldSize}
              placeholder="Payment ID"
            />
          </Form.Field>
        </>
      );
    },
    [displayPaymentIdForm, fieldSize, form, intl, paymentIdValue],
  );

  const renderNoteForm = useCallback(
    (requestFocusVisibility: IFocusVisibilityRequest) => {
      if (!displayNoteForm) return null;
      const maxLength = noteMaxLength ?? 512;
      return (
        <Form.Field
          label={intl.formatMessage({
            id: ETranslations.global_Note,
          })}
          optional
          name="note"
          labelAddon={
            noteValue ? (
              <SizableText
                size="$bodyMd"
                color="$textSubdued"
                cursor="pointer"
                hoverStyle={{ color: '$text' }}
                onPress={() =>
                  form.setValue('note', '', { shouldValidate: true })
                }
              >
                {intl.formatMessage({ id: ETranslations.global_clear })}
              </SizableText>
            ) : undefined
          }
          rules={{
            maxLength: {
              value: maxLength,
              message: intl.formatMessage(
                {
                  id: ETranslations.send_memo_up_to_length,
                },
                {
                  number: maxLength,
                },
              ),
            },
          }}
        >
          <TextArea
            ref={noteInputRef}
            onFocus={() => requestFocusVisibility(noteInputRef.current)}
            testID={SendTestIDs.noteTextarea}
            numberOfLines={2}
            size={fieldSize}
            placeholder={intl.formatMessage({
              id: ETranslations.global_Note,
            })}
          />
        </Form.Field>
      );
    },
    [displayNoteForm, fieldSize, form, intl, noteMaxLength, noteValue],
  );

  const renderDataInput = useCallback(
    (requestFocusVisibility: IFocusVisibilityRequest) => {
      return (
        <>
          {renderMemoForm(requestFocusVisibility)}
          {renderPaymentIdForm(requestFocusVisibility)}
          {renderNoteForm(requestFocusVisibility)}
        </>
      );
    },
    [renderMemoForm, renderPaymentIdForm, renderNoteForm],
  );

  // A layout effect, so the send flow exists before any event this page
  // logs from a passive effect, such as the Binance entry's impression.
  useLayoutEffect(() => {
    if (token || nft) {
      defaultLogger.transaction.send.sendSelect({
        network: currentAccount.networkId,
        tokenAddress:
          token?.address ??
          `${nft?.collectionAddress ?? ''}:${nft?.itemId ?? ''}`,
        tokenSymbol: token?.symbol,
        tokenType: isNFT ? 'NFT' : 'Token',
      });
    }
  }, [networkId, token, nft, isNFT, currentAccount.networkId]);

  // Prefetch common modal bundles after mount
  useEffect(() => {
    const timer = setTimeout(() => {
      void Promise.all([
        import(
          /* webpackPrefetch: true */ '@onekeyhq/kit/src/views/Receive/pages/ReceiveToken'
        ),
        import(
          /* webpackPrefetch: true */ '@onekeyhq/kit/src/views/AddressBook/pages/ListItem'
        ),
        import(
          /* webpackPrefetch: true */ '@onekeyhq/kit/src/views/ScanQrCode/pages/ScanQrCodeModal'
        ),
        // TODO(6.7.0): Remove this legacy SendModal confirmation prefetch.
        // Active confirmation flows use SignatureConfirmModal -> TxConfirm.
        import(
          /* webpackPrefetch: true */ '@onekeyhq/kit/src/views/Send/pages/SendConfirm/SendConfirmContainer'
        ),
        import(
          /* webpackPrefetch: true */ '@onekeyhq/kit/src/views/Send/pages/SendConfirmFromDApp/SendConfirmFromDApp'
        ),
        import(
          /* webpackPrefetch: true */ '@onekeyhq/kit/src/views/Send/pages/SendConfirmFromSwap/SendConfirmFromSwap'
        ),
      ]);
    }, 300);
    return () => clearTimeout(timer);
  }, []);

  const handleAddressInputChangeType = useCallback(
    (type: EInputAddressChangeType) => {
      addressInputChangeType.current = type;
    },
    [],
  );

  const enableAllowListValidation = useMemo(
    () => !networkUtils.isLightningNetworkByNetworkId(networkId),
    [networkId],
  );

  const fillRecipientFromQuickSelect = useCallback(
    ({
      selectedAddress,
      selectedMemo,
      selectedNote,
    }: {
      selectedAddress: string;
      selectedMemo?: string;
      selectedNote?: string;
    }) => {
      const memoText = normalizeOptionalRecipientText(selectedMemo);
      const selectedMemoSupported = isMemoSupportedForAddress({
        vaultSettings,
        address: selectedAddress,
      });
      form.setValue('memoEncoding', 'utf8');
      const noteText = normalizeOptionalRecipientText(selectedNote);
      form.setValue('memo', selectedMemoSupported ? memoText : '', {
        shouldValidate: true,
      });
      form.setValue('note', noteText || (isNoteOnlyChain ? memoText : ''), {
        shouldValidate: true,
      });

      const currentTo = form.getValues('to') as IAddressInputValue | undefined;
      // Skip resetting when the same address is already resolved,
      // otherwise we'd wipe the resolved state and the validation
      // won't re-trigger (same raw text), causing the Next button
      // to disappear.
      if (
        shouldSkipResolvedRecipientUpdate({
          currentTo,
          selectedAddress,
        })
      ) {
        return;
      }

      form.setValue(
        'to',
        {
          raw: selectedAddress,
          pending: true,
          resolved: undefined,
          isContract: undefined,
          validateError: undefined,
          similarAddress: undefined,
        },
        {
          shouldDirty: true,
          shouldTouch: true,
          shouldValidate: true,
        },
      );
    },
    [vaultSettings, isNoteOnlyChain, form],
  );

  const navigateQuickSelectRecipientToAmount = useCallback(
    async ({
      selectedAddress,
      selectedMemo,
      selectedNote,
    }: {
      selectedAddress: string;
      selectedMemo?: string;
      selectedNote?: string;
    }) => {
      if (isNavigatingRef.current) return;
      isNavigatingRef.current = true;
      setIsSubmitting(true);
      try {
        const queryResult =
          await backgroundApiProxy.serviceAccountProfile.queryAddress({
            networkId: currentAccount.networkId,
            accountId: currentAccount.accountId,
            address: selectedAddress,
            enableNameResolve: true,
            enableAddressBook: true,
            enableWalletName: true,
            enableAddressContract: true,
            enableVerifySendFundToSelf: true,
            enableAllowListValidation,
            ignoreSimilarAddressInAddressBook: true,
            enableCheckSimilarAddressInAddressBook: true,
            tokenAddress: badgeQueryTokenAddress,
          });
        if (queryResult.validStatus !== 'valid' || queryResult.similarAddress) {
          // Address invalid — fall back to input for feedback
          fillRecipientFromQuickSelect({
            selectedAddress,
            selectedMemo,
            selectedNote,
          });
          void form.trigger('to');
          return;
        }
        const resolvedAddress =
          queryResult.resolveAddress ||
          queryResult.validAddress ||
          selectedAddress;

        const { canProceed, hasAcknowledgedWarning } =
          await confirmCexDepositIfUnsupported({
            intl,
            isNFT,
            networkId: currentAccount.networkId,
            tokenSymbol: tokenInfo?.symbol,
            networkName: network?.name,
            page: 'address',
            cexSupportedInfo: queryResult.cexSupportedInfo,
            exchangeDisplayName: getCexDepositWarningFacts({
              exchangeLabel: queryResult.cexSupportedInfo?.cexLabel,
              addressBadges: queryResult.addressBadges,
            }).exchangeName,
          });
        if (!canProceed) return;

        defaultLogger.transaction.send.addressInput({
          addressInputMethod: addressInputChangeType.current,
        });

        const effectiveNote =
          selectedNote || (isNoteOnlyChain ? selectedMemo?.trim() : undefined);
        const recipientMemo = displayMemoForm
          ? (isZcashMemo ? selectedMemo : selectedMemo?.trim()) || undefined
          : undefined;
        const unsupportedMemoKey = getUnsupportedMemoAddressMessageKey({
          vaultSettings,
          address: resolvedAddress,
          memo: recipientMemo,
        });
        if (unsupportedMemoKey) {
          throw new OneKeyLocalError({ key: unsupportedMemoKey });
        }
        if (isZcashMemo && recipientMemo) {
          encodeZcashMemo(recipientMemo, 'utf8');
        }
        const recipientPaymentId = form.getValues('paymentId') || undefined;
        const recipientNote = effectiveNote || undefined;
        const nftItem = nfts?.[0];

        if (
          nftItem &&
          shouldSkipAmountInputForNFT({
            isNFT,
            nft: nftItem,
          }) &&
          account
        ) {
          const transfersInfo: ITransferInfo[] = [
            {
              from: account.address,
              to: resolvedAddress,
              amount: '1',
              nftInfo: {
                nftId: nftItem.itemId,
                nftAddress: nftItem.collectionAddress,
                nftType: nftItem.collectionType,
              },
              memo: recipientMemo,
              paymentId: recipientPaymentId,
              note: recipientNote,
            },
          ];
          await signatureConfirm.navigationToTxConfirm({
            transfersInfo,
            sameModal: true,
            onSuccess,
            onFail,
            onCancel,
            transferPayload: {
              amountToSend: '1',
              isMaxSend: false,
              isNFT: true,
              originalRecipient: resolvedAddress,
              isToContract: queryResult.isContract ?? false,
              memo: recipientMemo,
              paymentId: recipientPaymentId,
              note: recipientNote,
            },
            isInternalTransfer: true,
          });
          return;
        }

        pushAmountInput({
          networkId: currentAccount.networkId,
          accountId: currentAccount.accountId,
          isNFT,
          token: tokenInfo,
          nfts,
          recipientAddress: resolvedAddress,
          recipientIsContract: queryResult.isContract ?? false,
          recipientMemo,
          recipientMemoEncoding: isZcashMemo ? 'utf8' : undefined,
          recipientPaymentId,
          recipientNote,
          amount: scannedAmount || sendAmount || undefined,
          isAllNetworks,
          hasAcknowledgedCexDepositWarning: hasAcknowledgedWarning,
          localWalletSourcePool:
            currentAccount.accountId === accountId &&
            currentAccount.networkId === networkId
              ? localWalletSourcePool
              : undefined,
          onSuccess,
          onFail,
          onCancel,
        });
      } catch {
        // Validation failed — fall back to filling input
        fillRecipientFromQuickSelect({
          selectedAddress,
          selectedMemo,
          selectedNote,
        });
      } finally {
        isNavigatingRef.current = false;
        setIsSubmitting(false);
      }
    },
    [
      currentAccount.accountId,
      currentAccount.networkId,
      account,
      displayMemoForm,
      vaultSettings,
      isZcashMemo,
      isNoteOnlyChain,
      fillRecipientFromQuickSelect,
      form,
      enableAllowListValidation,
      isAllNetworks,
      accountId,
      networkId,
      localWalletSourcePool,
      isNFT,
      badgeQueryTokenAddress,
      nfts,
      onCancel,
      onFail,
      onSuccess,
      pushAmountInput,
      signatureConfirm,
      scannedAmount,
      sendAmount,
      tokenInfo,
      intl,
      network?.name,
    ],
  );

  const handleQuickSelectRecipient = useCallback(
    ({
      address: selectedAddress,
      memo: selectedMemo,
      note: selectedNote,
      quickSelectTab,
      isSearchMode: selectIsSearchMode,
      searchKeyLength: selectSearchKeyLength,
      matchCount: selectMatchCount,
    }: IQuickSelectRecipient) => {
      const isFromAccount =
        addressInputChangeType.current ===
        EInputAddressChangeType.AccountSelector;
      const isFromAddressBook =
        addressInputChangeType.current === EInputAddressChangeType.AddressBook;

      let recipientType: 'walletAccount' | 'addressBook' | 'recentRecipient' =
        'recentRecipient';
      if (isFromAccount) recipientType = 'walletAccount';
      else if (isFromAddressBook) recipientType = 'addressBook';

      if (quickSelectTab) {
        defaultLogger.transaction.send.quickSelectTap({
          network: currentAccount.networkId,
          tab: quickSelectTab,
          recipientType,
          isSearchMode: selectIsSearchMode ?? false,
          searchKeyLength: selectSearchKeyLength ?? 0,
          matchCount: selectMatchCount ?? 0,
        });
      }

      if (isFromAccount || isFromAddressBook) {
        const willSkip = !shouldReviewQuickSelectRecipient({
          privateTransfer: Boolean(starknetPrivacyKind),
          vaultSettings,
          selectedAddress,
          paymentId: form.getValues('paymentId'),
          selectedMemo,
          selectedNote,
        });

        if (quickSelectTab) {
          defaultLogger.transaction.send.quickSelectNavigation({
            network: currentAccount.networkId,
            tab: quickSelectTab,
            skippedToAmount: willSkip,
          });
        }

        if (!willSkip) {
          fillRecipientFromQuickSelect({
            selectedAddress,
            selectedMemo,
            selectedNote,
          });
          return;
        }

        // Fill form immediately so back-navigation shows the selection.
        fillRecipientFromQuickSelect({
          selectedAddress,
          selectedMemo,
          selectedNote,
        });

        void navigateQuickSelectRecipientToAmount({
          selectedAddress,
          selectedMemo,
          selectedNote,
        });
        return;
      }

      // For recent recipients / paste / manual: fill the input
      // and let the user review before proceeding.
      if (quickSelectTab) {
        defaultLogger.transaction.send.quickSelectNavigation({
          network: currentAccount.networkId,
          tab: quickSelectTab,
          skippedToAmount: false,
        });
      }
      fillRecipientFromQuickSelect({
        selectedAddress,
        selectedMemo,
        selectedNote,
      });
    },
    [
      currentAccount.networkId,
      fillRecipientFromQuickSelect,
      navigateQuickSelectRecipientToAmount,
      form,
      starknetPrivacyKind,
      vaultSettings,
    ],
  );

  const hasFooter =
    (binanceDeposit.isActive
      ? !!binanceDestination
      : toResolved && !toPending) || isSubmitting;

  const renderRecipientFields = (
    requestFocusVisibility: IFocusVisibilityRequest,
  ) => (
    <>
      {isNFT ? (
        <Form.Field
          label={intl.formatMessage({
            id: ETranslations.global_nft,
          })}
          name="nft"
        >
          <ListItem
            mx="$0"
            borderWidth={1}
            borderColor="$border"
            borderRadius="$2"
          >
            <XStack alignItems="center" gap="$1" flex={1}>
              <Token
                isNFT
                size="lg"
                tokenImageUri={nft?.metadata?.image}
                networkImageUri={network?.logoURI}
                networkId={network?.id}
                showNetworkIcon
              />
              <ListItem.Text
                flex={1}
                primary={nft?.metadata?.name ?? ''}
                secondary={
                  <SizableText
                    size="$bodyMd"
                    color="$textSubdued"
                    style={
                      platformEnv.isNative
                        ? undefined
                        : { wordBreak: 'break-all' }
                    }
                  >
                    {!isNil(nft?.itemId)
                      ? `${intl.formatMessage({
                          id: ETranslations.nft_token_id,
                        })}: ${accountUtils.shortenAddress({
                          address: nft.itemId,
                          leadingLength: 6,
                        })}`
                      : ''}
                  </SizableText>
                }
              />
            </XStack>
          </ListItem>
        </Form.Field>
      ) : null}
      {/* Grouped with the input it fills in: the form's field gap
        doesn't apply between them. */}
      <YStack>
        <AddressInputField
          name="to"
          labelAddon={addressRiskCheckLabelAddon}
          testID={SendTestIDs.recipientInput}
          size={fieldSize}
          numberOfLines={
            networkUtils.isLightningNetworkByNetworkId(currentAccount.networkId)
              ? 5
              : 2
          }
          actionsLayout="recipient"
          placeholder={
            networkUtils.isLightningNetworkByNetworkId(currentAccount.networkId)
              ? undefined
              : intl.formatMessage({
                  id: ETranslations.search_or_paste_address__desc,
                })
          }
          onScanResult={onScanResult}
          accountId={currentAccount.accountId}
          networkId={currentAccount.networkId}
          enableAddressBook
          enableWalletName
          enableVerifySendFundToSelf
          enableAddressInteractionStatus
          recipientOnlyBadges={Boolean(starknetPrivacyKind)}
          enableAddressContract
          enableAllowListValidation={enableAllowListValidation}
          onInputTypeChange={handleAddressInputChangeType}
          hideNonBackedUpWallet
          ignoreSimilarAddressInAddressBook
          enableCheckSimilarAddressInAddressBook
          hasQuickSelectMatches={hasQuickSelectMatches}
          tokenAddress={badgeQueryTokenAddress}
          isLookalikeAddress={isQuickSelectLookalike}
          onFocus={(event) =>
            requestFocusVisibility(getFocusedInputMeasurement(event.target))
          }
        />
        {binanceDeposit.isEntryAvailable ? (
          <BinanceDepositEntry
            hidden={!!toAddressRaw?.trim()}
            onPress={() => void binanceDeposit.start('entry')}
            onShown={binanceDeposit.reportEntryShown}
          />
        ) : null}
      </YStack>
      {toSimilarAddress ? (
        <Notice
          type="warning"
          announce
          title={intl.formatMessage({
            id: ETranslations.wallet_address_poisoning_alert,
          })}
        />
      ) : null}
      {isPQDemoActiveOnNetwork && account?.address ? (
        <YStack gap="$2">
          <Notice
            type="info"
            title={
              (pqDemoSettings?.protocolMode ?? 'pq_digest') === 'pq_digest'
                ? `Pro 2 PQ Digest Demo (${
                    network?.name || currentAccount.networkId
                  }): PQ transfers run pqGetPublicKey (20140) → Relayer setSessionPublicKey → pqSignDigest (20141) → evmSignTransaction. Deposits to Relayer/LeanAccount sign normally.`
                : `Pro 2 PQ Dual-Sign Demo (${
                    network?.name || currentAccount.networkId
                  }): ERC-20 transfers from Owner run CreateSession (20130) → Relayer setSessionPublicKey → Dual-Sign (20131). ETH & LeanAccount deposits sign normally.`
            }
          />
          <XStack gap="$2" flexWrap="wrap">
            <Button
              testID="pq-demo-fill-owner-btn"
              size="small"
              variant="secondary"
              onPress={() => {
                form.setValue(
                  'to',
                  {
                    raw: account.address,
                    pending: true,
                    resolved: undefined,
                    isContract: undefined,
                    validateError: undefined,
                    similarAddress: undefined,
                  },
                  { shouldDirty: true },
                );
              }}
            >
              Fill Owner Address
            </Button>
            <Button
              testID="pq-demo-prepare-fund-btn"
              size="small"
              variant="secondary"
              onPress={() => {
                void backgroundApiProxy.serviceHardware
                  .preparePqDevnetEnvironment({
                    ownerAddress: account.address,
                    networkId: currentAccount.networkId,
                    accountPath: account.path,
                  })
                  .then((res) => {
                    Toast.success({
                      title: `Chain ${res.chainId} contracts ready (Account ${res.account?.slice(0, 8) || ''}...)`,
                    });
                  })
                  .catch((error: unknown) => {
                    Toast.error({
                      title:
                        error instanceof Error ? error.message : String(error),
                    });
                  });
              }}
            >
              Prepare PQ Contracts
            </Button>
          </XStack>
        </YStack>
      ) : null}
      {renderDataInput(requestFocusVisibility)}
    </>
  );

  const recipientPicker = (
    <RecipientQuickSelect
      accountNetwork={network}
      pagerHeader={(requestFocusVisibility) => (
        <Form form={form}>{renderRecipientFields(requestFocusVisibility)}</Form>
      )}
      accountId={currentAccount.accountId}
      networkId={currentAccount.networkId}
      senderDeriveType={senderDeriveType}
      senderAddressForm={
        // Only a chain with both forms (Zcash) has a form to open on.
        vaultSettings?.localWallet?.addressForms.publicLabel
          ? vaultSettings.localWallet.pools.find(
              (pool) => pool.key === localWalletSourcePool,
            )?.kind
          : undefined
      }
      searchKey={toAddressRaw}
      isSearchMode={!!toAddressRaw?.trim()}
      activeTab={quickSelectActiveTab}
      onActiveTabChange={setQuickSelectActiveTab}
      onInputTypeChange={handleAddressInputChangeType}
      onMatchStatusChange={setHasQuickSelectMatches}
      onSelect={handleQuickSelectRecipient}
      hideTabs={recipientHiddenTabs}
      keylessWalletsOnly={keylessWalletsOnly}
      // The whole page is one network.
      showAccountNetworkBadge={false}
      onListedAddressesChange={setQuickSelectAddresses}
    />
  );

  // The card is the whole step: there is nothing to pick from a list while
  // the recipient is the Binance account.
  const binanceDepositStep = (
    <ScrollView flex={1} px="$5" keyboardShouldPersistTaps="handled">
      <BinanceDepositRecipientCard
        snapshot={binanceDepositSnapshot}
        isBusy={binanceDeposit.isBusy}
        isOpening={binanceDeposit.isOpening}
        isResuming={binanceDeposit.isResuming}
        assetSymbol={tokenInfo?.symbol}
        networkName={network?.name}
        onOpenBinance={() => void binanceDeposit.reopenBinance()}
        onRetry={() => void binanceDeposit.retryCreate()}
        onRestart={() => void binanceDeposit.start('tryAgain')}
        onExit={() => void binanceDeposit.exit()}
      />
    </ScrollView>
  );

  return (
    <Page
      scrollEnabled={false}
      safeAreaEnabled
      scrollProps={{
        keyboardShouldPersistTaps: 'handled',
      }}
    >
      <Page.Header
        title={intl.formatMessage({
          id: networkUtils.isLightningNetworkByNetworkId(
            currentAccount.networkId,
          )
            ? ETranslations.send_title
            : ETranslations.select_address__title,
        })}
        headerRight={
          enableAllowListValidation
            ? renderAddressSecurityHeaderRightButton
            : undefined
        }
      />
      <Page.Body px="$0" flex={1} testID="send-recipient-amount-form">
        <AccountSelectorProviderMirror
          config={{
            sceneName: EAccountSelectorSceneName.addressInput, // can replace with other sceneName
            sceneUrl: '',
          }}
          enabledNum={[0]}
          perfDebugName="send-address-input"
          availableNetworksMap={{
            0: {
              networkIds: [currentAccount.networkId],
              defaultNetworkId: currentAccount.networkId,
            },
          }}
        >
          {binanceDeposit.isActive ? binanceDepositStep : recipientPicker}
        </AccountSelectorProviderMirror>
      </Page.Body>
      {hasFooter ? (
        <Page.Footer>
          <Page.FooterActions
            onConfirm={
              binanceDeposit.isActive
                ? handleBinanceDepositNext
                : handleNavigateToAmountInput
            }
            onConfirmText={intl.formatMessage({
              id: ETranslations.global_next,
            })}
            confirmButtonProps={{
              loading: isSubmitting,
              // Don't use form.formState.isValid here — the async address
              // validation (AddressInput queryAddress) can leave isValid stale.
              // toResolved && !toPending already gates address validity.
              // Only disable for data-step field errors or in-flight validation.
              // handleNavigateToAmountInput still calls form.trigger() as a final
              // guard before navigating.
              disabled: binanceDeposit.isActive ? false : isNextDisabled,
            }}
          />
        </Page.Footer>
      ) : null}
    </Page>
  );
}

const SendDataInputContainerWithProvider = memo(() => (
  <SendConfirmProviderMirror>
    <HomeTokenListProviderMirror>
      <SendDataInputContainer />
    </HomeTokenListProviderMirror>
  </SendConfirmProviderMirror>
));
SendDataInputContainerWithProvider.displayName =
  'SendDataInputContainerWithProvider';

export { SendDataInputContainer };

export default SendDataInputContainerWithProvider;
