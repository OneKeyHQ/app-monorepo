import type { ComponentProps, ReactNode } from 'react';
import {
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import BigNumber from 'bignumber.js';
import { noop } from 'lodash';
import { useIntl } from 'react-intl';

import {
  Icon,
  SizableText,
  Spinner,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useAccountSelectorTrigger } from '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorTrigger';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  useActiveAccount,
  useSelectedAccount,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useEarnPortfolioInvestmentsAtom } from '@onekeyhq/kit/src/states/jotai/contexts/earn';
import { validateAmountInputForStaking } from '@onekeyhq/kit/src/utils/validateAmountInput';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  ArbitrumUSDC,
  ArbitrumUSDai,
  EthereumWETH,
} from '@onekeyhq/shared/src/consts/addresses';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalStakingRoutes,
  ETabEarnRoutes,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { normalizeTokenContractAddress } from '@onekeyhq/shared/src/utils/tokenAddressUtils';
import type { IEarnUtmParams } from '@onekeyhq/shared/types/staking';

import { EarnFormFooter } from '../../../Staking/components/EarnFormFooter';
import {
  EarnAmountBoxCarryContext,
  StakingAmountInput,
} from '../../../Staking/components/StakingAmountInput';
import { ProtocolSwitchRow } from '../../../Staking/components/UniversalStake';
import {
  EarnFormCompactContext,
  EarnFormOffersInlineContext,
  EarnOutcomeCarryContext,
} from '../../../Staking/components/UniversalStake/EarnFormSummary';
import { useCommittedEarnScopeGuard } from '../../../Staking/hooks/useCommittedEarnScopeGuard';
import { useEarnAccount } from '../../../Staking/hooks/useEarnAccount';
import { easeModalHeightChanges } from '../../../Staking/hooks/useFitModalHeight';
import { LOADING_HEADER_CONTROLS } from '../../../Staking/pages/ManagePosition/components/HeaderRight';
import {
  ManagePositionContent,
  ManageSectionShell,
} from '../../../Staking/pages/ManagePosition/components/ManagePositionContent';
import { EManagePositionType } from '../../../Staking/pages/ManagePosition/hooks/useManagePage';
import {
  buildDepositRoute,
  getCatalogDepositRoute,
  getDepositRoute,
} from '../../components/desktopHome/desktopCatalog';
import { EarnAccountMarketsError } from '../../components/desktopHome/EarnAccountMarketsError';
import {
  findPositionDeposit,
  sumPortfolioDeposits,
} from '../../components/desktopHome/earnDesktopHome.utils';
import { useEarnDesktopHomeCopy } from '../../components/desktopHome/earnDesktopHomeCopy';
import { buildKeyboardPressProps } from '../../components/desktopHome/earnDesktopPressable';
import { isGuideVaultOffer } from '../../components/desktopHome/earnGuide.utils';
import { useEarnGuideWindow } from '../../components/desktopHome/useEarnGuideWindow';
import { EarnGuideFooterSlotContext } from '../../components/phoneGuide/earnGuideFooterSlot';
import { EarnPhoneGuideCard } from '../../components/phoneGuide/EarnPhoneGuideCard';
import { useEarnPhonePhase, useIsEarnPhoneSheet } from '../../earnPhoneRollout';
import { EarnNavigation } from '../../earnUtils';
import { isEarnOwnerGuardedAccount } from '../../hooks/earnOwnerGuard';
import { useEarnAccountKey } from '../../hooks/useEarnAccountKey';
import {
  isEarnDesktopDesignPlatform,
  useIsEarnDesktopDesign,
  useIsEarnWindowColumns,
  usesDesktopEarnReads,
} from '../../hooks/useEarnLayout';
import { useEarnSelectorRevision } from '../../hooks/useEarnSelectorRevision';
import { useVerifiedExternalWalletOwner } from '../../hooks/useVerifiedExternalWalletOwner';
import { getEarnProtocol, takesEarnPayWith } from '../../protocols';
import {
  earnPortfolioAccountScope,
  earnPortfolioDataScope,
} from '../../utils/portfolioAccountScope';
import { USD_AI_USDC_PAY_KEY } from '../../utils/usdAiOtherStrategy';
import { getEarnAssetClassLabel } from '../EarnAssetSelect/earnAssetClassLabel';
import { EarnAssetLogos } from '../EarnAssetSelect/EarnAssetLogos';
import { scopeAssetSelectTokens } from '../EarnAssetSelect/earnAssetSelect.utils';

import { getEarnDraftExternalIdentity } from './earnDraftExternalIdentity';
import {
  buildOffersFirstFrameKey,
  catalogFrameKey,
  readFirstFrame,
} from './earnFirstFrameCache';
import {
  EarnFormRunningContext,
  EarnServerOrderDepositContext,
  useEarnFormRunningState,
} from './earnFormRunning';
import { EarnOfferFacts, warmEarnOfferFacts } from './EarnOfferFacts';
import { EarnOfferOptionCard } from './EarnOfferOptionCard';
import {
  EARN_COLUMN_FADE,
  EarnOfferFormSkeleton,
  EarnOffersBesideLayout,
} from './EarnOffersBesideLayout';
import {
  getEarnPaymentAssetId,
  parseEarnProtocolOfferKey,
  parsePickedPayTokenKey,
} from './earnRouter.utils';
import {
  buildOfferRowProps,
  getOfferLogo,
  getOfferSymbol,
  getOfferTarget,
  useEarnRouterOffers,
} from './EarnRouterOffer';
import { getCachedPayWithSwapNetworks } from './EarnRouterPayWith';
import {
  EarnOfferCardsSkeleton,
  EarnPositionSkeleton,
  EarnWindowPlaceholder,
} from './EarnWindowSkeleton';
import {
  clearEarnOffersSheet,
  publishEarnOffersSheet,
} from './phone/earnOffersSheetStore';
import { EarnSheetPhoneLayout } from './phone/EarnSheetPhoneLayout';
import {
  getCatalogClassHint,
  getOfferNetwork,
  getOfferNetworkId,
  matchesOfferAssetPick,
} from './useEarnNetworkAssets';
import { useEarnOfferDeposit } from './useEarnOfferDeposit';
import { useEarnOfferVisibility } from './useEarnOfferVisibility';
import { warmEarnDepositFormData } from './warmEarnDepositFormData';

import type { IEarnDepositDoneInfo } from './EarnDepositDone';
import type { IEarnDefaultPaySymbolResolver } from './earnRouter.utils';
import type { IEarnNetworkAssets } from './useEarnNetworkAssets';
import type { IEarnAmountBoxCarry } from '../../../Staking/components/StakingAmountInput';
import type { IEarnOutcome } from '../../../Staking/components/UniversalStake/EarnFormSummary';
import type { IHeaderRightViewProps } from '../../../Staking/pages/ManagePosition/components/HeaderRight';
import type {
  IManagePositionFooterAction,
  IManagePositionPayWith,
} from '../../../Staking/pages/ManagePosition/components/ManagePositionContent';
import type { IWithdrawSuccessInfo } from '../../../Staking/pages/ManagePosition/components/WithdrawSection';
import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';
import type {
  IEarnAssetClass,
  IEarnAssetPick,
  IEarnAssetSelectToken,
} from '../EarnAssetSelect/earnAssetSelect.utils';

// A narrow window or extension popup may hand off just the old route key.
// Resolve it before looking at catalog IDs, which can reuse the same string.
function legacyDepositRoute(key: string, networkId: string, symbol: string) {
  const protocol = parseEarnProtocolOfferKey(key, networkId);
  if (protocol) {
    return buildDepositRoute({ kind: 'protocol', symbol, ...protocol });
  }
  const [provider, marketNetworkId, marketAddress, reserveAddress, extra] =
    key.split(':');
  if (
    !provider ||
    marketNetworkId !== networkId ||
    !marketAddress ||
    reserveAddress === undefined ||
    extra !== undefined
  )
    return undefined;
  return buildDepositRoute({
    kind: 'lending',
    networkId,
    symbol,
    provider,
    marketAddress,
    reserveAddress,
  });
}

// The protocol row over a form for a token's one offer on a network: the
// protocol and its rate, as a position's modal names the protocol it is for.
// Without the rate, the protocol alone: a withdrawal's channel, where the
// rate and TVL that pick a deposit tell nothing (OK-69219)
export function EarnOfferRow({
  offer,
  networkLogoURI,
  showRate = true,
}: {
  offer: IEarnDesktopHoldOffer;
  networkLogoURI?: string;
  showRate?: boolean;
}) {
  const intl = useIntl();
  const { aprElement, tvlText, ...names } = buildOfferRowProps(offer, { intl });
  return (
    <ProtocolSwitchRow
      testID="earn-offer-switch"
      {...names}
      aprElement={showRate ? aprElement : null}
      tvlText={showRate ? tvlText : undefined}
      networkLogoURI={networkLogoURI}
      isSwitchEnabled={false}
      showChevron={false}
      onPress={noop}
    />
  );
}

function DesktopOfferFacts({
  catalogRows,
  ...props
}: ComponentProps<typeof EarnOfferFacts> &
  Pick<IEarnNetworkAssets, 'catalogRows'>) {
  const depositedFiatValue = useEarnOfferDeposit(
    props.offer,
    catalogRows,
    props.symbol,
  );
  return <EarnOfferFacts {...props} depositedFiatValue={depositedFiatValue} />;
}

// Every offer for the token on this network, each a card in view, as the
// Swap page lists its routes: a press picks it at once, and the form takes
// it with what was typed. The pointer over a card reads its form ahead
function EarnOfferRoutes({
  offers,
  selectedKey,
  accountWarning,
  networkLogoURI,
  tokenOf,
  payRouteOf,
  showsNetwork = false,
  compactSpacing = false,
  disabled = false,
  footer,
  renderFacts,
  onSelect,
  onHoverIn,
}: {
  offers: IEarnDesktopHoldOffer[];
  selectedKey?: string;
  accountWarning?: string;
  // The network's logo where an offer carries none of its own
  networkLogoURI?: string;
  // The offers span networks (All Networks): each card names its own
  showsNetwork?: boolean;
  compactSpacing?: boolean;
  // A card's facts, which show while it is the one picked
  renderFacts?: (
    offer: IEarnDesktopHoldOffer,
    isSelected: boolean,
  ) => ReactNode;
  // Comparing a kind of token: each card's token
  tokenOf?: (
    offer: IEarnDesktopHoldOffer,
  ) => { symbol: string; logoURI?: string } | undefined;
  // What comes before a card's deposit: a swap or a bridge from Pay with
  payRouteOf?: (offer: IEarnDesktopHoldOffer) => 'swap' | 'bridge' | undefined;
  // A deposit or a swap is running: no other card is picked until it ends
  disabled?: boolean;
  // Under the cards: the token's whole kind
  footer?: ReactNode;
  onSelect: (offer: IEarnDesktopHoldOffer) => void;
  onHoverIn: (offer: IEarnDesktopHoldOffer) => void;
}) {
  const intl = useIntl();
  const listRef = useEarnOfferVisibility(
    selectedKey,
    offers,
    compactSpacing ? EARN_COLUMN_FADE : 0,
  );
  return (
    <YStack gap="$3">
      <YStack
        ref={listRef as never}
        testID="earn-offer-routes"
        role="radiogroup"
        aria-label={intl.formatMessage({ id: ETranslations.global_protocol })}
        gap={compactSpacing ? '$1.5' : '$3'}
      >
        {offers.map((offer) => (
          <EarnOfferOptionCard
            key={offer.key}
            compact={compactSpacing}
            testID={`earn-offer-${offer.key}`}
            offer={offer}
            networkLogoURI={getOfferNetwork(offer).logoURI || networkLogoURI}
            networkName={showsNetwork ? getOfferNetwork(offer).name : undefined}
            token={tokenOf?.(offer)}
            accountWarning={
              offer.key === selectedKey ? accountWarning : undefined
            }
            payRoute={payRouteOf?.(offer)}
            isSelected={offer.key === selectedKey}
            facts={renderFacts?.(offer, offer.key === selectedKey)}
            disabled={disabled || offer.catalogOffer?.disable}
            onSelect={onSelect}
            onHoverIn={onHoverIn}
          />
        ))}
      </YStack>
      {footer}
    </YStack>
  );
}

// The last row under one token's cards, also under its only one (D212):
// its whole kind, at the best rate any of them pays. A press compares them
// all (D130); the phone design's Offers page ends on it too (P412)
export function EarnClassHint({
  label,
  logos,
  rate,
  disabled = false,
  onPress,
}: {
  label: string;
  logos: string[];
  // Unset where none of the kind pays a rate yet
  rate?: number;
  // A deposit or a swap is running: the window stays until it ends
  disabled?: boolean;
  onPress: () => void;
}) {
  const intl = useIntl();
  const copy = useEarnDesktopHomeCopy();
  return (
    <XStack
      testID="earn-offer-class-hint"
      role="button"
      aria-disabled={disabled ? true : undefined}
      group
      ai="center"
      gap="$3"
      px="$4"
      py="$3"
      borderRadius="$3"
      borderCurve="continuous"
      borderWidth={1}
      borderColor="$borderSubdued"
      borderStyle="dashed"
      userSelect="none"
      cursor={disabled ? 'default' : 'pointer'}
      hoverStyle={disabled ? undefined : { bg: '$bgHover' }}
      pressStyle={disabled ? undefined : { bg: '$bgActive' }}
      onPress={disabled ? undefined : onPress}
      {...(disabled ? undefined : buildKeyboardPressProps(onPress, 2))}
    >
      <EarnAssetLogos logos={logos} size="xs" />
      <SizableText size="$bodyMd" color="$textSubdued" flex={1} minWidth={0}>
        {copy.earnClassHint(label)}
      </SizableText>
      {rate ? (
        <SizableText size="$bodyMdMedium" flexShrink={0}>
          {intl.formatMessage(
            { id: ETranslations.earn_offer_up_to_rate__title },
            { rate: `${rate.toFixed(2)}%` },
          )}
        </SizableText>
      ) : null}
      <Icon
        name="ChevronRightSmallOutline"
        size="$5"
        color="$iconSubdued"
        flexShrink={0}
      />
    </XStack>
  );
}

// Beside the form the offers' column stands in for the protocol row: the
// slot stays set, so the form keeps the deposit modal's ways (the amount
// carried across a switch, the balance kept), and draws nothing
const ROUTES_BESIDE_SLOT = <Fragment />;

// The form a protocol fills, as ManagePositionContent picks it. A switch
// within one form keeps it, typed amount and all: it shows the last
// protocol's figures, its button waiting, until the new ones arrive. A
// protocol that fills another form starts it over with what was typed
function getOfferFormKind(offer: IEarnDesktopHoldOffer, symbol: string) {
  if (offer.kind === 'lending') {
    return 'normal';
  }
  if (earnUtils.isPendleProvider({ providerName: offer.item.provider.name })) {
    return 'pendle';
  }
  const normalizedSymbol = symbol.toLowerCase();
  if (normalizedSymbol === 'usde' || normalizedSymbol === 'ada') {
    return normalizedSymbol;
  }
  return 'normal';
}

function isConfirmedChainNativeSymbol(
  offerNetworkId: string,
  symbol: string,
  loadedNetwork?: { id: string; symbol?: string } | null,
) {
  const upper = symbol.trim().toUpperCase();
  if (!upper) return false;
  if (loadedNetwork && loadedNetwork.id === offerNetworkId) {
    return loadedNetwork.symbol?.trim().toUpperCase() === upper;
  }
  const ids = getNetworkIdsMap();
  if (
    offerNetworkId === ids.eth ||
    offerNetworkId === ids.arbitrum ||
    offerNetworkId === ids.base ||
    offerNetworkId === 'evm--10'
  ) {
    return upper === 'ETH';
  }
  if (offerNetworkId === 'evm--56') return upper === 'BNB';
  if (offerNetworkId === 'evm--137') {
    return upper === 'POL' || upper === 'MATIC';
  }
  if (offerNetworkId === 'evm--43114') return upper === 'AVAX';
  if (offerNetworkId === ids.sol) return upper === 'SOL';
  return false;
}

type IOfferFormParams = {
  networkId: string;
  symbol: string;
  provider: string;
  vault?: string;
  type?: EManagePositionType;
  marketAddress?: string;
  reserveAddress?: string;
  accountId: string;
  indexedAccountId?: string;
  fallbackTokenImageUri?: string;
};

// The account a network's Earn reads with (useEarnAccount there)
type IOfferEarnAccount = ReturnType<typeof useEarnAccount>['earnAccount'];

// Lending supply goes through the market's own account on its network, as
// the Borrow pages pass it: `earnAccount` is that network's. The form and
// reading it ahead both take it from here, so they ask for the same data
function getLendingFormAccount({
  earnAccount,
  othersWalletAccountId,
  indexedAccountId,
}: {
  earnAccount?: IOfferEarnAccount;
  othersWalletAccountId?: string;
  indexedAccountId?: string;
}) {
  return {
    accountId: earnAccount?.account?.id || othersWalletAccountId || '',
    indexedAccountId:
      earnAccount?.account?.indexedAccountId ?? indexedAccountId,
  };
}

// The params the form for an offer reads its data with: the same for the
// form and for reading it ahead. A market on another network than
// `networkId` takes that network's account (`offerEarnAccount`)
function useOfferFormParams({
  networkId,
  symbol,
  logoURI,
  logoOf,
}: {
  networkId: string;
  symbol: string;
  logoURI?: string;
  // Comparing a kind of token, each offer's token has its own logo
  logoOf?: (symbol: string) => string | undefined;
}) {
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const indexedAccountId =
    selectedAccount.indexedAccountId || activeAccount.indexedAccount?.id;
  const { earnAccount } = useEarnAccount({
    networkId,
    accountId: selectedAccount.othersWalletAccountId,
    indexedAccountId,
  });
  return useCallback(
    (
      offer: IEarnDesktopHoldOffer,
      offerEarnAccount?: IOfferEarnAccount,
    ): IOfferFormParams => {
      const offerSymbol = getOfferSymbol(offer, symbol);
      const offerLogo = logoOf?.(offerSymbol) ?? logoURI;
      // Each offer on its own network: across networks they differ
      const offerNetworkId = getOfferNetworkId(offer) || networkId;
      if (offer.kind === 'lending') {
        const { offer: lending } = offer;
        return {
          networkId: offerNetworkId,
          symbol: lending.symbol,
          provider: lending.market.provider,
          type: EManagePositionType.Supply,
          marketAddress: lending.market.marketAddress,
          reserveAddress: lending.reserveAddress,
          ...getLendingFormAccount({
            earnAccount:
              offerEarnAccount ??
              (offerNetworkId === networkId ? earnAccount : undefined),
            othersWalletAccountId: selectedAccount.othersWalletAccountId,
            indexedAccountId,
          }),
          fallbackTokenImageUri: offerLogo ?? lending.logoURI,
        };
      }
      const providerName = offer.item.provider.name;
      return {
        networkId: offerNetworkId,
        symbol: offerSymbol,
        provider: providerName,
        vault: earnUtils.shouldSendEarnProtocolVault({ providerName })
          ? offer.item.provider.vault
          : undefined,
        // Cross-network, the form takes the external wallet's account only
        accountId: selectedAccount.othersWalletAccountId || '',
        indexedAccountId,
        fallbackTokenImageUri: offerLogo,
      };
    },
    [
      earnAccount,
      indexedAccountId,
      logoOf,
      logoURI,
      networkId,
      selectedAccount.othersWalletAccountId,
      symbol,
    ],
  );
}

