import {
  type ReactElement,
  type ReactNode,
  useCallback,
  useRef,
  useState,
} from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Form,
  Input,
  SizableText,
  Skeleton,
  Stack,
  XStack,
} from '@onekeyhq/components';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  TRON_SOURCE_FLAG_MAINNET,
  TRON_SOURCE_FLAG_TESTNET,
} from '@onekeyhq/shared/src/consts/chainConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import {
  AccountSelectorProviderMirror,
  AccountSelectorTriggerRewardCenter,
} from '../../../components/AccountSelector';
import { useAccountSelectorCreateAddress } from '../../../components/AccountSelector/hooks/useAccountSelectorCreateAddress';
import { RewardCenterTestIDs } from '../testIDs';
import { RewardCenterAccountSelectorSync } from '../tronClaim/RewardCenterAccountSelectorSync';
import { useTronAccountActivation } from '../tronClaim/useTronAccountActivation';
import { useTronClaimTarget } from '../tronClaim/useTronClaimTarget';
import { useTronInventory } from '../tronClaim/useTronInventory';
import { useTronIssuance } from '../tronClaim/useTronIssuance';
import { useTronTopUp } from '../tronClaim/useTronTopUp';
import { getTronClaimLabel } from '../tronClaimLabel';
import { tronRewardActionSize } from '../tronRewardActionSize';

import type {
  IInlineRewardView,
  IRewardCenterParams,
} from '../tronClaim/types';

export {
  clearTronPoolCache,
  getCachedTronPool,
} from '../tronClaim/tronPoolCache';
export type { ITronRewardCardState } from '../tronClaim/types';

const networkIdsMap = getNetworkIdsMap();

