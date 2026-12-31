import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { IBatchResourceFee } from '@onekeyhq/shared/types/fee';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { useOneKeyAuth } from '../../../components/OneKeyAuth/useOneKeyAuth';
import { showOneKeyIdLoginFailedToast } from '../../Prime/components/oneKeyIdLoginToastUtils';
import { TRON_CLAIM_FAILED_MESSAGE } from '../../SignatureConfirm/components/TxFee/TxFeeSubsidyLoginNotice';
import {
  getRevokeGroupAcceptedRental,
  getRevokeGroupKey,
  getRevokeGroupShortfall,
  isRevokeGroupSharingResources,
} from '../utils/bulkRevokeUtils';

import type { IRevokeGroupAcceptedRental } from '../utils/bulkRevokeUtils';

type IResourceGroup = {
  key: string;
  accountId: string;
  networkId: string;
  unsignedTxs: IUnsignedTxPro[];
};

type IResourceGroupState = {
  // The first estimate has answered, with or without a fee.
  isLoaded?: boolean;
  resourceFee?: IBatchResourceFee;
  // The last estimate failed, and the fee is from one before it.
  isFeeStale?: boolean;
  // Free energy was delivered: what the group would have burnt without it,
  // and the revokes that was read for.
  claimedOriginalFee?: string;
  claimedFor?: string;
  // Free energy is there for the account once its owner signs in.
  isClaimableAfterSignIn?: boolean;
  // What the account holds to pay with, as last read. Unread, it stops
  // nothing.
  nativeBalance?: string;
};

export type IBulkRevokeResourceGroup = Omit<IResourceGroup, 'unsignedTxs'> &
  Pick<IResourceGroupState, 'resourceFee' | 'claimedOriginalFee'> & {
    isLoading: boolean;
    isRentalEnabled: boolean;
    // What the group is short of, known before the signing starts.
    shortfall?: ReturnType<typeof getRevokeGroupShortfall>;
  };

// Read with each estimate, so that a top-up shows without leaving the page.
async function readNativeBalance({
  accountId,
  networkId,
}: {
  accountId: string;
  networkId: string;
}) {
  try {
    const nativeTokenAddress =
      await backgroundApiProxy.serviceToken.getNativeTokenAddress({
        networkId,
      });
    const [native] = await backgroundApiProxy.serviceToken.fetchTokensDetails({
      accountId,
      networkId,
      contractList: [nativeTokenAddress],
    });
    return native?.balanceParsed ?? undefined;
  } catch (error) {
    defaultLogger.approval.revoke.stepFailed({
      step: 'nativeBalanceForDisplay',
      networkId,
      error,
    });
    return undefined;
  }
}

