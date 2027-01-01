import { useCallback, useEffect, useMemo, useRef } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Icon,
  Page,
  SizableText,
  XStack,
  YStack,
  usePageNavigation,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { EBatchTxSignItemStatus } from '@onekeyhq/shared/types/batchTxSign';
import type { IBatchTxSignItemSummary } from '@onekeyhq/shared/types/batchTxSign';
import {
  EParseTxComponentType,
  ETransferDirection,
} from '@onekeyhq/shared/types/signatureConfirm';

import {
  ConfirmFooterBox,
  ConfirmFooterProvider,
  ConfirmFooterRoom,
  useConfirmFooterOverProps,
} from '../../components/ConfirmSheet/ConfirmFooterRoom';
import {
  ConfirmModalSizeProvider,
  useConfirmModalFooterProps,
  useConfirmModalSize,
  useIsConfirmWide,
} from '../../components/ConfirmSheet/ConfirmModalSize';
import {
  ConfirmSheetFooterCurtain,
  useConfirmSheetFooterProps,
} from '../../components/ConfirmSheet/ConfirmSheetHeight';
import { useConfirmGlyph } from '../../components/SignatureConfirmActions/useConfirmGlyph';
import { SignatureConfirmHeaderTitle } from '../../components/SignatureConfirmPage/SignatureConfirmHeaderTitle';
import { SignatureConfirmPageBody } from '../../components/SignatureConfirmPage/SignatureConfirmPageBody';
import {
  SignatureConfirmRow,
  SignatureConfirmValueText,
} from '../../components/SignatureConfirmPage/SignatureConfirmRow';
import { getSignGuardCardTop } from '../../components/SignatureConfirmPage/signGuardCard';
import { SignGuardHeard } from '../../components/SignatureConfirmPage/SignGuardCardParts';
import { SignGuardFooter } from '../../components/SignatureConfirmPage/SignGuardFooter';
import {
  SignGuardPush,
  useSignGuardPushFooter,
} from '../../components/SignatureConfirmPage/SignGuardPush';
import { useInPlaceHeader } from '../../components/SignatureConfirmPage/useInPlaceHeader';
import { SignatureConfirmTestIDs } from '../../testIDs';

import { formatRecipientLine } from './utils';

import type { useConfirmSheetScrollProps } from '../../components/ConfirmSheet/ConfirmSheetHeight';
import type { ISignatureConfirmSiteState } from '../../components/SignatureConfirmPage/SignatureConfirmHeaderTitle';
import type { ISignGuardFooterState } from '../../components/SignatureConfirmPage/SignGuardFooter';
import type { ISignatureConfirmPageModel } from '../../pageModel/signatureConfirmPageModel';

type IBatchTxConfirmNewLayoutProps = {
  accountId: string;
  networkId: string;
  network?: { name: string; logoURI?: string };
  symbol: string;
  decimals: number;
  // What a unit of the network's coin is worth; none when it isn't known.
  nativePrice?: string;
  siteHost: string;
  siteState: ISignatureConfirmSiteState;
  isSiteRequest: boolean;
  items: IBatchTxSignItemSummary[];
  totalCount: number;
  remainingCount: number;
  hasSignedAny: boolean;
  isHw: boolean;
  isSigningNow: boolean;
  isComplete: boolean;
  currentIndex?: number;
  // In satoshi: what leaves the wallet in all, and the fee of all of them.
  totalOutgoing: string;
  totalFee: string;
  formatAmount: (satoshi: string) => string;
  formatOutgoingAmount: (satoshi: string) => string;
  formatFiat: (satoshi: string) => string | undefined;
  guard: ISignGuardFooterState;
  isTicked: boolean;
  onTick: (isTicked: boolean) => void;
  // The site is rated malicious: nothing is signed for it, whatever is ticked or held.
  isBlockingRisk: boolean;
  // Nothing may be signed or handed back: the check hasn't ended, or what it found isn't accepted.
  isExitBlocked: boolean;
  isDoneLoading: boolean;
  confirmSheetScrollProps: ReturnType<typeof useConfirmSheetScrollProps>;
  onPageClose: (extra?: { flag?: string }) => void;
  onRowPress: (item: IBatchTxSignItemSummary) => void;
  onSignAll: () => void;
  onRejectAll: (closePageStack: () => void) => void;
  onCancelRequest: (closePageStack: () => void) => void;
  onDone: (closePageStack: (extra?: { flag?: string }) => void) => void;
};

