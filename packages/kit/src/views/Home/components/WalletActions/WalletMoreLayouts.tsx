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

import type { LayoutChangeEvent } from 'react-native';

// Where an entry goes: Assets when it acts on the coins themselves (trade,
// send, stake), Tools for everything else (addresses, approvals, signing).
// Prime is a mark on the tile, not a section: a feature can become free or
// Prime without moving. Within a section, the fixed order below, with its Prime
// entries next to each other, after approvals, whose risk dot has to be seen;
// missing entries are skipped and the rows close up around them.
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
      'addressList',
      'explorer',
      'approvals',
      'sign',
      'bulkCopyAddresses',
      'addressRiskCheck',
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

const COLUMNS = 2;
const TILE_GAP = 12;
// Tiles and section titles start 20pt in from the sheet edges, as sheet
// content does elsewhere. The ActionList pads 12pt itself, 4pt in wide windows.
const GRID_PADDING = {
  px: '$2',
  pt: '$6',
  $gtMd: { px: '$4', pt: '$5', pb: '$2' },
} as const;
const GRID_FALLBACK_INSET = 20 * 2;

// The width of every tile in points, in whole device pixels. A short last row
// leaves its cells empty.
export function resolveWalletMoreTileWidth(
  contentWidth: number,
  pixelRatio: number,
): number {
  const available = (contentWidth - TILE_GAP * (COLUMNS - 1)) * pixelRatio;
  return Math.floor(available / COLUMNS) / pixelRatio;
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
  const tileWidth = resolveWalletMoreTileWidth(contentWidth, PixelRatio.get());

  return (
    <WalletMoreGridContext.Provider value={tileWidth}>
      <YStack {...GRID_PADDING}>
        <YStack onLayout={handleLayout}>
          {sections.map((section) => (
            <YStack
              key={section.id}
              testID={`wallet-more-section-${section.id}`}
            >
              {section.visibleKeys.length > 0 ? (
                <SizableText
                  size="$headingXl"
                  color="$text"
                  pt={section.isFirstVisible ? undefined : '$7'}
                  pb="$3"
                  userSelect="none"
                >
                  {intl.formatMessage({ id: section.titleId })}
                </SizableText>
              ) : null}
              {/* A point of slack: the widths can add up to the full row, and
                  a rounding error must not wrap its last tile. */}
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
