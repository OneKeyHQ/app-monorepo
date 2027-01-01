import type { ReactNode } from 'react';
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import BigNumber from 'bignumber.js';
import { isEmpty } from 'lodash';
import { useIntl } from 'react-intl';

import {
  Page,
  SizableText,
  Skeleton,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useAccountSelectorTrigger } from '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorTrigger';
import { Token } from '@onekeyhq/kit/src/components/Token';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { BorrowNavigation } from '@onekeyhq/kit/src/views/Borrow/borrowUtils';
import { BorrowInfoSectionSkeleton } from '@onekeyhq/kit/src/views/Borrow/components/ManagePosition/modules/InfoDisplaySection/BorrowInfoSectionSkeleton';
import { EarnAccountMarketsError } from '@onekeyhq/kit/src/views/Earn/components/desktopHome/EarnAccountMarketsError';
import { useEarnDesktopHomeCopy } from '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopHomeCopy';
import { isEarnOwnerGuardedAccount } from '@onekeyhq/kit/src/views/Earn/hooks/earnOwnerGuard';
import { isEarnWideDesktopDesign } from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';
import { useVerifiedExternalWalletOwner } from '@onekeyhq/kit/src/views/Earn/hooks/useVerifiedExternalWalletOwner';
import { getBorrowDoneInfo } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnBorrowDone';
import type { IBorrowDoneInfo } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnBorrowDone';
import {
  EarnActionSkeleton,
  EarnSummarySkeleton,
} from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/EarnWindowSkeleton';
import { getEarnProtocol } from '@onekeyhq/kit/src/views/Earn/protocols';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { ISupportedSymbol } from '@onekeyhq/shared/types/earn';
import type {
  IEarnUtmParams,
  IStakeProtocolListItem,
} from '@onekeyhq/shared/types/staking';

import { EarnColumnActions } from '../../../components/EarnColumnActions';
import {
  EarnFormActionPlacementContext,
  EarnFormFooter,
  useIsEarnActionInline,
} from '../../../components/EarnFormFooter';
import { EarnAlert } from '../../../components/ProtocolDetails/EarnAlert';
import { NetworkUnsupportedWarning } from '../../../components/ProtocolDetails/NetworkUnsupportedWarning';
import { NoAddressWarning } from '../../../components/ProtocolDetails/NoAddressWarning';
import {
  EarnAmountBoxCarryContext,
  StakingAmountInput,
} from '../../../components/StakingAmountInput';
import { StakingAmountResultLine } from '../../../components/StakingAmountResultLine';
import {
  EarnFormRow,
  EarnFormSummary,
} from '../../../components/UniversalStake/EarnFormSummary';
import { EManagePositionType, useManagePage } from '../hooks/useManagePage';
import { shouldBlockManagePageAction } from '../hooks/useManagePage.utils';

import { AdaManageContent } from './AdaManageContent';
import { LOADING_HEADER_CONTROLS } from './HeaderRight';
import { ManagePageV2Content } from './ManagePageV2Content';
import { NormalManageContent } from './NormalManageContent';
import { USDEManageContent } from './USDEManageContent';

import type { IHeaderRightViewProps } from './HeaderRight';
import type { IWithdrawSuccessInfo } from './WithdrawSection';
import type { IWithdrawnInfo } from '../useWithdrawContinuation';

export type IManagePositionSelectedProtocol = {
  networkId: string;
  provider: string;
  vault?: string;
};

export type IManagePositionProtocolSwitchConfig = {
  currentProtocol?: IStakeProtocolListItem;
  isLoading?: boolean;
  protocols: IStakeProtocolListItem[];
  selectedProtocol: IManagePositionSelectedProtocol;
  indexedAccountId?: string;
  onProtocolSelect: (protocol: IStakeProtocolListItem) => void | Promise<void>;
};

export type IManagePositionPayWith = {
  preferDepositToken?: boolean;
  selectedKey?: string;
  preferSymbol?: string;
  initialAmountPayAsset?: string;
  initialAmountPaySymbol?: string;
  onSelectedKeyChange?: (key: string) => void;
  onHandoffAmount?: (handoff: {
    amount: string;
    symbol: string;
    payKey?: string;
  }) => void;
  onDefaultPayResolverChange?: (
    resolver?: ((params: {
      depositSymbol: string;
      depositNetworkId: string;
      preferSymbol?: string;
      depositToken?: {
        address?: string;
        isNative?: boolean;
        decimals?: number;
        balanceMultiplier?: string;
      };
      swapOutputToken?: {
        address?: string;
        isNative?: boolean;
        decimals?: number;
        balanceMultiplier?: string;
      };
      zapInputs?: Array<{ address?: string; isNative?: boolean }>;
      supportsSwapFunding?: boolean;
      supportsStandaloneSwap?: boolean;
      acrossNetworks?: boolean;
    }) => string | undefined) & {
      isAuthoritative?: boolean;
      walletFingerprint?: string;
    },
    depositToken?: {
      address?: string;
      isNative?: boolean;
      decimals?: number;
    },
  ) => void;
  onTokenChange?: (token?: {
    symbol: string;
    networkId?: string;
    address?: string;
    isNative?: boolean;
    isPicked: boolean;
    directPayInputs?: Array<{ address?: string; isNative?: boolean }>;
    resolveDefaultPaySymbol?: ((params: {
      depositSymbol: string;
      depositNetworkId: string;
      preferSymbol?: string;
      depositToken?: {
        address?: string;
        isNative?: boolean;
        decimals?: number;
        balanceMultiplier?: string;
      };
      swapOutputToken?: {
        address?: string;
        isNative?: boolean;
        decimals?: number;
        balanceMultiplier?: string;
      };
      zapInputs?: Array<{ address?: string; isNative?: boolean }>;
      supportsSwapFunding?: boolean;
      supportsStandaloneSwap?: boolean;
      acrossNetworks?: boolean;
    }) => string | undefined) & {
      isAuthoritative?: boolean;
      walletFingerprint?: string;
      filterMask?: number;
    };
  }) => void;
  acrossNetworks?: boolean;
};

export type IManagePositionFooterAction = {
  text: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  isPressOnly?: boolean;
  isSwitchWait?: boolean;
  allowStatusQuery?: boolean;
  isCatalogOfferUnavailable?: boolean;
};

