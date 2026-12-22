import type { ReactElement, ReactNode } from 'react';
import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useMemo,
  useState,
} from 'react';

import { useIntl } from 'react-intl';
import { PixelRatio, useWindowDimensions } from 'react-native';

import { Divider, SizableText, XStack, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IWalletMoreItemKey } from '@onekeyhq/shared/src/logger/scopes/wallet/scenes/walletMore';

import {
  WalletMoreEntryContext,
  WalletMoreGridContext,
} from './WalletMoreItem';

import type { IWalletMoreTileFrame } from './WalletMoreItem';
import type { LayoutChangeEvent } from 'react-native';

// Where an entry goes: Assets when it acts on the coins themselves (trade,
// send, stake), Tools for everything else (addresses, approvals, signing).
// Prime is a mark on the tile, not a section: a feature can become free or
// Prime without moving. Within a section, the fixed order below; missing
// entries are skipped and the rows close up around them.
export const WALLET_MORE_GRID_SECTIONS: {
  id: string;
  titleId: ETranslations;
  keys: IWalletMoreItemKey[];
}[] = [
  {
    id: 'assets',
    titleId: ETranslations.wallet_more_assets__title,
    keys: ['buy', 'swap', 'dustSweep', 'bulkSend', 'coins', 'vote', 'reward'],
  },
  {
    id: 'tools',
    titleId: ETranslations.wallet_more_tools__title,
    keys: [
      'copy',
      'bulkCopyAddresses',
      'addressList',
      'explorer',
      'approvals',
      'addressRiskCheck',
      'sign',
      'portfolioSync',
      'export',
    ],
  },
];

// The sections with the available entries only; a section without any is left
// out.
export function resolveWalletMoreGridSections(availableKeys: string[]) {
  const available = new Set(availableKeys);
  return WALLET_MORE_GRID_SECTIONS.map((section) => ({
    ...section,
    keys: section.keys.filter((key) => available.has(key)),
  })).filter((section) => section.keys.length > 0);
}

export function indexEntriesByKey(elements: ReactNode[]) {
  const map = new Map<string, ReactElement>();
  Children.forEach(elements, (element) => {
    if (isValidElement(element) && element.key !== null) {
      map.set(String(element.key), element);
    }
  });
  return map;
}

const COLUMNS = 3;
const TILE_GAP = 8;
// The ActionList pads 12pt and the grid 8pt more, so the tiles line up with
// the sheet title and close button, 20pt in from the screen edges.
const GRID_PADDING_X = 8;
const GRID_FALLBACK_INSET = (12 + GRID_PADDING_X) * 2;

// Tiles per row. Every row is full: three across, the rest in pairs, so there
// is never an empty cell or a lone tile under a full row.
export function resolveWalletMoreGridRows(count: number): number[] {
  if (count <= 0) return [];
  if (count <= COLUMNS) return [count];
  const rest = count % COLUMNS;
  const threes = Math.floor(count / COLUMNS) - (rest === 1 ? 1 : 0);
  const rows = Array.from({ length: threes }, () => COLUMNS);
  if (rest === 1) rows.push(2, 2);
  if (rest === 2) rows.push(2);
  return rows;
}

// Tile widths of one row in points. Whole device pixels that add up to the
// content width; pixels that do not divide evenly go to the first tiles one
// each, so rows of two and three end on the same right edge.
export function resolveWalletMoreRowWidths(
  contentWidth: number,
  columns: number,
  pixelRatio: number,
): number[] {
  const total = Math.round(
    (contentWidth - TILE_GAP * (columns - 1)) * pixelRatio,
  );
  const base = Math.floor(total / columns);
  const extra = total - base * columns;
  return Array.from(
    { length: columns },
    (_, index) => (base + (index < extra ? 1 : 0)) / pixelRatio,
  );
}

function resolveTileFrames(
  keys: string[],
  contentWidth: number,
): Map<string, IWalletMoreTileFrame> {
  const frames = new Map<string, IWalletMoreTileFrame>();
  let index = 0;
  for (const columns of resolveWalletMoreGridRows(keys.length)) {
    const widths = resolveWalletMoreRowWidths(
      contentWidth,
      columns,
      PixelRatio.get(),
    );
    keys.slice(index, index + columns).forEach((key, column) => {
      frames.set(key, { width: widths[column], isRow: columns === 1 });
    });
    index += columns;
  }
  return frames;
}