// A signed transaction says so by its number, in the success color, as the device's progress does (S6.3).
function SignedMark() {
  const intl = useIntl();
  return (
    <XStack gap="$0.5" alignItems="center">
      <Icon name="CheckRadioSolid" size="$4" color="$iconSuccess" />
      <SizableText size="$bodySmMedium" color="$textSuccess">
        {intl.formatMessage({ id: ETranslations.batch_psbt_signed__title })}
      </SizableText>
    </XStack>
  );
}

function FailedMark() {
  const intl = useIntl();
  return (
    <SizableText size="$bodySmMedium" color="$textCritical">
      {intl.formatMessage({ id: ETranslations.global_failed })}
    </SizableText>
  );
}

// Each transaction by its number with what leaves in it; a tap opens its own page (T2.10). While a hardware wallet signs
// them in turn, the one it shows is at full strength and the rest wait at 40 % (S6.2); a signed one steps back with its
// mark (S6.3).
function BatchTransactionRows({
  items,
  isHwSigning,
  currentIndex,
  canOpen,
  formatOutgoingAmount,
  onRowPress,
}: {
  items: IBatchTxSignItemSummary[];
  isHwSigning: boolean;
  currentIndex?: number;
  canOpen: boolean;
  formatOutgoingAmount: (satoshi: string) => string;
  onRowPress: (item: IBatchTxSignItemSummary) => void;
}) {
  const intl = useIntl();
  return (
    <>
      {/* Plain .map: the provider refuses batches past its cap (MAX_SIGN_PSBTS_COUNT, 100). */}
      {items.map((item) => {
        const isSigned = item.status === EBatchTxSignItemStatus.Signed;
        const isFailed = item.status === EBatchTxSignItemStatus.Failed;
        // Dim the whole waiting row, but keep the signed mark at full strength.
        const isWaiting =
          isHwSigning && !isSigned && item.index !== currentIndex;
        // Android 16, RN 0.88.0 (2026-12-30). Advancing the queue on exit
        // moved the row labels to a new parent. Signing moved the amount and recipient
        // separately. Retest both transitions without the guards on RN upgrades.
        return (
          <YStack
            key={item.index}
            collapsable={platformEnv.isNativeAndroid ? false : undefined}
            opacity={isWaiting ? 0.4 : 1}
          >
            <SignatureConfirmRow
              label={
                <XStack gap="$1.5" alignItems="center" flexShrink={0}>
                  <SizableText
                    size="$bodyMd"
                    color="$textSubdued"
                    opacity={isSigned ? 0.4 : 1}
                  >
                    {intl.formatMessage(
                      {
                        id: ETranslations.batch_psbt_transaction_number__title,
                      },
                      { number: item.index + 1 },
                    )}
                  </SizableText>
                  {isSigned ? <SignedMark /> : null}
                  {isFailed ? <FailedMark /> : null}
                </XStack>
              }
              onPress={canOpen ? () => onRowPress(item) : undefined}
            >
              <YStack
                collapsable={platformEnv.isNativeAndroid ? false : undefined}
                alignItems="flex-end"
                opacity={isSigned ? 0.4 : 1}
              >
                <SignatureConfirmValueText textAlign="right">
                  {formatOutgoingAmount(item.amountValue)}
                </SignatureConfirmValueText>
                {/* Where it goes, read before all are signed at once: the address by its ends, and how many more, as
                    today's list writes it. */}
                <SizableText
                  size="$bodySm"
                  color="$textSubdued"
                  textAlign="right"
                  numberOfLines={1}
                >
                  {formatRecipientLine({
                    recipient: accountUtils.shortenAddress({
                      address: item.recipient,
                    }),
                    extraRecipientCount: item.extraRecipientCount,
                    intl,
                  })}
                </SizableText>
              </YStack>
            </SignatureConfirmRow>
          </YStack>
        );
      })}
    </>
  );
}