export interface IManagePositionContentProps {
  catalogProtocol?: IStakeProtocolListItem;
  // Essential params
  networkId: string;
  symbol: string;
  provider: string;
  vault?: string;
  accountId: string;
  indexedAccountId?: string;
  isInModalContext?: boolean;

  // Type of manage position (Staking or Borrow)
  type?: EManagePositionType;

  // Borrow-specific params
  reserveAddress?: string;
  marketAddress?: string;
  // Optional configurations
  defaultTab?: 'deposit' | 'withdraw';
  onTabChange?: (tab: 'deposit' | 'withdraw') => void;
  showApyDetail?: boolean;
  fallbackTokenImageUri?: string;
  providerDisplayName?: string;
  providerLogoUri?: string;
  stakeProtocolSwitchConfig?: IManagePositionProtocolSwitchConfig;
  suppressPlatformBonus?: boolean;
  depositOnly?: boolean;
  withdrawOnly?: boolean;
  isEarnLending?: boolean;
  payWith?: IManagePositionPayWith;
  initialAmount?: string;
  offerSwitch?: ReactNode;
  onAmountChange?: (amount: string) => void;
  onHeaderRightChange?: (view: IHeaderRightViewProps | null) => void;
  hidesTabLine?: boolean;
  onWithdrawn?: (info: IWithdrawnInfo) => void;
  onDeposited?: (amount?: string, info?: IWithdrawSuccessInfo) => void;
  // A loan's Repay or Withdraw collateral ends on its done view instead of
  // closing the modal
  onBorrowDone?: (info: IBorrowDoneInfo) => void;
  footerActionOverride?: IManagePositionFooterAction;

  // Optional callbacks
  onCreateAddress?: () => Promise<void>;
  onStakeWithdrawSuccess?: () => void;
  // Campaign attribution for the stake / withdraw request (Unitas reports by
  // campaign); undefined unless the page was opened from a campaign link.
  utm?: IEarnUtmParams;
}

const SHELL_AMOUNT_INPUT_PROPS = { placeholder: '0' };
const SHELL_TOKEN_LOADING = { loading: true };
const ignorePress = () => undefined;

