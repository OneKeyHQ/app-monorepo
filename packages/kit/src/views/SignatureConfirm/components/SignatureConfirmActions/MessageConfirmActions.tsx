import { memo, useCallback, useEffect, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Checkbox,
  Page,
  Stack,
  Toast,
  usePageNavigation,
  usePageUnMounted,
} from '@onekeyhq/components';
import type { IUnsignedMessage } from '@onekeyhq/core/src/types';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useAccountData } from '@onekeyhq/kit/src/hooks/useAccountData';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import useDappApproveAction from '@onekeyhq/kit/src/hooks/useDappApproveAction';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useScopedAcknowledgement } from '@onekeyhq/kit/src/hooks/useScopedAcknowledgement';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import {
  validateSignMessageData,
  validateTypedSignMessageDataV1,
  validateTypedSignMessageDataV3V4,
} from '@onekeyhq/shared/src/utils/messageUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IDappSourceInfo } from '@onekeyhq/shared/types';
import { EDAppModalPageStatus } from '@onekeyhq/shared/types/dappConnection';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';

import { useHyperliquidReferralPromotion } from '../../hooks/useHyperliquidReferralPromotion';
import { SignatureConfirmTestIDs } from '../../testIDs';
import {
  ConfirmFooterBox,
  useConfirmFooterOverProps,
} from '../ConfirmSheet/ConfirmFooterRoom';
import {
  useConfirmModalFooterProps,
  useIsConfirmWide,
} from '../ConfirmSheet/ConfirmModalSize';
import {
  ConfirmSheetFooterCurtain,
  useConfirmSheetFooterProps,
} from '../ConfirmSheet/ConfirmSheetHeight';
import { getSignGuardCardTop } from '../SignatureConfirmPage/signGuardCard';
import { SignGuardHeard } from '../SignatureConfirmPage/SignGuardCardParts';
import {
  SignGuardFooter,
  useSignGuardFooter,
} from '../SignatureConfirmPage/SignGuardFooter';
import { useSignGuardPushFooter } from '../SignatureConfirmPage/SignGuardPush';

import { useConfirmGlyph } from './useConfirmGlyph';

import type { ISecurityCheckConfirmation } from '../SecurityCheckCard';
import type { ISignGuardVerdict } from '../SignatureConfirmPage/signGuardVerdict';

type IProps = {
  accountId: string;
  networkId: string;
  unsignedMessage: IUnsignedMessage;
  originalUnsignedMessage?: IUnsignedMessage;
  // A site's message from a wallet that isn't backed up waits for the backup (S5.2).
  isWalletNotBackedUp?: boolean;
  securityCheckConfirmation: ISecurityCheckConfirmation;
  securityCheckAcknowledgementKey: string;
  // The new confirm page: one button carries SignGuard's check, and grows into a card when something was found.
  isNewLayout?: boolean;
  // The message is still being read: the button waits, so nothing is signed before it is on screen.
  isPageLoading?: boolean;
  isMessageSignerBlocked?: boolean;
  // The message is open in place of the request (S7.3): the page has no button until ‹ brings the request back.
  isInPlacePageOpen?: boolean;
  // What SignGuard said about the message, once its check has ended.
  signGuardVerdict?: ISignGuardVerdict;
  sourceInfo?: IDappSourceInfo;
  walletInternalSign?: boolean;
  skipBackupCheck?: boolean;
  onSuccess?: (result: string) => void;
  onFail?: (error: Error) => void;
  onCancel?: () => void;
};

