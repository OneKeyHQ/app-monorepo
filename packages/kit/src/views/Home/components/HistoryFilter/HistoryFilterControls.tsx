import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';

import { useIntl } from 'react-intl';

import {
  Badge,
  Button,
  DatePicker,
  Divider,
  ESwitchSize,
  Icon,
  IconButton,
  Image,
  Popover,
  ScrollView,
  SearchBar,
  SizableText,
  Stack,
  Switch,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IDateRangePreset } from '@onekeyhq/components';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  useHistoryFilterConditions,
  useHistoryFilterDerived,
} from './HistoryFilterContext';
import { matchesHistoryFilterToken } from './historyFilterUtils';
import { focusHistoryFilterChip } from './useHistoryFilterLine';
import {
  limitedHistoryStart,
  useApplyHistoryPeriod,
  useHistoryPeriodLabel,
  useHistoryPeriods,
  useHistoryScope,
} from './useHistoryPeriods';
import { useTxHistorySettings } from './useTxHistorySettings';

import type { IHistoryFilterCategory, IHistoryFilterToken } from './types';
import type { IntlShape } from 'react-intl';

export const HISTORY_FILTER_CATEGORIES: IHistoryFilterCategory[] = [
  'all',
  'receive',
  'send',
  'swap',
  'approve',
  'other',
];

const CATEGORY_LABELS: Record<IHistoryFilterCategory, ETranslations> = {
  // The menu sits under the chip that names it, so the first item is plainly
  // "All".
  all: ETranslations.global_all,
  receive: ETranslations.global_receive,
  send: ETranslations.global_send,
  swap: ETranslations.global_swap,
  approve: ETranslations.global_approve,
  other: ETranslations.transaction__contract_interaction,
};

export function historyFilterCategoryLabel(
  intl: IntlShape,
  category: IHistoryFilterCategory,
) {
  return intl.formatMessage({ id: CATEGORY_LABELS[category] });
}

// ---- Chips. Untouched: outlined with a chevron, naming what it filters
// (the period chip shows the range in effect instead, since that range always
// limits the list). Set: filled one step darker than the search field, showing
// the value, with a × that clears just this condition. Either way the whole
// pill is one button that opens the menu, so hover and press light the whole
// pill; the set chip's × sits on top of its right end.

const CHIP_HEIGHT = 30;
// The × is a 24px circle 2px in from the pill's top, bottom and right edge, so
// it shares the center of the pill's rounded end.
const CLEAR_SIZE = 24;
const CLEAR_INSET = 2;

type IChipButtonRef = RefObject<HTMLButtonElement | null>;

// Neutral, so it never clashes with a picked or pressed state. A mid gray:
// the theme's focusRing gray is about 1.6:1 against the page, under the 3:1 a
// focus indicator needs.
export const HISTORY_FILTER_FOCUS_RING = {
  outlineWidth: 2,
  outlineStyle: 'solid',
  outlineColor: '$iconSubdued',
  outlineOffset: 2,
} as const;

// Rows that reach the edge of a scrolling list draw the ring inside them:
// outside, the list's clipping cuts it off.
export const HISTORY_FILTER_ROW_FOCUS_RING = {
  ...HISTORY_FILTER_FOCUS_RING,
  outlineOffset: -2,
} as const;

// Rows are rich (icon and network), so the desktop token menu and the
// small-screen token page render only this many at once; search reaches the
// rest.
export const HISTORY_FILTER_MAX_TOKEN_ROWS = 50;

// On web a drawn switch keeps its own tab stop whatever it is given, so it
// sits in an inert box and the row is the one switch.
export function inertBoxRef(node: unknown) {
  if (typeof HTMLElement !== 'undefined' && node instanceof HTMLElement) {
    node.inert = true;
  }
}

// Tamagui leaves pressable rows out of the tab order on web and doesn't press
// them with Enter or Space, so the rows take the button role there; without
// `onPress` (disabled) they stay out of the tab order. On native it makes a
// view an accessibility element only with tabIndex 0, so the rows are marked
// accessible there, or VoiceOver ignores their role and checked state.
export function pressableButtonProps(onPress?: () => void) {
  if (!platformEnv.isRuntimeBrowser) return { accessible: true };
  if (!onPress) return {};
  return {
    role: 'button' as const,
    tabIndex: 0,
    onKeyDown: (event: {
      key: string;
      repeat?: boolean;
      preventDefault: () => void;
    }) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      // A held key repeats; it presses once.
      if (!event.repeat) onPress();
    },
  };
}

