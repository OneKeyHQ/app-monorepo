import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';

import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  Dialog,
  Icon,
  Select,
  SizableText,
  Skeleton,
  Toast,
  XStack,
  YStack,
  useDialogInstance,
} from '@onekeyhq/components';
import type { IOnDialogConfirm } from '@onekeyhq/components/src/composite/Dialog/type';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { WalletAvatar } from '@onekeyhq/kit/src/components/WalletAvatar/WalletAvatar';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import type { INavigationToMessageConfirmParams } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import type { OneKeyError } from '@onekeyhq/shared/src/errors';
import { EOneKeyErrorClassNames } from '@onekeyhq/shared/src/errors/types/errorTypes';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type {
  IInviteCodeLookupResult,
  IInvitePostConfig,
} from '@onekeyhq/shared/src/referralCode/type';
import {
  EAccountManagerStacksRoutes,
  EModalRoutes,
} from '@onekeyhq/shared/src/routes';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import {
  useFetchWalletsWithBoundStatus,
  useWalletBoundReferralCode,
} from '../../hooks/useWalletBoundReferralCode';
import {
  isBindWindowExpiredError,
  isSelectableToBind,
} from '../../hooks/useWalletBoundReferralCode/referralBindStatusUtils';
import { useAddReferralEvmAddress } from '../../hooks/useWalletBoundReferralCode/useAddReferralEvmAddress';
import { ReferFriendsTestIDs } from '../../testIDs';
import { formatInviteeDiscountFromConfig } from '../../utils';
import { collapseNicknameMask } from '../../utils/inviterNickname';

import {
  holdPerpsInviteForNewWallet,
  saveAcceptedPerpsInvite,
} from './acceptedPerpsInvite';
import { getAcceptInviteViewState } from './getAcceptInviteViewState';
import { InviterAvatar } from './InviterAvatar';
import {
  getInviteeDiscountToPromise,
  shownRateReducer,
} from './inviteRebatePromise';

import type { IAcceptInviteViewState } from './getAcceptInviteViewState';
import type { IWalletWithReferralBindStatus } from '../../hooks/useWalletBoundReferralCode/useFetchWalletsWithBoundStatus';

function useWalletStatusLabel() {
  const intl = useIntl();
  return useCallback(
    (status: IWalletWithReferralBindStatus['status']) => {
      switch (status) {
        case 'bound':
          return intl.formatMessage({
            id: ETranslations.referral_wallet_bind_code_finish,
          });
        case 'expired':
          return intl.formatMessage({
            id: ETranslations.referral_not_applicable,
          });
        case 'unknown':
          return intl.formatMessage({ id: ETranslations.global_unknown });
        case 'noAddress':
          return intl.formatMessage({ id: ETranslations.wallet_no_address });
        default:
          return undefined;
      }
    },
    [intl],
  );
}

function DetailRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <XStack ai="center" jc="space-between" gap="$4" minHeight="$10">
      <SizableText size="$bodyMd" color="$textSubdued" flexShrink={0}>
        {label}
      </SizableText>
      {children}
    </XStack>
  );
}

// The check of a shown rate after opening waits for a slow answer, so a
// rate paused meanwhile is still withdrawn rather than kept on a timeout.
const RATE_RECHECK_TIMEOUT_MS = 30_000;

export type IAcceptInviteCloseGuard = {
  // Set while a bind is in flight; the dialog refuses to close meanwhile, so
  // an accept cannot be half-declined by a swipe or the close button.
  isBinding: boolean;
  // Set as soon as the dialog starts to close, before it unmounts.
  isClosing?: boolean;
};

// A dead code: no wallet or rate to read, so none of the bind hooks mount.
export function InvalidInviteDialogContent({
  referralCode,
}: {
  referralCode: string;
}) {
  const intl = useIntl();
  return (
    <>
      <Dialog.Header
        icon="BrokenLinkOutline"
        title={intl.formatMessage({
          id: ETranslations.referral_accept_invite_invalid__title,
        })}
      />
      {/* In the body rather than the header: an empty body would still add
          its bottom padding above the button. Pulled up to sit where a
          header description would. */}
      <Dialog.Description mt="$-3.5">
        {intl.formatMessage(
          { id: ETranslations.referral_accept_invite_invalid__desc },
          { code: referralCode },
        )}
      </Dialog.Description>
      <Dialog.Footer
        showCancelButton={false}
        onConfirmText={intl.formatMessage({
          id: ETranslations.global_continue,
        })}
      />
    </>
  );
}