function MessageConfirmActions(props: IProps) {
  const confirmSheetFooterProps = useConfirmSheetFooterProps();
  // In the desktop modal the footer's button sits at its right.
  const confirmModalFooterProps = useConfirmModalFooterProps(
    Boolean(props.isNewLayout),
  );
  const isWide = useIsConfirmWide();
  const {
    accountId,
    networkId,
    unsignedMessage,
    originalUnsignedMessage,
    securityCheckConfirmation,
    securityCheckAcknowledgementKey,
    isNewLayout,
    isPageLoading,
    isMessageSignerBlocked,
    isInPlacePageOpen,
    signGuardVerdict,
    sourceInfo,
    walletInternalSign,
    skipBackupCheck,
    onSuccess,
    onFail,
    onCancel,
  } = props;

  const intl = useIntl();
  const isWatchOnly = accountUtils.isWatchingAccount({ accountId });
  const confirmGlyph = useConfirmGlyph({
    accountId,
    isEnabled: Boolean(props.isNewLayout),
  });
  // What stands in the way names the button: a watch-only account (S5.3), a wallet that isn't backed up (S5.2).
  let confirmLabel = intl.formatMessage({
    id: ETranslations.dapp_connect_confirm,
  });
  if (isWatchOnly) {
    confirmLabel = intl.formatMessage({
      id: ETranslations.tx_confirm_watch_only_cant_sign__title,
    });
  } else if (props.isWalletNotBackedUp) {
    confirmLabel = intl.formatMessage({
      id: ETranslations.tx_confirm_wallet_not_backed_up__title,
    });
  }

  const { network } = useAccountData({
    networkId,
  });

  const navigation = useAppNavigation();

  const isSubmitted = useRef(false);
  const [isLoading, setIsLoading] = useState(false);
  const { isAccepted: continueOperate, setAccepted: setSecurityCheckAccepted } =
    useScopedAcknowledgement(securityCheckAcknowledgementKey);

  // Get user address for referral promotion check
  const { result: accountAddress } = usePromiseResult(
    async () =>
      backgroundApiProxy.serviceAccount.getAccountAddressForApi({
        networkId,
        accountId,
      }),
    [networkId, accountId],
  );

  const {
    shouldShowReferralCheckbox,
    isReferralChecked,
    setIsReferralChecked,
    bindReferralCodeAfterSign,
  } = useHyperliquidReferralPromotion({
    origin: sourceInfo?.origin ?? '',
    accountId,
    userAddress: accountAddress ?? '',
    unsignedMessage: unsignedMessage.message,
  });

  // Log when referral checkbox is shown
  const hasLoggedShownRef = useRef(false);
  useEffect(() => {
    if (
      shouldShowReferralCheckbox &&
      accountAddress &&
      !hasLoggedShownRef.current
    ) {
      hasLoggedShownRef.current = true;
      void backgroundApiProxy.serviceHyperliquidReferral.logReferralCheckboxInteraction(
        {
          userAddress: accountAddress,
          isChecked: isReferralChecked,
          action: 'shown',
        },
      );
    }
  }, [shouldShowReferralCheckbox, accountAddress, isReferralChecked]);

  // Handler for referral checkbox change with logging
  const handleReferralCheckboxChange = useCallback(
    (checked: boolean | 'indeterminate') => {
      const isChecked = !!checked;
      setIsReferralChecked(isChecked);
      if (accountAddress) {
        void backgroundApiProxy.serviceHyperliquidReferral.logReferralCheckboxInteraction(
          {
            userAddress: accountAddress,
            isChecked,
            action: isChecked ? 'checked' : 'unchecked',
          },
        );
        // Snooze banner when user unchecks the checkbox, clear snooze when re-checked
        if (!isChecked) {
          void backgroundApiProxy.serviceHyperliquidReferral.snoozeReferralBanner(
            { userAddress: accountAddress },
          );
        } else {
          void backgroundApiProxy.simpleDb.perp.setReferralBannerSnoozedUntil(
            accountAddress,
            0,
          );
        }
      }
    },
    [setIsReferralChecked, accountAddress],
  );

  const dappApprove = useDappApproveAction({
    id: sourceInfo?.id ?? '',
    closeWindowAfterResolved: true,
  });

  const handleSignMessage = useCallback(
    async (close?: (extra?: { flag?: string }) => void) => {
      if (isMessageSignerBlocked) return;
      if (sourceInfo) {
        const walletId = accountUtils.getWalletIdFromAccountId({
          accountId,
        });
        if (
          !skipBackupCheck &&
          (await backgroundApiProxy.serviceAccount.checkIsWalletNotBackedUp({
            walletId,
          }))
        ) {
          return;
        }
      }

      setIsLoading(true);
      try {
        if (
          unsignedMessage.type === EMessageTypesEth.ETH_SIGN ||
          unsignedMessage.type === EMessageTypesEth.PERSONAL_SIGN
        ) {
          await validateSignMessageData(unsignedMessage, network?.impl);
        }
        if (unsignedMessage.type === EMessageTypesEth.TYPED_DATA_V1) {
          await validateTypedSignMessageDataV1(unsignedMessage, network?.impl);
        }
        if (
          unsignedMessage.type === EMessageTypesEth.TYPED_DATA_V3 ||
          unsignedMessage.type === EMessageTypesEth.TYPED_DATA_V4
        ) {
          await validateTypedSignMessageDataV3V4(
            unsignedMessage,
            networkUtils.getNetworkChainId({ networkId }),
            network?.impl,
          );
        }
      } catch (e: any) {
        isSubmitted.current = false;
        setIsLoading(false);
        onFail?.(e);
        dappApprove?.reject({ error: e });
        close?.();
        return;
      }

      try {
        const { signature: result, history } =
          await backgroundApiProxy.serviceSend.signMessageWithHistory({
            unsignedMessage: originalUnsignedMessage ?? unsignedMessage,
            ...(originalUnsignedMessage && {
              confirmedMessage: unsignedMessage.message,
            }),
            networkId,
            accountId,
          });

        // Bind referral code BEFORE resolving dappApprove
        // This ensures the referral binding completes before the window closes
        if (isReferralChecked && shouldShowReferralCheckbox) {
          try {
            await bindReferralCodeAfterSign();
          } catch (e) {
            // Silent failure - don't affect signing result
            console.warn(
              '[HyperliquidReferral] Failed to bind referral code:',
              e,
            );
          }
        }

        void dappApprove.resolve({
          result,
        });
        isSubmitted.current = true;

        try {
          await backgroundApiProxy.serviceSignature.addItemFromSignMessage({
            networkId,
            accountId,
            ...history,
            sourceInfo,
          });
        } catch {
          // noop
        }

        try {
          if (accountUtils.isQrAccount({ accountId })) {
            navigation.popStack();
          }

          Toast.success({
            title: intl.formatMessage({
              id: ETranslations.feedback_sign_success,
            }),
          });
          close?.({ flag: EDAppModalPageStatus.Confirmed });
        } finally {
          // Resolve the caller only after close() has been issued. The
          // history write above yields to the event loop, so firing onSuccess
          // before it lets a caller that re-shows its own UI on success (the
          // WalletConnect Pay host dialog) stack over this page until close()
          // runs. TxConfirmActions avoids this by popping synchronously right
          // after onSuccess; this path awaits in between, so order it after
          // close. The finally keeps the caller's promise settling even if
          // one of the statements above ever throws: isSubmitted is already
          // set, so the unmount onCancel fallback would not fire either.
          onSuccess?.(result);
        }
      } finally {
        setIsLoading(false);
      }
    },
    [
      isMessageSignerBlocked,
      sourceInfo,
      accountId,
      skipBackupCheck,
      unsignedMessage,
      originalUnsignedMessage,
      network?.impl,
      networkId,
      onFail,
      dappApprove,
      onSuccess,
      intl,
      navigation,
      isReferralChecked,
      shouldShowReferralCheckbox,
      bindReferralCodeAfterSign,
    ],
  );

  const isSecurityCheckPending = securityCheckConfirmation === 'pending';
  const showTakeRiskAlert =
    !walletInternalSign && securityCheckConfirmation === 'risk';

  const cancelCalledRef = useRef(false);
  const onCancelOnce = useCallback(() => {
    if (cancelCalledRef.current) {
      return;
    }
    cancelCalledRef.current = true;
    onCancel?.();
  }, [onCancel]);

  const handleOnCancel = useCallback(
    (close: () => void, closePageStack: () => void) => {
      dappApprove.reject();
      if (!sourceInfo) {
        closePageStack();
      } else {
        close();
      }
      onCancelOnce();
    },
    [dappApprove, onCancelOnce, sourceInfo],
  );

  usePageUnMounted(() => {
    if (!isSubmitted.current) {
      onCancelOnce();
    }
  });

  const { pop } = usePageNavigation();
  const guard = useSignGuardFooter({
    verdict: signGuardVerdict,
    isPending: isSecurityCheckPending,
    isLoading: Boolean(isPageLoading),
    requestKey: String(sourceInfo?.id ?? ''),
    isInFront: !isInPlacePageOpen,
  });
  const { isAccepted: isTicked, setAccepted: setTicked } =
    useScopedAcknowledgement(guard.key);
  const handleGuardedSign = () => {
    // Whatever the button shows, nothing is signed before the check has ended and what it found is accepted.
    if (
      guard.isChecking ||
      guard.isWaiting ||
      (guard.isTickNeeded && !isTicked)
    ) {
      return;
    }
    void handleSignMessage(pop);
  };
  const referral = shouldShowReferralCheckbox ? (
    <Checkbox
      testID={SignatureConfirmTestIDs.MessageConfirmReferralCheckbox}
      label={intl.formatMessage({
        id: ETranslations.wallet_use_onekey_hl_discount,
      })}
      value={isReferralChecked}
      onChange={handleReferralCheckboxChange}
    />
  ) : null;
  const shownPage = isInPlacePageOpen ? 'message' : 'request';
  const guardFooter = useSignGuardPushFooter({
    page: shownPage,
    isWide: isWide && !guard.isCard,
    renderButton: (page) =>
      page === 'message' ? undefined : (
        <SignGuardFooter
          state={guard}
          // A watch-only account can't sign; the button says so before the tap (S5.3).
          label={confirmLabel}
          glyph={confirmGlyph}
          isInternalRequest={!sourceInfo?.origin}
          isSending={isLoading}
          isBlocked={
            isWatchOnly ||
            Boolean(props.isWalletNotBackedUp) ||
            Boolean(isMessageSignerBlocked)
          }
          isTicked={isTicked}
          tickTestID={SignatureConfirmTestIDs.MessageConfirmRiskCheckbox}
          onTick={setTicked}
          extra={guard.isCard ? referral : undefined}
          onConfirm={handleGuardedSign}
          onReject={handleOnCancel}
        />
      ),
  });
  const isCardShown = guard.isCard && !isInPlacePageOpen;
  const confirmFooterOverProps = useConfirmFooterOverProps({
    hasButton: guardFooter.hasButton,
  });

  if (isNewLayout) {
    return (
      <Page.Footer
        disableKeyboardAnimation
        testID={SignatureConfirmTestIDs.MessageConfirmFooter}
      >
        <Page.FooterActions
          testID={SignatureConfirmTestIDs.MessageConfirmActions}
          {...confirmSheetFooterProps}
          {...confirmModalFooterProps}
          {...confirmFooterOverProps}
          // A card stands over the page; the plain footer, and a page whose button waits for the sheet to fit it, don't.
          {...(isCardShown || guardFooter.isClear
            ? { bg: '$transparent' }
            : null)}
          // ✕ in the header rejects when the button stands alone.
          confirmButton={guardFooter.button}
        >
          <ConfirmFooterBox
            page={shownPage}
            isCard={isCardShown}
            isGrowing={guard.isGrowing}
            cardTop={getSignGuardCardTop(isWide)}
            isAboutRow={guard.hasFlaggedRow}
          />
          <SignGuardHeard words={guard.heard} isRed={guard.isRed} />
          <ConfirmSheetFooterCurtain />
          {guard.isCard ? null : (
            <Stack gap="$3" flexShrink={1}>
              {referral}
            </Stack>
          )}
        </Page.FooterActions>
      </Page.Footer>
    );
  }

  return (
    <Page.Footer
      disableKeyboardAnimation
      testID={SignatureConfirmTestIDs.MessageConfirmFooter}
    >
      <Page.FooterActions
        testID={SignatureConfirmTestIDs.MessageConfirmActions}
        onConfirmText={intl.formatMessage({
          id: ETranslations.dapp_connect_confirm,
        })}
        onConfirm={(params) => handleSignMessage(params)}
        onCancel={handleOnCancel}
        confirmButtonProps={{
          loading: isLoading,
          disabled:
            isMessageSignerBlocked ||
            isSecurityCheckPending ||
            (showTakeRiskAlert && !continueOperate),
          variant: showTakeRiskAlert ? 'destructive' : 'primary',
        }}
      >
        <Stack gap="$3" flexShrink={1}>
          {showTakeRiskAlert ? (
            <Checkbox
              testID={SignatureConfirmTestIDs.MessageConfirmRiskCheckbox}
              label={intl.formatMessage({
                id: ETranslations.dapp_connect_proceed_at_my_own_risk,
              })}
              value={continueOperate}
              onChange={(checked) => {
                const isChecked = !!checked;
                setSecurityCheckAccepted(isChecked);
              }}
            />
          ) : null}
          {referral}
        </Stack>
      </Page.FooterActions>
    </Page.Footer>
  );
}

export default memo(MessageConfirmActions);