function BatchTxConfirmFooter({
  accountId,
  isSiteRequest,
  totalCount,
  remainingCount,
  hasSignedAny,
  isSigningNow,
  isComplete,
  guard,
  isTicked,
  onTick,
  isBlockingRisk,
  isExitBlocked,
  isDoneLoading,
  onSignAll,
  onRejectAll,
  onCancelRequest,
  onDone,
}: Pick<
  IBatchTxConfirmNewLayoutProps,
  | 'accountId'
  | 'isSiteRequest'
  | 'totalCount'
  | 'remainingCount'
  | 'hasSignedAny'
  | 'isSigningNow'
  | 'isComplete'
  | 'guard'
  | 'isTicked'
  | 'onTick'
  | 'isBlockingRisk'
  | 'isExitBlocked'
  | 'isDoneLoading'
  | 'onSignAll'
  | 'onRejectAll'
  | 'onCancelRequest'
  | 'onDone'
>) {
  const intl = useIntl();
  const isWide = useIsConfirmWide();
  const confirmSheetFooterProps = useConfirmSheetFooterProps();
  const confirmModalFooterProps = useConfirmModalFooterProps(true);
  const glyph = useConfirmGlyph({ accountId, isEnabled: true });
  const { popStack } = usePageNavigation();

  // Signed in full after Sign all: the signatures go back to the site and the page closes, as a confirmation does once
  // sent. A page that opened on a finished batch, or whose hand-back failed, waits for Done.
  const hasSignedHereRef = useRef(false);
  const hasHandedBackRef = useRef(false);
  useEffect(() => {
    if (
      !isComplete ||
      !hasSignedHereRef.current ||
      hasHandedBackRef.current ||
      isExitBlocked
    ) {
      return;
    }
    hasHandedBackRef.current = true;
    onDone(popStack);
  }, [isComplete, isExitBlocked, onDone, popStack]);

  let label = intl.formatMessage(
    { id: ETranslations.batch_psbt_sign_all_count__action },
    { count: totalCount },
  );
  if (isComplete) {
    label = intl.formatMessage({ id: ETranslations.global_done });
  } else if (remainingCount !== totalCount) {
    label = intl.formatMessage(
      { id: ETranslations.batch_psbt_sign_remaining__action },
      { count: remainingCount },
    );
  }
  const handleConfirm = () => {
    // Whatever the button shows, nothing is signed or handed back before the check has ended and what it found is
    // accepted.
    if (isExitBlocked || isSigningNow || isDoneLoading) {
      return;
    }
    if (isComplete) {
      onDone(popStack);
      return;
    }
    hasSignedHereRef.current = true;
    onSignAll();
  };
  const guardFooter = useSignGuardPushFooter({
    page: 'request',
    isWide: isWide && !guard.isCard,
    renderButton: () => (
      <SignGuardFooter
        state={guard}
        label={label}
        glyph={isComplete ? undefined : glyph}
        isInternalRequest={!isSiteRequest}
        isSending={isSigningNow || isDoneLoading}
        isBlocked={isBlockingRisk || (!isComplete && remainingCount === 0)}
        isTicked={isTicked}
        tickTestID={SignatureConfirmTestIDs.BatchTxConfirmRiskCheckbox}
        onTick={onTick}
        onConfirm={handleConfirm}
        onReject={(_close, closePageStack) => {
          if (hasSignedAny) {
            onCancelRequest(closePageStack);
          } else {
            onRejectAll(closePageStack);
          }
        }}
      />
    ),
  });
  const confirmFooterOverProps = useConfirmFooterOverProps({
    hasButton: guardFooter.hasButton,
  });
  return (
    <Page.Footer disableKeyboardAnimation>
      <Page.FooterActions
        {...confirmSheetFooterProps}
        {...confirmModalFooterProps}
        {...confirmFooterOverProps}
        {...(guard.isCard || guardFooter.isClear
          ? { bg: '$transparent' }
          : null)}
        confirmButton={guardFooter.button}
      >
        <ConfirmFooterBox
          page="request"
          isCard={guard.isCard}
          isGrowing={guard.isGrowing}
          cardTop={getSignGuardCardTop(isWide)}
          isAboutRow={guard.hasFlaggedRow}
        />
        <SignGuardHeard words={guard.heard} isRed={guard.isRed} />
        <ConfirmSheetFooterCurtain />
      </Page.FooterActions>
    </Page.Footer>
  );
}

