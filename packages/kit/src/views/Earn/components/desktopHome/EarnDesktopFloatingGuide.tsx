import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';

import { useIntl } from 'react-intl';
import { useWindowDimensions } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import {
  Button,
  Icon,
  IconButton,
  SizableText,
  Skeleton,
  Tooltip,
  XStack,
  YStack,
  useTheme,
  useThemeName,
} from '@onekeyhq/components';
import type { IElement, IYStackProps } from '@onekeyhq/components';
import { ANIMATE_ONLY_OPACITY_TRANSFORM } from '@onekeyhq/components/src/utils/animationConstants';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { ProtocolImage } from '../../../Staking/components/ProtocolDisplayShared';
import { buildOfferRowProps } from '../../pages/EarnRouter/EarnRouterOffer';

import { useEarnDesktopHomeCopy } from './earnDesktopHomeCopy';
import {
  EARN_GUIDE_SUGGESTED_GAS,
  deriveGuideDisplayState,
} from './earnGuide.utils';

import type { IEarnDesktopHoldOffer } from './earnDesktopHome.utils';
import type { IEarnGuideState } from './earnGuide.utils';

const submissionMessages = {
  saving: ETranslations.earn_guide_saving_progress__msg,
  failed: ETranslations.earn_guide_save_failed__msg,
  checking: ETranslations.earn_guide_verifying_account__msg,
  pending: ETranslations.earn_guide_verification_pending__msg,
};

export type IEarnDesktopFloatingGuideProps = {
  state: IEarnGuideState;
  hasWallet: boolean;
  collapsed: boolean;
  usdcStatus: 'loading' | 'available' | 'empty' | 'error';
  offer?: IEarnDesktopHoldOffer;
  offerLoading: boolean;
  offerError?: boolean;
  depositDisabled?: boolean;
  submissionStatus?: keyof typeof submissionMessages;
  onRetrySave?: () => void;
  networkLogoURI?: string;
  onCollapse: () => void;
  onExpand: () => void;
  onSkip: () => void;
  gasActions: IEarnGuideTopUpActions;
  usdcActions: IEarnGuideTopUpActions;
  onDeposit: (offer: IEarnDesktopHoldOffer) => void;
  onPortfolio: () => void;
  onTutorial?: () => void;
  onConnectWallet: () => void;
  onRetryUsdc?: () => void;
  onRetryOffer?: () => void;
};

export type IEarnGuideTopUpActions = {
  bridge: { onPress: () => void; disabled?: boolean };
  buy: { onPress: () => void; disabled?: boolean };
  receive: {
    onPress?: () => void;
    disabled?: boolean;
    renderTrigger?: (
      render: (props: {
        onPress: () => void;
        disabled: boolean;
      }) => ReactElement,
    ) => ReactNode;
  };
};

const ENTER_STYLE = { opacity: 0, y: 6 } as const;
const ENTER_TRANSITION: NonNullable<IYStackProps['transition']> = [
  'quick',
  { duration: 200 },
];

function GuideMark({
  number,
  current,
  done,
}: {
  number: number;
  current: boolean;
  done: boolean;
}) {
  if (done) {
    return <Icon name="CheckRadioSolid" size="$6" color="$iconSuccess" />;
  }
  return (
    <YStack
      w="$6"
      h="$6"
      ai="center"
      jc="center"
      flexShrink={0}
      borderRadius="$full"
      borderWidth={current ? 0 : 1.5}
      borderColor="$borderSubdued"
      bg={current ? '$bgPrimary' : undefined}
    >
      <SizableText
        size="$bodySmMedium"
        color={current ? '$textInverse' : '$textSubdued'}
      >
        {number}
      </SizableText>
    </YStack>
  );
}

