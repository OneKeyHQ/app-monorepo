// Between the allocation bar and the list on the wide DeFi tab: one chip per
// protocol, two lines of them at most, the rest behind More. Web only: chips
// are measured to fit.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import { Icon, SizableText, Stack, XStack } from '@onekeyhq/components';
import type { IXStackProps } from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
import {
  useSettingsPersistAtom,
  useSettingsValuePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IDeFiProtocol } from '@onekeyhq/shared/types/defi';

import { formatPortfolioTotal } from './formatPortfolioTotal';
import {
  formatHealthFactor,
  getProtocolsRisk,
} from './ProtocolCard/healthRisk';
import {
  buildProtocolFocusKey,
  buttonKeyboardProps,
  findProtocolBar,
  focusWhenReady,
} from './ProtocolCard/protocolCardFocus';
import { HealthFactorValue } from './ProtocolCard/ProtocolCardHealthFactor';
import {
  FOCUS_RING,
  ensureProtocolCardStyle,
  titleIfTruncated,
} from './ProtocolCard/protocolCardStyle';

import type {
  IDeFiOverviewProtocolRenderCell,
  IDeFiOverviewRenderCell,
} from './DeFiOverviewPlanner';

const MAX_LINES = 2;
const GAP = 8;
const CHIP_HEIGHT = 36;
const MAX_HEIGHT = MAX_LINES * CHIP_HEIGHT + (MAX_LINES - 1) * GAP;
const TABULAR_NUMS: ['tabular-nums'] = ['tabular-nums'];

const CHIP_FRAME: IXStackProps = {
  height: CHIP_HEIGHT,
  borderRadius: '$full',
  alignItems: 'center',
  flexShrink: 0,
  maxWidth: '100%',
  cursor: 'default',
  userSelect: 'none',
  role: 'button',
  focusVisibleStyle: FOCUS_RING,
  hoverStyle: { bg: '$bgHover' },
  pressStyle: { bg: '$bgActive' },
};

// A loan close to liquidation shows on its chip, or on More while that hides
// it: its own line may be several screens down.
function useRiskMark(protocols: IDeFiProtocol[]) {
  const intl = useIntl();
  const healthFactor = useMemo(
    () => getProtocolsRisk(protocols)?.healthFactor,
    [protocols],
  );
  return {
    mark:
      healthFactor === undefined ? null : (
        <HealthFactorValue value={healthFactor} compact />
      ),
    text:
      healthFactor === undefined
        ? undefined
        : `${intl.formatMessage({ id: ETranslations.defi_health_factor })} ${formatHealthFactor(healthFactor)}`,
  };
}

function Chip({
  cell,
  isAllNetworks,
  isHidden,
  onPress,
}: {
  cell: IDeFiOverviewProtocolRenderCell;
  isAllNetworks?: boolean;
  isHidden: boolean;
  onPress: () => void;
}) {
  const intl = useIntl();
  const [settings] = useSettingsPersistAtom();
  const [{ hideValue }] = useSettingsValuePersistAtom();
  const name = cell.protocolInfo?.protocolName ?? cell.protocol.protocol;
  const networkName = isAllNetworks
    ? networkUtils.getLocalNetworkInfo(cell.protocol.networkId)?.name
    : undefined;
  const value = formatPortfolioTotal(
    Number(cell.netWorth) || 0,
    settings.currencyInfo.symbol,
    hideValue,
  );
  const protocols = useMemo(() => [cell.protocol], [cell.protocol]);
  const risk = useRiskMark(protocols);
  return (
    <XStack
      {...CHIP_FRAME}
      data-defi-chip=""
      display={isHidden ? 'none' : 'flex'}
      bg="$bgSubdued"
      pl="$2"
      pr="$3"
      gap="$2"
      onPress={onPress}
      {...buttonKeyboardProps(onPress)}
      aria-label={`${[name, networkName, value, risk.text].filter(Boolean).join(', ')}. ${intl.formatMessage({ id: ETranslations.global_details })}`}
    >
      <Token
        size="xs"
        tokenImageUri={cell.protocolInfo?.protocolLogo}
        networkId={cell.protocol.networkId}
        showNetworkIcon={Boolean(isAllNetworks && cell.protocol.networkId)}
      />
      <XStack gap="$1.5" alignItems="center" minWidth={0}>
        <SizableText
          size="$bodyMdMedium"
          numberOfLines={1}
          maxWidth={140}
          onMouseEnter={titleIfTruncated}
        >
          {name}
        </SizableText>
        <SizableText
          size="$bodyMd"
          color="$textSubdued"
          fontVariant={TABULAR_NUMS}
          numberOfLines={1}
          flexShrink={0}
        >
          {value}
        </SizableText>
        {risk.mark}
      </XStack>
    </XStack>
  );
}