// Reads an offer's form ahead, so it opens complete: the card under the
// pointer, or the better rate a withdrawal's done view offers before its
// Deposit is pressed
export function useWarmOfferForm(args: {
  networkId: string;
  symbol: string;
  logoURI?: string;
  logoOf?: (symbol: string) => string | undefined;
}) {
  const buildParams = useOfferFormParams(args);
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const othersWalletAccountId = selectedAccount.othersWalletAccountId;
  const indexedAccountId =
    selectedAccount.indexedAccountId || activeAccount.indexedAccount?.id;
  const { networkId } = args;
  return useCallback(
    (offer: IEarnDesktopHoldOffer) => {
      if (offer.catalogOffer) return;
      const offerNetworkId = getOfferNetworkId(offer);
      if (
        offer.kind !== 'lending' ||
        !offerNetworkId ||
        offerNetworkId === networkId
      ) {
        warmEarnDepositFormData(buildParams(offer));
        return;
      }
      // A market on another network: its form reads with that network's
      // account (useEarnAccount there), so it is read ahead with the same
      // one, or not at all
      void backgroundApiProxy.serviceStaking
        .getEarnAccount({
          accountId: othersWalletAccountId || '',
          indexedAccountId,
          networkId: offerNetworkId,
          btcOnlyTaproot: true,
        })
        .then((earnAccount) => {
          if (earnAccount?.account) {
            warmEarnDepositFormData(buildParams(offer, earnAccount));
          }
        })
        .catch(() => undefined);
    },
    [buildParams, indexedAccountId, networkId, othersWalletAccountId],
  );
}

// Keep the offer picker mounted without opening a payment or transaction
// form for a network this account cannot use.
function SwitchDepositAccount({
  symbol,
  logoURI,
  networkLogoURI,
  onOpenAssetSelect,
  offerSwitch,
}: {
  symbol: string;
  logoURI?: string;
  networkLogoURI?: string;
  onOpenAssetSelect?: () => void;
  offerSwitch: ReactNode;
}) {
  const intl = useIntl();
  const copy = useEarnDesktopHomeCopy();
  const currency = useCurrency();
  const { showAccountSelector } = useAccountSelectorTrigger({
    num: 0,
    showConnectWalletModalInDappMode: true,
    dimWindowUnder: true,
  });
  return (
    <YStack px="$5" pt="$2.5" pb="$2" gap="$5">
      <StakingAmountInput
        title={intl.formatMessage({ id: ETranslations.earn_deposit })}
        value=""
        disabled
        forceSubduedBackground
        hideStages
        onChange={noop}
        onSelectPercentageStage={noop}
        tokenSelectorTriggerProps={{
          selectedTokenImageUri: logoURI,
          selectedNetworkImageUri: networkLogoURI,
          selectedTokenSymbol: symbol,
          onPress: onOpenAssetSelect,
          ...buildKeyboardPressProps(onOpenAssetSelect, 2),
        }}
        valueProps={{ value: '0', currency: currency.symbol }}
        inputProps={{
          placeholder: '0',
          readonly: true,
          tabIndex: -1,
          'aria-disabled': true,
        }}
      />
      {offerSwitch}
      <EarnFormFooter
        isInModalContext
        confirmText={copy.switchAccount}
        confirmButtonProps={{
          testID: 'earn-offer-switch-account',
          onPress: showAccountSelector,
        }}
      />
    </YStack>
  );
}

// The deposit side of the manage form for the chosen offer, with Pay with
function OfferDepositForm({
  offer,
  catalogEnabled,
  symbol,
  networkId,
  logoURI,
  initialAmount,
  payWith,
  offerSwitch,
  onAmountChange,
  onHeaderRightChange,
  onDeposited,
  footerActionOverride,
  logoOf,
  utm,
}: {
  offer: IEarnDesktopHoldOffer;
  catalogEnabled: boolean;
  symbol: string;
  networkId: string;
  logoURI?: string;
  logoOf?: (symbol: string) => string | undefined;
  initialAmount?: string;
  payWith: IManagePositionPayWith;
  offerSwitch: ReactNode;
  onAmountChange: (amount: string) => void;
  onHeaderRightChange?: (view: IHeaderRightViewProps | null) => void;
  onDeposited?: (amount?: string, info?: IWithdrawSuccessInfo) => void;
  footerActionOverride?: IManagePositionFooterAction;
  utm?: IEarnUtmParams;
}) {
  const buildParams = useOfferFormParams({
    networkId: getOfferNetworkId(offer) || networkId,
    symbol,
    logoURI,
    logoOf,
  });
  const params = useMemo(() => buildParams(offer), [buildParams, offer]);

  return (
    <ManagePositionContent
      catalogProtocol={
        catalogEnabled && offer.kind === 'protocol' && offer.catalogOffer
          ? offer.item
          : undefined
      }
      depositOnly
      isInModalContext
      {...params}
      initialAmount={initialAmount}
      providerDisplayName={
        offer.kind === 'lending' ? offer.offer.marketLabel : undefined
      }
      providerLogoUri={
        offer.kind === 'lending' ? offer.offer.market.logoURI : undefined
      }
      payWith={payWith}
      offerSwitch={offerSwitch}
      onAmountChange={onAmountChange}
      onHeaderRightChange={onHeaderRightChange}
      onDeposited={onDeposited}
      footerActionOverride={footerActionOverride}
      utm={utm}
    />
  );
}

// The kind's token the wallet holds the most of here, by value
function largestHeldSymbol(
  tokens: IEarnAssetSelectToken[] | undefined,
  assetClass: IEarnAssetClass,
) {
  return (tokens ?? [])
    .filter((token) => token.type === assetClass && token.fiatValue)
    .toSorted((a, b) => (b.fiatValue ?? 0) - (a.fiatValue ?? 0))[0]?.symbol;
}

function getOfferDirectInputsKey(
  scope: string,
  offer: IEarnDesktopHoldOffer,
): string | undefined {
  if (offer.kind !== 'protocol') return undefined;
  const netId = getOfferNetworkId(offer);
  const provider = offer.item.provider.name.toLowerCase();
  const vault = (offer.item.provider.vault ?? '').trim().toLowerCase();
  return `${scope}|${netId}|${provider}|${vault}`;
}

type IEarnOfferDraft = {
  amount?: string;
  amountPayCurrency?: string;
  amountPayKey?: string;
  amountPayAsset?: string;
  payKey?: string;
  strategyPickedPayKey?: string;
};

/**
 * The deposit modal opened for a token on one network (a row of Earns on
 * your holding, or a better rate after a withdrawal): every offer for it
 * there, the best rate first unless one is asked for. Switching offers keeps
 * the amount and the Pay with token
 */