function GasHint() {
  const intl = useIntl();
  const copy = useEarnDesktopHomeCopy();
  const { width } = useWindowDimensions();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [touchOpen, setTouchOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const open = !dismissed && (hovered || focused || touchOpen);
  const dismiss = () => {
    setDismissed(true);
    setTouchOpen(false);
  };
  const hintWidth = Math.min(386, Math.max(0, width - 32));
  const label = `${intl.formatMessage({ id: ETranslations.explore_suggested })}: ${EARN_GUIDE_SUGGESTED_GAS} ETH`;
  const body = copy.guideGasBody(EARN_GUIDE_SUGGESTED_GAS);
  return (
    <Tooltip
      open={open}
      onDismiss={dismiss}
      dismissOnBackPress
      placement="top"
      contentProps={{
        maxWidth: hintWidth,
        minHeight: 102,
        p: '$5',
        borderRadius: '$3',
        style: {
          width: hintWidth,
          boxShadow:
            '0 4px 6px -4px rgba(0, 0, 0, 0.10), 0 10px 15px -3px rgba(0, 0, 0, 0.10)',
        },
      }}
      renderContent={
        <YStack gap="$1">
          <SizableText size="$bodyMdMedium">{copy.guideGasTitle}</SizableText>
          <SizableText size="$bodyMd">{body}</SizableText>
        </YStack>
      }
      renderTrigger={
        <XStack
          tabIndex={0}
          aria-label={`${copy.guideGasTitle}. ${label}. ${body}`}
          alignSelf="flex-start"
          onPointerEnter={(event) => {
            if (event.nativeEvent.pointerType !== 'touch') {
              setHovered(true);
              setTouchOpen(false);
              setDismissed(false);
            }
          }}
          onPointerLeave={(event) => {
            if (event.nativeEvent.pointerType !== 'touch') setHovered(false);
          }}
          onPointerDown={(event) => {
            if (event.pointerType === 'touch') {
              if (open) {
                dismiss();
              } else {
                setTouchOpen(true);
                setDismissed(false);
              }
            }
          }}
          onFocus={(event) => {
            if (event.currentTarget.matches(':focus-visible')) {
              setFocused(true);
              setDismissed(false);
            }
          }}
          onBlur={() => setFocused(false)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') dismiss();
          }}
        >
          <SizableText
            size="$bodyMd"
            color="$textSubdued"
            textDecorationLine="underline"
            textDecorationStyle="dotted"
          >
            {label}
          </SizableText>
        </XStack>
      }
    />
  );
}

function TopUpActions({
  actions,
  asset,
}: {
  actions: IEarnGuideTopUpActions;
  asset: 'gas' | 'usdc';
}) {
  const intl = useIntl();
  const renderReceive = ({
    onPress,
    disabled,
  }: {
    onPress?: () => void;
    disabled?: boolean;
  }) => (
    <Button
      testID={`earn-floating-guide-${asset}-receive`}
      size="medium"
      variant="secondary"
      flex={1}
      minWidth={80}
      minHeight={38}
      icon="ArrowBottomOutline"
      disabled={Boolean(actions.receive.disabled || disabled || !onPress)}
      onPress={onPress}
    >
      {intl.formatMessage({ id: ETranslations.global_receive })}
    </Button>
  );
  return (
    <XStack gap="$2" flexWrap="wrap">
      <Button
        testID={`earn-floating-guide-${asset}-bridge`}
        size="medium"
        variant="secondary"
        flex={1}
        minWidth={80}
        minHeight={38}
        icon="BridgeOutline"
        disabled={actions.bridge.disabled}
        onPress={actions.bridge.onPress}
      >
        {intl.formatMessage({ id: ETranslations.swap_page_bridge })}
      </Button>
      <Button
        testID={`earn-floating-guide-${asset}-buy`}
        size="medium"
        variant="secondary"
        flex={1}
        minWidth={80}
        minHeight={38}
        icon="DollarOutline"
        disabled={actions.buy.disabled}
        onPress={actions.buy.onPress}
      >
        {intl.formatMessage({ id: ETranslations.global_buy })}
      </Button>
      {actions.receive.renderTrigger
        ? actions.receive.renderTrigger(renderReceive)
        : renderReceive({ onPress: actions.receive.onPress })}
    </XStack>
  );
}

