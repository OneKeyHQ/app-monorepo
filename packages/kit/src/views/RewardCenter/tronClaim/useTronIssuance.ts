import { useCallback, useEffect, useReducer, useRef } from 'react';

import { debounce } from 'lodash';
import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import { useForm } from '@onekeyhq/components/src/hooks/useForm';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IRewardCenterCloseResult } from '@onekeyhq/shared/src/routes';
import chainResourceUtils from '@onekeyhq/shared/src/utils/chainResourceUtils';
import type { IServerNetwork } from '@onekeyhq/shared/types';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';

import {
  getClaimValidUntil,
  getConfirmedClaimDay,
  getCountedClaimDay,
  getMsUntilTronClaimReset,
  getTronClaimDay,
  initialTronIssuanceState,
  tronIssuanceReducer,
} from './tronIssuanceState';

import type { ITronClaimOwner } from './tronIssuanceState';
import type { useTronInventory } from './useTronInventory';

type ITronIssuanceResponse = {
  resCode: number;
  resMsg: string;
  success: boolean;
  error?: string;
};

// Balances and resources change a moment after an issuance; one refresh
// covers a claim and a redemption that land close together.
const refreshAccountData = debounce(() => {
  appEventBus.emit(EAppEventBusNames.AccountDataUpdate, undefined);
}, 1000);