// Loading shell for the manage panel. Instead of masking the whole panel with
// gray blocks, render the fixed chrome — the type switcher when applicable and
// the amount input frame — immediately, and reserve skeletons
// only for the values that depend on the (slow) getManagePage response. This
// keeps the layout stable (no jump when data lands) and makes the wait feel
// smoother.
export const ManageSectionShell = ({
  type,
  defaultTab,
  fallbackTokenImageUri,
  isPendleProvider,
  hasProtocolSwitch,
  isInModalContext,
  depositOnly,
  withdrawOnly,
  hasPayWith,
  offerSwitch,
  liftsHeaderControls,
  onHeaderRightChange,
  hidesTabLine,
  rewardTokens,
  initialAmount,
  showApyDetail,
}: {
  type: EManagePositionType;
  // The amount the form will open with: the Earn window's own, typed in
  // the last protocol's form
  initialAmount?: string;
  showApyDetail?: boolean;
  // The tokens the offer's rewards come in, as last read: the result holds a
  // line for each, as the form will
  rewardTokens?: string[];
  defaultTab?: 'deposit' | 'withdraw';
  // The deposit form with Pay with: its box's title and the result's rows
  hasPayWith?: boolean;
  offerSwitch?: ReactNode;
  // A one-side modal has its controls in its header and no tab line
  liftsHeaderControls?: boolean;
  // Where the lifted controls go: while loading, the clock in its place
  onHeaderRightChange?: (view: IHeaderRightViewProps | null) => void;
  // The caller draws the tab line, as the loaded form leaves it to it
  hidesTabLine?: boolean;
  depositOnly?: boolean;
  withdrawOnly?: boolean;
  fallbackTokenImageUri?: string;
  isPendleProvider: boolean;
  // Trending entry (with a protocol switcher) renders a different card stack
  // than the details entry, so the skeleton mirrors whichever will land.
  hasProtocolSwitch?: boolean;
  // In the modal the action button lives in the footer (the form's full
  // width), so the shell must not render one under the form there.
  isInModalContext?: boolean;
}) => {
  const intl = useIntl();
  const copy = useEarnDesktopHomeCopy();
  const isActionInline = useIsEarnActionInline(Boolean(isInModalContext));
  // The loaded form's controls replace these: its unmount runs first
  useEffect(() => {
    if (!liftsHeaderControls || !onHeaderRightChange) return undefined;
    onHeaderRightChange(LOADING_HEADER_CONTROLS);
    return () => onHeaderRightChange(null);
  }, [liftsHeaderControls, onHeaderRightChange]);
  const { primaryLabel, secondaryLabel } = useMemo(() => {
    if (
      [EManagePositionType.Borrow, EManagePositionType.Repay].includes(type)
    ) {
      return {
        primaryLabel: intl.formatMessage({ id: ETranslations.global_borrow }),
        secondaryLabel: intl.formatMessage({ id: ETranslations.defi_repay }),
      };
    }
    if (
      [EManagePositionType.Supply, EManagePositionType.Withdraw].includes(type)
    ) {
      return {
        primaryLabel: intl.formatMessage({ id: ETranslations.defi_supply }),
        secondaryLabel: intl.formatMessage({
          id: ETranslations.global_withdraw,
        }),
      };
    }
    return {
      primaryLabel: intl.formatMessage({ id: ETranslations.earn_deposit }),
      secondaryLabel: intl.formatMessage({ id: ETranslations.global_withdraw }),
    };
  }, [intl, type]);

  const activeIndex = defaultTab === 'withdraw' || withdrawOnly ? 1 : 0;
  let tabLabels = [primaryLabel, secondaryLabel];
  if (depositOnly) {
    tabLabels = [primaryLabel];
  } else if (withdrawOnly) {
    tabLabels = [secondaryLabel];
  }
  let activeLabel = activeIndex === 1 ? secondaryLabel : primaryLabel;
  if (isPendleProvider) {
    activeLabel = intl.formatMessage({ id: ETranslations.content__amount });
  }
  // The Earn deposit form (with Pay with) uses the deposit token's label.
  const isEarnDepositForm =
    hasPayWith && activeIndex === 0 && !isPendleProvider;
  // Pendle's buy with Pay with, as it lands: the line under the box, what
  // you get at maturity, its rows and "Details", and its button
  const isPendleDepositForm =
    hasPayWith && activeIndex === 0 && isPendleProvider;
  // The deposit's own word, as the form says it on the deposit's token: the
  // token it lands on (12-10)
  const boxTitle =
    isEarnDepositForm || isPendleDepositForm
      ? intl.formatMessage({ id: ETranslations.earn_deposit })
      : activeLabel;
  // A deposit's form says "Deposit" before an amount, approving first or not
  let confirmLabel = activeLabel;
  if (isPendleDepositForm) {
    confirmLabel = intl.formatMessage({ id: ETranslations.global_buy });
  } else if (isEarnDepositForm) {
    // The Earn window's own word, a lending offer's too: "Supply" stood in
    // on the button for the moment its form loaded (QA 054)
    confirmLabel = boxTitle;
  }
  // The box as the last protocol's form left it (the Earn window): it stays
  // while this one loads. Its token and balance wait only when this form
  // pays with another token (QA 054)
  const boxCarry = useContext(EarnAmountBoxCarryContext);
  const carriedBox = isEarnDepositForm ? boxCarry?.box.current : undefined;
  const keepsToken = Boolean(carriedBox && boxCarry?.keepsToken);
  if (keepsToken && boxCarry?.payRoute === 'bridge' && copy.bridgeAnd) {
    confirmLabel = copy.bridgeAnd(confirmLabel);
  } else if (keepsToken && boxCarry?.payRoute === 'swap' && copy.swapAnd) {
    confirmLabel = copy.swapAnd(confirmLabel);
  }
  const borrowAction = useMemo(() => {
    if (
      [EManagePositionType.Supply, EManagePositionType.Withdraw].includes(type)
    ) {
      return activeIndex === 1 ? 'withdraw' : 'supply';
    }
    if (
      [EManagePositionType.Borrow, EManagePositionType.Repay].includes(type)
    ) {
      return activeIndex === 1 ? 'repay' : 'borrow';
    }
    return undefined;
  }, [activeIndex, type]);

  const showsTabLine =
    !hidesTabLine &&
    !(isInModalContext && liftsHeaderControls && tabLabels.length === 1);
  const isWideColumnDeposit =
    typeof useContext(EarnFormActionPlacementContext) === 'number' &&
    depositOnly;
  const hasPositiveInitialAmount = Boolean(
    initialAmount && new BigNumber(initialAmount).gt(0),
  );
  // OK-70844: switching protocols with no positive amount entered keeps the
  // quote area quiet and renders a disabled CTA instead of loading skeletons.
  const isZeroAmountOfferSwitch = Boolean(
    isWideColumnDeposit &&
    (isEarnDepositForm || isPendleDepositForm) &&
    (boxCarry?.box.current || boxCarry?.hasSwitchedOffer) &&
    !hasPositiveInitialAmount,
  );
  const columnPending = isWideColumnDeposit && !isZeroAmountOfferSwitch;
  const showsDepositSummary =
    isEarnDepositForm && (hasPositiveInitialAmount || Boolean(borrowAction));
  const shellAction = columnPending ? (
    <EarnColumnActions>
      <EarnActionSkeleton />
    </EarnColumnActions>
  ) : (
    <EarnFormFooter
      isInModalContext={Boolean(isInModalContext)}
      confirmText={confirmLabel}
      confirmButtonProps={{
        testID: 'earn-manage-shell-confirm',
        disabled: true,
      }}
    />
  );

  // The loaded layout has gap $1.5 between the type switcher and the content;
  // reproduce it here so the tab-to-input spacing does not jump on load.
  return (
    <YStack gap={isInModalContext ? undefined : '$1.5'}>
      {showsTabLine ? (
        <XStack px="$5">
          {tabLabels.map((label, index) => {
            // A lone tab is the one in use
            const isFocused = tabLabels.length === 1 || index === activeIndex;
            let tabBackground: '$bg' | '$bgActive' | 'transparent' = '$bg';
            if (isPendleProvider) {
              tabBackground = 'transparent';
            } else if (isFocused) {
              tabBackground = '$bgActive';
            }
            return (
              <XStack
                key={label}
                px="$2"
                py="$1.5"
                mr="$1"
                bg={tabBackground}
                borderRadius="$2"
                borderCurve="continuous"
              >
                {isPendleProvider ? (
                  <Skeleton.HeadingMd
                    w={index === 0 ? '$8' : '$12'}
                    borderRadius="$2"
                  />
                ) : (
                  <SizableText
                    size="$headingMd"
                    color={isFocused ? '$text' : '$textSubdued'}
                    letterSpacing={-0.15}
                  >
                    {label}
                  </SizableText>
                )}
              </XStack>
            );
          })}
        </XStack>
      ) : null}

      {/* Form body — mirrors StakingFormWrapper (px $5 / py $2.5 / gap $4) so
          the layout is identical when real data lands. */}
      <YStack px="$5" py="$2.5" gap="$4">
        {/* Amount input frame — fixed chrome, only the value pends. Dimensions
            mirror StakingAmountInput/AmountInput so nothing shifts on load. */}
        <YStack>
          {carriedBox ? (
            <StakingAmountInput
              title={keepsToken ? carriedBox.title : boxTitle}
              disabled
              holdsLook
              value={initialAmount ?? ''}
              onSelectPercentageStage={ignorePress}
              inputProps={SHELL_AMOUNT_INPUT_PROPS}
              tokenSelectorTriggerProps={
                keepsToken
                  ? {
                      selectedTokenImageUri: carriedBox.tokenImageUri,
                      selectedTokenSymbol: carriedBox.tokenSymbol,
                      selectedNetworkImageUri: carriedBox.networkImageUri,
                      disabled: true,
                      showDisabledChevron: carriedBox.hasTokenPicker,
                      onPress: carriedBox.hasTokenPicker
                        ? ignorePress
                        : undefined,
                    }
                  : SHELL_TOKEN_LOADING
              }
              balanceProps={{
                value: keepsToken ? carriedBox.balance : undefined,
                loading: !keepsToken || carriedBox.balance === undefined,
              }}
              valueProps={{
                value: keepsToken ? carriedBox.fiatValue : undefined,
                currency: carriedBox.currency,
                loading: !keepsToken,
              }}
              enableMaxAmount
            />
          ) : (
            <YStack borderRadius="$3" bg="$bgSubdued" px="$3.5" py="$2.5">
              <SizableText size="$bodyMd" color="$textSubdued">
                {boxTitle}
              </SizableText>
              {/* The rows where the loaded box has them: the amount 6 under
                the title, the line under it 10 lower */}
              <XStack mt="$1.5" h="$11" ai="center" jc="space-between">
                <Skeleton h="$6" w="$24" borderRadius="$2" />
                <XStack ai="center" m="$1.5" mb="$0" p="$2" gap="$2">
                  {/* Pendle resolves the actual pair after this shell renders, so
                  its route image is not authoritative during loading. Keep the
                  icon as a skeleton until token metadata arrives; this also
                  matches AmountInput's $7 token trigger size (OK-63661). */}
                  {fallbackTokenImageUri && !isPendleProvider ? (
                    <Token
                      size="sm"
                      w="$7"
                      h="$7"
                      tokenImageUri={fallbackTokenImageUri}
                    />
                  ) : (
                    <Skeleton w="$7" h="$7" radius="round" />
                  )}
                  {/* The symbol is the one real string this frame used to draw, and
                  a vault symbol can be as long as "Morpho-cbBTC-USDC-wrapper" —
                  a full-width name sitting among skeleton bars reads worse than
                  no name at all, and the page title already carries it. Skeleton
                  it like everything else and let the real symbol land with the
                  rest of the data. */}
                  <Skeleton h="$6" w="$20" borderRadius="$2" />
                </XStack>
              </XStack>
              <XStack mt="$2.5" jc="space-between" ai="center">
                <Skeleton h="$3" w="$16" borderRadius="$2" />
                <Skeleton h="$3" w="$20" borderRadius="$2" />
              </XStack>
            </YStack>
          )}
          {isPendleDepositForm ? (
            <YStack pt="$2">
              <StakingAmountResultLine
                label={intl.formatMessage({
                  id: ETranslations.swap_review_you_receive,
                })}
                value="–"
                isPlaceholder
              />
            </YStack>
          ) : null}
        </YStack>

        {/* The caller's own selector stands where the protocol switcher
            card goes */}
        {offerSwitch}
        {!offerSwitch && hasProtocolSwitch ? (
          // Protocol switcher card — filled, mirrors ProtocolSwitchTriggerRow
          <XStack
            ai="center"
            jc="space-between"
            gap="$3"
            px="$3"
            py="$2"
            bg="$bgSubdued"
            borderRadius="$3"
          >
            <XStack flex={1} minWidth={0} gap="$3" ai="center">
              <Skeleton w="$9" h="$9" borderRadius="$full" />
              {/* Mirrors ProtocolSwitchTriggerRow text column: bodyLgMedium
                  title + bodyMd subtitle with gap $0.5 (46px total). */}
              <YStack flex={1} minWidth={0} gap="$0.5">
                <Skeleton.BodyLg w={80} />
                <Skeleton.BodyMd w={140} />
              </YStack>
            </XStack>
            <XStack ai="center" gap="$1" flexShrink={0}>
              <Skeleton h="$5" w={72} borderRadius="$2" />
              <Skeleton w="$5" h="$5" borderRadius="$1" />
            </XStack>
          </XStack>
        ) : null}

        {columnPending ? <EarnSummarySkeleton /> : null}
        {!columnPending && !isZeroAmountOfferSwitch && showsDepositSummary ? (
          <EarnFormSummary
            outcome={{
              label: copy.estAnnualRewards,
              values: [],
              isEarning: true,
              tokens: rewardTokens,
            }}
            rows={
              borrowAction
                ? [
                    <EarnFormRow
                      key="my-supply"
                      label={intl.formatMessage({
                        id: ETranslations.defi_my_supply,
                      })}
                    />,
                    <EarnFormRow
                      key="collateral"
                      label={intl.formatMessage({
                        id: ETranslations.defi_use_as_collateral,
                      })}
                    />,
                  ]
                : [
                    <EarnFormRow
                      key="receive"
                      label={intl.formatMessage({
                        id: ETranslations.earn_est_receive,
                      })}
                    />,
                  ]
            }
          />
        ) : null}
        {!columnPending && !isZeroAmountOfferSwitch && isPendleDepositForm ? (
          <EarnFormSummary
            outcome={{
              label: copy.atMaturityYouGet,
              values: [],
              isEarning: true,
              hasNoteLine: true,
            }}
            rows={copy.pendleRowTitles.map((title) => (
              <EarnFormRow key={title} label={title} />
            ))}
            detailsPlaceholder
          />
        ) : null}
        {!hasProtocolSwitch && borrowAction && !isEarnDepositForm ? (
          <BorrowInfoSectionSkeleton
            action={borrowAction}
            amountValue={initialAmount ?? ''}
            showApyDetail={showApyDetail}
          />
        ) : null}

        {/* The loading form's button where the loaded form's will be: under
            the form on a page and in a wide window, else the modal's footer */}
        {isActionInline ? shellAction : null}
      </YStack>
      {isActionInline ? null : shellAction}
    </YStack>
  );
};

