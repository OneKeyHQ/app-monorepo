import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactElement, ReactNode } from 'react';

import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  Badge,
  DatePicker,
  ESwitchSize,
  Haptics,
  Icon,
  Page,
  SizableText,
  Stack,
  Switch,
  XStack,
  YStack,
  useInGlassHeader,
} from '@onekeyhq/components';
import type { IDateRange } from '@onekeyhq/components';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { Token } from '@onekeyhq/kit/src/components/Token';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useAppRoute } from '@onekeyhq/kit/src/hooks/useAppRoute';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalAssetDetailRoutes } from '@onekeyhq/shared/src/routes/assetDetails';
import type { IModalAssetDetailsParamList } from '@onekeyhq/shared/src/routes/assetDetails';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';

import {
  HistoryFilterHandOverProvider,
  useHistoryFilterConditions,
  useHistoryFilterDerived,
} from './HistoryFilterContext';
import {
  HISTORY_FILTER_CATEGORIES,
  HISTORY_FILTER_FOCUS_RING,
  HISTORY_FILTER_ROW_FOCUS_RING,
  historyFilterCategoryLabel,
  inertBoxRef,
  pressableButtonProps,
} from './HistoryFilterControls';
import {
  defaultHistoryFilterConditions,
  isHistoryFilterActive,
} from './historyFilterUtils';
import {
  isHistoryPeriodSelected,
  limitedHistoryStart,
  useHistoryPeriods,
  useHistoryScope,
} from './useHistoryPeriods';
import { useTxHistorySettings } from './useTxHistorySettings';

import type { IHistoryFilterCategory, IHistoryFilterConditions } from './types';

// The filter page on small screens (wide web layouts use the filter row):
// type and date laid out as grids, the token picked on a page of its own,
// then the hide switches and export. Every change, the switches too, waits
// for Confirm; closing the page drops them.

// The presets after the default period, short enough for a grid.
const GRID_PERIOD_KEYS = new Set(['today', '7d', 'month', 'lastMonth']);

type IHideSwitches = { hideRisk: boolean; hideSmall: boolean };

// A label over its choices, closer to them than to the group above.
function FilterGroup({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <YStack gap="$2">
      <SizableText size="$bodyMdMedium" color="$textSubdued" px="$5">
        {label}
      </SizableText>
      {children}
    </YStack>
  );
}

// A picked cell is the segmented control's thumb with a ring, so the picks
// (the defaults among them) stay quieter than Confirm. Every cell carries the
// ring's width, so a pick never moves its label.
function GridCell({
  label,
  selected,
  onPress,
  testID,
}: {
  label: string;
  selected: boolean;
  onPress?: () => void;
  testID: string;
}) {
  // The date picker owns the Custom cell's press; a key press clicks it.
  const keyPress =
    onPress ??
    (() => {
      if (typeof document === 'undefined') return;
      document.querySelector<HTMLElement>(`[data-testid="${testID}"]`)?.click();
    });
  return (
    <Stack
      // Fills the row's height, so a wrapped label next to it doesn't leave
      // the row uneven.
      flex={1}
      minHeight={44}
      px="$2"
      py="$2"
      borderRadius="$3"
      alignItems="center"
      justifyContent="center"
      bg={selected ? '$bgSegmentThumb' : '$bgStrong'}
      borderWidth={1.5}
      borderColor={selected ? '$borderActive' : '$transparent'}
      hoverStyle={selected ? undefined : { bg: '$bgStrongHover' }}
      pressStyle={{ bg: selected ? '$bgActive' : '$bgStrongActive' }}
      focusVisibleStyle={HISTORY_FILTER_FOCUS_RING}
      cursor="default"
      userSelect="none"
      onPress={onPress}
      {...pressableButtonProps(keyPress)}
      role="radio"
      aria-checked={selected}
      testID={testID}
    >
      <SizableText size="$bodyMdMedium" textAlign="center" numberOfLines={2}>
        {label}
      </SizableText>
    </Stack>
  );
}