// Wires the claim and the redemption of the selected TRON address together
// and hands the result to `renderInline`. The state lives in the hooks:
// which address (`useTronClaimTarget`), what it can still claim
// (`useTronInventory`, `useTronAccountActivation`) and the two requests with
// their state machine (`useTronIssuance`). This component only decides which
// action each slot shows.
function RewardCenterDetails({
  selectorSceneUrl,
  params: { accountId, networkId, onClose, showAccountSelector = true },
  renderInline,
  onekeyUserId,
  onIssued,
}: {
  selectorSceneUrl: string;
  params: IRewardCenterParams;
  renderInline: IInlineRewardView;
  onekeyUserId?: string;
  onIssued?: () => void;
}) {
  const intl = useIntl();

  const target = useTronClaimTarget({
    accountId,
    networkId,
    showAccountSelector,
  });
  const {
    activeAccount,
    selectionKey,
    account,
    network,
    isClaimResourceAvailable,
    accountSelectorLinkNetworkId,
  } = target;

  const claimSource = network?.isTestnet
    ? TRON_SOURCE_FLAG_TESTNET
    : TRON_SOURCE_FLAG_MAINNET;

  const inventoryState = useTronInventory({
    account,
    network,
    claimSource,
    isTargetResolved: target.isResolved,
    poolNetworkId: target.poolNetworkId,
  });
  const {
    inventory,
    pool,
    isLoading: isInventoryLoading,
    isPending: isInventoryPending,
    refresh: refreshInventory,
  } = inventoryState;

  const { isAccountNotActivated } = useTronAccountActivation({
    account,
    network,
  });

  const {
    form,
    isClaiming,
    isRedeeming,
    isClaimed,
    validUntil,
    redeemedSelection,
    handleClaim,
    handleRedeem,
    handleRedeemCodeEdited,
  } = useTronIssuance({
    account,
    network,
    claimSource,
    selectionKey,
    inventory: inventoryState,
    onekeyUserId,
    onIssued,
    onClose,
  });

  const { handleTopUp, isTopUpLoading } = useTronTopUp({ account, network });

  const { createAddress } = useAccountSelectorCreateAddress();
  const [isCreatingTronAccount, setIsCreatingTronAccount] = useState(false);
  const handleCreateTronAccount = useCallback(async () => {
    setIsCreatingTronAccount(true);
    const tronNetworkId =
      network?.id && networkUtils.isTronNetworkByNetworkId(network?.id)
        ? network.id
        : networkIdsMap.trx;

    try {
      await createAddress({
        num: 0,
        selectAfterCreate: true,
        account: {
          walletId: activeAccount?.wallet?.id,
          networkId: tronNetworkId,
          deriveType:
            await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork(
              {
                networkId: tronNetworkId,
              },
            ),
          indexedAccountId:
            activeAccount?.indexedAccount?.id ??
            accountUtils.buildIndexedAccountId({
              walletId: activeAccount?.wallet?.id ?? '',
              index: 0,
            }),
        },
      });
    } finally {
      setIsCreatingTronAccount(false);
    }
  }, [activeAccount, createAddress, network]);

  // The pool running dry holds for every address, so it does not wait for
  // the selected account's own inventory either.
  const exhausted = pool?.remaining === 0 || pool?.total === 0;
  const claimStatusPending = !isClaimed && !inventory && isInventoryPending;
  const awaitingExhaustedPoolClaimStatus = exhausted && claimStatusPending;

  let claimLimitNotice: ETranslations | undefined;
  if (inventory?.monthIPRemain === 0) {
    claimLimitNotice = ETranslations.tron_energy_claim_limit_ip_reached_notice;
  } else if (inventory?.monthRemain === 0) {
    claimLimitNotice = ETranslations.tron_energy_claim_limit_reached_notice;
  }

  const isWatchingAccountNotClaimable =
    !isClaimResourceAvailable &&
    Boolean(
      account &&
      accountUtils.isWatchingAccount({
        accountId: account.id,
      }),
    );
  const hasNoTronAccount = !account && !isInventoryPending;

  // Only a resolved account that cannot claim hides the button. While the
  // next account is still being resolved the button stays (disabled), so
  // switching accounts does not make it vanish and come back.
  let claimButton: ReactElement | null = null;
  if (isClaimResourceAvailable !== false) {
    claimButton = hasNoTronAccount ? (
      <Button
        testID={RewardCenterTestIDs.addAccountBtn}
        {...tronRewardActionSize}
        variant="primary"
        loading={isCreatingTronAccount}
        disabled={isCreatingTronAccount}
        onPress={handleCreateTronAccount}
      >
        {intl.formatMessage({
          id: ETranslations.global_add_account,
        })}
      </Button>
    ) : (
      <Button
        testID={RewardCenterTestIDs.claimBtn}
        {...tronRewardActionSize}
        variant="primary"
        loading={isClaiming || awaitingExhaustedPoolClaimStatus}
        // An inactive account cannot claim energy. The Top up action takes
        // this button's place, unless today's claim is settled already: then
        // the button stays, with its label, and is disabled.
        disabled={
          !inventory ||
          isInventoryLoading ||
          isClaiming ||
          isClaimed ||
          isAccountNotActivated ||
          exhausted ||
          Boolean(claimLimitNotice)
        }
        onPress={handleClaim}
      >
        {awaitingExhaustedPoolClaimStatus
          ? null
          : intl.formatMessage({
              id:
                claimLimitNotice && !isClaimed && !exhausted
                  ? claimLimitNotice
                  : getTronClaimLabel(isClaimed, exhausted),
            })}
      </Button>
    );
  }

  const redeemDisabled =
    !account ||
    !network ||
    form.formState.isSubmitting ||
    !form.formState.isValid ||
    isRedeeming ||
    !isClaimResourceAvailable ||
    isAccountNotActivated;
  const redeemLabel =
    redeemedSelection === selectionKey && !form.formState.isValid
      ? ETranslations.redemption_success_title
      : ETranslations.global_redeem;
  const redeemButton = (
    <Button
      testID={
        isClaimResourceAvailable === false
          ? RewardCenterTestIDs.unsupportedAccountBtn
          : RewardCenterTestIDs.redeemBtn
      }
      {...tronRewardActionSize}
      variant="primary"
      mx="$0"
      my="$0"
      onPress={handleRedeem}
      loading={isRedeeming}
      disabled={redeemDisabled}
    >
      {intl.formatMessage({ id: redeemLabel })}
    </Button>
  );
  const redeemField = (
    <Form form={form}>
      <XStack alignItems="center">
        <Stack flex={1} minWidth={0}>
          <Form.Field name="code" rules={{ required: true }}>
            <Input
              testID={RewardCenterTestIDs.redeemCodeInput}
              // Form.Field stores what this handler returns, so it must hand
              // the text through: returning nothing would drop the first
              // edit after a redemption (a whole pasted code).
              onChangeText={
                redeemedSelection
                  ? (text: string) => {
                      handleRedeemCodeEdited();
                      return text;
                    }
                  : undefined
              }
              size="large"
              containerProps={{
                borderWidth: 0,
                borderBottomWidth: 1,
                borderRadius: 0,
              }}
              InputComponentStyle={{ pl: '$0' }}
              accessibilityLabel={intl.formatMessage({
                id: ETranslations.wallet_enter_redemption_code,
              })}
              placeholder={intl.formatMessage({
                id: ETranslations.wallet_enter_redemption_code,
              })}
            />
          </Form.Field>
        </Stack>
      </XStack>
    </Form>
  );

  const accountSelector = showAccountSelector ? (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.rewardCenter,
        sceneUrl: selectorSceneUrl,
      }}
      enabledNum={[0]}
    >
      <AccountSelectorTriggerRewardCenter
        num={0}
        compact
        linkNetworkId={accountSelectorLinkNetworkId}
      />
    </AccountSelectorProviderMirror>
  ) : null;

  // What stands in for both actions when the account itself is the obstacle.
  let accountAction: ReactElement | null = null;
  let accountNotice: string | undefined;
  if (isClaimResourceAvailable === false) {
    accountNotice = intl.formatMessage({
      id: isWatchingAccountNotClaimable
        ? ETranslations.wallet_bulk_send_error_watching_account
        : ETranslations.wallet_no_tron_account,
    });
    claimButton = (
      <Button
        testID={RewardCenterTestIDs.unsupportedAccountBtn}
        variant="primary"
        {...tronRewardActionSize}
        disabled
      >
        {intl.formatMessage({ id: ETranslations.subsidy_claim__action })}
      </Button>
    );
  } else if (hasNoTronAccount) {
    accountAction = claimButton;
  } else if (isAccountNotActivated) {
    accountNotice = intl.formatMessage({
      id: ETranslations.tron_energy_account_inactive_deposit_notice,
    });
    accountAction = (
      <Button
        testID={RewardCenterTestIDs.topUpBtn}
        variant="primary"
        {...tronRewardActionSize}
        loading={isTopUpLoading}
        onPress={handleTopUp}
      >
        {intl.formatMessage({ id: ETranslations.global_top_up })} ≥ 0.1 TRX
      </Button>
    );
  }
  if (
    accountAction &&
    (!claimButton || (!isClaimed && !exhausted && !claimLimitNotice))
  ) {
    claimButton = accountAction;
  } else if (
    account &&
    !inventory &&
    !isInventoryPending &&
    isClaimResourceAvailable
  ) {
    claimButton = (
      <Button
        testID={RewardCenterTestIDs.retryInventoryBtn}
        variant="primary"
        {...tronRewardActionSize}
        onPress={() => refreshInventory()}
      >
        {intl.formatMessage({ id: ETranslations.global_retry })}
      </Button>
    );
  }
  return renderInline({
    accountName:
      account?.name ||
      account?.address ||
      (showAccountSelector && claimStatusPending
        ? activeAccount.accountName
        : undefined),
    claimed: claimStatusPending ? undefined : isClaimed,
    validUntil: isClaimed ? validUntil : undefined,
    exhausted,
    claimDetails: {
      remaining: pool?.remaining,
      total: pool?.total,
      monthlyRemaining: inventory?.monthRemain,
      monthlyLimit: inventory?.monthLimit,
      inventoryLoading: isInventoryPending,
      inventoryFallback: isInventoryPending ? (
        <Skeleton.BodyLg />
      ) : (
        <SizableText size="$heading3xl">--</SizableText>
      ),
      accountSelector,
      accountNotice,
      claimButton,
      redeemField,
      redeemButton: accountAction ?? redeemButton,
    },
  });
}