export function AcceptInviteDialogContent({
  referralCode,
  isPerpsInvite,
  lookup,
  initialPostConfig,
  initialWalletId,
  closeGuard,
  onReopen,
}: {
  referralCode: string;
  // The link opened Perps: a bound invite also stores the code for Perps.
  isPerpsInvite: boolean;
  // Read before the dialog opens, so the header is final on first paint.
  lookup: IInviteCodeLookupResult;
  initialPostConfig: IInvitePostConfig | undefined;
  // The wallet to start on, when it can be selected.
  initialWalletId?: string;
  closeGuard: IAcceptInviteCloseGuard;
  // Opens the same invite again on this wallet, after the dialog stepped aside.
  onReopen: (walletId: string) => void;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const dialogInstance = useDialogInstance();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { confirmBindReferralCode } = useWalletBoundReferralCode();
  const getWalletStatusLabel = useWalletStatusLabel();

  // Read from the server just before opening (never the cache, which can
  // hold a rate the server has paused), so the header is final on first
  // paint. A later refresh may only change or withdraw a line already shown.
  const [{ postConfig }, dispatchRate] = useReducer(shownRateReducer, {
    postConfig: initialPostConfig,
    updatedMeanwhile: false,
  });
  // Once per dialog, not per effect run (strict mode runs effects twice).
  const shouldRecheckRateRef = useRef(
    Boolean(getInviteeDiscountToPromise(initialPostConfig)),
  );
  useEffect(() => {
    const onUpdated = (config: IInvitePostConfig) => {
      dispatchRate({ type: 'updated', config });
    };
    appEventBus.on(EAppEventBusNames.ReferralPostConfigUpdated, onUpdated);
    // The rate may have been read a while ago (the dialog can wait behind
    // other overlays): check a shown rate once more, letting a slow answer
    // through. An answer arrives through the event above; a check that fails
    // withdraws the line unless a newer config arrived meanwhile.
    if (shouldRecheckRateRef.current) {
      shouldRecheckRateRef.current = false;
      void backgroundApiProxy.serviceReferralCode
        .fetchLatestPostConfigQuietly({ timeout: RATE_RECHECK_TIMEOUT_MS })
        .catch(() => undefined)
        .then((config) => {
          dispatchRate({ type: 'rechecked', config });
        });
    }
    return () => {
      appEventBus.off(EAppEventBusNames.ReferralPostConfigUpdated, onUpdated);
    };
  }, []);
  const { walletsWithStatus, isWalletReadFailed, refreshWalletsWithStatus } =
    useFetchWalletsWithBoundStatus();

  const [pickedWalletId, setPickedWalletId] = useState(initialWalletId);
  // Tied to the wallet it was about: a refresh can move the selection or
  // leave nothing to bind, and the message must not outlive that.
  const [bindError, setBindError] = useState<
    { walletId: string; message: string } | undefined
  >();
  // State alone lets two taps in one frame both start a bind.
  const isBindingRef = useRef(false);
  const [isBinding, setIsBinding] = useState(false);

  // A refresh after a failed bind keeps the previous list until it answers.
  const viewState: IAcceptInviteViewState = useMemo(
    () =>
      getAcceptInviteViewState({
        validity: lookup.validity,
        walletsWithStatus,
        isWalletReadFailed,
        pickedWalletId,
        activeWalletId: activeAccount?.wallet?.id,
      }),
    [
      activeAccount?.wallet?.id,
      isWalletReadFailed,
      lookup.validity,
      pickedWalletId,
      walletsWithStatus,
    ],
  );

  // Read together with the wallet's status, so it always belongs to the
  // selected wallet and a ready dialog always has an account to sign with.
  const walletInfo =
    viewState.kind === 'ready' ? viewState.walletInfo : undefined;
  const walletToAddAddress =
    viewState.kind === 'needsAddress' ? viewState.wallet : undefined;
  const selectedWallet = walletInfo?.wallet ?? walletToAddAddress;
  const selectedWalletId = selectedWallet?.id;
  const { navigationToMessageConfirmAsync } = useSignatureConfirm({
    accountId: walletInfo?.accountId ?? '',
    networkId: walletInfo?.networkId ?? '',
  });

  const walletItems = useMemo(
    () =>
      (walletsWithStatus ?? []).map((item) => ({
        label: item.wallet.name,
        value: item.wallet.id,
        leading: <WalletAvatar wallet={item.wallet} size="$6" />,
        description: getWalletStatusLabel(item.status),
        disabled: !isSelectableToBind(item.status),
      })),
    [getWalletStatusLabel, walletsWithStatus],
  );

  const handleAccept: IOnDialogConfirm = useCallback(
    async ({ preventClose }) => {
      if (!walletInfo || isBindingRef.current) {
        preventClose();
        return;
      }
      isBindingRef.current = true;
      closeGuard.isBinding = true;
      setIsBinding(true);
      setBindError(undefined);
      defaultLogger.referral.page.clickAcceptInviteButton({
        referralCode,
        acceptMethod: 'local_app',
      });
      const userRejectedMessage = intl.formatMessage({
        id: ETranslations.feedback_user_rejected,
      });
      // Hardware wallets, or an HD wallet without a cached password, sign on
      // the message confirm page. It opens beneath this global dialog, so the
      // dialog steps aside first and the outcome is reported by toast.
      let isDialogClosed = false;
      const confirmMessageAfterClosingDialog = async (
        params: INavigationToMessageConfirmParams,
      ) => {
        isDialogClosed = true;
        closeGuard.isBinding = false;
        await dialogInstance.close();
        return navigationToMessageConfirmAsync(params);
      };
      try {
        const { address } = walletInfo;
        await confirmBindReferralCode({
          referralCode,
          walletInfo,
          source: 'invite_link',
          navigationToMessageConfirmAsync: confirmMessageAfterClosingDialog,
          suppressErrorToast: true,
          onBound: isPerpsInvite
            ? () => saveAcceptedPerpsInvite({ referralCode, address })
            : undefined,
        });
        try {
          await backgroundApiProxy.serviceReferralCode.consumeInstallReferralIfBound(
            { referralCode },
          );
        } catch {
          // Worst case the install-referrer invite is offered once more.
        }
      } catch (e) {
        const err = e as OneKeyError<unknown, { messageId?: string }>;
        const message = isBindWindowExpiredError(err)
          ? intl.formatMessage({
              id: ETranslations.referral_not_applicable_desc,
            })
          : err?.message;
        const isServerRejection =
          err?.className === EOneKeyErrorClassNames.OneKeyServerApiError;
        const bindingWalletId = walletInfo.walletId;
        // Cancelling the signature is a decision, not a failure.
        const isUserCancel =
          message === userRejectedMessage ||
          errorToastUtils.isUserCancelStyleError(e);
        if (!isDialogClosed && isServerRejection && message) {
          // Shown next to the button; the list may be stale too (bound
          // elsewhere, or the window closed), so read it again.
          setBindError({ walletId: bindingWalletId, message });
          void refreshWalletsWithStatus();
        } else if (message && !isUserCancel) {
          Toast.error({ title: message });
        }
        preventClose();
      } finally {
        isBindingRef.current = false;
        closeGuard.isBinding = false;
        setIsBinding(false);
      }
    },
    [
      closeGuard,
      confirmBindReferralCode,
      dialogInstance,
      intl,
      isPerpsInvite,
      navigationToMessageConfirmAsync,
      referralCode,
      refreshWalletsWithStatus,
      walletInfo,
    ],
  );

  const { addEvmAddress, isAdding: isAddingAddress } =
    useAddReferralEvmAddress();
  const handleAddAddress: IOnDialogConfirm = useCallback(
    async ({ preventClose }) => {
      if (walletToAddAddress) {
        // Creating the address can open a page (a Keystone scan), which this
        // global dialog would cover: it steps aside first, like for a
        // signature, and the invite comes back on the same wallet whether the
        // address was added or not.
        let isDialogClosed = false;
        await addEvmAddress({
          wallet: walletToAddAddress,
          // Closing the dialog declines: nothing is added or opened again.
          isActive: () => !closeGuard.isClosing,
          beforeCreate: async () => {
            isDialogClosed = true;
            await dialogInstance.close();
          },
        });
        if (isDialogClosed) {
          onReopen(walletToAddAddress.id);
        }
      }
      preventClose();
    },
    [addEvmAddress, closeGuard, dialogInstance, onReopen, walletToAddAddress],
  );

  const handleCreateWallet: IOnDialogConfirm = useCallback(
    async ({ close }) => {
      // No wallet here can take the invite. The wallet created next may bind
      // it from its own invite dialog, which then stores a Perps link's code.
      holdPerpsInviteForNewWallet(isPerpsInvite ? referralCode : undefined);
      await close();
      navigation.pushModal(EModalRoutes.AccountManagerStacks, {
        screen: EAccountManagerStacksRoutes.AccountSelectorStack,
        params: {
          num: 0,
          sceneName: EAccountSelectorSceneName.home,
          sceneUrl: '',
          editable: true,
        },
      });
    },
    [isPerpsInvite, navigation, referralCode],
  );

  const handleRetry: IOnDialogConfirm = useCallback(
    async ({ preventClose }) => {
      // Settling the confirm only after the read keeps the button loading.
      try {
        await refreshWalletsWithStatus();
      } finally {
        preventClose();
      }
    },
    [refreshWalletsWithStatus],
  );

  // --- Header ---
  // Most inviters keep their profile private, so the gift version is the
  // usual one: same icon size and rhythm as the inviter's avatar.
  const nickname = lookup.profile?.nickname?.trim();
  const inviterName = nickname ? collapseNicknameMask(nickname) : undefined;
  const inviteeDiscount = getInviteeDiscountToPromise(postConfig);
  const header = (
    <Dialog.Header
      icon={lookup.profile ? undefined : 'GiftOutline'}
      tone="success"
      renderIcon={
        lookup.profile ? (
          <InviterAvatar avatar={lookup.profile.avatar} />
        ) : undefined
      }
      title={
        inviterName
          ? intl.formatMessage(
              { id: ETranslations.referral_accept_invite_from__title },
              { name: inviterName },
            )
          : intl.formatMessage({
              id: ETranslations.referral_accept_invite__title,
            })
      }
      description={
        inviteeDiscount
          ? intl.formatMessage(
              { id: ETranslations.referral_accept_invite__desc },
              { amount: formatInviteeDiscountFromConfig(inviteeDiscount) },
            )
          : undefined
      }
    />
  );

  // --- Body and footer ---
  let walletValue: React.ReactNode = null;
  let notice: string | undefined;
  let footer: React.ReactElement;
  switch (viewState.kind) {
    case 'loading':
      walletValue = <Skeleton.BodyMd />;
      footer = (
        <Dialog.Footer
          showCancelButton={false}
          onConfirmText={intl.formatMessage({
            id: ETranslations.referral_accept_invite__action,
          })}
          confirmButtonProps={{ disabled: true, loading: true }}
        />
      );
      break;
    case 'noWallet':
    case 'allBound':
    case 'notApplicable': {
      const noticeIds = {
        noWallet: ETranslations.referral_apply_code_no_wallet_desc,
        allBound: ETranslations.referral_apply_code_all_bound,
        // Past the window, possibly with others already bound: one notice
        // that covers both reasons.
        notApplicable:
          ETranslations.referral_accept_invite_no_eligible_wallet__desc,
      } as const;
      notice = intl.formatMessage({ id: noticeIds[viewState.kind] });
      footer = (
        <Dialog.Footer
          showCancelButton={false}
          onConfirm={handleCreateWallet}
          onConfirmText={intl.formatMessage({
            id: ETranslations.global_create_wallet,
          })}
        />
      );
      break;
    }
    case 'statusUnavailable':
    case 'walletsUnavailable':
      notice = intl.formatMessage({
        id:
          viewState.kind === 'statusUnavailable'
            ? ETranslations.global_network_error
            : ETranslations.referral_accept_invite_wallets_load_failed__msg,
      });
      footer = (
        <Dialog.Footer
          showCancelButton={false}
          onConfirm={handleRetry}
          onConfirmText={intl.formatMessage({ id: ETranslations.global_retry })}
        />
      );
      break;
    case 'needsAddress':
    case 'ready':
    default: {
      const canPickWallet = walletItems.length > 1;
      const trigger = (
        <XStack
          ai="center"
          gap="$2"
          minWidth={0}
          flexShrink={1}
          py="$1"
          px="$2"
          mr="$-2"
          borderRadius="$2"
          borderCurve="continuous"
          {...(canPickWallet
            ? {
                hoverStyle: { bg: '$bgHover' },
                pressStyle: { bg: '$bgActive' },
              }
            : null)}
        >
          <WalletAvatar wallet={selectedWallet} size="$6" />
          <SizableText size="$bodyMdMedium" numberOfLines={1} flexShrink={1}>
            {selectedWallet?.name}
          </SizableText>
          {canPickWallet ? (
            <Icon
              name="ChevronDownSmallOutline"
              size="$5"
              color="$iconSubdued"
              flexShrink={0}
            />
          ) : null}
        </XStack>
      );
      walletValue = canPickWallet ? (
        <Select
          testID={ReferFriendsTestIDs.acceptInviteWalletSelect}
          title={intl.formatMessage({ id: ETranslations.global_select_wallet })}
          items={walletItems}
          value={selectedWalletId}
          disabled={isBinding || isAddingAddress}
          onChange={(walletId) => {
            if (typeof walletId === 'string') {
              setPickedWalletId(walletId);
              setBindError(undefined);
            }
          }}
          renderTrigger={() => trigger}
        />
      ) : (
        trigger
      );
      if (walletToAddAddress) {
        notice = intl.formatMessage({ id: ETranslations.wallet_no_address });
        footer = (
          <Dialog.Footer
            showCancelButton={false}
            onConfirm={handleAddAddress}
            onConfirmText={intl.formatMessage({
              id: ETranslations.referral_add_eth_address__action,
            })}
            confirmButtonProps={{ loading: isAddingAddress }}
          />
        );
        break;
      }
      footer = (
        <Dialog.Footer
          showCancelButton={false}
          onConfirm={handleAccept}
          onConfirmText={intl.formatMessage({
            id: ETranslations.referral_accept_invite__action,
          })}
          confirmButtonProps={{
            testID: ReferFriendsTestIDs.acceptBtn,
            disabled: !walletInfo,
          }}
        />
      );
    }
  }

  return (
    <>
      {header}
      <YStack gap="$3">
        <YStack
          px="$4"
          py="$1"
          borderRadius="$3"
          borderCurve="continuous"
          borderWidth={StyleSheet.hairlineWidth}
          borderColor="$borderSubdued"
          bg="$bgSubdued"
        >
          <DetailRow
            label={intl.formatMessage({ id: ETranslations.referral_your_code })}
          >
            <SizableText size="$bodyMdMedium" numberOfLines={1}>
              {referralCode}
            </SizableText>
          </DetailRow>
          {walletValue ? (
            <DetailRow
              label={intl.formatMessage({
                id: ETranslations.referral_wallet_code_wallet,
              })}
            >
              {walletValue}
            </DetailRow>
          ) : null}
        </YStack>
        {notice ? (
          <SizableText size="$bodyMd" color="$textSubdued">
            {notice}
          </SizableText>
        ) : null}
        {bindError &&
        viewState.kind === 'ready' &&
        bindError.walletId === viewState.walletId ? (
          <SizableText size="$bodyMd" color="$textCritical">
            {bindError.message}
          </SizableText>
        ) : null}
        {/* Kept while the wallets load, so the dialog does not grow when
            they arrive. */}
        {viewState.kind === 'ready' || viewState.kind === 'loading' ? (
          <SizableText size="$bodySm" color="$textSubdued">
            {intl.formatMessage({ id: ETranslations.referral_apply_code_desc })}
          </SizableText>
        ) : null}
      </YStack>
      {footer}
    </>
  );
}
