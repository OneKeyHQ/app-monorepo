import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { IBatchResourceFee } from '@onekeyhq/shared/types/fee';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { useOneKeyAuth } from '../../../components/OneKeyAuth/useOneKeyAuth';
import { showOneKeyIdLoginFailedToast } from '../../Prime/components/oneKeyIdLoginToastUtils';
import { TRON_CLAIM_FAILED_MESSAGE } from '../../SignatureConfirm/components/TxFee/TxFeeSubsidyLoginNotice';
import {
  getRevokeGroupKey,
  isRevokeGroupSharingResources,
} from '../utils/bulkRevokeUtils';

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
  // Free energy was delivered: what the group would have burnt without it.
  claimedOriginalFee?: string;
  // Free energy is there for the account once its owner signs in.
  isClaimableAfterSignIn?: boolean;
};

export type IBulkRevokeResourceGroup = Omit<IResourceGroup, 'unsignedTxs'> &
  Pick<IResourceGroupState, 'resourceFee' | 'claimedOriginalFee'> & {
    isLoading: boolean;
    isRentalEnabled: boolean;
  };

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
          .catch(() => undefined);
        claimsRef.current.set(key, claiming);
      }
      const claim = await claiming;
      const resourceFee = await backgroundApiProxy.serviceGas
        .estimateBatchResourceFee({
          accountId,
          networkId,
          unsignedTxs: groupTxs,
        })
        .catch(() => undefined);
      if (isLiveRef.current) {
        setStates((prev) => ({
          ...prev,
          [key]: {
            isLoaded: true,
            // An estimate that failed leaves the last one on the page.
            resourceFee: resourceFee ?? prev[key]?.resourceFee,
            claimedOriginalFee: claim?.isTronResourceAutoClaimed
              ? claim.txOriginalFee?.totalNative
              : undefined,
            isClaimableAfterSignIn: Boolean(claim?.tronResourceLoginTxUuid),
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

  // The rental on offer is taken unless it is switched off. The signing loop
  // reads the switch when a group's turn comes, so it is kept in a ref too.
  const [rentalDisabled, setRentalDisabled] = useState<Record<string, boolean>>(
    {},
  );
  const rentalDisabledRef = useRef(rentalDisabled);
  const setRentalEnabled = useCallback((key: string, isEnabled: boolean) => {
    rentalDisabledRef.current = {
      ...rentalDisabledRef.current,
      [key]: !isEnabled,
    };
    setRentalDisabled(rentalDisabledRef.current);
  }, []);
  const isRentalEnabled = useCallback(
    (key: string) => !rentalDisabledRef.current[key],
    [],
  );

  // What a group was signed with: the estimate read when its turn came.
  const setResourceFee = useCallback(
    (key: string, resourceFee: IBatchResourceFee) =>
      setStates((prev) => ({ ...prev, [key]: { ...prev[key], resourceFee } })),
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

  return {
    groups: groups.map(
      ({ key, accountId, networkId }): IBulkRevokeResourceGroup => ({
        key,
        accountId,
        networkId,
        isLoading: !states[key]?.isLoaded,
        resourceFee: states[key]?.resourceFee,
        claimedOriginalFee: states[key]?.claimedOriginalFee,
        isRentalEnabled: !rentalDisabled[key],
      }),
    ),
    // The free energy is still on its way, or the first estimate is: a start
    // now could rent what is about to be delivered.
    isLoading: groups.some((group) => !states[group.key]?.isLoaded),
    isRentalEnabled,
    setRentalEnabled,
    setResourceFee,
    signIn: isSignInOffered ? signIn : undefined,
    isSigningIn,
  };
}
