import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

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
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import type { INavigationToMessageConfirmParams } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { OneKeyError } from '@onekeyhq/shared/src/errors';
import { EOneKeyErrorClassNames } from '@onekeyhq/shared/src/errors/types/errorTypes';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IInviteCodeLookupResult } from '@onekeyhq/shared/src/referralCode/type';
import {
  EAccountManagerStacksRoutes,
  EModalRoutes,
} from '@onekeyhq/shared/src/routes';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { useInvitePostConfig } from '../../hooks/useInvitePostConfig';
import {
  useFetchWalletsWithBoundStatus,
  useGetReferralCodeWalletInfo,
  useWalletBoundReferralCode,
} from '../../hooks/useWalletBoundReferralCode';
import { isBindWindowExpiredError } from '../../hooks/useWalletBoundReferralCode/referralBindStatusUtils';
import { ReferFriendsTestIDs } from '../../testIDs';
import {
  formatInviteeDiscountFromConfig,
  isInviteeDiscountDeclined,
} from '../../utils';

import { getAcceptInviteViewState } from './getAcceptInviteViewState';
import { InviterAvatar } from './InviterAvatar';

import type { IAcceptInviteViewState } from './getAcceptInviteViewState';
import type { IWalletWithReferralBindStatus } from '../../hooks/useWalletBoundReferralCode/useFetchWalletsWithBoundStatus';

const POST_CONFIG_WAIT_MS = 3000;

const UNKNOWN_LOOKUP: IInviteCodeLookupResult = {
  validity: 'unknown',
  profile: null,
};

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
    <XStack ai="center" jc="space-between" gap="$4" minHeight="$9">
      <SizableText size="$bodyMd" color="$textSubdued" flexShrink={0}>
        {label}
      </SizableText>
      {children}
    </XStack>
  );
}

function HeaderSkeleton() {
  return (
    <YStack>
      <Skeleton w="$12" h="$12" radius="round" mb="$5" />
      <Skeleton.HeadingXl />
      <YStack mt="$2.5">
        <Skeleton.BodyLg />
      </YStack>
    </YStack>
  );
}

