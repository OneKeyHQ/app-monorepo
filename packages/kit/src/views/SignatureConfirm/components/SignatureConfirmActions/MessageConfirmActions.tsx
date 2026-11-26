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
import type { IOneKeyError } from '@onekeyhq/shared/src/errors/types/errorTypes';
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
import { useConfirmModalFooterProps } from '../ConfirmSheet/ConfirmModalSize';
import {
  ConfirmSheetFooterCurtain,
  useConfirmSheetFooterProps,
} from '../ConfirmSheet/ConfirmSheetHeight';
import { SignGuardConfirmButton } from '../SignatureConfirmPage/SignGuardButton';
import {
  SIGN_GUARD_FINDING_SURFACE,
  SignGuardFindingFooter,
} from '../SignatureConfirmPage/SignGuardFindingFooter';
import {
  showSignGuardNotSent,
  useSignGuardHardwareCancel,
  useSignGuardWait,
} from '../SignatureConfirmPage/signGuardTiming';
import { useSignGuardPreviousSurface } from '../SignatureConfirmPage/SignGuardWords';

import { useConfirmGlyph } from './useConfirmGlyph';

import type {
  ISecurityCheckConfirmation,
  ISecurityCheckStatus,
} from '../SecurityCheckCard';
import type { ISignGuardSurface } from '../SignatureConfirmPage/SignGuardWords';
import type { ISignGuardFooterState } from '../SignatureConfirmPage/useSignGuardDetails';

type IProps = {
  accountId: string;
  networkId: string;
  unsignedMessage: IUnsignedMessage;
  // A site's message from a wallet that isn't backed up waits for the backup (S5.2).
  isWalletNotBackedUp?: boolean;
  securityCheckConfirmation: ISecurityCheckConfirmation;
  securityCheckAcknowledgementKey: string;
  securityCheckStatus?: ISecurityCheckStatus;
  // The new confirm page: one button carries SignGuard's check.
  isNewLayout?: boolean;
  // The message is still being read: the button waits, so nothing is signed before it is on screen.
  isPageLoading?: boolean;
  // The message is open in place of the request (S7.3): the page has no button until ‹ brings the request back.
  isInPlacePageOpen?: boolean;
  signGuard?: ISignGuardFooterState;
  // What there is to accept so far, so a confirmed request still waiting for the check can tell a new finding.
  securityCheckRiskKey?: string;
  // The check ran past its limit: the button confirms as usual while it carries on.
  isSignGuardPastLimit?: boolean;
  sourceInfo?: IDappSourceInfo;
  walletInternalSign?: boolean;
  skipBackupCheck?: boolean;
  onSuccess?: (result: string) => void;
  onFail?: (error: Error) => void;
  onCancel?: () => void;
};