export function EarnDesktopFloatingGuide({
  state,
  hasWallet,
  collapsed,
  usdcStatus,
  offer,
  offerLoading,
  offerError,
  depositDisabled,
  submissionStatus,
  onRetrySave,
  networkLogoURI,
  onCollapse,
  onExpand,
  onSkip,
  gasActions,
  usdcActions,
  onDeposit,
  onPortfolio,
  onTutorial,
  onConnectWallet,
  onRetryUsdc,
  onRetryOffer,
}: IEarnDesktopFloatingGuideProps) {
  const intl = useIntl();
  const theme = useTheme();
  const themeName = useThemeName();
  const reduceMotion = useReducedMotion();
  const display = deriveGuideDisplayState(state);
  const completed = hasWallet ? display.done.filter(Boolean).length : 0;
  const current = hasWallet ? display.current : undefined;
  const copy = useEarnDesktopHomeCopy();
  const panelRef = useRef<IElement>(null);
  const focusAfterToggle = useRef<'expand' | 'collapse' | undefined>(undefined);
  useLayoutEffect(() => {
    const expected = collapsed ? 'expand' : 'collapse';
    if (focusAfterToggle.current !== expected) return;
    focusAfterToggle.current = undefined;
    const panel = panelRef.current;
    if (typeof HTMLElement !== 'undefined' && panel instanceof HTMLElement) {
      panel
        .querySelector<HTMLElement>(
          `[data-testid="earn-floating-guide-${expected}"]`,
        )
        ?.focus({ preventScroll: true });
    }
  }, [collapsed]);
  const offerRow = useMemo(
    () => (offer ? buildOfferRowProps(offer, { intl }) : undefined),
    [intl, offer],
  );
  const title = intl.formatMessage({
    id: ETranslations.wallet_defi_portfolio_empty_cta,
  });
  const steps = [
    copy.guideGasTitle,
    copy.guideSteps[2],
    intl.formatMessage({
      id: ETranslations.earn_guide_view_your_portfolio__title,
    }),
  ];
  const animationProps = reduceMotion
    ? undefined
    : {
        transition: ENTER_TRANSITION,
        animateOnly: ANIMATE_ONLY_OPACITY_TRANSFORM,
        enterStyle: ENTER_STYLE,
      };

  if (collapsed) {
    return (
      <YStack
        ref={panelRef}
        right="$6"
        bottom="$6"
        maxWidth="90%"
        borderRadius="$full"
        boxShadow={
          themeName === 'dark'
            ? '0 0 0 1px rgba(255, 255, 255, 0.07), 0 8px 24px rgba(0, 0, 0, 0.4)'
            : undefined
        }
        style={{ position: 'fixed' }}
        {...animationProps}
      >
        <Button
          testID="earn-floating-guide-expand"
          size="medium"
          variant="secondary"
          minHeight={40}
          pl="$3"
          pr="$4"
          bg={themeName === 'dark' ? '#232323' : undefined}
          childrenAsText={false}
          onPress={() => {
            focusAfterToggle.current = 'collapse';
            onExpand();
          }}
          aria-label={`${intl.formatMessage({ id: ETranslations.global_expand })}: ${title}, ${completed}/3`}
        >
          <XStack ai="center" gap="$2">
            <Svg width={18} height={18} viewBox="0 0 18 18">
              <Circle
                cx={9}
                cy={9}
                r={7.5}
                fill="none"
                stroke={
                  themeName === 'dark' ? '#ffffff2c' : theme.borderSubdued.val
                }
                strokeWidth={2.5}
              />
              {completed > 0 ? (
                <Circle
                  cx={9}
                  cy={9}
                  r={7.5}
                  fill="none"
                  stroke={
                    themeName === 'dark' ? '#46fea5' : theme.iconSuccess.val
                  }
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeDasharray={`${(completed / 3) * 15 * Math.PI} ${15 * Math.PI}`}
                  rotation={-90}
                  origin="9, 9"
                />
              ) : null}
            </Svg>
            <SizableText size="$bodyMdMedium">{title}</SizableText>
            <SizableText
              size="$bodyMd"
              color="$textSubdued"
            >{`${completed}/3`}</SizableText>
          </XStack>
        </Button>
      </YStack>
    );
  }

  const gasTopUp = <TopUpActions actions={gasActions} asset="gas" />;
  const usdcTopUp = <TopUpActions actions={usdcActions} asset="usdc" />;
  let depositBody = null;
  if (
    usdcStatus === 'loading' ||
    (usdcStatus === 'available' && offerLoading)
  ) {
    depositBody = (
      <YStack testID="earn-floating-guide-loading">
        <Skeleton h={62} borderRadius="$3" />
      </YStack>
    );
  } else if (usdcStatus === 'error') {
    depositBody = (
      <YStack gap="$2">
        <SizableText color="$textCritical" size="$bodyMd">
          {intl.formatMessage({ id: ETranslations.global_an_error_occurred })}
        </SizableText>
        {onRetryUsdc ? (
          <Button
            testID="earn-floating-guide-retry-usdc"
            size="small"
            variant="secondary"
            onPress={onRetryUsdc}
          >
            {intl.formatMessage({ id: ETranslations.global_retry })}
          </Button>
        ) : null}
      </YStack>
    );
  } else if (usdcStatus === 'empty') {
    depositBody = usdcTopUp;
  } else if (offer && offerRow) {
    depositBody = (
      <>
        <XStack
          minHeight={62}
          px="$4"
          py="$2"
          ai="center"
          gap="$3"
          borderRadius="$3"
          bg="$bgSubdued"
        >
          <ProtocolImage
            logoURI={offerRow.logoURI}
            networkLogoURI={networkLogoURI}
          />
          <YStack flex={1} minWidth={0}>
            <SizableText size="$bodyLgMedium" numberOfLines={1}>
              {offerRow.name}
            </SizableText>
            {offerRow.subtitle ? (
              <SizableText
                size="$bodyMd"
                color="$textSubdued"
                numberOfLines={1}
              >
                {offerRow.subtitle}
              </SizableText>
            ) : null}
          </YStack>
          {offerRow.aprElement}
        </XStack>
        <Button
          testID="earn-floating-guide-deposit"
          variant="primary"
          size="medium"
          iconAfter="ArrowRightOutline"
          disabled={depositDisabled}
          onPress={() => onDeposit(offer)}
        >
          {intl.formatMessage({ id: ETranslations.earn_deposit })}
        </Button>
      </>
    );
  } else {
    depositBody = (
      <YStack gap="$2">
        <SizableText
          size="$bodyMd"
          color={offerError ? '$textCritical' : '$textSubdued'}
        >
          {intl.formatMessage({
            id: offerError
              ? ETranslations.global_an_error_occurred
              : ETranslations.provider_unavailable,
          })}
        </SizableText>
        {onRetryOffer ? (
          <Button
            testID="earn-floating-guide-retry-offer"
            size="small"
            variant="secondary"
            onPress={onRetryOffer}
          >
            {intl.formatMessage({ id: ETranslations.global_retry })}
          </Button>
        ) : null}
      </YStack>
    );
  }

  return (
    <YStack
      ref={panelRef}
      testID="earn-floating-guide"
      right="$6"
      bottom="$6"
      w={360}
      maxWidth="90%"
      maxHeight="90%"
      overflow="scroll"
      p="$1"
      borderRadius="$5"
      bg="$bgSubdued"
      boxShadow={
        themeName === 'dark'
          ? '0 0 0 1px rgba(255, 255, 255, 0.07), 0 12px 40px rgba(0, 0, 0, 0.5)'
          : undefined
      }
      style={{ position: 'fixed' }}
      {...animationProps}
    >
      <XStack ai="center" h={30} mt="$1" pl="$3" pr="$2">
        <SizableText size="$headingMd" flex={1}>
          {title}
        </SizableText>
        <SizableText
          size="$bodyMdMedium"
          color="$textSubdued"
        >{`${completed}/3`}</SizableText>
        <IconButton
          testID="earn-floating-guide-collapse"
          size="small"
          variant="tertiary"
          icon="MinusSmallOutline"
          hotKey
          aria-label={intl.formatMessage({
            id: ETranslations.global_collapse,
          })}
          onPress={() => {
            focusAfterToggle.current = 'expand';
            onCollapse();
          }}
        />
      </XStack>
      <YStack
        h="$1"
        mx="$3"
        mt="$3"
        bg="$bgStrong"
        borderRadius="$full"
        overflow="hidden"
      >
        <YStack
          h="100%"
          w={`${(completed / 3) * 100}%`}
          bg="$bgSuccessStrong"
        />
      </YStack>
      <YStack gap="$1" mt="$1">
        {steps.map((step, index) => {
          const number = index + 1;
          const isCurrent = current === number;
          const done = hasWallet && display.done[index];
          return (
            <YStack
              key={number}
              p="$3"
              gap="$3"
              bg="$bgApp"
              borderRadius="$3"
              aria-current={isCurrent ? 'step' : undefined}
            >
              <XStack ai="center" gap="$3">
                <GuideMark number={number} current={isCurrent} done={done} />
                <SizableText
                  flex={1}
                  size={isCurrent ? '$bodyLgMedium' : '$bodyLg'}
                  color={isCurrent ? '$text' : '$textSubdued'}
                  aria-label={
                    done
                      ? `${step}, ${intl.formatMessage({ id: ETranslations.global_done })}`
                      : undefined
                  }
                >
                  {step}
                </SizableText>
              </XStack>
              {isCurrent ? (
                <YStack pl="$9" gap="$3">
                  {number === 1 ? (
                    <>
                      <GasHint />
                      {gasTopUp}
                    </>
                  ) : null}
                  {number === 2 ? depositBody : null}
                  {number === 3 ? (
                    <Button
                      testID="earn-floating-guide-portfolio"
                      size="medium"
                      variant="primary"
                      iconAfter="ArrowRightOutline"
                      onPress={onPortfolio}
                    >
                      {copy.guideGoToPortfolio}
                    </Button>
                  ) : null}
                </YStack>
              ) : null}
            </YStack>
          );
        })}
      </YStack>
      {submissionStatus ? (
        <YStack px="$3" pt="$3" gap="$2">
          <SizableText size="$bodyMd" color="$textSubdued">
            {intl.formatMessage({ id: submissionMessages[submissionStatus] })}
          </SizableText>
          {submissionStatus === 'failed' ? (
            <Button
              testID="earn-floating-guide-retry-save"
              size="medium"
              variant="primary"
              onPress={onRetrySave}
            >
              {intl.formatMessage({
                id: ETranslations.earn_guide_retry_save__action,
              })}
            </Button>
          ) : null}
          <Button
            testID="earn-floating-guide-pending-portfolio"
            size="medium"
            variant="secondary"
            onPress={onPortfolio}
          >
            {copy.guideGoToPortfolio}
          </Button>
        </YStack>
      ) : null}
      {!hasWallet ? (
        <YStack px="$3" pt="$3" pb="$1">
          <Button
            testID="earn-floating-guide-connect"
            size="medium"
            variant="primary"
            onPress={onConnectWallet}
          >
            {intl.formatMessage({ id: ETranslations.global_connect_wallet })}
          </Button>
        </YStack>
      ) : null}
      <XStack ai="center" jc="space-between" gap="$2" mt="$1" mx="$1">
        <Button
          testID="earn-floating-guide-tutorial"
          size="small"
          variant="tertiary"
          iconAfter="ArrowTopRightOutline"
          disabled={!onTutorial}
          onPress={onTutorial}
        >
          {intl.formatMessage({ id: ETranslations.global_view_tutorial })}
        </Button>
        <Button
          testID="earn-floating-guide-skip"
          size="small"
          variant="secondary"
          onPress={onSkip}
        >
          {intl.formatMessage({ id: ETranslations.global_skip_for_now })}
        </Button>
      </XStack>
    </YStack>
  );
}