function MoreChip({
  count,
  hiddenProtocols,
  isHidden,
  onPress,
}: {
  count: number;
  hiddenProtocols: IDeFiProtocol[];
  isHidden: boolean;
  onPress: () => void;
}) {
  const intl = useIntl();
  const risk = useRiskMark(hiddenProtocols);
  return (
    <XStack
      {...CHIP_FRAME}
      data-defi-chip=""
      display={isHidden ? 'none' : 'flex'}
      bg="$bgApp"
      borderWidth={1}
      borderStyle="dashed"
      borderColor="$borderSubdued"
      px="$3"
      gap="$1.5"
      onPress={onPress}
      {...buttonKeyboardProps(onPress)}
      aria-label={[
        `${intl.formatMessage({ id: ETranslations.global_view_more })} (+${count})`,
        risk.text,
      ]
        .filter(Boolean)
        .join(', ')}
    >
      <SizableText size="$bodyMdMedium" color="$textSubdued" numberOfLines={1}>
        {`${intl.formatMessage({ id: ETranslations.global_more })} +${count}`}
      </SizableText>
      {risk.mark}
    </XStack>
  );
}

function LessChip({ onPress }: { onPress: () => void }) {
  const intl = useIntl();
  return (
    <XStack
      {...CHIP_FRAME}
      data-defi-chip=""
      bg="$bgApp"
      borderWidth={1}
      borderStyle="dashed"
      borderColor="$borderSubdued"
      px="$3"
      gap="$1"
      onPress={onPress}
      {...buttonKeyboardProps(onPress)}
    >
      <SizableText size="$bodyMdMedium" color="$textSubdued" numberOfLines={1}>
        {intl.formatMessage({ id: ETranslations.global_collapse })}
      </SizableText>
      <Stack>
        <Icon name="ChevronTopSmallSolid" size="$4" color="$iconSubdued" />
      </Stack>
    </XStack>
  );
}

// How many lines chips of these widths take in a row this wide.
export function countChipLines(widths: number[], available: number) {
  let lines = 1;
  let used = 0;
  for (const width of widths) {
    const next = used === 0 ? width : used + GAP + width;
    if (next > available && used > 0) {
      lines += 1;
      used = width;
    } else {
      used = next;
    }
  }
  return lines;
}

export type IDeFiOverviewChipsProps = {
  cells: IDeFiOverviewRenderCell[];
  // Every protocol, those behind More included: the cells carry the first few.
  allProtocols: IDeFiProtocol[];
  isAllNetworks?: boolean;
  onPressProtocol: (protocol: IDeFiProtocol) => void;
  onPressMore: () => void;
  onPressLess: () => void;
};