function MessageConfirmActions(props: IProps) {
  // In the confirm sheet, iOS keeps the bottom inset under the page; the footer only adds what that leaves short.
  const confirmSheetFooterProps = useConfirmSheetFooterProps();
  // In the desktop modal the footer's button sits at its right.
  const confirmModalFooterProps = useConfirmModalFooterProps(
    Boolean(props.isNewLayout),
  );
  const {
    accountId,
    networkId,
    unsignedMessage,
    securityCheckConfirmation,
    securityCheckAcknowledgementKey,
    securityCheckStatus,
    isNewLayout,
    isPageLoading,
    isInPlacePageOpen,
    signGuard,
    securityCheckRiskKey,
    isSignGuardPastLimit,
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
        const result = await backgroundApiProxy.serviceSend.signMessage({
          unsignedMessage,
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
            message: unsignedMessage.message,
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
      sourceInfo,
      accountId,
      skipBackupCheck,
      unsignedMessage,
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

  // A risk to accept goes through SignGuard's own footer; without its finding the page keeps today's buttons.
  const isGuardButton =
    Boolean(isNewLayout) && (!showTakeRiskAlert || Boolean(signGuard));
  const { pop } = usePageNavigation();

  const waitForSignGuard = useSignGuardWait({
    isEnabled: Boolean(isNewLayout),
    isChecking: isSecurityCheckPending,
    riskKey: securityCheckRiskKey ?? '',
    findingKind: signGuard?.finding.kind,
  });
  // The request waits for SignGuard behind the button's spinner; a stop leaves the button on the finding it names.
  const [isAwaitingSignGuard, setIsAwaitingSignGuard] = useState(false);
  // A hardware wallet's signature that went on with the check still running is cancelled on the device by a finding
  // (S3.2).
  const takeSignGuardCancel = useSignGuardHardwareCancel({
    isEnabled:
      Boolean(isNewLayout) &&
      (accountUtils.isHwAccount({ accountId }) ||
        accountUtils.isQrAccount({ accountId })),
    isSigning: isLoading,
    riskKey: securityCheckRiskKey ?? '',
    // A site that turns out unverified while the device asks cancels it there too: an order has no look before the tap.
    findingKind: signGuard?.finding.isSiteUnverified
      ? 'warning'
      : signGuard?.finding.kind,
  });
  const handleGuardedSign = useCallback(async () => {
    setIsAwaitingSignGuard(true);
    try {
      // Confirmed while SignGuard's check still runs (past its limit): the signature waits for it, and a finding stops it.
      const { isStopped, findingKind } = await waitForSignGuard();
      if (isStopped) {
        showSignGuardNotSent(intl, findingKind);
        return;
      }
      if (cancelCalledRef.current) {
        return;
      }
      try {
        await handleSignMessage(pop);
      } catch (error) {
        // Cancelled on the device for a finding: not signed, and the request stays for it (S3.3).
        const cancelledFor = takeSignGuardCancel();
        if (!cancelledFor) {
          throw error;
        }
        (error as IOneKeyError).autoToast = false;
        showSignGuardNotSent(intl, cancelledFor);
      }
    } finally {
      setIsAwaitingSignGuard(false);
    }
  }, [handleSignMessage, intl, pop, takeSignGuardCancel, waitForSignGuard]);
  const isGuardSending = isLoading || isAwaitingSignGuard;
  // An unfinished check that ends with nothing found, its details still open, confirms as usual from there; one whose site
  // check didn't answer never ends.
  const isIncompleteDone =
    signGuard?.finding.kind === 'incomplete' &&
    !signGuard.finding.isSiteUnverified &&
    !signGuard.finding.isSiteUnanswered &&
    !isSecurityCheckPending;
  const isFindingShown = Boolean(
    signGuard && !isGuardSending && !isIncompleteDone,
  );
  // A finding takes over whatever button was on screen, and eases from its surface.
  let guardSurface: ISignGuardSurface = 'waiting';
  if (isFindingShown && signGuard) {
    // A malicious finding's details put Reject, on the action's surface, where its light red button was.
    guardSurface =
      signGuard.finding.kind === 'critical' && signGuard.isDetailsOpen
        ? 'action'
        : SIGN_GUARD_FINDING_SURFACE[signGuard.finding.kind];
  } else if (
    isGuardSending ||
    isSignGuardPastLimit ||
    !isSecurityCheckPending
  ) {
    guardSurface = 'action';
  }
  const previousGuardSurface = useSignGuardPreviousSurface(guardSurface);

  const renderGuardButton = () => {
    if (isInPlacePageOpen) {
      return undefined;
    }
    if (isFindingShown && signGuard) {
      return (
        <SignGuardFindingFooter
          // Each new risk is a new button: it eases in afresh and ignores taps for a moment.
          key={securityCheckRiskKey}
          finding={signGuard.finding}
          isDetailsOpen={signGuard.isDetailsOpen}
          hasLooked={signGuard.hasLooked}
          isStatementTicked={signGuard.isStatementTicked}
          goAheadSlot={signGuard.goAheadSlot}
          setGoAhead={signGuard.setGoAhead}
          isBlocked={false}
          enteredFrom={previousGuardSurface}
          onOpenDetails={signGuard.onOpenDetails}
          onConfirm={() => {
            // The hold is the acceptance.
            setSecurityCheckAccepted(true);
            void handleGuardedSign();
          }}
          onReject={handleOnCancel}
        />
      );
    }
    return (
      <SignGuardConfirmButton
        // A watch-only account can't sign; the button says so before the tap (S5.3).
        label={confirmLabel}
        glyph={confirmGlyph}
        isChecking={isSecurityCheckPending}
        isLoading={Boolean(isPageLoading)}
        isInternalRequest={!sourceInfo?.origin}
        isPastCheckLimit={Boolean(isSignGuardPastLimit)}
        isNothingFound={securityCheckStatus === 'success'}
        isSending={isGuardSending}
        isBlocked={isWatchOnly || Boolean(props.isWalletNotBackedUp)}
        onConfirm={() => {
          void handleGuardedSign();
        }}
      />
    );
  };

  return (
    <Page.Footer
      disableKeyboardAnimation
      testID={SignatureConfirmTestIDs.MessageConfirmFooter}
    >
      <Page.FooterActions
        testID={SignatureConfirmTestIDs.MessageConfirmActions}
        {...confirmSheetFooterProps}
        {...confirmModalFooterProps}
        onConfirmText={intl.formatMessage({
          id: ETranslations.dapp_connect_confirm,
        })}
        onConfirm={
          isGuardButton ? undefined : (params) => handleSignMessage(params)
        }
        // ✕ in the header rejects when the button stands alone.
        onCancel={isGuardButton ? undefined : handleOnCancel}
        confirmButton={isGuardButton ? renderGuardButton() : undefined}
        confirmButtonProps={
          isGuardButton
            ? undefined
            : {
                loading: isLoading,
                disabled:
                  isSecurityCheckPending ||
                  (showTakeRiskAlert && !continueOperate),
                variant: showTakeRiskAlert ? 'destructive' : 'primary',
              }
        }
      >
        <ConfirmSheetFooterCurtain />
        <Stack gap="$3" flexShrink={1}>
          {showTakeRiskAlert && !isGuardButton ? (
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
          {shouldShowReferralCheckbox ? (
            <Checkbox
              testID={SignatureConfirmTestIDs.MessageConfirmReferralCheckbox}
              label={intl.formatMessage({
                id: ETranslations.wallet_use_onekey_hl_discount,
              })}
              value={isReferralChecked}
              onChange={handleReferralCheckboxChange}
            />
          ) : null}
        </Stack>
      </Page.FooterActions>
    </Page.Footer>
  );
}

export default memo(MessageConfirmActions);