// The free claim and the code redemption of the resolved address: their
// requests, and the state machine (`tronIssuanceState`) their results drive.
export function useTronIssuance({
  account,
  network,
  claimSource,
  selectionKey,
  inventory: {
    inventory,
    applyConfirmedClaim,
    hasReadInFlight,
    refresh: refreshInventory,
  },
  onekeyUserId,
  onIssued,
  onClose,
}: {
  account: INetworkAccount | undefined;
  network: IServerNetwork | undefined;
  claimSource: string;
  selectionKey: string;
  inventory: Pick<
    ReturnType<typeof useTronInventory>,
    'inventory' | 'applyConfirmedClaim' | 'hasReadInFlight' | 'refresh'
  >;
  // The member an issuance is made for and the callback that reloads that
  // member's records. A request keeps the pair it was started with, so both
  // name the same member even if another one signs in while it is in flight.
  onekeyUserId?: string;
  onIssued?: () => void;
  onClose?: (result: IRewardCenterCloseResult) => void;
}) {
  const intl = useIntl();
  const form = useForm({
    defaultValues: {
      code: '',
    },
    mode: 'onChange',
    reValidateMode: 'onChange',
  });
  const [state, dispatch] = useReducer(
    tronIssuanceReducer,
    initialTronIssuanceState,
  );

  // A second press must be refused before the pending state has rendered.
  const inFlightRef = useRef({ claim: false, redeem: false });
  // What a callback that outlives its render has to read as of now, not as of
  // the render that created it: the address on screen (the account selector
  // stays usable while a request is in flight) and the close report.
  const latestRef = useRef({
    selectionKey,
    accountId: account?.id,
    networkId: network?.id,
    onClose,
    closeResult: state.closeResult,
  });
  latestRef.current = {
    selectionKey,
    accountId: account?.id,
    networkId: network?.id,
    onClose,
    closeResult: state.closeResult,
  };

  useEffect(
    () => () => {
      const { onClose: reportClose, closeResult } = latestRef.current;
      reportClose?.({ ...closeResult });
    },
    [],
  );

  const { resetField } = form;
  useEffect(() => {
    resetField('code');
    dispatch({ type: 'selectionChanged' });
  }, [selectionKey, resetField]);

  const owner = { accountId: account?.id, networkId: network?.id };
  const confirmedClaimDay = getConfirmedClaimDay(state, owner);
  const isClaimed =
    Boolean(inventory?.isReceived) ||
    confirmedClaimDay === getTronClaimDay(Date.now());
  const validUntil = getClaimValidUntil(state, owner);

  useEffect(() => {
    if (!validUntil) return;
    const timer = setTimeout(
      () => dispatch({ type: 'claimWindowExpired' }),
      Math.max(0, validUntil - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [validUntil]);

  // The confirmed claims end with their day. A read that failed behind one
  // leaves no inventory on screen, and so nothing in the inventory hook to
  // read it again at the reset: this timer does, or the new day would open
  // on the retry of that failure. It is keyed on the claim day, not on
  // "confirmed today": that one turns false on any render past the reset,
  // and would cancel a timer that is running late before it gets to read.
  const hasInventory = Boolean(inventory);
  useEffect(() => {
    if (confirmedClaimDay !== getTronClaimDay(Date.now())) return;
    const timer = setTimeout(() => {
      defaultLogger.reward.subsidy.tronClaimDayReset({
        reason: 'confirmedClaimTimer',
        hadInventory: hasInventory,
      });
      dispatch({ type: 'claimDayEnded' });
      if (!hasInventory) void refreshInventory();
    }, getMsUntilTronClaimReset(Date.now()));
    return () => clearTimeout(timer);
  }, [confirmedClaimDay, hasInventory, refreshInventory]);

  // The view reports the success itself (the claimed and redeemed states),
  // so there is no toast.
  const notifyIssued = useCallback(
    (onIssuedForRequest: (() => void) | undefined) => {
      refreshAccountData();
      onIssuedForRequest?.();
    },
    [],
  );

  const handleClaim = useCallback(async () => {
    if (
      !account ||
      !network ||
      !inventory ||
      isClaimed ||
      inFlightRef.current.claim
    ) {
      return;
    }
    inFlightRef.current.claim = true;
    dispatch({ type: 'claimStarted' });
    const claimOwner: ITronClaimOwner = {
      accountId: account.id,
      networkId: network.id,
    };
    const startedAt = Date.now();
    try {
      const { timestamp, signed } =
        chainResourceUtils.buildTronClaimResourceParams({
          accountAddress: account.address,
          isTestnet: network.isTestnet,
        });
      const resp =
        await backgroundApiProxy.serviceAccountProfile.sendProxyRequestWithTrxRes<ITronIssuanceResponse>(
          {
            networkId: network.id,
            body: {
              method: 'post',
              url: '/api/tronRent/addFreeTronRentRecord',
              data: {
                fromAddress: account.address,
                sourceFlag: claimSource,
                timestamp,
                signed,
              },
              params: {},
            },
            issuedTo: { onekeyUserId },
          },
        );

      // A successful issuance comes back with an empty body: the proxy turns
      // every supplier rejection into a thrown error. Only a body that says
      // so explicitly is a failure; treating "no body" as one would report a
      // delivered claim as failed and invite a second attempt.
      if (resp?.success === false) {
        defaultLogger.reward.subsidy.tronIssuanceSettled({
          kind: 'claim',
          networkId: network.id,
          outcome: 'rejectedByBody',
        });
        Toast.error({
          title:
            resp.resMsg ||
            intl.formatMessage({ id: ETranslations.global_failed }),
        });
        return;
      }

      const settledAt = Date.now();
      defaultLogger.reward.tronReward.claimResource({
        networkId: network.id,
        address: account.address,
        sourceFlag: claimSource ?? '',
        isSuccess: true,
        resourceType: 'energy',
        isAutoClaimed: false,
      });
      defaultLogger.reward.subsidy.tronIssuanceSettled({
        kind: 'claim',
        networkId: network.id,
        outcome: 'delivered',
        isEmptyBody: !resp,
        isCountedForToday:
          getCountedClaimDay({ startedAt, settledAt }) !== undefined,
      });

      dispatch({
        type: 'claimConfirmed',
        owner: claimOwner,
        startedAt,
        settledAt,
      });
      applyConfirmedClaim(claimOwner);

      // Today's pool is shared by every address of the network. Another
      // address of it that was selected while this claim was in flight read
      // the pool before the claim landed, or has that read on its way, and
      // still counts the unit that is now gone: read it again.
      const selected = latestRef.current;
      const isOtherAddressSelected =
        Boolean(selected.accountId) &&
        selected.accountId !== account.id &&
        selected.networkId === network.id;
      // The claiming address needs no second read: the update above is its
      // new state. Unless a read is still in flight (the address was left
      // and selected again, or the page regained focus, while the claim was
      // on its way): that read began before the claim landed, and its answer
      // would show the address as unclaimed and offer the claim a second
      // time. A new read supersedes it, and the claim button stays disabled
      // until that one settles.
      if (isOtherAddressSelected || hasReadInFlight()) {
        void refreshInventory();
      }

      notifyIssued(onIssued);
    } catch (error) {
      // The proxy reports request errors. Keep the claim available for retry.
      defaultLogger.reward.subsidy.tronIssuanceSettled({
        kind: 'claim',
        networkId: network.id,
        outcome: 'requestFailed',
        error,
      });
    } finally {
      inFlightRef.current.claim = false;
      dispatch({ type: 'claimSettled' });
    }
  }, [
    account,
    applyConfirmedClaim,
    claimSource,
    hasReadInFlight,
    intl,
    inventory,
    isClaimed,
    network,
    notifyIssued,
    onIssued,
    onekeyUserId,
    refreshInventory,
  ]);

  const handleRedeem = useCallback(async () => {
    if (!account || !network) {
      return;
    }

    const code = form.getValues('code');

    if (!code || inFlightRef.current.redeem) {
      return;
    }

    inFlightRef.current.redeem = true;
    dispatch({ type: 'redeemStarted' });
    try {
      const resp =
        await backgroundApiProxy.serviceAccountProfile.sendProxyRequestWithTrxRes<ITronIssuanceResponse>(
          {
            networkId: network.id,
            body: {
              method: 'post',
              url: '/api/v1/coupon/redeem',
              data: {
                fromAddress: account.address,
                code,
                sourceFlag: claimSource,
              },
              params: {},
            },
            issuedTo: { onekeyUserId },
          },
        );

      // Same contract as the free claim: an empty body is a success.
      if (resp?.success === false) {
        defaultLogger.reward.subsidy.tronIssuanceSettled({
          kind: 'redeem',
          networkId: network.id,
          outcome: 'rejectedByBody',
        });
        Toast.error({
          title:
            resp.resMsg ||
            intl.formatMessage({ id: ETranslations.global_failed }),
        });
        return;
      }

      defaultLogger.reward.tronReward.redeemResource({
        networkId: network.id,
        address: account.address,
        sourceFlag: claimSource,
        isSuccess: true,
        resourceType: 'energy',
      });
      defaultLogger.reward.subsidy.tronIssuanceSettled({
        kind: 'redeem',
        networkId: network.id,
        outcome: 'delivered',
        isEmptyBody: !resp,
      });

      // The account selector and the input stay usable while the request is
      // in flight. Clear only what this request submitted: a code typed for
      // another account, or a new one for this account, is the user's next
      // redemption and must survive this response.
      if (
        latestRef.current.selectionKey === selectionKey &&
        form.getValues('code') === code
      ) {
        form.reset({ code: '' });
      }
      dispatch({ type: 'redeemConfirmed', selectionKey });
      notifyIssued(onIssued);
    } catch (error) {
      // Keep the code so the user can retry.
      defaultLogger.reward.subsidy.tronIssuanceSettled({
        kind: 'redeem',
        networkId: network.id,
        outcome: 'requestFailed',
        error,
      });
    } finally {
      inFlightRef.current.redeem = false;
      dispatch({ type: 'redeemSettled' });
    }
  }, [
    account,
    claimSource,
    form,
    intl,
    network,
    notifyIssued,
    onIssued,
    onekeyUserId,
    selectionKey,
  ]);

  const handleRedeemCodeEdited = useCallback(
    () => dispatch({ type: 'redeemCodeEdited' }),
    [],
  );

  return {
    form,
    isClaiming: state.claim === 'pending',
    isRedeeming: state.redeem === 'pending',
    isClaimed,
    validUntil,
    redeemedSelection: state.redeemedSelection,
    handleClaim,
    handleRedeem,
    handleRedeemCodeEdited,
  };
}
