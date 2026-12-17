import { memo, useCallback, useEffect, useMemo } from 'react';

import { useRoute } from '@react-navigation/core';
import { useIntl } from 'react-intl';

import {
  HeaderIconButton,
  Page,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useDappApproveAction from '@onekeyhq/kit/src/hooks/useDappApproveAction';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  getDevSettingsNewConfirmLayout,
  useDevSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  EModalSignatureConfirmRoutes,
  IModalSignatureConfirmParamList,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { isEip712TypedDataMethod } from '@onekeyhq/shared/src/utils/eip712Utils';
import { prepareEvmSoftwareMessageForConfirmation } from '@onekeyhq/shared/src/utils/messageUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { promiseAllSettledEnhanced } from '@onekeyhq/shared/src/utils/promiseUtils';
import { buildTransactionSecurityJsonRpc } from '@onekeyhq/shared/src/utils/transactionSecurityUtils';
import {
  convertAddressToSignatureConfirmAddress,
  convertNetworkToSignatureConfirmNetwork,
} from '@onekeyhq/shared/src/utils/txActionUtils';
import { EDAppModalPageStatus } from '@onekeyhq/shared/types/dappConnection';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';
import {
  EParseTxComponentType,
  EParseTxType,
  type IParseMessageResp,
  type ISignatureConfirmDisplay,
} from '@onekeyhq/shared/types/signatureConfirm';

import {
  DAppSiteMark,
  shouldHideDAppSiteRiskStyle,
} from '../../../DAppConnection/components/DAppRequestLayout';
import { useRiskDetection } from '../../../DAppConnection/hooks/useRiskDetection';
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
import { MessageSignerLookupError } from '../../components/MessageSignerLookupError';
import {
  SecurityCheckCard,
  buildSecurityCheckModel,
} from '../../components/SecurityCheckCard';
import { MessageConfirmActions } from '../../components/SignatureConfirmActions';
import { MessageAdvancedSettings } from '../../components/SignatureConfirmAdvanced';
import {
  WalletBackupNote,
  useSiteRequestBackupBlock,
} from '../../components/SignatureConfirmAlert';
import {
  DataViewerPage,
  MessageDataViewer,
} from '../../components/SignatureConfirmDataViewer';
import { MessageConfirmDetails } from '../../components/SignatureConfirmDetails';
import { MessageConfirmExtraInfo } from '../../components/SignatureConfirmExtraInfo';
import { SignatureConfirmLoading } from '../../components/SignatureConfirmLoading';
import {
  SignatureConfirmMessage,
  SignatureConfirmPageBody,
  getSignatureConfirmPageTitle,
} from '../../components/SignatureConfirmPage';
import {
  SIGNATURE_CONFIRM_LOADING_HEADER,
  SignatureConfirmHeaderTitle,
  getSignatureConfirmSiteHost,
  getSignatureConfirmSiteState,
} from '../../components/SignatureConfirmPage/SignatureConfirmHeaderTitle';
import { SignatureConfirmRow } from '../../components/SignatureConfirmPage/SignatureConfirmRow';
import { useSignGuardFindingDetails } from '../../components/SignatureConfirmPage/SignGuardFindingDetails';
import { SignGuardFindingsProvider } from '../../components/SignatureConfirmPage/signGuardFindings';
import {
  SignGuardPush,
  useInPlacePageWithHeaderButton,
} from '../../components/SignatureConfirmPage/SignGuardPush';
import { useInPlaceHeader } from '../../components/SignatureConfirmPage/useInPlaceHeader';
import { useSignGuardVerdict } from '../../components/SignatureConfirmPage/useSignGuardVerdict';
import { SignatureConfirmProviderMirror } from '../../components/SignatureConfirmProvider/SignatureConfirmProviderMirror';
import SwapInfo from '../../components/SwapInfo';
import { useMessageConfirmSigner } from '../../hooks/useMessageConfirmSigner';
import { useMessageReviewSelection } from '../../hooks/useMessageReviewSelection';
import { useTransactionSecurityCheck } from '../../hooks/useTransactionSecurityCheck';
import {
  getMessagePageReview,
  getSignatureConfirmMessageContent,
} from '../../pageModel/signatureConfirmMessage';
import {
  buildSignatureConfirmPageModel,
  getFlaggedMessageAddresses,
} from '../../pageModel/signatureConfirmPageModel';
import { SignatureConfirmTestIDs } from '../../testIDs';
import { isSafeTxDelegateCall } from '../../utils/safeTransaction';

import type { ISignatureConfirmPageInput } from '../../pageModel/signatureConfirmPageModel';
import type { RouteProp } from '@react-navigation/core';

// The wallet's own signature has nothing to warn of, as today.
const NOTHING_FOUND = { lines: [], isTickNeeded: false, hasFlaggedRow: false };

export function useDappCloseHandler(
  dappApprove: ReturnType<typeof useDappApproveAction>,
  onClose?: (extra?: { flag?: string }) => void,
) {
  const handleOnClose = (extra?: { flag?: string }) => {
    if (extra?.flag !== EDAppModalPageStatus.Confirmed) {
      dappApprove.reject();
    }
    if (typeof onClose === 'function') {
      onClose(extra);
    }
  };

  return handleOnClose;
}

function buildMessageParseFallback({
  networkId,
  accountAddress,
}: {
  networkId: string;
  accountAddress?: string;
}): ISignatureConfirmDisplay {
  const components: ISignatureConfirmDisplay['components'] = [
    convertNetworkToSignatureConfirmNetwork({ networkId }),
  ];
  if (accountAddress) {
    components.push(
      convertAddressToSignatureConfirmAddress({
        address: accountAddress,
        showAccountName: networkUtils.isLightningNetworkByNetworkId(networkId),
      }),
    );
  }
  components.push({ type: EParseTxComponentType.Divider });
  return { title: '', components, alerts: [] };
}

function MessageConfirm() {
  const route =
    useRoute<
      RouteProp<
        IModalSignatureConfirmParamList,
        EModalSignatureConfirmRoutes.MessageConfirm
      >
    >();

  const intl = useIntl();

  const {
    accountId,
    networkId,
    sourceInfo,
    unsignedMessage: originalUnsignedMessage,
    walletInternalSign,
    skipBackupCheck,
    swapInfo,
    onSuccess,
    onFail,
    onCancel,
  } = route.params;

  const unsignedMessage = useMemo(
    () =>
      prepareEvmSoftwareMessageForConfirmation({
        unsignedMessage: originalUnsignedMessage,
        networkId,
        accountId,
      }),
    [originalUnsignedMessage, networkId, accountId],
  );
  const {
    signer,
    lookupFailed: isSignerLookupFailed,
    retry: retrySignerLookup,
  } = useMessageConfirmSigner({ unsignedMessage, networkId, accountId });

  const dappApprove = useDappApproveAction({
    id: sourceInfo?.id ?? '',
    closeWindowAfterResolved: true,
  });

  const { urlSecurityInfo, isRiskSignMethod, isRiskCheckFailed, riskDetail } =
    useRiskDetection({
      origin: sourceInfo?.origin ?? '',
      unsignedMessage,
      walletConnectVerifyContext: sourceInfo?.walletConnectVerifyContext,
      isWalletConnectRequest: sourceInfo?.isWalletConnectRequest,
    });

  const { result, isLoading } = usePromiseResult(
    async () => {
      const accountAddress = await backgroundApiProxy.serviceAccount
        .getAccountAddressForApi({
          networkId,
          accountId,
        })
        .catch(() => undefined);

      if (!accountAddress) {
        return {
          p: buildMessageParseFallback({ networkId }),
          isMessageParseFallback: true,
        };
      }

      const resp = await promiseAllSettledEnhanced(
        [
          backgroundApiProxy.serviceSignatureConfirm.parseMessage({
            networkId,
            accountId,
            accountAddress,
            message: unsignedMessage.message,
            swapInfo,
            origin: sourceInfo?.origin,
          }),
        ],
        {
          continueOnError: true,
        },
      );

      const m = resp[0] as unknown as IParseMessageResp;

      let p: ISignatureConfirmDisplay;

      const isMessageParseFallback = !(m && m.display);

      if (!isMessageParseFallback) {
        p = m.display;
      } else {
        p = buildMessageParseFallback({ networkId, accountAddress });
      }

      if (
        p.components[p.components.length - 1]?.type !==
        EParseTxComponentType.Divider
      ) {
        p.components.push({
          type: EParseTxComponentType.Divider,
        });
      }

      return {
        p,
        isConfirmationRequired: m?.isConfirmationRequired,
        isMessageParseFallback,
        parseType: isMessageParseFallback ? undefined : m.type,
        accountAddress,
      };
    },
    [
      networkId,
      accountId,
      unsignedMessage.message,
      swapInfo,
      sourceInfo?.origin,
    ],
    {
      watchLoading: true,
      undefinedResultIfError: true,
      undefinedResultIfReRun: true,
    },
  );

  const messageParseResult =
    result ??
    (isLoading === false
      ? {
          p: buildMessageParseFallback({ networkId }),
          isMessageParseFallback: true,
        }
      : undefined);
  const isMessageParserPending = isLoading === true || !messageParseResult;

  const {
    p: parsedMessage,
    isConfirmationRequired,
    isMessageParseFallback,
  } = messageParseResult ?? {};

  const [devSettings] = useDevSettingsPersistAtom();
  const isNewConfirmLayout = getDevSettingsNewConfirmLayout(devSettings);
  // A site's message waits for the wallet's backup, as its transaction does (S5.2).
  const backupBlock = useSiteRequestBackupBlock({
    accountId,
    isSiteRequest:
      isNewConfirmLayout &&
      Boolean(sourceInfo?.origin) &&
      !walletInternalSign &&
      !skipBackupCheck,
  });
  const messageContent = useMemo(
    () =>
      signer
        ? getSignatureConfirmMessageContent(unsignedMessage, signer)
        : undefined,
    [unsignedMessage, signer],
  );
  const showRawTypedData =
    messageContent?.kind === 'raw' &&
    isEip712TypedDataMethod(unsignedMessage.type);
  const messageReview = useMemo(
    () =>
      signer
        ? getMessagePageReview(unsignedMessage, signer, originalUnsignedMessage)
        : { text: '' },
    [unsignedMessage, signer, originalUnsignedMessage],
  );
  const messageText = messageReview.text;
  const typedData = useMemo(() => {
    const isTypedData = [
      EMessageTypesEth.TYPED_DATA_V1,
      EMessageTypesEth.TYPED_DATA_V3,
      EMessageTypesEth.TYPED_DATA_V4,
    ].includes(unsignedMessage.type as EMessageTypesEth);
    if (!isTypedData) {
      return undefined;
    }
    try {
      const parsed: unknown = JSON.parse(messageText);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as ISignatureConfirmPageInput['typedData'];
      }
    } catch {
      // Not JSON: the page shows the message as it came.
    }
    return undefined;
  }, [messageText, unsignedMessage.type]);
  const pageModel = useMemo(() => {
    if (!isNewConfirmLayout || isMessageParserPending || !messageContent) {
      return undefined;
    }
    const messageFormat: ISignatureConfirmPageInput['messageFormat'] =
      messageContent.kind === 'raw' ? 'hex' : messageContent.kind;
    // What is signed goes beyond the text the page shows (an Aptos message's prefix, address, app, chain and nonce).
    const isMessageInPart =
      messageContent.kind === 'text' && messageText !== messageContent.text;
    return buildSignatureConfirmPageModel({
      kind: 'message',
      // A fallback display is the app's own placeholder: the page shows the message instead.
      display: !result || result.isMessageParseFallback ? undefined : result.p,
      parseType: result && 'parseType' in result ? result.parseType : undefined,
      networkId,
      accountAddress:
        (result && 'accountAddress' in result
          ? result.accountAddress
          : undefined) ?? '',
      origin: sourceInfo?.origin,
      typedData,
      messageFormat: showRawTypedData ? 'rawTypedData' : messageFormat,
      isMessageInPart,
      isDeviceSigned:
        accountUtils.isHwAccount({ accountId }) ||
        accountUtils.isQrAccount({ accountId }),
    });
  }, [
    accountId,
    isNewConfirmLayout,
    isMessageParserPending,
    result,
    networkId,
    sourceInfo?.origin,
    typedData,
    messageContent,
    showRawTypedData,
    messageText,
  ]);

  const showMessageHeaderInfo = useMemo(
    () => !walletInternalSign,
    [walletInternalSign],
  );

  const showDAppSiteMark = useMemo(
    () => sourceInfo?.origin && !walletInternalSign,
    [sourceInfo?.origin, walletInternalSign],
  );

  const transactionSecurityJsonRpc = useMemo(
    () =>
      buildTransactionSecurityJsonRpc({
        jsonRpcRequest: sourceInfo?.data,
        unsignedMessage,
      }),
    [sourceInfo?.data, unsignedMessage],
  );
  const {
    result: transactionSecurityInfo,
    isPending: isTransactionSecurityPending,
    isApplicable: isTransactionSecurityApplicable,
    isPrimeUser,
    requestKey: transactionSecurityRequestKey,
    retry: retryTransactionSecurityCheck,
  } = useTransactionSecurityCheck({
    requestKey: String(sourceInfo?.id ?? ''),
    origin: sourceInfo?.origin,
    accountId,
    networkId,
    jsonRpc: transactionSecurityJsonRpc,
  });

  // The new page confirms a Permit the server reads as a revoke, and raises nothing about, as usual (6.10d); the old
  // layout keeps today's tick.
  const isRevoke =
    isNewConfirmLayout &&
    !showRawTypedData &&
    (result && 'parseType' in result ? result.parseType : undefined) ===
      EParseTxType.RevokeApproval &&
    !isConfirmationRequired &&
    !parsedMessage?.alerts?.length;
  const securityCheckModel = useMemo(
    () =>
      buildSecurityCheckModel({
        kind: 'message',
        requestKey: transactionSecurityRequestKey,
        origin: sourceInfo?.origin,
        urlSecurityInfo,
        messageDisplay: parsedMessage,
        unsignedMessage,
        isRiskSignMethod,
        isConfirmationRequired,
        isMessageParseFallback,
        isParserPending: isMessageParserPending,
        transactionSecurityInfo,
        isTransactionSecurityPending,
        isTransactionSecurityApplicable,
        isPrimeUser,
        isRevoke,
        checksRequestRisks: isNewConfirmLayout,
        intl,
      }),
    [
      intl,
      isNewConfirmLayout,
      isRevoke,
      isConfirmationRequired,
      isMessageParseFallback,
      isMessageParserPending,
      isPrimeUser,
      isTransactionSecurityApplicable,
      isRiskSignMethod,
      isTransactionSecurityPending,
      parsedMessage,
      sourceInfo?.origin,
      transactionSecurityRequestKey,
      transactionSecurityInfo,
      unsignedMessage,
      urlSecurityInfo,
    ],
  );
  const displayTitle = showRawTypedData ? undefined : parsedMessage?.title;
  const pageTitle = pageModel
    ? getSignatureConfirmPageTitle({
        intl,
        title: pageModel.title,
        fallback:
          displayTitle ||
          intl.formatMessage({
            id: ETranslations.sig_signature_request_label,
          }),
      })
    : displayTitle ||
      intl.formatMessage({
        id: ETranslations.sig_signature_request_label,
      });
  const siteHost = showDAppSiteMark
    ? getSignatureConfirmSiteHost({ sourceInfo, origin: sourceInfo?.origin })
    : '';
  const requestKey = String(sourceInfo?.id ?? '');
  const verdict = useSignGuardVerdict({
    isEnabled: Boolean(pageModel),
    requestKey,
    model: securityCheckModel,
    host: siteHost,
    siteDetail: riskDetail,
    isSiteCheckFailed: isRiskCheckFailed,
    components: parsedMessage?.components,
    alerts: parsedMessage?.alerts,
    unsignedMessage,
    isPlainText: messageContent?.kind === 'text',
    accountAddress:
      result && 'accountAddress' in result ? result.accountAddress : undefined,
    alertTitle: isSafeTxDelegateCall(typedData)
      ? intl.formatMessage({
          id: ETranslations.sign_guard_risky_operation__title,
        })
      : undefined,
  });
  const signGuardVerdict =
    verdict && walletInternalSign ? { ...verdict, ...NOTHING_FOUND } : verdict;
  // The site's mark arrives with what was found about it.
  const siteState = signGuardVerdict
    ? getSignatureConfirmSiteState({
        origin: sourceInfo?.origin,
        urlSecurityInfo,
      })
    : 'none';
  const confirmModal = useConfirmModalSize(
    getDevSettingsNewConfirmLayout(devSettings),
  );
  const isWide = confirmModal.isWide;
  const renderRequestTitle = useCallback(
    () => (
      <SignatureConfirmHeaderTitle
        title={pageTitle}
        host={siteHost}
        siteState={siteState}
        isWide={isWide}
      />
    ),
    [isWide, pageTitle, siteHost, siteState],
  );
  // Show more's Message › opens the message as it is signed, in place (S7.3), its copy in the header a frame ahead.
  const {
    isOpen: isMessageOpen,
    isHeaderButtonShown: isMessageCopyShown,
    open: openMessage,
    close: closeMessage,
  } = useInPlacePageWithHeaderButton();
  const messageTitle = intl.formatMessage({
    id: ETranslations.dapp_connect_message,
  });
  const findingDetails = useSignGuardFindingDetails({
    host: siteHost,
    verdict: signGuardVerdict,
    urlSecurityInfo,
    transactionSecurityInfo,
    onRetry: retryTransactionSecurityCheck,
    isRetrying: isTransactionSecurityPending,
  });
  const inPlaceHeaderProps = useInPlaceHeader({
    isEnabled: Boolean(pageModel),
    renderRequestTitle,
    pushedPage: isMessageOpen
      ? { title: messageTitle, onBack: closeMessage }
      : findingDetails.pushedPage,
  });
  const { selector: messageSelector, text: shownText } =
    useMessageReviewSelection(messageReview, isMessageOpen);
  const inPlaceDetails = useMemo(
    () =>
      isMessageOpen ? (
        <YStack>
          {messageSelector}
          <DataViewerPage dataGroup={[{ title: 'DATA', data: shownText }]} />
        </YStack>
      ) : null,
    [isMessageOpen, messageSelector, shownText],
  );
  // The page's header holds the copy, across from its ‹, as it does for a transaction's data.
  const { copyText } = useClipboard();
  const renderMessageCopy = useCallback(
    () => (
      <HeaderIconButton
        testID={SignatureConfirmTestIDs.DataViewerCopy}
        aria-label={intl.formatMessage({ id: ETranslations.global_copy })}
        icon="Copy3Outline"
        disabled={!shownText}
        onPress={() => copyText(shownText)}
      />
    ),
    [copyText, intl, shownText],
  );

  const renderMessageConfirmContent = useCallback(() => {
    if (isSignerLookupFailed) {
      return <MessageSignerLookupError onRetry={retrySignerLookup} />;
    }
    if ((!signer || isMessageParserPending) && !isNewConfirmLayout) {
      return <SignatureConfirmLoading />;
    }

    if (!parsedMessage && !isNewConfirmLayout) {
      return null;
    }
    // The new page is one tree from its skeleton to the message it reads.
    const isRead =
      Boolean(parsedMessage) && Boolean(pageModel || !isNewConfirmLayout);

    // The new page keeps 16 under its header (S1.1).
    const content = (
      <YStack gap="$5" pt={isNewConfirmLayout ? '$4' : '$0'}>
        {isRead && showMessageHeaderInfo ? (
          <>
            {/* The new page carries the site in its header. */}
            {showDAppSiteMark && !pageModel ? (
              <DAppSiteMark
                sourceInfo={sourceInfo}
                origin={sourceInfo?.origin ?? ''}
                urlSecurityInfo={urlSecurityInfo}
                hideRiskStyle={shouldHideDAppSiteRiskStyle(urlSecurityInfo)}
              />
            ) : null}
            {pageModel ? null : (
              <SecurityCheckCard
                model={securityCheckModel}
                onRetry={retryTransactionSecurityCheck}
              />
            )}
          </>
        ) : null}

        {isNewConfirmLayout ? (
          <SignatureConfirmPageBody
            model={pageModel}
            kind="message"
            accountId={accountId}
            networkId={networkId}
            renderFromNote={
              backupBlock.isNotBackedUp
                ? () => <WalletBackupNote wallet={backupBlock.wallet} />
                : undefined
            }
            renderMessage={
              messageContent
                ? () => <SignatureConfirmMessage content={messageContent} />
                : undefined
            }
            renderDetails={() => (
              <SignatureConfirmRow label={messageTitle} onPress={openMessage}>
                {null}
              </SignatureConfirmRow>
            )}
          />
        ) : (
          <>
            <MessageConfirmDetails
              accountId={accountId}
              networkId={networkId}
              displayComponents={
                showRawTypedData
                  ? getFlaggedMessageAddresses(parsedMessage?.components ?? [])
                  : (parsedMessage?.components ?? [])
              }
            />
            {signer ? (
              <MessageDataViewer
                unsignedMessage={unsignedMessage}
                signer={signer}
              />
            ) : null}
          </>
        )}
        {isRead ? (
          <MessageConfirmExtraInfo
            accountId={accountId}
            networkId={networkId}
            unsignedMessage={unsignedMessage}
          />
        ) : null}
        {isRead && swapInfo ? <SwapInfo data={swapInfo} /> : null}
        {/* The new page opens the message from Show more instead (S7.3). */}
        {isRead && !isNewConfirmLayout ? (
          <MessageAdvancedSettings
            unsignedMessage={unsignedMessage}
            review={messageReview}
          />
        ) : null}
      </YStack>
    );
    // The new page: the message, or a finding's own page, opens over the request, in the same sheet.
    let roomPage = 'request';
    if (inPlaceDetails) {
      roomPage = 'message';
    } else if (findingDetails.page) {
      roomPage = 'finding';
    }
    return isNewConfirmLayout ? (
      <>
        <SignGuardPush
          page={content}
          details={inPlaceDetails ?? findingDetails.page}
        />
        <ConfirmFooterRoom page={roomPage} />
      </>
    ) : (
      content
    );
  }, [
    backupBlock.isNotBackedUp,
    backupBlock.wallet,
    isNewConfirmLayout,
    isMessageParserPending,
    isSignerLookupFailed,
    retrySignerLookup,
    signer,
    parsedMessage,
    showRawTypedData,
    messageReview,
    showMessageHeaderInfo,
    sourceInfo,
    urlSecurityInfo,
    unsignedMessage,
    showDAppSiteMark,
    accountId,
    networkId,
    swapInfo,
    securityCheckModel,
    retryTransactionSecurityCheck,
    pageModel,
    messageContent,
    messageTitle,
    openMessage,
    inPlaceDetails,
    findingDetails.page,
  ]);

  const handleOnClose = useCallback(
    (extra?: { flag?: string }) => {
      if (extra?.flag !== EDAppModalPageStatus.Confirmed) {
        dappApprove.reject();
      }
    },
    [dappApprove],
  );

  useEffect(() => {
    appEventBus.emit(
      EAppEventBusNames.SignatureConfirmContainerMounted,
      undefined,
    );
  }, []);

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

  // Today's page asks for the backup in a dialog as it opens; the new one says it on the page instead (S5.2).
  useEffect(() => {
    if (sourceInfo && !isNewConfirmLayout) {
      const walletId = accountUtils.getWalletIdFromAccountId({
        accountId,
      });
      if (!skipBackupCheck) {
        void backgroundApiProxy.serviceAccount.checkIsWalletNotBackedUp({
          walletId,
        });
      }
    }
  }, [sourceInfo, accountId, skipBackupCheck, isNewConfirmLayout]);

  const isHeaderLoading =
    isNewConfirmLayout && !pageModel && !isSignerLookupFailed;
  const confirmSheetScrollProps = useConfirmSheetScrollProps({
    isHeaderLoading,
  });
  useConfirmSheetHardwareCap(accountId);

  return (
    <ConfirmModalSizeProvider value={confirmModal.contextValue}>
      <ConfirmFooterProvider isEnabled={isNewConfirmLayout}>
        <SignGuardFindingsProvider value={findingDetails.renderLines}>
          <Page
            scrollEnabled
            scrollProps={confirmSheetScrollProps}
            onClose={handleOnClose}
            safeAreaEnabled
            testID={SignatureConfirmTestIDs.MessageConfirmPage}
          >
            <Page.Header
              title={pageTitle}
              headerRight={isMessageCopyShown ? renderMessageCopy : undefined}
              {...(isHeaderLoading
                ? SIGNATURE_CONFIRM_LOADING_HEADER
                : inPlaceHeaderProps)}
              {...confirmModal.headerProps}
            />
            <Page.Body
              testID={SignatureConfirmTestIDs.MessageConfirmBody}
              px="$5"
            >
              {renderMessageConfirmContent()}
            </Page.Body>
            <MessageConfirmActions
              accountId={accountId}
              networkId={networkId}
              unsignedMessage={unsignedMessage}
              originalUnsignedMessage={
                unsignedMessage !== originalUnsignedMessage
                  ? originalUnsignedMessage
                  : undefined
              }
              securityCheckConfirmation={securityCheckModel.confirmation}
              securityCheckAcknowledgementKey={
                securityCheckModel.acknowledgementKey
              }
              isNewLayout={isNewConfirmLayout}
              isWalletNotBackedUp={backupBlock.isNotBackedUp}
              isPageLoading={!pageModel}
              isMessageSignerBlocked={!signer}
              isInPlacePageOpen={isMessageOpen || findingDetails.isOpen}
              signGuardVerdict={signGuardVerdict}
              sourceInfo={sourceInfo}
              walletInternalSign={walletInternalSign}
              skipBackupCheck={skipBackupCheck}
              onSuccess={onSuccess}
              onFail={onFail}
              onCancel={onCancel}
            />
          </Page>
        </SignGuardFindingsProvider>
      </ConfirmFooterProvider>
    </ConfirmModalSizeProvider>
  );
}

const MessageConfirmWithProvider = memo(() => (
  <SignatureConfirmProviderMirror>
    <MessageConfirm />
  </SignatureConfirmProviderMirror>
));
MessageConfirmWithProvider.displayName = 'MessageConfirmWithProvider';

export default MessageConfirmWithProvider;