function EarnOffersDepositContent({
  symbol,
  networkId,
  logoURI,
  offerKey,
  depositRoute,
  vaultPageOfferKey,
  offerOnly,
  routesBeside = false,
  amount,
  onHeaderRightChange,
  onDeposited,
  footerActionOverride,
  isGuide = false,
  isGuideDepositSent,
  onAmountChange,
  onOfferChange,
  assetPick,
  networkAssets,
  onAssetPickChange,
  onOpenAssetSelect,
  pickPill,
  startPayKey,
  startStrategyPickedPayKey,
  startAmountPayCurrency,
  startAmountPayKey,
  getScopedAmountPayAsset,
  hasInitialAmountProp,
  onLeaveForDetails,
  onScopedPayKeyChange,
  onScopedAmountChange,
  isScopedDraftCurrent,
  onCompareClass,
  onRunningChange,
  phoneNetworkField,
  onOfferMissing,
  utm,
}: {
  symbol: string;
  networkId: string;
  logoURI?: string;
  offerKey?: string;
  depositRoute?: string;
  // The offer whose vault page opened the window, its own Deposit (P489):
  // Details on it goes back to that page instead of pushing it again
  vaultPageOfferKey?: string;
  // That offer alone, with none to switch to (a details page's own deposit)
  offerOnly?: boolean;
  // The modal opened wide for the offers' column beside the form
  routesBeside?: boolean;
  // An amount of the token itself to start on (what a withdrawal took out)
  amount?: string;
  onHeaderRightChange?: (view: IHeaderRightViewProps | null) => void;
  // Once the deposit is out, in place of closing: what went in and where,
  // for the modal's done view
  onDeposited?: (
    amount: string,
    done: IEarnDepositDoneInfo,
    isReceiptCurrent: () => boolean,
  ) => void;
  footerActionOverride?: IManagePositionFooterAction;
  // The Earn guide opened the window: its step cards show here (GUIDE-01)
  isGuide?: boolean;
  // A deposit went out from the guide's window, its position not in yet
  isGuideDepositSent?: boolean;
  onAmountChange?: (amount: string) => void;
  // The offer the form is on, as it starts and after each switch
  onOfferChange?: (offerKey: string) => void;
  // What the pick at the head of the form chose to earn on: a token, or a
  // kind of token compared across its tokens here. Unset, the symbol's
  // offers
  assetPick?: IEarnAssetPick;
  // What the network pays on, token by token: a kind's offers come from it
  networkAssets?: IEarnNetworkAssets;
  // The line under one token's offers that compares its whole kind
  onAssetPickChange?: (pick: IEarnAssetPick) => void;
  // With no payment account, the amount box can still pick another asset.
  onOpenAssetSelect?: () => void;
  // The desktop design's Compare all: the home's list of the kind (D130),
  // in place of comparing it here
  onCompareClass?: (assetClass: IEarnAssetClass) => void;
  // A deposit or a swap starts or ends: the title's pick holds still
  // meanwhile, as the window's cards do
  onRunningChange?: (isRunning: boolean) => void;
  // The phone design's Offers page: the network field over its rows (P413)
  phoneNetworkField?: ReactNode;
  // The offer asked for is a vault the offers don't list (withdraw-only, or
  // no longer listed): the window opens that vault's own form, never another
  // vault's (VAULT-07)
  onOfferMissing?: (vault: {
    networkId: string;
    provider: string;
    vault?: string;
  }) => void;
  // The pick's control, at the head of the form
  pickPill?: ReactNode;
  // A campaign link's attribution (a vault page's Deposit): the deposits
  // carry it, as the single vault's form does whichever protocol it switches
  // to
  utm?: IEarnUtmParams;
  // Pay with's token to start on (the window opened again as it was left)
  startPayKey?: string;
  startStrategyPickedPayKey?: string;
  startAmountPayCurrency?: string;
  startAmountPayKey?: string;
  getScopedAmountPayAsset: () => string | undefined;
  hasInitialAmountProp?: boolean;
  draftOwner?: { accountId: string; ownerToken: string };
  onScopedPayKeyChange?: (
    value: string | undefined,
    strategyPickedValue?: string,
  ) => void;
  onScopedAmountChange?: (meta: {
    amount: string;
    amountPayCurrency?: string;
    amountPayKey?: string;
    amountPayAsset?: string;
  }) => void;
  isScopedDraftCurrent?: () => boolean;
  // Details closes the window for an offer's page: what the window held, so
  // Back from that page can open it again
  onLeaveForDetails?: (
    page:
      | ETabEarnRoutes.BorrowReserveDetails
      | ETabEarnRoutes.EarnProtocolDetails,
    left: {
      offerKey: string;
      depositRoute?: string;
      // The offer's network, which the window opens on again
      networkId: string;
      amount?: string;
      payKey?: string;
      accountId?: string;
    },
  ) => void;
}) {
  const intl = useIntl();
  // The phone design's panel (P410): one offer card opening the Offers page,
  // the offer's strip under the form, its pages pushed in the panel
  const desktopCatalog = useIsEarnDesktopDesign();
  const isPhoneSheet = useIsEarnPhoneSheet();
  const isPhoneHome = useEarnPhonePhase('home');
  // A form here running a deposit or a swap holds the window still until
  // it ends (D205, D234): the cards, the kind's row and the facts' way to
  // the details page. Read through a ref by the handlers a press calls
  const { isRunning, begin: beginRunning } = useEarnFormRunningState();
  const isRunningRef = useRef(isRunning);
  isRunningRef.current = isRunning;
  useEffect(() => {
    if (!onRunningChange) return undefined;
    onRunningChange(isRunning);
    return isRunning ? () => onRunningChange(false) : undefined;
  }, [isRunning, onRunningChange]);
  const pickedClass: IEarnAssetClass | undefined =
    assetPick?.kind === 'class' ? assetPick.assetClass : undefined;
  const pickedAssetId =
    assetPick?.kind === 'token' ? assetPick.assetId : undefined;
  const tokenSymbol = assetPick?.kind === 'token' ? assetPick.symbol : symbol;
  // The pick's network, or every network (11-05): the router lists each
  // network's offers for it, Pay with bridging where its token is elsewhere
  const scopeNetworkId = assetPick?.networkId;
  const isInScope = useCallback(
    (offer: IEarnDesktopHoldOffer) => matchesOfferAssetPick(offer, assetPick),
    [assetPick],
  );
  const {
    offers: tokenOffers,
    isLoaded: isTokenLoaded,
    hasCatalogError: tokenCatalogFailed,
  } = useEarnRouterOffers({
    symbol: tokenSymbol,
    networkId: scopeNetworkId ?? networkId,
    enabled: !pickedClass && !(desktopCatalog && networkAssets),
  });
  const assetTokens = networkAssets?.tokens;
  const offersBySymbol = networkAssets?.offersBySymbol;
  // Every network's figures, for logos and for where the wallet holds a
  // token (Pay with spans every network)
  const tokenBySymbol = useMemo(
    () =>
      new Map(
        (assetTokens ?? []).map((token) => [token.symbol.toLowerCase(), token]),
      ),
    [assetTokens],
  );
  // The pick's networks' figures, for its kinds and rates
  const scopedTokens = useMemo(
    () =>
      assetTokens ? scopeAssetSelectTokens(assetTokens, scopeNetworkId) : [],
    [assetTokens, scopeNetworkId],
  );
  const logoOf = useCallback(
    (offerSymbol: string) =>
      tokenBySymbol.get(offerSymbol.toLowerCase())?.logoURI || undefined,
    [tokenBySymbol],
  );
  // A kind's offers: every token of it here, the best rate first. Their keys
  // name the token, as two tokens can share a protocol without a vault
  const classOffers = useMemo(() => {
    if (!pickedClass || !offersBySymbol) {
      return [];
    }
    return scopedTokens
      .filter((token) => token.type === pickedClass)
      .flatMap((token) =>
        (offersBySymbol.get(token.symbol.toLowerCase()) ?? [])
          .filter(
            (offer) =>
              !offer.strategyKind &&
              (!token.assetId ||
                token.assetId === offer.catalogAsset?.assetId) &&
              isInScope(offer),
          )
          .map((offer) => ({
            ...offer,
            key: `${token.symbol.toLowerCase()}|${offer.key}`,
          })),
      )
      .toSorted((a, b) => b.apr - a.apr);
  }, [isInScope, offersBySymbol, pickedClass, scopedTokens]);
  const routerTokenOffers = useMemo(
    () =>
      (offersBySymbol?.get(tokenSymbol.toLowerCase()) ?? []).filter(isInScope),
    [isInScope, offersBySymbol, tokenSymbol],
  );
  const pickId = pickedClass
    ? `class:${pickedClass}`
    : `token:${tokenSymbol.toLowerCase()}`;
  const contractAddress =
    assetPick?.kind === 'token' && assetPick.networkId
      ? normalizeTokenContractAddress({
          networkId: assetPick.networkId,
          contractAddress: assetPick.contractAddress,
        })
      : undefined;
  const assetScope = JSON.stringify([
    pickId,
    pickedAssetId,
    scopeNetworkId,
    contractAddress,
  ]);
  const [pick, setPick] = useState({
    key: offerKey,
    route: depositRoute,
    assetScope,
  });
  // Picking another asset, even a namesake, starts a new selection.
  const pickedRoute = pick.assetScope === assetScope ? pick.route : undefined;
  const pickedKey = pick.key;
  // Every network's offers for the token as the home row counted them when
  // it was hovered, for the window's first frame on every network
  const { activeAccount } = useActiveAccount({ num: 0 });
  const activeAccountId = activeAccount.account?.id;
  const frameScope = earnPortfolioAccountScope({
    account: activeAccount.account,
    indexedAccountId: activeAccount.indexedAccount?.id,
  });
  const catalogAccountNetworks = networkAssets?.catalogAccountNetworks;
  const catalogFrame = useMemo(() => {
    if (!desktopCatalog || !offerKey || pickedClass) return undefined;
    const frame = readFirstFrame<IEarnDesktopHoldOffer[]>(
      catalogFrameKey(frameScope, tokenSymbol, offerKey),
    );
    return frame?.filter(
      (offer) =>
        (!pickedAssetId || offer.catalogAsset?.assetId === pickedAssetId) &&
        // Only holding recommendations carry disable. Public offers must
        // match the home row even before the wallet's networks have loaded.
        (offer.catalogOffer?.disable === undefined ||
          !catalogAccountNetworks ||
          catalogAccountNetworks.has(getOfferNetworkId(offer))),
    );
  }, [
    desktopCatalog,
    frameScope,
    tokenSymbol,
    offerKey,
    pickedClass,
    pickedAssetId,
    catalogAccountNetworks,
  ]);
  const keptAllOffers = useMemo(
    () =>
      !desktopCatalog && networkAssets && !pickedClass && !scopeNetworkId
        ? readFirstFrame<IEarnDesktopHoldOffer[]>(
            buildOffersFirstFrameKey({
              accountId: activeAccountId,
              networkId: networkId,
              symbol: tokenSymbol,
              allNetworks: true,
            }),
          )
        : undefined,
    [
      desktopCatalog,
      activeAccountId,
      networkAssets,
      networkId,
      pickedClass,
      scopeNetworkId,
      tokenSymbol,
    ],
  );
  let allOffers = tokenOffers;
  let isLoaded = isTokenLoaded;
  if (pickedClass) {
    allOffers = classOffers;
    isLoaded = Boolean(networkAssets?.isLoaded);
  } else if (
    catalogFrame?.length &&
    (catalogFrame[0].catalogOffer?.disable !== undefined ||
      !networkAssets?.isLoaded)
  ) {
    // Account recommendations include disabled candidates omitted from the public directory.
    allOffers = catalogFrame;
    isLoaded = true;
  } else if (networkAssets?.isLoaded) {
    allOffers = routerTokenOffers;
    isLoaded = true;
  } else if (keptAllOffers?.length) {
    // Until every network's offers are in: the home row's, all of them at
    // once rather than one network's growing into the rest
    allOffers = keptAllOffers;
    isLoaded = true;
  } else if (networkAssets) {
    // Else the token's on the window's own network, where the offer asked
    // for is (the home row's best), so the form opens on it at once and
    // stays on it
    isLoaded =
      isTokenLoaded &&
      Boolean(pickedKey) &&
      tokenOffers.some((offer) => offer.key === pickedKey);
  }
  const { result: network } = usePromiseResult(
    () => backgroundApiProxy.serviceNetwork.getNetworkSafe({ networkId }),
    [networkId],
  );

  // What the window opened with (a withdrawal's amount, or an external
  // wallet's draft as its owner comes back): read once. The draft follows
  // the typing, which never moves Pay with
  const [openingAmount] = useState(amount);
  // Sent with an amount of the token itself, Pay with starts on that token
  // even before the withdrawal lands in the wallet
  const [payKey, setPayKey] = useState<string | undefined>(startPayKey);
  const [strategyPickedPayKey, setStrategyPickedPayKey] = useState<
    string | undefined
  >(startStrategyPickedPayKey);
  const selectedStrategyKindRef = useRef<string | undefined>(undefined);
  const activeEffectivePayKeyRef = useRef<string | undefined>(startPayKey);
  const activePayTokenSymbolRef = useRef<string | undefined>(undefined);
  const activePayTokenIsPickedRef = useRef(false);
  const activeSelectedOfferKeyRef = useRef<string | undefined>(undefined);
  const activeSelectedDepositRouteRef = useRef<string | undefined>(undefined);
  const activeSelectedSymbolRef = useRef<string | undefined>(undefined);
  const activeOfferNetworkIdRef = useRef<string | undefined>(networkId);
  const activePickedClassSymbolRef = useRef<string | undefined>(undefined);
  const activeOfferDirectInputsKeyRef = useRef<string | undefined>(undefined);
  const activeDefaultAssetScopeKeyRef = useRef<string | undefined>(undefined);
  const activeResolverParamsRef = useRef<
    Parameters<IEarnDefaultPaySymbolResolver>[0] | undefined
  >(undefined);
  const paymentAssetRef = useRef<string | undefined>(undefined);
  const currentResolvedPayCurrencyRef = useRef<string | undefined>(undefined);
  const amountPayCurrencyRef = useRef<string | undefined>(undefined);
  const isPendingPayCurrencyResolutionRef = useRef(false);
  const [hasSwitchedOffer, setHasSwitchedOffer] = useState(false);
  const lastSelectedOfferRef = useRef<
    { frameScope: string; pickId: string; key: string } | undefined
  >(undefined);
  const [handoffPayCurrency, setHandoffPayCurrency] = useState<
    string | undefined
  >(undefined);
  const handoffPayCurrencyRef = useRef<string | undefined>(undefined);
  const handoffBoundKeyRef = useRef<string | undefined>(undefined);
  const handoffScopeRef = useRef<string | undefined>(undefined);
  const activeHandoffScopeRef = useRef<string | undefined>(undefined);
  const clearHandoffCurrency = useCallback(() => {
    handoffPayCurrencyRef.current = undefined;
    handoffBoundKeyRef.current = undefined;
    handoffScopeRef.current = undefined;
    setHandoffPayCurrency((prev) => (prev === undefined ? prev : undefined));
  }, []);
  const defaultPayRevisionRef = useRef(0);
  const [childDefaultPayResolver, setChildDefaultPayResolver] = useState<
    IEarnDefaultPaySymbolResolver | undefined
  >(undefined);
  const latestChildDefaultResolverRef = useRef<
    IEarnDefaultPaySymbolResolver | undefined
  >(undefined);
  const defaultPaySymbolByOfferKeyRef = useRef(
    new Map<string, { symbol: string; revision: number }>(),
  );
  const defaultPaySymbolByNetworkAssetRef = useRef(
    new Map<string, { symbol: string; revision: number }>(),
  );
  const paySymbolByKeyRef = useRef(
    new Map<string, string>(
      startAmountPayKey &&
        startAmountPayCurrency &&
        !startAmountPayCurrency.startsWith('KEY:')
        ? [[startAmountPayKey, startAmountPayCurrency.toUpperCase()]]
        : [],
    ),
  );
  const offerTokenByRouteRef = useRef(
    new Map<string, { address: string; isNative: boolean; decimals: number }>(),
  );
  const lastFrameScopeRef = useRef(frameScope);
  if (lastFrameScopeRef.current !== frameScope) {
    lastFrameScopeRef.current = frameScope;
    defaultPaySymbolByOfferKeyRef.current.clear();
    defaultPaySymbolByNetworkAssetRef.current.clear();
    paySymbolByKeyRef.current.clear();
    offerTokenByRouteRef.current.clear();
    latestChildDefaultResolverRef.current = undefined;
    if (childDefaultPayResolver !== undefined) {
      setChildDefaultPayResolver(undefined);
    }
    handoffPayCurrencyRef.current = undefined;
    handoffBoundKeyRef.current = undefined;
    handoffScopeRef.current = undefined;
    if (handoffPayCurrency !== undefined) {
      setHandoffPayCurrency(undefined);
    }
    lastSelectedOfferRef.current = undefined;
    activePayTokenSymbolRef.current = undefined;
    activePayTokenIsPickedRef.current = false;
    if (hasSwitchedOffer) {
      setHasSwitchedOffer(false);
    }
  }
  const [directPayInputsByOffer, setDirectPayInputsByOffer] = useState<
    Record<string, Array<{ address?: string; isNative?: boolean }>>
  >({});
  const handlePayKeyChange = useCallback(
    (value: string | undefined) => {
      if (isScopedDraftCurrent && !isScopedDraftCurrent()) return;
      const nextStrategyPicked =
        selectedStrategyKindRef.current === 'usdai-usdc' ? value : undefined;
      if (value !== activeEffectivePayKeyRef.current) {
        activePayTokenIsPickedRef.current = false;
      }
      activeEffectivePayKeyRef.current = value;
      setPayKey(value);
      setStrategyPickedPayKey(nextStrategyPicked);
      onScopedPayKeyChange?.(value, nextStrategyPicked);
    },
    [isScopedDraftCurrent, onScopedPayKeyChange],
  );
  // The token the form pays with and its network, for the cards a swap or a
  // bridge comes before
  const [payToken, setPayToken] = useState<{
    symbol: string;
    networkId?: string;
    address?: string;
    isNative?: boolean;
    isPicked: boolean;
    isHeld?: boolean;
    ownerPayKey?: string;
    observedPayKey?: string;
    ownerOfferKey?: string;
    ownerDepositRoute?: string;
    hasChildResolver?: boolean;
  }>();
  const [keepsInitialUsdAiUsdcKey, setKeepsInitialUsdAiUsdcKey] = useState(
    () =>
      startPayKey === USD_AI_USDC_PAY_KEY && !offerKey?.startsWith('strategy:'),
  );
  const handleDefaultPayResolverChange = useCallback<
    NonNullable<IManagePositionPayWith['onDefaultPayResolverChange']>
  >(
    (resolver, depositToken) => {
      if (isScopedDraftCurrent && !isScopedDraftCurrent()) return;
      const ownerDepositRoute = activeSelectedDepositRouteRef.current;
      let didUpdateOfferToken = false;
      if (depositToken && ownerDepositRoute) {
        const trimmedDepositAddress = depositToken.address?.trim() ?? '';
        const nextIsNative = Boolean(
          depositToken.isNative ?? !trimmedDepositAddress,
        );
        const nextDecimals = depositToken.decimals ?? 18;
        const existing = offerTokenByRouteRef.current.get(ownerDepositRoute);
        if (
          !existing ||
          existing.address !== trimmedDepositAddress ||
          existing.isNative !== nextIsNative ||
          existing.decimals !== nextDecimals
        ) {
          offerTokenByRouteRef.current.set(ownerDepositRoute, {
            address: trimmedDepositAddress,
            isNative: nextIsNative,
            decimals: nextDecimals,
          });
          didUpdateOfferToken = true;
        }
      }
      if (
        latestChildDefaultResolverRef.current === resolver &&
        !didUpdateOfferToken
      )
        return;
      latestChildDefaultResolverRef.current = resolver;
      defaultPaySymbolByOfferKeyRef.current.clear();
      defaultPaySymbolByNetworkAssetRef.current.clear();
      if (
        !handoffPayCurrencyRef.current &&
        !activeEffectivePayKeyRef.current &&
        resolver &&
        resolver.isAuthoritative !== false
      ) {
        const resolved = resolver(
          activeResolverParamsRef.current ?? {
            depositSymbol: activeSelectedSymbolRef.current ?? '',
            depositNetworkId: activeOfferNetworkIdRef.current ?? '',
            preferSymbol: activePickedClassSymbolRef.current,
          },
        );
        const fallbackSym = resolved || activeSelectedSymbolRef.current;
        if (fallbackSym) {
          currentResolvedPayCurrencyRef.current = fallbackSym.toUpperCase();
        }
        if (!resolved) {
          setPayToken((prev) =>
            prev &&
            !prev.isHeld &&
            !prev.isPicked &&
            !prev.ownerPayKey &&
            prev.observedPayKey === undefined
              ? undefined
              : prev,
          );
        }
      }
      setChildDefaultPayResolver(() => resolver);
    },
    [isScopedDraftCurrent],
  );
  const handlePayTokenChange = useCallback<
    NonNullable<IManagePositionPayWith['onTokenChange']>
  >(
    (token, directPaymentAsset) => {
      if (isScopedDraftCurrent && !isScopedDraftCurrent()) return;
      paymentAssetRef.current = token
        ? getEarnPaymentAssetId(token)
        : directPaymentAsset;
      const observedPayKey = activeEffectivePayKeyRef.current;
      const effectiveOwnerPayKey = token?.isPicked ? observedPayKey : undefined;
      const ownerOfferKey = activeSelectedOfferKeyRef.current;
      const ownerDepositRoute = activeSelectedDepositRouteRef.current;
      const defaultAssetScopeKey = activeDefaultAssetScopeKeyRef.current;
      const vaultInputsKey = activeOfferDirectInputsKeyRef.current;
      if (
        token?.resolveDefaultPaySymbol &&
        latestChildDefaultResolverRef.current !== token.resolveDefaultPaySymbol
      ) {
        latestChildDefaultResolverRef.current = token.resolveDefaultPaySymbol;
        setChildDefaultPayResolver(() => token.resolveDefaultPaySymbol);
      }
      if (!token) {
        activePayTokenSymbolRef.current = undefined;
        activePayTokenIsPickedRef.current = false;
      }
      if (!token && !observedPayKey) {
        defaultPaySymbolByOfferKeyRef.current.clear();
        defaultPaySymbolByNetworkAssetRef.current.clear();
        if (!handoffPayCurrencyRef.current) {
          const fallbackSym = activeSelectedSymbolRef.current;
          if (fallbackSym) {
            currentResolvedPayCurrencyRef.current = fallbackSym.toUpperCase();
          }
        }
      }
      if (token?.symbol) {
        const upperTokenSymbol = token.symbol.toUpperCase();
        activePayTokenSymbolRef.current = upperTokenSymbol;
        activePayTokenIsPickedRef.current = Boolean(token.isPicked);
        if (
          !handoffPayCurrencyRef.current &&
          selectedStrategyKindRef.current !== 'usdai-usdc'
        ) {
          currentResolvedPayCurrencyRef.current = upperTokenSymbol;
        }
        if (effectiveOwnerPayKey) {
          paySymbolByKeyRef.current.set(effectiveOwnerPayKey, upperTokenSymbol);
        } else if (
          !token.isPicked &&
          token.resolveDefaultPaySymbol?.isAuthoritative !== false
        ) {
          defaultPayRevisionRef.current += 1;
          const rev = defaultPayRevisionRef.current;
          if (!observedPayKey) {
            defaultPaySymbolByOfferKeyRef.current.clear();
            defaultPaySymbolByNetworkAssetRef.current.clear();
            if (ownerOfferKey) {
              defaultPaySymbolByOfferKeyRef.current.set(ownerOfferKey, {
                symbol: upperTokenSymbol,
                revision: rev,
              });
            }
            if (!handoffPayCurrencyRef.current) {
              currentResolvedPayCurrencyRef.current = upperTokenSymbol;
            }
            if (defaultAssetScopeKey) {
              defaultPaySymbolByNetworkAssetRef.current.set(
                defaultAssetScopeKey,
                {
                  symbol: upperTokenSymbol,
                  revision: rev,
                },
              );
            }
          } else if (ownerOfferKey) {
            defaultPaySymbolByOfferKeyRef.current.set(ownerOfferKey, {
              symbol: upperTokenSymbol,
              revision: rev,
            });
          }
        }
      }
      if (token?.directPayInputs && vaultInputsKey) {
        const nextInputs = token.directPayInputs;
        setDirectPayInputsByOffer((prev) => {
          const existing = prev[vaultInputsKey];
          if (
            existing &&
            JSON.stringify(existing) === JSON.stringify(nextInputs)
          ) {
            return prev;
          }
          return { ...prev, [vaultInputsKey]: nextInputs };
        });
      }
      setPayToken(
        token
          ? {
              ...token,
              ownerPayKey: effectiveOwnerPayKey,
              observedPayKey,
              ownerOfferKey,
              ownerDepositRoute,
              hasChildResolver: Boolean(token.resolveDefaultPaySymbol),
            }
          : undefined,
      );
    },
    [isScopedDraftCurrent],
  );
  // Comparing a kind, Pay with stays on one token as the cards change: the
  // window's own (the wallet's largest holding, from the home's Earn
  // button), or the kind's largest holding when the comparison began. Each
  // card then says whether a swap comes first, instead of Pay with following
  // the cards onto a token the wallet holds a trace of
  const [classPaySymbol, setClassPaySymbol] = useState(
    pickedClass ? symbol : undefined,
  );
  // The router's Pay with spans every network: a token elsewhere is
  // bridged to the offer's network first
  const isAcrossNetworks = Boolean(networkAssets);
  const payWith = useMemo<IManagePositionPayWith>(
    () => ({
      preferDepositToken: Boolean(openingAmount),
      selectedKey: payKey,
      onSelectedKeyChange: handlePayKeyChange,
      preferSymbol: pickedClass ? classPaySymbol : undefined,
      onDefaultPayResolverChange: handleDefaultPayResolverChange,
      onTokenChange: handlePayTokenChange,
      acrossNetworks: isAcrossNetworks,
    }),
    [
      classPaySymbol,
      handleDefaultPayResolverChange,
      isAcrossNetworks,
      openingAmount,
      payKey,
      handlePayKeyChange,
      handlePayTokenChange,
      pickedClass,
    ],
  );
  // The networks the wallet holds a token on, the most valuable first, as
  // Pay with orders its list: every one, also those where Earn offers nothing
  // for the token (ETH on Base), since Pay with starts there and bridges
  const heldNetworkIdsBySymbol = networkAssets?.heldNetworkIdsBySymbol;
  const heldNetworksOf = useCallback(
    (paySymbol: string) =>
      heldNetworkIdsBySymbol?.get(paySymbol.toLowerCase()) ?? [],
    [heldNetworkIdsBySymbol],
  );
  // What a card's form pays with, as its Pay with picks for it: the token
  // picked there; else the card's own token (comparing a kind, the kind's
  // largest holding) on the card's network where it is held and pays there,
  // else where the wallet holds most of it (pickDefaultPayTokenAcrossNetworks:
  // no bridge before a deposit, #312). Nothing of it held: the form's own
  // choice, the same for every card
  const payPlaceOf = useCallback(
    (
      offer: IEarnDesktopHoldOffer,
    ):
      | {
          symbol: string;
          networkId?: string;
          address?: string;
          isNative?: boolean;
        }
      | undefined => {
      if (payToken?.isPicked) {
        return payToken;
      }
      const offerSymbol = getOfferSymbol(offer, tokenSymbol);
      let paySymbol = offerSymbol;
      if (pickedClass) {
        paySymbol = classPaySymbol ?? payToken?.symbol ?? '';
      } else if (offer.strategyKind === 'usdai-usdc') {
        paySymbol = 'USDC';
      }
      if (!paySymbol) {
        return undefined;
      }
      const held = heldNetworksOf(paySymbol);
      if (!held.length) {
        return payToken;
      }
      const offerNetworkId = getOfferNetworkId(offer);
      // Another token pays there through a swap where an EVM receipt proves it,
      // or in two steps where the standalone ways run for a contract token
      const hasContractDepositToken =
        offer.kind === 'lending'
          ? Boolean(offer.offer.tokenAddress?.trim())
          : Boolean(offer.catalogOffer?.token?.address?.trim());
      const canSwapOnCardNetwork =
        networkUtils.isEvmNetwork({ networkId: offerNetworkId }) ||
        (isAcrossNetworks && hasContractDepositToken);
      const paysOnCardNetwork =
        held.includes(offerNetworkId) &&
        (paySymbol.toLowerCase() === offerSymbol.toLowerCase() ||
          canSwapOnCardNetwork);
      const resolvedNetworkId = paysOnCardNetwork ? offerNetworkId : held[0];
      if (
        payToken &&
        payToken.symbol.toLowerCase() === paySymbol.toLowerCase() &&
        payToken.networkId === resolvedNetworkId
      ) {
        return payToken;
      }
      const matchedCatalogAddress = (assetTokens ?? [])
        .find((item) => item.symbol.toLowerCase() === paySymbol.toLowerCase())
        ?.addresses?.find(
          (entry) => entry.networkId === resolvedNetworkId,
        )?.address;
      return {
        symbol: paySymbol,
        networkId: resolvedNetworkId,
        ...(matchedCatalogAddress
          ? { address: matchedCatalogAddress, isNative: false }
          : undefined),
      };
    },
    [
      assetTokens,
      classPaySymbol,
      heldNetworksOf,
      isAcrossNetworks,
      payToken,
      pickedClass,
      tokenSymbol,
    ],
  );
  // What comes before a card's deposit: a bridge where Pay with's token is
  // on another network than the card's (a swap on the way if it's another
  // token too), a swap where it's another token on the card's network
  const payRouteOf = useCallback(
    (offer: IEarnDesktopHoldOffer): 'swap' | 'bridge' | undefined => {
      // A market's form (Pendle) pays with its own picker on its network:
      // nothing comes before it, so no bridge or swap is said (OK-68935)
      if (
        !takesEarnPayWith(
          offer.kind === 'protocol'
            ? offer.item.provider.name
            : offer.offer.market.provider,
        )
      ) {
        return undefined;
      }
      const place = payPlaceOf(offer);
      if (!place?.networkId) {
        return undefined;
      }
      if (
        offer.kind === 'protocol' &&
        earnUtils.isUSDaiProvider({ providerName: offer.item.provider.name })
      ) {
        return place.networkId === getNetworkIdsMap().arbitrum &&
          place.networkId === getOfferNetworkId(offer) &&
          place.symbol.toLowerCase() === 'usdc'
          ? 'swap'
          : undefined;
      }
      const offerNetworkId = getOfferNetworkId(offer);
      if (place.networkId !== offerNetworkId) {
        return 'bridge';
      }
      const offerSymbol = getOfferSymbol(offer, tokenSymbol).toLowerCase();
      const placeSymbol = place.symbol.toLowerCase();
      if (placeSymbol === offerSymbol) {
        return undefined;
      }
      const vaultInputsKey = getOfferDirectInputsKey(frameScope, offer);
      const directInputs = vaultInputsKey
        ? directPayInputsByOffer[vaultInputsKey]
        : undefined;
      if (directInputs) {
        const normalizedPlaceAddress =
          !place.isNative && place.address
            ? normalizeTokenContractAddress({
                networkId: offerNetworkId,
                contractAddress: place.address,
              })?.toLowerCase()
            : undefined;
        const matchesDirectInput = directInputs.some((input) =>
          place.isNative || input.isNative
            ? Boolean(place.isNative) && Boolean(input.isNative)
            : Boolean(normalizedPlaceAddress) &&
              Boolean(input.address) &&
              normalizeTokenContractAddress({
                networkId: offerNetworkId,
                contractAddress: input.address ?? '',
              })?.toLowerCase() === normalizedPlaceAddress,
        );
        return matchesDirectInput ? undefined : 'swap';
      }
      if (
        offer.kind === 'protocol' &&
        offerNetworkId === getNetworkIdsMap().eth &&
        offerSymbol === 'eth' &&
        placeSymbol === 'weth' &&
        !place.isNative &&
        Boolean(place.address) &&
        normalizeTokenContractAddress({
          networkId: offerNetworkId,
          contractAddress: place.address ?? '',
        })?.toLowerCase() === EthereumWETH.toLowerCase() &&
        getEarnProtocol(
          offer.item.provider.name,
        ).supportsCanonicalWrappedStakeToken()
      ) {
        return undefined;
      }
      return 'swap';
    },
    [directPayInputsByOffer, frameScope, payPlaceOf, tokenSymbol],
  );

  // A pick in the title keeps the card it was on where the new list has
  // it: one token's card stays checked as its kind is compared, and back
  const [keyPickId, setKeyPickId] = useState(pickId);
  const [keyAssetScope, setKeyAssetScope] = useState(assetScope);
  // What was typed, carried to a form another token starts over
  const typedAmountRef = useRef(openingAmount ?? '');
  const [startAmount, setStartAmount] = useState(openingAmount);
  if (keyPickId !== pickId) {
    setKeyPickId(pickId);
    setKeyAssetScope(assetScope);
    handoffPayCurrencyRef.current = undefined;
    handoffBoundKeyRef.current = undefined;
    handoffScopeRef.current = undefined;
    if (handoffPayCurrency !== undefined) {
      setHandoffPayCurrency(undefined);
    }
    if (keepsInitialUsdAiUsdcKey) {
      setKeepsInitialUsdAiUsdcKey(false);
    }
    lastSelectedOfferRef.current = undefined;
    activePayTokenSymbolRef.current = undefined;
    activePayTokenIsPickedRef.current = false;
    if (hasSwitchedOffer) {
      setHasSwitchedOffer(false);
    }
    setStartAmount(typedAmountRef.current || undefined);
    // A kind starts on the wallet's largest holding of it, else on what Pay
    // with showed; a token picked in Pay with stays either way
    setClassPaySymbol(
      pickedClass
        ? (largestHeldSymbol(assetTokens, pickedClass) ??
            payToken?.symbol ??
            tokenSymbol)
        : undefined,
    );
    const previousSymbol = keyPickId.startsWith('token:')
      ? keyPickId.slice('token:'.length)
      : undefined;
    if (
      pickedClass &&
      previousSymbol &&
      pickedKey &&
      (!desktopCatalog ||
        !pick.route ||
        scopedTokens.some(
          (token) =>
            token.type === pickedClass &&
            token.symbol.toLowerCase() === previousSymbol,
        ))
    ) {
      setPick({
        ...pick,
        assetScope,
        key: `${previousSymbol}|${pickedKey}`,
      });
    } else if (!pickedClass && pickedKey?.includes('|')) {
      const prefix = `${tokenSymbol.toLowerCase()}|`;
      setPick(
        pickedKey.startsWith(prefix)
          ? { ...pick, assetScope, key: pickedKey.slice(prefix.length) }
          : { key: undefined, route: undefined, assetScope },
      );
    } else {
      setPick({ key: undefined, route: undefined, assetScope });
    }
  } else if (keyAssetScope !== assetScope) {
    setKeyAssetScope(assetScope);
    setStartAmount(typedAmountRef.current || undefined);
  }
  // The offer asked for, else the best rate, once both the protocol list and
  // the lending markets are in: a market paying more would otherwise take the
  // form over after it opened. The best anywhere, a bridge or a swap first
  // where it needs one (11-05, the user's A), so the home row's rate is the
  // card picked here
  const { selectedAccount: completionSelection } = useSelectedAccount({
    num: 0,
  });
  const pickScope = JSON.stringify([
    assetScope,
    networkId,
    completionSelection.walletId,
    completionSelection.indexedAccountId,
    completionSelection.othersWalletAccountId,
    activeAccountId,
    activeAccount.account?.address,
  ]);
  const openingAsset = useRef(assetScope);
  const committedOffer = useRef<
    { scope: string; offer: IEarnDesktopHoldOffer } | undefined
  >(undefined);
  const heldOffer =
    committedOffer.current?.scope === pickScope &&
    committedOffer.current.offer.key === pickedKey
      ? committedOffer.current.offer
      : undefined;
  const switchingSource =
    heldOffer && Boolean(heldOffer.catalogOffer) !== desktopCatalog;
  const pinned = offerOnly && offerKey ? heldOffer : undefined;
  const expectedRoute =
    heldOffer && (switchingSource || heldOffer.catalogOffer)
      ? getDepositRoute(heldOffer, tokenSymbol)
      : pickedRoute;
  const heldCatalogKey = heldOffer?.catalogOffer ? heldOffer.key : undefined;
  const legacyRoute = useMemo(() => {
    if (!offerKey || isGuide || offerKey !== pickedKey) return undefined;
    const prefix = pickedClass ? offerKey.indexOf('|') : -1;
    return legacyDepositRoute(
      offerKey.slice(prefix + 1),
      networkId,
      prefix < 0 ? symbol : offerKey.slice(0, prefix),
    );
  }, [isGuide, networkId, offerKey, pickedClass, pickedKey, symbol]);
  const matchesOfferKey = useCallback(
    (offer: IEarnDesktopHoldOffer, key?: string) =>
      key === offerKey && legacyRoute && offer.catalogOffer
        ? getDepositRoute(offer, tokenSymbol) === (expectedRoute ?? legacyRoute)
        : offer.key === key,
    [expectedRoute, legacyRoute, offerKey, tokenSymbol],
  );
  const offers = useMemo(
    () =>
      allOffers.filter(
        (offer) =>
          isInScope(offer) &&
          // A reused ID must not mark another product as the open form's card.
          (offer.key !== heldCatalogKey ||
            getDepositRoute(offer, tokenSymbol) === expectedRoute) &&
          (!offerOnly ||
            !offerKey ||
            matchesOfferKey(offer, offerKey) ||
            (pinned &&
              (switchingSource
                ? getDepositRoute(offer, tokenSymbol) ===
                  getDepositRoute(pinned, tokenSymbol)
                : pinned.key === offer.key))),
      ),
    [
      allOffers,
      offerKey,
      offerOnly,
      isInScope,
      matchesOfferKey,
      tokenSymbol,
      heldCatalogKey,
      expectedRoute,
      pinned,
      switchingSource,
    ],
  );
  const openingGuide = isGuide && !expectedRoute && pickedKey === offerKey;
  const match =
    offers.find(
      (offer) =>
        !offer.catalogOffer?.disable &&
        // A key alone cannot bind the guide to the Base USDC vault.
        (!openingGuide || isGuideVaultOffer(offer)) &&
        (switchingSource || matchesOfferKey(offer, pickedKey)) &&
        (!expectedRoute ||
          getDepositRoute(offer, tokenSymbol) === expectedRoute),
    ) ??
    // The guide names its vault by a key the list may spell otherwise
    (openingGuide
      ? offers.find((o) => !o.catalogOffer?.disable && isGuideVaultOffer(o))
      : undefined);
  const firstEnabled =
    offers.find(
      (offer) => !offer.catalogOffer?.disable && !offer.strategyKind,
    ) ?? offers.find((offer) => !offer.catalogOffer?.disable);
  const allDisabled = isLoaded && offers.length > 0 && !firstEnabled;
  const needsFirstChoice = Boolean(
    isLoaded &&
    offers.length &&
    !allDisabled &&
    !match &&
    !heldOffer &&
    (pickedRoute ||
      (offerKey &&
        pickedKey === offerKey &&
        openingAsset.current === assetScope)),
  );
  // The offer asked for, where it is a vault: its own form opens in the
  // window's place rather than the prompt for another (VAULT-07 step 4)
  const openingVault =
    needsFirstChoice &&
    offerKey &&
    (!pickedRoute || legacyRoute === pickedRoute)
      ? parseEarnProtocolOfferKey(offerKey, scopeNetworkId ?? networkId)
      : undefined;
  // A popup can hand its legacy vault to a wide window. A disabled
  // recommendation is still listed and must not open through the direct form.
  const missingVault =
    desktopCatalog &&
    openingVault &&
    ((pickedRoute && !openingVault.vault) ||
      allOffers.some(
        (offer) =>
          offer.catalogOffer?.disable &&
          getDepositRoute(offer, tokenSymbol) === legacyRoute,
      ))
      ? undefined
      : openingVault;
  const missingVaultKey = missingVault ? offerKey : undefined;
  const missingVaultRef = useRef(missingVault);
  missingVaultRef.current = missingVault;
  useEffect(() => {
    const vault = missingVaultRef.current;
    if (missingVaultKey && vault) onOfferMissing?.(vault);
  }, [missingVaultKey, onOfferMissing]);
  // A refresh can remove a listed offer while its confirmation is open. Keep
  // that form mounted so its receipt still belongs to the original protocol.
  const missingOpenOffer = Boolean(heldOffer && (!isLoaded || !match));
  const selected =
    isLoaded && !needsFirstChoice && !(isRunning && switchingSource)
      ? (match ?? heldOffer ?? firstEnabled)
      : heldOffer;
  selectedStrategyKindRef.current = selected?.strategyKind;
  activeSelectedOfferKeyRef.current = selected?.key;
  activeOfferDirectInputsKeyRef.current = selected
    ? getOfferDirectInputsKey(frameScope, selected)
    : undefined;
  const currentHandoffScopeKey = selected
    ? JSON.stringify([
        frameScope,
        assetScope,
        getOfferNetworkId(selected) || networkId,
        selected.key,
      ])
    : undefined;
  activeHandoffScopeRef.current = currentHandoffScopeKey;
  if (
    (handoffPayCurrency !== undefined ||
      handoffPayCurrencyRef.current !== undefined) &&
    handoffScopeRef.current !== currentHandoffScopeKey
  ) {
    handoffPayCurrencyRef.current = undefined;
    handoffBoundKeyRef.current = undefined;
    handoffScopeRef.current = undefined;
    if (handoffPayCurrency !== undefined) {
      setHandoffPayCurrency(undefined);
    }
  }
  const effectiveHandoffPayCurrency =
    handoffScopeRef.current === currentHandoffScopeKey
      ? handoffPayCurrency
      : undefined;
  const matchesArbitrumPayKeyContract = useCallback(
    (key: string | undefined, targetContract: string) => {
      if (!key) return false;
      const arbNetworkId = getNetworkIdsMap().arbitrum;
      const normalizedContract = normalizeTokenContractAddress({
        networkId: arbNetworkId,
        contractAddress: targetContract,
      })?.toLowerCase();
      if (!normalizedContract) return false;
      const picked = parsePickedPayTokenKey(key);
      if (picked) {
        return (
          picked.networkId === arbNetworkId &&
          normalizeTokenContractAddress({
            networkId: arbNetworkId,
            contractAddress: picked.address,
          })?.toLowerCase() === normalizedContract
        );
      }
      const hasExplicitOtherNetwork =
        (key.includes('|') && !key.startsWith(`${arbNetworkId}|`)) ||
        (/evm--\d+/i.test(key) && !key.includes(arbNetworkId));
      if (hasExplicitOtherNetwork) return false;
      const isArbScoped =
        key.startsWith(`${arbNetworkId}|`) ||
        key.includes(arbNetworkId) ||
        (!isAcrossNetworks && (scopeNetworkId ?? networkId) === arbNetworkId);
      return isArbScoped && key.toLowerCase().includes(normalizedContract);
    },
    [isAcrossNetworks, networkId, scopeNetworkId],
  );
  const isStrategyUsdcKey = useCallback(
    (key: string | undefined) =>
      key === USD_AI_USDC_PAY_KEY ||
      matchesArbitrumPayKeyContract(key, ArbitrumUSDC),
    [matchesArbitrumPayKeyContract],
  );
  const isStrategyUsdAiAllowedKey = useCallback(
    (key: string | undefined) =>
      isStrategyUsdcKey(key) ||
      matchesArbitrumPayKeyContract(key, ArbitrumUSDai),
    [isStrategyUsdcKey, matchesArbitrumPayKeyContract],
  );
  const isArbitrumUsdAiSelected = Boolean(
    selected?.kind === 'protocol' &&
    getOfferNetworkId(selected) === getNetworkIdsMap().arbitrum &&
    earnUtils.isUSDaiProvider({ providerName: selected.item.provider.name }),
  );
  const preservesOpenedUsdAiUsdcKey =
    keepsInitialUsdAiUsdcKey && isArbitrumUsdAiSelected;
  let effectivePayKey = payKey;
  if (selected?.strategyKind === 'usdai-usdc') {
    if (
      payKey &&
      payKey === strategyPickedPayKey &&
      isStrategyUsdAiAllowedKey(payKey)
    ) {
      effectivePayKey = payKey;
    } else {
      effectivePayKey = isStrategyUsdcKey(payKey)
        ? payKey
        : USD_AI_USDC_PAY_KEY;
    }
  } else if (
    selected &&
    payKey === USD_AI_USDC_PAY_KEY &&
    !preservesOpenedUsdAiUsdcKey
  ) {
    effectivePayKey = undefined;
  }
  activeEffectivePayKeyRef.current = effectivePayKey;
  useEffect(() => {
    if (
      selected &&
      selected.strategyKind !== 'usdai-usdc' &&
      strategyPickedPayKey
    ) {
      setStrategyPickedPayKey(undefined);
      if (payKey !== USD_AI_USDC_PAY_KEY) {
        onScopedPayKeyChange?.(payKey, undefined);
      }
    }
    if (
      selected &&
      !selected.strategyKind &&
      payKey === USD_AI_USDC_PAY_KEY &&
      !preservesOpenedUsdAiUsdcKey
    ) {
      handlePayKeyChange(undefined);
    }
  }, [
    handlePayKeyChange,
    onScopedPayKeyChange,
    payKey,
    preservesOpenedUsdAiUsdcKey,
    selected,
    strategyPickedPayKey,
  ]);
  const [amountPayCurrency, setAmountPayCurrency] = useState<
    string | undefined
  >(() => {
    if (!openingAmount) return undefined;
    if (startAmountPayCurrency) {
      return startAmountPayCurrency.startsWith('KEY:')
        ? startAmountPayCurrency
        : startAmountPayCurrency.toUpperCase();
    }
    const initialKey = startAmountPayKey ?? startPayKey;
    return initialKey ? `KEY:${initialKey}` : undefined;
  });
  const initialAmountPaySymbol =
    amountPayCurrency && !amountPayCurrency.startsWith('KEY:')
      ? amountPayCurrency
      : undefined;
  const prefersOpeningDepositToken = Boolean(
    openingAmount &&
    startAmount !== undefined &&
    (hasInitialAmountProp ?? true),
  );
  const resolveExplicitPayKeyCurrency = useCallback(
    (key: string | undefined): string | undefined => {
      if (!key) return undefined;
      if (isStrategyUsdcKey(key)) return 'USDC';
      if (matchesArbitrumPayKeyContract(key, ArbitrumUSDai)) return 'USDAI';
      const known = paySymbolByKeyRef.current.get(key);
      if (known) return known;
      const parsedKey = parsePickedPayTokenKey(key);
      if (parsedKey) {
        if (
          !parsedKey.address &&
          parsedKey.networkId === getNetworkIdsMap().eth
        ) {
          return 'ETH';
        }
        if (parsedKey.address) {
          const normalizedKeyAddress = normalizeTokenContractAddress({
            networkId: parsedKey.networkId,
            contractAddress: parsedKey.address,
          })?.toLowerCase();
          const matchedAsset = (assetTokens ?? []).find((item) =>
            item.addresses?.some(
              (entry) =>
                entry.networkId === parsedKey.networkId &&
                normalizeTokenContractAddress({
                  networkId: parsedKey.networkId,
                  contractAddress: entry.address,
                })?.toLowerCase() === normalizedKeyAddress,
            ),
          );
          if (matchedAsset) {
            return matchedAsset.symbol.toUpperCase();
          }
        }
      }
      return `KEY:${key}`;
    },
    [assetTokens, isStrategyUsdcKey, matchesArbitrumPayKeyContract],
  );
  const handleFormSelectedPayKeyChange = useCallback(
    (value: string | undefined) => {
      if (value !== USD_AI_USDC_PAY_KEY) {
        setKeepsInitialUsdAiUsdcKey(false);
      }
      const activeHandoffCurrency = handoffPayCurrencyRef.current;
      if (activeHandoffCurrency) {
        const explicitKnown = value
          ? resolveExplicitPayKeyCurrency(value)
          : undefined;
        const isIncompatibleKnownTarget = Boolean(
          explicitKnown &&
          !explicitKnown.startsWith('KEY:') &&
          explicitKnown !== activeHandoffCurrency,
        );
        if (
          value &&
          !isIncompatibleKnownTarget &&
          (!handoffBoundKeyRef.current || handoffBoundKeyRef.current === value)
        ) {
          handoffBoundKeyRef.current = value;
          paySymbolByKeyRef.current.set(value, activeHandoffCurrency);
          handlePayKeyChange(value);
          onScopedAmountChange?.({
            amount: typedAmountRef.current,
            amountPayCurrency: activeHandoffCurrency,
            amountPayKey: value,
          });
          return;
        }
        clearHandoffCurrency();
      }
      handlePayKeyChange(value);
      if (value && value !== USD_AI_USDC_PAY_KEY && typedAmountRef.current) {
        const nextCurrency = resolveExplicitPayKeyCurrency(value);
        setAmountPayCurrency(nextCurrency);
        if (nextCurrency && !nextCurrency.startsWith('KEY:')) {
          onScopedAmountChange?.({
            amount: typedAmountRef.current,
            amountPayCurrency: nextCurrency,
            amountPayKey: value,
          });
        }
      }
    },
    [
      clearHandoffCurrency,
      handlePayKeyChange,
      onScopedAmountChange,
      resolveExplicitPayKeyCurrency,
    ],
  );
  const handleHandoffAmount = useCallback<
    NonNullable<IManagePositionPayWith['onHandoffAmount']>
  >(
    ({ amount: landedAmount, symbol: landedSymbol, payKey: landedPayKey }) => {
      if (isScopedDraftCurrent && !isScopedDraftCurrent()) return;
      if (!landedAmount || !landedSymbol) {
        clearHandoffCurrency();
        typedAmountRef.current = '';
        setStartAmount(undefined);
        setAmountPayCurrency(undefined);
        onScopedAmountChange?.({
          amount: '',
          amountPayCurrency: undefined,
          amountPayKey: undefined,
        });
        onAmountChange?.('');
        return;
      }
      const normalizedSymbol = landedSymbol.toUpperCase();
      handoffPayCurrencyRef.current = normalizedSymbol;
      handoffBoundKeyRef.current = landedPayKey;
      handoffScopeRef.current = activeHandoffScopeRef.current;
      setHandoffPayCurrency(normalizedSymbol);
      currentResolvedPayCurrencyRef.current = normalizedSymbol;
      typedAmountRef.current = landedAmount;
      setStartAmount(landedAmount);
      setAmountPayCurrency(normalizedSymbol);
      if (landedPayKey) {
        paySymbolByKeyRef.current.set(landedPayKey, normalizedSymbol);
        handlePayKeyChange(landedPayKey);
      }
      onScopedAmountChange?.({
        amount: landedAmount,
        amountPayCurrency: normalizedSymbol,
        amountPayKey: landedPayKey ?? activeEffectivePayKeyRef.current,
        amountPayAsset: undefined,
      });
      onAmountChange?.(landedAmount);
    },
    [
      clearHandoffCurrency,
      handlePayKeyChange,
      isScopedDraftCurrent,
      onAmountChange,
      onScopedAmountChange,
    ],
  );
  // A responsive layout can replace an offer's catalog key without a
  // new payment selection. Keep the source attached to the amount.
  const initialAmountPayAsset =
    startAmount && !effectivePayKey && !effectiveHandoffPayCurrency
      ? getScopedAmountPayAsset()
      : undefined;
  const payWithWithStrategy = useMemo<IManagePositionPayWith>(
    () => ({
      ...payWith,
      preferDepositToken: prefersOpeningDepositToken,
      selectedKey: effectivePayKey,
      onSelectedKeyChange: handleFormSelectedPayKeyChange,
      onHandoffAmount: handleHandoffAmount,
      initialAmountPayAsset,
      initialAmountPaySymbol,
    }),
    [
      effectivePayKey,
      handleFormSelectedPayKeyChange,
      handleHandoffAmount,
      initialAmountPayAsset,
      initialAmountPaySymbol,
      payWith,
      prefersOpeningDepositToken,
    ],
  );
  useLayoutEffect(() => {
    committedOffer.current = selected
      ? { scope: pickScope, offer: selected }
      : undefined;
  }, [pickScope, selected]);
  const isCatalogOfferUnavailable =
    missingOpenOffer && !!heldOffer?.catalogOffer;
  const unavailableAction = useMemo<IManagePositionFooterAction | undefined>(
    () =>
      missingOpenOffer
        ? {
            text: intl.formatMessage({
              id: ETranslations.global_not_available,
            }),
            disabled: true,
            onPress: () => {},
            allowStatusQuery: true,
            isCatalogOfferUnavailable,
          }
        : undefined,
    [intl, isCatalogOfferUnavailable, missingOpenOffer],
  );
  const selectedSymbol = selected
    ? getOfferSymbol(selected, tokenSymbol)
    : tokenSymbol;
  const selectedDepositRoute = selected
    ? getDepositRoute(selected, selectedSymbol)
    : undefined;
  activeSelectedDepositRouteRef.current = selectedDepositRoute;
  activeSelectedSymbolRef.current = selectedSymbol;
  activeOfferNetworkIdRef.current = selected
    ? getOfferNetworkId(selected) || networkId
    : networkId;
  activePickedClassSymbolRef.current = pickedClass ? classPaySymbol : undefined;
  const selectedLogo = logoOf(selectedSymbol) ?? logoURI;
  const isSelectedUsdAiOffer = Boolean(
    selected?.kind === 'protocol' &&
    earnUtils.isUSDaiProvider({ providerName: selected.item.provider.name }),
  );
  const selectedDefaultAssetScopeKey =
    selected && !pickedClass && !isSelectedUsdAiOffer
      ? `${frameScope}|${getOfferNetworkId(selected) || networkId}|${selectedSymbol.toLowerCase()}`
      : undefined;
  activeDefaultAssetScopeKeyRef.current = selectedDefaultAssetScopeKey;
  const heldFiatBySymbol = networkAssets?.heldFiatBySymbol;
  const networkPayableSymbols = networkAssets?.payableSymbols;
  const networkDefaultPayResolver = networkAssets?.resolveDefaultPaySymbol;
  const parentHoldingsContentKey = useMemo(() => {
    if (networkDefaultPayResolver?.walletFingerprint !== undefined) {
      return `fp:${networkDefaultPayResolver.walletFingerprint}|loaded:${String(networkDefaultPayResolver.isAuthoritative ?? true)}`;
    }
    const fiatEntries: string[] = [];
    heldFiatBySymbol?.forEach((byNet, sym) => {
      const netParts = Array.from(byNet.entries())
        .toSorted(([a], [b]) => a.localeCompare(b))
        .map(([netId, val]) => `${netId}:${val}`)
        .join(',');
      fiatEntries.push(`${sym}=[${netParts}]`);
    });
    const netEntries: string[] = [];
    heldNetworkIdsBySymbol?.forEach((nets, sym) => {
      netEntries.push(`${sym}=[${nets.join(',')}]`);
    });
    const tokenBalances = heldFiatBySymbol?.size
      ? ''
      : (assetTokens ?? [])
          .filter(
            (item) =>
              (item.fiatValue ?? 0) > 0 || Number(item.balance ?? 0) > 0,
          )
          .map(
            (item) =>
              `${item.symbol.toLowerCase()}:${item.balance ?? ''}:${item.fiatValue ?? ''}`,
          )
          .toSorted()
          .join(',');
    return `fiat:${fiatEntries.toSorted().join(';')}|nets:${netEntries.toSorted().join(';')}|tok:${tokenBalances}`;
  }, [
    assetTokens,
    heldFiatBySymbol,
    heldNetworkIdsBySymbol,
    networkDefaultPayResolver,
  ]);
  const lastParentHoldingsContentKeyRef = useRef(parentHoldingsContentKey);
  if (lastParentHoldingsContentKeyRef.current !== parentHoldingsContentKey) {
    lastParentHoldingsContentKeyRef.current = parentHoldingsContentKey;
    latestChildDefaultResolverRef.current = undefined;
    if (childDefaultPayResolver !== undefined) {
      setChildDefaultPayResolver(undefined);
    }
    defaultPaySymbolByOfferKeyRef.current.clear();
    defaultPaySymbolByNetworkAssetRef.current.clear();
  }
  const getHeldNetworksForSymbol = useCallback(
    (sym: string): string[] => {
      const normalized = sym.toLowerCase();
      const fromMap = heldNetworksOf(normalized);
      if (fromMap.length) return fromMap;
      const matchedTokens = (assetTokens ?? []).filter(
        (item) =>
          item.symbol.toLowerCase() === normalized &&
          ((item.fiatValue ?? 0) > 0 || Number(item.balance ?? 0) > 0),
      );
      if (!matchedTokens.length) return [];
      const netIds = matchedTokens.flatMap((item) => {
        const networksList = item.networks ?? [];
        const heldNets = networksList.filter(
          (n) => (n.fiatValue ?? 0) > 0 || Number(n.balance ?? 0) > 0,
        );
        return (heldNets.length ? heldNets : networksList).map((n) => n.id);
      });
      return netIds.length
        ? netIds
        : [scopeNetworkId ?? networkId].filter(Boolean);
    },
    [assetTokens, heldNetworksOf, networkId, scopeNetworkId],
  );
  const findDefaultHeldFallbackSymbol = useCallback(
    (
      offerNetworkId: string,
      canSwapOnOfferNetwork: boolean,
    ): string | undefined => {
      const swapNetworks =
        typeof getCachedPayWithSwapNetworks === 'function'
          ? getCachedPayWithSwapNetworks()
          : undefined;
      const bridgeNetworkIds = swapNetworks?.length
        ? new Set(
            swapNetworks
              .filter((item) => item.supportCrossChainSwap)
              .map((item) => item.networkId),
          )
        : undefined;
      const bridgesIntoOffer = bridgeNetworkIds
        ? bridgeNetworkIds.has(offerNetworkId)
        : true;
      const canUseNetwork = (netId: string) =>
        netId === offerNetworkId ||
        (isAcrossNetworks &&
          bridgesIntoOffer &&
          (!bridgeNetworkIds || bridgeNetworkIds.has(netId)));
      const candidates: Array<{
        symbol: string;
        score: number;
        isLocal: boolean;
        localScore: number;
      }> = [];
      if (heldNetworkIdsBySymbol?.size) {
        heldNetworkIdsBySymbol.forEach((rawNets, sym) => {
          const normalizedSym = sym.toLowerCase();
          if (
            networkPayableSymbols?.size &&
            !networkPayableSymbols.has(normalizedSym) &&
            normalizedSym !== 'eth' &&
            normalizedSym !== 'sol' &&
            normalizedSym !== 'bnb' &&
            normalizedSym !== 'pol'
          ) {
            return;
          }
          const nets = rawNets.filter(canUseNetwork);
          const eligible = isAcrossNetworks
            ? nets.length > 0
            : nets.includes(offerNetworkId);
          if (!eligible) return;
          const fiatByNet = heldFiatBySymbol?.get(normalizedSym);
          const eligibleFiatValues = fiatByNet
            ? Array.from(fiatByNet.entries())
                .filter(([id]) => canUseNetwork(id))
                .map(([, v]) => v)
            : [];
          const maxHeldFiat = eligibleFiatValues.length
            ? Math.max(0, ...eligibleFiatValues)
            : undefined;
          const localHeldFiat = fiatByNet?.get(offerNetworkId);
          const tokenMatch = (assetTokens ?? []).find(
            (t) => t.symbol.toLowerCase() === normalizedSym,
          );
          const isLocal =
            canSwapOnOfferNetwork && nets.includes(offerNetworkId);
          const localNet = tokenMatch?.networks?.find(
            (n) => n.id === offerNetworkId,
          );
          const matchNets = tokenMatch?.networks ?? [];
          const maxMatchNetFiat = matchNets.some(
            (n) => n.fiatValue !== undefined,
          )
            ? Math.max(0, ...matchNets.map((n) => n.fiatValue ?? 0))
            : undefined;
          const totalScore =
            maxHeldFiat ?? maxMatchNetFiat ?? tokenMatch?.fiatValue ?? 0;
          const localScore =
            localHeldFiat ??
            localNet?.fiatValue ??
            (nets[0] === offerNetworkId ? totalScore : 0);
          candidates.push({
            symbol: sym.toUpperCase(),
            score: totalScore,
            isLocal,
            localScore,
          });
        });
      } else if (assetTokens?.length) {
        for (const item of assetTokens) {
          const normalizedItemSym = item.symbol.toLowerCase();
          const isPayableAllowed =
            !networkPayableSymbols?.size ||
            networkPayableSymbols.has(normalizedItemSym);
          const hasValue =
            isPayableAllowed &&
            ((item.fiatValue ?? 0) > 0 || Number(item.balance ?? 0) > 0);
          if (hasValue) {
            const networksList = (item.networks ?? []).filter((n) =>
              canUseNetwork(n.id),
            );
            const nets = networksList.map((n) => n.id);
            const eligible = isAcrossNetworks
              ? nets.length > 0 || !(item.networks ?? []).length
              : !(item.networks ?? []).length || nets.includes(offerNetworkId);
            if (eligible) {
              const isLocal =
                canSwapOnOfferNetwork && nets.includes(offerNetworkId);
              const localNet = networksList.find(
                (n) => n.id === offerNetworkId,
              );
              const maxNetFiat = networksList.some(
                (n) => n.fiatValue !== undefined,
              )
                ? Math.max(0, ...networksList.map((n) => n.fiatValue ?? 0))
                : undefined;
              const totalScore = maxNetFiat ?? item.fiatValue ?? 0;
              candidates.push({
                symbol: item.symbol.toUpperCase(),
                score: totalScore,
                isLocal,
                localScore: localNet?.fiatValue ?? totalScore,
              });
            }
          }
        }
      }
      if (!candidates.length) return undefined;
      candidates.sort((a, b) => {
        if (a.isLocal !== b.isLocal) {
          return a.isLocal ? -1 : 1;
        }
        return a.isLocal ? b.localScore - a.localScore : b.score - a.score;
      });
      return candidates[0]?.symbol;
    },
    [
      assetTokens,
      heldFiatBySymbol,
      heldNetworkIdsBySymbol,
      isAcrossNetworks,
      networkPayableSymbols,
    ],
  );
  const resolvedStrategyPayCurrency = useMemo(() => {
    if (!selected) return undefined;
    if (effectiveHandoffPayCurrency) {
      return effectiveHandoffPayCurrency;
    }
    if (selected.strategyKind === 'usdai-usdc') {
      return matchesArbitrumPayKeyContract(effectivePayKey, ArbitrumUSDai)
        ? 'USDAI'
        : 'USDC';
    }
    const activeChildResolver =
      latestChildDefaultResolverRef.current && childDefaultPayResolver
        ? childDefaultPayResolver
        : latestChildDefaultResolverRef.current;
    if (effectivePayKey) {
      if (isStrategyUsdcKey(effectivePayKey)) {
        return 'USDC';
      }
      if (matchesArbitrumPayKeyContract(effectivePayKey, ArbitrumUSDai)) {
        return 'USDAI';
      }
      if (
        payToken &&
        !payToken.isPicked &&
        (payToken.ownerOfferKey === selected.key ||
          Boolean(
            selectedDepositRoute &&
            payToken.ownerDepositRoute === selectedDepositRoute,
          )) &&
        payToken.observedPayKey === effectivePayKey &&
        payToken.symbol
      ) {
        return payToken.symbol.toUpperCase();
      }
      if (payToken?.ownerPayKey === effectivePayKey && payToken.symbol) {
        return payToken.symbol.toUpperCase();
      }
      return resolveExplicitPayKeyCurrency(effectivePayKey);
    }
    const offerNet = getOfferNetworkId(selected) || networkId;
    const providerName =
      selected.kind === 'protocol'
        ? selected.item.provider.name
        : selected.offer.market.provider;
    const isUsdAiOnArbitrum =
      selected.kind === 'protocol' &&
      earnUtils.isUSDaiProvider({
        providerName: selected.item.provider.name,
      }) &&
      offerNet === getNetworkIdsMap().arbitrum;
    const shouldPreferNetworkResolver = Boolean(
      activeChildResolver &&
      networkDefaultPayResolver &&
      activeChildResolver.walletFingerprint !== undefined &&
      activeChildResolver.walletFingerprint ===
        networkDefaultPayResolver.walletFingerprint &&
      (networkDefaultPayResolver.filterMask ?? 0) >
        (activeChildResolver.filterMask ?? 0),
    );
    const liveDefaultResolver = shouldPreferNetworkResolver
      ? networkDefaultPayResolver
      : (activeChildResolver ?? networkDefaultPayResolver);
    const catalogToken = selected.catalogOffer?.token;
    const rawOfferAddress =
      catalogToken?.address ??
      (selected.kind === 'lending' ? selected.offer.tokenAddress : undefined) ??
      (assetTokens ?? [])
        .find((t) => t.symbol.toLowerCase() === selectedSymbol.toLowerCase())
        ?.addresses?.find((a) => a.networkId === offerNet)?.address;
    const cachedRouteToken = selectedDepositRoute
      ? offerTokenByRouteRef.current.get(selectedDepositRoute)
      : undefined;
    let hasResolvedOfferToken = false;
    let trimmedOfferAddress = '';
    let isNativeDepositToken = false;
    let offerDecimals = catalogToken?.decimals ?? 18;
    if (rawOfferAddress !== undefined) {
      trimmedOfferAddress = rawOfferAddress.trim();
      isNativeDepositToken = !trimmedOfferAddress;
      offerDecimals =
        catalogToken?.decimals ?? cachedRouteToken?.decimals ?? 18;
      hasResolvedOfferToken = true;
      if (selectedDepositRoute) {
        offerTokenByRouteRef.current.set(selectedDepositRoute, {
          address: trimmedOfferAddress,
          isNative: isNativeDepositToken,
          decimals: offerDecimals,
        });
      }
    } else if (cachedRouteToken) {
      trimmedOfferAddress = cachedRouteToken.address;
      isNativeDepositToken = cachedRouteToken.isNative;
      offerDecimals = cachedRouteToken.decimals;
      hasResolvedOfferToken = true;
    } else if (
      isConfirmedChainNativeSymbol(offerNet, selectedSymbol, network)
    ) {
      trimmedOfferAddress = '';
      isNativeDepositToken = true;
      offerDecimals = 18;
      hasResolvedOfferToken = true;
    }
    const vaultInputsKey = getOfferDirectInputsKey(frameScope, selected);
    const directInputs = vaultInputsKey
      ? directPayInputsByOffer[vaultInputsKey]
      : undefined;
    const usesCanonicalWethSwap =
      selected.kind === 'protocol' &&
      isNativeDepositToken &&
      offerNet === getNetworkIdsMap().eth &&
      selectedSymbol.toUpperCase() === 'ETH' &&
      getEarnProtocol(
        selected.item.provider.name,
      ).supportsCanonicalWrappedStakeToken();
    const resolverParams: Parameters<IEarnDefaultPaySymbolResolver>[0] = {
      depositSymbol: selectedSymbol,
      depositNetworkId: offerNet,
      preferSymbol: pickedClass ? classPaySymbol : undefined,
      depositToken: hasResolvedOfferToken
        ? {
            address: trimmedOfferAddress,
            isNative: isNativeDepositToken,
            decimals: offerDecimals,
          }
        : undefined,
      swapOutputToken: usesCanonicalWethSwap
        ? {
            address: EthereumWETH,
            isNative: false,
            decimals: 18,
          }
        : undefined,
      zapInputs: directInputs,
      supportsSwapFunding:
        selected.kind === 'lending' ||
        !(typeof earnUtils.isProtocolExecutedStake === 'function'
          ? earnUtils.isProtocolExecutedStake({
              providerName: selected.item.provider.name,
            })
          : false),
      supportsStandaloneSwap: isEarnDesktopDesignPlatform() || isAcrossNetworks,
      acrossNetworks: isAcrossNetworks,
    };
    activeResolverParamsRef.current = resolverParams;
    const matchesSelectedOfferOrRoute =
      payToken?.ownerOfferKey === selected.key ||
      Boolean(
        selectedDepositRoute &&
        payToken?.ownerDepositRoute === selectedDepositRoute,
      );
    // A wallet refresh can select the newly purchased token while the
    // confirmation is still open. The form owns the source until release.
    if (payToken?.isHeld && matchesSelectedOfferOrRoute) {
      return payToken.symbol.toUpperCase();
    }
    if (!prefersOpeningDepositToken) {
      if (
        payToken &&
        !payToken.isPicked &&
        !payToken.ownerPayKey &&
        payToken.observedPayKey === undefined &&
        matchesSelectedOfferOrRoute &&
        (!payToken.hasChildResolver ||
          (!hasResolvedOfferToken && !shouldPreferNetworkResolver))
      ) {
        return payToken.symbol.toUpperCase();
      }
      if (
        !isUsdAiOnArbitrum &&
        takesEarnPayWith(providerName) &&
        liveDefaultResolver
      ) {
        const resolvedLiveDefault = liveDefaultResolver(resolverParams);
        if (resolvedLiveDefault) {
          return resolvedLiveDefault.toUpperCase();
        }
        if (liveDefaultResolver.isAuthoritative !== false) {
          return selectedSymbol.toUpperCase();
        }
      }
      const cachedOfferEntry = defaultPaySymbolByOfferKeyRef.current.get(
        selected.key,
      );
      const cachedAssetEntry = selectedDefaultAssetScopeKey
        ? defaultPaySymbolByNetworkAssetRef.current.get(
            selectedDefaultAssetScopeKey,
          )
        : undefined;
      let cachedDefaultSymbol: string | undefined;
      if (cachedOfferEntry && cachedAssetEntry) {
        cachedDefaultSymbol =
          cachedAssetEntry.revision >= cachedOfferEntry.revision
            ? cachedAssetEntry.symbol
            : cachedOfferEntry.symbol;
      } else {
        cachedDefaultSymbol =
          cachedAssetEntry?.symbol ?? cachedOfferEntry?.symbol;
      }
      if (cachedDefaultSymbol) {
        return cachedDefaultSymbol;
      }
    }
    if (prefersOpeningDepositToken) {
      return selectedSymbol.toUpperCase();
    }
    const hasContractDepositToken =
      selected.kind === 'lending'
        ? Boolean(selected.offer.tokenAddress?.trim())
        : Boolean(selected.catalogOffer?.token?.address?.trim());
    const canSwapOnOfferNet =
      networkUtils.isEvmNetwork({ networkId: offerNet }) ||
      (isAcrossNetworks && hasContractDepositToken);
    if (isUsdAiOnArbitrum) {
      if (pickedClass && classPaySymbol?.toLowerCase() === 'usdc') {
        return getHeldNetworksForSymbol('usdc').includes(offerNet)
          ? 'USDC'
          : 'USDAI';
      }
      const usdAiSymbolKey = 'USDai'.toLowerCase();
      if (getHeldNetworksForSymbol(usdAiSymbolKey).includes(offerNet)) {
        return 'USDAI';
      }
      if (getHeldNetworksForSymbol('usdc').includes(offerNet)) {
        return 'USDC';
      }
      return 'USDAI';
    }
    if (pickedClass && classPaySymbol) {
      if (getHeldNetworksForSymbol(classPaySymbol).length > 0) {
        return classPaySymbol.toUpperCase();
      }
      return (
        findDefaultHeldFallbackSymbol(offerNet, canSwapOnOfferNet) ??
        selectedSymbol.toUpperCase()
      );
    }
    const offerHeld = getHeldNetworksForSymbol(selectedSymbol);
    const holdsOffer = isAcrossNetworks
      ? offerHeld.length > 0
      : offerHeld.includes(offerNet);
    if (holdsOffer) {
      return selectedSymbol.toUpperCase();
    }
    const canFallbackToHeld =
      takesEarnPayWith(providerName) && (canSwapOnOfferNet || isAcrossNetworks);
    return (
      (canFallbackToHeld
        ? findDefaultHeldFallbackSymbol(offerNet, canSwapOnOfferNet)
        : undefined) ?? selectedSymbol.toUpperCase()
    );
  }, [
    assetTokens,
    childDefaultPayResolver,
    classPaySymbol,
    directPayInputsByOffer,
    effectiveHandoffPayCurrency,
    effectivePayKey,
    findDefaultHeldFallbackSymbol,
    frameScope,
    getHeldNetworksForSymbol,
    isAcrossNetworks,
    isStrategyUsdcKey,
    matchesArbitrumPayKeyContract,
    network,
    networkDefaultPayResolver,
    networkId,
    payToken,
    pickedClass,
    prefersOpeningDepositToken,
    resolveExplicitPayKeyCurrency,
    selected,
    selectedDefaultAssetScopeKey,
    selectedDepositRoute,
    selectedSymbol,
  ]);
  currentResolvedPayCurrencyRef.current = resolvedStrategyPayCurrency;
  activePayTokenSymbolRef.current = payToken?.symbol?.toUpperCase();
  activePayTokenIsPickedRef.current = Boolean(payToken?.isPicked);
  amountPayCurrencyRef.current = amountPayCurrency;
  isPendingPayCurrencyResolutionRef.current = false;
  const [amountResetEpoch, setAmountResetEpoch] = useState(0);
  const [committedCurrencyContext, setCommittedCurrencyContext] = useState<
    { selectionIdentity: string; payKey: string | undefined } | undefined
  >(undefined);
  const pendingDraftAmountClearRef = useRef(false);
  const candidateAmount = typedAmountRef.current || startAmount;
  const selectionIdentity = selected
    ? `${pickId}|${selectedDepositRoute ?? selected.key}`
    : undefined;
  if (
    selectionIdentity &&
    (!committedCurrencyContext ||
      committedCurrencyContext.selectionIdentity !== selectionIdentity ||
      committedCurrencyContext.payKey !== effectivePayKey)
  ) {
    setCommittedCurrencyContext({
      selectionIdentity,
      payKey: effectivePayKey,
    });
  }
  if (!candidateAmount) {
    if (amountPayCurrency !== undefined) {
      setAmountPayCurrency(undefined);
    }
  } else if (selected && selectionIdentity && resolvedStrategyPayCurrency) {
    const isStrategy = selected.strategyKind === 'usdai-usdc';
    const exceedsStrategyUsdcDecimals =
      isStrategy &&
      resolvedStrategyPayCurrency === 'USDC' &&
      !validateAmountInputForStaking(candidateAmount, 6);
    const isSameSelectionPayKeyTransition = Boolean(
      committedCurrencyContext &&
      committedCurrencyContext.selectionIdentity === selectionIdentity &&
      committedCurrencyContext.payKey !== effectivePayKey,
    );
    if (!amountPayCurrency) {
      if (exceedsStrategyUsdcDecimals) {
        pendingDraftAmountClearRef.current = true;
        typedAmountRef.current = '';
        setStartAmount(undefined);
        setAmountResetEpoch((epoch) => epoch + 1);
      } else if (!resolvedStrategyPayCurrency.startsWith('KEY:')) {
        setAmountPayCurrency(resolvedStrategyPayCurrency);
      }
    } else if (
      amountPayCurrency !== resolvedStrategyPayCurrency ||
      exceedsStrategyUsdcDecimals
    ) {
      const isUnconfirmedOpaqueTargetForKnownCurrency =
        resolvedStrategyPayCurrency.startsWith('KEY:') &&
        !amountPayCurrency.startsWith('KEY:') &&
        effectivePayKey === payKey &&
        !exceedsStrategyUsdcDecimals;
      const isSameKeySymbolUpgrade =
        Boolean(effectivePayKey) &&
        amountPayCurrency === `KEY:${effectivePayKey}` &&
        !resolvedStrategyPayCurrency.startsWith('KEY:');
      const isActiveHandoffSameSelection = Boolean(
        handoffPayCurrencyRef.current &&
        committedCurrencyContext?.selectionIdentity === selectionIdentity &&
        !exceedsStrategyUsdcDecimals,
      );
      const selectedOfferNet = getOfferNetworkId(selected) || networkId;
      const hasResolvedSelectedOfferToken = Boolean(
        selected.catalogOffer?.token?.address !== undefined ||
        (selected.kind === 'lending' &&
          selected.offer.tokenAddress !== undefined) ||
        (assetTokens ?? [])
          .find((t) => t.symbol.toLowerCase() === selectedSymbol.toLowerCase())
          ?.addresses?.some((a) => a.networkId === selectedOfferNet) ||
        (selectedDepositRoute &&
          offerTokenByRouteRef.current.has(selectedDepositRoute)) ||
        isConfirmedChainNativeSymbol(selectedOfferNet, selectedSymbol, network),
      );
      const isPendingOfferTokenSameSelection = Boolean(
        !hasResolvedSelectedOfferToken &&
        !effectivePayKey &&
        committedCurrencyContext?.selectionIdentity === selectionIdentity &&
        !exceedsStrategyUsdcDecimals,
      );
      const activeChildResolverForGuard =
        latestChildDefaultResolverRef.current && childDefaultPayResolver
          ? childDefaultPayResolver
          : latestChildDefaultResolverRef.current;
      const shouldPreferNetworkResolverForGuard = Boolean(
        activeChildResolverForGuard &&
        networkDefaultPayResolver &&
        activeChildResolverForGuard.walletFingerprint !== undefined &&
        activeChildResolverForGuard.walletFingerprint ===
          networkDefaultPayResolver.walletFingerprint &&
        (networkDefaultPayResolver.filterMask ?? 0) >
          (activeChildResolverForGuard.filterMask ?? 0),
      );
      const activeDefaultResolverForGuard = shouldPreferNetworkResolverForGuard
        ? networkDefaultPayResolver
        : (activeChildResolverForGuard ?? networkDefaultPayResolver);
      const selectedProviderName =
        selected.kind === 'protocol'
          ? selected.item.provider.name
          : selected.offer.market.provider;
      const isRestoredScopedDraft = Boolean(
        openingAmount &&
        startAmountPayCurrency &&
        hasInitialAmountProp === false,
      );
      const isPendingWalletDefaultForDraft = Boolean(
        (!effectivePayKey || !payToken?.isPicked) &&
        selected.strategyKind !== 'usdai-usdc' &&
        !prefersOpeningDepositToken &&
        takesEarnPayWith(selectedProviderName) &&
        !exceedsStrategyUsdcDecimals &&
        ((activeDefaultResolverForGuard &&
          activeDefaultResolverForGuard.isAuthoritative === false) ||
          (isRestoredScopedDraft &&
            !activeDefaultResolverForGuard &&
            !payToken &&
            (!committedCurrencyContext ||
              committedCurrencyContext.selectionIdentity ===
                selectionIdentity)) ||
          (networkAssets?.isLoaded === false &&
            !activeDefaultResolverForGuard)),
      );
      isPendingPayCurrencyResolutionRef.current =
        isPendingOfferTokenSameSelection || isPendingWalletDefaultForDraft;
      if (
        isUnconfirmedOpaqueTargetForKnownCurrency ||
        isActiveHandoffSameSelection ||
        isPendingOfferTokenSameSelection ||
        isPendingWalletDefaultForDraft
      ) {
        // Keep known draft currency (or active swap/bridge handoff amount) intact
      } else if (
        !exceedsStrategyUsdcDecimals &&
        (isSameKeySymbolUpgrade || isSameSelectionPayKeyTransition)
      ) {
        setAmountPayCurrency(resolvedStrategyPayCurrency);
      } else {
        pendingDraftAmountClearRef.current = true;
        typedAmountRef.current = '';
        setStartAmount(undefined);
        setAmountPayCurrency(undefined);
        setAmountResetEpoch((epoch) => epoch + 1);
      }
    }
  }
  useEffect(() => {
    const currentAmount = typedAmountRef.current || startAmount;
    if (
      currentAmount &&
      amountPayCurrency &&
      !amountPayCurrency.startsWith('KEY:')
    ) {
      let confirmedAmountPayKey: string | undefined;
      if (handoffBoundKeyRef.current) {
        confirmedAmountPayKey = handoffBoundKeyRef.current;
      } else if (
        activeEffectivePayKeyRef.current &&
        (activeEffectivePayKeyRef.current === USD_AI_USDC_PAY_KEY ||
          selectedStrategyKindRef.current === 'usdai-usdc' ||
          activePayTokenIsPickedRef.current)
      ) {
        confirmedAmountPayKey = activeEffectivePayKeyRef.current;
      } else if (
        isPendingPayCurrencyResolutionRef.current &&
        startAmountPayKey &&
        startAmountPayCurrency &&
        amountPayCurrency === startAmountPayCurrency.toUpperCase()
      ) {
        confirmedAmountPayKey = startAmountPayKey;
      }
      onScopedAmountChange?.({
        amount: currentAmount,
        amountPayCurrency,
        amountPayKey: confirmedAmountPayKey,
      });
    }
  }, [
    amountPayCurrency,
    onScopedAmountChange,
    startAmount,
    startAmountPayCurrency,
    startAmountPayKey,
  ]);
  const { dbAccount } = activeAccount;
  // Only a matching single-account identity proves incompatibility.
  // Indexed wallets can create a missing address in the normal form.
  const accountWarning =
    isEarnDesktopDesignPlatform() &&
    !isRunning &&
    selected &&
    dbAccount &&
    dbAccount.id === completionSelection.othersWalletAccountId &&
    !accountUtils.isAccountCompatibleWithNetwork({
      account: dbAccount,
      networkId: getOfferNetworkId(selected),
    })
      ? intl.formatMessage(
          { id: ETranslations.earn_loan_no_account__msg },
          { network: getOfferNetwork(selected).name },
        )
      : undefined;
  // The amount box as the last protocol's form left it, drawn by the next
  // one's loading form: whole while Pay with stays on the token it shows,
  // else with its token and balance waiting (QA 054)
  const amountBox = useMemo<{ current?: IEarnAmountBoxCarry; owner: string }>(
    () => ({ owner: frameScope }),
    [frameScope],
  );
  const nextPayPlace = selected ? payPlaceOf(selected) : undefined;
  // When the wallet's payment list is still empty, the deposit form can
  // already display the chain's native asset from the manage page. Match
  // that exact network and native asset, never namesakes or a manual pick.
  const keepsNativeToken = Boolean(
    desktopCatalog &&
    !payToken &&
    !payKey &&
    !pickedClass &&
    selected?.catalogOffer?.token?.address === '' &&
    amountBox.current?.nativeNetworkId === getOfferNetworkId(selected) &&
    amountBox.current?.tokenSymbol === selectedSymbol,
  );
  const keepsPayToken =
    keepsNativeToken ||
    Boolean(
      payToken &&
      nextPayPlace &&
      nextPayPlace.symbol.toLowerCase() === payToken.symbol.toLowerCase() &&
      nextPayPlace.networkId === payToken.networkId,
    );
  const nextPayRoute = selected ? payRouteOf(selected) : undefined;
  const hasPriorOfferInView = Boolean(
    selected &&
    lastSelectedOfferRef.current &&
    lastSelectedOfferRef.current.frameScope === frameScope &&
    lastSelectedOfferRef.current.pickId === pickId &&
    lastSelectedOfferRef.current.key !== selected.key,
  );
  if (hasPriorOfferInView && !hasSwitchedOffer) {
    setHasSwitchedOffer(true);
  }
  if (selected) {
    lastSelectedOfferRef.current = {
      frameScope,
      pickId,
      key: selected.key,
    };
  }
  const effectiveHasSwitchedOffer = hasSwitchedOffer || hasPriorOfferInView;
  const amountBoxCarry = useMemo(
    () => ({
      box: amountBox,
      keepsToken: keepsPayToken,
      payRoute: nextPayRoute,
      hasSwitchedOffer: effectiveHasSwitchedOffer,
    }),
    [amountBox, effectiveHasSwitchedOffer, keepsPayToken, nextPayRoute],
  );
  // Kept from then on, so a refresh that reorders close rates doesn't swap
  // the form while it is being filled
  useEffect(() => {
    if (
      selected &&
      (selected.key !== pickedKey || (selected.catalogOffer && !pickedRoute))
    ) {
      setPick({
        key: selected.key,
        route: getCatalogDepositRoute(selected),
        assetScope,
      });
    }
  }, [assetScope, pickedKey, pickedRoute, selected]);
  const isWindowColumns = useIsEarnWindowColumns();
  const selectedKey = selected?.key;
  useEffect(() => {
    if (selectedKey) {
      onOfferChange?.(selectedKey);
    }
  }, [onOfferChange, selectedKey]);

  // The column layout has placeholders for unresolved quotes. Only the
  // amount and its verified token balance can follow a different offer.
  const quoteKey = routesBeside && isWindowColumns ? selectedKey : undefined;
  const outcomeCarry = useMemo<{ current?: IEarnOutcome; quoteKey?: string }>(
    () => ({ quoteKey }),
    [quoteKey],
  );
  useEffect(() => {
    if (!pendingDraftAmountClearRef.current) return;
    pendingDraftAmountClearRef.current = false;
    typedAmountRef.current = '';
    outcomeCarry.current = undefined;
    onScopedAmountChange?.({
      amount: '',
      amountPayCurrency: undefined,
      amountPayKey: undefined,
    });
    onAmountChange?.('');
  }, [
    amountPayCurrency,
    amountResetEpoch,
    onAmountChange,
    onScopedAmountChange,
    outcomeCarry,
    startAmount,
  ]);
  // An offer filling another form starts it over, and the typed amount goes
  // along (typedAmountRef and startAmount above)
  const handleAmountChange = useCallback(
    (value: string) => {
      if (isScopedDraftCurrent && !isScopedDraftCurrent()) return;
      const previousAmount = typedAmountRef.current;
      // The amount input normalizes trailing zeroes on mount.
      const isMountEcho =
        value !== '' &&
        !!previousAmount &&
        new BigNumber(value).eq(previousAmount);
      const isResolverPendingNow =
        isPendingPayCurrencyResolutionRef.current ||
        ((!activeEffectivePayKeyRef.current ||
          !activePayTokenIsPickedRef.current) &&
          selectedStrategyKindRef.current !== 'usdai-usdc' &&
          (latestChildDefaultResolverRef.current?.isAuthoritative === false ||
            (!latestChildDefaultResolverRef.current &&
              networkDefaultPayResolver?.isAuthoritative === false)));
      const preservesPendingDraftCurrency = Boolean(
        isMountEcho &&
        isResolverPendingNow &&
        amountPayCurrencyRef.current &&
        !amountPayCurrencyRef.current.startsWith('KEY:'),
      );
      typedAmountRef.current = value;
      let nextPayCurrency: string | undefined;
      if (value) {
        if (handoffPayCurrencyRef.current) {
          nextPayCurrency = handoffPayCurrencyRef.current;
        } else if (preservesPendingDraftCurrency) {
          nextPayCurrency = amountPayCurrencyRef.current;
        } else {
          const resolvedCurrency = currentResolvedPayCurrencyRef.current;
          nextPayCurrency =
            resolvedCurrency && !resolvedCurrency.startsWith('KEY:')
              ? resolvedCurrency
              : activePayTokenSymbolRef.current ||
                activeSelectedSymbolRef.current?.toUpperCase();
        }
      }
      let nextPayKey: string | undefined;
      if (value) {
        if (handoffBoundKeyRef.current) {
          nextPayKey = handoffBoundKeyRef.current;
        } else if (preservesPendingDraftCurrency) {
          nextPayKey = startAmountPayKey;
        } else if (
          activeEffectivePayKeyRef.current &&
          (activeEffectivePayKeyRef.current === USD_AI_USDC_PAY_KEY ||
            selectedStrategyKindRef.current === 'usdai-usdc' ||
            activePayTokenIsPickedRef.current)
        ) {
          nextPayKey = activeEffectivePayKeyRef.current;
        }
      }
      setAmountPayCurrency(nextPayCurrency);
      if (value === '') {
        setStartAmount(undefined);
      } else {
        setStartAmount((prev) => (prev === undefined ? prev : value));
      }
      // A box with no amount left (emptied, or "0." after a Backspace) has
      // no figures to carry to the next protocol, nor to the next amount
      if (!new BigNumber(value).gt(0)) {
        outcomeCarry.current = undefined;
      }
      onScopedAmountChange?.({
        amount: value,
        amountPayCurrency: nextPayCurrency,
        amountPayKey: nextPayKey,
        ...(!isMountEcho && {
          amountPayAsset:
            value && !nextPayKey ? paymentAssetRef.current : undefined,
        }),
      });
      onAmountChange?.(value);
    },
    [
      isScopedDraftCurrent,
      networkDefaultPayResolver,
      onAmountChange,
      onScopedAmountChange,
      outcomeCarry,
      startAmountPayKey,
    ],
  );
  // What went in: the form's own figure (paid in another token, or typed),
  // read as the deposit lands, with the result the form showed for it. A
  // completion without one, or for another account or offer, has no receipt
  const selectedReceiptTarget = selected ? getOfferTarget(selected) : undefined;
  const selectedReceiptLogo = selected ? getOfferLogo(selected) : undefined;
  let selectedReceiptProvider: string | undefined;
  if (selected) {
    selectedReceiptProvider =
      selected.kind === 'lending'
        ? selected.offer.market.provider
        : selected.item.provider.name;
  }
  const completionScope = useCommittedEarnScopeGuard(
    JSON.stringify([
      completionSelection.walletId,
      completionSelection.indexedAccountId,
      completionSelection.othersWalletAccountId,
      activeAccount.account?.id,
      activeAccount.account?.address,
      activeAccount.indexedAccount?.id,
      selected?.key,
    ]),
  );
  const { isCurrent: isSelectionCurrent } = useEarnSelectorRevision();
  const parentServerOrderDepositHost = useContext(
    EarnServerOrderDepositContext,
  );
  const offersServerOrderDepositHost = useMemo(
    () =>
      parentServerOrderDepositHost
        ? {
            ...parentServerOrderDepositHost,
            getReceipt: () => ({
              target: selectedReceiptTarget,
              targetLogoURI: selectedReceiptLogo,
              provider: selectedReceiptProvider,
            }),
          }
        : null,
    [
      parentServerOrderDepositHost,
      selectedReceiptLogo,
      selectedReceiptProvider,
      selectedReceiptTarget,
    ],
  );
  const selectedReceiptNetworkId =
    (selected ? getOfferNetworkId(selected) : undefined) || networkId;
  const selectedReceiptAccountId =
    completionSelection.othersWalletAccountId || activeAccount.account?.id;
  const handleDeposited = useMemo(
    () =>
      onDeposited
        ? (deposited?: string, info?: IWithdrawSuccessInfo) => {
            if (
              !completionScope.isCurrent() ||
              !isSelectionCurrent() ||
              !deposited
            )
              return;
            const resolvedAccountId =
              info?.accountId || selectedReceiptAccountId;
            onDeposited(
              deposited,
              {
                amount: deposited,
                symbol: info?.symbol || selectedSymbol,
                target: selectedReceiptTarget,
                targetLogoURI: selectedReceiptLogo,
                provider: selectedReceiptProvider,
                // The receipt takes the quote captured by the submitting
                // form; native forms capture none, so it keeps the carried
                // figure until the phone design's done view lands
                outcome: isEarnDesktopDesignPlatform()
                  ? info?.receiptOutcome
                  : outcomeCarry.current,
                ...(info?.txid ? { txid: info.txid } : undefined),
                ...(selectedReceiptNetworkId
                  ? { networkId: selectedReceiptNetworkId }
                  : undefined),
                ...(resolvedAccountId
                  ? { accountId: resolvedAccountId }
                  : undefined),
                ...(info?.expectedAccountAddress
                  ? { expectedAccountAddress: info.expectedAccountAddress }
                  : undefined),
                ...(info?.skipDepositDoneDialog
                  ? { skipDepositDoneDialog: true }
                  : undefined),
                ...(info?.serverOrderNavigatedToPortfolio
                  ? { serverOrderNavigatedToPortfolio: true }
                  : undefined),
              },
              () => completionScope.isCurrent() && isSelectionCurrent(),
            );
          }
        : undefined,
    [
      completionScope,
      isSelectionCurrent,
      onDeposited,
      outcomeCarry,
      selectedReceiptAccountId,
      selectedReceiptLogo,
      selectedReceiptNetworkId,
      selectedReceiptProvider,
      selectedReceiptTarget,
      selectedSymbol,
    ],
  );

  // Every offer in view: a pick goes to the form at once, with what was typed
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const payKeyRef = useRef(effectivePayKey);
  const payTokenRef = useRef(payToken);
  useLayoutEffect(() => {
    payKeyRef.current = effectivePayKey;
    payTokenRef.current = payToken;
  }, [effectivePayKey, payToken]);
  const handleRoutePick = useCallback(
    (offer: IEarnDesktopHoldOffer) => {
      if (
        offer.catalogOffer?.disable ||
        isRunningRef.current ||
        offer.key === selectedRef.current?.key
      ) {
        return;
      }
      clearHandoffCurrency();
      setKeepsInitialUsdAiUsdcKey(false);
      let forcedStrategyUsdcPayKey = false;
      if (offer.strategyKind === 'usdai-usdc') {
        if (!isStrategyUsdcKey(payKeyRef.current)) {
          handlePayKeyChange(USD_AI_USDC_PAY_KEY);
          forcedStrategyUsdcPayKey = true;
        }
      } else if (payKeyRef.current === USD_AI_USDC_PAY_KEY) {
        handlePayKeyChange(undefined);
      }
      easeModalHeightChanges();
      const carriedAmount = typedAmountRef.current || undefined;
      if (
        forcedStrategyUsdcPayKey &&
        carriedAmount &&
        ((payTokenRef.current &&
          payTokenRef.current.symbol.toUpperCase() !== 'USDC') ||
          !validateAmountInputForStaking(carriedAmount, 6))
      ) {
        // Clear the account's draft as well as the amount in this form.
        handleAmountChange('');
      } else {
        setStartAmount(carriedAmount);
      }
      setHasSwitchedOffer(true);
      setPick({
        key: offer.key,
        route: getCatalogDepositRoute(offer),
        assetScope,
      });
    },
    [
      assetScope,
      clearHandoffCurrency,
      handleAmountChange,
      handlePayKeyChange,
      isStrategyUsdcKey,
    ],
  );
  const warmOfferForm = useWarmOfferForm({
    networkId,
    symbol: tokenSymbol,
    logoURI,
    logoOf,
  });
  // The card under the pointer is read ahead whole: its form, and the
  // figures and the tip of the card under it, so a pick shows nothing
  // arriving a moment late
  const warmOffer = useCallback(
    (offer: IEarnDesktopHoldOffer) => {
      if (offer.catalogOffer) return;
      warmOfferForm(offer);
      warmEarnOfferFacts({ offer, symbol: tokenSymbol });
    },
    [tokenSymbol, warmOfferForm],
  );

  // One token's offers end on its whole kind (D200, D212): every token of
  // it on every network, as the home's list of the kind spans them, at the
  // best rate any pays. Not for a kind's own comparison, nor for an offer
  // alone, nor for the tokens of no kind
  const tokenKind = tokenBySymbol.get(tokenSymbol.toLowerCase())?.type;
  // The home's list of the kind where the home has one: the desktop design's
  // (D130) and the phone design's home (P466)
  const comparesClassHere =
    !onCompareClass || (!isEarnDesktopDesignPlatform() && !isPhoneHome);
  const classHint = useMemo(() => {
    if (pickedClass || offerOnly || !assetTokens) {
      return undefined;
    }
    if (comparesClassHere ? !onAssetPickChange : !onCompareClass) {
      return undefined;
    }
    if (networkAssets?.catalogRows)
      return getCatalogClassHint(
        networkAssets.catalogRows,
        tokenSymbol,
        selected?.catalogAsset ?? offers[0]?.catalogAsset,
      );
    if (!tokenKind || tokenKind === 'other') {
      return undefined;
    }
    // Where the comparison is the home's list, the tokens that list has rows
    // for: one only a lending market takes is not among them
    const kindTokens = assetTokens.filter(
      (token) =>
        token.type === tokenKind && (comparesClassHere || token.isListed),
    );
    // The kind's one token is this one: its offers are the ones in view, and
    // comparing them would lead back where the window was opened from
    const hasOtherToken = kindTokens.some(
      (token) => token.symbol.toLowerCase() !== tokenSymbol.toLowerCase(),
    );
    if (!hasOtherToken) {
      return undefined;
    }
    const best = Math.max(0, ...kindTokens.map((token) => token.rate ?? 0));
    return {
      assetClass: tokenKind,
      rate: best > 0 ? best : undefined,
      logos: kindTokens
        .toSorted((a, b) => (b.rate ?? 0) - (a.rate ?? 0))
        .map((token) => token.logoURI),
    };
  }, [
    networkAssets?.catalogRows,
    selected?.catalogAsset,
    offers,
    assetTokens,
    comparesClassHere,
    offerOnly,
    onAssetPickChange,
    onCompareClass,
    pickedClass,
    tokenKind,
    tokenSymbol,
  ]);
  const handleClassHint = useCallback(() => {
    if (!classHint || isRunningRef.current) {
      return;
    }
    // The home's list of the kind (D130, P466); today's phone home has none,
    // and the form compares the kind here
    if (!comparesClassHere) {
      onCompareClass?.(classHint.assetClass);
      return;
    }
    easeModalHeightChanges();
    onAssetPickChange?.({
      kind: 'class',
      assetClass: classHint.assetClass,
      networkId: scopeNetworkId,
    });
  }, [
    classHint,
    comparesClassHere,
    onAssetPickChange,
    onCompareClass,
    scopeNetworkId,
  ]);
  const tokenOf = useCallback(
    (offer: IEarnDesktopHoldOffer) => {
      const offerSymbol = getOfferSymbol(offer, tokenSymbol);
      return { symbol: offerSymbol, logoURI: logoOf(offerSymbol) };
    },
    [logoOf, tokenSymbol],
  );

  // What the portfolio holds in each offer, for the picked card's facts
  const [portfolioCache] = useEarnPortfolioInvestmentsAtom();
  const earnAccountKey = useEarnAccountKey();
  const accountScope = earnPortfolioDataScope({
    earnAccountKey,
    account: activeAccount.account,
    indexedAccountId: activeAccount.indexedAccount?.id,
  });
  const desktopReads = usesDesktopEarnReads(desktopCatalog);
  const portfolioDeposits = useMemo(() => {
    if (desktopReads) return undefined;
    const entry = earnAccountKey ? portfolioCache[earnAccountKey] : undefined;
    return sumPortfolioDeposits(
      entry?.accountScope === accountScope ? entry.investments : [],
    );
  }, [accountScope, desktopReads, earnAccountKey, portfolioCache]);
  // The picked card's Details: the window closes and the offer's details
  // page opens, its form on what was typed here and Pay with's token
  const navigation = useAppNavigation();
  const { activeAccount: detailsAccount } = useActiveAccount({ num: 0 });
  const { selectedAccount: detailsSelection } = useSelectedAccount({ num: 0 });
  const detailsOwner = useVerifiedExternalWalletOwner(
    detailsSelection.othersWalletAccountId,
  );
  const detailsScope = useCommittedEarnScopeGuard(
    JSON.stringify([
      detailsSelection.othersWalletAccountId,
      detailsSelection.indexedAccountId,
      detailsSelection.walletId,
      detailsSelection.deriveType,
      detailsOwner.ownerToken,
      detailsOwner.sharedRevision,
      detailsAccount.account?.id,
      detailsAccount.indexedAccount?.id,
      selected?.key,
      tokenSymbol,
      scopeNetworkId,
    ]),
  );
  const detailsInFlight = useRef(false);
  const handleOpenDetails = useCallback(
    async (offer: IEarnDesktopHoldOffer) => {
      if (detailsInFlight.current || isRunningRef.current) return;
      // The page under the window is this offer's: Back to it (VAULT-ORIGIN)
      if (offer.key === vaultPageOfferKey) {
        navigation.popStack();
        return;
      }
      // The phone design keeps the panel: the page is pushed in it, and Back
      // returns to the form as it was left (P490). A market's supply side is
      // its reserve page, read-only, as the Loans panel opens it (LEND-05)
      if (isPhoneSheet) {
        if (offer.kind === 'lending') {
          const { offer: lending } = offer;
          navigation.push(EModalStakingRoutes.BorrowReserveDetails, {
            networkId: lending.market.networkId,
            provider: lending.market.provider,
            marketAddress: lending.market.marketAddress,
            reserveAddress: lending.reserveAddress,
            symbol: lending.symbol,
            logoURI: lending.logoURI,
            accountId: detailsSelection.othersWalletAccountId,
            indexedAccountId:
              detailsSelection.indexedAccountId ||
              detailsAccount.indexedAccount?.id,
            tab: 'supply',
          });
          return;
        }
        const offerSymbol = getOfferSymbol(offer, tokenSymbol);
        const providerName = offer.item.provider.name;
        navigation.push(EModalStakingRoutes.EarnSheetVaultDetails, {
          networkId: offer.item.network.networkId,
          symbol: offerSymbol,
          provider: providerName,
          vault: earnUtils.shouldSendEarnProtocolVault({ providerName })
            ? offer.item.provider.vault
            : undefined,
          vaultName: offer.item.provider.vaultName,
          logoURI: logoOf(offerSymbol) ?? logoURI,
        });
        return;
      }
      if (!detailsOwner.isCurrent()) return;
      detailsInFlight.current = true;
      try {
        const isCurrent = detailsScope.capture();
        const targetNetworkId = getOfferNetworkId(offer);
        const typed = typedAmountRef.current;
        const selectedPayKey = payKeyRef.current;
        const currency = amountPayCurrencyRef.current;
        const paymentAsset = paymentAssetRef.current;
        const draftAsset = getScopedAmountPayAsset();
        const indexedAccountId =
          detailsSelection.indexedAccountId ||
          detailsAccount.indexedAccount?.id;
        let resolvedAccountId: string | undefined;
        try {
          if (!(await detailsOwner.verifyCurrent())) return;
          if (onLeaveForDetails) {
            const account =
              await backgroundApiProxy.serviceStaking.getEarnAccount({
                accountId: detailsSelection.othersWalletAccountId || '',
                indexedAccountId,
                networkId: targetNetworkId,
                btcOnlyTaproot: true,
              });
            resolvedAccountId = account?.accountId;
          }
        } catch {
          // Details can still open when no return account is available.
        }
        if (
          !(await detailsOwner.verifyCurrent()) ||
          !isCurrent() ||
          isScopedDraftCurrent?.() === false ||
          amountPayCurrencyRef.current !== currency ||
          paymentAssetRef.current !== paymentAsset ||
          getScopedAmountPayAsset() !== draftAsset ||
          typedAmountRef.current !== typed ||
          payKeyRef.current !== selectedPayKey
        )
          return;
        const carried = {
          amount: new BigNumber(typed).gt(0) ? typed : undefined,
          payKey: selectedPayKey,
          draftOwner:
            detailsSelection.othersWalletAccountId && detailsOwner.ownerToken
              ? {
                  accountId: detailsSelection.othersWalletAccountId,
                  ownerToken: detailsOwner.ownerToken,
                }
              : undefined,
        };
        onLeaveForDetails?.(
          offer.kind === 'lending'
            ? ETabEarnRoutes.BorrowReserveDetails
            : ETabEarnRoutes.EarnProtocolDetails,
          {
            offerKey: offer.key,
            depositRoute: isEarnDesktopDesignPlatform()
              ? getDepositRoute(offer, tokenSymbol)
              : undefined,
            networkId: targetNetworkId,
            accountId: resolvedAccountId,
            ...carried,
          },
        );
        navigation.popStack();
        if (offer.kind === 'lending') {
          const { offer: lending } = offer;
          EarnNavigation.pushToLendingReserve(navigation, {
            networkId: lending.market.networkId,
            provider: lending.market.provider,
            marketAddress: lending.market.marketAddress,
            reserveAddress: lending.reserveAddress,
            symbol: lending.symbol,
            logoURI: lending.logoURI,
            accountId:
              resolvedAccountId || detailsSelection.othersWalletAccountId,
            indexedAccountId,
          });
          return;
        }
        const offerSymbol = getOfferSymbol(offer, tokenSymbol);
        const providerName = offer.item.provider.name;
        void EarnNavigation.pushToEarnProtocolDetails(navigation, {
          networkId: offer.item.network.networkId,
          symbol: offerSymbol,
          provider: providerName,
          vault: earnUtils.shouldSendEarnProtocolVault({ providerName })
            ? offer.item.provider.vault
            : undefined,
          vaultName: offer.item.provider.vaultName,
          logoURI: logoOf(offerSymbol) ?? logoURI,
          ...carried,
          draftAccountId:
            detailsSelection.othersWalletAccountId || indexedAccountId,
          // A provisional wallet default cannot rebind an existing draft.
          initialAmountPayAsset: paymentAsset
            ? (draftAsset ?? paymentAsset)
            : undefined,
          initialAmountPaySymbol: currency?.startsWith('KEY:')
            ? undefined
            : currency,
        });
      } finally {
        detailsInFlight.current = false;
      }
    },
    [
      detailsAccount.indexedAccount?.id,
      detailsSelection.indexedAccountId,
      detailsSelection.othersWalletAccountId,
      detailsOwner,
      detailsScope,
      getScopedAmountPayAsset,
      isScopedDraftCurrent,
      isPhoneSheet,
      logoOf,
      logoURI,
      navigation,
      onLeaveForDetails,
      tokenSymbol,
      vaultPageOfferKey,
    ],
  );
  const guideWindow = useEarnGuideWindow({
    isGuide,
    isDepositSent: isGuideDepositSent,
    isGuideOffer: Boolean(selected && isGuideVaultOffer(selected)),
    tokenLogoURI: selectedLogo,
  });
  const {
    isGuidedDeposit,
    stripCard: guideStripCard,
    onStripPress: onGuideStripPress,
  } = guideWindow;
  // The strip at the guide's last step ends the guide as it opens the
  // offer's page (D172)
  const handleGuideStripDetails = useCallback(
    (offer: IEarnDesktopHoldOffer) => {
      onGuideStripPress?.();
      return handleOpenDetails(offer);
    },
    [handleOpenDetails, onGuideStripPress],
  );
  const renderFacts = useCallback(
    (
      offer: IEarnDesktopHoldOffer,
      isSelected: boolean,
      isUnderForm = false,
    ) => {
      const face = isUnderForm
        ? buildOfferRowProps(offer, { intl })
        : undefined;
      // The guide's last card under the picked offer's strip, not in the
      // phone's Offers page
      const guideCard =
        isSelected && guideStripCard && (isUnderForm || !isPhoneSheet) ? (
          <EarnPhoneGuideCard
            {...guideStripCard}
            arrow="up"
            fill={isPhoneSheet}
          />
        ) : null;
      const factsProps = {
        offer,
        symbol: tokenSymbol,
        isShown: isSelected,
        hideWithdrawalFact: isSelected && isGuidedDeposit,
        logoURI: face?.logoURI,
        name: face ? face.subtitle || face.name : undefined,
        onDetails:
          isSelected && onGuideStripPress
            ? handleGuideStripDetails
            : handleOpenDetails,
        disabled: isRunning,
        isPhoneStrip: isUnderForm && isPhoneSheet,
      };
      let legacyDeposit: number | undefined;
      if (offer.kind === 'lending') {
        legacyDeposit = offer.offer.depositedFiatValue;
      } else if (portfolioDeposits) {
        legacyDeposit = findPositionDeposit(portfolioDeposits, {
          provider: offer.item.provider.name,
          networkId: offer.item.network.networkId,
          symbol: getOfferSymbol(offer, tokenSymbol),
          vault: offer.item.provider.vault,
        });
      }
      const facts =
        isSelected &&
        (desktopCatalog || (offer.kind === 'protocol' && desktopReads)) ? (
          <DesktopOfferFacts
            showsPendingDeposit={isUnderForm && !isPhoneSheet}
            {...factsProps}
            catalogRows={networkAssets?.catalogRows}
          />
        ) : (
          <EarnOfferFacts {...factsProps} depositedFiatValue={legacyDeposit} />
        );
      return guideCard ? (
        <YStack gap="$3">
          {facts}
          {guideCard}
        </YStack>
      ) : (
        facts
      );
    },
    [
      desktopCatalog,
      desktopReads,
      guideStripCard,
      handleGuideStripDetails,
      handleOpenDetails,
      intl,
      isGuidedDeposit,
      isPhoneSheet,
      isRunning,
      networkAssets?.catalogRows,
      onGuideStripPress,
      portfolioDeposits,
      tokenSymbol,
    ],
  );

  // The full router lists its offers whatever their number
  const listsRoutes =
    allDisabled ||
    Boolean(accountWarning) ||
    needsFirstChoice ||
    (missingOpenOffer && offers.length > 0) ||
    offers.length > 1 ||
    Boolean(classHint) ||
    routesBeside;
  // Beside the form only where the modal is wide and the window holds it;
  // under the amount box otherwise
  const isRoutesBeside = routesBeside && isWindowColumns;
  // Across 1024 px or 768 px (beside layout, phone sheet, or inline pick row),
  // a layout container change rebuilds the form on what was typed so far.
  const hasPickRow = Boolean(pickPill);
  const formContainerKey = `${String(isRoutesBeside)}|${String(isPhoneSheet)}|${String(hasPickRow)}`;
  const [shownFormContainer, setShownFormContainer] =
    useState(formContainerKey);
  if (shownFormContainer !== formContainerKey) {
    setShownFormContainer(formContainerKey);
    setStartAmount(typedAmountRef.current || undefined);
  }
  const routes = listsRoutes ? (
    <EarnOfferRoutes
      offers={offers}
      // A resize can change the catalog key before the new source settles.
      // The matched route still identifies the same unsupported offer.
      selectedKey={accountWarning && match ? match.key : selected?.key}
      accountWarning={accountWarning}
      networkLogoURI={network?.logoURI}
      compactSpacing={isRoutesBeside}
      // Comparing a kind of token, each card names its own
      tokenOf={pickedClass ? tokenOf : undefined}
      payRouteOf={networkAssets ? payRouteOf : undefined}
      showsNetwork={Boolean(networkAssets) && !scopeNetworkId}
      disabled={isRunning}
      footer={
        classHint ? (
          <EarnClassHint
            label={getEarnAssetClassLabel(intl, classHint.assetClass)}
            logos={classHint.logos}
            rate={classHint.rate}
            disabled={isRunning}
            onPress={handleClassHint}
          />
        ) : null
      }
      // Beside the form, the picked offer's facts stand under the form's
      // button: every card keeps one height, and a pick moves no card
      renderFacts={isRoutesBeside ? undefined : renderFacts}
      onSelect={handleRoutePick}
      onHoverIn={warmOffer}
    />
  ) : null;
  // The phone design's Offers page (P412) lists what the cards would: the
  // form publishes them while it is up, and a pick there comes back here
  const sheetId = useId();
  const handleOpenOffers = useCallback(() => {
    if (isRunningRef.current) return;
    navigation.push(EModalStakingRoutes.EarnOffers, { sheetId });
  }, [navigation, sheetId]);
  const showsOfferNetwork = Boolean(networkAssets) && !scopeNetworkId;
  useLayoutEffect(() => {
    if (!isPhoneSheet) {
      // A web window widened past 768 px: the Offers page over it closes
      clearEarnOffersSheet(sheetId);
      return;
    }
    publishEarnOffersSheet(sheetId, {
      offers,
      selectedKey: selected?.key,
      networkLogoURI: network?.logoURI,
      showsNetwork: showsOfferNetwork,
      tokenOf: pickedClass ? tokenOf : undefined,
      payRouteOf: networkAssets ? payRouteOf : undefined,
      disabled: isRunning,
      networkField: phoneNetworkField,
      compareClass: classHint
        ? {
            assetClass: classHint.assetClass,
            rate: classHint.rate,
            logos: classHint.logos,
            opensHome: !comparesClassHere,
            onPress: handleClassHint,
          }
        : undefined,
      onSelect: handleRoutePick,
    });
  }, [
    classHint,
    comparesClassHere,
    handleClassHint,
    handleRoutePick,
    isPhoneSheet,
    isRunning,
    network?.logoURI,
    networkAssets,
    offers,
    payRouteOf,
    phoneNetworkField,
    pickedClass,
    selected?.key,
    sheetId,
    showsOfferNetwork,
    tokenOf,
  ]);
  useEffect(() => () => clearEarnOffersSheet(sheetId), [sheetId]);
  let offerSwitch: ReactNode = null;
  if (isPhoneSheet) {
    // The offer the form is on, as one card: a press opens the Offers page,
    // where there is anything to switch to
    offerSwitch = selected ? (
      <EarnOfferOptionCard
        testID="earn-phone-offer-card"
        offer={selected}
        accountWarning={accountWarning}
        networkLogoURI={getOfferNetwork(selected).logoURI || network?.logoURI}
        networkName={
          showsOfferNetwork ? getOfferNetwork(selected).name : undefined
        }
        token={pickedClass ? tokenOf(selected) : undefined}
        payRoute={networkAssets ? payRouteOf(selected) : undefined}
        disabled={isRunning}
        onOpen={offerOnly ? undefined : handleOpenOffers}
      />
    ) : null;
  } else if (isRoutesBeside) {
    offerSwitch = ROUTES_BESIDE_SLOT;
  } else if (listsRoutes) {
    offerSwitch = routes;
  } else if (selected) {
    offerSwitch = (
      <EarnOfferRow offer={selected} networkLogoURI={network?.logoURI} />
    );
  }

  const hasNoOffers = isLoaded && !offers.length && !heldOffer;
  // Until an offer's form lifts its own controls, the window keeps an
  // inactive History clock in their place (the shell below lifts its own)
  const showsFormStandIn =
    !hasNoOffers &&
    (needsFirstChoice ||
      (!selected && isRoutesBeside) ||
      (desktopCatalog && Boolean(accountWarning)));
  useEffect(() => {
    if (!showsFormStandIn || !onHeaderRightChange) return undefined;
    onHeaderRightChange(LOADING_HEADER_CONTROLS);
    return () => onHeaderRightChange(null);
  }, [showsFormStandIn, onHeaderRightChange]);
  // The pick heads the form, over the amount it is paid with. The wide
  // window keeps it in its header instead and hands none here
  const pickRow = pickPill ? (
    <XStack px="$5" pt="$3" pb="$1">
      {pickPill}
    </XStack>
  ) : null;
  const withPick = (content: ReactNode) => (
    <YStack>
      {pickRow}
      {content}
    </YStack>
  );
  if (allDisabled && !isRunning) return withPick(<YStack>{routes}</YStack>);
  const catalogUnavailable =
    desktopCatalog &&
    !selected &&
    !isLoaded &&
    (networkAssets?.hasCatalogError || tokenCatalogFailed);
  if (hasNoOffers || catalogUnavailable) {
    // The pick stays, to pick another
    return withPick(
      <YStack px="$5" py="$10" ai="center">
        <SizableText size="$bodyLg" color="$textSubdued">
          {intl.formatMessage({
            id: catalogUnavailable
              ? ETranslations.global_failed
              : ETranslations.global_no_data,
          })}
        </SizableText>
      </YStack>,
    );
  }
  // The vault's own form takes the window (the effect above); the loading
  // form below holds its place until then
  const waitsOnVaultForm = Boolean(missingVault && onOfferMissing);
  if (needsFirstChoice && !waitsOnVaultForm) {
    // The offer asked for is gone: the form's frame, its button waiting on
    // a card (no other offer is taken in its place)
    const prompt = (
      <EarnOfferFormSkeleton
        confirmText={intl.formatMessage({
          id: ETranslations.defi_select_protocol,
        })}
      />
    );
    return isRoutesBeside ? (
      <EarnOffersBesideLayout header={pickRow} form={prompt} column={routes} />
    ) : (
      withPick(
        <YStack>
          {prompt}
          {routes}
        </YStack>,
      )
    );
  }
  if (!selected) {
    if (isRoutesBeside) {
      return (
        <EarnOffersBesideLayout
          header={pickRow}
          form={<EarnOfferFormSkeleton />}
          facts={<EarnPositionSkeleton />}
          column={<EarnOfferCardsSkeleton />}
        />
      );
    }
    return withPick(
      <ManageSectionShell
        type={EManagePositionType.Staking}
        fallbackTokenImageUri={selectedLogo}
        isPendleProvider={false}
        hasProtocolSwitch
        isInModalContext
        depositOnly
        hasPayWith
        liftsHeaderControls
        onHeaderRightChange={onHeaderRightChange}
      />,
    );
  }
  const form = accountWarning ? (
    <SwitchDepositAccount
      symbol={selectedSymbol}
      logoURI={
        (selected.kind === 'lending'
          ? selected.offer.logoURI
          : selected.catalogOffer?.token?.logoURI) || selectedLogo
      }
      networkLogoURI={getOfferNetwork(selected).logoURI}
      onOpenAssetSelect={desktopCatalog ? onOpenAssetSelect : undefined}
      offerSwitch={offerSwitch}
    />
  ) : (
    <EarnGuideFooterSlotContext.Provider value={guideWindow.footerSlot}>
      <EarnFormRunningContext.Provider value={beginRunning}>
        <EarnOutcomeCarryContext.Provider value={outcomeCarry}>
          <EarnAmountBoxCarryContext.Provider value={amountBoxCarry}>
            <EarnServerOrderDepositContext.Provider
              value={offersServerOrderDepositHost}
            >
              <OfferDepositForm
                // Another network's offer, strategy mode, or currency reset starts the form over cleanly
                key={`${getOfferNetworkId(selected)}|${getOfferFormKind(
                  selected,
                  selectedSymbol,
                )}|${selected.strategyKind ?? ''}|${amountResetEpoch}`}
                offer={selected}
                catalogEnabled={desktopCatalog || isRunning}
                symbol={selectedSymbol}
                networkId={getOfferNetworkId(selected) || networkId}
                logoURI={selectedLogo}
                logoOf={logoOf}
                initialAmount={startAmount}
                payWith={payWithWithStrategy}
                offerSwitch={offerSwitch}
                onAmountChange={handleAmountChange}
                onHeaderRightChange={onHeaderRightChange}
                onDeposited={handleDeposited}
                footerActionOverride={
                  unavailableAction ??
                  guideWindow.footerAction ??
                  footerActionOverride
                }
                utm={utm}
              />
            </EarnServerOrderDepositContext.Provider>
          </EarnAmountBoxCarryContext.Provider>
        </EarnOutcomeCarryContext.Provider>
      </EarnFormRunningContext.Provider>
    </EarnGuideFooterSlotContext.Provider>
  );
  const facts =
    isRoutesBeside || isPhoneSheet
      ? renderFacts(selected, true, true)
      : undefined;
  return (
    <EarnFormCompactContext.Provider value>
      <EarnFormOffersInlineContext.Provider
        value={isPhoneSheet || (!isRoutesBeside && listsRoutes)}
      >
        {platformEnv.isNative ? (
          withPick(
            isPhoneSheet ? (
              <EarnSheetPhoneLayout form={form} strip={facts} />
            ) : (
              form
            ),
          )
        ) : (
          <EarnOffersBesideLayout
            header={pickRow}
            form={form}
            facts={facts}
            column={routes}
            beside={isRoutesBeside && !isPhoneSheet}
            phone={isPhoneSheet}
          />
        )}
      </EarnFormOffersInlineContext.Provider>
    </EarnFormCompactContext.Provider>
  );
}