function ChipFrame({
  selected,
  name,
  onClear,
  buttonRef,
  testID,
  children,
}: {
  selected: boolean;
  // What the chip filters ("Type"), for the × it adds.
  name: string;
  onClear: () => void;
  // The chip's own button: it takes over focus from the × that clearing
  // removes.
  buttonRef: IChipButtonRef;
  testID: string;
  children: ReactNode;
}) {
  const intl = useIntl();
  return (
    <XStack
      h={CHIP_HEIGHT}
      alignItems="center"
      borderRadius="$full"
      borderWidth={1}
      borderColor="$borderSubdued"
      bg={selected ? '$bgActive' : '$transparent'}
    >
      {children}
      {selected ? (
        <IconButton
          size="small"
          variant="tertiary"
          position="absolute"
          top={CLEAR_INSET}
          right={CLEAR_INSET}
          // Tertiary buttons pull outward for text alignment; the circle has
          // to stay where it is drawn.
          m={0}
          p="$0.5"
          icon="CrossedSmallOutline"
          iconSize="$4.5"
          // Enter and Space clear it like a click.
          hotKey
          focusVisibleStyle={HISTORY_FILTER_FOCUS_RING}
          aria-label={`${intl.formatMessage({ id: ETranslations.global_clear })} ${name}`}
          testID={`${testID}-clear`}
          onPress={() => {
            buttonRef.current?.focus();
            onClear();
          }}
        />
      ) : null}
    </XStack>
  );
}

function ChipButton({
  name,
  label,
  selected,
  open,
  buttonRef,
  testID,
}: {
  name: string;
  label: string;
  selected: boolean;
  // Its menu is showing: the chip stays lit as when hovered.
  open: boolean;
  buttonRef: IChipButtonRef;
  testID: string;
}) {
  return (
    <Button
      ref={buttonRef}
      // A chip showing a value ("Send", or the default "Last 6 months") reads
      // like an action, so its name says what the value is for.
      aria-label={selected || label !== name ? `${name}: ${label}` : name}
      aria-haspopup="true"
      aria-expanded={open}
      size="small"
      variant="tertiary"
      mx={0}
      my={0}
      h={CHIP_HEIGHT - 2}
      pl="$3"
      // Set: the × covers the right end, so the label stops where its circle
      // begins.
      pr={selected ? CLEAR_SIZE + CLEAR_INSET : '$1.5'}
      borderRadius="$full"
      {...(open ? { bg: '$bgHover' } : null)}
      hoverStyle={{ bg: '$bgHover' }}
      focusVisibleStyle={HISTORY_FILTER_FOCUS_RING}
      color={selected ? '$text' : '$textSubdued'}
      iconAfter={selected ? undefined : 'ChevronDownSmallOutline'}
      // The chevron glyph already has ~5px of empty space on each side, so
      // a 2px gap puts it about 7px from the label.
      iconAfterProps={{ ml: '$0.5' }}
      // A long token name stops before it pushes the row onto two lines.
      maxWidth={200}
      textEllipsis
      testID={testID}
    >
      {label}
    </Button>
  );
}

// ---- Menus. Sized like the app's Select and ActionList menus on wide
// screens: 14px labels in 32px rows.

const MENU_ROW = {
  minHeight: '$8',
  py: '$1.5',
  px: '$2',
  mx: 0,
  borderRadius: '$2',
  focusVisibleStyle: HISTORY_FILTER_ROW_FOCUS_RING,
} as const;

// Pick lists keep the check on the left, every row holding its place. The
// token menu's search field draws its magnifier 12px into a row and its text
// 37px in, so the check and the label sit on those same lines; the type menu
// follows for consistency.
const CHECK_INSET = 12;
const LABEL_INSET = 37;
const PICK_ROW = { ...MENU_ROW, pl: CHECK_INSET, gap: 0 } as const;

function MenuCheck({ selected }: { selected: boolean }) {
  return (
    <Stack w={LABEL_INSET - CHECK_INSET} flexShrink={0}>
      {selected ? (
        <Icon name="CheckLargeOutline" size="$4" color="$iconActive" />
      ) : null}
    </Stack>
  );
}

