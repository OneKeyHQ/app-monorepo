import {
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ComponentProps, ReactElement, ReactNode } from 'react';

import { useIsFocused } from '@react-navigation/core';
import { useNavigation } from '@react-navigation/native';
import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { useReducedMotion } from 'react-native-reanimated';

import {
  Badge,
  Button,
  HeightTransition,
  Icon,
  IconButton,
  Page,
  SizableText,
  Skeleton,
  Stack,
  Toast,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import type {
  ColorTokens,
  IBadgeType,
  IKeyOfIcons,
} from '@onekeyhq/components';
import { ANIMATE_ONLY_OPACITY } from '@onekeyhq/components/src/utils/animationConstants';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { useAccountSelectorCreateAddress } from '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorCreateAddress';
import { useAccountSelectorTrigger } from '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorTrigger';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useAppRoute } from '@onekeyhq/kit/src/hooks/useAppRoute';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useAccountSelectorStorageInitDoneAtom } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useEarnAtom } from '@onekeyhq/kit/src/states/jotai/contexts/earn';
import { convertFiat } from '@onekeyhq/kit/src/utils/fiatConvert';
import {
  fillLeadingZero,
  validateAmountInputForStaking,
} from '@onekeyhq/kit/src/utils/validateAmountInput';
import {
  isTaskAccountAddress,
  isTaskAccountCurrent,
} from '@onekeyhq/kit/src/views/Earn/tasks/taskAccount';
import {
  EJotaiContextStoreNames,
  useCurrencyPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  EModalStakingRoutes,
  ETabEarnRoutes,
} from '@onekeyhq/shared/src/routes';
import type {
  IEarnWindowScope,
  IModalStakingParamList,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import { EAvailableAssetsTypeEnum } from '@onekeyhq/shared/types/earn';
import type { IToken } from '@onekeyhq/shared/types/token';

import { getMarketOfferLabels } from '../../../Borrow/borrowMarketDisplayName';
import { buildBorrowMarketKey } from '../../../Borrow/borrowMarketKey';
import { BorrowNavigation } from '../../../Borrow/borrowUtils';
import { resolveHealthFactorValueColor } from '../../../Borrow/components/healthFactorValueColor';
import { DiscoveryBrowserProviderMirror } from '../../../Discovery/components/DiscoveryBrowserProviderMirror';
import {
  EARN_FULL_WIDTH_BUTTONS,
  EARN_HALF_BUTTON,
  EarnFormFooter,
} from '../../../Staking/components/EarnFormFooter';
import { useEarnRiskWarningGate } from '../../../Staking/components/EarnRiskWarningDialog';
import { StakeProgress } from '../../../Staking/components/StakeProgress';
import { StakingAmountInput } from '../../../Staking/components/StakingAmountInput';
import { StakingAmountResultLine } from '../../../Staking/components/StakingAmountResultLine';
import {
  EarnFormCompactContext,
  EarnFormRow,
} from '../../../Staking/components/UniversalStake/EarnFormSummary';
import {
  HeaderRightView,
  LOADING_HEADER_CONTROLS,
} from '../../../Staking/pages/ManagePosition/components/HeaderRight';
import { EarnAccountMarketsError } from '../../components/desktopHome/EarnAccountMarketsError';
import { isSameLoanAsset } from '../../components/desktopHome/earnDesktopHome.utils';
import { useEarnDesktopHomeCopy } from '../../components/desktopHome/earnDesktopHomeCopy';
import { buildKeyboardPressProps } from '../../components/desktopHome/earnDesktopPressable';
import {
  EARN_HEADER_PICK_STYLE,
  EarnHeaderOffersSide,
} from '../../components/desktopHome/EarnHeaderPick';
import { EarnLoanAssetLogos } from '../../components/desktopHome/EarnLoanAssetLogos';
import { EarnMoreToggle } from '../../components/desktopHome/EarnMoreToggle';
import { useEarnDesktopWalletHoldings } from '../../components/desktopHome/useEarnDesktopHomeData';
import {
  EarnWaysRow,
  buildEarnBalanceNeed,
  buildEarnTransferNeed,
  getEarnWaysSecondaryAction,
  isEarnTransferSent,
  isEarnWayShort,
  shouldEstimateEarnFee,
  showEarnErrorToast,
  useEarnFeeShortReason,
  useEarnFeeShortfall,
  useEarnWays,
} from '../../components/EarnWaysRow';
import { useEarnWaysNeed } from '../../components/EarnWaysRow/useEarnWaysNeed';
import { useEarnPhonePhase } from '../../earnPhoneRollout';
import { EarnProviderMirror } from '../../EarnProviderMirror';
import { EarnNavigation } from '../../earnUtils';
import { leaveEarnWindowFor, useEarnWindowScope } from '../../earnWindowReturn';
import { isEarnOwnerGuardedAccount } from '../../hooks/earnOwnerGuard';
import {
  isEarnDesktopDesignPlatform,
  useIsEarnDesktopDesign,
  useIsEarnWindowColumns,
} from '../../hooks/useEarnLayout';
import { useEarnSelectorRevision } from '../../hooks/useEarnSelectorRevision';
import { useVerifiedExternalWalletOwner } from '../../hooks/useVerifiedExternalWalletOwner';
import {
  LEAD_LOAN_NETWORK_ID,
  getLoanStartNetworkId,
  isLeadLoanAlone,
  isLeadLoanMarket,
} from '../../utils/loanLeadMarket';
import { getEarnAssetClassLabel } from '../EarnAssetSelect/earnAssetClassLabel';
import {
  isSameAssetPickAsset,
  listAssetPickNetworks,
  listAssetSelectNetworks,
  scopeAssetSelectTokens,
} from '../EarnAssetSelect/earnAssetSelect.utils';
import { useDeferredAssetSelect } from '../EarnAssetSelect/useDeferredAssetSelect';
import { formatDoneAmount } from '../EarnRouter/EarnDepositDone';
import { getEarnFunding } from '../EarnRouter/earnFundingRegistry';
import { EarnOffersBesideLayout } from '../EarnRouter/EarnOffersBesideLayout';
import {
  buildLoanSwapOutput,
  canVerifyEarnStandaloneSwapOutput,
  canVerifyEarnSwapOutput,
  getEarnBridgeStepAmount,
  getEarnContractBalance,
  getEarnSwapDepositPreviewAmount,
  getEarnSwapPayMax,
  listEarnNetworkIds,
  listPayTokens,
  matchesEarnDepositToken,
} from '../EarnRouter/earnRouter.utils';
import {
  EARN_DESKTOP_OFFER_ROUTES_COLUMN_WIDTH,
  isEarnDoneWindowFrame,
} from '../EarnRouter/earnRouterModalSize';
import {
  EarnPositionSkeleton,
  EarnWindowPlaceholder,
} from '../EarnRouter/EarnWindowSkeleton';
import { EarnPhoneContentWidthContext } from '../EarnRouter/phone/earnSheetPageContext';
import { EARN_PHONE_MAX_CONTENT_WIDTH } from '../EarnRouter/phone/EarnSheetPhoneLayout';

import { LoanDoneView } from './LoanDoneReceipt';
import {
  LoanHealthLegend,
  LoanLegendLabel,
  LoanLtvLegend,
} from './LoanLegends';
import { LoanLtvBar } from './LoanLtvBar';
import {
  LOAN_HEALTH_TEXT_COLOR,
  buildLoanSelectTokens,
  changeLoanPickNetwork,
  cutLoanAmount,
  fitsLoanDecimals,
  getLoanCardMetrics,
  getLoanForPositionLtv,
  getLoanHealthTone,
  getLoanLtvBar,
  getLoanRouteMetrics,
  getLoanSteps,
  isLoanLtvOverCap,
  isLoanPlanStopped,
  isSameReserve,
  listLoanSelectNetworks,
  pickLoanBarPrices,
  pickLoanBorrowPick,
  rankLoanRoutes,
  scopeLoanPick,
} from './loanRouter.utils';
import {
  LoanMarketLinks,
  LoanPairTitle,
  LoanPickBar,
  LoanPickNetwork,
  LoanRouteList,
  formatLoanFiat,
  formatLoanLtv,
  formatLoanPercent,
  getLoanBlockText,
  isLendingClosed,
  isLoanGain,
  pickUsableLoanItem,
} from './LoanRouterParts';
import { useLoanToneColors } from './loanToneColors';
import {
  getLoanPayPathForToken,
  getLoanWrappedFundingToken,
  isAaveWrappedNativeCollateralRoute,
} from './loanWrappedFunding';
import {
  clearLoanMarketsSheet,
  publishLoanMarketsSheet,
} from './phone/loanMarketsSheetStore';
import {
  LoanPhoneMarketCard,
  LoansSheetPhoneLayout,
} from './phone/LoansSheetPhoneLayout';
import { useLoanMarkets } from './useLoanMarkets';
import { useLoanPayWith } from './useLoanPayWith';
import { useLoanRouterAccount, useLoanRouterFacts } from './useLoanRouterFacts';
import { useLoanRouterRun } from './useLoanRouterRun';

import type { ILoanLtvTone } from './loanLtvBar.types';
import type {
  ILoanPayPath,
  ILoanPositionAsset,
  ILoanRoute,
  ILoanRouteBlock,
  ILoanRouteFacts,
  ILoanStep,
} from './loanRouter.utils';
import type { ILoanReserveSide, ILoanRouteItem } from './LoanRouterParts';
import type { ILoanRunDone, ILoanRunPlan } from './useLoanRouterRun';
import type { IHealthFactorDetail } from '../../../Borrow/components/healthFactorValueColor';
import type { IEarnOutcome } from '../../../Staking/components/UniversalStake/EarnFormSummary';
import type {
  IEarnAssetPick,
  IEarnAssetSelectNetwork,
} from '../EarnAssetSelect/earnAssetSelect.utils';

// A collateral and a loan, and every market that takes the pair, as
// LlamaSwap's Borrow tab lays them out: the amounts on the left, the markets
// on the right, each worked out for the amounts. Unlike there, a market is
// picked in place and the loan is taken right here: one press supplies the
// collateral, then borrows

type IRouteParams = IModalStakingParamList[EModalStakingRoutes.EarnLoanRouter];

function onLoanAccountReadFailed(error: unknown) {
  defaultLogger.staking.page.workflowDiagnostic(
    {
      flow: 'borrow',
      step: 'verifyLoanPayment',
      reason: 'accountReadFailed',
    },
    error,
  );
  return false;
}

const toBigNumber = (value?: string) => {
  const parsed = new BigNumber(value ?? '');
  return parsed.isFinite() ? parsed : new BigNumber(0);
};

// The collateral's share of the wallet a chip puts in the box
const shareOf = (balance: string, percent: number, decimals: number) =>
  toBigNumber(balance)
    .times(percent)
    .div(100)
    .decimalPlaces(Math.min(decimals, 8), BigNumber.ROUND_DOWN)
    .toFixed();

const formatHealth = (value: number) =>
  value >= 100 ? '>100' : new BigNumber(value).toFixed(2);

const noop = () => undefined;

// The line under the Pay with box grows in this long, as the deposit modal's
// The position's rows open and fold in this long
const POSITION_FOLD_MS = 200;
const SUPPLY_LINE_MS = 200;

// Each step's word over the button, the one the button itself uses
const LOAN_STEP_WORDS: Record<ILoanStep, ETranslations> = {
  swap: ETranslations.global_swap,
  bridge: ETranslations.swap_page_bridge,
  approve: ETranslations.global_approve,
  supply: ETranslations.defi_supply,
  borrow: ETranslations.global_borrow,
};

// A network by its id: from the markets where one is there, else the app's
// own list (a network Pay with pays from that no market is on)
const findLoanNetwork = (
  networks: Map<string, IEarnAssetSelectNetwork>,
  networkId?: string,
): IEarnAssetSelectNetwork | undefined => {
  if (!networkId) {
    return undefined;
  }
  const known = networks.get(networkId);
  if (known) {
    return known;
  }
  const local = networkUtils.getLocalNetworkInfo(networkId);
  return local
    ? { id: local.id, name: local.name, logoURI: local.logoURI }
    : undefined;
};

// The larger of two balances, either of which may be unknown
const maxBalance = (a?: string, b?: string) => {
  const known = [a, b].flatMap((value) => {
    const parsed = new BigNumber(value ?? '');
    return parsed.isFinite() ? [parsed] : [];
  });
  return known.length ? BigNumber.max(...known).toFixed() : undefined;
};

// A pick's name: the token, or the kind's ("Stable Tokens", "BTC")
const usePickLabel = () => {
  const intl = useIntl();
  return useCallback(
    (pick: IEarnAssetPick) =>
      pick.kind === 'token'
        ? pick.symbol
        : getEarnAssetClassLabel(intl, pick.assetClass),
    [intl],
  );
};

const isSameSymbol = (a: string, b: string) =>
  a.toUpperCase() === b.toUpperCase();

const isElement = (node: ReactElement | null): node is ReactElement =>
  isValidElement(node);

// The position's assets with the plan's own, once it is in it
const withAsset = (
  assets: ILoanPositionAsset[],
  token?: { symbol: string; logoURI?: string },
  allowWrappedTwin = false,
) =>
  token &&
  !assets.some((asset) =>
    allowWrappedTwin
      ? isSameLoanAsset(asset.symbol, token.symbol)
      : isSameSymbol(asset.symbol, token.symbol),
  )
    ? [...assets, { symbol: token.symbol, logoURI: token.logoURI }]
    : assets;

function RowValue({
  children,
  toneColor,
}: {
  children: string;
  toneColor?: string;
}) {
  return (
    <SizableText
      size="$bodyMdMedium"
      textAlign="right"
      style={toneColor ? { color: toneColor } : undefined}
    >
      {children}
    </SizableText>
  );
}

const scaleHealth = (value: number | undefined, scale: number) =>
  value === undefined ? undefined : value * scale;

const healthColorOf = (value: number): ColorTokens =>
  LOAN_HEALTH_TEXT_COLOR[getLoanHealthTone(value)];

// A health factor's band as the Borrow page's status badge reads it, and
// the app's word for a band the server hasn't named for this position. A
// healthy one carries no badge, its color says enough (D400)
type ILoanWarnTone = Exclude<ILoanLtvTone, 'success'>;
const HEALTH_TONE_BADGE: Record<ILoanWarnTone, IBadgeType> = {
  caution: 'warning',
  critical: 'critical',
};
const HEALTH_TONE_WORD: Record<ILoanWarnTone, ETranslations> = {
  caution: ETranslations.perp_portfolio_health_status_moderate,
  critical: ETranslations.perp_portfolio_health_status_high_risk,
};

// The window's two results, the health factor and the net APY: the figure
// before and the one after share a size, between the small and the large
// they had (11-11)
const RESULT_FIGURE_SIZE = '$headingXl';

// The health factor in the Borrow page's words: the position as it stands is
// the server's figure, color and status; once amounts are typed, the figure
// before and after, each in its band's color
function HealthFactorValue({
  before,
  after,
  current,
  isHero,
}: {
  before?: number;
  after?: number;
  current?: IHealthFactorDetail;
  // The window's result: what it was and what it leaves in one size (11-11),
  // told apart by their colors and the arrow between them
  isHero?: boolean;
}) {
  const intl = useIntl();
  const mainSize = isHero ? RESULT_FIGURE_SIZE : '$bodyMdMedium';
  const beforeSize = isHero ? RESULT_FIGURE_SIZE : '$bodySm';
  if (after === undefined) {
    return isHero ? (
      <SizableText size={mainSize} color="$textPlaceholder">
        –
      </SizableText>
    ) : (
      <RowValue>–</RowValue>
    );
  }
  if (before === undefined && current) {
    return (
      <XStack ai="center" gap="$2">
        <SizableText
          size={mainSize}
          color={resolveHealthFactorValueColor(current)}
          fontVariant={['tabular-nums']}
        >
          {current.value}
        </SizableText>
        {current.status?.tag && current.status.badge !== 'success' ? (
          <Badge badgeType={current.status.badge}>{current.status.tag}</Badge>
        ) : null}
      </XStack>
    );
  }
  const afterTone = getLoanHealthTone(after);
  return (
    <XStack ai="center" gap="$2">
      {before !== undefined ? (
        <>
          <SizableText
            size={beforeSize}
            color={
              current
                ? resolveHealthFactorValueColor(current)
                : healthColorOf(before)
            }
          >
            {current ? current.value : formatHealth(before)}
          </SizableText>
          <Icon name="ArrowRightOutline" size="$4" color="$iconDisabled" />
        </>
      ) : null}
      <SizableText
        size={mainSize}
        textAlign="right"
        color={healthColorOf(after)}
      >
        {formatHealth(after)}
      </SizableText>
      {/* The band it lands in, in the market page's word: the server's own
          where the position stays in its band (demo 10-29) */}
      {afterTone === 'success' ? null : (
        <Badge badgeType={HEALTH_TONE_BADGE[afterTone]}>
          {current?.status?.tag &&
          current.status.badge === HEALTH_TONE_BADGE[afterTone]
            ? current.status.tag
            : intl.formatMessage({ id: HEALTH_TONE_WORD[afterTone] })}
        </Badge>
      )}
    </XStack>
  );
}

// The position's LTV, before and after once amounts are typed. While the
// market's figures load, a placeholder as the figures under it have
function LtvValue({
  before,
  after,
  isChanging,
  isLoading,
  color,
}: {
  before?: number;
  after?: number;
  isChanging: boolean;
  isLoading?: boolean;
  color?: string;
}) {
  if (isLoading) {
    return <Skeleton.BodyMd w={56} />;
  }
  const shown = isChanging ? after : (before ?? after);
  if (shown === undefined) {
    return <RowValue>–</RowValue>;
  }
  return (
    <XStack ai="center" gap="$2">
      {isChanging && before !== undefined ? (
        <>
          <SizableText size="$bodySm" color="$textSubdued">
            {formatLoanLtv(before)}
          </SizableText>
          <Icon name="ArrowRightOutline" size="$4" color="$iconDisabled" />
        </>
      ) : null}
      <RowValue toneColor={color}>{formatLoanLtv(shown)}</RowValue>
    </XStack>
  );
}

function PositionValue({
  assets,
  before,
  after,
  isChanging,
  currency,
}: {
  assets: ILoanPositionAsset[];
  before: number;
  after: number;
  isChanging: boolean;
  currency: string;
}) {
  return (
    <XStack ai="center" gap="$2">
      <EarnLoanAssetLogos assets={assets} />
      {isChanging ? (
        <>
          <SizableText size="$bodySm" color="$textSubdued">
            {formatLoanFiat(before, currency)}
          </SizableText>
          <Icon name="ArrowRightOutline" size="$4" color="$iconDisabled" />
        </>
      ) : null}
      <RowValue>
        {formatLoanFiat(isChanging ? after : before, currency)}
      </RowValue>
    </XStack>
  );
}

// A block's line, its label on the left and its value on the right, as a
// placeholder of the line's height
// The way from the loan's market here to its card in My portfolio, where
// the whole position is managed: repaying, withdrawing, collateral, E-Mode
function PositionManageLink({ onPress }: { onPress: () => void }) {
  const intl = useIntl();
  const [isHovered, setIsHovered] = useState(false);
  return (
    <XStack
      testID="earn-loan-position-manage"
      role="button"
      ai="center"
      gap="$1"
      ml="auto"
      flexShrink={0}
      cursor="pointer"
      userSelect="none"
      onHoverIn={() => setIsHovered(true)}
      onHoverOut={() => setIsHovered(false)}
      pressStyle={{ opacity: 0.5 }}
      onPress={onPress}
      {...buildKeyboardPressProps(onPress, 2)}
    >
      <SizableText
        size="$bodyMdMedium"
        color={isHovered ? '$text' : '$textSubdued'}
      >
        {intl.formatMessage({ id: ETranslations.global_manage })}
      </SizableText>
      <Icon
        name="ChevronRightSmallOutline"
        size="$5"
        color={isHovered ? '$icon' : '$iconSubdued'}
      />
    </XStack>
  );
}

// While the market's figures load, the place of the account's position
// there, line for line as it opens folded (the health factor, then the
// position's title and its link), so the modal opens at the size it settles
// at where the account has a position, and shrinks once if it has none
// One of the window's two results: its label over a figure on the
// background. The line keeps its height whatever it holds, so the button
// under it stays put
const RESULT_FIGURE_HEIGHT = 28;
function LoanResultCell({
  testID,
  label,
  legend,
  isTrailing,
  children,
}: {
  testID: string;
  label: string;
  // What the figure says, drawn behind the label: the label takes the
  // dotted rule
  legend?: ReactNode;
  // The right cell: its text ends at the boxes' right edge
  isTrailing?: boolean;
  children: ReactNode;
}) {
  return (
    <YStack
      testID={testID}
      ai={isTrailing ? 'flex-end' : 'flex-start'}
      minWidth={0}
    >
      <XStack ai="center" minHeight="$5">
        {legend ? (
          <LoanLegendLabel
            testID={`${testID}-label`}
            label={label}
            legend={legend}
          />
        ) : (
          <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
            {label}
          </SizableText>
        )}
      </XStack>
      <XStack h={RESULT_FIGURE_HEIGHT} ai="center" gap="$2">
        {children}
      </XStack>
    </YStack>
  );
}

const FADE_IN = { opacity: 0 } as const;

const FORM_SCROLL_PROPS = { keyboardShouldPersistTaps: 'handled' } as const;
// The done view fills the fixed window and stands centred in it (D206)
const DONE_FRAME_SCROLL_PROPS = {
  keyboardShouldPersistTaps: 'handled',
  contentContainerStyle: { flexGrow: 1 },
} as const;

function EarnLoanRouterPage() {
  const earnCopy = useEarnDesktopHomeCopy();
  const intl = useIntl();
  const navigation = useAppNavigation();
  const screenNavigation = useNavigation();
  const route = useAppRoute<
    IModalStakingParamList,
    EModalStakingRoutes.EarnLoanRouter
  >();
  const {
    collateral: routeCollateral,
    collateralContractAddress,
    borrowContractAddress,
    borrowReserveKey,
    borrow: routeBorrow,
    collateralClass: routeCollateralClass,
    borrowClass: routeBorrowClass,
    networkId: routeNetworkId,
    routeKey,
    marketKey: startMarketKeyParam,
    wide,
    collateralAmount: startCollateralAmount,
    borrowAmount: startBorrowAmount,
    ltv: startLtv,
    payKey: startPayKey,
    draftOwner,
  } = route.params as IRouteParams;
  const { gtMd } = useMedia();
  const isWindowColumns = useIsEarnWindowColumns();
  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  // The phone design's panel (P430): native, and web under 768 px, once the
  // Loans phase is on (PHONE-BUILD-PLAN Phase 5)
  const isLoansPhase = useEarnPhonePhase('loans');
  const isPhoneSheet = !isEarnDesktopDesign && isLoansPhase;
  // The ways row: every non-native layout, and the phone design's panel
  const usesWays = isEarnDesktopDesignPlatform() || isPhoneSheet;
  // In line with the words in the amount boxes (their 14 px inset), in the
  // window as in the narrow form: the window had 16, two off them (12-11)
  const figurePadding = '$3.5';
  const reduceMotion = useReducedMotion();
  const loanAccount = useLoanRouterAccount();
  const isFocused = useIsFocused();
  const [isSelectorStorageReady] = useAccountSelectorStorageInitDoneAtom();
  const hasNoWallet = Boolean(
    isSelectorStorageReady &&
    !loanAccount.accountId &&
    !loanAccount.indexedAccountId,
  );
  const { showAccountSelector } = useAccountSelectorTrigger({
    num: 0,
    showConnectWalletModalInDappMode: true,
    dimWindowUnder: true,
  });
  const { createAddress } = useAccountSelectorCreateAddress();
  const [isCreatingAddress, setIsCreatingAddress] = useState(false);
  const addressCreationPending = useRef(false);
  const currencyInfo = useCurrency();
  const currency = currencyInfo.symbol;
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const pickLabel = usePickLabel();
  const legacyWalletScope = JSON.stringify([
    loanAccount.accountId,
    loanAccount.indexedAccountId,
  ]);
  const ownerAccountId =
    loanAccount.accountId ||
    (!loanAccount.indexedAccountId ? draftOwner?.accountId : undefined);
  const isExternalLoan = isEarnOwnerGuardedAccount(ownerAccountId);
  const owner = useVerifiedExternalWalletOwner(ownerAccountId);
  const isOwnerCurrent = owner.isCurrent;
  const selectorRevision = useEarnSelectorRevision();
  const assetOpenPending = useRef(false);
  const assetOpenRevision = useRef(0);
  const assetOwnerPageMounted = useRef(false);
  useEffect(() => {
    assetOwnerPageMounted.current = true;
    const unsubscribe = screenNavigation.addListener('blur', () => {
      assetOpenRevision.current += 1;
      assetOpenPending.current = false;
    });
    return () => {
      assetOwnerPageMounted.current = false;
      assetOpenRevision.current += 1;
      unsubscribe();
    };
  }, [screenNavigation]);
  const initialOwnerIntent = useRef<
    | {
        accountId: string;
        revision: string;
        isSelectionCurrent: () => boolean;
      }
    | undefined
  >(undefined);
  const ownerReady = Boolean(
    !isExternalLoan ||
    (loanAccount.accountId === ownerAccountId &&
      owner.ownerToken &&
      owner.isReady &&
      owner.isCurrent()),
  );
  const walletScope = isExternalLoan
    ? JSON.stringify([legacyWalletScope, ownerReady ? owner.ownerToken : null])
    : legacyWalletScope;
  const draftLegacyScope = draftOwner
    ? JSON.stringify([draftOwner.accountId ?? '', draftOwner.indexedAccountId])
    : undefined;
  const draftOwnerScope =
    draftLegacyScope && draftOwner?.ownerToken
      ? JSON.stringify([draftLegacyScope, draftOwner.ownerToken])
      : draftLegacyScope;
  // A draft is kept under its owner's scope: another owner (or a draft with
  // no owner token) finds nothing there and starts on a fresh form
  const initialDraftScope = draftOwnerScope ?? walletScope;
  const initialScopeRef = useRef(initialDraftScope);
  const freshExternalDraftInitialized = useRef(
    Boolean(
      draftOwner || (isSelectorStorageReady && (!isExternalLoan || ownerReady)),
    ),
  );

  // What backs the loan and the loan: each a token, or a kind of token whose
  // markets all compare
  const initialCollateralPick = useMemo<IEarnAssetPick>(
    () =>
      routeCollateralClass
        ? { kind: 'class', assetClass: routeCollateralClass }
        : {
            kind: 'token',
            symbol: routeCollateral,
            ...(collateralContractAddress && routeNetworkId
              ? {
                  networkId: routeNetworkId,
                  contractAddress: collateralContractAddress,
                }
              : {}),
          },
    [
      routeCollateral,
      routeCollateralClass,
      routeNetworkId,
      collateralContractAddress,
    ],
  );
  const initialBorrowPick = useMemo<IEarnAssetPick>(
    () =>
      routeBorrowClass
        ? { kind: 'class', assetClass: routeBorrowClass }
        : {
            kind: 'token',
            symbol: routeBorrow,
            ...(borrowContractAddress && routeNetworkId
              ? {
                  networkId: routeNetworkId,
                  contractAddress: borrowContractAddress,
                }
              : {}),
          },
    [routeBorrow, routeBorrowClass, routeNetworkId, borrowContractAddress],
  );
  const [collateralPicks, setCollateralPicks] = useState(
    () => new Map([[initialDraftScope, initialCollateralPick]]),
  );
  const collateralPick =
    collateralPicks.get(walletScope) ?? initialCollateralPick;
  const setCollateralPick = useCallback(
    (pick: IEarnAssetPick) =>
      setCollateralPicks((current) => new Map(current).set(walletScope, pick)),
    [walletScope],
  );
  const [borrowPicks, setBorrowPicks] = useState(
    () => new Map([[initialDraftScope, initialBorrowPick]]),
  );
  const borrowPick = borrowPicks.get(walletScope) ?? initialBorrowPick;
  const setBorrowPick = useCallback(
    (pick: IEarnAssetPick) =>
      setBorrowPicks((current) => new Map(current).set(walletScope, pick)),
    [walletScope],
  );
  // The one network both sides are on, a loan being one market's: picked on
  // either side, it is both sides'. None: every network (11-05). A window
  // opened again is on the one it was left on
  const autoStartNetworkId = draftOwner
    ? undefined
    : getLoanStartNetworkId({
        collateral: initialCollateralPick,
        borrow: initialBorrowPick,
        marketKey: routeKey ?? startMarketKeyParam,
      });
  const startNetworkId = routeNetworkId || autoStartNetworkId;
  const initialIsAutoLead = !routeNetworkId && Boolean(autoStartNetworkId);
  const [scopeNetworks, setScopeNetworks] = useState(
    () =>
      new Map<string, string | undefined>([
        [initialDraftScope, startNetworkId],
      ]),
  );
  const [autoLeadScopes, setAutoLeadScopes] = useState(
    () => new Map<string, boolean>([[initialDraftScope, initialIsAutoLead]]),
  );
  const pickedNetworkId = scopeNetworks.has(walletScope)
    ? scopeNetworks.get(walletScope)
    : startNetworkId;
  const isAutoLeadNetwork = autoLeadScopes.has(walletScope)
    ? Boolean(autoLeadScopes.get(walletScope))
    : initialIsAutoLead;
  const setScopeNetworkId = useCallback(
    (networkId: string | undefined, isAutoLead = false) => {
      setScopeNetworks((current) =>
        new Map(current).set(walletScope, networkId),
      );
      setAutoLeadScopes((current) =>
        new Map(current).set(walletScope, isAutoLead && Boolean(networkId)),
      );
    },
    [walletScope],
  );
  const isClassMode =
    collateralPick.kind === 'class' || borrowPick.kind === 'class';
  // What the first box holds: an amount of what Pay with pays with (the
  // collateral itself unless another token is picked or held)
  const [collateralInputs, setCollateralInputs] = useState(
    () => new Map([[initialDraftScope, startCollateralAmount ?? '']]),
  );
  const setCollateralAmount = useCallback(
    (amount: string) =>
      setCollateralInputs((current) =>
        new Map(current).set(walletScope, amount),
      ),
    [walletScope],
  );
  const rawCollateralAmount = collateralInputs.get(walletScope) ?? '';
  // The loan typed by hand, an emptied box included; otherwise it follows
  // the LTV bar
  const [borrowInputs, setBorrowInputs] = useState(
    () =>
      new Map<string, string | undefined>([
        [initialDraftScope, startBorrowAmount],
      ]),
  );
  const setTypedBorrow = useCallback(
    (amount: string | undefined) =>
      setBorrowInputs((current) => new Map(current).set(walletScope, amount)),
    [walletScope],
  );
  // The market position's LTV the bar was dragged to. Until the bar moves or
  // a loan is typed there is none: borrowing is up to the user
  const [ltvInputs, setLtvInputs] = useState(
    () => new Map<string, number | undefined>([[initialDraftScope, startLtv]]),
  );
  const setDraggedLtv = useCallback(
    (value: number | undefined) =>
      setLtvInputs((current) => new Map(current).set(walletScope, value)),
    [walletScope],
  );
  const [pickedRouteKeys, setPickedRouteKeys] = useState(
    () => new Map<string, string | undefined>([[initialDraftScope, routeKey]]),
  );
  // A reserve page's Borrow names its market but no pair (P293): until the
  // first check lands, it goes to that market's best route
  const [startMarketKey, setStartMarketKey] = useState(startMarketKeyParam);
  useEffect(() => {
    if (freshExternalDraftInitialized.current || !isSelectorStorageReady)
      return;
    if (!isExternalLoan) {
      freshExternalDraftInitialized.current = true;
      return;
    }
    if (!initialOwnerIntent.current && loanAccount.accountId) {
      initialOwnerIntent.current = {
        accountId: loanAccount.accountId,
        revision: owner.sharedRevision,
        isSelectionCurrent: selectorRevision.isSelectionCurrent,
      };
    }
    const intent = initialOwnerIntent.current;
    if (
      !ownerReady ||
      draftOwner ||
      !intent ||
      intent.accountId !== loanAccount.accountId ||
      intent.revision !== owner.sharedRevision ||
      !intent.isSelectionCurrent()
    )
      return;
    freshExternalDraftInitialized.current = true;
    const from = initialScopeRef.current;
    const move = <T,>(
      setter: React.Dispatch<React.SetStateAction<Map<string, T>>>,
    ) => {
      setter((current) =>
        current.has(walletScope) || !current.has(from)
          ? current
          : new Map(current).set(walletScope, current.get(from) as T),
      );
    };
    move(setCollateralPicks);
    move(setBorrowPicks);
    move(setScopeNetworks);
    move(setAutoLeadScopes);
    move(setPickedRouteKeys);
    move(setCollateralInputs);
    move(setBorrowInputs);
    move(setLtvInputs);
  }, [
    draftOwner,
    isExternalLoan,
    isSelectorStorageReady,
    loanAccount.accountId,
    owner.sharedRevision,
    ownerReady,
    selectorRevision.isSelectionCurrent,
    walletScope,
  ]);
  // A fresh wallet starts with the public market opened from the list.
  // Explicit changes (including a cleared pick) and return drafts stay scoped.
  const pickedKey =
    pickedRouteKeys.has(walletScope) || draftOwner
      ? pickedRouteKeys.get(walletScope)
      : routeKey;
  const connectGuestDraftRef = useRef<
    | {
        sawBlur: boolean;
        target?: {
          scope: string;
          revision: string;
          isSelectionCurrent: () => boolean;
        };
      }
    | undefined
  >(undefined);
  const connectWallet = useCallback(() => {
    if (hasNoWallet) connectGuestDraftRef.current = { sawBlur: false };
    showAccountSelector();
  }, [hasNoWallet, showAccountSelector]);
  useEffect(() => {
    const intent = connectGuestDraftRef.current;
    if (!intent) return;
    if (!isFocused) {
      intent.sawBlur = true;
      return;
    }
    if (hasNoWallet) {
      if (intent.sawBlur) connectGuestDraftRef.current = undefined;
      return;
    }
    if (!isSelectorStorageReady) return;
    if (!intent.target) {
      intent.target = {
        scope: legacyWalletScope,
        revision: owner.sharedRevision,
        isSelectionCurrent: selectorRevision.isSelectionCurrent,
      };
    }
    if (
      intent.target.scope !== legacyWalletScope ||
      !intent.target.isSelectionCurrent() ||
      (isExternalLoan && intent.target.revision !== owner.sharedRevision)
    ) {
      connectGuestDraftRef.current = undefined;
      return;
    }
    if (isExternalLoan && !ownerReady) return;
    connectGuestDraftRef.current = undefined;
    const guestScope = JSON.stringify(['', undefined]);
    setCollateralPicks((current) =>
      !current.has(walletScope) && current.has(guestScope)
        ? new Map(current).set(
            walletScope,
            current.get(guestScope) ?? initialCollateralPick,
          )
        : current,
    );
    setBorrowPicks((current) =>
      !current.has(walletScope) && current.has(guestScope)
        ? new Map(current).set(
            walletScope,
            current.get(guestScope) ?? initialBorrowPick,
          )
        : current,
    );
    setScopeNetworks((current) =>
      !current.has(walletScope) && current.has(guestScope)
        ? new Map(current).set(walletScope, current.get(guestScope))
        : current,
    );
    setAutoLeadScopes((current) =>
      !current.has(walletScope) && current.has(guestScope)
        ? new Map(current).set(walletScope, Boolean(current.get(guestScope)))
        : current,
    );
    setPickedRouteKeys((current) =>
      !current.has(walletScope) && current.has(guestScope)
        ? new Map(current).set(walletScope, current.get(guestScope))
        : current,
    );
    setCollateralInputs((current) => {
      const guest = current.get(guestScope);
      return !current.has(walletScope) && guest !== undefined
        ? new Map(current).set(walletScope, guest)
        : current;
    });
    setBorrowInputs((current) =>
      !current.has(walletScope) && current.has(guestScope)
        ? new Map(current).set(walletScope, current.get(guestScope))
        : current,
    );
    setLtvInputs((current) =>
      !current.has(walletScope) && current.has(guestScope)
        ? new Map(current).set(walletScope, current.get(guestScope))
        : current,
    );
  }, [
    hasNoWallet,
    initialBorrowPick,
    initialCollateralPick,
    isExternalLoan,
    isFocused,
    isSelectorStorageReady,
    legacyWalletScope,
    owner.sharedRevision,
    ownerReady,
    selectorRevision.isSelectionCurrent,
    walletScope,
  ]);
  // The loan an LTV gives where there is collateral to hold one (in the
  // market already, or typed), else none
  const loanAtLtvRef = useRef<((ltv: number) => string) | undefined>(undefined);
  // Max LTV on the bar, and the loan the Borrow box says is available there
  const ltvCapRef = useRef<number | undefined>(undefined);
  const availableRef = useRef<string | undefined>(undefined);
  const toneColors = useLoanToneColors();
  // While the bar is dragged the markets keep their order
  const [isSliding, setIsSliding] = useState(false);
  const slideOrderRef = useRef<string[]>([]);
  // The market whose bar is held: its prices set the loan the drag makes,
  // whatever the list does meanwhile (LOANS-26)
  const [slideRouteKey, setSlideRouteKey] = useState<string>();
  const [completedDone, setDone] = useState<ILoanRunDone>();
  // From the press until the run or the swap says it runs: the checks, the
  // risk dialog, the account's (LOANS-23)
  const [isPressPending, setIsPressPending] = useState(false);
  // A swap or a bridge brought the collateral: the box holds what came in,
  // as the collateral itself, and the press goes on by itself once. The
  // balance it left there counts until the market's own figures catch up
  const [handoff, setHandoff] = useState<{
    routeKey: string;
    walletScope: string;
    amount: string;
    autoStart: boolean;
    isSendCurrent: () => boolean;
    balance?: string;
    receipt: { scope: string; txId: string };
  }>();
  useEffect(() => {
    setHandoff((current) =>
      current && current.walletScope !== walletScope && current.autoStart
        ? { ...current, autoStart: false }
        : current,
    );
  }, [walletScope]);
  const cancelHandoffAutoStart = useCallback(() => {
    setHandoff((current) =>
      current && current.walletScope === walletScope && current.autoStart
        ? { ...current, autoStart: false }
        : current,
    );
  }, [walletScope]);
  const clearActiveHandoff = useCallback(() => {
    setHandoff((current) =>
      current?.walletScope === walletScope ? undefined : current,
    );
  }, [walletScope]);
  const [supplyRefresh, setSupplyRefresh] = useState<{
    routeKey: string;
    revision: number;
    accountId?: string;
    indexedAccountId?: string;
    networkAccountId?: string;
    sourcePending?: NonNullable<typeof handoff>;
  }>();
  const handoffReadRevision = useRef(0);
  const handoffReadScope = useRef('');
  const refreshSupplyHandoff = useCallback(
    async (expected: NonNullable<typeof handoff>, expectedScope: string) => {
      handoffReadRevision.current += 1;
      const revision = handoffReadRevision.current;
      try {
        const funding = await backgroundApiProxy.serviceStaking.getEarnFunding(
          expected.receipt.scope,
        );
        if (
          handoffReadRevision.current !== revision ||
          handoffReadScope.current !== expectedScope
        )
          return;
        if (
          funding?.status === 'unknown' ||
          (funding?.status === 'submitted' &&
            funding.txId === expected.receipt.txId)
        )
          return;
        setHandoff((current) => {
          if (current !== expected) return current;
          return funding?.status === 'funded' &&
            funding.txId === expected.receipt.txId
            ? current
            : undefined;
        });
        setSupplyRefresh((current) =>
          current?.sourcePending === expected
            ? { ...current, sourcePending: undefined }
            : current,
        );
      } catch {
        // Keep the retry control available until the receipt can be read.
      }
    },
    [],
  );

  const { result: stableAssets } = usePromiseResult(
    () =>
      backgroundApiProxy.serviceStaking.getAvailableAssets({
        type: EAvailableAssetsTypeEnum.StableCoins,
      }),
    [],
    { undefinedResultIfError: true },
  );
  const stableSymbols = useMemo(
    () =>
      new Set((stableAssets ?? []).map((asset) => asset.symbol.toUpperCase())),
    [stableAssets],
  );
  const directoryRouteKey = routeKey;
  const activeOpenedRouteKey =
    routeKey && pickedKey === routeKey ? routeKey : undefined;
  const {
    markets,
    routes,
    isLoaded: isMarketsLoaded,
    comingCount,
    hasListError,
    retryList,
    failedMarkets,
    retryFailedReserves,
    isPublicMarketCurrent,
    listGeneration,
    isListGenerationCurrent,
    scopeNetworkId,
    collateralScoped,
    borrowScoped,
    isFolded,
    foldCount,
  } = useLoanMarkets({
    collateral: collateralPick,
    borrow: borrowPick,
    networkId: pickedNetworkId,
    isAutoLeadNetwork,
    stableSymbols,
    directoryRouteKey,
    openedRouteKey: activeOpenedRouteKey,
    borrowReserveKey,
  });

  // The wallet for the selector's balances, on the markets' networks and
  // every one Earn offers on, as Pay with reads it: a collateral held where
  // no market takes it is bridged to one (11-05). Read fresh unless the
  // home or Pay with just did
  const [{ availableAssetsByType = {} }] = useEarnAtom();
  const walletNetworkIds = useMemo(
    () =>
      listEarnNetworkIds({
        assets: Object.values(availableAssetsByType).flatMap(
          (list) => list ?? [],
        ),
        marketNetworkIds: markets.map((entry) => entry.market.networkId),
      }),
    [availableAssetsByType, markets],
  );
  const wallet = useEarnDesktopWalletHoldings({
    isActive: true,
    refreshNetworkIds: walletNetworkIds,
  });
  const holdings = useMemo(() => {
    const byToken = new Map<
      string,
      Map<string, { amount: string; fiatValueUsd: string }>
    >();
    wallet.networkGroups.forEach((group) => {
      listPayTokens({ group, depositSymbol: '' }).forEach((item) => {
        const key = item.token.symbol.toUpperCase();
        const byNetwork = byToken.get(key) ?? new Map();
        const kept = byNetwork.get(group.networkId);
        byNetwork.set(group.networkId, {
          amount: toBigNumber(kept?.amount).plus(item.amount).toFixed(),
          fiatValueUsd: toBigNumber(kept?.fiatValueUsd)
            .plus(item.fiatValueUsd)
            .toFixed(),
        });
        byToken.set(key, byNetwork);
      });
    });
    return byToken;
  }, [wallet.networkGroups]);
  const supplyTokens = useMemo(
    () =>
      buildLoanSelectTokens({
        markets,
        directoryRouteKey,
        side: 'supply',
        stableSymbols,
        holdings,
      }),
    [directoryRouteKey, holdings, markets, stableSymbols],
  );
  // What is lent against the collateral on any network: the selector's
  // network column narrows it
  const borrowTokens = useMemo(
    () =>
      buildLoanSelectTokens({
        markets,
        directoryRouteKey,
        side: 'borrow',
        collateral: collateralPick,
        stableSymbols,
      }),
    [collateralPick, directoryRouteKey, markets, stableSymbols],
  );
  // Each side's network column, in one order: where the wallet holds the
  // most collateral first, then by name
  const supplyNetworks = useMemo(
    () => listAssetSelectNetworks(supplyTokens),
    [supplyTokens],
  );
  const borrowNetworks = useMemo(
    () =>
      listLoanSelectNetworks({ order: supplyNetworks, tokens: borrowTokens }),
    [borrowTokens, supplyNetworks],
  );
  // Every network a market is on, by id
  const loanNetworkById = useMemo(() => {
    const byId = new Map<string, IEarnAssetSelectNetwork>();
    markets.forEach(({ market }) => {
      if (!byId.has(market.networkId)) {
        byId.set(market.networkId, {
          id: market.networkId,
          name: market.network.name,
          logoURI: market.network.logoURI,
        });
      }
    });
    return byId;
  }, [markets]);
  const scopeNetwork = findLoanNetwork(loanNetworkById, scopeNetworkId);
  const {
    byRoute,
    trackingByRoute,
    isLoaded: isFactsLoaded,
    isRoutePending,
    hasFailedRoutes,
    factsRevision,
    nextFactsRevision,
    isFactsCurrent,
    refresh,
  } = useLoanRouterFacts({ routes, currencyId: currencyInfo.id });

  // A concrete pair opens on that market until this wallet makes a
  // different choice. An unavailable row must not fund another chain.
  const keepOpenedRoute = Boolean(routeKey && pickedKey === routeKey);
  const pickedRoute = routes.find((item) => item.key === pickedKey);
  const missingOpenedRoute = keepOpenedRoute && !pickedRoute;
  const payRoute = missingOpenedRoute ? undefined : (pickedRoute ?? routes[0]);
  // Leave the original draft intact through retries. It must not block an
  // alternative or be rounded to a fallback precision while it is hidden.
  const typedBorrow = missingOpenedRoute
    ? undefined
    : borrowInputs.get(walletScope);
  const draggedLtv = missingOpenedRoute
    ? undefined
    : ltvInputs.get(walletScope);
  // A token changed starts the loan over: none
  const resetLoan = useCallback(() => {
    setTypedBorrow(undefined);
    setDraggedLtv(undefined);
  }, [setDraggedLtv, setTypedBorrow]);
  const setPickedKey = useCallback(
    (key: string | undefined) => {
      // An unbound draft has no payment token to convert from. Never reuse
      // its digits for another market's (potentially different) pay token.
      if (missingOpenedRoute && key !== routeKey) {
        setCollateralAmount('');
        resetLoan();
      }
      setPickedRouteKeys((current) => new Map(current).set(walletScope, key));
    },
    [missingOpenedRoute, resetLoan, routeKey, setCollateralAmount, walletScope],
  );
  const payRouteFacts = payRoute ? byRoute.get(payRoute.key) : undefined;
  const trackedPayRouteFacts =
    (payRouteFacts?.networkAccountId && payRouteFacts.accountAddress
      ? payRouteFacts
      : undefined) ??
    (payRoute && trackingByRoute.get(payRoute.key));
  const activeHandoff =
    handoff?.walletScope === walletScope ? handoff : undefined;
  const freshPayIntent = initialOwnerIntent.current;
  const trustedFreshPayScope =
    !draftOwner &&
    isExternalLoan &&
    ownerReady &&
    freshPayIntent?.accountId === loanAccount.accountId &&
    freshPayIntent.revision === owner.sharedRevision &&
    freshPayIntent.isSelectionCurrent()
      ? walletScope
      : undefined;
  // While a whole payment across is out, what it pays with is on its way,
  // not short (12-10)
  const [isTransferHeld, setTransferHeld] = useState(false);
  const payWith = useLoanPayWith({
    route: payRoute,
    networkAccountId: trackedPayRouteFacts?.networkAccountId,
    expectedAccountAddress: trackedPayRouteFacts?.accountAddress,
    areFactsCurrent: isFactsCurrent(),
    loanAccount,
    typedAmount: activeHandoff || missingOpenedRoute ? '' : rawCollateralAmount,
    isLocked: isTransferHeld,
    canQuoteBridge: usesWays,
    startKey: startPayKey,
    startWalletKey: draftOwnerScope ?? trustedFreshPayScope,
    markets,
  });
  const isHandoffVerified = Boolean(
    activeHandoff &&
    payWith.fundingKey === activeHandoff.receipt.scope &&
    payWith.fundedReceipt?.scope === activeHandoff.receipt.scope &&
    payWith.fundedReceipt.txId === activeHandoff.receipt.txId,
  );
  const isHandoffAwaitingVerification = Boolean(
    activeHandoff && !isHandoffVerified,
  );
  const isHandoffFundingCurrent = useCallback(() => {
    if (!activeHandoff || !isHandoffVerified) return false;
    const funding = getEarnFunding(activeHandoff.receipt.scope);
    return (
      funding?.status === 'funded' &&
      funding.txId === activeHandoff.receipt.txId
    );
  }, [activeHandoff, isHandoffVerified]);
  const collateralAmount =
    missingOpenedRoute || isHandoffAwaitingVerification
      ? ''
      : rawCollateralAmount;
  useEffect(() => {
    if (
      activeHandoff &&
      isHandoffVerified &&
      !collateralInputs.has(walletScope)
    ) {
      setCollateralAmount(activeHandoff.amount);
    }
  }, [
    activeHandoff,
    collateralInputs,
    isHandoffVerified,
    setCollateralAmount,
    walletScope,
  ]);
  const { payToken } = payWith;
  const wrappedFundingToken = activeHandoff
    ? undefined
    : payWith.wrappedFundingToken;
  // Paid with another token, or from another network: a swap or a bridge
  // brings the collateral first. Once it has, the box holds the collateral
  // itself
  const isSwapping = payWith.isSwapping && !activeHandoff;
  let conversion: Exclude<ILoanPayPath, 'direct'> | undefined;
  if (isSwapping) {
    conversion = payWith.isBridging ? 'bridge' : 'swap';
  }
  // One unit of what pays, in the currency the markets answer in
  const payPrice = (() => {
    const usd = new BigNumber(payToken?.priceUsd ?? '');
    if (!isSwapping || !usd.isFinite() || usd.lte(0)) {
      return undefined;
    }
    const converted = new BigNumber(
      convertFiat({
        value: usd,
        sourceCurrency: USD_CURRENCY_ID,
        targetCurrency: currencyInfo.id,
        currencyMap,
      }),
    );
    return converted.isFinite() && converted.gt(0)
      ? converted.toNumber()
      : undefined;
  })();

  // The prices the boxes go by: the picked market's, else the first known
  const priceRoute = useMemo(() => {
    const withPrices = (item?: ILoanRoute) => {
      const facts = item ? byRoute.get(item.key) : undefined;
      return item && facts?.collateralPrice && facts?.borrowPrice
        ? { route: item, facts }
        : undefined;
    };
    const picked = withPrices(pickedRoute);
    return keepOpenedRoute
      ? picked
      : (picked ?? routes.map(withPrices).find(Boolean));
  }, [byRoute, keepOpenedRoute, pickedRoute, routes]);
  const borrowDecimals = payRoute?.borrow.decimals ?? 6;
  // The prices the bar's loan goes by (LOANS-26)
  const barPriceRoute = useMemo(
    () =>
      pickLoanBarPrices({
        routes,
        byRoute,
        heldKey: slideRouteKey,
        pickedKey,
        fallback: priceRoute,
      }),
    [byRoute, pickedKey, priceRoute, routes, slideRouteKey],
  );
  // The token the box is in: what pays, or the collateral itself
  const boxSymbol =
    isSwapping || Boolean(wrappedFundingToken)
      ? (payToken?.token.symbol ?? '')
      : (payRoute?.collateral.symbol ?? '');
  // What the box puts in, in the currency: the swap's estimate where it is
  // quoted (what it brings, at the market's price), else at the pay token's
  // price; the collateral's own at its market's price
  const typedValue = (() => {
    const typed = toBigNumber(collateralAmount);
    if (!typed.gt(0)) {
      return 0;
    }
    if (isSwapping) {
      if (payWith.estimatedSupply && payRouteFacts?.collateralPrice) {
        return toBigNumber(payWith.estimatedSupply)
          .times(payRouteFacts.collateralPrice)
          .toNumber();
      }
      return payPrice ? typed.times(payPrice).toNumber() : 0;
    }
    const price =
      payRouteFacts?.collateralPrice ?? priceRoute?.facts.collateralPrice;
    return price ? typed.times(price).toNumber() : 0;
  })();
  // The collateral each market takes in for it: what the swap or the bridge
  // brings for the market Pay with pays into (the collateral itself bridged
  // from another network arrives less the bridge's cost); the amount itself
  // in the box's own token; the same value in its token for the others, so
  // the markets compare the same plan
  const supplyAmountOf = useCallback(
    (item?: ILoanRoute) => {
      if (!item || !toBigNumber(collateralAmount).gt(0)) {
        return '';
      }
      if (isSwapping && item.key === payRoute?.key && payWith.estimatedSupply) {
        return payWith.estimatedSupply;
      }
      if (boxSymbol && isSameLoanAsset(item.collateral.symbol, boxSymbol)) {
        return collateralAmount;
      }
      const price = byRoute.get(item.key)?.collateralPrice;
      if (!price || !typedValue) {
        return '';
      }
      return new BigNumber(typedValue)
        .div(price)
        .decimalPlaces(
          Math.min(item.collateral.decimals, 8),
          BigNumber.ROUND_DOWN,
        )
        .toFixed();
    },
    [
      boxSymbol,
      byRoute,
      collateralAmount,
      isSwapping,
      payRoute?.key,
      payWith.estimatedSupply,
      typedValue,
    ],
  );
  const newCollateralValue = typedValue;
  // What the typed supply adds to what backs a loan in a market: nothing
  // while that market's collateral switch is off
  const backingOf = (facts?: { collateralOff?: boolean }) =>
    facts?.collateralOff ? 0 : newCollateralValue;
  // A target LTV is a preference. The market may lend less than that
  // even below the risk cap. Only bar-generated amounts can be reduced.
  const loanAtRouteLtv = (
    targetRoute: ILoanRoute,
    facts: ILoanRouteFacts,
    ltv: number,
  ) => {
    const { availableAmount } = getLoanRouteMetrics({
      route: targetRoute,
      facts,
      collateralAmount: supplyAmountOf(targetRoute),
      borrowAmount: '',
    });
    if (availableAmount === undefined) return '';
    return getLoanForPositionLtv({
      ltv,
      collateralValue: facts.collateralValue,
      debtValue: facts.debtValue,
      newCollateralValue: backingOf(facts),
      borrowPrice: facts.borrowPrice,
      decimals: targetRoute.borrow.decimals,
      availableAmount,
    });
  };
  // The loan as typed, or as the bar was moved to; none otherwise, a supply
  // alone
  const borrowAmount =
    typedBorrow ??
    (draggedLtv !== undefined && barPriceRoute?.facts
      ? loanAtRouteLtv(barPriceRoute.route, barPriceRoute.facts, draggedLtv)
      : '');
  const hasCollateral = toBigNumber(collateralAmount).gt(0);
  const hasLoan = toBigNumber(borrowAmount).gt(0);
  // A positive slider target can precede the supply. Missing risk terms
  // must not turn that draft into an actionable supply-only plan.
  const isSupplyAlone = hasCollateral && !hasLoan && !draggedLtv;
  // Until a loan is typed or the bar moved, the markets compare the pair at
  // the Loans list's reference loan, not at none
  const isReferencePlan = !hasLoan && draggedLtv === undefined;
  // Before amounts are typed the plan sits at the bar's LTV: none until it
  // is moved
  const previewLtv = draggedLtv ?? 0;
  const ltvStage = typedBorrow ? undefined : previewLtv;

  const rankedItems = useMemo<ILoanRouteItem[]>(
    () =>
      rankLoanRoutes(
        routes.map((item) => {
          const facts = byRoute.get(item.key);
          return {
            route: item,
            facts,
            metrics: getLoanCardMetrics({
              route: item,
              facts,
              collateralAmount: supplyAmountOf(item),
              borrowAmount,
              ltvStage,
              isReference: isReferencePlan,
            }),
          };
        }),
      ),
    [borrowAmount, byRoute, isReferencePlan, ltvStage, routes, supplyAmountOf],
  );
  // A drag re-ranks the markets once it ends, not under the pointer
  const items = useMemo(() => {
    if (!isSliding) {
      return rankedItems;
    }
    const order = slideOrderRef.current;
    const at = (key: string) => {
      const index = order.indexOf(key);
      return index < 0 ? order.length : index;
    };
    return rankedItems.toSorted((a, b) => at(a.route.key) - at(b.route.key));
  }, [isSliding, rankedItems]);
  const pickedItem = items.find((item) => item.route.key === pickedKey);
  // What a market's reason stops: any loan, and a supply alone only where
  // the account can't use the network
  const stopsPlan = (block?: ILoanRouteBlock) =>
    isLoanPlanStopped(block, isSupplyAlone);
  // How Pay with pays for a market's collateral: as it is, or after a swap
  // or a bridge
  const { payTokenFor } = payWith;
  const payPathOf = useCallback(
    (item: ILoanRoute): ILoanPayPath => {
      if (byRoute.get(item.key)?.hasAccount === false) return 'direct';
      const token = payTokenFor(item.collateral.symbol, item.market.networkId);
      const wrapped = getLoanWrappedFundingToken({
        route: item,
        payToken: token,
        accountId: byRoute.get(item.key)?.networkAccountId,
        markets,
      });
      return getLoanPayPathForToken({
        route: item,
        payToken: token,
        wrappedFundingToken: wrapped,
      });
    },
    [byRoute, markets, payTokenFor],
  );
  // The wallet pays with the collateral there: no swap or bridge first
  const paysDirectly = (item: ILoanRouteItem) =>
    Boolean(
      payTokenFor(item.route.collateral.symbol, item.route.market.networkId),
    ) && payPathOf(item.route) === 'direct';
  // Unpicked, the check goes to the best market Pay with pays directly
  // (the wallet's largest holding of the collateral is there), else to the
  // best one: one that lends the pair first, then one that takes a supply
  // alone
  const usableItem = pickUsableLoanItem(items, { paysDirectly, stopsPlan });
  const isPickListed = Boolean(pickedRoute);
  const startMarketItem =
    startMarketKey && !isPickListed
      ? pickUsableLoanItem(items, {
          paysDirectly,
          stopsPlan,
          marketKey: startMarketKey,
        })
      : undefined;
  const isPickClosed =
    isFactsLoaded &&
    pickedItem?.metrics.block?.kind === 'borrowable' &&
    stopsPlan(pickedItem?.metrics.block);
  const selected = keepOpenedRoute
    ? pickedItem
    : ((isPickClosed ? usableItem : undefined) ??
      pickedItem ??
      startMarketItem ??
      usableItem ??
      items[0]);
  // With no market picked, the best one is checked once every market's
  // figures are in, and the wallet's tokens (which market Pay with pays
  // directly), and stays checked: typing never moves the check to another
  // market or network. One it can't take any more shows why
  const autoPickKey =
    !keepOpenedRoute &&
    (!isPickListed || isPickClosed) &&
    isFactsLoaded &&
    payWith.isLoaded
      ? selected?.route.key
      : undefined;
  useEffect(() => {
    if (autoPickKey) {
      setPickedRouteKeys((current) => {
        if (current.has(walletScope) && current.get(walletScope) !== pickedKey)
          return current;
        return new Map(current).set(walletScope, autoPickKey);
      });
      setStartMarketKey(undefined);
    }
  }, [autoPickKey, pickedKey, walletScope]);
  const selectedRoute = selected?.route;
  const isCurrentMarketList = useCallback(
    () =>
      Boolean(
        isMarketsLoaded &&
        (!isListGenerationCurrent || isListGenerationCurrent(listGeneration)) &&
        selectedRoute &&
        isPublicMarketCurrent(selectedRoute.market),
      ),
    [
      isListGenerationCurrent,
      isMarketsLoaded,
      isPublicMarketCurrent,
      listGeneration,
      selectedRoute,
    ],
  );
  const selectedFacts = selected?.facts;
  // What a let-go of the bar (or a key on it) writes in the box: the loan at
  // the prices of the market whose bar it is, the one held while dragged;
  // another market's only while none is checked (LOANS-26)
  let ltvRoute: { route: ILoanRoute; facts?: ILoanRouteFacts } | undefined =
    priceRoute;
  if (slideRouteKey) {
    ltvRoute = barPriceRoute;
  } else if (selectedRoute) {
    ltvRoute = { route: selectedRoute, facts: selectedFacts };
  }
  const ltvFacts = ltvRoute?.facts;
  const sliderRoute = ltvRoute?.route;
  loanAtLtvRef.current =
    sliderRoute &&
    ltvFacts?.borrowPrice &&
    ltvFacts.collateralValue + backingOf(ltvFacts) > 0
      ? (ltv: number) => loanAtRouteLtv(sliderRoute, ltvFacts, ltv)
      : undefined;
  const trackedSelectedFacts =
    (selectedFacts?.networkAccountId && selectedFacts.accountAddress
      ? selectedFacts
      : undefined) ??
    (selectedRoute && trackingByRoute.get(selectedRoute.key));
  const currentHandoffScope = JSON.stringify([
    loanAccount.accountId,
    loanAccount.indexedAccountId,
    selectedFacts?.networkAccountId,
    selectedRoute?.key,
  ]);
  if (handoffReadScope.current !== currentHandoffScope) {
    handoffReadScope.current = currentHandoffScope;
    handoffReadRevision.current += 1;
  }
  const isSupplyRefreshPending = Boolean(
    supplyRefresh &&
    selectedRoute?.key === supplyRefresh.routeKey &&
    loanAccount.accountId === supplyRefresh.accountId &&
    loanAccount.indexedAccountId === supplyRefresh.indexedAccountId &&
    (!selectedFacts ||
      selectedFacts.networkAccountId === supplyRefresh.networkAccountId) &&
    (factsRevision < supplyRefresh.revision ||
      !selectedFacts ||
      supplyRefresh.sourcePending),
  );
  const wrappedWalletBalance = selectedFacts?.wrappedWalletBalance;
  const verifiedWrappedBalance =
    !isSupplyRefreshPending &&
    selectedRoute?.key === payRoute?.key &&
    wrappedFundingToken &&
    wrappedWalletBalance?.address.toLowerCase() ===
      wrappedFundingToken.address.toLowerCase()
      ? wrappedWalletBalance.amount
      : undefined;
  const isWrappedBalancePending = Boolean(
    wrappedFundingToken && verifiedWrappedBalance === undefined,
  );
  const selectedWindowScope = useEarnWindowScope({
    accountId: selectedFacts?.networkAccountId,
    indexedAccountId: loanAccount.indexedAccountId,
    networkId: selectedRoute?.market.networkId,
  });
  // What the plan as typed does in the picked market: the form's own
  // figures, whatever loan the cards compare at
  const planMetrics = selectedRoute
    ? getLoanRouteMetrics({
        route: selectedRoute,
        facts: selectedFacts,
        collateralAmount: supplyAmountOf(selectedRoute),
        borrowAmount,
        ltvStage,
      })
    : undefined;
  const planBlock = planMetrics?.block;
  // The market doesn't lend the token to the account (or the account can't
  // use the network): no loan to plan there, the bar holds still
  const isLendClosed = isLendingClosed(planBlock);
  // Nothing to show of the plan: it can't go in at all. A supply alone
  // still goes in where only the loan is closed
  const isClosed = isLendClosed && stopsPlan(planBlock);

  const handleDone = useCallback((info: ILoanRunDone) => {
    setDone(info);
  }, []);
  const isLoanOwnerVerified = useCallback(
    () =>
      Boolean(
        isFactsCurrent() &&
        selectedFacts?.networkAccountId &&
        selectedFacts.accountAddress,
      ),
    [
      isFactsCurrent,
      selectedFacts?.accountAddress,
      selectedFacts?.networkAccountId,
    ],
  );
  const run = useLoanRouterRun({
    route: selectedRoute,
    networkAccountId: trackedSelectedFacts?.networkAccountId,
    expectedAccountAddress: trackedSelectedFacts?.accountAddress,
    isOwnerVerified: isLoanOwnerVerified,
    onDone: handleDone,
  });
  const isBorrowOnlyContinuation =
    Boolean(run.fundedSupplyAmount) &&
    (run.phase === 'idle' || run.phase === 'borrowReady');
  if (isBorrowOnlyContinuation && collateralAmount !== '') {
    setCollateralAmount('');
  }
  // What a swap brought, until the press goes on with it by itself
  const isHandoffPending = Boolean(
    activeHandoff?.autoStart &&
    activeHandoff.isSendCurrent() &&
    isHandoffVerified &&
    run.phase === 'idle',
  );
  const isPressRunning =
    run.isRunning ||
    payWith.isSwapRunning ||
    isPressPending ||
    isHandoffPending;
  // Nothing changes while a press runs: the swap, then the steps after it
  const isFormBusy =
    isPressRunning || isSupplyRefreshPending || isCreatingAddress;
  const isLocked = isFormBusy || isTransferHeld;
  const headerLocked = useRef(isLocked);
  const isHistoryLocked = isLocked;
  const historyLocked = useRef(isHistoryLocked);
  useLayoutEffect(() => {
    headerLocked.current = isLocked;
    historyLocked.current = isHistoryLocked;
    if (isLocked) {
      assetOpenRevision.current += 1;
      assetOpenPending.current = false;
    }
  }, [isHistoryLocked, isLocked]);

  // A supply that went in without its loan: the collateral now counts in
  // the market, so the form goes on with the loan alone
  const { phase, pendingPlan, reset: resetRun } = run;
  const handledPendingRef = useRef<ILoanRunPlan | undefined>(undefined);
  useEffect(() => {
    if (
      phase !== 'borrowReady' ||
      !pendingPlan ||
      handledPendingRef.current === pendingPlan
    ) {
      return;
    }
    handledPendingRef.current = pendingPlan;
    setCollateralAmount('');
    setTypedBorrow(pendingPlan.borrowAmount);
    setDraggedLtv(undefined);
    resetRun();
    void refresh();
  }, [
    pendingPlan,
    phase,
    refresh,
    resetRun,
    setCollateralAmount,
    setDraggedLtv,
    setTypedBorrow,
  ]);

  const collateralToken = selectedRoute?.collateral;
  const borrowToken = selectedRoute?.borrow;
  const findSelectToken = (tokens: typeof supplyTokens, pick: IEarnAssetPick) =>
    pick.kind === 'token'
      ? tokens.find((item) => isSameSymbol(item.symbol, pick.symbol))
      : undefined;
  const collateralLogo =
    collateralToken?.logoURI ??
    findSelectToken(supplyTokens, collateralPick)?.logoURI;
  const borrowLogo =
    borrowToken?.logoURI ?? findSelectToken(borrowTokens, borrowPick)?.logoURI;
  const borrowSymbol =
    borrowToken?.symbol ??
    (borrowPick.kind === 'token' ? borrowPick.symbol : '');
  const networkLogoURI = selectedRoute?.market.network.logoURI;
  // The box's token carries its network: what pays, from wherever it is.
  // A network the server's list brings (Robinhood Chain) is on no market
  // and not in the app's preset list, so the network service is asked
  const payNetworkId = isSwapping ? payToken?.networkId : undefined;
  const listedPayNetwork = findLoanNetwork(loanNetworkById, payNetworkId);
  const hasListedPayNetwork = Boolean(listedPayNetwork);
  const { result: servedPayNetwork } = usePromiseResult(
    async () =>
      payNetworkId && !hasListedPayNetwork
        ? backgroundApiProxy.serviceNetwork.getNetworkSafe({
            networkId: payNetworkId,
          })
        : undefined,
    [hasListedPayNetwork, payNetworkId],
  );
  const payNetworkLogoURI =
    listedPayNetwork?.logoURI ??
    (servedPayNetwork?.id === payNetworkId
      ? servedPayNetwork?.logoURI
      : undefined);
  const boxNetworkLogoURI = isSwapping ? payNetworkLogoURI : networkLogoURI;
  // What the box can take: the pay token's balance, or the collateral's,
  // with what a swap or a bridge just brought until the market's figures
  // count it
  const payBalance = wrappedFundingToken
    ? verifiedWrappedBalance
    : payToken?.amount;
  const boxBalance =
    isSwapping || wrappedFundingToken
      ? payBalance
      : maxBalance(
          selectedFacts?.walletBalance,
          activeHandoff &&
            isHandoffVerified &&
            activeHandoff.routeKey === selectedRoute?.key
            ? activeHandoff.balance
            : undefined,
        );
  const boxDecimals =
    isSwapping || wrappedFundingToken
      ? (payToken?.token.decimals ?? 8)
      : (collateralToken?.decimals ?? 8);
  const loanDecimals = borrowToken?.decimals ?? borrowDecimals;
  // A token with fewer decimals takes the amounts cut to them, as typing
  // them would (LOANS-24). An amount that fits is left as it is, so one that
  // came in while the box was locked, or from a draft, is cut too
  useEffect(() => {
    if (isLocked) return;
    const cut = cutLoanAmount(collateralAmount, boxDecimals);
    if (cut !== collateralAmount) setCollateralAmount(cut);
  }, [boxDecimals, collateralAmount, isLocked, setCollateralAmount]);
  useEffect(() => {
    if (isLocked || typedBorrow === undefined) return;
    const cut = cutLoanAmount(typedBorrow, loanDecimals);
    if (cut !== typedBorrow) setTypedBorrow(cut);
  }, [isLocked, loanDecimals, setTypedBorrow, typedBorrow]);

  // The box's value: at what pays's price, or the collateral's
  const boxUnitPrice = isSwapping
    ? payPrice
    : priceRoute?.facts.collateralPrice;
  const collateralValue =
    boxUnitPrice !== undefined
      ? toBigNumber(collateralAmount).times(boxUnitPrice)
      : undefined;
  const borrowValue =
    priceRoute?.facts.borrowPrice !== undefined
      ? toBigNumber(borrowAmount).times(priceRoute.facts.borrowPrice)
      : undefined;

  // ---------- The two boxes ----------

  const handleCollateralChange = useCallback(
    (text: string) => {
      // As many decimals as the box's token takes (LOANS-24)
      const value = fillLeadingZero(text);
      if (
        isBorrowOnlyContinuation ||
        !validateAmountInputForStaking(value, boxDecimals)
      )
        return;
      cancelHandoffAutoStart();
      setCollateralAmount(value);
    },
    [
      boxDecimals,
      cancelHandoffAutoStart,
      isBorrowOnlyContinuation,
      setCollateralAmount,
    ],
  );
  const handleCollateralStage = useCallback(
    (percent: number) => {
      if (!boxBalance || isBorrowOnlyContinuation) {
        return;
      }
      cancelHandoffAutoStart();
      setCollateralAmount(shareOf(boxBalance, percent, boxDecimals));
    },
    [
      boxBalance,
      boxDecimals,
      cancelHandoffAutoStart,
      isBorrowOnlyContinuation,
      setCollateralAmount,
    ],
  );
  // Paid with the network's coin, Max keeps the fees of the swap and of the
  // steps after it
  const directSupplyToken = wrappedFundingToken ?? collateralToken;
  const isDirectNativeSupply =
    !isSwapping && Boolean(directSupplyToken && !directSupplyToken.address);
  const isPayBalanceCurrent = payWith.isPayBalanceCurrent;
  const payMax = payWith.payMax;
  const nativeReserveGas = payWith.nativeReserveGas;
  const isNativeReserveReady = payWith.isNativeReserveReady;
  const handleCollateralMax = useCallback(() => {
    if (
      !boxBalance ||
      isBorrowOnlyContinuation ||
      (isSwapping && !isPayBalanceCurrent()) ||
      (isSwapping && payMax === undefined) ||
      (isDirectNativeSupply &&
        toBigNumber(boxBalance).gt(0) &&
        isNativeReserveReady === false)
    ) {
      return;
    }
    cancelHandoffAutoStart();
    if (isSwapping && payMax !== undefined) {
      setCollateralAmount(payMax);
      return;
    }
    if (isDirectNativeSupply) {
      setCollateralAmount(
        getEarnSwapPayMax({
          balance: boxBalance,
          isNative: true,
          reserveGas: nativeReserveGas,
          decimals: Math.min(boxDecimals, 8),
        }),
      );
      return;
    }
    setCollateralAmount(shareOf(boxBalance, 100, boxDecimals));
  }, [
    boxBalance,
    boxDecimals,
    cancelHandoffAutoStart,
    isDirectNativeSupply,
    isNativeReserveReady,
    isSwapping,
    isBorrowOnlyContinuation,
    nativeReserveGas,
    payMax,
    isPayBalanceCurrent,
    setCollateralAmount,
  ]);
  // A typed loan is the plan, an emptied box none: the bar follows either
  const handleBorrowChange = useCallback(
    (text: string) => {
      const value = fillLeadingZero(text);
      if (!validateAmountInputForStaking(value, loanDecimals)) return;
      cancelHandoffAutoStart();
      setTypedBorrow(value);
      setDraggedLtv(undefined);
    },
    [cancelHandoffAutoStart, loanDecimals, setDraggedLtv, setTypedBorrow],
  );
  // Where the bar starts (what is borrowed in the market already), read at
  // the press
  const ltvStartRef = useRef(0);
  const handleLtvChange = useCallback(
    (ltv: number, isFinal: boolean) => {
      cancelHandoffAutoStart();
      // At the start there is no loan: kept as none, not as the LTV the start
      // sat at, so a price move can't make one up
      const value = ltv <= ltvStartRef.current + 1e-9 ? 0 : ltv;
      const loanAt = loanAtLtvRef.current;
      // At Max LTV the loan is what the Borrow box says is available, to its
      // last place, not a rounded amount a hair under it
      const cap = ltvCapRef.current;
      const available = availableRef.current;
      if (loanAt && cap !== undefined && available && value >= cap - 1e-9) {
        setTypedBorrow(available);
        setDraggedLtv(undefined);
        return;
      }
      // Let go, the loan the bar set is the plan, as if typed: a price move or
      // more collateral then moves the bar, not the amount. With nothing to
      // borrow against yet, the bar stays the LTV the loan follows once
      // collateral is typed
      if (isFinal && loanAt) {
        setTypedBorrow(value > 0 ? loanAt(value) : '');
        setDraggedLtv(undefined);
        setSlideRouteKey(undefined);
        return;
      }
      setTypedBorrow(undefined);
      setDraggedLtv(value);
    },
    [cancelHandoffAutoStart, setDraggedLtv, setTypedBorrow],
  );
  const handleSlideStart = useCallback(() => {
    slideOrderRef.current = items.map((item) => item.route.key);
    setSlideRouteKey(selectedRoute?.key);
    setIsSliding(true);
  }, [items, selectedRoute?.key]);
  const handleSlideEnd = useCallback(() => {
    setIsSliding(false);
    setSlideRouteKey(undefined);
  }, []);
  // Another market keeps the amounts, so the markets compare the same loan:
  // one the bar set stays as it is, and the bar shows it in that market
  const handlePickRoute = useCallback(
    (key: string) => {
      if (headerLocked.current) return;
      if (
        typedBorrow === undefined &&
        draggedLtv !== undefined &&
        borrowAmount
      ) {
        setTypedBorrow(borrowAmount);
        setDraggedLtv(undefined);
      }
      clearActiveHandoff();
      setPickedKey(key);
    },
    [
      borrowAmount,
      clearActiveHandoff,
      draggedLtv,
      setDraggedLtv,
      setPickedKey,
      setTypedBorrow,
      typedBorrow,
    ],
  );

  // The box keeps its value when another market moves Pay with to another
  // token (another network): the same plan in the new token. A pick in Pay
  // with's picker starts it over instead
  const boxNetworkId = isSwapping
    ? payToken?.networkId
    : payRoute?.market.networkId;
  const boxTokenKey = `${boxNetworkId ?? ''}|${boxSymbol}`;
  const boxPrice = isSwapping ? payPrice : payRouteFacts?.collateralPrice;
  const boxCurrencyId = currencyInfo.id;
  // Set as the box takes what a payment across landed: the collateral
  // itself, kept as it came
  const landedHandOverRef = useRef(false);
  // The box as last seen, its price kept current while the token stays
  const lastBoxRef = useRef({
    walletScope,
    key: boxTokenKey,
    symbol: boxSymbol,
    price: boxPrice,
    currencyId: boxCurrencyId,
  });
  useEffect(() => {
    // A missing pair isn't a new payment currency. Keep the last known
    // token so a different payer on recovery still gets converted or reset.
    if (missingOpenedRoute) return;
    const last = lastBoxRef.current;
    lastBoxRef.current = {
      walletScope,
      key: boxTokenKey,
      symbol: boxSymbol,
      price: boxPrice,
      currencyId: boxCurrencyId,
    };
    // Another wallet's box holds that wallet's own draft, in its own token
    if (last.walletScope !== walletScope || last.key === boxTokenKey) {
      return;
    }
    // What a payment across brought is the collateral, not a value to work
    // out again in it (12-10)
    if (landedHandOverRef.current) {
      landedHandOverRef.current = false;
      return;
    }
    // A box whose token wasn't known yet (the markets still loading, as when
    // the window reopens with its amount) keeps that amount. So does what a
    // swap or a bridge brought: it came in as the collateral, not as a value
    // to work out again in it. A run holds its amount
    if (
      isLocked ||
      activeHandoff ||
      !last.symbol ||
      !toBigNumber(collateralAmount).gt(0)
    ) {
      return;
    }
    if (isSameLoanAsset(last.symbol, boxSymbol)) {
      return;
    }
    // Both prices in the same currency, or the plan can't be carried over
    if (last.price && boxPrice && last.currencyId === boxCurrencyId) {
      setCollateralAmount(
        cutLoanAmount(
          toBigNumber(collateralAmount)
            .times(last.price)
            .div(boxPrice)
            .precision(6, BigNumber.ROUND_DOWN)
            .toFixed(),
          boxDecimals,
        ),
      );
      return;
    }
    setCollateralAmount('');
  }, [
    activeHandoff,
    boxCurrencyId,
    boxDecimals,
    boxPrice,
    boxSymbol,
    boxTokenKey,
    collateralAmount,
    isLocked,
    missingOpenedRoute,
    setCollateralAmount,
    walletScope,
  ]);

  // The picks, in the shared selector over the window. Either side's network
  // (or All Networks) becomes both sides'
  const handleCollateralPick = useCallback(
    (pick: IEarnAssetPick) => {
      if (headerLocked.current) return;
      setCollateralPick(scopeLoanPick(pick));
      setCollateralAmount('');
      clearActiveHandoff();
      setPickedKey(undefined);
      payWith.setPickedKey(undefined);
      resetLoan();
      const current = changeLoanPickNetwork(borrowPick, pick.networkId);
      const nextBorrow =
        pickLoanBorrowPick({
          borrowReserveKey,
          markets,
          directoryRouteKey,
          collateral: pick,
          current,
          stableSymbols,
          networkId: pick.networkId,
        }) ?? current;
      setBorrowPick(scopeLoanPick(nextBorrow));
      const autoLeadNetworkId = pick.networkId
        ? undefined
        : getLoanStartNetworkId({ collateral: pick, borrow: nextBorrow });
      setScopeNetworkId(
        pick.networkId ?? autoLeadNetworkId,
        Boolean(autoLeadNetworkId),
      );
    },
    [
      borrowPick,
      borrowReserveKey,
      clearActiveHandoff,
      directoryRouteKey,
      markets,
      payWith,
      resetLoan,
      setCollateralAmount,
      setCollateralPick,
      setBorrowPick,
      setPickedKey,
      setScopeNetworkId,
      stableSymbols,
    ],
  );
  // A loan typed in one token means nothing in another. The borrow list
  // offers a network only where a market takes the collateral too
  const handleBorrowPick = useCallback(
    (pick: IEarnAssetPick) => {
      if (headerLocked.current) return;
      const autoLeadNetworkId = pick.networkId
        ? undefined
        : getLoanStartNetworkId({ collateral: collateralPick, borrow: pick });
      setScopeNetworkId(
        pick.networkId ?? autoLeadNetworkId,
        Boolean(autoLeadNetworkId),
      );
      setBorrowPick(scopeLoanPick(pick));
      setCollateralPick(
        scopeLoanPick(changeLoanPickNetwork(collateralPick, pick.networkId)),
      );
      clearActiveHandoff();
      setPickedKey(undefined);
      resetLoan();
    },
    [
      clearActiveHandoff,
      collateralPick,
      setCollateralPick,
      resetLoan,
      setBorrowPick,
      setPickedKey,
      setScopeNetworkId,
    ],
  );
  // The header's network field: where the collateral can be supplied. A
  // network picked there is the collateral's, as one picked in its list
  const collateralNetworks = useMemo(
    () =>
      listAssetPickNetworks({
        pick: collateralPick,
        tokens: supplyTokens,
        purpose: 'loanSupply',
      }).networks,
    [collateralPick, supplyTokens],
  );
  // A network filter is the same window with fewer cards: the amounts and
  // Pay with stay, the loan unless its token changes, and the picked market
  // unless the filter hides it (LOANS-21)
  const handleNetworkPick = useCallback(
    (networkId?: string, isAutoLead = false) => {
      if (headerLocked.current) return;
      setScopeNetworkId(networkId, isAutoLead);
      const nextCollateral = scopeLoanPick(
        changeLoanPickNetwork(collateralPick, networkId),
      );
      setCollateralPick(nextCollateral);
      const current = changeLoanPickNetwork(borrowPick, networkId);
      const nextBorrow = scopeLoanPick(
        pickLoanBorrowPick({
          borrowReserveKey,
          markets,
          directoryRouteKey,
          collateral: nextCollateral,
          current,
          stableSymbols,
          networkId,
        }) ?? current,
      );
      setBorrowPick(nextBorrow);
      if (!isSameAssetPickAsset(borrowPick, nextBorrow)) resetLoan();
      const isLeadAlone = isLeadLoanAlone({
        collateral: nextCollateral,
        borrow: nextBorrow,
        networkId,
        openedKey: isAutoLead ? undefined : activeOpenedRouteKey,
      });
      if (
        networkId &&
        pickedKey &&
        (pickedRoute?.market.networkId !== networkId ||
          (isLeadAlone && !isLeadLoanMarket(pickedRoute.market)))
      ) {
        clearActiveHandoff();
        setPickedKey(undefined);
      }
    },
    [
      activeOpenedRouteKey,
      borrowPick,
      borrowReserveKey,
      clearActiveHandoff,
      collateralPick,
      directoryRouteKey,
      markets,
      pickedKey,
      pickedRoute,
      resetLoan,
      setBorrowPick,
      setCollateralPick,
      setPickedKey,
      setScopeNetworkId,
      stableSymbols,
    ],
  );
  // A pair that failed is still in the lists: its network's entry names it
  const failedReserveMarkets = useMemo(
    () =>
      markets.filter((entry) => entry.reservesUnavailable && !entry.listing),
    [markets],
  );
  const openSelect = useCallback(
    (side: 'supply' | 'borrow') => {
      if (headerLocked.current) return;
      const isSupply = side === 'supply';
      if (isSupply && wallet.isExternalOwner && !wallet.isLoaded) return;
      if (isExternalLoan && (!ownerReady || !isOwnerCurrent())) return;
      const externalOwner =
        isExternalLoan && owner.ownerToken
          ? {
              token: owner.ownerToken,
              revision: owner.validationRevision,
              isCurrent: isOwnerCurrent,
              verifyCurrent: owner.verifyCurrent,
              subscribe: owner.subscribe,
            }
          : undefined;
      const open = () => {
        if (headerLocked.current) return;
        navigation.pushModal(EModalRoutes.StakingModal, {
          screen: EModalStakingRoutes.EarnRouterAssetSelect,
          params: {
            purpose: isSupply ? 'loanSupply' : 'loanBorrow',
            title: intl.formatMessage({
              id: isSupply
                ? ETranslations.defi_supply
                : ETranslations.global_borrow,
            }),
            tokens: isSupply ? supplyTokens : borrowTokens,
            networks: isSupply ? supplyNetworks : borrowNetworks,
            incompleteCatalogNetworks: failedReserveMarkets.map(
              ({ market }) => market.networkId,
            ),
            getContractBalance: (id, address) =>
              getEarnContractBalance(wallet.networkGroups, id, address),
            selected: isSupply ? collateralScoped : borrowScoped,
            externalOwner,
            onSelect: (pick: IEarnAssetPick) => {
              if (externalOwner && !externalOwner.isCurrent()) return;
              if (isSupply) handleCollateralPick(pick);
              else handleBorrowPick(pick);
            },
          },
        });
      };
      if (externalOwner) {
        if (assetOpenPending.current || !screenNavigation.isFocused()) return;
        assetOpenPending.current = true;
        assetOpenRevision.current += 1;
        const requestRevision = assetOpenRevision.current;
        void (async () => {
          try {
            if (
              !externalOwner.isCurrent() ||
              !(await externalOwner.verifyCurrent()) ||
              !externalOwner.isCurrent() ||
              !assetOwnerPageMounted.current ||
              !screenNavigation.isFocused() ||
              requestRevision !== assetOpenRevision.current
            )
              return;
            open();
          } finally {
            if (requestRevision === assetOpenRevision.current)
              assetOpenPending.current = false;
          }
        })();
      } else {
        open();
      }
    },
    [
      borrowNetworks,
      borrowScoped,
      borrowTokens,
      collateralScoped,
      failedReserveMarkets,
      handleBorrowPick,
      handleCollateralPick,
      intl,
      isExternalLoan,
      isOwnerCurrent,
      navigation,
      owner.ownerToken,
      owner.validationRevision,
      owner.verifyCurrent,
      owner.subscribe,
      ownerReady,
      screenNavigation,
      supplyNetworks,
      supplyTokens,
      wallet.networkGroups,
      wallet.isExternalOwner,
      wallet.isLoaded,
    ],
  );
  const catalogError = Boolean(hasListError || failedReserveMarkets.length);
  const isPickCatalogReady = useCallback(
    (side: 'supply' | 'borrow') => {
      const tokens = side === 'supply' ? supplyTokens : borrowTokens;
      return (
        isMarketsLoaded &&
        !hasListError &&
        (!failedReserveMarkets.length || tokens.length > 0) &&
        !(wallet.isExternalOwner && !wallet.isLoaded && side === 'supply')
      );
    },
    [
      borrowTokens,
      hasListError,
      isMarketsLoaded,
      failedReserveMarkets.length,
      supplyTokens,
      wallet.isExternalOwner,
      wallet.isLoaded,
    ],
  );
  const { pending: pendingPick, request: requestPick } = useDeferredAssetSelect(
    {
      scope: walletScope,
      ready: isPickCatalogReady,
      open: openSelect,
    },
  );
  const openCollateralSelect = useCallback(
    () => requestPick('supply'),
    [requestPick],
  );
  const openBorrowSelect = useCallback(
    () => requestPick('borrow'),
    [requestPick],
  );
  // Pay with's own picker: Swap's, opening on the market's network with the
  // others beside it
  const handleOpenPayWith = useCallback(() => {
    if (isBorrowOnlyContinuation) return;
    payWith.openPicker((isNewToken) => {
      if (isNewToken) {
        setCollateralAmount('');
        clearActiveHandoff();
        resetLoan();
      }
    }, verifiedWrappedBalance);
  }, [
    isBorrowOnlyContinuation,
    clearActiveHandoff,
    payWith,
    resetLoan,
    setCollateralAmount,
    verifiedWrappedBalance,
  ]);

  // A pending send or a retained supply keeps its own progress and recovery.
  const needsAccount =
    selectedFacts?.hasAccount === false &&
    phase === 'idle' &&
    !isPressRunning &&
    !isSupplyRefreshPending &&
    !isTransferHeld &&
    !activeHandoff &&
    !run.fundedSupplyAmount &&
    !run.canReconcile &&
    !payWith.hasFundedSwap &&
    !payWith.canReconcileFunding;
  const isInsufficient =
    !needsAccount &&
    hasCollateral &&
    !isTransferHeld &&
    boxBalance !== undefined &&
    toBigNumber(collateralAmount).gt(boxBalance);

  // The most the picked market lends of the token with this collateral.
  // Where the account has nothing there yet, only once collateral is typed:
  // before, it would only say 0
  const availableToBorrow = (() => {
    const hasMarketCollateral = Boolean(
      selectedFacts &&
      (selectedFacts.collateralValue > 0 || selectedFacts.debtValue > 0),
    );
    if (
      needsAccount ||
      !selectedRoute ||
      (!hasMarketCollateral && !hasCollateral) ||
      isLendClosed ||
      !selectedFacts?.borrowPrice
    ) {
      return undefined;
    }
    return planMetrics?.availableAmount;
  })();

  // The swap's estimate under the Pay with box: the collateral it brings
  // (the last amount's, dimmed, while this one's is quoted), a dash before
  // an amount or with no route
  const supplyLine =
    isSwapping && hasCollateral && payWith.shownSupply && collateralToken
      ? `≈ ${numberFormat(payWith.shownSupply, { formatter: 'balance' })} ${
          collateralToken.symbol
        }`
      : '–';
  // Keep the payment draft in its own token while the box shows only
  // the collateral required by the market.
  const inputsUnavailable = needsAccount || missingOpenedRoute;
  const showCollateral = isBorrowOnlyContinuation || inputsUnavailable;
  let shownCollateralAmount = collateralAmount;
  if (showCollateral) shownCollateralAmount = '';
  else if (isHandoffAwaitingVerification && run.isRunning)
    shownCollateralAmount = rawCollateralAmount;
  // From another network no combined order runs (#312), and on non-EVM
  // networks such as Solana Kamino no EVM receipt proves a one-press swap:
  // the transfer is a step of its own, which the ways run for the whole
  // amount (12-10); the form then supplies what landed
  const isBridgeStep =
    !needsAccount &&
    conversion === 'bridge' &&
    hasCollateral &&
    !payWith.hasFundedSwap &&
    !run.fundedSupplyAmount;
  const isStandaloneTransferStep =
    isBridgeStep ||
    (!needsAccount &&
      conversion === 'swap' &&
      Boolean(payWith.isStandaloneSwap) &&
      hasCollateral &&
      !payWith.hasFundedSwap &&
      !run.fundedSupplyAmount);
  // A same-network swap whose delivered amount cannot be proven (EARN-02)
  const isSwapFundingUnavailable =
    payWith.isSwapFundingUnavailable &&
    hasCollateral &&
    !payWith.hasFundedSwap &&
    !run.fundedSupplyAmount;
  const marketNetworkId = selectedRoute?.market.networkId;
  // Without the ways row the bridge can't run here (LOANS-01): with nothing
  // held on the market's network, the line under Pay with says so; Pay with
  // stays open to pick what is there
  const noFundsNetworkName =
    isBridgeStep &&
    !usesWays &&
    !isBorrowOnlyContinuation &&
    payWith.isLoaded &&
    !payWith.payTokens.some(
      (item) =>
        item.networkId === marketNetworkId && toBigNumber(item.amount).gt(0),
    )
      ? selectedRoute?.market.network.name
      : undefined;
  // A supply an earlier press put in whose loan didn't follow: the one line
  // that says so, with Done, under the Pay with box while a loan can still be
  // borrowed against it (LOANS-10, LOANS-11)
  const recoveredRoute =
    isBorrowOnlyContinuation && !run.isRunning ? selectedRoute : undefined;
  const recoveredSupply =
    recoveredRoute && run.fundedSupplyAmount ? (
      <XStack testID="loan-recovered-supply" ai="center" gap="$2" pt="$2">
        <SizableText size="$bodyMd" color="$textSubdued" flex={1}>
          {earnCopy.loanSupplied(
            formatDoneAmount(
              run.fundedSupplyAmount,
              (wrappedFundingToken ?? recoveredRoute.collateral).symbol,
            ),
            recoveredRoute.marketLabel,
          )}
        </SizableText>
        <Button
          testID="loan-acknowledge-supply"
          size="small"
          variant="secondary"
          disabled={!run.canAcknowledgeSupply}
          loading={run.isClosingSupply}
          onPress={() => {
            const previousHandoff = activeHandoff;
            const completedRouteKey = recoveredRoute.key;
            const completedHandoffScope = currentHandoffScope;
            void run.acknowledgeFundedSupply().then((closed) => {
              if (!closed || handoffReadScope.current !== completedHandoffScope)
                return;
              handoffReadRevision.current += 1;
              setSupplyRefresh({
                routeKey: completedRouteKey,
                revision: nextFactsRevision(),
                accountId: loanAccount.accountId,
                indexedAccountId: loanAccount.indexedAccountId,
                networkAccountId: selectedFacts?.networkAccountId,
                sourcePending: previousHandoff,
              });
              if (previousHandoff)
                void refreshSupplyHandoff(
                  previousHandoff,
                  completedHandoffScope,
                );
              if (wrappedFundingToken) {
                payWith.keepWrappedPick();
                void payWith.refresh().catch(() => {
                  // The form uses the account-scoped reserve balances.
                });
              }
              void refresh().catch(() => {
                // Keep the retry control available until a fresh read succeeds.
              });
            });
          }}
        >
          {intl.formatMessage({ id: ETranslations.global_done })}
        </Button>
      </XStack>
    ) : null;
  const showPayToken = !showCollateral && (isSwapping || wrappedFundingToken);
  // Only the amount is unavailable. Its token picker stays interactive.
  const unavailableInput = inputsUnavailable
    ? ({ readonly: true, tabIndex: -1, 'aria-disabled': true } as const)
    : undefined;
  const collateralDisabled =
    showCollateral ||
    isLocked ||
    isWrappedBalancePending ||
    isHandoffAwaitingVerification;
  // No payment account yet: use the same asset picker as the Supply header.
  let openSupplyToken: (() => void) | undefined;
  if (!isLocked) {
    if (needsAccount && isEarnDesktopDesign)
      openSupplyToken = openCollateralSelect;
    else if (payRoute && !showCollateral) openSupplyToken = handleOpenPayWith;
  }
  const swapNoRouteMessage =
    !needsAccount &&
    !isBorrowOnlyContinuation &&
    isSwapping &&
    hasCollateral &&
    (!isInsufficient || isSwapFundingUnavailable) &&
    !payWith.hasFundedSwap &&
    !run.fundedSupplyAmount &&
    (payWith.hasNoRoute || isSwapFundingUnavailable)
      ? intl.formatMessage({
          id:
            !isSwapFundingUnavailable && payWith.noRouteReason === 'unknown'
              ? ETranslations.global_an_error_occurred
              : ETranslations.swap_page_alert_no_provider_supports_trade,
        })
      : undefined;
  const collateralBox = (
    <YStack>
      <StakingAmountInput
        boxTestID="earn-loan-collateral"
        // What the box takes, as the deposit window says it: the collateral
        // itself is supplied, another token paid. Keyed on the pick, so a
        // run's states keep it (LOANS-13)
        title={intl.formatMessage({
          id:
            payWith.isSwapping && !inputsUnavailable
              ? ETranslations.global_pay
              : ETranslations.defi_supply,
        })}
        disabled={collateralDisabled}
        hideStages={inputsUnavailable}
        forceSubduedBackground={inputsUnavailable}
        hasError={
          !isBorrowOnlyContinuation &&
          !isHandoffAwaitingVerification &&
          isInsufficient
        }
        value={shownCollateralAmount}
        onChange={handleCollateralChange}
        onSelectPercentageStage={handleCollateralStage}
        tokenSelectorTriggerProps={{
          selectedTokenImageUri: showPayToken
            ? payToken?.token.logoURI
            : collateralLogo,
          selectedTokenImageLoading: !collateralLogo && !isMarketsLoaded,
          selectedNetworkImageUri: showCollateral
            ? networkLogoURI
            : boxNetworkLogoURI,
          selectedTokenSymbol: showPayToken
            ? payToken?.token.symbol
            : (collateralToken?.symbol ?? pickLabel(collateralPick)),
          disabled: !openSupplyToken,
          onPress: openSupplyToken,
          ...buildKeyboardPressProps(openSupplyToken),
          testID: 'earn-loan-pay-with-trigger',
        }}
        valueProps={{
          value:
            showCollateral || isHandoffAwaitingVerification
              ? undefined
              : collateralValue?.toFixed(),
          currency,
        }}
        balanceProps={
          inputsUnavailable
            ? undefined
            : {
                value: isBorrowOnlyContinuation ? undefined : boxBalance,
                loading: isSwapping
                  ? !payWith.isLoaded
                  : Boolean(selectedRoute) && !selectedFacts,
                onPress: collateralDisabled ? undefined : handleCollateralMax,
              }
        }
        enableMaxAmount={!showCollateral}
        maxAmountText={intl.formatMessage({ id: ETranslations.global_max })}
        inputProps={{
          testID: 'earn-loan-collateral-input',
          placeholder: '0',
          ...unavailableInput,
        }}
      />
      {inputsUnavailable ? null : (
        <HeightTransition
          duration={SUPPLY_LINE_MS}
          hide={isBorrowOnlyContinuation || !isSwapping || !hasCollateral}
        >
          <YStack
            pt="$2"
            aria-hidden={
              isBorrowOnlyContinuation || !isSwapping || !hasCollateral
            }
          >
            <StakingAmountResultLine
              testID="earn-loan-swap-supply-amount"
              label={earnCopy.youSupply}
              value={supplyLine}
              isPlaceholder={!supplyLine.startsWith('≈')}
              loading={payWith.isQuoting}
            />
          </YStack>
        </HeightTransition>
      )}
      {swapNoRouteMessage ? (
        <SizableText
          testID="earn-loan-swap-no-route"
          pt="$2"
          size="$bodySm"
          style={{ color: toneColors.note }}
        >
          {swapNoRouteMessage}
        </SizableText>
      ) : null}
      {noFundsNetworkName ? (
        <SizableText
          testID="earn-loan-no-funds"
          pt="$2"
          size="$bodyMd"
          color="$textSubdued"
        >
          {earnCopy.noFundsOnNetwork(noFundsNetworkName)}
        </SizableText>
      ) : null}
      {recoveredSupply}
    </YStack>
  );
  // A retained swap can resume before its actual proceeds are loaded.
  // A new quote for that pair cannot explain the retained loan's limit.
  const hasSupplyEstimate =
    !isSwapping ||
    !hasCollateral ||
    (!payWith.hasFundedSwap &&
      payWith.canSwap &&
      Boolean(payWith.estimatedSupply) &&
      !payWith.isQuoting &&
      !payWith.hasNoRoute);
  const borrowRestriction = (() => {
    if (!selectedRoute || needsAccount) return undefined;
    if (planBlock?.kind === 'borrowable') {
      return isPhoneSheet
        ? undefined
        : earnCopy.loanNotLent(
            selectedRoute.borrow.symbol,
            planBlock.eModeLabel,
          );
    }
    if (
      isFormBusy ||
      (isHandoffAwaitingVerification && !isBorrowOnlyContinuation) ||
      !hasSupplyEstimate
    ) {
      return undefined;
    }
    if (planMetrics?.supplyThreshold && availableToBorrow === '0') {
      const threshold = numberFormat(planMetrics.supplyThreshold, {
        formatter: 'value',
        formatterOptions: { currency },
      });
      return `${intl.formatMessage({ id: ETranslations.defi_supply })} > ${threshold} → ${intl.formatMessage({ id: ETranslations.global_borrow })}`;
    }
    // The phone sheet already shows the market's reason under the inputs.
    if (
      !isPhoneSheet &&
      hasLoan &&
      (planBlock?.kind === 'liquidity' || planBlock?.kind === 'maxLtv')
    ) {
      return getLoanBlockText({
        block: planBlock,
        route: selectedRoute,
        currency,
        earnCopy,
        intl,
        canCreateAddress: false,
      });
    }
    return undefined;
  })();
  const changeBorrowAsset =
    borrowRestriction && planBlock?.kind === 'borrowable' && !isLocked
      ? openBorrowSelect
      : undefined;
  const borrowBox = (
    <StakingAmountInput
      boxTestID="earn-loan-borrow"
      title={intl.formatMessage({ id: ETranslations.global_borrow })}
      hideStages
      disabled={isLocked || inputsUnavailable}
      forceSubduedBackground={inputsUnavailable}
      value={inputsUnavailable ? '' : borrowAmount}
      onChange={handleBorrowChange}
      onSelectPercentageStage={noop}
      tokenSelectorTriggerProps={{
        selectedTokenImageUri: borrowLogo,
        selectedTokenImageLoading: !borrowLogo && !isMarketsLoaded,
        selectedNetworkImageUri: networkLogoURI,
        selectedTokenSymbol: borrowSymbol || pickLabel(borrowPick),
        ...(changeBorrowAsset && {
          testID: 'earn-loan-switch-borrow-asset',
          onPress: changeBorrowAsset,
          ...buildKeyboardPressProps(changeBorrowAsset),
        }),
      }}
      bottomContent={
        borrowRestriction ? (
          <SizableText
            px="$3.5"
            pb="$2.5"
            size="$bodySm"
            style={{ color: toneColors.note }}
          >
            {borrowRestriction}
          </SizableText>
        ) : null
      }
      valueProps={{
        value: inputsUnavailable ? undefined : borrowValue?.toFixed(),
        currency,
      }}
      balanceProps={
        availableToBorrow !== undefined
          ? {
              value: availableToBorrow,
              iconText: intl.formatMessage({
                id: ETranslations.global_available,
              }),
              testID: 'earn-loan-available',
            }
          : undefined
      }
      inputProps={{
        testID: 'earn-loan-borrow-input',
        placeholder: '0',
        ...unavailableInput,
      }}
    />
  );

  // ---------- The market position: the LTV bar ----------

  // A closed loan cannot change either side of the position. Clearing the
  // loan restores the supply-only preview, even for a restricted asset.
  const previewsSupply = hasCollateral && !isClosed;
  const previewsLoan = hasLoan && !isClosed;
  const selectedNewCollateralValue =
    previewsSupply && selectedFacts?.collateralPrice
      ? toBigNumber(supplyAmountOf(selectedRoute))
          .times(selectedFacts.collateralPrice)
          .toNumber()
      : 0;
  // A supply into a market whose collateral switch is off adds no collateral
  const addsCollateral = previewsSupply && !selectedFacts?.collateralOff;
  const selectedLoanValue =
    previewsLoan && selectedFacts?.borrowPrice
      ? toBigNumber(borrowAmount).times(selectedFacts.borrowPrice).toNumber()
      : 0;
  const ltvBar =
    selectedRoute && selectedFacts
      ? getLoanLtvBar({
          route: selectedRoute,
          facts: selectedFacts,
          maxLtv: isLendClosed ? undefined : planMetrics?.maxLtv,
          newCollateralValue: selectedNewCollateralValue,
          loanValue: selectedLoanValue,
          previewLtv,
        })
      : undefined;
  ltvStartRef.current = ltvBar && !ltvBar.isPreview ? ltvBar.used : 0;
  ltvCapRef.current = isLendClosed ? undefined : ltvBar?.cap;
  availableRef.current = availableToBorrow;
  // Until the picked market's own figures are in (and the markets, while
  // they load), the form holds their places: the LTV's, the Net APY's and
  // the position's. A preview rate shown meanwhile would turn into a dash
  // once the market turned out not to lend the token
  const isFiguresLoading =
    !hasListError &&
    (!isMarketsLoaded ||
      (selectedRoute !== undefined && isRoutePending(selectedRoute.key)));
  // A position's health factor is the server's, the Borrow page's figure;
  // the window's own reading of it (from the reserves' prices, a hair off)
  // only scales what typed amounts do to it, so before and after agree with
  // the page
  const serverHealth = selectedFacts?.healthFactorDetail;
  const serverHealthValue = serverHealth ? Number(serverHealth.value) : NaN;
  const ownHealthBefore = planMetrics?.healthFactorBefore;
  const healthScale =
    Number.isFinite(serverHealthValue) && ownHealthBefore
      ? serverHealthValue / ownHealthBefore
      : 1;
  const hasPosition = Boolean(
    selectedFacts &&
    (selectedFacts.collateralValue > 0 || selectedFacts.debtValue > 0),
  );
  const isChanging = previewsLoan || previewsSupply;
  // The market's LTV as it stands, where the account has collateral there
  const currentLtv =
    selectedFacts && selectedFacts.collateralValue > 0
      ? selectedFacts.debtValue / selectedFacts.collateralValue
      : undefined;
  // A market that doesn't lend the token here (or no market at all) has no
  // loan to draw: the bar keeps only what is borrowed there already, at the
  // LTV a supply alone leaves it
  const isBarInert = !isFiguresLoading && (isLendClosed || !selectedRoute);
  let barShown = ltvBar;
  if (isClosed) {
    barShown =
      currentLtv !== undefined
        ? { used: currentLtv, value: currentLtv, isPreview: false }
        : undefined;
  } else if (isLendClosed) {
    barShown =
      ltvBar && !ltvBar.isPreview
        ? { used: ltvBar.value, value: ltvBar.value, isPreview: false }
        : undefined;
  }
  // A fresh pair before any amount: the bar is the plan's LTV, and what the
  // plan leaves follows from it alone, the health factor and the price that
  // would sell the collateral. The health factor under the bar and the price
  // over the button show them, as its color already does
  const planPreview =
    !isClosed &&
    !hasPosition &&
    !isChanging &&
    ltvBar?.isPreview &&
    ltvBar.liquidation !== undefined &&
    ltvBar.value > 0
      ? {
          health: ltvBar.liquidation / ltvBar.value,
          liquidationPrice: selectedFacts?.collateralPrice
            ? (selectedFacts.collateralPrice * ltvBar.value) /
              ltvBar.liquidation
            : undefined,
        }
      : undefined;
  // The health factor the bar's LTV leaves, in the Borrow page's bands;
  // where the market doesn't lend, the position's own
  const barTone = isClosed
    ? getLoanHealthTone(
        Number.isFinite(serverHealthValue) ? serverHealthValue : undefined,
      )
    : getLoanHealthTone(
        ltvBar?.liquidation !== undefined && ltvBar.value > 0
          ? (ltvBar.liquidation / ltvBar.value) * healthScale
          : undefined,
      );
  // Before anything is typed the bar is the position as it stands, not a
  // loan on offer
  const ltvLabel =
    hasPosition && !isChanging ? earnCopy.loanCurrentLtv : earnCopy.loanLtv;
  const ltvBlock = needsAccount ? null : (
    <YStack testID="earn-loan-ltv" px={figurePadding} pt="$3" gap="$1">
      <XStack jc="space-between" ai="center">
        {/* What the bar's parts stand for is drawn behind the label, not
            written on the bar */}
        <LoanLegendLabel
          testID="earn-loan-ltv-label"
          label={ltvLabel}
          legend={
            <LoanLtvLegend
              tone={barTone}
              borrowed={
                barShown && !barShown.isPreview && barShown.used > 0
                  ? formatLoanFiat(selectedFacts?.debtValue ?? 0, currency)
                  : undefined
              }
              loan={
                selectedLoanValue > 0
                  ? formatLoanFiat(selectedLoanValue, currency)
                  : undefined
              }
              maxLtv={
                ltvBar?.cap !== undefined
                  ? formatLoanLtv(ltvBar.cap)
                  : undefined
              }
              liquidationLtv={
                ltvBar?.liquidation !== undefined
                  ? formatLoanLtv(ltvBar.liquidation)
                  : undefined
              }
            />
          }
        />
        <LtvValue
          before={currentLtv}
          after={isClosed ? undefined : ltvBar?.value}
          isChanging={isChanging}
          isLoading={isFiguresLoading}
          // Past Max LTV the number is red with the bar (LOANS-20)
          color={
            isLoanLtvOverCap(ltvBar?.value, ltvBar?.cap)
              ? toneColors.text.critical
              : toneColors.text[barTone]
          }
        />
      </XStack>
      <LoanLtvBar
        testID="earn-loan-ltv-bar"
        bar={barShown}
        isInert={isBarInert}
        tone={barTone}
        disabled={
          isLocked ||
          isLendClosed ||
          planMetrics?.maxLtv === undefined ||
          selectedFacts?.liquidity === 0 ||
          (!ltvBar?.isPreview && planMetrics.availableAmount === '0')
        }
        onChange={handleLtvChange}
        onSlideStart={handleSlideStart}
        onSlideEnd={handleSlideEnd}
        valueText={
          barShown ? `${ltvLabel} ${formatLoanLtv(barShown.value)}` : undefined
        }
        capLabel={
          ltvBar?.cap !== undefined
            ? earnCopy.loanMaxShort(formatLoanLtv(ltvBar.cap))
            : undefined
        }
        liquidationLabel={
          ltvBar?.liquidation !== undefined
            ? `${intl.formatMessage({
                id: ETranslations.defi_liquidation_ltv,
              })} ${formatLoanLtv(ltvBar.liquidation)}`
            : undefined
        }
      />
    </YStack>
  );

  // ---------- What the picked market makes of it ----------

  let healthAfter = scaleHealth(ownHealthBefore, healthScale);
  if (isChanging) {
    healthAfter = scaleHealth(planMetrics?.healthFactor, healthScale);
  } else if (planPreview) {
    healthAfter = planPreview.health;
  }
  // One asset's liquidation price holds only while nothing else is in the
  // position: with other assets it would take their prices as fixed
  const isSelectedAaveWrappedNative = Boolean(
    selectedRoute && isAaveWrappedNativeCollateralRoute(selectedRoute),
  );
  const isSinglePair = Boolean(
    selectedRoute &&
    selectedFacts &&
    selectedFacts.collateralAssets.every((asset) =>
      isSelectedAaveWrappedNative
        ? isSameLoanAsset(asset.symbol, selectedRoute.collateral.symbol)
        : isSameSymbol(asset.symbol, selectedRoute.collateral.symbol),
    ) &&
    selectedFacts.debtAssets.every((asset) =>
      isSameSymbol(asset.symbol, selectedRoute.borrow.symbol),
    ),
  );
  // The plan's, once amounts are typed; before, a fresh pair's at the bar's
  // LTV. None where the market doesn't lend, or with nothing borrowed
  let liquidationPrice: number | undefined;
  if (!isClosed) {
    liquidationPrice = isChanging
      ? planMetrics?.liquidationPrice
      : planPreview?.liquidationPrice;
  }
  const liquidationRow =
    !needsAccount && (!hasPosition || isSinglePair) ? (
      <EarnFormRow
        key="liquidation"
        testID="earn-loan-liquidation"
        label={earnCopy.loanLiquidationPrice}
        value={
          <RowValue>
            {liquidationPrice !== undefined
              ? numberFormat(String(liquidationPrice), {
                  formatter: 'price',
                  formatterOptions: { currency },
                })
              : '–'}
          </RowValue>
        }
        // Only while the price is still above it: past it, the health
        // factor in red says so
        note={
          liquidationPrice !== undefined &&
          selectedFacts?.collateralPrice &&
          liquidationPrice < selectedFacts.collateralPrice ? (
            <SizableText size="$bodySm" color="$textSubdued">
              {earnCopy.loanBelowNow(
                `${new BigNumber(1)
                  .minus(
                    new BigNumber(liquidationPrice).div(
                      selectedFacts.collateralPrice,
                    ),
                  )
                  .times(100)
                  .toFixed(0, BigNumber.ROUND_DOWN)}%`,
              )}
            </SizableText>
          ) : undefined
        }
      />
    ) : null;

  // Figures that land after the form shows fade in
  // The position's own rows, folded until asked for
  const [isPositionOpen, setIsPositionOpen] = useState(false);
  const togglePosition = useCallback(
    () => setIsPositionOpen((open) => !open),
    [],
  );
  const fadeInProps = reduceMotion
    ? undefined
    : {
        transition: 'quick' as const,
        animateOnly: ANIMATE_ONLY_OPACITY,
        enterStyle: FADE_IN,
      };

  // The position's Net APY in the market, as its page reads it: as it is,
  // then with the plan in it, the way LTV and Health Factor read. A fresh
  // market's is the plan's own (a supply alone's is its supply APY). Always
  // a rate (demo 10-29). A plan the market can't take has no result: a dash
  const netApyLabel = intl.formatMessage({ id: ETranslations.defi_net_apy });
  const netApyAfter = isClosed ? undefined : planMetrics?.netApy;
  const netApyBefore = isClosed ? undefined : planMetrics?.netApyBefore;
  let outcome: IEarnOutcome;
  if (isFiguresLoading) {
    outcome = { label: netApyLabel, values: [] };
  } else {
    outcome = {
      label: netApyLabel,
      // A gain in green, as on the Loans list and the loan cards; a loss in
      // the text color, red being for risk (12-08)
      isEarning: isLoanGain(netApyAfter),
      values:
        netApyAfter === undefined
          ? []
          : [
              {
                before:
                  isChanging && netApyBefore !== undefined
                    ? formatLoanPercent(netApyBefore)
                    : undefined,
                main: formatLoanPercent(netApyAfter),
              },
            ],
    };
  }
  const netApyValue = outcome.values[0];
  // What the loan leaves, side by side over the button: how safe the
  // position is, and what it earns or costs a year
  const summary =
    !needsAccount && (selectedRoute || isFiguresLoading) ? (
      <XStack
        testID="earn-loan-result"
        px={figurePadding}
        jc="space-between"
        columnGap="$4"
        rowGap="$3"
        // A phone's width holds one of them a line: the second goes under
        // the first, from the same edge
        flexWrap="wrap"
      >
        <LoanResultCell
          testID="earn-loan-health"
          label={intl.formatMessage({ id: ETranslations.defi_health_factor })}
          legend={<LoanHealthLegend />}
        >
          {isFiguresLoading ? (
            <Skeleton.HeadingXl w={96} />
          ) : (
            <HealthFactorValue
              isHero
              before={
                isChanging && ownHealthBefore !== undefined
                  ? ownHealthBefore * healthScale
                  : undefined
              }
              after={healthAfter}
              current={serverHealth}
            />
          )}
        </LoanResultCell>
        <LoanResultCell
          testID="earn-loan-net-apy"
          label={netApyLabel}
          isTrailing={gtMd}
        >
          {isFiguresLoading ? <Skeleton.HeadingXl w={96} /> : null}
          {!isFiguresLoading && netApyValue?.before ? (
            <>
              <SizableText
                size={RESULT_FIGURE_SIZE}
                color="$textSubdued"
                fontVariant={['tabular-nums']}
              >
                {netApyValue.before}
              </SizableText>
              <Icon name="ArrowRightOutline" size="$4" color="$iconDisabled" />
            </>
          ) : null}
          {isFiguresLoading ? null : (
            <SizableText
              size={RESULT_FIGURE_SIZE}
              color={
                // eslint-disable-next-line no-nested-ternary
                !netApyValue
                  ? '$textPlaceholder'
                  : outcome.isEarning
                    ? '$textSuccess'
                    : '$text'
              }
              fontVariant={['tabular-nums']}
            >
              {netApyValue?.main ?? '–'}
            </SizableText>
          )}
        </LoanResultCell>
      </XStack>
    ) : null;

  // The window closes for one of the market's pages. Back from that page
  // opens the window again as it was left: the pair or kinds, their network,
  // the market, the amounts and Pay with's token (demo 10-30)
  const payPickedKey = payWith.pickedKey;
  const leaveWindowFor = useCallback(
    (page: ETabEarnRoutes, marketRouteKey?: string) => {
      if (isExternalLoan && (!ownerReady || !isOwnerCurrent())) return false;
      const marketRoute = routes.find((item) => item.key === marketRouteKey);
      const marketAccountId = marketRouteKey
        ? byRoute.get(marketRouteKey)?.networkAccountId
        : undefined;
      let returnScope: IEarnWindowScope | undefined;
      if (marketRoute && selectedWindowScope) {
        if (marketAccountId) {
          returnScope =
            'accountId' in selectedWindowScope &&
            selectedWindowScope.accountId === marketAccountId
              ? {
                  ...selectedWindowScope,
                  networkId: marketRoute.market.networkId,
                }
              : {
                  accountId: marketAccountId,
                  networkId: marketRoute.market.networkId,
                };
        } else if ('anonymous' in selectedWindowScope) {
          returnScope = {
            anonymous: true,
            networkId: marketRoute.market.networkId,
          };
        }
      }
      if (returnScope)
        leaveEarnWindowFor(
          page,
          {
            screen: EModalStakingRoutes.EarnLoanRouter,
            params: {
              collateral:
                collateralPick.kind === 'token'
                  ? collateralPick.symbol
                  : routeCollateral,
              collateralContractAddress:
                collateralPick.kind === 'token'
                  ? collateralPick.contractAddress
                  : undefined,
              borrowReserveKey,
              borrowContractAddress:
                borrowPick.kind === 'token'
                  ? borrowPick.contractAddress
                  : undefined,
              collateralClass:
                collateralPick.kind === 'class'
                  ? collateralPick.assetClass
                  : undefined,
              borrow:
                borrowPick.kind === 'token' ? borrowPick.symbol : routeBorrow,
              borrowClass:
                borrowPick.kind === 'class' ? borrowPick.assetClass : undefined,
              networkId: scopeNetworkId,
              routeKey: marketRouteKey,
              wide,
              collateralAmount: collateralAmount || undefined,
              borrowAmount: typedBorrow,
              ltv: draggedLtv,
              payKey: payPickedKey,
              draftOwner: {
                accountId: loanAccount.accountId,
                indexedAccountId: loanAccount.indexedAccountId,
                ...(isExternalLoan && ownerReady
                  ? { ownerToken: owner.ownerToken }
                  : undefined),
              },
            },
          },
          returnScope,
        );
      navigation.popStack();
      return true;
    },
    [
      borrowPick,
      borrowReserveKey,
      byRoute,
      collateralAmount,
      collateralPick,
      draggedLtv,
      loanAccount.accountId,
      loanAccount.indexedAccountId,
      isExternalLoan,
      owner.ownerToken,
      isOwnerCurrent,
      ownerReady,
      navigation,
      payPickedKey,
      routeBorrow,
      routeCollateral,
      routes,
      selectedWindowScope,
      scopeNetworkId,
      typedBorrow,
      wide,
    ],
  );
  // The market's card in My portfolio, the whole position there (demo
  // 11-10: the market's own page is retired); back opens this window again
  const positionMarket = selectedRoute?.market;
  const handleManagePosition = useCallback(() => {
    if (!positionMarket) {
      return;
    }
    if (!leaveWindowFor(ETabEarnRoutes.EarnPositions, selectedRoute?.key))
      return;
    EarnNavigation.pushToEarnPositions(navigation, {
      focusMarket: buildBorrowMarketKey(positionMarket),
      returnScope: selectedWindowScope,
    });
  }, [
    leaveWindowFor,
    navigation,
    positionMarket,
    selectedWindowScope,
    selectedRoute?.key,
  ]);
  // The picked market's transactions, where the Earn window has its History
  // (demo 11-10): the market's own page had it
  const historyAccountId = selectedFacts?.networkAccountId;
  // Open once the account and the market are known, whatever the market
  // says of its history: an empty one opens its empty state (LOANS-16)
  const canOpenHistory = Boolean(positionMarket && historyAccountId);
  const historyLabel = intl.formatMessage({ id: ETranslations.global_history });
  const handleOpenHistory = useCallback(() => {
    if (!positionMarket || !historyAccountId) {
      return;
    }
    BorrowNavigation.pushToBorrowHistory(navigation, {
      accountId: historyAccountId,
      networkId: positionMarket.networkId,
      provider: positionMarket.provider,
      marketAddress: positionMarket.marketAddress,
      title: historyLabel,
      isModal: true,
    });
  }, [historyAccountId, historyLabel, navigation, positionMarket]);
  // The picked market's page for one of its tokens, on that side's tab. The
  // page holds no form (12-04), so nothing typed here is carried to it
  const indexedAccountId = loanAccount.indexedAccountId;
  const handleOpenReserve = useCallback(
    (loanRoute: ILoanRoute, side: ILoanReserveSide) => {
      const isSupply = side === 'supply';
      const wrapped =
        isSupply && !activeHandoff
          ? getLoanWrappedFundingToken({
              route: loanRoute,
              payToken: payTokenFor(
                loanRoute.collateral.symbol,
                loanRoute.market.networkId,
              ),
              accountId: byRoute.get(loanRoute.key)?.networkAccountId,
              markets,
            })
          : undefined;
      const token = isSupply
        ? (wrapped ?? loanRoute.collateral)
        : loanRoute.borrow;
      const { market } = loanRoute;
      // The phone design keeps the panel: the page is pushed in it, read
      // only, and Back returns to the form as it was left (P290 to P292)
      if (
        !isPhoneSheet &&
        !leaveWindowFor(ETabEarnRoutes.BorrowReserveDetails, loanRoute.key)
      )
        return;
      BorrowNavigation.pushToBorrowReserveDetails(navigation, {
        isModal: isPhoneSheet,
        networkId: market.networkId,
        provider: market.provider,
        marketAddress: market.marketAddress,
        // A native token's is empty, as the market page's own rows pass it
        reserveAddress: token.reserveAddress,
        symbol: token.symbol,
        logoURI: token.logoURI,
        accountId: byRoute.get(loanRoute.key)?.networkAccountId,
        indexedAccountId,
        tab: side,
      });
    },
    [
      activeHandoff,
      byRoute,
      indexedAccountId,
      isPhoneSheet,
      markets,
      payTokenFor,
      leaveWindowFor,
      navigation,
    ],
  );

  // Where the account already has a position, the loan joins it: what backs
  // every loan there, what is borrowed, and the health factor, before and
  // after
  const positionBlock =
    hasPosition && selectedRoute && selectedFacts ? (
      // As close under the Net APY as its rows sit to each other
      <YStack
        testID="earn-loan-position"
        px={figurePadding}
        gap="$3"
        {...fadeInProps}
      >
        {/* What the loan does to the position's safety is the result, and
            where a single pair is liquidated stands over the button; what
            backs it and what it owes open under "Your position" (LOANS-18) */}
        <YStack>
          <XStack ai="center" gap="$2">
            <XStack
              testID="earn-loan-position-toggle"
              role="button"
              aria-expanded={isPositionOpen}
              ai="center"
              gap="$1"
              cursor="pointer"
              userSelect="none"
              pressStyle={{ opacity: 0.5 }}
              onPress={togglePosition}
              {...buildKeyboardPressProps(togglePosition, 2)}
            >
              <SizableText size="$bodyMd" color="$textSubdued">
                {earnCopy.loanPosition}
              </SizableText>
              <Icon
                name={
                  isPositionOpen
                    ? 'ChevronTopSmallOutline'
                    : 'ChevronDownSmallOutline'
                }
                size="$5"
                color="$iconSubdued"
              />
            </XStack>
            <PositionManageLink onPress={handleManagePosition} />
          </XStack>
          <HeightTransition duration={POSITION_FOLD_MS} hide={!isPositionOpen}>
            <YStack pt="$3" gap="$3" aria-hidden={!isPositionOpen}>
              <EarnFormRow
                testID="earn-loan-position-collateral"
                label={intl.formatMessage({
                  id: ETranslations.defi_collateral,
                })}
                tooltip={{
                  type: 'text',
                  data: {
                    description: { text: earnCopy.loanPoolInfo },
                  },
                }}
                value={
                  <PositionValue
                    assets={withAsset(
                      selectedFacts.collateralAssets,
                      addsCollateral
                        ? (wrappedFundingToken ?? selectedRoute.collateral)
                        : undefined,
                      isSelectedAaveWrappedNative,
                    )}
                    before={selectedFacts.collateralValue}
                    after={
                      selectedFacts.collateralValue +
                      (addsCollateral ? selectedNewCollateralValue : 0)
                    }
                    isChanging={addsCollateral}
                    currency={currency}
                  />
                }
              />
              <EarnFormRow
                testID="earn-loan-position-borrowed"
                label={intl.formatMessage({
                  id: ETranslations.wallet_defi_asset_type_borrowed,
                })}
                value={
                  <PositionValue
                    assets={withAsset(
                      selectedFacts.debtAssets,
                      previewsLoan ? selectedRoute.borrow : undefined,
                    )}
                    before={selectedFacts.debtValue}
                    after={selectedFacts.debtValue + selectedLoanValue}
                    isChanging={previewsLoan}
                    currency={currency}
                  />
                }
              />
            </YStack>
          </HeightTransition>
        </YStack>
      </YStack>
    ) : null;

  // Under the Net APY, once the figures are in: the account's position in
  // the market. Its risk, the liquidation price, stands over the button
  const details = isFiguresLoading ? null : positionBlock;

  // ---------- The press ----------

  // The steps the press runs and the button names. A loan typed with no
  // collateral borrows against what the market already holds; a supply
  // with no loan typed is all a press does. Paid with another token, a swap
  // brings the collateral first; from another network, a bridge
  const pressSteps = getLoanSteps({
    hasCollateral,
    hasLoan,
    conversion,
    hasApproval: false,
    emptyFormBorrowLimit: isEarnDesktopDesign ? availableToBorrow : undefined,
  });
  const supplyWord = intl.formatMessage({ id: ETranslations.defi_supply });
  // The button names every step, the bridge's too: from another network the
  // whole amount goes across first, then the supply and the loan (12-10)
  let actionLabel = earnCopy.supplyAndBorrow;
  if (conversion === 'swap') {
    actionLabel = earnCopy.swapSupplyAndBorrow;
  } else if (isBridgeStep) {
    actionLabel = earnCopy.bridgeSupplyAndBorrow;
  }
  if (!pressSteps.includes('supply')) {
    actionLabel = intl.formatMessage({ id: ETranslations.global_borrow });
  } else if (!pressSteps.includes('borrow')) {
    actionLabel = supplyWord;
    if (conversion === 'swap') {
      actionLabel = earnCopy.swapAnd(supplyWord);
    } else if (isBridgeStep) {
      actionLabel = earnCopy.bridgeAnd(supplyWord);
    }
  }
  // Without the ways row (native until the Loans phase is on) nothing runs
  // the bridge step here
  const isFundingUnavailable =
    isSwapFundingUnavailable || (isBridgeStep && !usesWays);
  let buttonText = actionLabel;
  if (isFundingUnavailable) {
    buttonText = intl.formatMessage({ id: ETranslations.global_not_available });
  } else if (
    (conversion === 'bridge' ||
      payWith.isStandaloneSwap ||
      payWith.isSwapFundingUnavailable) &&
    hasCollateral &&
    payWith.hasFundedSwap
  ) {
    buttonText = intl.formatMessage({ id: ETranslations.global_refresh });
  } else if (isInsufficient && !payWith.hasFundedSwap) {
    buttonText = intl.formatMessage({
      id: ETranslations.earn_insufficient_balance,
    });
  }
  const isSwapReady =
    payWith.hasFundedSwap ||
    Boolean(run.fundedSupplyAmount) ||
    hasSupplyEstimate;
  // Render from this result. Event handlers recheck the committed market after each await.
  const selectedMarketAvailable = Boolean(
    selectedRoute &&
    markets.some(
      ({ market, reserves, reservesUnavailable }) =>
        reserves &&
        !reservesUnavailable &&
        buildBorrowMarketKey(market) ===
          buildBorrowMarketKey(selectedRoute.market),
    ),
  );
  // Each amount within its token's decimals: the run turns down any other
  // (LOANS-24)
  const amountsFit =
    (!hasCollateral || fitsLoanDecimals(collateralAmount, boxDecimals)) &&
    (!hasLoan || fitsLoanDecimals(borrowAmount, loanDecimals));
  // All the press needs. From another network the payment across goes
  // first, from the ways, once all of it is in; the press starts once it
  // has landed
  const isPlanReady =
    isMarketsLoaded &&
    !payWith.isPayerSelectionPending &&
    !isFundingUnavailable &&
    amountsFit &&
    (!isListGenerationCurrent || isListGenerationCurrent(listGeneration)) &&
    selectedMarketAvailable &&
    isFactsCurrent() &&
    (!activeHandoff || isHandoffVerified || isBorrowOnlyContinuation) &&
    Boolean(
      selectedRoute &&
      selectedFacts?.networkAccountId &&
      selectedFacts.accountAddress,
    ) &&
    (!hasCollateral || selectedRoute?.key === payRoute?.key) &&
    !isSupplyRefreshPending &&
    (!hasCollateral || !isWrappedBalancePending) &&
    (hasLoan || isSupplyAlone) &&
    (!isBorrowOnlyContinuation ||
      (hasLoan && collateralAmount.trim() === '')) &&
    !stopsPlan(planBlock) &&
    (!isInsufficient ||
      payWith.hasFundedSwap ||
      Boolean(run.fundedSupplyAmount)) &&
    isSwapReady;
  const canStart = isPlanReady && !isStandaloneTransferStep;
  const ensureRiskAccepted = useEarnRiskWarningGate();
  const { isPayerSelectionPending, isPaymentSelectionCurrent, swap } = payWith;
  const isSendCurrent = useCallback(
    () =>
      !isPayerSelectionPending &&
      isPaymentSelectionCurrent() &&
      isLoanOwnerVerified(),
    [isLoanOwnerVerified, isPayerSelectionPending, isPaymentSelectionCurrent],
  );
  const startPlan = useCallback(
    (supplyAmount: string) => {
      if (
        !isCurrentMarketList() ||
        !isSendCurrent() ||
        !isFactsCurrent() ||
        !selectedRoute ||
        !selectedFacts?.networkAccountId ||
        !selectedFacts.accountAddress ||
        (hasCollateral && activeHandoff && !isHandoffFundingCurrent()) ||
        (hasCollateral && selectedRoute.key !== payRoute?.key)
      ) {
        return;
      }
      void run.start(
        {
          route: selectedRoute,
          networkAccountId: selectedFacts.networkAccountId,
          accountAddress: selectedFacts.accountAddress,
          collateralAmount: supplyAmount,
          borrowAmount,
          marketLogoURI: selectedRoute.market.logoURI,
          fundingSource:
            activeHandoff && hasCollateral
              ? activeHandoff.receipt
              : payWith.fundedReceipt,
          supplyToken: wrappedFundingToken,
        },
        isSendCurrent,
      );
    },
    [
      borrowAmount,
      activeHandoff,
      hasCollateral,
      isHandoffFundingCurrent,
      isCurrentMarketList,
      isFactsCurrent,
      isSendCurrent,
      payRoute?.key,
      payWith.fundedReceipt,
      wrappedFundingToken,
      run,
      selectedFacts?.networkAccountId,
      selectedFacts?.accountAddress,
      selectedRoute,
    ],
  );
  // One press: the market's risk notice, then the swap or the bridge; once
  // what it brought is in the wallet on the market's network, the box holds
  // it as the collateral and the press goes on by itself (the supply, then
  // any loan). A rejected swap or bridge changes nothing
  const startSwapPlan = useCallback(async () => {
    if (
      !isCurrentMarketList() ||
      !isSendCurrent() ||
      !isFactsCurrent() ||
      !selectedRoute ||
      !selectedFacts?.networkAccountId ||
      !selectedFacts.accountAddress ||
      selectedRoute.key !== payRoute?.key
    ) {
      return;
    }
    const accepted = await ensureRiskAccepted({
      provider: selectedRoute.market.provider,
      symbol: selectedRoute.collateral.symbol,
      networkId: selectedRoute.market.networkId,
    });
    if (!accepted || !isSendCurrent() || !isCurrentMarketList()) {
      return;
    }
    const accountMatches = await isTaskAccountCurrent({
      accountId: selectedFacts.networkAccountId,
      networkId: selectedRoute.market.networkId,
      accountAddress: selectedFacts.accountAddress,
    }).catch(onLoanAccountReadFailed);
    if (!accountMatches || !isSendCurrent() || !isCurrentMarketList()) {
      void refresh();
      return;
    }
    const swapped = await swap({ payAmount: collateralAmount, isSendCurrent });
    if (!swapped) {
      return;
    }
    if (isSendCurrent()) setCollateralAmount(swapped.amount);
    setHandoff({
      routeKey: selectedRoute.key,
      walletScope,
      amount: swapped.amount,
      autoStart: isSendCurrent(),
      isSendCurrent,
      balance: swapped.balance,
      receipt: swapped.receipt,
    });
    void refresh();
  }, [
    collateralAmount,
    ensureRiskAccepted,
    isCurrentMarketList,
    isFactsCurrent,
    isSendCurrent,
    payRoute?.key,
    refresh,
    selectedRoute,
    selectedFacts?.networkAccountId,
    selectedFacts?.accountAddress,
    swap,
    walletScope,
    setCollateralAmount,
  ]);
  const handlePress = useCallback(() => {
    if (
      !isCurrentMarketList() ||
      isFundingUnavailable ||
      !isSendCurrent() ||
      !isFactsCurrent() ||
      !selectedRoute ||
      !selectedFacts?.networkAccountId ||
      (activeHandoff && !isHandoffVerified && !isBorrowOnlyContinuation) ||
      (hasCollateral && selectedRoute.key !== payRoute?.key)
    ) {
      return;
    }
    // The market stays the one pressed on, however the list re-ranks while
    // the steps run or after them
    setPickedKey(selectedRoute.key);
    if (run.fundedSupplyAmount) {
      if (collateralAmount.trim() !== '' || !hasLoan) return;
      startPlan('0');
      return;
    }
    if (isSwapping && hasCollateral) {
      // Locked and spinning through the checks before the swap (LOANS-23)
      setIsPressPending(true);
      void startSwapPlan().finally(() => setIsPressPending(false));
      return;
    }
    startPlan(hasCollateral ? supplyAmountOf(selectedRoute) : '0');
  }, [
    hasCollateral,
    hasLoan,
    activeHandoff,
    isHandoffVerified,
    isBorrowOnlyContinuation,
    isFundingUnavailable,
    isCurrentMarketList,
    isFactsCurrent,
    isSendCurrent,
    payRoute?.key,
    collateralAmount,
    isSwapping,
    run.fundedSupplyAmount,
    selectedFacts?.networkAccountId,
    selectedRoute,
    setPickedKey,
    startPlan,
    startSwapPlan,
    supplyAmountOf,
  ]);
  // After the swap or the bridge: the press goes on once by itself with
  // what came in, unless the market can't take the loan with it (it came in
  // under the quote): then the form shows why, ready to press
  const handoffStartKey = isHandoffPending
    ? activeHandoff?.routeKey
    : undefined;
  useEffect(() => {
    if (
      !handoffStartKey ||
      !isCurrentMarketList() ||
      !isFactsCurrent() ||
      !isHandoffFundingCurrent() ||
      !collateralInputs.has(walletScope) ||
      !selectedRoute ||
      !selectedFacts?.networkAccountId ||
      (hasCollateral && selectedRoute.key !== payRoute?.key)
    ) {
      return;
    }
    setHandoff((prev) => (prev ? { ...prev, autoStart: false } : prev));
    if (
      canStart &&
      !isBorrowOnlyContinuation &&
      selectedRoute?.key === handoffStartKey
    ) {
      startPlan(collateralAmount);
    }
  }, [
    canStart,
    collateralAmount,
    collateralInputs,
    handoffStartKey,
    hasCollateral,
    isBorrowOnlyContinuation,
    isCurrentMarketList,
    isFactsCurrent,
    isHandoffFundingCurrent,
    payRoute?.key,
    selectedFacts?.networkAccountId,
    selectedRoute,
    startPlan,
    walletScope,
  ]);

  // The step a running press is at. From the press until the run names one
  // (its checks, the risk dialog, what a swap brought), the first it runs;
  // a send found pending on opening, the step it stands at (K1)
  let runStep: ILoanStep | undefined;
  if (run.phase === 'approving') {
    runStep = 'approve';
  } else if (run.phase === 'supplying' || run.phase === 'landing') {
    runStep = 'supply';
  } else if (run.phase === 'borrowing') {
    runStep = 'borrow';
  } else if (
    run.phase === 'preparing' ||
    isHandoffPending ||
    (isPressPending && !isSwapping)
  ) {
    runStep = hasCollateral ? 'supply' : 'borrow';
  } else if (run.isRunning && run.phase === 'idle') {
    runStep = run.pendingStep;
  }

  // Over the button, besides the steps or the ways: a collateral switch to
  // turn on. History is the title bar's clock (G5.19)
  const notes = (() => {
    const lines = [
      planBlock?.kind === 'collateralOff' && positionMarket ? (
        <Button
          testID="loan-enable-collateral"
          key="enable-collateral"
          size="small"
          variant="secondary"
          disabled={isLocked}
          onPress={handleManagePosition}
        >
          {intl.formatMessage({
            id: ETranslations.defi_enable_as_collateral__title,
          })}
        </Button>
      ) : null,
    ].filter(isElement);
    return lines.length ? <YStack gap="$3">{lines}</YStack> : null;
  })();
  // The steps over the button where a press runs more than one (one step is
  // the button's own word)
  const renderSteps = (
    steps: ILoanStep[],
    currentStep: number,
    isRunning: boolean,
  ) => {
    const [first, second, third] = steps;
    if (!first || !second) {
      return null;
    }
    return (
      <StakeProgress
        currentStep={currentStep}
        step1Label={intl.formatMessage({ id: LOAN_STEP_WORDS[first] })}
        step2Label={intl.formatMessage({ id: LOAN_STEP_WORDS[second] })}
        step3LabelId={third ? LOAN_STEP_WORDS[third] : undefined}
        isRunning={isRunning}
      />
    );
  };
  // While the swap or the bridge runs (and from the press on): its step,
  // then those after it. Once it is in, the supply's own steps take over (an
  // approval among them where needed)
  let progress: ReactElement | null = null;
  if (payWith.isSwapRunning || (isPressPending && isSwapping)) {
    progress = renderSteps(
      getLoanSteps({
        hasCollateral: true,
        hasLoan,
        conversion: conversion ?? 'swap',
        hasApproval: false,
      }),
      1,
      true,
    );
  } else if (runStep) {
    const runSteps = getLoanSteps({
      hasCollateral,
      hasLoan,
      conversion,
      hasApproval: run.hasApprovalStep,
    });
    progress = renderSteps(
      runSteps,
      Math.max(1, runSteps.indexOf(runStep) + 1),
      true,
    );
  } else if (run.phase === 'borrowReady') {
    // The supply is in and its loan waits for the press: Supply done, Borrow
    // next (GLOBAL-13)
    progress = renderSteps(
      getLoanSteps({ hasCollateral: true, hasLoan: true, hasApproval: false }),
      2,
      false,
    );
  }
  // A read of the markets' figures that failed: the markets column keeps
  // what it has and offers one Retry, nothing over the button (G5.19,
  // GLOBAL-08)
  const hasFactsError =
    hasFailedRoutes || planBlock?.kind === 'dataUnavailable';
  // Before the press the button names the steps; the tracker comes with the
  // press. Waiting on what a send changed (the send itself, a receipt a Done
  // let go of, the wrapped balance a supply spent) offers one Refresh over
  // the button, with the steps where they show (G5.19)
  const isRunWaiting = run.canReconcile;
  const isFundingWaiting = payWith.canReconcileFunding;
  const waitingHandoff = isSupplyRefreshPending
    ? supplyRefresh?.sourcePending
    : undefined;
  const isBalanceWaiting =
    isWrappedBalancePending &&
    !isSupplyRefreshPending &&
    Boolean(selectedFacts) &&
    selectedRoute?.key === payRoute?.key;
  if (
    !hasFactsError &&
    (isRunWaiting || isFundingWaiting || waitingHandoff || isBalanceWaiting)
  ) {
    progress = (
      <YStack gap="$2">
        {progress}
        <XStack jc="center">
          <Button
            testID="loan-refresh-transaction"
            size="small"
            variant="tertiary"
            loading={run.isRechecking || payWith.isRecheckingFunding}
            onPress={() => {
              if (isRunWaiting)
                void run
                  .reconcile()
                  .then(() => refresh())
                  .catch(() => {
                    // The Refresh stays until a fresh read succeeds.
                  });
              if (isFundingWaiting) void payWith.reconcileFunding();
              if (waitingHandoff)
                void refreshSupplyHandoff(waitingHandoff, currentHandoffScope);
              if (waitingHandoff || isBalanceWaiting)
                void refresh().catch(() => {
                  // The Refresh stays until a fresh read succeeds.
                });
            }}
          >
            {intl.formatMessage({ id: ETranslations.global_refresh })}
          </Button>
        </XStack>
      </YStack>
    );
  }

  // ---------- Done ----------

  const { acknowledgeDone } = run;
  const isClosingDone = useRef(false);
  const closeDone = useCallback(
    (openPortfolio: boolean) => {
      if (isClosingDone.current) return;
      isClosingDone.current = true;
      // Closing always closes: what the Done kept is let go of on the way
      void acknowledgeDone();
      if (!openPortfolio) {
        // Done goes back to where the window was opened (12-06 Q2 rule 2)
        navigation.pop();
        return;
      }
      if (platformEnv.isNative) {
        navigation.popStack();
        EarnNavigation.pushToEarnPositions(navigation);
        return;
      }
      navigation.pop();
      void EarnNavigation.popToEarnHome(navigation, { tab: 'portfolio' });
    },
    [acknowledgeDone, navigation],
  );
  const done =
    completedDone &&
    isLoanOwnerVerified() &&
    selectedFacts?.networkAccountId === completedDone.plan.networkAccountId &&
    selectedRoute?.market.networkId ===
      completedDone.plan.route.market.networkId &&
    selectedFacts.accountAddress &&
    isTaskAccountAddress(
      {
        networkId: selectedRoute.market.networkId,
        accountAddress: selectedFacts.accountAddress,
      },
      completedDone.plan.accountAddress,
    )
      ? completedDone
      : undefined;
  const doneView = done ? <LoanDoneView done={done} /> : null;
  // A press with no loan supplied alone
  const isDoneSupplyAlone =
    done !== undefined && !toBigNumber(done.plan.borrowAmount).gt(0);

  // ---------- The modal ----------

  // The markets beside the form where the window holds them; under the
  // form's figures otherwise, as on a phone, in a modal of the usual width.
  // The done view is one column at the usual width too
  const isBeside = isWindowColumns && !done;
  useEffect(() => {
    if ((wide !== false) !== isBeside) {
      navigation.setParams({ wide: isBeside });
    }
  }, [isBeside, navigation, wide]);
  // D206 in the window (768 px and wider): the done view fills the fixed
  // 640x640 frame, centred, with no title bar; on native and in narrower
  // windows it keeps the title bar and starts at the top (12-06 Q2)
  const isDoneFrame = isEarnDoneWindowFrame({
    isDone: Boolean(done),
    isEarnDesktopDesign,
  });
  // The Earn window's History button, in the same place: its clock, its
  // word on hover, at every width off native (LOANS-15). Off while a press
  // runs (G5.21) and until the account and the market are known
  const isHistoryOff = isHistoryLocked || !canOpenHistory;
  const renderHistory = useCallback(() => {
    if (needsAccount && isEarnDesktopDesign) {
      return (
        <HeaderRightView
          {...LOADING_HEADER_CONTROLS}
          historyIconOnly
          isDesktopOfferPicker
        />
      );
    }
    // The phone design's clock alone, its title the picks (P430)
    return isEarnDesktopDesignPlatform() || isPhoneSheet ? (
      <IconButton
        testID="earn-loan-history"
        icon="ClockTimeHistoryOutline"
        variant="tertiary"
        size="small"
        title={historyLabel}
        hotKey
        aria-label={historyLabel}
        disabled={isHistoryOff}
        onPress={() => {
          if (!historyLocked.current) handleOpenHistory();
        }}
      />
    ) : (
      <Button
        testID="earn-loan-history"
        h="$8"
        mr="unset"
        variant="tertiary"
        icon="ClockTimeHistoryOutline"
        size="small"
        disabled={isHistoryOff}
        onPress={() => {
          if (!historyLocked.current) handleOpenHistory();
        }}
      >
        {historyLabel}
      </Button>
    );
  }, [
    handleOpenHistory,
    historyLabel,
    isHistoryOff,
    isPhoneSheet,
    needsAccount,
    isEarnDesktopDesign,
  ]);
  // The done view names what went in (a supply alone, its token only); the
  // form is the Loans window, its picks heading the form
  const renderDoneTitle = useCallback(
    () =>
      done ? (
        <LoanPairTitle
          collateral={
            done.supplied
              ? (done.plan.supplyToken ?? done.plan.route.collateral)
              : undefined
          }
          borrow={isDoneSupplyAlone ? undefined : done.plan.route.borrow}
        />
      ) : null,
    [done, isDoneSupplyAlone],
  );
  // The picks as their network sees them: a kind's logos are its tokens
  // there
  const supplyTokensShown = useMemo(
    () => scopeAssetSelectTokens(supplyTokens, scopeNetworkId),
    [scopeNetworkId, supplyTokens],
  );
  const borrowTokensShown = useMemo(
    () => scopeAssetSelectTokens(borrowTokens, scopeNetworkId),
    [borrowTokens, scopeNetworkId],
  );
  // Each half in the steps' word, so the bar reads as the press runs, with
  // the network both picks are on
  const pickRow = (
    <LoanPickBar
      // The phone design's title too (P430)
      inHeader={isBeside || isPhoneSheet}
      supply={{
        locked: isLocked,
        loading: pendingPick === 'supply' && !catalogError && !wallet.hasError,
        testID: 'earn-loan-collateral-pick',
        caption: supplyWord,
        pick: collateralPick,
        tokens: supplyTokensShown,
        purpose: 'loanSupply',
        fallbackLogoURI: collateralLogo,
        onPress: openCollateralSelect,
      }}
      borrow={{
        locked: isLocked,
        loading: pendingPick === 'borrow' && !catalogError,
        testID: 'earn-loan-borrow-pick',
        caption: intl.formatMessage({ id: ETranslations.global_borrow }),
        pick: borrowPick,
        tokens: borrowTokensShown,
        purpose: 'loanBorrow',
        fallbackLogoURI: borrowLogo,
        onPress: openBorrowSelect,
      }}
      network={scopeNetwork}
    />
  );
  const windowTitle = intl.formatMessage({
    id: ETranslations.earn_loans__action,
  });
  // Beside the markets the picks are the window's header: their roles
  // ("Supply", "Borrow") say what the window does, and both columns start
  // right under it. The network they share stands over the markets' column,
  // History at its right
  const renderPickTitle = () => pickRow;
  // In every state but the done view (LOANS-16)
  const showsHistory = !done;
  let renderHeaderRight: ComponentProps<typeof Page.Header>['headerRight'];
  if (isBeside && !done) {
    renderHeaderRight = () => (
      <EarnHeaderOffersSide
        width={EARN_DESKTOP_OFFER_ROUTES_COLUMN_WIDTH - 20}
        network={
          <LoanPickNetwork
            locked={isLocked}
            network={scopeNetwork}
            networks={collateralNetworks}
            onSelect={handleNetworkPick}
          />
        }
      >
        {showsHistory ? renderHistory() : null}
      </EarnHeaderOffersSide>
    );
  } else if (showsHistory) {
    renderHeaderRight = renderHistory;
  }

  // A kind of token on a side: each card names its own pair. A card Pay
  // with's token (the one picked, else the wallet's largest holding of the
  // card's collateral) doesn't pay for as it is says what comes first: a
  // swap there, or a bridge from another network
  const isPayLoaded = payWith.isLoaded;
  // Keep the opened market's explanation first even after a manual switch.
  const openedItem = routeKey
    ? items.find((item) => item.route.key === routeKey)
    : undefined;
  const leadingKey =
    isFactsLoaded &&
    openedItem &&
    isLendingClosed(openedItem.metrics.block) &&
    stopsPlan(openedItem.metrics.block)
      ? openedItem.route.key
      : undefined;
  const listItems = useMemo(() => {
    const listed = items.map((item) => {
      const payPath = isPayLoaded ? payPathOf(item.route) : 'direct';
      const isHandedOff = Boolean(
        activeHandoff &&
        isHandoffVerified &&
        item.route.key === activeHandoff.routeKey,
      );
      const isSwapPathSupported =
        payPath !== 'swap' ||
        (() => {
          const routePayer = payTokenFor(
            item.route.collateral.symbol,
            item.route.market.networkId,
          );
          if (
            tokenRebaseUtils.isScalingBalanceMultiplier(
              routePayer?.token.balanceMultiplier,
            )
          ) {
            return false;
          }
          const output = buildLoanSwapOutput({
            networkId: item.route.market.networkId,
            collateral: item.route.collateral,
            heldTokens: payWith.payTokens,
            accountId: byRoute.get(item.route.key)?.networkAccountId,
          });
          return usesWays
            ? canVerifyEarnStandaloneSwapOutput({
                payNetworkId: item.route.market.networkId,
                token: output,
              })
            : canVerifyEarnSwapOutput({
                payNetworkId: item.route.market.networkId,
                token: output,
              });
        })();
      const isBridgePathSupported = payPath !== 'bridge' || usesWays;
      // Picking an alternative can open the account action or start a
      // lower-LTV plan. Neither is permission to submit the reference loan.
      const { block } = item.metrics;
      const canStartOver =
        missingOpenedRoute &&
        (block?.kind === 'account' ||
          (block?.kind === 'maxLtv' && block.maxLtv > 0));
      return {
        ...item,
        pairLabel: isClassMode
          ? `${item.route.collateral.symbol} / ${item.route.borrow.symbol}`
          : undefined,
        payPath:
          payPath === 'direct' ||
          isHandedOff ||
          !isSwapPathSupported ||
          !isBridgePathSupported
            ? undefined
            : payPath,
        isBlocked: !canStartOver && isLoanPlanStopped(block, isSupplyAlone),
      };
    });
    // Its pair's leading market keeps its place over the others, whatever the
    // rates
    const rankOf = ({ route: { key, market } }: ILoanRouteItem) => {
      if (key === leadingKey) return 0;
      return foldCount && isLeadLoanMarket(market) ? 1 : 2;
    };
    return listed.toSorted((a, b) => rankOf(a) - rankOf(b));
  }, [
    activeHandoff,
    byRoute,
    foldCount,
    isHandoffVerified,
    isClassMode,
    isPayLoaded,
    isSupplyAlone,
    items,
    leadingKey,
    missingOpenedRoute,
    payPathOf,
    payTokenFor,
    payWith.payTokens,
    usesWays,
  ]);

  const retryFacts = async () => {
    if (isSupplyRefreshPending && supplyRefresh?.sourcePending)
      void refreshSupplyHandoff(
        supplyRefresh.sourcePending,
        currentHandoffScope,
      );
    await refresh().catch((error: unknown) => {
      defaultLogger.staking.page.workflowDiagnostic(
        {
          flow: 'borrow',
          step: 'retryLoanFacts',
          reason: 'refreshFailed',
        },
        error,
      );
    });
  };
  const unavailableRoute = (() => {
    if (
      !keepOpenedRoute ||
      !routeKey ||
      isPickListed ||
      !isMarketsLoaded ||
      hasListError
    )
      return undefined;
    const [marketKey, supplyKey] = routeKey.split('|');
    const source = markets.find(
      ({ market }) => buildBorrowMarketKey(market) === marketKey,
    );
    if (source?.reservesUnavailable) return undefined;
    const marketName =
      source && getMarketOfferLabels(source.market).marketLabel;
    // On native a failed first read returns the market without its reserves.
    // A pair of Morpho's without them isn't lent any more
    if (source && !source.reserves && !source.listing)
      return {
        text: `${marketName} · ${earnCopy.loadFailed}`,
        loadFailed: true,
      };
    const collateralUnavailable = source?.reserves?.supply?.assets?.some(
      (asset) =>
        asset.canBeCollateral === false &&
        isSameReserve(
          {
            reserveAddress: asset.reserveAddress || asset.token.symbol,
            symbol: asset.token.symbol,
          },
          { reserveAddress: supplyKey, symbol: routeCollateral },
          source.market.networkId,
        ),
    );
    const reason = collateralUnavailable
      ? `${routeCollateral} ${intl.formatMessage({ id: ETranslations.defi_collateral })}`
      : `${pickLabel(collateralPick)} / ${pickLabel(borrowPick)}`;
    return {
      text: [marketName, reason, earnCopy.loanDataUnavailable]
        .filter(Boolean)
        .join(' · '),
      loadFailed: false,
    };
  })();
  // A read that failed says what it couldn't load, its Retry in the markets'
  // own column (GLOBAL-08)
  const routeNotices = (
    <>
      {unavailableRoute ? (
        <SizableText
          testID="earn-loan-market-unavailable"
          size="$bodyMd"
          color="$textCaution"
          px="$3"
          py="$2"
        >
          {unavailableRoute.text}
        </SizableText>
      ) : null}
      {hasListError ? (
        <EarnAccountMarketsError
          title={earnCopy.loadFailed}
          onRetry={retryList}
        />
      ) : null}
      {!hasListError && hasFactsError ? (
        <EarnAccountMarketsError
          testID="loan-refresh-positions"
          title={earnCopy.loadFailed}
          onRetry={retryFacts}
        />
      ) : null}
      {wallet.hasError || payWith.hasError ? (
        <EarnAccountMarketsError
          testID="earn-loan-wallet-retry"
          title={earnCopy.loadFailed}
          onRetry={async () => {
            await Promise.all([
              ...(wallet.hasError ? [wallet.refresh()] : []),
              ...(payWith.hasError ? [payWith.refresh()] : []),
            ]);
          }}
        />
      ) : null}
    </>
  );
  // A market that failed keeps a card that names it (GLOBAL-08)
  const routeFailedMarkets = hasListError ? undefined : failedMarkets;
  const routeEmptyText = earnCopy.loanNoMarket(
    pickLabel(collateralPick),
    pickLabel(borrowPick),
  );
  const moreToggle = foldCount ? (
    <EarnMoreToggle
      testID="earn-loan-routes-more"
      count={foldCount}
      isExpanded={!isFolded}
      onPress={() =>
        handleNetworkPick(
          isFolded ? undefined : LEAD_LOAN_NETWORK_ID,
          !isFolded,
        )
      }
    />
  ) : undefined;
  const routeList = (
    <>
      {routeNotices}
      {listItems.length || (!hasListError && !unavailableRoute?.loadFailed) ? (
        <LoanRouteList
          items={listItems}
          failedMarkets={routeFailedMarkets}
          onRetryFailed={retryFailedReserves}
          selectedKey={isPickListed ? pickedKey : undefined}
          isLoading={!isMarketsLoaded}
          comingCount={comingCount}
          isSettled={isFactsLoaded}
          currency={currency}
          emptyText={routeEmptyText}
          onSelect={isLocked ? noop : handlePickRoute}
          // Beside the form the picked market's pages stand under the button
          onOpenReserve={
            // eslint-disable-next-line no-nested-ternary
            isBeside ? undefined : isLocked ? noop : handleOpenReserve
          }
        />
      ) : null}
      {/* A leading market's pair: its others come with every network */}
      {moreToggle ? <Stack px="$4">{moreToggle}</Stack> : null}
    </>
  );
  // ---------- The phone design's panel (P430) ----------

  // The Markets page (P432) lists what the cards would: the form publishes
  // them while it is up, and a pick there comes back here, the amounts kept
  const sheetId = useId();
  const handleOpenMarkets = useCallback(() => {
    if (isLocked) return;
    navigation.push(EModalStakingRoutes.EarnLoanMarkets, { sheetId });
  }, [isLocked, navigation, sheetId]);
  // The network both picks are on stands over the Markets page's cards (P450)
  const phoneNetworkField = isPhoneSheet ? (
    <LoanPickNetwork
      locked={isLocked}
      network={scopeNetwork}
      networks={collateralNetworks}
      onSelect={(networkId) => handleNetworkPick(networkId)}
    />
  ) : undefined;
  // Every render: the page follows the figures and the pick as they change
  useLayoutEffect(() => {
    if (!isPhoneSheet) {
      // A web window widened past 768 px: the Markets page over it closes
      clearLoanMarketsSheet(sheetId);
      return;
    }
    publishLoanMarketsSheet(sheetId, {
      items: listItems,
      selectedKey: isPickListed ? pickedKey : undefined,
      isLoading: !isMarketsLoaded,
      comingCount,
      isSettled: isFactsLoaded,
      currency,
      emptyText: routeEmptyText,
      failedMarkets: routeFailedMarkets,
      onRetryFailed: retryFailedReserves,
      notices: routeNotices,
      networkField: phoneNetworkField,
      moreToggle,
      disabled: isLocked,
      onSelect: handlePickRoute,
    });
  });
  useEffect(() => () => clearLoanMarketsSheet(sheetId), [sheetId]);
  const selectedListItem = selectedRoute
    ? listItems.find((item) => item.route.key === selectedRoute.key)
    : undefined;
  // The market the form is on, as one card a press opens the Markets page
  // from; where no market offers the pair, what the list says
  const phoneMarket =
    isMarketsLoaded && !selectedListItem ? (
      routeList
    ) : (
      <YStack gap="$2">
        {routeNotices}
        <LoanPhoneMarketCard
          item={selectedListItem}
          isLoading={!isMarketsLoaded}
          currency={currency}
          disabled={isLocked}
          onPress={handleOpenMarkets}
        />
      </YStack>
    );

  // ---------- The ways (WAYS-01, WAYS-02) ----------

  // Short of what the box takes, or of the network fee of the press's first
  // step on the market's network: the ways to bring the rest in, over the
  // button that runs them (D441, D443; the phone design's P443, P444). From
  // another network, the bridge that brings the collateral there
  const canUseWays = Boolean(
    usesWays &&
    !hasNoWallet &&
    phase === 'idle' &&
    !isFormBusy &&
    !activeHandoff &&
    !isFundingUnavailable &&
    !run.fundedSupplyAmount &&
    !payWith.hasFundedSwap &&
    !isBorrowOnlyContinuation &&
    isMarketsLoaded &&
    (!isListGenerationCurrent || isListGenerationCurrent(listGeneration)) &&
    selectedMarketAvailable &&
    (!hasCollateral || selectedRoute?.key === payRoute?.key) &&
    isLoanOwnerVerified() &&
    ownerReady &&
    amountsFit &&
    // A now-empty payer can invalidate the preview after a send. Keep
    // watching that payment. A new press still requires isPlanReady.
    (!stopsPlan(planBlock) || (isTransferHeld && isStandaloneTransferStep)),
  );
  // What the box pays with: the pay token, or the collateral itself
  const principalToken = useMemo<IToken | undefined>(() => {
    if (isSwapping || wrappedFundingToken) return payToken?.token;
    return collateralToken
      ? { ...collateralToken, isNative: !collateralToken.address }
      : undefined;
  }, [collateralToken, isSwapping, payToken?.token, wrappedFundingToken]);
  const principalAccountId = isSwapping
    ? payToken?.accountId
    : selectedFacts?.networkAccountId;
  // Pay with's price where it is the box's token
  const principalPriceUsd =
    payToken &&
    principalToken &&
    payToken.networkId === boxNetworkId &&
    isSameSymbol(payToken.token.symbol, principalToken.symbol)
      ? payToken.priceUsd
      : undefined;
  const canFundPrincipal =
    canUseWays &&
    hasCollateral &&
    (!isSwapping ||
      (payWith.isLoaded &&
        !payWith.hasError &&
        isPayBalanceCurrent() &&
        !payToken?.isHoldingFallback));
  const indexedOwnerId = loanAccount.indexedAccountId;
  // The payment across lands on the market's network: the collateral there,
  // all of the typed amount in its units (the same coin one for one, another
  // at the two prices, both in the markets' currency)
  const landingToken = useMemo<IToken | undefined>(
    () =>
      isStandaloneTransferStep && collateralToken
        ? {
            address: collateralToken.address,
            decimals: collateralToken.decimals,
            isNative: !collateralToken.address,
            symbol: collateralToken.symbol,
            name: collateralToken.name,
            logoURI: collateralToken.logoURI,
          }
        : undefined,
    [collateralToken, isStandaloneTransferStep],
  );
  // What the wallet holds of it there already, the bridged or swapped amount
  // once it lands
  const landingAccountId = selectedFacts?.networkAccountId;
  const landedPayToken = landingToken
    ? payWith.payTokens.find(
        (item) =>
          item.networkId === marketNetworkId &&
          (!item.accountId || item.accountId === landingAccountId) &&
          (item.token.address !== undefined && marketNetworkId
            ? matchesEarnDepositToken(
                item.token,
                item.networkId,
                landingToken,
                marketNetworkId,
              )
            : isSameSymbol(item.token.symbol, landingToken.symbol)),
      )
    : undefined;
  const landedBalance = landedPayToken?.amount ?? '0';
  const landingCollateralPrice = selectedFacts?.collateralPrice;
  const priceBridgeStepAmount =
    landingToken && payToken
      ? getEarnBridgeStepAmount({
          amount: collateralAmount,
          paySymbol: payToken.token.symbol,
          payPriceUsd: payPrice === undefined ? undefined : String(payPrice),
          depositSymbol: landingToken.symbol,
          depositPriceUsd:
            landingCollateralPrice === undefined
              ? undefined
              : String(landingCollateralPrice),
        })
      : undefined;
  const liveQuotedSupply = payWith.estimatedSupply || undefined;
  const transferCapAmount =
    priceBridgeStepAmount && liveQuotedSupply
      ? BigNumber.maximum(priceBridgeStepAmount, liveQuotedSupply).toFixed()
      : (priceBridgeStepAmount ?? liveQuotedSupply);
  // Keep a positive need amount once a transfer is sent or resumed, even when
  // the paying balance drops to 0 or USD prices are unavailable in another
  // display currency (CNY/EUR)
  const bridgeStepAmount =
    transferCapAmount ??
    (landingToken && payToken && hasCollateral ? collateralAmount : undefined);
  // One unit of the collateral in USD, for the ways to weigh another coin
  // against it: Pay with's own where it is the same coin
  let landingPriceUsd: string | undefined;
  if (landingToken && payToken?.priceUsd) {
    if (isSameSymbol(payToken.token.symbol, landingToken.symbol)) {
      landingPriceUsd = payToken.priceUsd;
    } else if (payPrice && landingCollateralPrice) {
      landingPriceUsd = new BigNumber(payToken.priceUsd)
        .times(landingCollateralPrice)
        .div(payPrice)
        .toFixed();
    }
  }
  // Pay with on another network pays the whole amount (12-10): all of it
  // goes across to the collateral there, whatever that network holds
  // already, and the press then supplies what landed. The need is all of
  // it, against what is there, so the ways see it land. Short by this very
  // payment, sent before the window closed, it stays on it
  const isTransfer =
    isStandaloneTransferStep &&
    (!isInsufficient ||
      Boolean(
        hasCollateral &&
        payToken &&
        landingToken &&
        marketNetworkId &&
        landingAccountId &&
        isEarnTransferSent({
          need: {
            networkId: marketNetworkId,
            accountId: landingAccountId,
            token: landingToken,
          },
          source: payToken,
          fromAmount: collateralAmount,
          scope: payWith.fundingKey,
        }),
      ));
  const canFundTransfer =
    canUseWays &&
    isTransfer &&
    Boolean(payWith.fundingKey) &&
    payWith.isLoaded &&
    !payWith.hasError &&
    isPayBalanceCurrent();
  const landingNeed = useMemo(
    () =>
      canFundTransfer &&
      landingToken &&
      bridgeStepAmount &&
      marketNetworkId &&
      landingAccountId
        ? buildEarnTransferNeed({
            token: landingToken,
            networkId: marketNetworkId,
            accountId: landingAccountId,
            walletId: accountUtils.getWalletIdFromAccountId({
              accountId: landingAccountId,
            }),
            indexedAccountId: indexedOwnerId,
            priceUsd: landingPriceUsd,
            amount: bridgeStepAmount,
            balance: landedBalance,
          })
        : undefined,
    [
      bridgeStepAmount,
      canFundTransfer,
      indexedOwnerId,
      landedBalance,
      landingAccountId,
      landingPriceUsd,
      landingToken,
      marketNetworkId,
    ],
  );
  const principalNeed = useMemo(
    () =>
      canFundPrincipal && principalToken && principalAccountId && boxNetworkId
        ? buildEarnBalanceNeed({
            token: principalToken,
            networkId: boxNetworkId,
            accountId: principalAccountId,
            walletId: accountUtils.getWalletIdFromAccountId({
              accountId: principalAccountId,
            }),
            indexedAccountId: indexedOwnerId,
            priceUsd: principalPriceUsd,
            amount: collateralAmount,
            balance: boxBalance,
          })
        : undefined,
    [
      boxBalance,
      boxNetworkId,
      canFundPrincipal,
      collateralAmount,
      indexedOwnerId,
      principalAccountId,
      principalPriceUsd,
      principalToken,
    ],
  );
  // Where Pay with itself is short, the ways bring that in first, on its own
  // network (P443)
  const balanceNeed = isTransfer ? landingNeed : principalNeed;
  const isBalanceShort = isEarnWayShort(balanceNeed?.amount);
  // The press's first step on the market's network: the supply, or the
  // loan alone. A swap before it is the swap's own confirm to price
  const feeAction: 'supply' | 'borrow' = hasCollateral ? 'supply' : 'borrow';
  const feeAmount = hasCollateral
    ? supplyAmountOf(selectedRoute)
    : borrowAmount;
  const feeReserve = hasCollateral
    ? (wrappedFundingToken ?? collateralToken)?.reserveAddress
    : borrowToken?.reserveAddress;
  const canEstimateFee =
    canUseWays &&
    // The standalone transfer's own fee is the Swap confirm's, which runs it
    !isStandaloneTransferStep &&
    !isBalanceShort &&
    shouldEstimateEarnFee({
      amount: feeAmount,
      isInsufficientBalance: isInsufficient,
    });
  const feeNetworkId = selectedRoute?.market.networkId;
  const feeProvider = selectedRoute?.market.provider;
  const feeMarketAddress = selectedRoute?.market.marketAddress;
  const feeAccountId = selectedFacts?.networkAccountId;
  const feeRequest = useMemo(
    () =>
      canEstimateFee &&
      feeNetworkId &&
      feeProvider &&
      feeMarketAddress &&
      feeReserve !== undefined &&
      feeAccountId
        ? {
            networkId: feeNetworkId,
            provider: feeProvider,
            marketAddress: feeMarketAddress,
            reserveAddress: feeReserve,
            accountId: feeAccountId,
            action: feeAction,
            amount: feeAmount,
          }
        : undefined,
    [
      canEstimateFee,
      feeAccountId,
      feeAction,
      feeAmount,
      feeMarketAddress,
      feeNetworkId,
      feeProvider,
      feeReserve,
    ],
  );
  const { result: feeAnswer } = usePromiseResult(
    async () => {
      if (!feeRequest) return undefined;
      const answer = await backgroundApiProxy.serviceStaking
        .getBorrowEstimateFee(feeRequest)
        .catch(() => undefined);
      return answer ? { request: feeRequest, answer } : undefined;
    },
    [feeRequest],
    { debounced: 350 },
  );
  // Only the answer for the amounts on screen
  const estimatedFee =
    feeAnswer?.request === feeRequest ? feeAnswer?.answer : undefined;
  // The network's coin the press spends itself, on top of the fee
  let reservedNativeAmount: string | undefined;
  if (hasCollateral) {
    if (!isSwapping && directSupplyToken && !directSupplyToken.address) {
      reservedNativeAmount = feeAmount;
    } else if (
      isSwapping &&
      !wrappedFundingToken &&
      payToken?.token.isNative &&
      payToken.networkId === feeNetworkId
    ) {
      reservedNativeAmount = collateralAmount;
    }
  }
  const feeShortfall = useEarnFeeShortfall({
    accountId: feeAccountId,
    networkId: feeNetworkId,
    feePayerAddress: selectedFacts?.accountAddress,
    feeFiatValue: estimatedFee?.feeFiatValue,
    reservedNativeAmount,
    isSponsored: estimatedFee?.sponsor?.sponsored,
    enabled: canEstimateFee,
  });
  // Paid from another network, the coin the fee wants is named with its own
  const feeShortReason = useEarnFeeShortReason(feeShortfall.feeShortfall, {
    withNetwork: Boolean(boxNetworkId && boxNetworkId !== feeNetworkId),
  });
  const refreshPayWith = payWith.refresh;
  const refreshBoxBalance = useCallback(
    () => (isSwapping ? refreshPayWith() : refresh()),
    [isSwapping, refresh, refreshPayWith],
  );
  // The payment across goes from what Pay with picked, exactly as typed
  const waySources = useMemo(() => {
    if (!isTransfer) return payWith.payTokens;
    return payToken ? [payToken] : [];
  }, [isTransfer, payToken, payWith.payTokens]);
  const transfer = useMemo(
    () =>
      isTransfer && payToken
        ? {
            source: payToken,
            fromAmount: collateralAmount,
            scope: payWith.fundingKey,
          }
        : undefined,
    [collateralAmount, isTransfer, payToken, payWith.fundingKey],
  );
  const wayPick = useEarnWaysNeed({
    balanceNeed,
    feeNeed: feeShortfall.need,
    isFeeShort: feeShortfall.isFeeShort,
  });
  const checkBeforeStandaloneTransfer = useCallback(
    async (minToAmount: string) => {
      if (
        !isCurrentMarketList() ||
        !isSendCurrent() ||
        !isFactsCurrent() ||
        !selectedRoute ||
        !selectedFacts?.networkAccountId ||
        !selectedFacts.accountAddress ||
        selectedRoute.key !== payRoute?.key
      ) {
        return false;
      }
      const accepted = await ensureRiskAccepted({
        provider: selectedRoute.market.provider,
        symbol: selectedRoute.collateral.symbol,
        networkId: selectedRoute.market.networkId,
      });
      if (!accepted || !isSendCurrent() || !isCurrentMarketList()) {
        return false;
      }
      const accountMatches = await isTaskAccountCurrent({
        accountId: selectedFacts.networkAccountId,
        networkId: selectedRoute.market.networkId,
        accountAddress: selectedFacts.accountAddress,
      }).catch(onLoanAccountReadFailed);
      if (!accountMatches || !isSendCurrent() || !isCurrentMarketList()) {
        void refresh();
        return false;
      }
      const checkedSupply = getEarnSwapDepositPreviewAmount(
        minToAmount,
        selectedRoute.collateral.decimals,
      );
      const checkedMetrics = getLoanCardMetrics({
        route: selectedRoute,
        facts: selectedFacts,
        collateralAmount: checkedSupply ?? '',
        borrowAmount,
        ltvStage,
        isReference: isReferencePlan,
      });
      if (
        !checkedSupply ||
        isLoanPlanStopped(checkedMetrics.block, isSupplyAlone)
      ) {
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.defi_action_unavailable__msg,
          }),
        });
        return false;
      }
      return true;
    },
    [
      borrowAmount,
      ensureRiskAccepted,
      intl,
      isCurrentMarketList,
      isFactsCurrent,
      isReferencePlan,
      isSendCurrent,
      isSupplyAlone,
      ltvStage,
      payRoute?.key,
      refresh,
      selectedFacts,
      selectedRoute,
    ],
  );
  const handleSendTransfer = useCallback<
    NonNullable<Parameters<typeof useEarnWays>[0]['sendTransfer']>
  >(
    (way, helpers) =>
      payWith.sendTransfer(way, helpers, {
        beforeSend: checkBeforeStandaloneTransfer,
      }),
    [checkBeforeStandaloneTransfer, payWith],
  );
  const ways = useEarnWays({
    need: wayPick.need,
    purpose: wayPick.purpose,
    sources: waySources,
    transfer: wayPick.purpose === 'balance' ? transfer : undefined,
    // Sent from this window, with no Swap page between (12-11)
    sendTransfer: handleSendTransfer,
    pairOutsideWays: true,
    refresh:
      wayPick.purpose === 'balance' ? refreshBoxBalance : feeShortfall.refresh,
    isCurrent: isSendCurrent,
    verifyCurrent: isExternalLoan ? owner.verifyCurrent : undefined,
    enabled: canUseWays,
  });
  // While the ways have the button it runs the way picked, and says so
  const waysButton = canUseWays && ways.active ? ways.button : undefined;
  // The fee can't be paid: the fee's ways, or nothing
  const isFeeShort = canUseWays && !isBalanceShort && feeShortfall.isFeeShort;
  // The payment on its way, or landed: what it pays with and the amount hold
  // still
  const isTransferRunning =
    isTransfer && (ways.phase === 'funding' || ways.phase === 'added');
  useEffect(() => {
    setTransferHeld(isTransferRunning);
  }, [isTransferRunning]);
  const landedPayKey = landedPayToken?.key;
  const { setPickedKey: setPayPickedKey } = payWith;
  // The added notice can outlive the market row. Capture the original
  // payment once, before a refresh can change the quote or the payer.
  const [landedTransfer, setLandedTransfer] = useState<{
    amount: string;
    cap?: string;
    wallet: string;
    market: string;
    funding: string;
    input: string;
  }>();
  const isAdded = ways.phase === 'added';
  const wasAdded = useRef(false);
  const { fundingKey } = payWith;
  const landingMarketKey = selectedRoute?.key;
  useEffect(() => {
    const justAdded = isAdded && !wasAdded.current;
    wasAdded.current = isAdded;
    if (
      justAdded &&
      isTransfer &&
      ways.landed &&
      landingMarketKey &&
      fundingKey
    ) {
      setLandedTransfer({
        amount: ways.landed,
        // For a standalone swap the matched order supersedes the fiat
        // estimate. Bridges keep their existing sent-amount ceiling.
        cap: isBridgeStep
          ? transferCapAmount
          : (ways.landedOrderAmount ?? transferCapAmount),
        wallet: walletScope,
        market: landingMarketKey,
        funding: fundingKey,
        input: rawCollateralAmount,
      });
    }
  }, [
    fundingKey,
    isAdded,
    isBridgeStep,
    isTransfer,
    landingMarketKey,
    rawCollateralAmount,
    transferCapAmount,
    walletScope,
    ways.landed,
    ways.landedOrderAmount,
  ]);

  const landingDecimals = landingToken?.decimals;
  useEffect(() => {
    if (!landedTransfer) return;
    // A missing key is a transient read. A different key is a different
    // intent, even if both accounts use the same token and amount.
    if (
      landedTransfer.wallet !== walletScope ||
      landedTransfer.input !== rawCollateralAmount ||
      (pickedKey && pickedKey !== landedTransfer.market) ||
      (landingMarketKey && landingMarketKey !== landedTransfer.market) ||
      (fundingKey && fundingKey !== landedTransfer.funding)
    ) {
      setLandedTransfer(undefined);
      return;
    }
    if (
      isAdded ||
      !landingMarketKey ||
      !fundingKey ||
      !landedPayKey ||
      landingDecimals === undefined ||
      !isSendCurrent() ||
      !isPayBalanceCurrent()
    )
      return;
    setLandedTransfer(undefined);
    const sent = new BigNumber(landedTransfer.cap ?? '');
    let next = new BigNumber(landedTransfer.amount);
    if (sent.isFinite() && sent.gt(0) && next.gt(sent)) next = sent;
    next = next.decimalPlaces(landingDecimals, BigNumber.ROUND_DOWN);
    if (!next.gt(0)) return;
    // A direct supply reads market facts, not the wallet that just
    // observed delivery. Do not offer another top-up on the stale read.
    setSupplyRefresh({
      routeKey: landingMarketKey,
      revision: nextFactsRevision(),
      accountId: loanAccount.accountId,
      indexedAccountId: loanAccount.indexedAccountId,
      networkAccountId: landingAccountId,
    });
    void refresh().catch((error: unknown) => {
      defaultLogger.staking.page.workflowDiagnostic(
        {
          flow: 'borrow',
          step: 'refreshLoanAfterPayment',
          reason: 'refreshFailed',
        },
        error,
      );
    });
    landedHandOverRef.current = true;
    setCollateralAmount(next.toFixed());
    setPayPickedKey(landedPayKey);
  }, [
    fundingKey,
    isAdded,
    isPayBalanceCurrent,
    isSendCurrent,
    landedPayKey,
    landedTransfer,
    landingAccountId,
    landingDecimals,
    landingMarketKey,
    loanAccount.accountId,
    loanAccount.indexedAccountId,
    nextFactsRevision,
    refresh,
    pickedKey,
    rawCollateralAmount,
    setCollateralAmount,
    setPayPickedKey,
    walletScope,
  ]);
  // Landed, until Pay with takes it: the button stays as added
  const isHandingOver = Boolean(landedTransfer) && ways.phase !== 'added';
  let waysRow: ReactNode = null;
  // The payment across runs from the button, the steps saying where it is
  if (canUseWays && isBalanceShort && !isTransfer) {
    waysRow = <EarnWaysRow ways={ways} pb="$3" />;
  } else if (isFeeShort) {
    waysRow = (
      <EarnWaysRow ways={ways} compact reason={feeShortReason} pb="$3" />
    );
  }
  // The price that would liquidate the loan is the one figure to read before
  // the press (12-10): one row right over the button, before the ways and
  // the steps, in the figures' column whether the button ends the form or
  // stands in the modal's footer
  let liquidationOverButton: ReactNode = null;
  if (liquidationRow && selectedRoute && !isFiguresLoading) {
    liquidationOverButton = isBeside ? (
      <YStack px={figurePadding} pb="$3" {...fadeInProps}>
        {liquidationRow}
      </YStack>
    ) : (
      <YStack px="$5" pt="$5" {...fadeInProps}>
        <YStack px={figurePadding}>{liquidationRow}</YStack>
      </YStack>
    );
  }
  // A hidden ways row renders nothing, so the gap stands only over one
  // that shows
  const footerExtra = liquidationOverButton ? (
    <YStack gap={isBeside ? undefined : '$3'}>
      {liquidationOverButton}
      {waysRow}
    </YStack>
  ) : (
    waysRow
  );

  // The button, as Swap's: under the form in a wide window, else the modal's
  // footer. With no wallet the window still shows every market's rates, and
  // the button connects one, as the deposit window's does (demo 10-29)
  // The whole payment goes from the ways once all the press needs is in, its
  // quote among it, under the plan's words; while it is out or landing the
  // ways say where it is, and the button stays as added until Pay with takes
  // what landed (12-10)
  const isTransferIdle =
    isTransfer && ways.phase === 'idle' && Boolean(waysButton);
  let submitText = buttonText;
  if (waysButton && !isTransferIdle) submitText = waysButton.label;
  if (isHandingOver) {
    submitText = intl.formatMessage({ id: ETranslations.added });
  }
  let submitIcon: IKeyOfIcons | undefined = waysButton?.icon;
  if (isHandingOver) submitIcon = 'CheckLargeOutline';
  const runWay = () => {
    if (isHandingOver || isAdded || (isTransferIdle && !isPlanReady)) return;
    // What pays and the market pressed on stay the pick while the payment runs
    if (isTransferIdle) {
      if (selectedRoute) setPickedKey(selectedRoute.key);
      payWith.holdPayer();
    }
    void ways.run();
  };
  // The payment across is the first of the press's steps: spinning while it
  // is out, the supply next once it landed
  const transferProgress =
    isTransferRunning || isHandingOver
      ? renderSteps(
          getLoanSteps({
            hasCollateral: true,
            hasLoan,
            conversion: conversion ?? 'bridge',
            hasApproval: false,
          }),
          ways.phase === 'funding' ? 1 : 2,
          ways.phase === 'funding',
        )
      : null;
  let action: ReactNode;
  if (hasNoWallet) {
    action = (
      <EarnFormFooter
        isInModalContext
        extraContent={footerExtra}
        confirmText={intl.formatMessage({
          id: ETranslations.global_connect_wallet,
        })}
        confirmButtonProps={{
          testID: 'earn-loan-connect-wallet',
          onPress: connectWallet,
        }}
      />
    );
  } else if (needsAccount) {
    const target = selectedFacts.createAddress;
    const handleAccountAction = async () => {
      if (isLocked || addressCreationPending.current || !isFactsCurrent())
        return;
      if (!target) {
        showAccountSelector();
        return;
      }
      if (
        !isCurrentMarketList() ||
        target.indexedAccountId !== loanAccount.indexedAccountId ||
        target.networkId !== selectedRoute?.market.networkId
      )
        return;
      addressCreationPending.current = true;
      setIsCreatingAddress(true);
      try {
        const created = await createAddress({
          num: 0,
          account: target,
          selectAfterCreate: false,
        });
        if (created?.accounts.length && isFactsCurrent()) await refresh();
      } catch (error) {
        showEarnErrorToast(
          error,
          intl.formatMessage({
            id: ETranslations.toast_create_address_failed_title,
          }),
        );
      } finally {
        addressCreationPending.current = false;
        setIsCreatingAddress(false);
      }
    };
    action = (
      <EarnFormFooter
        isInModalContext
        confirmText={
          target
            ? intl.formatMessage({ id: ETranslations.global_create_address })
            : earnCopy.switchAccount
        }
        confirmButtonProps={{
          testID: target
            ? 'earn-loan-create-address'
            : 'earn-loan-switch-account',
          loading: isCreatingAddress,
          disabled:
            isLocked ||
            !isFactsCurrent() ||
            Boolean(target && (!isMarketsLoaded || !selectedMarketAvailable)),
          onPress: handleAccountAction,
        }}
      />
    );
  } else {
    action = (
      <EarnFormFooter
        isInModalContext
        extraContent={footerExtra}
        secondaryAction={
          waysButton ? getEarnWaysSecondaryAction(ways) : undefined
        }
        progress={
          transferProgress ??
          (isFundingUnavailable || isStandaloneTransferStep || waysButton
            ? undefined
            : progress)
        }
        confirmText={submitText}
        confirmButtonProps={
          waysButton || isHandingOver
            ? {
                testID: 'earn-loan-submit',
                onPress: runWay,
                loading: Boolean(waysButton?.loading) && !isHandingOver,
                disabled:
                  isHandingOver ||
                  Boolean(waysButton?.disabled) ||
                  (isTransferIdle && !isPlanReady),
                ...(submitIcon ? { icon: submitIcon } : null),
              }
            : {
                testID: 'earn-loan-submit',
                onPress: handlePress,
                loading: isPressRunning,
                disabled: (!canStart || isFeeShort) && !isPressRunning,
                // A press keeps the button's look, a spinner added (LOANS-17)
                ...(isPressRunning ? { opacity: 1 } : null),
              }
        }
      />
    );
  }
  // 768 to 1023 px off native (the D design in one column): the markets
  // come right under the boxes, as the Earn window's list comes under its
  // amount (LOANS-15). Narrower, and on native, after the figures
  const isMarketsUnderBoxes = isEarnDesktopDesign && !isBeside;
  // The loan comes out of the collateral above it
  const boxesArrow = (
    <XStack jc="center" my="$-4" zIndex={1}>
      <Stack
        w="$8"
        h="$8"
        ai="center"
        jc="center"
        borderRadius="$full"
        bg="$bgApp"
      >
        <Stack
          w="$7"
          h="$7"
          ai="center"
          jc="center"
          borderRadius="$full"
          bg="$bgSubdued"
        >
          <Icon name="ArrowBottomOutline" size="$4" color="$iconSubdued" />
        </Stack>
      </Stack>
    </XStack>
  );
  // The phone design (P430): the picks are the title; the market as one
  // card under the boxes, then the bar, the figures, and the position over
  // the picked market's pages
  const phoneForm = (
    <YStack gap="$5">
      <YStack gap="$2">
        {collateralBox}
        {boxesArrow}
        {borrowBox}
      </YStack>
      {phoneMarket}
      {ltvBlock}
      {summary}
      {notes}
      {details}
      {selectedRoute && !isLocked ? (
        <LoanMarketLinks
          route={selectedRoute}
          onOpenReserve={handleOpenReserve}
        />
      ) : null}
    </YStack>
  );
  const form =
    doneView ??
    (isPhoneSheet ? (
      phoneForm
    ) : (
      <YStack gap="$5">
        {/* The picks top the boxes' stack; beside the markets they stand in
          the window's header instead */}
        <YStack gap="$2">
          {isBeside ? null : pickRow}
          {collateralBox}
          {boxesArrow}
          {borrowBox}
          {ltvBlock}
        </YStack>
        {isMarketsUnderBoxes ? routeList : null}
        {summary}
        {isBeside ? null : details}
        {isBeside ? notes : null}
        {isBeside ? action : null}
        {isBeside && selectedRoute && !isLocked ? (
          <LoanMarketLinks
            route={selectedRoute}
            needsAccount={needsAccount}
            onOpenReserve={handleOpenReserve}
          />
        ) : null}
        {isBeside || isMarketsUnderBoxes ? null : routeList}
        {isBeside ? null : notes}
      </YStack>
    ));

  const footer = done ? (
    <Page.Footer>
      <Page.FooterActions
        onCancelText={intl.formatMessage({
          id: ETranslations.earn_my_portfolio__title,
        })}
        onCancel={() => closeDone(true)}
        onConfirmText={intl.formatMessage({ id: ETranslations.global_done })}
        onConfirm={() => closeDone(false)}
        buttonContainerProps={EARN_FULL_WIDTH_BUTTONS}
        cancelButtonProps={{
          ...EARN_HALF_BUTTON,
          testID: 'earn-loan-done-portfolio',
        }}
        confirmButtonProps={{
          ...EARN_HALF_BUTTON,
          testID: 'earn-loan-done-finish',
        }}
      />
    </Page.Footer>
  ) : (
    action
  );

  if (!isSelectorStorageReady || (isExternalLoan && !ownerReady)) {
    const waiting = isBeside ? (
      <EarnWindowPlaceholder loan />
    ) : (
      <YStack p="$5">
        <Skeleton h="$10" />
      </YStack>
    );
    return (
      <Page>
        <Page.Header
          title={intl.formatMessage({ id: ETranslations.earn_loans__action })}
        />
        <Page.Body>
          {owner.hasError ? (
            <YStack p="$5">
              <EarnAccountMarketsError
                testID="earn-loan-owner-retry"
                onRetry={async () => {
                  await owner.retry();
                }}
              />
            </YStack>
          ) : (
            waiting
          )}
        </Page.Body>
      </Page>
    );
  }
  const formBody = isPhoneSheet ? (
    <LoansSheetPhoneLayout form={form} />
  ) : (
    <YStack
      testID="earn-loan-router"
      flex={isDoneFrame ? 1 : undefined}
      px="$5"
      pt="$2"
      pb="$5"
    >
      {form}
    </YStack>
  );
  return (
    // Beside the form, each column scrolls by itself and nothing else does
    <Page
      scrollEnabled={!isBeside}
      scrollProps={isDoneFrame ? DONE_FRAME_SCROLL_PROPS : FORM_SCROLL_PROPS}
    >
      {/* On desktop Page.Header writes navigation options. Leave the last
          header in place while the window is covered or animating out. */}
      {!isEarnDesktopDesign || isFocused ? (
        <Page.Header
          headerShown={isDoneFrame ? false : undefined}
          title={done ? undefined : windowTitle}
          headerTitle={
            // eslint-disable-next-line no-nested-ternary
            done
              ? renderDoneTitle
              : isBeside || isPhoneSheet
                ? renderPickTitle
                : undefined
          }
          headerRight={renderHeaderRight}
          headerStyle={isBeside && !done ? EARN_HEADER_PICK_STYLE : undefined}
        />
      ) : null}
      <Page.Body>
        <YStack flex={isBeside || isDoneFrame ? 1 : undefined}>
          {isBeside && !done ? (
            <EarnOffersBesideLayout
              loan
              top={needsAccount ? '$2.5' : '$2'}
              form={
                <YStack px="$5" pt={needsAccount ? '$2.5' : '$2'} pb="$5">
                  {form}
                </YStack>
              }
              facts={
                isFiguresLoading && !needsAccount ? (
                  <EarnPositionSkeleton />
                ) : (
                  details
                )
              }
              column={routeList}
            />
          ) : (
            formBody
          )}
        </YStack>
      </Page.Body>
      {isBeside && !done ? null : (
        // Drawn along the page's bottom edge, it keeps to the phone design's
        // column on a wide native screen
        <EarnPhoneContentWidthContext.Provider
          value={isPhoneSheet ? EARN_PHONE_MAX_CONTENT_WIDTH : undefined}
        >
          {footer}
        </EarnPhoneContentWidthContext.Provider>
      )}
    </Page>
  );
}

function EarnLoanRouterPageWithProvider() {
  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.home,
        sceneUrl: '',
      }}
      enabledNum={[0]}
    >
      <EarnProviderMirror storeName={EJotaiContextStoreNames.earn}>
        <DiscoveryBrowserProviderMirror>
          <EarnFormCompactContext.Provider value>
            <EarnLoanRouterPage />
          </EarnFormCompactContext.Provider>
        </DiscoveryBrowserProviderMirror>
      </EarnProviderMirror>
    </AccountSelectorProviderMirror>
  );
}

export default EarnLoanRouterPageWithProvider;