// The sections with the entries that are on screen. Some entries decide their
// own visibility (dust sweep, sign, sync to device) or load late, so each item
// reports itself while mounted.
function useWalletMoreSections(entries: Map<string, ReactElement>) {
  const [visibleKeys, setVisibleKeys] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const register = useCallback((key: IWalletMoreItemKey) => {
    setVisibleKeys((prev) => new Set(prev).add(key));
    return () =>
      setVisibleKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
  }, []);
  return useMemo(() => {
    let hasVisibleBefore = false;
    return resolveWalletMoreGridSections([...entries.keys()]).map((section) => {
      const visible = section.keys.filter((key) => visibleKeys.has(key));
      const isFirstVisible = visible.length > 0 && !hasVisibleBefore;
      hasVisibleBefore = hasVisibleBefore || visible.length > 0;
      return {
        ...section,
        visibleKeys: visible,
        isFirstVisible,
        // Every entry stays mounted, shown or not, so it can report itself.
        content: section.keys.map((key) => (
          <WalletMoreEntry key={key} entryKey={key} register={register}>
            {entries.get(key)}
          </WalletMoreEntry>
        )),
      };
    });
  }, [entries, register, visibleKeys]);
}

function WalletMoreEntry({
  entryKey,
  register,
  children,
}: {
  entryKey: IWalletMoreItemKey;
  register: (key: IWalletMoreItemKey) => () => void;
  children: ReactNode;
}) {
  const value = useMemo(() => ({ entryKey, register }), [entryKey, register]);
  return (
    <WalletMoreEntryContext.Provider value={value}>
      {children}
    </WalletMoreEntryContext.Provider>
  );
}

// Rows for a pointer: the sections of the grid without their titles, which a
// short dropdown does not need.
export function WalletMoreListLayout({
  entries,
}: {
  entries: Map<string, ReactElement>;
}) {
  const sections = useWalletMoreSections(entries);
  return sections.map((section) => (
    <Fragment key={section.id}>
      {section.visibleKeys.length > 0 && !section.isFirstVisible ? (
        <Divider mx="$2" my="$1" />
      ) : null}
      {section.content}
    </Fragment>
  ));
}

export function WalletMoreGridLayout({
  entries,
}: {
  entries: Map<string, ReactElement>;
}) {
  const intl = useIntl();
  const { width: windowWidth } = useWindowDimensions();
  const [contentWidth, setContentWidth] = useState(
    windowWidth - GRID_FALLBACK_INSET,
  );
  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const { width } = event.nativeEvent.layout;
    if (width > 0) setContentWidth(width);
  }, []);

  const sections = useWalletMoreSections(entries);
  const frames = useMemo(() => {
    const map = new Map<string, IWalletMoreTileFrame>();
    for (const section of sections) {
      resolveTileFrames(section.visibleKeys, contentWidth).forEach(
        (frame, key) => map.set(key, frame),
      );
    }
    return map;
  }, [contentWidth, sections]);

  return (
    <WalletMoreGridContext.Provider value={frames}>
      <YStack px={GRID_PADDING_X}>
        <YStack onLayout={handleLayout}>
          {sections.map((section) => (
            <YStack
              key={section.id}
              testID={`wallet-more-section-${section.id}`}
            >
              {section.visibleKeys.length > 0 ? (
                <SizableText
                  size="$headingSm"
                  color="$textSubdued"
                  pt={section.isFirstVisible ? undefined : '$5'}
                  pb="$2"
                  userSelect="none"
                >
                  {intl.formatMessage({ id: section.titleId })}
                </SizableText>
              ) : null}
              {/* A point of slack: the widths add up to the full row, and a
                  rounding error must not wrap its last tile. */}
              <XStack flexWrap="wrap" gap={TILE_GAP} mr={-1}>
                {section.content}
              </XStack>
            </YStack>
          ))}
        </YStack>
      </YStack>
    </WalletMoreGridContext.Provider>
  );
}