function MenuItem({
  label,
  selected,
  testID,
  onPress,
}: {
  label: string;
  selected: boolean;
  testID: string;
  onPress: () => void;
}) {
  return (
    <ListItem
      {...PICK_ROW}
      // The row only stops text selection for a plain-text title.
      userSelect="none"
      testID={testID}
      onPress={onPress}
      {...pressableButtonProps(onPress)}
      aria-pressed={selected}
    >
      <MenuCheck selected={selected} />
      <SizableText size="$bodyMd" flex={1} numberOfLines={1}>
        {label}
      </SizableText>
    </ListItem>
  );
}

// Popover renders a function `renderContent` as a component, so each menu's
// content is a component declared once here: an inline function would be a
// new component on every render and remount the menu, closing animation
// included.

// ---- Type

function TypeMenu({ closePopover }: { closePopover: () => void }) {
  const intl = useIntl();
  const filter = useHistoryFilterConditions();
  if (!filter) return null;
  const { category } = filter.conditions;
  return (
    <YStack p="$1">
      {HISTORY_FILTER_CATEGORIES.map((c) => (
        <MenuItem
          key={c}
          label={historyFilterCategoryLabel(intl, c)}
          selected={category === c}
          testID={`history-filter-type-${c}`}
          onPress={() => {
            filter.setConditions({ category: c });
            // The picked row is about to go away with the menu.
            focusHistoryFilterChip('history-filter-type');
            closePopover();
          }}
        />
      ))}
    </YStack>
  );
}

export function HistoryTypeFilter() {
  const intl = useIntl();
  const filter = useHistoryFilterConditions();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  if (!filter) return null;
  const { category } = filter.conditions;
  const name = intl.formatMessage({
    id: ETranslations.dexmarket_details_history_type,
  });
  const selected = category !== 'all';
  const label = selected ? historyFilterCategoryLabel(intl, category) : name;
  return (
    <ChipFrame
      selected={selected}
      name={name}
      buttonRef={buttonRef}
      testID="history-filter-type"
      onClear={() => filter.setConditions({ category: 'all' })}
    >
      <Popover
        title={name}
        open={open}
        onOpenChange={setOpen}
        placement="bottom-start"
        floatingPanelProps={{ width: 220 }}
        renderTrigger={
          <ChipButton
            name={name}
            label={label}
            selected={selected}
            open={open}
            buttonRef={buttonRef}
            testID="history-filter-type"
          />
        }
        renderContent={TypeMenu}
      />
    </ChipFrame>
  );
}

// ---- Token

// "All" shows what it covers, as a folder does: the list's first four tokens
// in a 2×2 tile, an empty circle in each slot without one, so the tile looks
// the same however many tokens there are. `lg` fills the token page's 40pt
// icon slot; `sm` matches the menu rows' 20pt logos.
const ALL_TOKENS_TILE = {
  lg: { tile: 40, slot: 16, pad: 3, gap: 2, radius: '$3' },
  sm: { tile: 20, slot: 8, pad: 1.5, gap: 1, radius: '$2' },
} as const;

export function AllTokensIcon({
  tokens,
  size = 'lg',
}: {
  tokens: IHistoryFilterToken[];
  size?: keyof typeof ALL_TOKENS_TILE;
}) {
  const m = ALL_TOKENS_TILE[size];
  return (
    <XStack
      w={m.tile}
      h={m.tile}
      p={m.pad}
      gap={m.gap}
      flexWrap="wrap"
      alignContent="flex-start"
      flexShrink={0}
      borderRadius={m.radius}
      bg="$bgStrong"
      aria-hidden
    >
      {[0, 1, 2, 3].map((slot) => {
        const token = tokens[slot];
        const empty = (
          <Stack
            key={`empty-${slot}`}
            w={m.slot}
            h={m.slot}
            borderRadius="$full"
            bg="$neutral3"
          />
        );
        if (!token) return empty;
        // Token draws nothing below 16; the menu's 8s are bare images.
        return size === 'lg' ? (
          <Token
            key={token.key}
            size="xxs"
            symbol={token.symbol}
            tokenImageUri={token.icon}
          />
        ) : (
          <Image
            key={token.key}
            size={m.slot}
            borderRadius="$full"
            src={token.icon}
            fallback={empty}
          />
        );
      })}
    </XStack>
  );
}

