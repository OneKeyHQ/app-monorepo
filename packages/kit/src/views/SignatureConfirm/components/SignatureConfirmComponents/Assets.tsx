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
} from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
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

import { showApproveEditor } from '../ApproveEditor';
import { SignatureConfirmItem } from '../SignatureConfirmItem';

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
  // The new page opens the amount's choices in place (T4.1) instead of today's dialog.
  onEdit?: () => void;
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

// The new page's leading amount reads as a balance does; text such as Unlimited passes through.
function formatHeroAmount(value: string, isHero?: boolean) {
  if (!isHero || !new BigNumber(value).isFinite()) {
    return value;
  }
  return numberFormat(value, { formatter: 'balance' });
}

// The new page's amounts step down together until each fits on one line: one amount 40, 32, 28; several 28, 24, 20. Past
// the last step the symbol takes its own line, so a number is never cut.
const HERO_AMOUNT_STEPS: Record<
  'single' | 'several',
  {
    size: FontSizeTokens;
    lineHeight: number;
    tokenSize: NonNullable<ITokenProps['size']>;
  }[]
> = {
  single: [
    { size: '$heading5xl', lineHeight: 48, tokenSize: 'xl' },
    { size: '$heading4xl', lineHeight: 40, tokenSize: 'lg' },
    { size: '$heading3xl', lineHeight: 36, tokenSize: 'lg' },
  ],
  several: [
    { size: '$heading3xl', lineHeight: 36, tokenSize: 'lg' },
    { size: '$heading2xl', lineHeight: 32, tokenSize: 'lg' },
    { size: '$headingXl', lineHeight: 28, tokenSize: 'lg' },
  ],
};
export const HERO_AMOUNT_LAST_STEP = 2;

// Reads the amount's height inside a layout effect, so it is fitted before its first frame is shown: the web reads the
// element, and the new architecture's measure answers at once.
function readHeroAmountHeight(
  node: TamaguiElement | null,
  onHeight: (height: number) => void,
) {
  if (!node) {
    return;
  }
  if (platformEnv.isNative) {
    node.measure((_x, _y, _width, height) => onHeight(height));
    return;
  }
  onHeight((node as HTMLElement).offsetHeight);
}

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
  handleEdit?: () => void;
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
} & ISignatureConfirmItemType) {
  const { network } = useAccountData({
    networkId: tokenProps?.networkId,
  });
  const heroFit = useContext(HeroAmountFitContext);
  const heroStep = isHero
    ? HERO_AMOUNT_STEPS[heroFit?.isSingle ? 'single' : 'several'][
        heroFit?.step ?? 0
      ]
    : undefined;
  const isLastHeroStep = (heroFit?.step ?? 0) >= HERO_AMOUNT_LAST_STEP;
  const [isSymbolBelow, setIsSymbolBelow] = useState(false);
  // A fit that starts again from a larger size starts with the symbol on the line.
  if (isSymbolBelow && !isLastHeroStep) {
    setIsSymbolBelow(false);
  }
  const amountBlockRef = useRef<TamaguiElement>(null);

  const shownAmount =
    isSendNativeTokenOnly &&
    nativeTokenTransferAmountToUpdate?.isMaxSend &&
    !isNil(nativeTokenTransferAmountToUpdate.amountToUpdate) &&
    transferDirection === ETransferDirection.Out
      ? nativeTokenTransferAmountToUpdate.amountToUpdate
      : amount;
  // A zero amount moves nothing, so the new page gives it no sign.
  const isSigned = !isHero || !new BigNumber(shownAmount).isZero();

  const fitToHeight = useCallback(
    (height: number) => {
      if (!heroFit || !heroStep || height <= fs(heroStep.lineHeight) * 1.5) {
        return;
      }
      if (heroFit.step < HERO_AMOUNT_LAST_STEP) {
        heroFit.onWrap(heroFit.step);
      } else {
        setIsSymbolBelow(true);
      }
    },
    [heroFit, heroStep],
  );
  // Each step, and new text, is measured before it is shown, so only the size that fits is ever seen.
  useLayoutEffect(() => {
    readHeroAmountHeight(amountBlockRef.current, fitToHeight);
  }, [fitToHeight, isLoading, isSymbolBelow, shownAmount, symbol, name]);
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
    const isLabelBelow = Boolean(heroStep) && isLastHeroStep && isSymbolBelow;
    let labelText: string | undefined;
    if (type !== 'nft' && symbol) {
      labelText = symbol;
    } else if (type === 'nft' && name) {
      labelText = name;
    }
    const labelGap = heroStep ? ' ' : '  ';

    const amountLine = (
      <SizableText
        maxWidth={editable && !heroStep ? '80%' : '100%'}
        alignItems="center"
        // On the web the new page's amount breaks only where a space allows, so its symbol moves to the next line whole;
        // a number too long for a line still breaks inside. Today's page is left as it was.
        style={
          heroStep
            ? { overflowWrap: 'break-word' }
            : { wordBreak: 'break-all', overflowWrap: 'break-word' }
        }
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
        {type !== 'nft' || (type === 'nft' && NFTType === ENFTType.ERC1155) ? (
          <SizableText
            size={amountTextProps.size}
            color={textColor}
            {...textProps}
          >
            {formatHeroAmount(shownAmount, isHero)}
          </SizableText>
        ) : null}
        {labelText && !isLabelBelow ? (
          <SizableText
            size={symbolTextProps.size}
            color={textColor}
            {...textProps}
          >{`${labelGap}${labelText}`}</SizableText>
        ) : null}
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
      // Text doesn't report its size, so the line sits in a view that does.
      amountBlock = (
        <YStack
          ref={amountBlockRef}
          maxWidth={editable ? '80%' : '100%'}
          onLayout={handleAmountLayout}
        >
          {amountLine}
        </YStack>
      );
    }

    return (
      <>
        {amountBlock}
        {editable ? (
          <Icon name="PencilOutline" size="$4.5" color="$iconSubdued" />
        ) : null}
      </>
    );
  }, [
    isLoading,
    isSmallSize,
    heroStep,
    isHero,
    isLastHeroStep,
    isSymbolBelow,
    inSimulation,
    editable,
    transferDirection,
    type,
    NFTType,
    textProps,
    shownAmount,
    isSigned,
    handleAmountLayout,
    symbol,
    name,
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
            {...(editable && {
              onPress: () => {
                handleEdit?.();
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
            {renderDetails()}
          </XStack>
          {showNetwork ? (
            <SizableText size="$bodyMd">{network?.name}</SizableText>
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
      handleEdit={() => {
        if (isNil(token.info.decimals)) {
          throw new OneKeyLocalError('token decimals is required.');
        }
        if (isBuildingDecodedTxs) return;
        // A delta (increaseAllowance) keeps today's dialog: the choices are drawn for an amount.
        if (onEdit && !isIncrease) {
          onEdit();
          return;
        }
        showApproveEditor({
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