// Equal columns: three for short labels, two once a label runs long (other
// languages). Columns follow the fixed labels, not a picked custom range, so
// the grid never reflows on a pick.
function Grid({
  label,
  cells,
  labels,
}: {
  label: string;
  cells: ReactElement[];
  labels: string[];
}) {
  const columns = Math.max(...labels.map((l) => l.length)) > 6 ? 2 : 3;
  const rows: ReactElement[][] = [];
  for (let i = 0; i < cells.length; i += columns) {
    rows.push(cells.slice(i, i + columns));
  }
  return (
    <YStack px="$5" gap="$2" role="radiogroup" aria-label={label}>
      {rows.map((row, r) => (
        <XStack key={r} gap="$2">
          {/* A zero basis: on web the columns would otherwise size to their
              labels. */}
          {row.map((cell, c) => (
            <Stack key={c} flex={1} flexBasis={0} minWidth={0}>
              {cell}
            </Stack>
          ))}
          {Array.from({ length: columns - row.length }, (_, k) => (
            <Stack key={`pad-${k}`} flex={1} flexBasis={0} minWidth={0} />
          ))}
        </XStack>
      ))}
    </YStack>
  );
}

function rangeText(range: IDateRange) {
  const fmt = (d: Date | null) =>
    d ? formatDate(d, { hideTimeForever: true, hideTheYear: true }) : '';
  // No spaces around the dash: the range has to fit one grid cell.
  return `${fmt(range.start)}–${fmt(range.end ?? range.start)}`;
}

function SwitchRow({
  title,
  description,
  value,
  disabled,
  onChange,
  testID,
}: {
  title: string;
  description: string;
  value: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
  testID: string;
}) {
  const toggle = () => {
    Haptics.selection();
    onChange(!value);
  };
  const descriptionId = useId();
  return (
    // The whole row toggles: the small switch alone is under a fingertip.
    <XStack
      px="$5"
      py="$3"
      gap="$3"
      alignItems="center"
      cursor="default"
      userSelect="none"
      hoverStyle={disabled ? undefined : { bg: '$bgHover' }}
      pressStyle={disabled ? undefined : { bg: '$bgActive' }}
      focusVisibleStyle={HISTORY_FILTER_ROW_FOCUS_RING}
      onPress={disabled ? undefined : toggle}
      {...pressableButtonProps(disabled ? undefined : toggle)}
      // Native reads the description after the title and state.
      {...(platformEnv.isNative ? { accessibilityHint: description } : null)}
      role="switch"
      aria-checked={value}
      aria-disabled={!!disabled}
      aria-label={title}
      // A switch's own content isn't read out on web; the description is
      // linked to it instead.
      {...(platformEnv.isRuntimeBrowser
        ? { 'aria-describedby': descriptionId }
        : null)}
      testID={testID}
    >
      <YStack flex={1} gap="$0.5">
        <SizableText size="$bodyLg">{title}</SizableText>
        <SizableText id={descriptionId} size="$bodyMd" color="$textSubdued">
          {description}
        </SizableText>
      </YStack>
      <Stack
        ref={platformEnv.isRuntimeBrowser ? inertBoxRef : undefined}
        // The row is the switch; Android would also offer this one alone.
        {...(platformEnv.isNative
          ? { importantForAccessibility: 'no-hide-descendants' as const }
          : null)}
      >
        <Switch
          size={ESwitchSize.small}
          value={value}
          disabled={disabled}
          onChange={(next) => onChange(!!next)}
          pointerEvents="none"
          testID={`${testID}-switch`}
        />
      </Stack>
    </XStack>
  );
}

function RowDivider() {
  return <Stack ml="$5" h={StyleSheet.hairlineWidth} bg="$borderSubdued" />;
}