export function TronRewardCenterContent({
  params,
  renderInline,
  renderLoading,
  onekeyUserId,
  onIssued,
}: {
  params: IRewardCenterParams;
  // Draws the claim and the redemption: this component owns their state and
  // requests, the subsidy center owns the layout.
  renderInline: IInlineRewardView;
  renderLoading?: () => ReactNode;
  // The OneKey ID a free claim or a code redemption is issued to. The request
  // is sent only as this member; without one it is refused, never sent
  // anonymously.
  onekeyUserId?: string;
  // Called after a successful free claim or code redemption.
  onIssued?: () => void;
}) {
  const selectorSceneUrlRef = useRef<string | undefined>(undefined);
  selectorSceneUrlRef.current ??= `reward-center-${Date.now()}-${Math.random()}`;
  const selectorSceneUrl = selectorSceneUrlRef.current;

  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.rewardCenter,
        sceneUrl: selectorSceneUrl,
      }}
      enabledNum={[0]}
    >
      <RewardCenterAccountSelectorSync
        params={params}
        renderLoading={renderLoading}
      >
        <RewardCenterDetails
          selectorSceneUrl={selectorSceneUrl}
          params={params}
          renderInline={renderInline}
          onekeyUserId={onekeyUserId}
          onIssued={onIssued}
        />
      </RewardCenterAccountSelectorSync>
    </AccountSelectorProviderMirror>
  );
}