// USDe and ADA eventually render SpecialManageContent rather than the tabbed
// manage form. Keep their loading shell on that same holdings layout so the
// first data response does not replace an unrelated tab bar and form.
const SpecialManageSectionShell = ({
  fallbackTokenImageUri,
  symbol,
  isInModalContext,
}: {
  fallbackTokenImageUri?: string;
  symbol?: string;
  isInModalContext?: boolean;
}) => {
  const intl = useIntl();

  return (
    <>
      <YStack px="$5" gap="$5">
        <XStack
          jc="space-between"
          ai="center"
          mt={isInModalContext ? '$1' : undefined}
        >
          <SizableText size="$headingMd" color="$text">
            {intl.formatMessage({ id: ETranslations.earn_holdings })}
          </SizableText>
          <Skeleton w="$5" h="$5" borderRadius="$1" />
        </XStack>

        <XStack jc="space-between" ai="center">
          <YStack flex={1} gap="$1">
            <Skeleton h="$9" w="$32" borderRadius="$2" />
            <Skeleton h="$5" w="$24" borderRadius="$2" />
          </YStack>
          {fallbackTokenImageUri ? (
            <Token
              size="lg"
              tokenImageUri={fallbackTokenImageUri}
              symbol={symbol}
              w="$10"
              h="$10"
            />
          ) : (
            <Skeleton w="$10" h="$10" radius="round" />
          )}
        </XStack>

        {!isInModalContext ? (
          <XStack gap="$2.5">
            <YStack flex={1}>
              <Skeleton h="$12" w="100%" borderRadius="$3" />
            </YStack>
            <YStack flex={1}>
              <Skeleton h="$12" w="100%" borderRadius="$3" />
            </YStack>
          </XStack>
        ) : null}
      </YStack>

      {isInModalContext ? (
        <Page.Footer>
          <XStack p="$5" gap="$2.5" bg="$bgApp">
            <YStack flex={1}>
              <Skeleton h="$12" w="100%" borderRadius="$3" />
            </YStack>
            <YStack flex={1}>
              <Skeleton h="$12" w="100%" borderRadius="$3" />
            </YStack>
          </XStack>
        </Page.Footer>
      ) : null}
    </>
  );
};