function SettingRows({
  switches,
  onSwitchesChange,
  onExport,
}: {
  switches: IHideSwitches;
  onSwitchesChange: (next: IHideSwitches) => void;
  onExport: () => void;
}) {
  const intl = useIntl();
  const { filterScamHistorySupported, networkName, isPrimeActive } =
    useTxHistorySettings();
  return (
    <YStack>
      <SwitchRow
        title={intl.formatMessage({
          id: ETranslations.wallet_history_settings_hide_risk_transaction_title,
        })}
        description={
          filterScamHistorySupported
            ? intl.formatMessage({
                id: ETranslations.wallet_history_settings_hide_risk_transaction_desc,
              })
            : intl.formatMessage(
                {
                  id: ETranslations.wallet_history_settings_hide_risk_transaction_desc_unsupported,
                },
                { networkName },
              )
        }
        value={filterScamHistorySupported ? switches.hideRisk : false}
        disabled={!filterScamHistorySupported}
        onChange={(hideRisk) => onSwitchesChange({ ...switches, hideRisk })}
        testID="history-filter-page-hide-risk"
      />
      <RowDivider />
      <SwitchRow
        title={intl.formatMessage({
          id: ETranslations.wallet_history_settings_hide_small_transaction_title,
        })}
        description={intl.formatMessage({
          id: ETranslations.wallet_history_settings_hide_small_transaction_desc,
        })}
        value={switches.hideSmall}
        onChange={(hideSmall) => onSwitchesChange({ ...switches, hideSmall })}
        testID="history-filter-page-hide-small"
      />
      <RowDivider />
      <XStack
        minHeight={52}
        pl="$5"
        // The chevron's glyph sits inside its box; this lines it up with the
        // switches' right edge.
        pr="$3"
        gap="$2"
        alignItems="center"
        cursor="default"
        userSelect="none"
        hoverStyle={{ bg: '$bgHover' }}
        pressStyle={{ bg: '$bgActive' }}
        focusVisibleStyle={HISTORY_FILTER_ROW_FOCUS_RING}
        onPress={onExport}
        {...pressableButtonProps(onExport)}
        role="button"
        testID="history-filter-page-export"
      >
        {/* Two lines: French or Spanish run past one beside the badge. */}
        <SizableText size="$bodyLg" flex={1} numberOfLines={2}>
          {intl.formatMessage({
            id: ETranslations.global_export_transaction_history,
          })}
        </SizableText>
        {isPrimeActive ? null : (
          <Badge badgeSize="sm" badgeType="default">
            <Badge.Text size="$bodySmMedium">
              {intl.formatMessage({ id: ETranslations.prime_status_prime })}
            </Badge.Text>
          </Badge>
        )}
        <Icon name="ChevronRightSmallOutline" size="$5" color="$iconSubdued" />
      </XStack>
    </YStack>
  );
}

// A text item in the page header; iOS 26 puts it in a glass capsule.
function HeaderResetButton({
  enabled,
  onPress,
}: {
  enabled: boolean;
  onPress: () => void;
}) {
  const intl = useIntl();
  // The iOS 26 glass capsule draws its own press feedback.
  const inGlassHeader = useInGlassHeader();
  const feedback = enabled && !inGlassHeader;
  const press = useCallback(() => {
    Haptics.selection();
    onPress();
  }, [onPress]);
  return (
    <Stack
      px="$1.5"
      // 44pt to touch: on native the 24pt line plus 10pt above and below.
      minHeight={platformEnv.isNative ? undefined : 44}
      justifyContent="center"
      hitSlop={10}
      borderRadius="$2"
      cursor="default"
      userSelect="none"
      hoverStyle={feedback ? { bg: '$bgHover' } : undefined}
      pressStyle={feedback ? { bg: '$bgActive' } : undefined}
      // The app's web CSS takes the outline off every role=button element.
      focusVisibleStyle={HISTORY_FILTER_FOCUS_RING}
      onPress={enabled ? press : undefined}
      {...pressableButtonProps(enabled ? press : undefined)}
      role="button"
      aria-disabled={!enabled}
      testID="history-filter-page-reset"
    >
      <SizableText
        size="$bodyLgMedium"
        color={enabled ? '$text' : '$textDisabled'}
      >
        {intl.formatMessage({ id: ETranslations.global_reset })}
      </SizableText>
    </Stack>
  );
}