// The new confirm page for a site's several Bitcoin transactions (T2.10): what leaves in all leads, then the network,
// the fee of all of them and the account; each transaction under them by its number. One button signs them all.
export function BatchTxConfirmNewLayout(props: IBatchTxConfirmNewLayoutProps) {
  const {
    accountId,
    networkId,
    network,
    symbol,
    decimals,
    nativePrice,
    siteHost,
    siteState,
    items,
    totalCount,
    isHw,
    isSigningNow,
    currentIndex,
    totalOutgoing,
    totalFee,
    formatAmount,
    formatOutgoingAmount,
    formatFiat,
    isExitBlocked,
    confirmSheetScrollProps,
    onPageClose,
    onRowPress,
  } = props;
  const intl = useIntl();
  const confirmModal = useConfirmModalSize(true);
  const title = intl.formatMessage(
    { id: ETranslations.batch_psbt_sign_transactions__title },
    { count: totalCount },
  );
  const renderRequestTitle = useCallback(
    () => (
      <SignatureConfirmHeaderTitle
        title={title}
        host={siteHost}
        siteState={siteState}
        isWide={confirmModal.isWide}
      />
    ),
    [confirmModal.isWide, siteHost, siteState, title],
  );
  const inPlaceHeaderProps = useInPlaceHeader({
    isEnabled: true,
    renderRequestTitle,
  });

  // What leaves in all leads as one amount of the network's coin, at its worth where its price is known.
  const model = useMemo((): ISignatureConfirmPageModel => {
    const amountParsed = new BigNumber(totalOutgoing)
      .shiftedBy(-decimals)
      .toFixed();
    return {
      title: { source: 'client', key: 'send' },
      hero: [
        {
          kind: 'asset',
          asset: {
            type: EParseTxComponentType.Token,
            label: '',
            token: {
              info: {
                decimals,
                name: network?.name ?? symbol,
                symbol,
                address: '',
                logoURI: network?.logoURI,
                isNative: true,
              },
              balance: '0',
              balanceParsed: '0',
              fiatValue: '0',
              price: nativePrice ? Number(nativePrice) : 0,
            },
            amount: totalOutgoing,
            amountParsed,
            networkId,
            showNetwork: false,
            transferDirection: ETransferDirection.Out,
          },
        },
      ],
      rows: [{ kind: 'network', networkId }, { kind: 'fee' }, { kind: 'from' }],
      recipients: [],
      more: [],
    };
  }, [
    decimals,
    nativePrice,
    network?.logoURI,
    network?.name,
    networkId,
    symbol,
    totalOutgoing,
  ]);

  const feeFiat = formatFiat(totalFee);
  const content = (
    <SignatureConfirmPageBody
      model={model}
      kind="transaction"
      accountId={accountId}
      networkId={networkId}
      renderFee={() => (
        <SignatureConfirmRow
          label={intl.formatMessage({
            id: ETranslations.batch_psbt_total_network_fee__title,
          })}
        >
          <SignatureConfirmValueText textAlign="right">
            {formatAmount(totalFee)}
            {feeFiat ? (
              <SizableText color="$textSubdued">{` (${feeFiat})`}</SizableText>
            ) : null}
          </SignatureConfirmValueText>
        </SignatureConfirmRow>
      )}
      renderGroup={() => (
        <BatchTransactionRows
          items={items}
          isHwSigning={isHw && isSigningNow}
          currentIndex={currentIndex}
          canOpen={!isSigningNow && !isExitBlocked}
          formatOutgoingAmount={formatOutgoingAmount}
          onRowPress={onRowPress}
        />
      )}
    />
  );

  return (
    <ConfirmModalSizeProvider value={confirmModal.contextValue}>
      <ConfirmFooterProvider isEnabled>
        <Page
          scrollEnabled
          scrollProps={confirmSheetScrollProps}
          onClose={onPageClose}
          safeAreaEnabled
        >
          <Page.Header
            title={title}
            {...inPlaceHeaderProps}
            {...confirmModal.headerProps}
          />
          <Page.Body px="$5">
            {/* The new page keeps 16 under its header (S1.1). */}
            <SignGuardPush
              page={<YStack pt="$4">{content}</YStack>}
              details={null}
            />
            <ConfirmFooterRoom page="request" />
          </Page.Body>
          <BatchTxConfirmFooter {...props} />
        </Page>
      </ConfirmFooterProvider>
    </ConfirmModalSizeProvider>
  );
}