type IEarnOffersDepositProps = Omit<
  ComponentProps<typeof EarnOffersDepositContent>,
  'onScopedPayKeyChange' | 'isScopedDraftCurrent' | 'getScopedAmountPayAsset'
>;

export function EarnOffersDeposit(props: IEarnOffersDepositProps) {
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const { activeAccount } = useActiveAccount({ num: 0 });
  const accountId = selectedAccount.othersWalletAccountId;
  const isExternal = isEarnOwnerGuardedAccount(accountId);
  const owner = useVerifiedExternalWalletOwner(
    isExternal ? accountId : undefined,
  );
  const selector = useEarnSelectorRevision();
  const currentIdentity =
    isExternal && accountId
      ? getEarnDraftExternalIdentity(activeAccount.dbAccount, accountId)
      : undefined;
  const initialIdentity = useRef(currentIdentity);
  const initialSelection = useRef(selector.captured.selectionKey);
  const drafts = useRef(new Map<string, IEarnOfferDraft>());
  const seeded = useRef(false);
  const ready = isExternal
    ? Boolean(owner.isReady && owner.ownerToken && owner.isCurrent())
    : !selectedAccount.indexedAccountId ||
      selectedAccount.indexedAccountId === activeAccount.indexedAccount?.id;
  const ownerKey = isExternal
    ? JSON.stringify([accountId, owner.ownerToken])
    : selector.captured.selectionKey;
  const canUseInitial = isExternal
    ? Boolean(
        props.draftOwner
          ? props.draftOwner.accountId === accountId &&
              props.draftOwner.ownerToken === owner.ownerToken
          : initialIdentity.current &&
              initialIdentity.current === currentIdentity,
      )
    : !props.draftOwner && initialSelection.current === ownerKey;
  const initialDraft = useMemo<IEarnOfferDraft | undefined>(
    () =>
      canUseInitial
        ? {
            amount: props.amount,
            amountPayCurrency: props.startAmountPayCurrency,
            amountPayKey: props.startAmountPayKey ?? props.startPayKey,
            payKey: props.startPayKey,
            strategyPickedPayKey: props.startStrategyPickedPayKey,
          }
        : undefined,
    [
      canUseInitial,
      props.amount,
      props.startAmountPayCurrency,
      props.startAmountPayKey,
      props.startPayKey,
      props.startStrategyPickedPayKey,
    ],
  );
  const draft =
    drafts.current.get(ownerKey) ??
    (!seeded.current ? initialDraft : undefined);
  useLayoutEffect(() => {
    if (!ready || !ownerKey || drafts.current.has(ownerKey)) return;
    drafts.current.set(ownerKey, !seeded.current ? (initialDraft ?? {}) : {});
    if (initialDraft) seeded.current = true;
  }, [ready, ownerKey, initialDraft]);

  const columns = useIsEarnWindowColumns();
  const isScopedDraftCurrent = isExternal
    ? () => ready && owner.isCurrent() && selector.isCurrent()
    : selector.isSelectionCurrent;
  const updateDraft = (change: IEarnOfferDraft) => {
    if (!isScopedDraftCurrent()) return;
    const previous = drafts.current.get(ownerKey) ?? draft ?? {};
    const next = { ...previous, ...change };
    if (!next.amount || next.amountPayKey || next.payKey) {
      next.amountPayAsset = undefined;
    }
    drafts.current.set(ownerKey, next);
  };
  const form = (
    <EarnOffersDepositContent
      {...props}
      key={ownerKey}
      amount={draft?.amount}
      hasInitialAmountProp={
        Boolean(props.amount) &&
        (!draft?.amountPayCurrency ||
          draft.amountPayCurrency.toUpperCase() === props.symbol.toUpperCase())
      }
      startPayKey={draft?.payKey}
      startStrategyPickedPayKey={draft?.strategyPickedPayKey}
      startAmountPayCurrency={draft?.amountPayCurrency}
      startAmountPayKey={draft?.amountPayKey}
      isScopedDraftCurrent={isScopedDraftCurrent}
      getScopedAmountPayAsset={() =>
        drafts.current.get(ownerKey)?.amountPayAsset
      }
      onScopedAmountChange={updateDraft}
      onScopedPayKeyChange={(value, strategyPickedValue) =>
        updateDraft({
          payKey: value,
          strategyPickedPayKey: strategyPickedValue,
        })
      }
    />
  );
  if (ready) return form;
  // The owner check failed: say so, with Retry, rather than turn for ever
  if (owner.hasError)
    return (
      <YStack px="$5">
        <EarnAccountMarketsError
          testID="earn-deposit-owner-retry"
          onRetry={async () => {
            await owner.retry();
          }}
        />
      </YStack>
    );
  return props.routesBeside && columns ? (
    <EarnWindowPlaceholder />
  ) : (
    <Spinner />
  );
}