// "All" laid out as a token row: its tile where their logos are, its name
// where the symbols are.
function AllTokensRow({
  tokens,
  selected,
  onPress,
}: {
  tokens: IHistoryFilterToken[];
  selected: boolean;
  onPress: () => void;
}) {
  const intl = useIntl();
  return (
    <ListItem
      {...PICK_ROW}
      // The row only stops text selection for a plain-text title.
      userSelect="none"
      testID="history-filter-token-all"
      onPress={onPress}
      {...pressableButtonProps(onPress)}
      aria-pressed={selected}
    >
      <MenuCheck selected={selected} />
      <AllTokensIcon tokens={tokens} size="sm" />
      <XStack flex={1} minWidth={0} alignItems="center" pl="$2">
        <SizableText size="$bodyMdMedium" numberOfLines={1} flexShrink={1}>
          {intl.formatMessage({ id: ETranslations.global_all })}
        </SizableText>
      </XStack>
    </ListItem>
  );
}

function TokenRow({
  token,
  selected,
  onPress,
}: {
  token: IHistoryFilterToken;
  selected: boolean;
  onPress: () => void;
}) {
  // One line like every other menu row, the logo before the name as on the
  // token page: it takes the labels' line (the search text's), and names
  // start where "All" does.
  return (
    <ListItem
      {...PICK_ROW}
      // The row only stops text selection for a plain-text title.
      userSelect="none"
      testID={`history-filter-token-${token.key}`}
      onPress={onPress}
      {...pressableButtonProps(onPress)}
      aria-pressed={selected}
    >
      <MenuCheck selected={selected} />
      <Token
        size="xs"
        symbol={token.symbol}
        tokenImageUri={token.icon}
        networkImageUri={token.networkLogoURI}
      />
      <XStack flex={1} minWidth={0} alignItems="center" gap="$2" pl="$2">
        <SizableText size="$bodyMdMedium" numberOfLines={1} flexShrink={1}>
          {token.symbol}
        </SizableText>
        <SizableText
          size="$bodyMd"
          color="$textSubdued"
          numberOfLines={1}
          flexShrink={0}
        >
          {token.networkName ?? ''}
        </SizableText>
      </XStack>
    </ListItem>
  );
}

function TokenMenu({ closePopover }: { closePopover: () => void }) {
  const intl = useIntl();
  const filter = useHistoryFilterConditions();
  const { tokens } = useHistoryFilterDerived();
  const [query, setQuery] = useState('');
  const q = query.trim();
  const rows = useMemo(
    () =>
      (q
        ? tokens.filter((t) => matchesHistoryFilterToken(t, q))
        : tokens
      ).slice(0, HISTORY_FILTER_MAX_TOKEN_ROWS),
    [q, tokens],
  );
  if (!filter) return null;
  const { tokenKey } = filter.conditions;
  const pick = (token: IHistoryFilterToken | undefined) => {
    filter.setConditions({ tokenKey: token?.key, tokenSymbol: token?.symbol });
    focusHistoryFilterChip('history-filter-token');
    closePopover();
  };
  const searchLabel = intl.formatMessage({ id: ETranslations.global_search });
  return (
    <YStack p="$1">
      <XStack px="$1" pt="$1" pb="$1.5">
        <SearchBar
          size="small"
          // Not on touch: it would raise the on-screen keyboard over the menu.
          autoFocus={!!globalThis.matchMedia?.('(pointer: fine)').matches}
          value={query}
          onChangeText={setQuery}
          placeholder={searchLabel}
          aria-label={searchLabel}
          spellCheck={false}
          autoCorrect={false}
          autoCapitalize="none"
          testID="history-filter-token-search"
        />
      </XStack>
      <ScrollView maxHeight={360}>
        {q ? null : (
          <AllTokensRow
            tokens={tokens}
            selected={!tokenKey}
            onPress={() => pick(undefined)}
          />
        )}
        {rows.map((t) => (
          <TokenRow
            key={t.key}
            token={t}
            selected={t.key === tokenKey}
            onPress={() => pick(t)}
          />
        ))}
        {/* Stays mounted so screen readers read out an empty search. */}
        <YStack role="status" aria-live="polite">
          {q && rows.length === 0 ? (
            <SizableText
              pl={LABEL_INSET}
              pr="$2"
              py="$3"
              color="$textSubdued"
              size="$bodyMd"
            >
              {intl.formatMessage({ id: ETranslations.global_no_results })}
            </SizableText>
          ) : null}
        </YStack>
      </ScrollView>
    </YStack>
  );
}

