import { useEffect, useRef } from 'react';

import { useIntl } from 'react-intl';

import { Notice, Toast } from '@onekeyhq/components';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useOneKeyAuth } from '@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useIsMounted } from '@onekeyhq/kit/src/hooks/useIsMounted';
import {
  useSendTxStatusAtom,
  useSignatureConfirmActions,
} from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import { showOneKeyIdLoginFailedToast } from '@onekeyhq/kit/src/views/Prime/components/oneKeyIdLoginToastUtils';
import type { ITransferPayload } from '@onekeyhq/kit-bg/src/vaults/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { SignatureConfirmTestIDs } from '../../testIDs';

// Placeholder until product supplies the translated copy: shown when the
// claim that follows the login is turned down or cannot be sent, so the fee
// staying as it was does not read as the login having done nothing.
const TRON_CLAIM_FAILED_MESSAGE =
  'Unable to claim free energy. The network fee shown is what you pay.';

export function TxFeeSubsidyLoginNotice({
  accountId,
  networkId,
  unsignedTxs,
  transferPayload,
  isTronClaim,
  loginAvailable,
  balanceNotice,
  refreshFee,
}: {
  accountId: string;
  networkId: string;
  unsignedTxs: IUnsignedTxPro[];
  transferPayload?: ITransferPayload;
  isTronClaim: boolean;
  loginAvailable: boolean;
  balanceNotice?: {
    title: string;
    description?: string;
    onTopUp?: () => void;
  };
  refreshFee: () => Promise<void>;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { loginOneKeyId, isLoggedIn } = useOneKeyAuth();
  const isMounted = useIsMounted();
  const pending = useRef(false);
  const [status] = useSendTxStatusAtom();
  const { updateSendTxStatus, updateTxFeeInfoInit } =
    useSignatureConfirmActions().current;
  useEffect(
    () => () => {
      if (pending.current) updateSendTxStatus({ isSubsidyLoginPending: false });
    },
    [updateSendTxStatus],
  );

  const signIn = async () => {
    if (pending.current || status.isSubmitting) return;
    const historyHint = intl.formatMessage({
      id: ETranslations.subsidy_history_location__msg,
    });
    pending.current = true;
    updateSendTxStatus({ isSubsidyLoginPending: true });
    try {
      try {
        // Where the history is belongs with a subsidy that was given. A Gas
        // Account subsidy needs no claim, so the login itself says it; a TRON
        // claim says it once the energy has been delivered.
        await loginOneKeyId({
          successToastMessage: isTronClaim ? undefined : historyHint,
        });
      } catch (error) {
        showOneKeyIdLoginFailedToast({ error, intl });
        return;
      }
      // Gas Account already re-quotes on a member change. TRON needs the
      // resources delivered to this sender before reading the fee again.
      if (!isTronClaim || !isMounted.current) return;
      const result = await backgroundApiProxy.serviceSignatureConfirm
        .preActionsBeforeConfirm({ accountId, networkId, unsignedTxs })
        .catch(() => undefined);
      if (!isMounted.current) return;
      if (result?.isTronResourceAutoClaimed) {
        Toast.success({
          title: intl.formatMessage({
            id: ETranslations.subsidy_claimed__title,
          }),
          message: historyHint,
        });
      } else {
        Toast.error({ title: TRON_CLAIM_FAILED_MESSAGE });
      }
      updateTxFeeInfoInit(false);
      await refreshFee();
      if (isMounted.current) {
        navigation.setParams({
          transferPayload: {
            ...transferPayload,
            tronResourceLoginTxUuid: undefined,
            ...result,
          },
        });
      }
    } finally {
      pending.current = false;
      if (isMounted.current)
        updateSendTxStatus({ isSubsidyLoginPending: false });
    }
  };

  const showLogin =
    loginAvailable && (!isLoggedIn || status.isSubsidyLoginPending);
  if (!showLogin && !balanceNotice) return null;

  const topUpLabel = intl.formatMessage({ id: ETranslations.global_top_up });
  const onTopUp = balanceNotice?.onTopUp;
  if (!showLogin && balanceNotice) {
    return (
      <Notice
        mb="$3"
        type="critical"
        title={balanceNotice.title}
        description={balanceNotice.description}
        action={
          onTopUp ? { primary: topUpLabel, onPrimaryPress: onTopUp } : undefined
        }
      />
    );
  }

  const loginAction = {
    primary: intl.formatMessage({
      id: balanceNotice
        ? ETranslations.subsidy_signin_claim__action
        : ETranslations.global_sign_in,
    }),
    primaryTestID: SignatureConfirmTestIDs.TxFeeSubsidyLogin,
    isPrimaryLoading: status.isSubsidyLoginPending,
    isPrimaryDisabled: status.isSubmitting,
    onPrimaryPress: signIn,
  };
  if (balanceNotice) {
    return (
      <Notice
        mb="$3"
        type="success"
        icon="GiftOutline"
        title={balanceNotice.title}
        description={balanceNotice.description}
        action={
          onTopUp
            ? {
                ...loginAction,
                placement: 'auto',
                secondary: topUpLabel,
                secondaryTestID: SignatureConfirmTestIDs.TxFeeSubsidyTopUp,
                onSecondaryPress: onTopUp,
                isSecondaryDisabled:
                  status.isSubmitting || status.isSubsidyLoginPending,
              }
            : loginAction
        }
      />
    );
  }
  return (
    <Notice
      mb="$3"
      type="success"
      icon="GiftOutline"
      title={intl.formatMessage({
        id: isTronClaim
          ? ETranslations.subsidy_signin_free_energy__title
          : ETranslations.subsidy_network_fee__title,
      })}
      description={
        isTronClaim
          ? undefined
          : intl.formatMessage({
              id: ETranslations.subsidy_eligible_transfers__desc,
            })
      }
      action={loginAction}
    />
  );
}
