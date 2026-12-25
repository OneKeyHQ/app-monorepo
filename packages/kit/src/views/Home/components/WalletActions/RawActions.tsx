import type { ReactNode } from 'react';
import {
  Children,
  createContext,
  useCallback,
  useContext,
  useRef,
} from 'react';

import { useIntl } from 'react-intl';

import type {
  IActionListProps,
  IButtonProps,
  IIconButtonProps,
  IKeyOfIcons,
  IStackProps,
  IXStackProps,
} from '@onekeyhq/components';
import {
  ActionList,
  Button,
  Icon,
  IconButton,
  SizableText,
  Skeleton,
  Stack,
  XStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { RiskApprovalsDot } from './RiskApprovalsDot';

// Desktop pill size of a whole action row. The Home balance row uses medium
// (38 high, same text and icon) so the total stays the strongest element; other
// pages keep large.
export type IRawActionsSize = 'large' | 'medium';
const RawActionsSizeContext = createContext<IRawActionsSize>('large');

export type IActionItemsProps = {
  icon?: IKeyOfIcons | null;
  label?: string | ReactNode;
  showButtonStyle?: boolean;
  hiddenIfDisabled?: boolean;
  allowPressWhenDisabled?: boolean;
  highlighted?: boolean;
  verticalContainerProps?: IStackProps;
} & Partial<
  Omit<IButtonProps, 'type' | 'icon'> & Omit<IIconButtonProps, 'type' | 'icon'>
>;

function ActionItem({
  icon = 'PlaceholderOutline',
  iconProps,
  label,
  verticalContainerProps,
  showButtonStyle = false,
  allowPressWhenDisabled = false,
  highlighted = false,
  onPress,
  disabled,
  ...rest
}: IActionItemsProps) {
  const actionSize = useContext(RawActionsSizeContext);
  const visualDisabled = !!disabled;
  const effectiveDisabled = visualDisabled && !allowPressWhenDisabled;

  let iconColor: '$iconDisabled' | '$iconInverse' | '$icon' = '$icon';
  if (visualDisabled) iconColor = '$iconDisabled';
  else if (highlighted) iconColor = '$iconInverse';

  let textColor: '$textDisabled' | '$textInverse' | '$text' = '$text';
  if (visualDisabled) textColor = '$textDisabled';
  else if (highlighted) textColor = '$textInverse';

  if (showButtonStyle) {
    return (
      <Button
        testID="home-action-item-btn"
        icon={icon || undefined}
        iconProps={iconProps}
        variant={highlighted ? 'primary' : undefined}
        {...(!label && {
          py: '$2',
          pl: '$2.5',
          pr: '$0.5',
        })}
        onPress={onPress}
        disabled={effectiveDisabled}
        opacity={allowPressWhenDisabled && visualDisabled ? 0.4 : undefined}
        {...rest}
      >
        {label}
      </Button>
    );
  }

  return (
    <>
      {/* Mobile: Card style */}
      <Stack
        flex={1}
        flexBasis={0}
        alignItems="center"
        justifyContent="center"
        bg={highlighted ? '$bgPrimary' : '$bgStrong'}
        borderRadius="$4"
        pt="$2.5"
        pb="$1"
        px="$1"
        userSelect="none"
        hoverStyle={{
          bg: highlighted ? '$bgPrimaryHover' : '$bgStrongHover',
        }}
        pressStyle={{
          bg: highlighted ? '$bgPrimaryActive' : '$bgStrongActive',
        }}
        focusable
        focusVisibleStyle={{
          outlineColor: '$focusRing',
          outlineStyle: 'solid',
          outlineWidth: 2,
        }}
        $gtSm={{ display: 'none' }}
        {...(visualDisabled && { opacity: 0.4 })}
        {...verticalContainerProps}
        onPress={onPress}
        // Tamagui skips press handlers when `disabled` is set; without it the
        // card only looks disabled and still opens the action on native.
        disabled={effectiveDisabled}
        {...rest}
      >
        {icon ? (
          <Stack>
            <Icon name={icon} size="$6" color={iconColor} />
          </Stack>
        ) : null}
        <SizableText
          my="$1"
          textAlign="center"
          size="$bodySm"
          color={textColor}
        >
          {label}
        </SizableText>
      </Stack>

      {/* Desktop: Pill button */}
      <Button
        testID="home-btn"
        variant={highlighted ? 'primary' : 'secondary'}
        size={actionSize}
        icon={icon || undefined}
        iconProps={iconProps}
        display="none"
        $gtSm={{ display: 'flex' }}
        onPress={onPress}
        disabled={effectiveDisabled}
        opacity={allowPressWhenDisabled && visualDisabled ? 0.4 : undefined}
        {...rest}
      >
        {label}
      </Button>
    </>
  );
}

function ActionBuy(props: IActionItemsProps) {
  const intl = useIntl();
  const { icon, label, ...rest } = props;
  return (
    <ActionItem
      label={label ?? intl.formatMessage({ id: ETranslations.buy_and_sell })}
      icon={icon ?? 'CurrencyDollarOutline'}
      {...rest}
    />
  );
}

function ActionSend(props: IActionItemsProps) {
  const intl = useIntl();
  const { icon, label, ...rest } = props;
  return (
    <ActionItem
      label={label ?? intl.formatMessage({ id: ETranslations.global_send })}
      icon={icon ?? 'ArrowTopOutline'}
      {...rest}
    />
  );
}

// The down arrow's head carries its weight low, so the pill lifts it 1px.
const RECEIVE_ARROW_ICON_PROPS = { y: -1 } as const;

function ActionReceive(props: IActionItemsProps) {
  const intl = useIntl();
  const { icon, label, ...rest } = props;
  return (
    <ActionItem
      label={label ?? intl.formatMessage({ id: ETranslations.global_receive })}
      icon={icon ?? 'ArrowBottomOutline'}
      iconProps={icon ? undefined : RECEIVE_ARROW_ICON_PROPS}
      {...rest}
    />
  );
}

function ActionSwap(props: IActionItemsProps) {
  const intl = useIntl();
  const { icon, label, ...rest } = props;
  return (
    <ActionItem
      label={label ?? intl.formatMessage({ id: ETranslations.global_swap })}
      icon={icon ?? 'SwitchHorOutline'}
      {...rest}
    />
  );
}

function ActionPerp(props: IActionItemsProps) {
  const intl = useIntl();
  const { icon, label, ...rest } = props;
  return (
    <ActionItem
      label={label ?? intl.formatMessage({ id: ETranslations.global_perp })}
      icon={icon ?? 'TradeOutline'}
      {...rest}
    />
  );
}

function ActionEarn(props: IActionItemsProps) {
  const intl = useIntl();
  const { icon, label, ...rest } = props;
  return (
    <ActionItem
      label={label ?? intl.formatMessage({ id: ETranslations.global_earn })}
      icon={icon ?? 'CoinsOutline'}
      {...rest}
    />
  );
}

function ActionStaking(props: IActionItemsProps) {
  const { icon, ...rest } = props;
  return <ActionItem icon={icon ?? 'Layers3Solid'} {...rest} />;
}

function ActionMore({
  renderItems,
  renderItemsAsync,
  testID,
  iconOnly = false,
  showDot = false,
  sheetOptions,
  onOpen,
}: {
  renderItems: IActionListProps['renderItems'];
  renderItemsAsync?: IActionListProps['renderItemsAsync'];
  testID?: string;
  // When true, render the icon-only trigger on both mobile and desktop. Used
  // by the collapsed Add-Money home action row, where the secondary menu
  // should not steal flex space from the primary CTA.
  iconOnly?: boolean;
  showDot?: boolean;
  // Lets the menu use an edge sheet in the mobile app.
  sheetOptions?: Pick<
    IActionListProps,
    'nativeSheetVariant' | 'nativePresentation' | 'showHeader'
  >;
  // Called once each time the menu opens.
  onOpen?: () => void;
}) {
  const intl = useIntl();
  const actionSize = useContext(RawActionsSizeContext);
  const label = intl.formatMessage({ id: ETranslations.global_more });
  // Below the popover breakpoint ActionList opens a sheet without calling
  // onOpenChange(true), so the press reports as well; whichever comes first
  // counts.
  const isOpenRef = useRef(false);
  const handleOpenChange = useCallback(
    (isOpen: boolean) => {
      if (isOpen && !isOpenRef.current) {
        onOpen?.();
      }
      isOpenRef.current = isOpen;
    },
    [onOpen],
  );
  const handleTriggerPress = useCallback(
    () => handleOpenChange(true),
    [handleOpenChange],
  );
  const iconButtonTrigger = (
    <IconButton
      variant="secondary"
      size={actionSize}
      icon="DotHorOutline"
      aria-label={label}
      testID={testID}
      onPress={handleTriggerPress}
    />
  );
  // Overlaid beside the ActionList so the Trigger still clones the button.
  const iconButtonDot = showDot ? (
    <RiskApprovalsDot
      position="absolute"
      top="$0.5"
      right="$0.5"
      testID={testID ? `${testID}-dot` : undefined}
    />
  ) : null;

  const handleMobilePress = () => {
    onOpen?.();
    ActionList.show({
      title: label,
      floatingPanelProps: { w: '$60' },
      renderItems,
      renderItemsAsync,
      ...sheetOptions,
    });
  };

  if (iconOnly) {
    return (
      <Stack>
        <ActionList
          title={label}
          floatingPanelProps={{ w: '$60' }}
          renderTrigger={iconButtonTrigger}
          renderItems={renderItems}
          renderItemsAsync={renderItemsAsync}
          onOpenChange={handleOpenChange}
          {...sheetOptions}
        />
        {iconButtonDot}
      </Stack>
    );
  }

  return (
    <>
      {/* Mobile: Card style - uses ActionList.show() so card can stretch properly */}
      <Stack
        flex={1}
        flexBasis={0}
        alignItems="center"
        justifyContent="center"
        bg="$bgStrong"
        borderRadius="$4"
        pt="$2.5"
        pb="$1"
        px="$1"
        userSelect="none"
        hoverStyle={{ bg: '$bgStrongHover' }}
        pressStyle={{ bg: '$bgStrongActive' }}
        focusable
        focusVisibleStyle={{
          outlineColor: '$focusRing',
          outlineStyle: 'solid',
          outlineWidth: 2,
        }}
        $gtSm={{ display: 'none' }}
        onPress={handleMobilePress}
        testID={testID}
      >
        <Icon name="DotHorOutline" size="$6" color="$icon" />
        <SizableText my="$1" textAlign="center" size="$bodySm" color="$text">
          {label}
        </SizableText>
        {/* In the card corner, like the desktop button's dot: anchored to the
            icon it sat on the last dot of the "..." glyph (OK-67210). */}
        {showDot ? (
          <RiskApprovalsDot
            position="absolute"
            top="$1.5"
            right="$1.5"
            borderColor="$bgStrong"
            testID={testID ? `${testID}-card-dot` : undefined}
          />
        ) : null}
      </Stack>

      {/* Desktop: Icon only button */}
      <Stack display="none" $gtSm={{ display: 'flex' }}>
        <ActionList
          title={label}
          floatingPanelProps={{ w: '$60' }}
          renderTrigger={iconButtonTrigger}
          renderItems={renderItems}
          renderItemsAsync={renderItemsAsync}
          onOpenChange={handleOpenChange}
          {...sheetOptions}
        />
        {iconButtonDot}
      </Stack>
    </>
  );
}

function RawActions({
  children,
  actionSize = 'large',
  ...rest
}: IXStackProps & { actionSize?: IRawActionsSize }) {
  return (
    <RawActionsSizeContext.Provider value={actionSize}>
      <XStack
        gap="$2"
        $gtSm={{
          flexDirection: 'row', // override the 'column' direction set in packages/kit/src/views/AssetDetails/pages/TokenDetails/TokenDetailsHeader.tsx 205L
          justifyContent: 'flex-start',
          gap: '$3',
        }}
        {...rest}
      >
        {Children.toArray(children)}
      </XStack>
    </RawActionsSizeContext.Provider>
  );
}

/**
 * Loading stand-in for the action row: one skeleton per slot, laid out like
 * `ActionItem` on both the mobile card row and the desktop pill row, so the
 * header keeps its height while the balance state is still unknown instead
 * of leaving a blank band under the balance.
 */
function ActionsPlaceholder({
  slotCount = 4,
  actionSize = 'large',
  testID,
  ...rest
}: IXStackProps & { slotCount?: number; actionSize?: IRawActionsSize }) {
  const slotTestID = testID ? `${testID}-slot` : undefined;
  if (actionSize === 'medium') {
    // Same footprint as the medium row: pills plus the round "More" button.
    return (
      <XStack gap="$2.5" alignItems="center" testID={testID} {...rest}>
        {Array.from({ length: Math.max(slotCount - 1, 0) }, (_, index) => (
          <Stack key={index} testID={slotTestID}>
            <Skeleton w={100} h={38} radius="round" />
          </Stack>
        ))}
        <Stack testID={slotTestID}>
          <Skeleton w={38} h={38} radius="round" />
        </Stack>
      </XStack>
    );
  }
  return (
    <XStack
      gap="$2"
      $gtSm={{ justifyContent: 'flex-start', gap: '$3' }}
      testID={testID}
      {...rest}
    >
      {Array.from({ length: slotCount }, (_, index) => (
        <Stack
          key={index}
          testID={slotTestID}
          flex={1}
          flexBasis={0}
          alignItems="center"
          justifyContent="center"
          bg="$bgStrong"
          borderRadius="$4"
          pt="$2.5"
          pb="$1"
          px="$1"
          $gtSm={{
            flex: 0,
            flexBasis: 'auto',
            bg: 'transparent',
            p: 0,
          }}
        >
          <Skeleton w="$6" h="$6" radius="round" $gtSm={{ display: 'none' }} />
          <Skeleton my="$1" w="$10" h="$3" $gtSm={{ display: 'none' }} />
          <Skeleton
            display="none"
            w={112}
            h="$12"
            $gtSm={{ display: 'flex' }}
          />
        </Stack>
      ))}
    </XStack>
  );
}

RawActions.Placeholder = ActionsPlaceholder;
RawActions.More = ActionMore;
RawActions.Buy = ActionBuy;
RawActions.Send = ActionSend;
RawActions.Receive = ActionReceive;
RawActions.Swap = ActionSwap;
RawActions.Perp = ActionPerp;
RawActions.Earn = ActionEarn;
RawActions.Staking = ActionStaking;

export { RawActions, ActionItem, ActionsPlaceholder };