function HistoryFilterContent({ owner }: { owner: string }) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const filter = useHistoryFilterConditions();
  // The home page went away under the page: nothing left to apply to.
  const ownerGone = !filter;
  useEffect(() => {
    if (ownerGone) navigation.pop();
  }, [ownerGone, navigation]);
  const { tokens } = useHistoryFilterDerived();
  const periods = useHistoryPeriods();
  const { limited } = useHistoryScope();
  const settings = useTxHistorySettings();
  const [draft, setDraft] = useState<IHistoryFilterConditions>(
    () => filter?.conditions ?? defaultHistoryFilterConditions,
  );
  const [switches, setSwitches] = useState<IHideSwitches>(() => ({
    hideRisk: settings.isFilterScamHistoryEnabled,
    hideSmall: settings.isFilterLowValueHistoryEnabled,
  }));

  const typeItems = useMemo(
    () =>
      HISTORY_FILTER_CATEGORIES.map((category) => ({
        key: category,
        label: historyFilterCategoryLabel(intl, category),
      })),
    [intl],
  );
  const gridPeriods = useMemo(
    () => [
      ...periods.filter((p) => p.isDefault),
      ...periods.filter((p) => !p.isDefault && GRID_PERIOD_KEYS.has(p.key)),
    ],
    [periods],
  );
  const defaultPeriod = periods.find((p) => p.isDefault);
  // The default period is the same as no period.
  const toRange = (next: IDateRange) => {
    const def = defaultPeriod?.getRange();
    const same =
      !!def &&
      def.start?.getTime() === next.start?.getTime() &&
      def.end?.getTime() === next.end?.getTime();
    return !next.start || same ? undefined : next;
  };
  const patch = (next: Partial<IHistoryFilterConditions>) =>
    setDraft((d) => ({ ...d, ...next }));

  const resetEnabled = isHistoryFilterActive(draft);
  // Reset clears the conditions only; the switches are standing settings.
  const reset = useCallback(() => setDraft(defaultHistoryFilterConditions), []);
  const renderReset = useCallback(
    () => <HeaderResetButton enabled={resetEnabled} onPress={reset} />,
    [reset, resetEnabled],
  );

  const draftTokenKey = draft.tokenKey;
  const draftTokenSymbol = draft.tokenSymbol;
  const openTokens = useCallback(() => {
    navigation.push(EModalAssetDetailRoutes.HistoryFilterTokens, {
      owner,
      selectedToken: draftTokenKey
        ? { key: draftTokenKey, symbol: draftTokenSymbol ?? '' }
        : undefined,
      onPick: (token?: { key: string; symbol: string }) =>
        setDraft((d) => ({
          ...d,
          tokenKey: token?.key,
          tokenSymbol: token?.symbol,
        })),
    });
  }, [draftTokenKey, draftTokenSymbol, navigation, owner]);
  const { exportHistory } = settings;
  // Export opens over this page, so coming back finds the unconfirmed changes
  // still here. A second press while it opens would open it twice.
  const exportingRef = useRef(false);
  const onExport = useCallback(() => {
    if (exportingRef.current) return;
    exportingRef.current = true;
    void exportHistory().finally(() => {
      exportingRef.current = false;
    });
  }, [exportHistory]);

  const pickedPeriod = gridPeriods.find((p) =>
    isHistoryPeriodSelected(p, draft.range),
  );
  const customPicked = !!draft.range?.start && !pickedPeriod;
  const customLabel = intl.formatMessage({ id: ETranslations.content__custom });
  const token = draft.tokenKey
    ? tokens.find((t) => t.key === draft.tokenKey)
    : undefined;
  const typeTitle = intl.formatMessage({
    id: ETranslations.dexmarket_details_history_type,
  });
  const tokensTitle = intl.formatMessage({ id: ETranslations.tokens__title });
  const dateTitle = intl.formatMessage({ id: ETranslations.global_date });
  const tokenLabel = draft.tokenKey
    ? (token?.symbol ?? draft.tokenSymbol ?? '')
    : intl.formatMessage({ id: ETranslations.global_all });
  const shownRange = draft.range ??
    defaultPeriod?.getRange() ?? { start: null, end: null };

  return (
    <Page scrollEnabled>
      <Page.Header
        title={intl.formatMessage({ id: ETranslations.global_filter })}
        headerRight={renderReset}
      />
      <Page.Body>
        <YStack pt="$3" pb="$3" gap="$6">
          <FilterGroup label={typeTitle}>
            <Grid
              label={typeTitle}
              labels={typeItems.map((item) => item.label)}
              cells={typeItems.map((item) => (
                <GridCell
                  key={item.key}
                  label={item.label}
                  selected={draft.category === item.key}
                  onPress={() => {
                    Haptics.selection();
                    patch({ category: item.key as IHistoryFilterCategory });
                  }}
                  testID={`history-filter-page-type-${item.key}`}
                />
              ))}
            />
          </FilterGroup>
          <FilterGroup label={tokensTitle}>
            <XStack
              mx="$5"
              minHeight={44}
              pl="$3"
              // The chevron's glyph sits inside its box; this evens out the
              // two ends.
              pr="$1.5"
              gap="$2"
              borderRadius="$3"
              alignItems="center"
              bg="$bgStrong"
              cursor="default"
              userSelect="none"
              hoverStyle={{ bg: '$bgStrongHover' }}
              pressStyle={{ bg: '$bgStrongActive' }}
              focusVisibleStyle={HISTORY_FILTER_FOCUS_RING}
              onPress={openTokens}
              {...pressableButtonProps(openTokens)}
              role="button"
              aria-label={`${tokensTitle}: ${tokenLabel}`}
              testID="history-filter-page-token"
            >
              {token ? (
                <Token
                  size="xs"
                  symbol={token.symbol}
                  tokenImageUri={token.icon}
                  networkImageUri={token.networkLogoURI}
                />
              ) : null}
              <SizableText size="$bodyMdMedium" flex={1} numberOfLines={1}>
                {tokenLabel}
              </SizableText>
              <Icon
                name="ChevronRightSmallOutline"
                size="$5"
                color="$iconSubdued"
              />
            </XStack>
          </FilterGroup>
          <FilterGroup label={dateTitle}>
            <Grid
              label={dateTitle}
              labels={[...gridPeriods.map((p) => p.label), customLabel]}
              cells={[
                ...gridPeriods.map((p) => (
                  <GridCell
                    key={p.key}
                    label={p.label}
                    selected={p === pickedPeriod}
                    onPress={() => {
                      Haptics.selection();
                      patch({ range: toRange(p.getRange()) });
                    }}
                    testID={`history-filter-page-date-${p.key}`}
                  />
                )),
                <DatePicker.Range
                  key="custom"
                  value={shownRange}
                  onChange={(next) => patch({ range: toRange(next) })}
                  maxDate={new Date()}
                  minDate={limited ? limitedHistoryStart() : undefined}
                  renderTrigger={() => (
                    <GridCell
                      label={
                        customPicked && draft.range
                          ? rangeText(draft.range)
                          : customLabel
                      }
                      selected={customPicked}
                      testID="history-filter-page-date-custom"
                    />
                  )}
                />,
              ]}
            />
          </FilterGroup>
          {/* Another kind of row: more space sets them apart, no band or
              rule. */}
          <YStack pt="$2">
            <SettingRows
              switches={switches}
              onSwitchesChange={setSwitches}
              onExport={onExport}
            />
          </YStack>
        </YStack>
      </Page.Body>
      <Page.Footer
        onConfirmText={intl.formatMessage({ id: ETranslations.global_confirm })}
        confirmButtonProps={{ testID: 'history-filter-page-confirm' }}
        onConfirm={(close) => {
          filter?.setConditions(draft);
          if (switches.hideRisk !== settings.isFilterScamHistoryEnabled) {
            settings.onFilterScamHistoryChange(switches.hideRisk);
          }
          if (switches.hideSmall !== settings.isFilterLowValueHistoryEnabled) {
            settings.onFilterLowValueHistoryChange(switches.hideSmall);
          }
          close();
        }}
      />
    </Page>
  );
}

// A modal page outside the home page: the filter comes handed over from the
// home page that opened it, the account from that page's scene.
export default function HistoryFilterPage() {
  const route = useAppRoute<
    IModalAssetDetailsParamList,
    EModalAssetDetailRoutes.HistoryFilter
  >();
  const { owner, sceneName } = route.params;
  return (
    <AccountSelectorProviderMirror
      config={{ sceneName, sceneUrl: '' }}
      enabledNum={[0]}
    >
      <HistoryFilterHandOverProvider owner={owner}>
        <HistoryFilterContent owner={owner} />
      </HistoryFilterHandOverProvider>
    </AccountSelectorProviderMirror>
  );
}