export function ManagePositionContent({
  catalogProtocol,
  networkId,
  symbol,
  provider,
  vault,
  accountId,
  indexedAccountId,
  type = EManagePositionType.Staking,
  reserveAddress,
  marketAddress,
  defaultTab,
  onTabChange,
  showApyDetail = false,
  fallbackTokenImageUri,
  providerDisplayName,
  providerLogoUri,
  stakeProtocolSwitchConfig,
  suppressPlatformBonus,
  depositOnly,
  withdrawOnly,
  isEarnLending,
  payWith,
  initialAmount,
  offerSwitch,
  onAmountChange,
  onHeaderRightChange,
  hidesTabLine,
  onCreateAddress,
  onStakeWithdrawSuccess,
  onWithdrawn,
  onDeposited,
  onBorrowDone,
  footerActionOverride,
  utm,
  isInModalContext = false,
}: IManagePositionContentProps) {
  const intl = useIntl();
  const appNavigation = useAppNavigation();
  const { showAccountSelector } = useAccountSelectorTrigger({
    num: 0,
    showConnectWalletModalInDappMode: true,
    // Over the Earn window it opens from, as over a page
    dimWindowUnder: true,
  });

  const isExternalOwner = isEarnOwnerGuardedAccount(accountId);
  const externalOwner = useVerifiedExternalWalletOwner(
    isExternalOwner ? accountId : undefined,
  );

  const {
    tokenInfo,
    earnAccount,
    protocolInfo,
    managePageData,
    depositDisabled,
    depositNeedsHolding,
    withdrawDisabled,
    withdrawApprovalUnavailable,
    alerts,
    alertsHolding,
    alertsStake,
    alertsWithdraw,
    ongoingValidator,
    run: refreshManageData,
    isLoading,
    isStaleData,
    ownerError,
    loadFailed,
    retryOwner,
  } = useManagePage({
    depositOnly,
    catalogProtocol: depositOnly ? catalogProtocol : undefined,
    accountId,
    networkId,
    indexedAccountId,
    symbol: symbol as ISupportedSymbol,
    provider,
    vault,
    type,
    reserveAddress,
    marketAddress,
    revalidateOnFocus: !isInModalContext,
    externalOwner: isExternalOwner ? externalOwner : undefined,
  });
  // Pay with pays with another token and says itself what is short: none of
  // the deposit token held closes nothing there
  const isDepositDisabled =
    depositDisabled && !(Boolean(payWith) && depositNeedsHolding);

  const resolvedProtocolInfo = useMemo(() => {
    if (!protocolInfo) {
      return undefined;
    }
    if (!providerDisplayName && !providerLogoUri) {
      return protocolInfo;
    }
    const providerDetailName =
      providerDisplayName || protocolInfo.providerDetail?.name;
    const providerDetailLogoURI =
      protocolInfo.providerDetail?.logoURI || providerLogoUri || '';
    if (
      providerDetailName === protocolInfo.providerDetail?.name &&
      providerDetailLogoURI === protocolInfo.providerDetail?.logoURI
    ) {
      return protocolInfo;
    }
    return {
      ...protocolInfo,
      providerDetail: {
        ...protocolInfo.providerDetail,
        name: providerDetailName,
        logoURI: providerDetailLogoURI,
      },
    };
  }, [protocolInfo, providerDisplayName, providerLogoUri]);

  // Handle create address
  const handleCreateAddress = useCallback(async () => {
    if (onCreateAddress) {
      await onCreateAddress();
    }
    await refreshManageData();
  }, [onCreateAddress, refreshManageData]);

  const networkSupportCheckTarget = useMemo(
    () => ({
      accountId: accountId || earnAccount?.accountId || '',
      walletId: earnAccount?.walletId || '',
      accountImpl: earnAccount?.account?.impl,
    }),
    [
      accountId,
      earnAccount?.account?.impl,
      earnAccount?.accountId,
      earnAccount?.walletId,
    ],
  );

  // Check if Bitcoin Only firmware is trying to access non-BTC network
  const { result: accountNetworkNotSupported } = usePromiseResult(
    async () => {
      if (
        !networkSupportCheckTarget.accountId &&
        !networkSupportCheckTarget.walletId
      ) {
        return undefined;
      }
      return backgroundApiProxy.serviceAccount.checkAccountNetworkNotSupported({
        accountId: networkSupportCheckTarget.accountId || undefined,
        walletId: networkSupportCheckTarget.walletId || undefined,
        accountImpl: networkSupportCheckTarget.accountImpl,
        activeNetworkId: networkId,
      });
    },
    [
      networkId,
      networkSupportCheckTarget.accountId,
      networkSupportCheckTarget.accountImpl,
      networkSupportCheckTarget.walletId,
    ],
    { initResult: undefined, undefinedResultIfError: true },
  );

  const noAddressOrAccount = useMemo(
    () => (!accountId && !indexedAccountId) || !earnAccount?.accountAddress,
    [accountId, indexedAccountId, earnAccount?.accountAddress],
  );

  const noConnectedWallet = useMemo(
    () => !accountId && !indexedAccountId,
    [accountId, indexedAccountId],
  );

  const noConnectedWalletFooterAction = useMemo<
    IManagePositionFooterAction | undefined
  >(() => {
    if (!noConnectedWallet) {
      return undefined;
    }
    return {
      text: intl.formatMessage({ id: ETranslations.global_connect_wallet }),
      onPress: showAccountSelector,
    };
  }, [intl, noConnectedWallet, showAccountSelector]);

  // Label shown on the confirm button while switching protocols.
  const switchLoadingActionLabel = useMemo(() => {
    if (
      [EManagePositionType.Borrow, EManagePositionType.Repay].includes(type)
    ) {
      return intl.formatMessage({
        id:
          defaultTab === 'withdraw'
            ? ETranslations.defi_repay
            : ETranslations.global_borrow,
      });
    }
    if (
      [EManagePositionType.Supply, EManagePositionType.Withdraw].includes(type)
    ) {
      return intl.formatMessage({
        id:
          defaultTab === 'withdraw'
            ? ETranslations.global_withdraw
            : ETranslations.defi_supply,
      });
    }
    return intl.formatMessage({
      id:
        defaultTab === 'withdraw'
          ? ETranslations.global_withdraw
          : ETranslations.earn_deposit,
    });
  }, [intl, type, defaultTab]);

  // Stale request identity must always block actions, including account
  // switches on pages without a protocol switcher. The loading tail remains
  // specific to protocol switching so ordinary same-scope refreshes stay usable.
  const isSwitchingProtocol = shouldBlockManagePageAction({
    hasManagePageData: !!managePageData,
    isStaleData,
    isLoading,
    hasProtocolSwitch: !!stakeProtocolSwitchConfig,
  });
  const [hasPositiveTypedAmount, setHasPositiveTypedAmount] = useState(() =>
    Boolean(initialAmount && new BigNumber(initialAmount).gt(0)),
  );
  useEffect(() => {
    setHasPositiveTypedAmount(
      Boolean(initialAmount && new BigNumber(initialAmount).gt(0)),
    );
  }, [initialAmount]);
  const handleTrackedAmountChange = useCallback(
    (value: string) => {
      setHasPositiveTypedAmount(new BigNumber(value).gt(0));
      onAmountChange?.(value);
    },
    [onAmountChange],
  );
  const hasPositiveAmount =
    hasPositiveTypedAmount ||
    Boolean(initialAmount && new BigNumber(initialAmount).gt(0));
  const switchingFooterAction = useMemo<
    IManagePositionFooterAction | undefined
  >(
    () =>
      isSwitchingProtocol
        ? {
            text: switchLoadingActionLabel,
            onPress: () => {},
            loading: !depositOnly || hasPositiveAmount,
            disabled: true,
          }
        : undefined,
    [
      depositOnly,
      hasPositiveAmount,
      isSwitchingProtocol,
      switchLoadingActionLabel,
    ],
  );

  // No-wallet CTA takes priority; otherwise the switch-loading state (if any).
  const footerAction =
    noConnectedWalletFooterAction ??
    switchingFooterAction ??
    footerActionOverride;

  // In the normal form footer, no-wallet state is represented by the primary
  // connect-wallet CTA. Keep warnings for connected wallets that need address
  // creation, and for BTC-only firmware on unsupported networks.
  const shouldShowWarning = useMemo(
    () =>
      (!noConnectedWallet && noAddressOrAccount) ||
      !!accountNetworkNotSupported,
    [noConnectedWallet, noAddressOrAccount, accountNetworkNotSupported],
  );

  const resolvedTokenImageUri =
    tokenInfo?.token?.logoURI || fallbackTokenImageUri;

  const resolvedTokenInfo = useMemo(() => {
    if (tokenInfo?.token) {
      return tokenInfo;
    }

    const fallbackToken = {
      uniqueKey: `${networkId}-${symbol}`,
      address: '',
      name: symbol,
      symbol,
      decimals: 0,
      logoURI: fallbackTokenImageUri || '',
      isNative: false,
      totalSupply: '0',
      riskLevel: 0,
      coingeckoId: '',
      networkId,
    };

    if (tokenInfo) {
      return {
        ...tokenInfo,
        token: fallbackToken,
      };
    }

    const fallbackTokenInfo = {
      networkId,
      provider,
      vault: vault || '',
      accountId: accountId || '',
      indexedAccountId,
      token: fallbackToken,
      balanceParsed: '0',
      price: '0',
    };

    return fallbackTokenInfo;
  }, [
    tokenInfo,
    symbol,
    fallbackTokenImageUri,
    networkId,
    provider,
    vault,
    accountId,
    indexedAccountId,
  ]);

  // Warning element: shows NoAddressWarning or NetworkMismatchWarning based on the situation
  const warningElement = useMemo(() => {
    // BTC-only firmware on non-BTC network - show network mismatch warning
    if (accountNetworkNotSupported) {
      return <NetworkUnsupportedWarning networkId={networkId} />;
    }

    // No address or account - show no address warning
    if (noAddressOrAccount) {
      return (
        <NoAddressWarning
          accountId={accountId || ''}
          networkId={networkId}
          indexedAccountId={indexedAccountId}
          onCreateAddress={handleCreateAddress}
        />
      );
    }

    return null;
  }, [
    accountNetworkNotSupported,
    noAddressOrAccount,
    accountId,
    networkId,
    indexedAccountId,
    handleCreateAddress,
  ]);

  const historyAction = useMemo(
    () => managePageData?.history,
    [managePageData?.history],
  );

  const isBorrowType = useMemo(
    () =>
      [
        EManagePositionType.Supply,
        EManagePositionType.Borrow,
        EManagePositionType.Withdraw,
        EManagePositionType.Repay,
      ].includes(type),
    [type],
  );
  const isMarketLayout =
    getEarnProtocol(provider).getStakePresentation().transactionLayout ===
    'market';
  const normalizedSymbol = symbol.toLowerCase();
  const isSpecialManage =
    !isBorrowType &&
    !isMarketLayout &&
    ['usde', 'ada'].includes(normalizedSymbol);
  const isUSDEManage = !isBorrowType && normalizedSymbol === 'usde';
  const isADAManage = !isBorrowType && normalizedSymbol === 'ada';

  const onHistory = useMemo(() => {
    // Return undefined if history is disabled or no account
    if (historyAction?.disabled || !earnAccount?.accountId) return undefined;

    if (isBorrowType && marketAddress) {
      return () => {
        BorrowNavigation.pushToBorrowHistory(appNavigation, {
          accountId: earnAccount.accountId,
          networkId,
          provider,
          marketAddress,
          isModal: isInModalContext,
        });
      };
    }

    // History opens whether or not the server names it: the pending clock
    // leads there too (EARN-22)
    if (!isBorrowType) {
      return () => {
        BorrowNavigation.pushToStakingHistory(appNavigation, {
          accountId: earnAccount.accountId,
          networkId,
          symbol,
          provider,
          stakeTag: protocolInfo?.stakeTag,
          protocolVault: vault,
          isModal: isInModalContext,
        });
      };
    }

    return undefined;
  }, [
    historyAction,
    earnAccount?.accountId,
    isBorrowType,
    marketAddress,
    appNavigation,
    networkId,
    provider,
    isInModalContext,
    symbol,
    protocolInfo?.stakeTag,
    vault,
  ]);

  // Ref to store refreshPending function from useStakingPendingTxs hook
  const refreshPendingRef = useRef<(() => Promise<void>) | null>(null);

  const handleOperationSuccess = useCallback(
    (info?: IWithdrawSuccessInfo) => {
      void refreshManageData();
      // Immediately refresh pending transactions after operation
      void refreshPendingRef.current?.();
      onStakeWithdrawSuccess?.();
      const borrowDone = onBorrowDone ? getBorrowDoneInfo(info) : undefined;
      if (borrowDone) {
        onBorrowDone?.(borrowDone);
        return;
      }
      // Every withdrawal, queued ones too, ends on the done view on every
      // platform (12-06 Q2 rule 2)
      if (withdrawOnly && onWithdrawn && info?.amount) {
        onWithdrawn({
          amount: info.amount,
          receivedAmount: info.receivedAmount,
          tokenImageUri: info.logoURI || resolvedTokenImageUri,
          providerLogoURI:
            resolvedProtocolInfo?.providerDetail?.logoURI || undefined,
          symbol: info.symbol,
          isQueued: info.isQueued,
          claimableAt: info.claimableAt,
          isShareAmount: info.isShareAmount,
        });
        return;
      }
      if (depositOnly && onDeposited) {
        onDeposited(info?.amount, info);
        return;
      }
      if (isInModalContext) {
        appNavigation.popStack();
      }
    },
    [
      refreshManageData,
      onStakeWithdrawSuccess,
      onBorrowDone,
      withdrawOnly,
      onWithdrawn,
      depositOnly,
      onDeposited,
      resolvedTokenImageUri,
      resolvedProtocolInfo?.providerDetail?.logoURI,
      isInModalContext,
      appNavigation,
    ],
  );

  // Create beforeFooter content for stake section
  const stakeBeforeFooter = useMemo(() => {
    // If should show warning (no address or BTC-only firmware), return the warning element
    if (shouldShowWarning) {
      return <YStack>{warningElement}</YStack>;
    }
    if (!isEmpty(alertsStake) || !isEmpty(alerts)) {
      return <EarnAlert alerts={[...(alerts ?? []), ...(alertsStake ?? [])]} />;
    }
    return null;
  }, [shouldShowWarning, warningElement, alertsStake, alerts]);

  // Create beforeFooter content for withdraw section
  const withdrawBeforeFooter = useMemo(() => {
    // If should show warning (no address or BTC-only firmware), return the warning element
    if (shouldShowWarning) {
      return <YStack>{warningElement}</YStack>;
    }
    if (!isEmpty(alertsWithdraw) || !isEmpty(alerts)) {
      return (
        <EarnAlert alerts={[...(alerts ?? []), ...(alertsWithdraw ?? [])]} />
      );
    }
    return null;
  }, [shouldShowWarning, warningElement, alertsWithdraw, alerts]);

  // Create beforeFooter content for special layout (USDe, ADA)
  const specialBeforeFooter = useMemo(() => {
    if (shouldShowWarning && warningElement) {
      return warningElement;
    }
    if (!isEmpty(alertsHolding) || !isEmpty(alerts)) {
      return (
        <EarnAlert alerts={[...(alerts ?? []), ...(alertsHolding ?? [])]} />
      );
    }
    return null;
  }, [alertsHolding, alerts, shouldShowWarning, warningElement]);

  if (ownerError) {
    return (
      <YStack px="$5">
        <EarnAccountMarketsError
          testID="earn-manage-owner-retry"
          onRetry={async () => {
            await retryOwner();
          }}
        />
      </YStack>
    );
  }

  // A read that failed offers Retry, rather than the no-address warning
  if (loadFailed && !managePageData && !isLoading) {
    return (
      <YStack px="$5">
        <EarnAccountMarketsError
          testID="earn-manage-load-retry"
          onRetry={async () => {
            await refreshManageData();
          }}
        />
      </YStack>
    );
  }

  // A new offer invalidates the old data during render, before the load
  // effect runs. Keep the picker's inactive clock in place for that frame.
  const isSwitchingOffer =
    isStaleData && depositOnly && offerSwitch && isEarnWideDesktopDesign();
  if ((isLoading || isSwitchingOffer) && !managePageData) {
    if (isSpecialManage) {
      return (
        <SpecialManageSectionShell
          fallbackTokenImageUri={fallbackTokenImageUri}
          symbol={symbol}
          isInModalContext={isInModalContext}
        />
      );
    }

    return (
      <ManageSectionShell
        type={type}
        defaultTab={defaultTab}
        isPendleProvider={isMarketLayout}
        fallbackTokenImageUri={fallbackTokenImageUri}
        depositOnly={depositOnly}
        withdrawOnly={withdrawOnly}
        hasPayWith={Boolean(payWith)}
        offerSwitch={offerSwitch}
        liftsHeaderControls={
          Boolean(onHeaderRightChange) && Boolean(depositOnly || withdrawOnly)
        }
        onHeaderRightChange={onHeaderRightChange}
        hidesTabLine={hidesTabLine}
        hasProtocolSwitch={Boolean(stakeProtocolSwitchConfig)}
        isInModalContext={isInModalContext}
        initialAmount={initialAmount}
        showApyDetail={showApyDetail}
      />
    );
  }

  if (isMarketLayout) {
    if (shouldShowWarning && warningElement) {
      return <YStack px="$5">{warningElement}</YStack>;
    }

    return (
      <ManagePageV2Content
        networkId={networkId}
        symbol={symbol}
        provider={provider}
        vault={vault}
        type={type}
        marketAddress={marketAddress}
        reserveAddress={reserveAddress}
        tokenInfo={resolvedTokenInfo}
        fallbackTokenImageUri={resolvedTokenImageUri}
        protocolInfo={resolvedProtocolInfo}
        earnAccount={earnAccount ?? undefined}
        depositDisabled={isDepositDisabled}
        withdrawDisabled={withdrawDisabled}
        stakeBeforeFooter={stakeBeforeFooter}
        withdrawBeforeFooter={withdrawBeforeFooter}
        footerActionOverride={footerAction}
        historyAction={historyAction}
        onHistory={onHistory}
        indicatorAccountId={earnAccount?.accountId}
        stakeTag={resolvedProtocolInfo?.stakeTag}
        onIndicatorRefresh={refreshManageData}
        onRefreshPendingRef={refreshPendingRef}
        onSuccess={handleOperationSuccess}
        defaultTab={defaultTab}
        onTabChange={onTabChange}
        isInModalContext={isInModalContext}
        appNavigation={appNavigation}
        showApyDetail={showApyDetail}
        ongoingValidator={ongoingValidator}
        managePageData={managePageData}
        // One side alone where the window is for one (12-11): the Deposit
        // window buys, and Sell early opens from the position it sells
        depositOnly={depositOnly}
        withdrawOnly={withdrawOnly}
        onHeaderRightChange={onHeaderRightChange}
        hidesTabLine={hidesTabLine}
      />
    );
  }

  // USDe special rendering is for Earn/Staking manage pages. Borrow manage
  // pages use the regular borrow action contract and do not return holdings.
  if (isUSDEManage) {
    // Show warnings that still require explicit remediation, such as BTC-only
    // firmware on unsupported networks or connected wallets missing an address.
    if (shouldShowWarning && warningElement) {
      return <YStack px="$5">{warningElement}</YStack>;
    }
    if (!managePageData?.holdings && !noConnectedWalletFooterAction) {
      return <></>;
    }

    return (
      <USDEManageContent
        managePageData={managePageData}
        networkId={networkId}
        symbol={symbol as ISupportedSymbol}
        provider={provider}
        vault={vault}
        onHistory={onHistory}
        indicatorAccountId={earnAccount?.accountId}
        stakeTag={resolvedProtocolInfo?.stakeTag}
        onIndicatorRefresh={refreshManageData}
        onRefreshPendingRef={refreshPendingRef}
        onActionSuccess={handleOperationSuccess}
        earnAccount={earnAccount}
        showApyDetail={showApyDetail}
        isInModalContext={isInModalContext}
        beforeFooter={specialBeforeFooter}
        footerActionOverride={footerAction}
        fallbackTokenImageUri={fallbackTokenImageUri}
      />
    );
  }

  // ADA special rendering (Stakefish provider)
  if (isADAManage) {
    return (
      <AdaManageContent
        managePageData={managePageData}
        networkId={networkId}
        symbol={symbol as ISupportedSymbol}
        provider={provider}
        vault={vault}
        onHistory={onHistory}
        earnAccount={earnAccount}
        showApyDetail={showApyDetail}
        isInModalContext={isInModalContext}
        beforeFooter={specialBeforeFooter}
        footerActionOverride={footerAction}
        fallbackTokenImageUri={fallbackTokenImageUri}
        protocolInfo={resolvedProtocolInfo}
        tokenInfo={resolvedTokenInfo}
        indicatorAccountId={earnAccount?.accountId}
        stakeTag={resolvedProtocolInfo?.stakeTag}
        onIndicatorRefresh={refreshManageData}
        onRefreshPendingRef={refreshPendingRef}
      />
    );
  }

  // Normal deposit/withdraw rendering
  return (
    <NormalManageContent
      actionsBlocked={isSwitchingProtocol}
      withdrawApprovalUnavailable={withdrawApprovalUnavailable}
      networkId={networkId}
      symbol={symbol}
      provider={provider}
      vault={vault}
      type={type}
      marketAddress={marketAddress}
      reserveAddress={reserveAddress}
      tokenInfo={resolvedTokenInfo}
      fallbackTokenImageUri={resolvedTokenImageUri}
      protocolInfo={resolvedProtocolInfo}
      earnAccount={earnAccount ?? undefined}
      depositDisabled={isDepositDisabled}
      withdrawDisabled={withdrawDisabled}
      stakeBeforeFooter={stakeBeforeFooter}
      withdrawBeforeFooter={withdrawBeforeFooter}
      footerActionOverride={footerAction}
      historyAction={historyAction}
      onHistory={onHistory}
      indicatorAccountId={earnAccount?.accountId}
      stakeTag={resolvedProtocolInfo?.stakeTag}
      onIndicatorRefresh={refreshManageData}
      onRefreshPendingRef={refreshPendingRef}
      onSuccess={handleOperationSuccess}
      defaultTab={defaultTab}
      onTabChange={onTabChange}
      isInModalContext={isInModalContext}
      appNavigation={appNavigation}
      showApyDetail={showApyDetail}
      stakeProtocolSwitchConfig={stakeProtocolSwitchConfig}
      suppressPlatformBonus={suppressPlatformBonus}
      depositOnly={depositOnly}
      withdrawOnly={withdrawOnly}
      isEarnLending={isEarnLending}
      payWith={payWith}
      initialAmount={initialAmount}
      offerSwitch={offerSwitch}
      onAmountChange={handleTrackedAmountChange}
      onHeaderRightChange={onHeaderRightChange}
      hidesTabLine={hidesTabLine}
      utm={utm}
      ongoingValidator={ongoingValidator}
      managePageData={managePageData}
    />
  );
}