export function DeFiOverviewChips({
  cells: allCells,
  allProtocols,
  isAllNetworks,
  onPressProtocol,
  onPressMore,
  onPressLess,
}: IDeFiOverviewChipsProps) {
  useEffect(ensureProtocolCardStyle, []);
  const nodeRef = useRef<HTMLElement | null>(null);
  // Past the list's limit the cells carry More or Less, and the chips open and
  // close with the list, its Show less included. Within it only the two lines
  // of chips hide protocols, so the chips open on their own.
  const listOverflows = allCells.some((cell) => cell.kind !== 'protocol');
  const [isOpen, setIsOpen] = useState(false);
  const isChipsOpen = listOverflows
    ? allCells.some((cell) => cell.kind === 'less')
    : isOpen;
  const cells = useMemo<IDeFiOverviewRenderCell[]>(
    () =>
      isChipsOpen
        ? [
            ...allCells.filter((cell) => cell.kind !== 'less'),
            { kind: 'less', key: 'less' },
          ]
        : allCells.filter((cell) => cell.kind === 'protocol'),
    [allCells, isChipsOpen],
  );
  const protocolCells = useMemo(
    () =>
      cells.filter(
        (cell): cell is IDeFiOverviewProtocolRenderCell =>
          cell.kind === 'protocol',
      ),
    [cells],
  );
  const isExpanded = cells.some((cell) => cell.kind === 'less');
  const total = Math.max(allProtocols.length, protocolCells.length);

  // Every chip is laid out once to be measured; what doesn't fit two lines,
  // More included, then goes behind More.
  const fitRef = useRef<{
    chips: number[];
    more: number;
    width: number;
    max: number;
  } | null>(null);
  const [limit, setLimit] = useState<number | undefined>(undefined);
  const shown = isExpanded
    ? protocolCells.length
    : (limit ?? protocolCells.length);

  useLayoutEffect(() => {
    fitRef.current = null;
    setLimit(undefined);
  }, [protocolCells, isExpanded]);

  useLayoutEffect(() => {
    const node = nodeRef.current;
    if (!node || isExpanded) return undefined;
    if (limit === undefined) {
      const widths = Array.from(node.children).map(
        (child) => child.getBoundingClientRect().width,
      );
      fitRef.current = {
        chips: widths.slice(0, protocolCells.length),
        more: widths[protocolCells.length] ?? 0,
        width: 0,
        max: protocolCells.length,
      };
    }
    const fit = () => {
      const measured = fitRef.current;
      if (!measured) return;
      const { width } = node.getBoundingClientRect();
      if (width !== measured.width) {
        measured.width = width;
        measured.max = measured.chips.length;
      }
      let count = Math.min(measured.max, measured.chips.length);
      if (
        total > count ||
        countChipLines(measured.chips.slice(0, count), width) > MAX_LINES
      ) {
        while (
          count > 1 &&
          countChipLines(
            [...measured.chips.slice(0, count), measured.more],
            width,
          ) > MAX_LINES
        ) {
          count -= 1;
        }
      }
      // Chips get wider than measured: More counts what it hides and warns
      // about it, and amounts change. Only ever fewer at one width, or two
      // counts would follow each other forever.
      if (
        limit !== undefined &&
        limit > 1 &&
        count >= limit &&
        node.offsetHeight > MAX_HEIGHT + 1
      ) {
        count = limit - 1;
        measured.max = count;
      }
      setLimit(count);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    return () => observer.disconnect();
  }, [protocolCells, isExpanded, limit, total]);

  const shownKeys = new Set(
    protocolCells
      .slice(0, shown)
      .map((cell) => buildProtocolFocusKey(cell.protocol)),
  );
  const hiddenProtocols = allProtocols.filter(
    (protocol) => !shownKeys.has(buildProtocolFocusKey(protocol)),
  );

  const getChips = () =>
    Array.from(
      nodeRef.current?.querySelectorAll<HTMLElement>('[data-defi-chip]') ?? [],
    ).filter((chip) => chip.offsetParent !== null);

  // Each press scrolls the page or removes the pressed chip, so the focus goes
  // to where the press leads; left behind, the next Tab would jump back here.
  const handleProtocol = (protocol: IDeFiProtocol) => {
    onPressProtocol(protocol);
    const key = buildProtocolFocusKey(protocol);
    focusWhenReady(() => findProtocolBar(key), { preventScroll: true });
  };
  const handleMore = () => {
    const shownCount = getChips().length;
    if (!listOverflows) setIsOpen(true);
    onPressMore();
    focusWhenReady(
      () => {
        const chips = getChips();
        return chips.length > shownCount ? chips[shownCount - 1] : undefined;
      },
      { preventScroll: true },
    );
  };
  const handleLess = () => {
    const shownCount = getChips().length;
    if (!listOverflows) setIsOpen(false);
    onPressLess();
    focusWhenReady(() => {
      const chips = getChips();
      return chips.length < shownCount ? chips[chips.length - 1] : undefined;
    });
  };

  return (
    <XStack
      ref={(node) => {
        nodeRef.current = node as unknown as HTMLElement | null;
      }}
      width="100%"
      flexWrap="wrap"
      gap={GAP}
    >
      {protocolCells.map((cell, index) => (
        <Chip
          key={cell.key}
          cell={cell}
          isAllNetworks={isAllNetworks}
          isHidden={index >= shown}
          onPress={() => handleProtocol(cell.protocol)}
        />
      ))}
      {isExpanded ? (
        <LessChip onPress={handleLess} />
      ) : (
        <MoreChip
          count={total - shown}
          hiddenProtocols={hiddenProtocols}
          isHidden={limit !== undefined && total - shown <= 0}
          onPress={handleMore}
        />
      )}
    </XStack>
  );
}