export function HistoryTokenFilter() {
  const intl = useIntl();
  const filter = useHistoryFilterConditions();
  const { tokens } = useHistoryFilterDerived();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  if (!filter) return null;
  const { tokenKey, tokenSymbol } = filter.conditions;
  const name = intl.formatMessage({ id: ETranslations.tokens__title });
  const label =
    tokens.find((t) => t.key === tokenKey)?.symbol ?? tokenSymbol ?? name;
  const selected = !!tokenKey;
  return (
    <ChipFrame
      selected={selected}
      name={name}
      buttonRef={buttonRef}
      testID="history-filter-token"
      onClear={() =>
        filter.setConditions({ tokenKey: undefined, tokenSymbol: undefined })
      }
    >
      <Popover
        title={name}
        open={open}
        onOpenChange={setOpen}
        placement="bottom-start"
        floatingPanelProps={{ width: 320 }}
        renderTrigger={
          <ChipButton
            name={name}
            label={label}
            selected={selected}
            open={open}
            buttonRef={buttonRef}
            testID="history-filter-token"
          />
        }
        renderContent={TokenMenu}
      />
    </ChipFrame>
  );
}

// ---- Period

export function HistoryPeriodFilter() {
  const intl = useIntl();
  const filter = useHistoryFilterConditions();
  const { limited } = useHistoryScope();
  const periods = useHistoryPeriods();
  const applyPeriod = useApplyHistoryPeriod();
  const label = useHistoryPeriodLabel();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const presets: IDateRangePreset[] = useMemo(
    () => periods.map((p) => ({ label: p.label, getRange: p.getRange })),
    [periods],
  );
  if (!filter) return null;
  const { range } = filter.conditions;
  // With no period picked, the picker shows the default one as selected.
  const shown = range ??
    periods.find((p) => p.isDefault)?.getRange() ?? { start: null, end: null };
  const selected = !!range?.start;
  const name = intl.formatMessage({ id: ETranslations.global_date });
  return (
    <ChipFrame
      selected={selected}
      name={name}
      buttonRef={buttonRef}
      testID="history-filter-period"
      onClear={() => filter.setConditions({ range: undefined })}
    >
      <DatePicker.Range
        value={shown}
        onChange={applyPeriod}
        maxDate={new Date()}
        minDate={limited ? limitedHistoryStart() : undefined}
        showPreviousMonth
        presets={presets}
        onOpenChange={setOpen}
        renderTrigger={() => (
          <ChipButton
            name={name}
            label={label}
            selected={selected}
            open={open}
            buttonRef={buttonRef}
            testID="history-filter-period"
          />
        )}
      />
    </ChipFrame>
  );
}

// ---- More: hide risk, hide small and export, which other layouts keep
// behind the tab bar's settings icon. An outlined circle as tall as the chips.

// The whole row toggles its switch. Clicks on the switch fall through to the
// row so they count once. On web the row is also the switch for keyboards and
// screen readers, since the drawn one ignores Space and Enter there.
function MenuSwitchRow({
  title,
  description,
  initialValue,
  disabled,
  testID,
  onChange,
}: {
  title: string;
  description: string;
  initialValue: boolean;
  disabled?: boolean;
  testID: string;
  onChange: (value: boolean) => void;
}) {
  const [value, setValue] = useState(initialValue);
  // Follows the setting when it changes elsewhere or arrives after the menu
  // opened, so a toggle never writes back a stale value.
  useEffect(() => {
    setValue(initialValue);
  }, [initialValue]);
  const toggle = (next: boolean) => {
    setValue(next);
    onChange(next);
  };
  const press = () => toggle(!value);
  const descriptionId = useId();
  return (
    <ListItem
      {...MENU_ROW}
      title={title}
      titleProps={{ size: '$bodyMdMedium' }}
      subtitle={description}
      // A switch's own content isn't read out on web; the description is
      // linked to it instead.
      subtitleProps={{ size: '$bodySm', id: descriptionId }}
      onPress={disabled ? undefined : press}
      {...(disabled ? null : pressableButtonProps(press))}
      {...(platformEnv.isRuntimeBrowser
        ? {
            role: 'switch' as const,
            'aria-checked': value,
            'aria-disabled': !!disabled,
            'aria-label': title,
            'aria-describedby': descriptionId,
          }
        : null)}
    >
      <Stack ref={platformEnv.isRuntimeBrowser ? inertBoxRef : undefined}>
        <Switch
          testID={testID}
          size={ESwitchSize.small}
          value={value}
          disabled={disabled}
          onChange={toggle}
          pointerEvents="none"
        />
      </Stack>
    </ListItem>
  );
}

