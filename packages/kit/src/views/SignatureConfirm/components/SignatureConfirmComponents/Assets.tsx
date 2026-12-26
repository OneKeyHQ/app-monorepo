import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import BigNumber from 'bignumber.js';
import { isNil } from 'lodash';
import { useIntl } from 'react-intl';

import type { ISizableTextProps, IYStackProps } from '@onekeyhq/components';
import {
  Icon,
  SizableText,
  Skeleton,
  Tooltip,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import { fs } from '@onekeyhq/components/src/utils/scale';
import type { ITokenProps } from '@onekeyhq/kit/src/components/Token';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { useAccountData } from '@onekeyhq/kit/src/hooks/useAccountData';
import { useTokenApproveAllowance } from '@onekeyhq/kit/src/hooks/useTokenApproveAllowance';
import {
  useDecodedTxsAtom,
  useSignatureConfirmActions,
  useSignatureConfirmContextData,
} from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import {
  useCurrencyPersistAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IApproveInfo } from '@onekeyhq/kit-bg/src/vaults/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import { ENFTType } from '@onekeyhq/shared/types/nft';
import {
  EParseTxComponentType,
  ETransferDirection,
  type IDisplayComponentApprove,
  type IDisplayComponentAssets,
  type IDisplayComponentInternalAssets,
  type IDisplayComponentNFT,
  type IDisplayComponentToken,
} from '@onekeyhq/shared/types/signatureConfirm';
import { EApproveType } from '@onekeyhq/shared/types/tx';

import { formatHeroAmount, getHeroAmountWorth } from '../../utils/exactAmount';
import { showApproveEditor } from '../ApproveEditor';
import { useIsConfirmWide } from '../ConfirmSheet/ConfirmModalSize';
import { SignatureConfirmItem } from '../SignatureConfirmItem';
import {
  SIGNATURE_CONFIRM_TRIGGER_PROPS,
  getSignatureConfirmPressProps,
} from '../SignatureConfirmPage/SignatureConfirmRow';

import {
  HERO_AMOUNT_LAST_STEP,
  HERO_AMOUNT_STEPS,
  HERO_NAME_MAX_LINES,
  cleanHeroName,
  cutHeroNameMiddle,
  glueHeroNameDashes,
  isBalancedHeroName,
  readHeroAmountHeight,
} from './heroAmountFit';

import type { LayoutChangeEvent } from 'react-native';
import type { FontSizeTokens } from 'tamagui';

type IAssetsCommonProps = {
  networkId: string;
  showNetwork?: boolean;
  editable?: boolean;
  hideLabel?: boolean;
  isSendNativeTokenOnly?: boolean;
  nativeTokenTransferAmountToUpdate?: {
    isMaxSend: boolean;
    amountToUpdate: string;
  };
  inSimulation?: boolean;
  // The new confirm page leads with the amount at heading size.
  isHero?: boolean;
} & ISignatureConfirmItemType;

type IAssetsTokenProps = IAssetsCommonProps & {
  component: IDisplayComponentToken;
};

type IAssetsApproveProps = IAssetsCommonProps & {
  accountId: string;
  component: IDisplayComponentApprove;
  approveInfo?: IApproveInfo;
  // The new page opens the amount's choices in place (T4.1) instead of today's dialog; the desktop modal anchors them
  // under the amount it gets.
  onEdit?: (anchor: TamaguiElement | null) => void;
};

type IAssetsNFTProps = IAssetsCommonProps & {
  component: IDisplayComponentNFT;
};

type IInternalAssetsProps = IAssetsCommonProps & {
  component: IDisplayComponentInternalAssets;
};

type IAssetsProps = IAssetsCommonProps & {
  component: IDisplayComponentAssets;
};

type ISignatureConfirmItemType = IYStackProps;

// What a hero amount is worth at its token's price, written as the app writes money; nothing without a price.
function useHeroAmountValue(
  amount: string,
  price: number | string | undefined,
  priceCurrency: string | undefined,
) {
  const [{ currencyInfo }] = useSettingsPersistAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const worth = getHeroAmountWorth({
    amount,
    price,
    priceCurrency,
    displayCurrency: currencyInfo.id,
    currencyMap,
  });
  if (worth === undefined) {
    return undefined;
  }
  return numberFormat(worth, {
    formatter: 'value',
    formatterOptions: { currency: currencyInfo.symbol },
  });
}

// The fewest characters a cut name keeps.
const MIN_NAME_KEEP = 8;

export const HeroAmountFitContext = createContext<
  | {
      step: number;
      isSingle: boolean;
      // An amount that wrapped at this step asks every amount to take the next one.
      onWrap: (step: number) => void;
    }
  | undefined
>(undefined);

function SignatureAssetDetailItem({
  type,
  label,
  showNetwork,
  amount,
  symbol,
  name,
  editable,
  tokenProps,
  textProps,
  isLoading,
  handleEdit,
  hideLabel,
  transferDirection,
  NFTType,
  nativeTokenTransferAmountToUpdate,
  isSendNativeTokenOnly,
  inSimulation,
  isSmallSize,
  isHero,
  isAmountExact,
  price,
  priceCurrency,
  ...rest
}: {
  type?: 'token' | 'nft';
  label: string;
  amount: string;
  symbol: string;
  name?: string;
  editable?: boolean;
  showNetwork?: boolean;
  isLoading?: boolean;
  tokenProps?: Omit<ITokenProps, 'size' | 'showNetworkIcon'>;
  textProps?: ISizableTextProps;
  handleEdit?: (anchor: TamaguiElement | null) => void;
  hideLabel?: boolean;
  transferDirection?: ETransferDirection;
  NFTType?: ENFTType;
  nativeTokenTransferAmountToUpdate?: {
    isMaxSend: boolean;
    amountToUpdate: string;
  };
  isSendNativeTokenOnly?: boolean;
  inSimulation?: boolean;
  isSmallSize?: boolean;
  isHero?: boolean;
  // A hero amount written to its last digit rather than as a balance: an allowance.
  isAmountExact?: boolean;
  // The token's price: a hero amount shows what it is worth on its line.
  price?: number | string;
  // The currency that price is in, where it isn't the one the app shows.
  priceCurrency?: string;
} & ISignatureConfirmItemType) {
  const { network } = useAccountData({
    networkId: tokenProps?.networkId,
  });
  const heroFit = useContext(HeroAmountFitContext);
  // The new page's amount, when it can be edited, is pressed as the page's other lines are: only the words and the pencil,
  // lit under a pointer, reached with Tab. Its words take the room the pencil leaves rather than a share of the line.
  const isHeroEdit = Boolean(isHero && editable);
  const amountMaxWidth = editable && !isHeroEdit ? '80%' : '100%';
  const heroEditRef = useRef<TamaguiElement | null>(null);
  const heroStep = isHero
    ? HERO_AMOUNT_STEPS[heroFit?.isSingle ? 'single' : 'several'][
        heroFit?.step ?? 0
      ]
    : undefined;
  const isLastHeroStep = (heroFit?.step ?? 0) >= HERO_AMOUNT_LAST_STEP;
  const [isSymbolBelow, setIsSymbolBelow] = useState(false);
  // Past the last step, the amount's worth takes a line of its own under it, before the symbol does.
  const [isValueBelow, setIsValueBelow] = useState(false);
  // A fit that starts again from a larger size starts with the symbol and the worth on the line.
  if (isSymbolBelow && !isLastHeroStep) {
    setIsSymbolBelow(false);
  }
  if (isValueBelow && !isLastHeroStep) {
    setIsValueBelow(false);
  }
  const amountBlockRef = useRef<TamaguiElement>(null);
  const isWide = useIsConfirmWide();
  const hasAmount = type !== 'nft' || NFTType === ENFTType.ERC1155;
  // The new page shows an NFT's name as its contract wrote it, less anything that could hide or reorder its words.
  const heroName = useMemo(
    () => (isHero && type === 'nft' && name ? cleanHeroName(name) : name),
    [isHero, name, type],
  );
  // A lone NFT's name too long for its lines (HERO_NAME_MAX_LINES) keeps this many of its characters.
  const isLoneName =
    Boolean(heroStep) && type === 'nft' && !hasAmount && Boolean(heroName);
  const [nameFit, setNameFit] = useState<{ name: string; keep: number }>();
  const nameKeep =
    isLoneName && nameFit && nameFit.name === heroName
      ? nameFit.keep
      : undefined;
  const maxNameLines = isWide
    ? HERO_NAME_MAX_LINES.wide
    : HERO_NAME_MAX_LINES.narrow;
  // On a phone, a tap shows the whole of a cut name, and another cuts it again.
  const [openName, setOpenName] = useState<string>();
  const isNameOpen = Boolean(heroName) && openName === heroName;
  const nameCutKeep = isNameOpen ? undefined : nameKeep;
  const isNameCut = nameCutKeep !== undefined;
  const toggleName = useCallback(
    () =>
      setOpenName((current) => (current === heroName ? undefined : heroName)),
    [heroName],
  );

  const shownAmount =
    isSendNativeTokenOnly &&
    nativeTokenTransferAmountToUpdate?.isMaxSend &&
    !isNil(nativeTokenTransferAmountToUpdate.amountToUpdate) &&
    transferDirection === ETransferDirection.Out
      ? nativeTokenTransferAmountToUpdate.amountToUpdate
      : amount;
  const heroValue = useHeroAmountValue(
    shownAmount,
    isHero ? price : undefined,
    priceCurrency,
  );
  // A line that carries its worth fits only whole: any wrap steps the amounts down, and past the last step the worth
  // takes its own line, close under the amount. A line without one fits until its symbol wraps.
  const isValueOnLine = Boolean(heroValue) && !isValueBelow;
  const wrapLimit = isValueOnLine ? 1.25 : 1.5;
  // A zero amount moves nothing, so the new page gives it no sign.
  const isSigned = !isHero || !new BigNumber(shownAmount).isZero();

  const fitToHeight = useCallback(
    (height: number) => {
      if (
        !heroFit ||
        !heroStep ||
        height <= fs(heroStep.lineHeight) * wrapLimit
      ) {
        return;
      }
      if (heroFit.step < HERO_AMOUNT_LAST_STEP) {
        heroFit.onWrap(heroFit.step);
      } else if (isValueOnLine) {
        setIsValueBelow(true);
      } else if (isLoneName && heroName) {
        const lineHeight = fs(heroStep.lineHeight);
        if (isNameOpen || height <= lineHeight * (maxNameLines + 0.5)) {
          return;
        }
        // First as many characters as its lines hold, then a tenth fewer each time until it fits.
        const length = Array.from(heroName).length;
        setNameFit((current) => {
          const isRefit = current?.name === heroName;
          const keep = Math.max(
            isRefit
              ? Math.floor(current.keep * 0.9)
              : Math.floor((length * maxNameLines * lineHeight) / height) - 4,
            MIN_NAME_KEEP,
          );
          return isRefit && current.keep === keep
            ? current
            : { name: heroName, keep };
        });
      } else {
        setIsSymbolBelow(true);
      }
    },
    [
      heroFit,
      heroName,
      heroStep,
      isLoneName,
      isNameOpen,
      isValueOnLine,
      maxNameLines,
      wrapLimit,
    ],
  );
  // Each step, and new text, is measured before it is shown, so only the size that fits is ever seen.
  useLayoutEffect(() => {
    readHeroAmountHeight(amountBlockRef.current, fitToHeight);
  }, [
    fitToHeight,
    isLoading,
    isSymbolBelow,
    isValueBelow,
    shownAmount,
    symbol,
    name,
    nameKeep,
    heroValue,
  ]);
  // A later change of width (a window resized) comes as a layout.
  const handleAmountLayout = useCallback(
    (event: LayoutChangeEvent) => fitToHeight(event.nativeEvent.layout.height),
    [fitToHeight],
  );

  const renderDetails = useCallback(() => {
    if (isLoading) {
      if (isSmallSize) {
        return <Skeleton.HeadingSm />;
      }

      return <Skeleton.HeadingMd />;
    }

    const amountTextProps: {
      size: FontSizeTokens;
    } = {
      size: heroStep?.size ?? (isSmallSize ? '$headingSm' : '$headingMd'),
    };

    let symbolSize: FontSizeTokens = inSimulation ? '$bodyLgMedium' : '$bodyLg';
    if (isSmallSize) {
      symbolSize = inSimulation ? '$bodyMdMedium' : '$bodyMd';
    }
    const symbolTextProps: {
      size: FontSizeTokens;
    } = { size: heroStep?.size ?? symbolSize };

    const textColor =
      transferDirection === ETransferDirection.In
        ? '$textSuccess'
        : '$textText';
    // A single NFT has no number before its name: the name stays on the sign's line, held to the sign, and wraps there.
    const isLabelBelow =
      Boolean(heroStep) && isLastHeroStep && isSymbolBelow && hasAmount;
    let labelText: string | undefined;
    if (type !== 'nft' && symbol) {
      labelText = symbol;
    } else if (type === 'nft' && heroName) {
      if (!heroStep) {
        labelText = heroName;
      } else if (nameCutKeep !== undefined) {
        labelText = cutHeroNameMiddle(heroName, nameCutKeep);
      } else {
        labelText = glueHeroNameDashes(heroName);
      }
    }
    // A lone NFT's name of words takes lines of even length, on the web and Android (iOS has no such break).
    const isNameBalanced =
      isLoneName && Boolean(heroName) && isBalancedHeroName(heroName ?? '');
    const hasSign =
      isSigned &&
      (transferDirection === ETransferDirection.Out ||
        transferDirection === ETransferDirection.In);
    let labelGap = '  ';
    if (heroStep) {
      // A name alone on its line starts where the line does, level with the amounts above and below it.
      const signGap = hasSign ? '\u00A0' : '';
      labelGap = hasAmount ? ' ' : signGap;
    }

    // The amount's worth follows its symbol on the line, a space of the amount's size after it, small and subdued.
    const heroWorth = isValueOnLine ? (
      <>
        <SizableText size={symbolTextProps.size}> </SizableText>
        <SizableText size="$bodyLg" color="$textSubdued">
          {heroValue}
        </SizableText>
      </>
    ) : null;

    const amountLine = (
      <SizableText
        maxWidth={editable && !heroStep ? '80%' : '100%'}
        alignItems="center"
        // On the web the new page's amount breaks only where a space allows, so its symbol moves to the next line whole;
        // a number too long for a line still breaks inside. Today's page is left as it was.
        style={
          heroStep
            ? {
                overflowWrap: 'break-word',
                ...(isNameBalanced ? { textWrap: 'balance' } : null),
              }
            : { wordBreak: 'break-all', overflowWrap: 'break-word' }
        }
        {...(isNameBalanced && platformEnv.isNativeAndroid
          ? { textBreakStrategy: 'balanced' as const }
          : null)}
      >
        {isSigned && transferDirection === ETransferDirection.Out ? (
          <SizableText size={amountTextProps.size}>
            {isHero ? '−' : '-'}
          </SizableText>
        ) : null}
        {isSigned && transferDirection === ETransferDirection.In ? (
          <SizableText size={amountTextProps.size} color="$textSuccess">
            +
          </SizableText>
        ) : null}
        {hasAmount ? (
          <SizableText
            size={amountTextProps.size}
            color={textColor}
            {...textProps}
          >
            {formatHeroAmount(shownAmount, isHero, isAmountExact)}
          </SizableText>
        ) : null}
        {labelText && !isLabelBelow ? (
          <SizableText
            size={symbolTextProps.size}
            color={textColor}
            {...textProps}
          >{`${labelGap}${labelText}`}</SizableText>
        ) : null}
        {isLabelBelow ? null : heroWorth}
      </SizableText>
    );

    let amountBlock = amountLine;
    if (isLabelBelow) {
      amountBlock = (
        <YStack maxWidth={editable ? '80%' : '100%'}>
          {amountLine}
          <SizableText
            size={symbolTextProps.size}
            color={textColor}
            {...textProps}
          >
            {labelText}
          </SizableText>
        </YStack>
      );
    } else if (heroStep) {
      // A cut name is whole in a tooltip in the desktop modal, reached with a pointer or Tab; on a phone a tap opens it
      // in place.
      let nameProps = null;
      if (isWide && isNameCut) {
        nameProps = {
          tabIndex: 0 as const,
          borderRadius: '$1' as const,
          focusVisibleStyle: SIGNATURE_CONFIRM_TRIGGER_PROPS.focusVisibleStyle,
        };
      } else if (!isWide && (isNameCut || isNameOpen)) {
        nameProps = {
          ...SIGNATURE_CONFIRM_TRIGGER_PROPS,
          'aria-expanded': isNameOpen,
          onPress: toggleName,
        };
      }
      // Text doesn't report its size, so the line sits in a view that does.
      amountBlock = (
        <YStack
          ref={amountBlockRef}
          maxWidth={amountMaxWidth}
          flexShrink={isHeroEdit ? 1 : undefined}
          onLayout={handleAmountLayout}
          {...nameProps}
        >
          {amountLine}
        </YStack>
      );
      if (isWide && isNameCut) {
        amountBlock = (
          <Tooltip
            triggerAsChild
            placement="bottom-start"
            renderTrigger={amountBlock}
            renderContent={heroName}
          />
        );
      }
    }

    return (
      <>
        {amountBlock}
        {editable ? (
          <Icon
            name="PencilOutline"
            size={heroStep?.editIconSize ?? '$4.5'}
            color="$iconSubdued"
          />
        ) : null}
      </>
    );
  }, [
    isLoading,
    isSmallSize,
    heroStep,
    isHero,
    isAmountExact,
    isLastHeroStep,
    isSymbolBelow,
    inSimulation,
    editable,
    transferDirection,
    type,
    hasAmount,
    textProps,
    shownAmount,
    isSigned,
    handleAmountLayout,
    symbol,
    heroName,
    nameCutKeep,
    isNameCut,
    isNameOpen,
    isLoneName,
    isWide,
    toggleName,
    amountMaxWidth,
    isHeroEdit,
    heroValue,
    isValueOnLine,
  ]);

  const tokenSize = useMemo(() => {
    if (heroStep) {
      return heroStep.tokenSize;
    }
    if (inSimulation) {
      return 'md';
    }
    return isSmallSize ? 'xs' : 'lg';
  }, [heroStep, inSimulation, isSmallSize]);

  return (
    <SignatureConfirmItem {...rest}>
      {!hideLabel ? (
        <SignatureConfirmItem.Label>{label}</SignatureConfirmItem.Label>
      ) : null}
      <XStack gap="$3" alignItems="center">
        <Token
          size={tokenSize}
          showNetworkIcon={showNetwork}
          symbol={symbol}
          {...(type === 'nft' && {
            borderRadius: '$2',
          })}
          {...tokenProps}
        />
        <YStack flex={1}>
          <XStack
            gap="$1"
            alignItems="center"
            flex={1}
            {...(editable &&
              !isHeroEdit && {
                onPress: () => {
                  handleEdit?.(null);
                },
                p: '$1',
                m: '$-1',
                borderRadius: '$2',
                userSelect: 'none',
                hoverStyle: {
                  bg: '$bgSubdued',
                },
                pressStyle: {
                  bg: '$bgActive',
                },
                focusable: true,
                focusVisibleStyle: {
                  outlineColor: '$focusRing',
                  outlineWidth: 2,
                  outlineStyle: 'solid',
                  outlineOffset: 0,
                },
              })}
          >
            {isHeroEdit ? (
              <XStack
                gap="$1"
                alignItems="center"
                maxWidth="100%"
                px="$2"
                py="$1"
                mx="$-2"
                my="$-1"
                borderRadius="$2"
                userSelect="none"
                ref={heroEditRef}
                {...getSignatureConfirmPressProps(() =>
                  handleEdit?.(heroEditRef.current),
                )}
              >
                {renderDetails()}
              </XStack>
            ) : (
              renderDetails()
            )}
          </XStack>
          {heroValue && isValueBelow ? (
            <SizableText size="$bodyLg" color="$textSubdued">
              {heroValue}
            </SizableText>
          ) : null}
          {showNetwork ? (
            <SizableText
              size="$bodyMd"
              color={isHero ? '$textSubdued' : undefined}
            >
              {network?.name}
            </SizableText>
          ) : null}
        </YStack>
      </XStack>
    </SignatureConfirmItem>
  );
}

function AssetsToken(props: IAssetsTokenProps) {
  const { component, showNetwork, ...rest } = props;
  return (
    <SignatureAssetDetailItem
      label={component.label}
      amount={component.amountParsed}
      symbol={component.token.info.symbol}
      tokenProps={{
        tokenImageUri: component.token.info.logoURI,
        isNFT: false,
        networkId: component.networkId ?? component.token.info.networkId,
      }}
      type="token"
      showNetwork={component.showNetwork ?? showNetwork}
      transferDirection={component.transferDirection}
      isSmallSize={component.isSmallSize}
      price={component.token.price}
      priceCurrency={component.token.currency}
      {...rest}
    />
  );
}

function AssetsTokenApproval(props: IAssetsApproveProps) {
  const {
    component,
    accountId,
    networkId,
    approveInfo,
    showNetwork,
    editable,
    onEdit,
    ...rest
  } = props;
  const { token } = component;
  const { store } = useSignatureConfirmContextData();
  const { updateTokenApproveInfo } = useSignatureConfirmActions().current;
  const [{ isBuildingDecodedTxs }] = useDecodedTxsAtom();
  const intl = useIntl();

  const isIncrease =
    component.approveType === EApproveType.IncreaseAllowance ||
    component.approveType === EApproveType.IncreaseApproval;

  const { allowanceParsed: currentAllowanceParsed } = useTokenApproveAllowance({
    enabled: isIncrease,
    accountId,
    networkId,
    tokenAddress: token.info.address,
    spender: component.spender,
  });

  // Scaled-UI (rebase) tokens: /swap/v1/allowance returns the raw-basis
  // allowance; convert to display basis so the final-allowance sum
  // (current + delta) stays on one basis — the delta (amountParsed) is
  // already display-basis from decode. No-op for every other token.
  const displayAllowanceParsed = useMemo(
    () =>
      tokenRebaseUtils.applyBalanceMultiplier({
        amount: currentAllowanceParsed ?? undefined,
        balanceMultiplier: tokenRebaseUtils.pickBalanceMultiplier(token),
      }),
    [currentAllowanceParsed, token],
  );

  const finalAllowanceParsed = useMemo(() => {
    if (!isIncrease || !displayAllowanceParsed) return null;
    const deltaBN = new BigNumber(component.amountParsed);
    // Non-finite delta (e.g. increaseAllowance(MaxUint256)) cannot be summed
    // into a meaningful absolute value — fall through so the display can
    // render the increment with explicit "+" semantics instead.
    if (!deltaBN.isFinite()) return null;
    return new BigNumber(displayAllowanceParsed).plus(deltaBN).toFixed();
  }, [component.amountParsed, displayAllowanceParsed, isIncrease]);

  useEffect(() => {
    updateTokenApproveInfo({
      originalAllowance: component.amountParsed,
      originalIsUnlimited: component.isInfiniteAmount,
    });
  }, [
    updateTokenApproveInfo,
    component.amount,
    component.isInfiniteAmount,
    component.amountParsed,
  ]);

  const isEditable = useMemo(
    () => editable && component.isEditable,
    [editable, component.isEditable],
  );

  const displayedAmount = useMemo(() => {
    const amountBN = new BigNumber(component.amountParsed);
    // For increase variants, MaxUint256 means "increase by MaxUint256",
    // not "set allowance to unlimited". Render the delta with explicit "+"
    // so the increment semantics are preserved and never collapse into the
    // absolute-unlimited copy used by `approve(MaxUint256)`.
    if (isIncrease) {
      if (!amountBN.isFinite()) {
        return `+${intl.formatMessage({
          id: ETranslations.swap_page_provider_approve_amount_un_limit,
        })}`;
      }
      if (finalAllowanceParsed) {
        return new BigNumber(finalAllowanceParsed).toFixed();
      }
      // Allowance lookup not ready — render the delta with "+" prefix so it
      // cannot be misread as the absolute approve amount.
      return `+${amountBN.toFixed()}`;
    }
    // Absolute approve: MaxUint256 / non-finite => unlimited.
    if (component.isInfiniteAmount || !amountBN.isFinite()) {
      return intl.formatMessage({
        id: ETranslations.swap_page_provider_approve_amount_un_limit,
      });
    }
    return amountBN.toFixed();
  }, [
    component.amountParsed,
    component.isInfiniteAmount,
    finalAllowanceParsed,
    intl,
    isIncrease,
  ]);

  return (
    <SignatureAssetDetailItem
      isLoading={isBuildingDecodedTxs}
      label={component.label}
      amount={displayedAmount}
      symbol={component.token.info.symbol}
      tokenProps={{
        tokenImageUri: component.token.info.logoURI,
        isNFT: false,
        networkId: component.networkId ?? component.token.info.networkId,
      }}
      type="token"
      handleEdit={(anchor) => {
        if (isNil(token.info.decimals)) {
          throw new OneKeyLocalError('token decimals is required.');
        }
        if (isBuildingDecodedTxs) return;
        if (onEdit) {
          onEdit(anchor);
          return;
        }
        if (!store) return;
        showApproveEditor(store, {
          accountId,
          networkId,
          isUnlimited: component.isInfiniteAmount,
          allowance: component.amountParsed,
          tokenDecimals: token.info.decimals,
          tokenSymbol: token.info.symbol,
          tokenAddress: token.info.address,
          balanceParsed: component.balanceParsed,
          approveInfo,
          approveType: component.approveType,
          spender: component.spender,
          currentAllowanceParsed: currentAllowanceParsed ?? undefined,
        });
      }}
      showNetwork={component.showNetwork ?? showNetwork}
      editable={isEditable}
      isAmountExact
      {...rest}
    />
  );
}

function AssetsNFT(props: IAssetsNFTProps) {
  const { component, ...rest } = props;
  return (
    <SignatureAssetDetailItem
      label={component.label}
      amount={component.amount}
      name={component.nft.metadata?.name || component.nft.collectionName || ''}
      symbol={component.nft.collectionSymbol || ''}
      type="nft"
      tokenProps={{
        isNFT: true,
        tokenImageUri: component.nft.metadata?.image ?? '',
        networkId: component.nft.networkId,
      }}
      transferDirection={component.transferDirection}
      NFTType={component.nft.collectionType}
      isSmallSize={component.isSmallSize}
      {...rest}
    />
  );
}

function AssetsInternalAssets(props: IInternalAssetsProps) {
  const { component, ...rest } = props;
  return (
    <SignatureAssetDetailItem
      label={component.label}
      amount={component.amountParsed}
      name={component.name}
      symbol={component.symbol}
      tokenProps={{
        tokenImageUri: component.icon,
        isNFT: component.isNFT,
        networkId: component.networkId,
      }}
      type={component.isNFT ? 'nft' : 'token'}
      transferDirection={component.transferDirection}
      NFTType={component.NFTType}
      {...rest}
    />
  );
}

function Assets(props: IAssetsProps) {
  const { component, ...rest } = props;
  return (
    <SignatureConfirmItem {...rest}>
      <SignatureConfirmItem.Label>{component.label}</SignatureConfirmItem.Label>
      <YStack gap="$3">
        {component.assets.map((asset, index) => {
          if (asset.type === EParseTxComponentType.InternalAssets) {
            return (
              <AssetsInternalAssets
                hideLabel
                key={index}
                component={asset}
                {...rest}
              />
            );
          }
          if (asset.type === EParseTxComponentType.NFT) {
            return (
              <AssetsNFT hideLabel key={index} component={asset} {...rest} />
            );
          }
          if (asset.type === EParseTxComponentType.Token) {
            return (
              <AssetsToken hideLabel key={index} component={asset} {...rest} />
            );
          }
          return null;
        })}
      </YStack>
    </SignatureConfirmItem>
  );
}

Assets.Token = AssetsToken;
Assets.TokenApproval = AssetsTokenApproval;

Assets.NFT = AssetsNFT;
Assets.InternalAssets = AssetsInternalAssets;

export { Assets };
