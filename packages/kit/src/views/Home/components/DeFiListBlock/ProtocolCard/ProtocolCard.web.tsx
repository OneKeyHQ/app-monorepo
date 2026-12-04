// One protocol on the wide DeFi tab: a card whose bar folds its tables away.
// Every table starts with its column names; a card's tables share its columns.
import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { CSSProperties } from 'react';

import { useIntl } from 'react-intl';

import {
  Accordion,
  Badge,
  Icon,
  SizableText,
  Stack,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import type { ISizableTextProps } from '@onekeyhq/components';
import { preloadProtocolLendingActionDialog } from '@onekeyhq/kit/src/components/DeFi/ProtocolLendingActionDialog';
import { ProtocolPositionActionButton } from '@onekeyhq/kit/src/components/DeFi/ProtocolPositionActionButton';
import { ProtocolValueCell } from '@onekeyhq/kit/src/components/DeFi/ProtocolValueCell';
import { Token } from '@onekeyhq/kit/src/components/Token';
import type { IDeFiProtocolDisplayInfo } from '@onekeyhq/kit/src/utils/defiPositionUtils';
import { useSettingsValuePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import {
  openUrlExternal,
  openUrlInDiscovery,
} from '@onekeyhq/shared/src/utils/openUrlUtils';

import { formatPortfolioTotal } from '../formatPortfolioTotal';

import { formatHealthFactor, getProtocolsRisk } from './healthRisk';
import { ProtocolCardAmounts } from './ProtocolCardAmounts';
import {
  type IProtocolCardBlock,
  type IProtocolCardRow,
  type IProtocolCardSection,
  buildProtocolCardBlocks,
  hasCardRewards,
} from './protocolCardBlocks';
import { buildProtocolFocusKey } from './protocolCardFocus';
import {
  HealthFactorValue,
  ProtocolCardHealthFactor,
} from './ProtocolCardHealthFactor';
import { ProtocolCardLogo, ProtocolCardLogoPair } from './ProtocolCardLogo';
import {
  ACTION_COLUMN,
  CARD_FOLD_TOP,
  CARD_STYLE,
  CARD_VALUE_COLUMN,
  FOCUS_RING,
  TABLE_HEADER_STYLE,
  ensureProtocolCardStyle,
  titleIfTruncated,
} from './protocolCardStyle';

import type { IProtocolCardHandle, IProtocolCardProps } from './types';

const OPEN_VALUE = 'protocol';
const TABULAR_NUMS: ['tabular-nums'] = ['tabular-nums'];

// Two pills sit 8 apart; wrapped, their 40px targets still don't touch.
const ACTION_CONTAINER = {
  flexWrap: 'wrap',
  justifyContent: 'flex-end',
  gap: '$2',
  rowGap: '$2.5',
} as const;

// Two buttons that don't fit side by side stack; a label too long for the
// column takes two lines.
const ACTION_CELL: CSSProperties = {
  ...ACTION_COLUMN,
  minWidth: 0,
  paddingLeft: 24,
  boxSizing: 'border-box',
  flexWrap: 'wrap',
  columnGap: 8,
  rowGap: 10,
  alignItems: 'center',
};

// Between a card's columns, on their left.
const COLUMN_GAP = { balance: '$3', rewards: '$4' } as const;

// Chips scroll to this box: it starts 12 above the bar, so the bar doesn't land
// flush under the sticky chips.
const ANCHOR_STYLE: CSSProperties = {
  position: 'absolute',
  top: -12,
  right: 0,
  bottom: 0,
  left: 0,
  pointerEvents: 'none',
};

// The card's top, as light as its tables' headers; hover and press a step
// stronger each.
const BAR_STYLE = {
  bg: '$neutral2',
  borderRadius: 0,
  hoverStyle: { bg: '$bgHover' },
  pressStyle: { bg: '$bgActive' },
  focusStyle: { bg: '$neutral2' },
} as const;

type IRowContext = Pick<
  IProtocolCardProps,
  | 'protocol'
  | 'providerDisplayInfo'
  | 'currencySymbol'
  | 'priceUnavailableLabel'
  | 'partialPriceUnavailableLabel'
  | 'supportedActions'
  | 'onActionSuccess'
> & {
  accountId?: string;
  indexedAccountId?: string;
};

type IColumns = {
  positions: string;
  balance: string;
  rewards: string;
  value: string;
};

function openProtocolUrl(url: string) {
  if (platformEnv.isDesktop || platformEnv.isNative) {
    openUrlInDiscovery({ url });
  } else {
    openUrlExternal(url);
  }
}

// 32px like the Spot rows, so icons, titles and the bar's logo share one left
// edge.
function RowIcons({ tokens }: { tokens: IProtocolCardRow['tokens'] }) {
  return tokens.length < 2 ? (
    <Token
      size="md"
      tokenImageUri={tokens[0]?.logo}
      symbol={tokens[0]?.symbol}
      bg="$bgStrong"
    />
  ) : (
    <ProtocolCardLogoPair logos={tokens} />
  );
}

function RowValue({
  row,
  context,
}: {
  row: IProtocolCardRow;
  context: IRowContext;
}) {
  return (
    <div role="cell" style={CARD_VALUE_COLUMN}>
      <ProtocolValueCell
        value={row.value}
        // Debts carry their sign, so the column adds up to the bar's total.
        currencySymbol={
          row.isDebt ? `-${context.currencySymbol}` : context.currencySymbol
        }
        priceUnavailableLabel={context.priceUnavailableLabel}
        partialPriceUnavailableLabel={context.partialPriceUnavailableLabel}
        isUnavailable={row.isUnavailable}
        showPriceUnavailableTooltip={row.isPartial}
        size="$bodyMdMedium"
        textAlign="right"
        numberOfLines={1}
        fontVariant={TABULAR_NUMS}
        dashOverlay
      />
    </div>
  );
}

function RowActions({
  row,
  context,
}: {
  row: IProtocolCardRow;
  context: IRowContext;
}) {
  return (
    <div role="cell" style={ACTION_CELL} data-defi-card-action="">
      {row.actions.map((action) => (
        <ProtocolPositionActionButton
          key={action.placement}
          accountId={context.accountId}
          indexedAccountId={context.indexedAccountId}
          protocol={context.protocol}
          providerDisplayInfo={context.providerDisplayInfo}
          position={action.position}
          supportedActions={context.supportedActions}
          placement={action.placement}
          manageAsset={action.manageAsset}
          visualVariant="secondary"
          containerProps={ACTION_CONTAINER}
          accessibleTargetName={row.name}
          onSuccess={context.onActionSuccess}
        />
      ))}
    </div>
  );
}

// Amounts are read, so they start where their column's name does; values are
// compared and added up, so they end where theirs does. Every cell is centered
// on the row's middle.
function CardRow({
  row,
  context,
  withRewards,
  isFirst,
  isLast,
  rewardsLabel,
}: {
  row: IProtocolCardRow;
  context: IRowContext;
  // Rewards have a column of their own.
  withRewards: boolean;
  isFirst: boolean;
  isLast: boolean;
  rewardsLabel: string;
}) {
  const { currencySymbol, priceUnavailableLabel } = context;
  // A value that adds several amounts up: each of them shows its share.
  const isSum = row.assets.length + row.rewards.length > 1;
  const rewards = (
    <ProtocolCardAmounts
      assets={row.rewards}
      withSymbol
      withValue
      currencySymbol={currencySymbol}
      priceUnavailableLabel={priceUnavailableLabel}
    />
  );
  return (
    <div
      role="row"
      data-defi-card-row=""
      data-defi-card-line=""
      style={{
        // Rows of several amounts stay further apart than their amounts, but
        // no further from their table's ends than the others.
        paddingTop: isSum && !isFirst ? 12 : 8,
        paddingBottom: isSum && !isLast ? 12 : 8,
        paddingLeft: 16,
        paddingRight: 16,
      }}
    >
      <XStack role="cell" minWidth={0} gap="$3" alignItems="center">
        <RowIcons tokens={row.tokens} />
        <YStack flex={1} minWidth={0}>
          {/* A pool's name often ends with what is in it. */}
          <SizableText
            size="$bodyMdMedium"
            numberOfLines={6}
            onMouseEnter={titleIfTruncated}
          >
            {row.name}
          </SizableText>
        </YStack>
      </XStack>
      <YStack role="cell" pl={COLUMN_GAP.balance} minWidth={0} gap="$3">
        <ProtocolCardAmounts
          assets={row.assets}
          withSymbol={row.amountWithSymbol || row.assets.length > 1}
          withValue={isSum}
          currencySymbol={currencySymbol}
          priceUnavailableLabel={priceUnavailableLabel}
        />
        {/* No room for a column of their own: below the balance, under their
            own name. */}
        {!withRewards && row.rewards.length > 0 ? (
          <YStack>
            <SizableText size="$bodySm" color="$textSubdued">
              {rewardsLabel}
            </SizableText>
            {rewards}
          </YStack>
        ) : null}
      </YStack>
      {withRewards ? (
        <YStack role="cell" pl={COLUMN_GAP.rewards} minWidth={0}>
          {rewards}
        </YStack>
      ) : null}
      <RowValue row={row} context={context} />
      <RowActions row={row} context={context} />
    </div>
  );
}

// The Perps table's header style.
function ColumnName(props: ISizableTextProps) {
  return (
    <SizableText
      size="$headingXs"
      color="$textSubdued"
      textTransform="uppercase"
      {...props}
    />
  );
}

// Its letter spacing also follows the last letter, which would end 0.8 short of
// the numbers below.
function RightColumnName(props: ISizableTextProps) {
  return <ColumnName mr={-0.8} {...props} />;
}

// A group's own line: what kind it is, then the position's name and health
// factor when the group is a single position.
function BlockTitle({ block, id }: { block: IProtocolCardBlock; id: string }) {
  return (
    // Above what follows, which would otherwise take the lower part of the
    // health factor's target.
    <XStack
      px="$4"
      height={20}
      alignItems="center"
      position="relative"
      zIndex={1}
    >
      <XStack flex={1} minWidth={0} alignItems="center" gap="$3">
        <XStack
          id={id}
          flexShrink={1}
          minWidth={0}
          alignItems="center"
          gap="$2"
        >
          <Badge badgeType="success" badgeSize="sm" flexShrink={0}>
            {block.label}
          </Badge>
          {block.name ? (
            <SizableText
              size="$bodyMdMedium"
              color="$textSubdued"
              numberOfLines={1}
              flexShrink={1}
              minWidth={0}
              onMouseEnter={titleIfTruncated}
            >
              {block.name}
            </SizableText>
          ) : null}
        </XStack>
        {typeof block.healthFactor === 'number' ? (
          <XStack flexShrink={0}>
            <ProtocolCardHealthFactor value={block.healthFactor} />
          </XStack>
        ) : null}
      </XStack>
    </XStack>
  );
}

// A kind of assets in a lending position, or a category's positions.
function CardSection({
  section,
  isFirst,
  columns,
  withRewards,
  context,
}: {
  section: IProtocolCardSection;
  isFirst: boolean;
  columns: IColumns;
  withRewards: boolean;
  context: IRowContext;
}) {
  const id = useId();
  return (
    <div
      role="table"
      aria-labelledby={id}
      data-defi-card-part=""
      style={{ paddingTop: isFirst ? 8 : 12 }}
    >
      <div role="row" data-defi-card-line="" style={TABLE_HEADER_STYLE}>
        <ColumnName role="columnheader" id={id} minWidth={0} numberOfLines={1}>
          {section.title ?? columns.positions}
        </ColumnName>
        <ColumnName role="columnheader" pl={COLUMN_GAP.balance}>
          {columns.balance}
        </ColumnName>
        {withRewards ? (
          // A table without any only keeps their room.
          <ColumnName role="columnheader" pl={COLUMN_GAP.rewards}>
            {section.rows.some((row) => row.rewards.length > 0)
              ? columns.rewards
              : null}
          </ColumnName>
        ) : null}
        <div role="columnheader" style={CARD_VALUE_COLUMN}>
          <RightColumnName>{columns.value}</RightColumnName>
        </div>
        {/* The buttons' column has no name of its own. */}
        <div role="cell" />
      </div>
      {section.rows.map((row, index) => (
        <CardRow
          key={row.key}
          row={row}
          context={context}
          withRewards={withRewards}
          isFirst={index === 0}
          isLast={index === section.rows.length - 1}
          rewardsLabel={columns.rewards}
        />
      ))}
    </div>
  );
}

// A lending position, or a category of other positions. It starts with its
// badge, twice as far from the one above as two tables are from each other.
function CardBlock({
  block,
  isFirst,
  columns,
  withRewards,
  context,
}: {
  block: IProtocolCardBlock;
  isFirst: boolean;
  columns: IColumns;
  withRewards: boolean;
  context: IRowContext;
}) {
  const id = useId();
  return (
    <div
      role="group"
      aria-labelledby={id}
      data-defi-card-part=""
      style={{ paddingTop: isFirst ? 12 : 24, paddingBottom: 8 }}
    >
      <BlockTitle block={block} id={id} />
      {block.sections.map((section, index) => (
        <CardSection
          key={section.key}
          section={section}
          isFirst={index === 0}
          columns={columns}
          withRewards={withRewards}
          context={context}
        />
      ))}
    </div>
  );
}

function HeaderBar({
  displayInfo,
  protocolId,
  networkId,
  isAllNetworks,
  currencySymbol,
  positionCountText,
  riskyHealthFactor,
  open,
}: {
  displayInfo: IDeFiProtocolDisplayInfo;
  protocolId: string;
  networkId: string;
  isAllNetworks?: boolean;
  currencySymbol: string;
  positionCountText: string;
  // The lowest of its loans, when it is low enough to warn about.
  riskyHealthFactor?: number;
  open: boolean;
}) {
  const intl = useIntl();
  const { gtLg } = useMedia();
  const healthFactorLabel = intl.formatMessage({
    id: ETranslations.defi_health_factor,
  });
  const [{ hideValue }] = useSettingsValuePersistAtom();
  const { protocolName, protocolLogo, protocolUrl, netWorth } = displayInfo;
  const total = formatPortfolioTotal(
    Number(netWorth) || 0,
    currencySymbol,
    hideValue,
  );
  // The same protocol can be listed once per network.
  const accessibleName = [
    protocolName,
    isAllNetworks
      ? networkUtils.getLocalNetworkInfo(networkId)?.name
      : undefined,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <Stack
      role="heading"
      aria-level={3}
      data-defi-card-header={buildProtocolFocusKey({
        protocol: protocolId,
        networkId,
      })}
      data-defi-card-bar=""
      position="relative"
    >
      {/* The whole bar toggles, yet the link isn't nested in its button. The
          button paints the bar, so hover and press cover all of it. */}
      <Accordion.Trigger
        position="absolute"
        top={0}
        right={0}
        bottom={0}
        left={0}
        borderWidth={0}
        p="$0"
        cursor="default"
        {...BAR_STYLE}
        aria-label={[
          accessibleName,
          positionCountText,
          total,
          riskyHealthFactor === undefined
            ? undefined
            : `${healthFactorLabel} ${formatHealthFactor(riskyHealthFactor)}`,
        ]
          .filter(Boolean)
          .join(', ')}
      />
      <XStack
        position="relative"
        pointerEvents="none"
        px="$4"
        minHeight={56}
        alignItems="center"
      >
        <XStack flex={1} minWidth={0} alignItems="center" gap="$3">
          <Stack aria-hidden>
            <ProtocolCardLogo
              logo={protocolLogo}
              networkId={networkId}
              showNetwork={isAllNetworks}
            />
          </Stack>
          <XStack flex={1} minWidth={0} alignItems="center" gap="$1">
            <SizableText
              aria-hidden
              size="$headingLg"
              numberOfLines={1}
              flexShrink={1}
              minWidth={0}
            >
              {protocolName}
            </SizableText>
            {protocolUrl ? (
              <Stack
                data-defi-card-link=""
                role="link"
                tabIndex={0}
                pointerEvents="auto"
                flexShrink={0}
                p="$1"
                borderRadius="$2"
                cursor="default"
                hoverStyle={{ bg: '$bgHover' }}
                pressStyle={{ bg: '$bgActive' }}
                focusVisibleStyle={FOCUS_RING}
                aria-label={`${accessibleName}, ${intl.formatMessage({
                  id: ETranslations.global_visit_website,
                })}`}
                onPress={() => openProtocolUrl(protocolUrl)}
                onKeyDown={(event: { key: string }) => {
                  if (event.key === 'Enter') openProtocolUrl(protocolUrl);
                }}
              >
                <Icon name="OpenOutline" size="$4" color="$iconSubdued" />
              </Stack>
            ) : null}
            {/* Centered, the smaller text needs a nudge onto the name's
                baseline. */}
            <XStack
              aria-hidden
              flexShrink={0}
              alignItems="center"
              // Clear of the link's target.
              pl="$2"
              gap="$3"
              position="relative"
              top={1}
            >
              <SizableText
                size="$bodyMd"
                color="$textSubdued"
                numberOfLines={1}
              >
                {positionCountText}
              </SizableText>
              {/* What the rows below would say while they are folded away. */}
              {riskyHealthFactor === undefined ? null : (
                <XStack
                  data-defi-card-count={open ? 'hidden' : ''}
                  alignItems="center"
                  gap="$2"
                >
                  {gtLg ? (
                    <SizableText
                      size="$bodyMd"
                      color="$textSubdued"
                      numberOfLines={1}
                    >
                      {healthFactorLabel}
                    </SizableText>
                  ) : null}
                  <HealthFactorValue value={riskyHealthFactor} isOnBar />
                </XStack>
              )}
            </XStack>
          </XStack>
        </XStack>
        <SizableText
          aria-hidden
          size="$headingLg"
          numberOfLines={1}
          flexShrink={0}
          pl="$4"
          fontVariant={TABULAR_NUMS}
        >
          {total}
        </SizableText>
        <div aria-hidden style={ACTION_COLUMN}>
          <div data-defi-card-chevron={open ? 'open' : ''}>
            <Icon name="ChevronDownSmallSolid" color="$iconSubdued" size="$6" />
          </div>
        </div>
      </XStack>
    </Stack>
  );
}

const ProtocolCard = forwardRef<IProtocolCardHandle, IProtocolCardProps>(
  (
    {
      protocol,
      accountId,
      indexedAccountId,
      protocolDisplayInfo,
      providerDisplayInfo,
      isAllNetworks,
      currencySymbol,
      positionCountText,
      priceUnavailableLabel,
      partialPriceUnavailableLabel,
      categoryGroups,
      supportedActions,
      onActionSuccess,
    },
    forwardedRef,
  ) => {
    const intl = useIntl();
    const anchorRef = useRef<HTMLDivElement | null>(null);
    const [accordionValue, setAccordionValue] = useState(OPEN_VALUE);
    const isOpen = accordionValue === OPEN_VALUE;
    // Set by the press a click starts with; keys and jumps leave it unset.
    const isPointerRef = useRef(false);
    const [isAnimated, setIsAnimated] = useState(false);
    const contentRef = useRef<HTMLDivElement | null>(null);
    const [foldMs, setFoldMs] = useState(0);
    const jumpTo = useCallback((value: string) => {
      isPointerRef.current = false;
      setIsAnimated(false);
      setAccordionValue(value);
    }, []);
    const handleToggle = useCallback((value: string) => {
      const isPointer = isPointerRef.current;
      isPointerRef.current = false;
      if (isPointer) {
        // Taller rows take longer (64px: 150ms, 397px: 270ms); closing is
        // shorter than opening.
        const height = contentRef.current?.offsetHeight ?? 0;
        const openMs = Math.min(270, Math.max(150, 127 + 0.36 * height));
        setFoldMs(Math.round(value === OPEN_VALUE ? openMs : openMs * 0.8));
      }
      setIsAnimated(isPointer);
      setAccordionValue(value);
    }, []);

    useEffect(ensureProtocolCardStyle, []);

    const hasLending = categoryGroups.some(
      (group) => group.kind === 'sectioned',
    );
    useEffect(() => {
      if (hasLending) preloadProtocolLendingActionDialog();
    }, [hasLending]);

    useImperativeHandle(
      forwardedRef,
      () => ({
        expand: () => jumpTo(OPEN_VALUE),
        collapse: () => jumpTo(''),
        getAnchor: () => anchorRef.current,
      }),
      [jumpTo],
    );

    const { protocolName } = protocolDisplayInfo;
    const blocks = useMemo(
      () => buildProtocolCardBlocks({ groups: categoryGroups, protocolName }),
      [categoryGroups, protocolName],
    );
    const riskyHealthFactor = useMemo(
      () => getProtocolsRisk([protocol])?.healthFactor,
      [protocol],
    );
    const { gtLg } = useMedia();
    // A card that has rewards keeps their room in all of its tables; in one
    // that has none it would push the balances too far to the left. Below
    // 1024 there is no room, and they go under the balance.
    const withRewards = gtLg && hasCardRewards(blocks);
    const columns: IColumns = {
      positions: intl.formatMessage({ id: ETranslations.earn_positions }),
      balance: intl.formatMessage({ id: ETranslations.global_balance }),
      rewards: intl.formatMessage({
        id: ETranslations.wallet_defi_position_module_rewards,
      }),
      value: intl.formatMessage({ id: ETranslations.global_value }),
    };

    const context: IRowContext = {
      accountId: protocol.accountId ?? accountId,
      indexedAccountId: protocol.indexedAccountId ?? indexedAccountId,
      protocol,
      providerDisplayInfo,
      currencySymbol,
      priceUnavailableLabel,
      partialPriceUnavailableLabel,
      supportedActions,
      onActionSuccess,
    };

    const rootStyle = {
      ...CARD_STYLE,
      position: 'relative',
      '--fold-ms': `${foldMs}ms`,
    } as CSSProperties;
    let animateState: 'open' | 'close' | undefined;
    if (isAnimated) animateState = isOpen ? 'open' : 'close';

    return (
      // eslint-disable-next-line jsx-a11y/no-static-element-interactions
      <div
        style={rootStyle}
        data-defi-card=""
        data-animate={animateState}
        onMouseDownCapture={() => {
          isPointerRef.current = true;
        }}
        onKeyDownCapture={() => {
          isPointerRef.current = false;
        }}
      >
        <div ref={anchorRef} aria-hidden="true" style={ANCHOR_STYLE} />
        <Accordion
          key={`${protocol.protocol}-${protocol.networkId}`}
          collapsible
          width="100%"
          type="single"
          value={accordionValue}
          onValueChange={handleToggle}
        >
          <Accordion.Item value={OPEN_VALUE}>
            <HeaderBar
              displayInfo={protocolDisplayInfo}
              protocolId={protocol.protocol}
              networkId={protocol.networkId}
              isAllNetworks={isAllNetworks}
              currencySymbol={currencySymbol}
              positionCountText={positionCountText}
              riskyHealthFactor={riskyHealthFactor}
              open={isOpen}
            />
            <Accordion.Content forceMount bg="$transparent" px="$0" py="$0">
              <div data-defi-card-fold={isOpen ? 'open' : 'closed'}>
                <div style={CARD_FOLD_TOP}>
                  <div ref={contentRef}>
                    <div data-defi-card-grid={withRewards ? 'rewards' : ''}>
                      {blocks.map((block, index) => (
                        <CardBlock
                          key={block.key}
                          block={block}
                          isFirst={index === 0}
                          columns={columns}
                          withRewards={withRewards}
                          context={context}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </Accordion.Content>
          </Accordion.Item>
        </Accordion>
      </div>
    );
  },
);
ProtocolCard.displayName = 'ProtocolCard';

export { ProtocolCard };