// What the revokes of each group take together on a network where they share
// their account's resources (TRON), as the page shows it before they are
// signed. Opening the page claims the free energy a group is short of, once,
// and from then on its estimate is kept fresh until the signing starts.
export function useBulkRevokeResources({
  unsignedTxs,
  isNotStarted,
}: {
  unsignedTxs: IUnsignedTxPro[];
  isNotStarted: boolean;
}) {
  const intl = useIntl();
  const { loginOneKeyId, isLoggedIn } = useOneKeyAuth();

  const groups = useMemo(() => {
    const byKey = new Map<string, IResourceGroup>();
    unsignedTxs.forEach((unsignedTx) => {
      const { accountId, networkId } = unsignedTx;
      if (
        !accountId ||
        !networkId ||
        !isRevokeGroupSharingResources({ networkId }) ||
        // None of its revokes is signed.
        accountUtils.isWatchingAccount({ accountId })
      ) {
        return;
      }
      const key = getRevokeGroupKey(unsignedTx);
      const group = byKey.get(key);
      if (group) {
        group.unsignedTxs.push(unsignedTx);
      } else {
        byKey.set(key, {
          key,
          accountId,
          networkId,
          unsignedTxs: [unsignedTx],
        });
      }
    });
    return Array.from(byKey.values());
  }, [unsignedTxs]);

  const [states, setStates] = useState<Record<string, IResourceGroupState>>({});
  // Estimates are shown until the signing starts or the page is left. From
  // then on a group shows what it was signed with.
  const isLiveRef = useRef(isNotStarted);
  useEffect(() => {
    isLiveRef.current = isNotStarted;
    return () => {
      isLiveRef.current = false;
    };
  }, [isNotStarted]);

  // A group is claimed for once, however often the page draws itself or
  // reads the estimate again. The estimate is always read after the claim:
  // the energy has to be delivered first.
  const claimsRef = useRef(
    new Map<
      string,
      ReturnType<
        typeof backgroundApiProxy.serviceSignatureConfirm.preActionsBeforeConfirm
      >
    >(),
  );
  // The claim and the estimate each fail on their own: the page then shows
  // what it has.
  const loadGroup = useCallback(
    async ({
      key,
      accountId,
      networkId,
      unsignedTxs: groupTxs,
    }: IResourceGroup) => {
      let claiming = claimsRef.current.get(key);
      if (!claiming) {
        claiming = backgroundApiProxy.serviceSignatureConfirm
          .preActionsBeforeConfirm({
            accountId,
            networkId,
            unsignedTxs: groupTxs,
            estimateAsBatch: true,
          })
          .catch((error: unknown) => {
            defaultLogger.approval.revoke.stepFailed({
              step: 'groupClaim',
              networkId,
              error,
            });
            return undefined;
          });
        claimsRef.current.set(key, claiming);
      }
      const claim = await claiming;
      const [resourceFee, nativeBalance] = await Promise.all([
        backgroundApiProxy.serviceGas
          .estimateBatchResourceFee({
            accountId,
            networkId,
            unsignedTxs: groupTxs,
          })
          .catch((error: unknown) => {
            defaultLogger.approval.revoke.stepFailed({
              step: 'groupEstimateForDisplay',
              networkId,
              error,
            });
            return undefined;
          }),
        readNativeBalance({ accountId, networkId }),
      ]);
      if (isLiveRef.current) {
        setStates((prev) => ({
          ...prev,
          [key]: {
            isLoaded: true,
            // An estimate that failed leaves the last one on the page.
            resourceFee: resourceFee ?? prev[key]?.resourceFee,
            isFeeStale: !resourceFee,
            claimedOriginalFee: claim?.isTronResourceAutoClaimed
              ? claim.txOriginalFee?.totalNative
              : undefined,
            claimedFor: groupTxs.map(({ uuid }) => uuid).join(),
            isClaimableAfterSignIn: Boolean(claim?.tronResourceLoginTxUuid),
            nativeBalance,
          },
        }));
      }
      return claim;
    },
    [],
  );

  useEffect(() => {
    if (!isNotStarted || !groups.length) {
      return;
    }
    let isStopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      await Promise.all(groups.map(loadGroup));
      const { estimatedFeePollingInterval } =
        await backgroundApiProxy.serviceNetwork.getVaultSettings({
          networkId: groups[0].networkId,
        });
      if (!isStopped && estimatedFeePollingInterval) {
        timer = setTimeout(
          () => void refresh(),
          timerUtils.getTimeDurationMs({
            seconds: estimatedFeePollingInterval,
          }),
        );
      }
    };
    void refresh();
    return () => {
      isStopped = true;
      clearTimeout(timer);
    };
  }, [groups, isNotStarted, loadGroup]);

  // The rental on offer is taken unless it is switched off.
  const [rentalDisabled, setRentalDisabled] = useState<Record<string, boolean>>(
    {},
  );
  const setRentalEnabled = useCallback(
    (key: string, isEnabled: boolean) =>
      setRentalDisabled((prev) => ({ ...prev, [key]: !isEnabled })),
    [],
  );
  // What the user accepts by pressing start or retry: for each group the
  // rental the page shows then, unless it is switched off. The signing loop
  // asks for it when a group's turn comes, and orders nothing else.
  const acceptedRentalsRef = useRef<
    Record<string, IRevokeGroupAcceptedRental | undefined>
  >({});
  const acceptRentals = useCallback(() => {
    acceptedRentalsRef.current = Object.fromEntries(
      groups.map(({ key }) => [
        key,
        getRevokeGroupAcceptedRental({
          resourceFee: states[key]?.resourceFee,
          isRentalEnabled: !rentalDisabled[key],
        }),
      ]),
    );
  }, [groups, states, rentalDisabled]);
  const getAcceptedRental = useCallback(
    (key: string) => acceptedRentalsRef.current[key],
    [],
  );

  // What a group is signed with: the estimate read when its turn came, for
  // the revokes still to be sent. Nothing takes a stale estimate off the
  // page. What free energy saved is only shown next to an estimate for the
  // revokes it was read for.
  const setResourceFee = useCallback(
    (key: string, resourceFee?: IBatchResourceFee, uuids?: string[]) =>
      setStates((prev) => ({
        ...prev,
        [key]: {
          ...prev[key],
          resourceFee,
          claimedOriginalFee:
            uuids?.join() === prev[key]?.claimedFor
              ? prev[key]?.claimedOriginalFee
              : undefined,
        },
      })),
    [],
  );

  const [isSigningIn, setIsSigningIn] = useState(false);
  const signingInRef = useRef(false);
  const signIn = useCallback(async () => {
    if (signingInRef.current) {
      return;
    }
    signingInRef.current = true;
    setIsSigningIn(true);
    try {
      try {
        await loginOneKeyId({});
      } catch (error) {
        showOneKeyIdLoginFailedToast({ error, intl });
        return;
      }
      // Claimed again as a member, for the accounts that were offered it.
      const claims = await Promise.all(
        groups
          .filter((group) => states[group.key]?.isClaimableAfterSignIn)
          .map((group) => {
            claimsRef.current.delete(group.key);
            return loadGroup(group);
          }),
      );
      if (!isLiveRef.current) {
        return;
      }
      if (claims.some((claim) => claim?.isTronResourceAutoClaimed)) {
        Toast.success({
          title: intl.formatMessage({
            id: ETranslations.subsidy_claimed__title,
          }),
          message: intl.formatMessage({
            id: ETranslations.subsidy_history_location__msg,
          }),
        });
      } else {
        Toast.error({ title: TRON_CLAIM_FAILED_MESSAGE });
      }
    } finally {
      signingInRef.current = false;
      setIsSigningIn(false);
    }
  }, [groups, intl, loadGroup, loginOneKeyId, states]);

  const isSignInOffered =
    isNotStarted &&
    // OAuth opens another tab and destroys an extension action popup.
    !platformEnv.isExtensionUiPopup &&
    (isSigningIn ||
      (!isLoggedIn &&
        groups.some((group) => states[group.key]?.isClaimableAfterSignIn)));

  const shownGroups = groups.map(
    ({ key, accountId, networkId }): IBulkRevokeResourceGroup => {
      const { resourceFee, isFeeStale, nativeBalance } = states[key] ?? {};
      const isRentalEnabled = !rentalDisabled[key];
      return {
        key,
        accountId,
        networkId,
        isLoading: !states[key]?.isLoaded,
        resourceFee,
        claimedOriginalFee: states[key]?.claimedOriginalFee,
        isRentalEnabled,
        // Worked out as at the group's turn, which keeps the last word, and
        // only from an estimate as fresh as the balance next to it: a stale
        // one may count what free energy or a top-up has covered since.
        shortfall:
          isNotStarted && resourceFee && !isFeeStale
            ? getRevokeGroupShortfall({
                resourceFee,
                isRentalEnabled,
                nativeBalance,
              })
            : undefined,
      };
    },
  );
  // Nothing of the batch could be signed: every revoke is of a group that is
  // short, or of a watched account. A revoke that may go ahead (another
  // account, or a network that does not share resources) keeps the start
  // open, and a short group then fails at its turn.
  const shortGroups = shownGroups.filter((group) => group.shortfall);
  const startBlockedBy = unsignedTxs.every(
    (unsignedTx) =>
      accountUtils.isWatchingAccount({
        accountId: unsignedTx.accountId ?? '',
      }) ||
      shortGroups.some((group) => group.key === getRevokeGroupKey(unsignedTx)),
  )
    ? shortGroups[0]?.shortfall
    : undefined;

  return {
    groups: shownGroups,
    startBlockedBy,
    // The free energy is still on its way, at first or after a sign-in, or
    // the first estimate is: a start now could rent what is about to be
    // delivered.
    isLoading:
      isSigningIn || groups.some((group) => !states[group.key]?.isLoaded),
    acceptRentals,
    getAcceptedRental,
    setRentalEnabled,
    setResourceFee,
    signIn: isSignInOffered ? signIn : undefined,
    isSigningIn,
  };
}