function MoreMenu({ closePopover }: { closePopover: () => void }) {
  const intl = useIntl();
  const settings = useTxHistorySettings();
  // The export waits for the menu to close before it opens; a second press in
  // that gap would open it twice.
  const exportingRef = useRef(false);
  const exportHistory = () => {
    if (exportingRef.current) return;
    exportingRef.current = true;
    void settings.exportHistory(closePopover).finally(() => {
      exportingRef.current = false;
    });
  };
  return (
    <YStack p="$1">
      <MenuSwitchRow
        title={intl.formatMessage({
          id: ETranslations.wallet_history_settings_hide_risk_transaction_title,
        })}
        description={
          settings.filterScamHistorySupported
            ? intl.formatMessage({
                id: ETranslations.wallet_history_settings_hide_risk_transaction_desc,
              })
            : intl.formatMessage(
                {
                  id: ETranslations.wallet_history_settings_hide_risk_transaction_desc_unsupported,
                },
                { networkName: settings.networkName },
              )
        }
        initialValue={
          settings.filterScamHistorySupported
            ? settings.isFilterScamHistoryEnabled
            : false
        }
        disabled={!settings.filterScamHistorySupported}
        testID="history-filter-hide-risk"
        onChange={settings.onFilterScamHistoryChange}
      />
      <MenuSwitchRow
        title={intl.formatMessage({
          id: ETranslations.wallet_history_settings_hide_small_transaction_title,
        })}
        description={intl.formatMessage({
          id: ETranslations.wallet_history_settings_hide_small_transaction_desc,
        })}
        initialValue={settings.isFilterLowValueHistoryEnabled}
        testID="history-filter-hide-small"
        onChange={settings.onFilterLowValueHistoryChange}
      />
      <Divider mx="$2" my="$1" />
      <ListItem
        {...MENU_ROW}
        // The row only stops text selection for a plain-text title; this
        // one carries the Prime badge.
        userSelect="none"
        testID="history-filter-export"
        onPress={exportHistory}
        {...pressableButtonProps(exportHistory)}
        drillIn
      >
        <YStack flex={1}>
          <XStack alignItems="center" gap="$2">
            <SizableText size="$bodyMdMedium">
              {intl.formatMessage({
                id: ETranslations.global_export_transaction_history,
              })}
            </SizableText>
            {settings.isPrimeActive ? null : (
              <Badge badgeSize="sm" badgeType="default">
                <Badge.Text size="$bodySmMedium">
                  {intl.formatMessage({
                    id: ETranslations.prime_status_prime,
                  })}
                </Badge.Text>
              </Badge>
            )}
          </XStack>
          <SizableText size="$bodySm" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.export_transaction_history__desc,
            })}
          </SizableText>
        </YStack>
      </ListItem>
    </YStack>
  );
}

export function HistoryMoreMenu() {
  const intl = useIntl();
  const title = intl.formatMessage({ id: ETranslations.global_more });
  const [open, setOpen] = useState(false);
  return (
    <Popover
      title={title}
      open={open}
      onOpenChange={setOpen}
      placement="bottom-start"
      floatingPanelProps={{ width: 320 }}
      renderTrigger={
        <IconButton
          testID="history-filter-more"
          aria-label={title}
          variant="tertiary"
          size="small"
          icon="DotHorOutline"
          iconSize="$4.5"
          // Opens on Enter and Space like the dropdown chips beside it.
          hotKey
          aria-expanded={open}
          focusVisibleStyle={HISTORY_FILTER_FOCUS_RING}
          mx={0}
          my={0}
          p={0}
          w={CHIP_HEIGHT}
          h={CHIP_HEIGHT}
          borderColor="$borderSubdued"
          // Stays lit while its menu shows, like the chips.
          {...(open ? { bg: '$bgHover' } : null)}
        />
      }
      renderContent={MoreMenu}
    />
  );
}

// Clearing removes this button, so focus moves on first.
export function HistoryClearFilters({
  active,
  onCleared,
}: {
  active: boolean;
  onCleared: () => void;
}) {
  const intl = useIntl();
  const filter = useHistoryFilterConditions();
  if (!filter || !active) return null;
  return (
    <Button
      size="small"
      variant="tertiary"
      mx={0}
      my={0}
      focusVisibleStyle={HISTORY_FILTER_FOCUS_RING}
      testID="history-filter-clear-all"
      onPress={() => {
        onCleared();
        filter.clearConditions();
      }}
    >
      {intl.formatMessage({ id: ETranslations.global_clear })}
    </Button>
  );
}