export function AcceptInviteDialogContent({
  referralCode,
}: {
  referralCode: string;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const dialogInstance = useDialogInstance();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { confirmBindReferralCode } = useWalletBoundReferralCode();
  const getWalletStatusLabel = useWalletStatusLabel();

  const { result: lookup } = usePromiseResult(async () => {
    try {
      return await backgroundApiProxy.serviceReferralCode.lookupInviteCode({
        code: referralCode,
      });
    } catch {
      return UNKNOWN_LOOKUP;
    }
  }, [referralCode]);
  const { postConfig, isSettled: isPostConfigSettled } = useInvitePostConfig();
  // A first launch has no cached rate and fetches it; past this wait the
  // description falls back to the default rate instead of a long skeleton.
  const [isPostConfigWaitOver, setIsPostConfigWaitOver] = useState(false);
  useEffect(() => {
    const timer = setTimeout(
      () => setIsPostConfigWaitOver(true),
      POST_CONFIG_WAIT_MS,
    );
    return () => clearTimeout(timer);
  }, []);
  const { walletsWithStatus, refreshWalletsWithStatus } =
    useFetchWalletsWithBoundStatus();

  const [pickedWalletId, setPickedWalletId] = useState<string | undefined>();
  const [errorMessage, setErrorMessage] = useState<string | undefined>();
  // State alone lets two taps in one frame both start a bind.
  const isBindingRef = useRef(false);
  const [isBinding, setIsBinding] = useState(false);

  // A refresh after a failed bind keeps the previous list until it answers.
  const viewState: IAcceptInviteViewState = useMemo(
    () =>
      getAcceptInviteViewState({
        validity: lookup?.validity,
        walletsWithStatus,
        pickedWalletId,
        activeWalletId: activeAccount?.wallet?.id,
      }),
    [
      activeAccount?.wallet?.id,
      lookup?.validity,
      pickedWalletId,
      walletsWithStatus,
    ],
  );

  const selectedWalletId =
    viewState.kind === 'ready' ? viewState.walletId : undefined;
  const selectedWallet = walletsWithStatus?.find(
    (item) => item.wallet.id === selectedWalletId,
  )?.wallet;

  const getReferralCodeWalletInfo = useGetReferralCodeWalletInfo();
  const { result: resolvedWalletInfo } = usePromiseResult(
    async () =>
      selectedWalletId ? getReferralCodeWalletInfo(selectedWalletId) : null,
    [getReferralCodeWalletInfo, selectedWalletId],
  );
  // The lookup is async: right after a wallet switch it still holds the
  // previous wallet, and binding with it would sign for the wrong wallet.
  const walletInfo =
    resolvedWalletInfo && resolvedWalletInfo.walletId === selectedWalletId
      ? resolvedWalletInfo
      : undefined;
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
        disabled: item.status !== 'bindable',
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
      setIsBinding(true);
      setErrorMessage(undefined);
      defaultLogger.referral.page.clickAcceptInviteButton({
        referralCode,
        acceptMethod: 'local_app',
      });
      const userRejectedMessage = intl.formatMessage({
        id: ETranslations.feedback_user_rejected,
      });
      // Hardware wallets, or an HD wallet without a cached password, sign on
      // the message confirm page. It opens beneath this global dialog, so the
      // dialog steps aside first and the outcome is reported by toast. A
      // dialog the user already dismissed means the invite was declined.
      let isDialogClosed = false;
      const confirmMessageAfterClosingDialog = async (
        params: INavigationToMessageConfirmParams,
      ) => {
        if (!dialogInstance.isExist()) {
          throw new OneKeyLocalError(userRejectedMessage);
        }
        isDialogClosed = true;
        await dialogInstance.close();
        return navigationToMessageConfirmAsync(params);
      };
      try {
        await confirmBindReferralCode({
          referralCode,
          walletInfo,
          source: 'invite_link',
          navigationToMessageConfirmAsync: confirmMessageAfterClosingDialog,
          suppressErrorToast: true,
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
        const isDialogVisible = !isDialogClosed && dialogInstance.isExist();
        // Cancelling the signature is a decision, not a failure.
        const isUserCancel =
          message === userRejectedMessage ||
          errorToastUtils.isUserCancelStyleError(e);
        if (isDialogVisible && isServerRejection && message) {
          // Shown next to the button; the list may be stale too (bound
          // elsewhere, or the window closed), so read it again.
          setErrorMessage(message);
          void refreshWalletsWithStatus();
        } else if (message && !isUserCancel) {
          Toast.error({ title: message });
        }
        preventClose();
      } finally {
        isBindingRef.current = false;
        setIsBinding(false);
      }
    },
    [
      confirmBindReferralCode,
      dialogInstance,
      intl,
      navigationToMessageConfirmAsync,
      referralCode,
      refreshWalletsWithStatus,
      walletInfo,
    ],
  );

  const handleCreateWallet: IOnDialogConfirm = useCallback(
    async ({ close }) => {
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
    [navigation],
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
  const isHeaderReady =
    lookup !== undefined && (isPostConfigSettled || isPostConfigWaitOver);
  const inviterName = lookup?.profile?.nickname;
  let header: React.ReactElement;
  if (viewState.kind === 'invalid') {
    header = (
      <Dialog.Header
        icon="BrokenLinkOutline"
        title={intl.formatMessage({
          id: ETranslations.referral_accept_invite_invalid__title,
        })}
        description={intl.formatMessage(
          { id: ETranslations.referral_accept_invite_invalid__desc },
          { code: referralCode },
        )}
      />
    );
  } else if (!isHeaderReady) {
    // Held until the profile and the rebate rate have answered, so the title
    // and the promise under it never swap after the user starts reading.
    header = (
      <Dialog.Header>
        <HeaderSkeleton />
      </Dialog.Header>
    );
  } else {
    // A rate of zero means the server has paused the invitee rebate:
    // promise nothing rather than "0%".
    const isRebateDeclined = isInviteeDiscountDeclined(
      postConfig?.inviteeDiscount,
    );
    header = (
      <Dialog.Header
        icon={lookup?.profile ? undefined : 'GiftOutline'}
        renderIcon={
          lookup?.profile ? (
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
          isRebateDeclined
            ? undefined
            : intl.formatMessage(
                { id: ETranslations.referral_accept_invite__desc },
                {
                  amount: formatInviteeDiscountFromConfig(
                    postConfig?.inviteeDiscount,
                  ),
                },
              )
        }
      />
    );
  }

  if (viewState.kind === 'invalid') {
    return (
      <>
        {header}
        <Dialog.Footer
          showCancelButton={false}
          onConfirmText={intl.formatMessage({
            id: ETranslations.global_continue,
          })}
        />
      </>
    );
  }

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
        notApplicable: ETranslations.referral_not_applicable_desc,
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
      notice = intl.formatMessage({ id: ETranslations.global_network_error });
      footer = (
        <Dialog.Footer
          showCancelButton={false}
          onConfirm={handleRetry}
          onConfirmText={intl.formatMessage({ id: ETranslations.global_retry })}
        />
      );
      break;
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
          disabled={isBinding}
          onChange={(walletId) => {
            if (typeof walletId === 'string') {
              setPickedWalletId(walletId);
              setErrorMessage(undefined);
            }
          }}
          renderTrigger={() => trigger}
        />
      ) : (
        trigger
      );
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
          py="$1.5"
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
        {errorMessage ? (
          <SizableText size="$bodyMd" color="$textCritical">
            {errorMessage}
          </SizableText>
        ) : null}
        {viewState.kind === 'ready' ? (
          <SizableText size="$bodySm" color="$textSubdued">
            {intl.formatMessage({ id: ETranslations.referral_apply_code_desc })}
          </SizableText>
        ) : null}
      </YStack>
      {footer}
    </>
  );
}
