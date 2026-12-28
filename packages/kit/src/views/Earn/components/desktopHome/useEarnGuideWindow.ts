import { useCallback, useEffect, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import { useIsKeyboardOrKeypadShown } from '@onekeyhq/kit/src/components/AmountKeypad/useAmountKeypadRaise';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { EarnNavigation } from '../../earnUtils';
import { useIsEarnDesktopDesign } from '../../hooks/useEarnLayout';
import { usePayTokens } from '../../pages/EarnRouter/EarnRouterPayWith';
import { useEarnWays } from '../EarnWaysRow/useEarnWays';

import {
  EARN_GUIDE_PROVIDER,
  EARN_GUIDE_SUGGESTED_GAS,
  EARN_GUIDE_SYMBOL,
  getEarnGuideNetworkId,
  getEarnGuideToken,
  getGuideProgress,
} from './earnGuide.utils';
import { earnGuideStore, useEarnGuide } from './earnGuideStore';
import { useEarnDesktopGuideScope } from './useEarnDesktopGuideScope';
import { useEarnFloatingGuideActions } from './useEarnFloatingGuideActions';
import { useEarnGuideSelectorGuard } from './useEarnGuideSelectorGuard';

import type { IManagePositionFooterAction } from '../../../Staking/pages/ManagePosition/components/ManagePositionContent';
import type {
  IEarnWayNeed,
  IEarnWaysState,
} from '../EarnWaysRow/earnWays.types';
import type {
  IEarnGuideFooterSlot,
  IEarnGuideStepCard,
} from '../phoneGuide/earnGuideFooterSlot';

export type IEarnGuideWindow = {
  /** The guide's vault during its fee and deposit steps, even with the card hidden */
  isGuidedDeposit: boolean;
  /** The button's words and press while the guide's ways own it */
  footerAction?: IManagePositionFooterAction;
  /** The step card and ways row at the button (EarnFormFooter) */
  footerSlot?: IEarnGuideFooterSlot;
  /** The last step's card, under the offer's strip (D172, P461) */
  stripCard?: IEarnGuideStepCard;
  /** The strip pressed at the last step: the guide ends with it (D172) */
  onStripPress?: () => void;
};

/**
 * The guide in the Earn window it opened (route earnOffers.guide): the
 * current step's card on the window's own controls. Its fee step and a
 * wallet with nothing to pay with run their ways from the window's button
 * (D121, D124); the deposit step points at the button (D123); the last step
 * at the strip (D172). X closes only the card (D129); on the desktop the
 * button goes back to the form with it, which tops up the coin it deposits
 * before the fee's
 */
export function useEarnGuideWindow({
  isGuide,
  isDepositSent,
  isGuideOffer,
  tokenLogoURI,
}: {
  isGuide: boolean;
  /** A deposit went out from this window: no deposit card until it lands (D170) */
  isDepositSent?: boolean;
  /** The window's offer is the guide's vault */
  isGuideOffer: boolean;
  tokenLogoURI?: string;
}): IEarnGuideWindow {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const isDesktopDesign = useIsEarnDesktopDesign();
  const isKeyboardShown = useIsKeyboardOrKeypadShown();
  const guide = useEarnGuide();
  const { activeAccount } = useActiveAccount({ num: 0 });
  // Only the guide's window resolves the guide's account (an external one
  // reads its Base address)
  const { scope: currentScope, isPending } = useEarnDesktopGuideScope({
    accountId: isGuide ? activeAccount.account?.id : undefined,
    indexedAccountId: isGuide ? activeAccount.indexedAccount?.id : undefined,
  });
  const selectorGuard = useEarnGuideSelectorGuard({
    scope: guide.scope,
    currentScope,
    isScopePending: isPending,
  });
  const { scope, flow, live } = guide;
  const isOn = isGuide && guide.isShown && scope === currentScope && !isPending;
  const { feeWays, account } = useEarnFloatingGuideActions({
    guide,
    enabled: isOn,
    selectorGuard,
  });
  const step = flow.current;
  // A closed card is its step's, for its account: the next step, or another
  // account, shows its own
  const cardKey = JSON.stringify([currentScope, step]);
  const [closedCardKey, setClosedCardKey] = useState<string>();
  const isClosed = closedCardKey === cardKey;
  const networkId = getEarnGuideNetworkId();
  // Pay with's own candidates: none means nothing in the wallet pays (GUIDE-08)
  const payTokens = usePayTokens({
    accountId: account?.accountId ?? '',
    indexedAccountId: account?.indexedAccountId,
    networkId,
    depositSymbol: EARN_GUIDE_SYMBOL,
    acrossNetworks: true,
    enabled: Boolean(isOn && step === 'deposit' && account),
  });
  const isPayKnown = Boolean(account && payTokens.isLoaded);
  const hasNothingToPay = Boolean(
    isOn && step === 'deposit' && isPayKnown && !payTokens.heldTokens.length,
  );
  const usdcNeed = useMemo<IEarnWayNeed | undefined>(
    () =>
      hasNothingToPay && account
        ? {
            token: getEarnGuideToken(tokenLogoURI),
            networkId,
            accountId: account.accountId,
            walletId: account.walletId,
            indexedAccountId: account.indexedAccountId,
            amount: '0',
            held: '0',
            open: true,
          }
        : undefined,
    [account, hasNothingToPay, networkId, tokenLogoURI],
  );
  const refreshPay = payTokens.refresh;
  const refreshUsdc = useCallback(async () => {
    await refreshPay();
  }, [refreshPay]);
  // The row a fee shortfall uses, with USDC as the coin (D124, P460)
  const usdcWays = useEarnWays({
    need: usdcNeed,
    purpose: 'balance',
    refresh: refreshUsdc,
    isCurrent: selectorGuard.isCurrent,
    enabled: hasNothingToPay,
  });

  // The fee step's ways own the button until ETH lands, then say so before
  // it turns into Deposit (D176, P503)
  let buttonWays: IEarnWaysState | undefined;
  if (isDesktopDesign && isClosed) {
    buttonWays = undefined;
  } else if (isOn && (step === 'fee' || feeWays.phase === 'added')) {
    buttonWays = feeWays;
  } else if (hasNothingToPay) {
    buttonWays = usdcWays;
  }
  const runButtonWays = useCallback(() => {
    if (buttonWays && selectorGuard.isCurrent()) void buttonWays.run();
  }, [buttonWays, selectorGuard]);
  const waysButton = buttonWays?.active ? buttonWays.button : undefined;
  const footerAction = useMemo<IManagePositionFooterAction | undefined>(
    () =>
      waysButton
        ? {
            text: waysButton.label,
            onPress: runButtonWays,
            loading: waysButton.loading,
            disabled: waysButton.disabled,
          }
        : undefined,
    [runButtonWays, waysButton],
  );
  const slotWays = buttonWays?.visible ? buttonWays : undefined;

  const viewPortfolio = useCallback(() => {
    if (!selectorGuard.isCurrent()) return;
    // The guide ends on a position only (D172)
    if (live?.hasPositions) earnGuideStore.save(scope, { completed: true });
    const focusProtocols = [EARN_GUIDE_PROVIDER];
    if (platformEnv.isNative) {
      navigation.popStack();
      EarnNavigation.pushToEarnPositions(navigation, { focusProtocols });
      return;
    }
    navigation.pop();
    void EarnNavigation.popToEarnHome(navigation, {
      tab: 'portfolio',
      focusProtocols,
    });
  }, [live?.hasPositions, navigation, scope, selectorGuard]);
  const isViewStep = isOn && step === 'view' && isGuideOffer;
  const endOnStrip = useCallback(() => {
    if (selectorGuard.isCurrent() && live?.hasPositions)
      earnGuideStore.save(scope, { completed: true });
  }, [live?.hasPositions, scope, selectorGuard]);
  const closeCard = useCallback(() => setClosedCardKey(cardKey), [cardKey]);

  const { index, total } = getGuideProgress(flow);
  const stepPlace = { index, total };
  const depositTitle = intl.formatMessage({
    id: ETranslations.earn_guide_deposit_usdc__title,
  });
  let card: IEarnGuideStepCard | undefined;
  if (isOn && !isClosed && step === 'fee') {
    card = {
      testID: 'earn-guide-card-fee',
      title: intl.formatMessage({
        id: ETranslations.earn_guide_add_eth_step__title,
      }),
      // Interim until earn_guide_fee__desc ('Fees on Base are paid in ETH,
      // not USDC.') lands
      body: intl.formatMessage(
        { id: ETranslations.earn_guide_gas_body__desc },
        { amount: EARN_GUIDE_SUGGESTED_GAS },
      ),
      step: stepPlace,
      primary:
        waysButton && !waysButton.disabled
          ? {
              label: intl.formatMessage({
                id: ETranslations.earn_guide_add_eth__action,
              }),
              onPress: runButtonWays,
              loading: waysButton.loading,
            }
          : undefined,
      onClose: closeCard,
    };
  } else if (
    isOn &&
    !isClosed &&
    step === 'deposit' &&
    !isDepositSent &&
    isPayKnown
  ) {
    // Body copy pending: earn_guide_add_usdc__desc ('Buy or receive USDC on
    // Base.') and earn_guide_deposit__desc ('Type an amount or use Max, then
    // Deposit.')
    card = hasNothingToPay
      ? {
          testID: 'earn-guide-card-usdc',
          title: depositTitle,
          step: stepPlace,
          primary:
            waysButton && !waysButton.disabled
              ? {
                  // Interim until earn_guide_add_usdc__action ('Add USDC')
                  label: intl.formatMessage(
                    { id: ETranslations.defi_emode_get_symbol__action },
                    { symbol: EARN_GUIDE_SYMBOL },
                  ),
                  onPress: runButtonWays,
                  loading: waysButton.loading,
                }
              : undefined,
          onClose: closeCard,
        }
      : {
          testID: 'earn-guide-card-deposit',
          title: depositTitle,
          step: stepPlace,
          onClose: closeCard,
        };
  }
  const stripCard: IEarnGuideStepCard | undefined =
    isViewStep && !isClosed
      ? {
          testID: 'earn-guide-card-view',
          title: intl.formatMessage({
            id: ETranslations.earn_guide_view_your_portfolio__title,
          }),
          // Interim until earn_guide_view_portfolio__desc ('Track earnings
          // and withdraw there.') lands
          body: intl.formatMessage({
            id: ETranslations.earn_guide_done_body__desc,
          }),
          step: stepPlace,
          primary: {
            // Interim until earn_guide_view_portfolio__action ('View
            // portfolio') lands
            label: intl.formatMessage({
              id: ETranslations.earn_my_portfolio__title,
            }),
            onPress: viewPortfolio,
          },
          onClose: closeCard,
        }
      : undefined;
  // A phone's keyboard leaves no room over the button for a card
  const footerCard = isKeyboardShown ? undefined : card;
  const isCardShown = Boolean(footerCard || stripCard);
  useEffect(
    () => (isCardShown ? earnGuideStore.openWindowCard() : undefined),
    [isCardShown],
  );
  const footerSlot = useMemo<IEarnGuideFooterSlot | undefined>(
    () =>
      footerCard || slotWays ? { card: footerCard, ways: slotWays } : undefined,
    [footerCard, slotWays],
  );
  return {
    isGuidedDeposit:
      isOn &&
      isGuideOffer &&
      !isDepositSent &&
      (step === 'fee' || step === 'deposit'),
    footerAction,
    footerSlot,
    stripCard,
    onStripPress: isViewStep ? endOnStrip : undefined,
  };
}
