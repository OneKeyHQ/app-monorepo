import { isEqual } from 'lodash';

import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import {
  TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
  createTradingViewNativeLayouts,
  getTradingViewNativeLayoutsRevision,
} from '@onekeyhq/shared/types/tradingViewNative';
import type {
  ITradingViewNativeLayoutSummary,
  ITradingViewNativeLayoutSummaryField,
  ITradingViewNativeLayouts,
  ITradingViewNativeLayoutsChanges,
  ITradingViewNativeLayoutsSettings,
} from '@onekeyhq/shared/types/tradingViewNative';

export const TRADING_VIEW_NATIVE_LAYOUT_NAME_MAX_LENGTH = 64;
export const TRADING_VIEW_NATIVE_RECENT_LAYOUT_LIMIT = 5;
// Enough for every chart of a four-panel split view.
const MAX_SUMMARY_SYMBOLS = 4;

export type ITradingViewNativeLayoutSort =
  | 'nameAsc'
  | 'nameDesc'
  | 'modifiedDesc'
  | 'modifiedAsc';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function toTimestamp(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

/** Trims a typed name to what the list keeps. */
export function normalizeTradingViewNativeLayoutName(name: string) {
  return name
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, TRADING_VIEW_NATIVE_LAYOUT_NAME_MAX_LENGTH);
}

function normalizeSummary(
  value: unknown,
): ITradingViewNativeLayoutSummary | undefined {
  if (!isRecord(value) || !isNonEmptyString(value.id)) return undefined;
  const name = isNonEmptyString(value.name)
    ? normalizeTradingViewNativeLayoutName(value.name)
    : undefined;
  const symbols = Array.isArray(value.symbols)
    ? value.symbols.filter(isNonEmptyString).slice(0, MAX_SUMMARY_SYMBOLS)
    : [];
  const openedAt = toTimestamp(value.openedAt);
  return {
    id: value.id,
    ...(name ? { name } : {}),
    createdAt: toTimestamp(value.createdAt),
    updatedAt: toTimestamp(value.updatedAt),
    ...(openedAt ? { openedAt } : {}),
    ...(symbols.length ? { symbols } : {}),
    ...(isNonEmptyString(value.interval) ? { interval: value.interval } : {}),
  };
}

/** Persisted lists are untrusted: older builds and other runtimes write them. */
export function normalizeTradingViewNativeLayouts(
  value: unknown,
): ITradingViewNativeLayouts {
  const fallback = createTradingViewNativeLayouts();
  if (!isRecord(value)) return fallback;
  const layouts: ITradingViewNativeLayoutSummary[] = [];
  const ids = new Set<string>();
  if (Array.isArray(value.layouts)) {
    for (const item of value.layouts) {
      const summary = normalizeSummary(item);
      if (summary && !ids.has(summary.id)) {
        ids.add(summary.id);
        layouts.push(summary);
      }
    }
  }
  return {
    activeLayoutId: isNonEmptyString(value.activeLayoutId)
      ? value.activeLayoutId
      : fallback.activeLayoutId,
    autoSave:
      typeof value.autoSave === 'boolean' ? value.autoSave : fallback.autoSave,
    layouts,
    revision: getTradingViewNativeLayoutsRevision(value),
  };
}

function createDefaultSummary(): ITradingViewNativeLayoutSummary {
  return {
    id: TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
    createdAt: 0,
    updatedAt: 0,
  };
}

/**
 * Every layout, the default one included before it has a summary of its own:
 * the chart state saved before layouts existed is a layout too.
 */
export function getTradingViewNativeLayoutList(
  state: ITradingViewNativeLayouts,
): ITradingViewNativeLayoutSummary[] {
  if (
    state.layouts.length &&
    (state.activeLayoutId !== TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID ||
      state.layouts.some(
        (layout) => layout.id === TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
      ))
  ) {
    return state.layouts;
  }
  return [createDefaultSummary(), ...state.layouts];
}

/**
 * The open layout. A list another page changed meanwhile, e.g. one that
 * deleted it, falls back to its first layout.
 */
export function getActiveTradingViewNativeLayout(
  state: ITradingViewNativeLayouts,
): ITradingViewNativeLayoutSummary {
  const list = getTradingViewNativeLayoutList(state);
  return list.find((layout) => layout.id === state.activeLayoutId) ?? list[0];
}

/** Symbols, interval and modified time, as the list and the menu describe a layout. */
export function getTradingViewNativeLayoutDescription(
  layout: ITradingViewNativeLayoutSummary,
  { withTime }: { withTime: boolean },
) {
  const parts = [
    [layout.symbols?.join(', '), layout.interval].filter(Boolean).join(', '),
  ];
  if (withTime && layout.updatedAt) {
    parts.push(
      formatDate(new Date(layout.updatedAt), {
        hideSeconds: true,
        hideTheYear: true,
      }),
    );
  }
  return parts.filter(Boolean).join(' · ');
}

// What a layout stores while it has the default name with a copy number, e.g.
// "Default (2)" in English: such a name is shown in the app language.
const DEFAULT_NAME_COPY_PATTERN = /^\{default\} \((\d+)\)$/;

function getDefaultNameCopy(index: string) {
  return `{default} (${index})`;
}

export function getTradingViewNativeLayoutName(
  layout: Pick<ITradingViewNativeLayoutSummary, 'name'>,
  defaultName: string,
) {
  const { name } = layout;
  if (name === undefined) return defaultName;
  const index = DEFAULT_NAME_COPY_PATTERN.exec(name)?.[1];
  return index ? `${defaultName} (${index})` : name;
}

/**
 * What a layout stores for a name given in a dialog. A default name is not
 * stored in the app language it was given in, so it follows the language: the
 * default layout stores no name for its default name, and any layout stores
 * the default name with a copy number, as a copy is suggested one, without
 * the word. Every other name is stored as typed.
 */
export function getTradingViewNativeLayoutStoredName({
  defaultName,
  id,
  name,
}: {
  defaultName: string;
  id: string;
  name: string;
}) {
  const stored = normalizeTradingViewNativeLayoutName(name);
  if (stored === defaultName) {
    return id === TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID ? undefined : stored;
  }
  const index = stored.startsWith(`${defaultName} `)
    ? /^\((\d+)\)$/.exec(stored.slice(defaultName.length + 1))?.[1]
    : undefined;
  return index ? getDefaultNameCopy(index) : stored;
}

// The default name in each app language, as builds before
// `getTradingViewNativeLayoutStoredName` stored it.
const LEGACY_STORED_DEFAULT_NAMES = new Set([
  'Default',
  'ডিফল্ট',
  'Standard',
  'Por defecto',
  'Défaut',
  'डिफ़ॉल्ट',
  'Bawaan',
  'Predefinito',
  'デフォルト',
  '기본',
  'Padrão',
  'По умолчанию',
  'ค่าเริ่มต้น',
  'За замовчуванням',
  'Mặc định',
  '默认',
  '默認',
  '預設',
]);
const LEGACY_STORED_NAME_PATTERN = /^(.+?)(?: \((\d+)\))?$/;

/**
 * Older builds stored default names as shown, in the app language of that
 * time, and showed them so in every language since: the default layout's
 * after a rename that kept it, and a copy's suggested "Default (2)". They are
 * stored again as `getTradingViewNativeLayoutStoredName` stores them. Two
 * copies numbered alike in two languages would show one name: the later one
 * takes the next free number.
 *
 * For lists those builds stored only: a name typed since is the user's, also
 * one that reads like another language's default name.
 */
export function migrateTradingViewNativeLayoutLegacyDefaultNames(
  state: ITradingViewNativeLayouts,
): ITradingViewNativeLayouts {
  const taken = new Set<string>();
  for (const { name } of state.layouts) {
    const index = name ? DEFAULT_NAME_COPY_PATTERN.exec(name)?.[1] : undefined;
    if (index) taken.add(index);
  }
  let migrated = false;
  const layouts = state.layouts.map((layout) => {
    const [, word, copy] =
      LEGACY_STORED_NAME_PATTERN.exec(layout.name ?? '') ?? [];
    if (!word || !LEGACY_STORED_DEFAULT_NAMES.has(word)) return layout;
    if (!copy) {
      // Another layout has the bare word only by typing it.
      if (layout.id !== TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID) return layout;
      migrated = true;
      return { ...layout, name: undefined };
    }
    let index = copy;
    for (let next = 2; taken.has(index); next += 1) index = String(next);
    taken.add(index);
    migrated = true;
    return { ...layout, name: getDefaultNameCopy(index) };
  });
  return migrated ? { ...state, layouts } : state;
}

export function isTradingViewNativeLayoutNameTaken({
  defaultName,
  exceptId,
  name,
  state,
}: {
  defaultName: string;
  exceptId?: string;
  name: string;
  state: ITradingViewNativeLayouts;
}) {
  // Compared as the name would be shown: the stored form of a default name
  // with a copy number, typed as it is, names the same layout as the name.
  const wanted = getTradingViewNativeLayoutName(
    { name: normalizeTradingViewNativeLayoutName(name) },
    defaultName,
  ).toLowerCase();
  return getTradingViewNativeLayoutList(state).some(
    (layout) =>
      layout.id !== exceptId &&
      getTradingViewNativeLayoutName(layout, defaultName).toLowerCase() ===
        wanted,
  );
}

/** A name for a copy of `name` that no layout has yet, e.g. "Swing (2)". */
export function getTradingViewNativeLayoutCopyName({
  defaultName,
  name,
  state,
}: {
  defaultName: string;
  name: string;
  state: ITradingViewNativeLayouts;
}) {
  const base = normalizeTradingViewNativeLayoutName(
    name.replace(/\s\(\d+\)$/, ''),
  );
  for (let index = 2; ; index += 1) {
    const suffix = ` (${index})`;
    const candidate = `${base.slice(
      0,
      TRADING_VIEW_NATIVE_LAYOUT_NAME_MAX_LENGTH - suffix.length,
    )}${suffix}`;
    if (
      !isTradingViewNativeLayoutNameTaken({
        defaultName,
        name: candidate,
        state,
      })
    ) {
      return candidate;
    }
  }
}

/** The list with the default layout's summary written out, so edits keep it. */
function withListedLayouts(
  state: ITradingViewNativeLayouts,
): ITradingViewNativeLayouts {
  const layouts = getTradingViewNativeLayoutList(state);
  return layouts === state.layouts ? state : { ...state, layouts };
}

export function addTradingViewNativeLayout(
  state: ITradingViewNativeLayouts,
  summary: ITradingViewNativeLayoutSummary,
): ITradingViewNativeLayouts {
  const listed = withListedLayouts(state);
  return {
    ...listed,
    layouts: [
      ...listed.layouts.filter((layout) => layout.id !== summary.id),
      summary,
    ],
  };
}

export function updateTradingViewNativeLayout(
  state: ITradingViewNativeLayouts,
  id: string,
  patch: Partial<Omit<ITradingViewNativeLayoutSummary, 'id'>>,
): ITradingViewNativeLayouts {
  const listed = withListedLayouts(state);
  if (!listed.layouts.some((layout) => layout.id === id)) return state;
  return {
    ...listed,
    layouts: listed.layouts.map((layout) =>
      layout.id === id ? { ...layout, ...patch } : layout,
    ),
  };
}

/** The open layout and the last one stay: there is always a layout open. */
export function canDeleteTradingViewNativeLayout(
  state: ITradingViewNativeLayouts,
  id: string,
) {
  const list = getTradingViewNativeLayoutList(state);
  return (
    list.length > 1 &&
    getActiveTradingViewNativeLayout(state).id !== id &&
    list.some((layout) => layout.id === id)
  );
}

export function deleteTradingViewNativeLayout(
  state: ITradingViewNativeLayouts,
  id: string,
): ITradingViewNativeLayouts {
  if (!canDeleteTradingViewNativeLayout(state, id)) return state;
  const listed = withListedLayouts(state);
  return {
    ...listed,
    layouts: listed.layouts.filter((layout) => layout.id !== id),
  };
}

/**
 * Opens a layout. The revision moves on, so charts of the namespace remount
 * on the state it brought, also on pages that did not open it.
 */
export function openTradingViewNativeLayout(
  state: ITradingViewNativeLayouts,
  id: string,
  now: number,
): ITradingViewNativeLayouts {
  const listed = withListedLayouts(state);
  if (!listed.layouts.some((layout) => layout.id === id)) return state;
  return {
    ...listed,
    activeLayoutId: id,
    revision: listed.revision + 1,
    layouts: listed.layouts.map((layout) =>
      layout.id === id ? { ...layout, openedAt: now } : layout,
    ),
  };
}

const SUMMARY_FIELDS: ITradingViewNativeLayoutSummaryField[] = [
  'name',
  'createdAt',
  'updatedAt',
  'openedAt',
  'symbols',
  'interval',
];

/**
 * What `next` changed of `previous`, to store: a layout with the fields it
 * changed, so a page with an older list, e.g. another web tab, does not write
 * back what other pages changed. Undefined when nothing changed.
 */
export function getTradingViewNativeLayoutsChanges(
  previous: ITradingViewNativeLayouts,
  next: ITradingViewNativeLayouts,
): ITradingViewNativeLayoutsChanges | undefined {
  const before = new Map(previous.layouts.map((layout) => [layout.id, layout]));
  const layouts: NonNullable<ITradingViewNativeLayoutsChanges['layouts']> = [];
  for (const layout of next.layouts) {
    const old = before.get(layout.id);
    const fields = SUMMARY_FIELDS.filter(
      (field) => !isEqual(old?.[field], layout[field]),
    );
    if (!old) layouts.push({ layout });
    else if (fields.length) layouts.push({ layout, fields });
  }
  const kept = new Set(next.layouts.map((layout) => layout.id));
  const deletedLayoutIds = previous.layouts
    .filter((layout) => !kept.has(layout.id))
    .map((layout) => layout.id);
  const settings: Partial<ITradingViewNativeLayoutsSettings> = {};
  if (next.activeLayoutId !== previous.activeLayoutId) {
    settings.activeLayoutId = next.activeLayoutId;
  }
  if (next.autoSave !== previous.autoSave) settings.autoSave = next.autoSave;
  if (
    !layouts.length &&
    !deletedLayoutIds.length &&
    !Object.keys(settings).length
  ) {
    return undefined;
  }
  return {
    ...(layouts.length ? { layouts } : {}),
    ...(deletedLayoutIds.length ? { deletedLayoutIds } : {}),
    ...(Object.keys(settings).length ? { settings } : {}),
  };
}

/** Layouts opened before, latest first, without the open one. */
export function getRecentTradingViewNativeLayouts(
  state: ITradingViewNativeLayouts,
  limit = TRADING_VIEW_NATIVE_RECENT_LAYOUT_LIMIT,
) {
  const activeId = getActiveTradingViewNativeLayout(state).id;
  return getTradingViewNativeLayoutList(state)
    .filter((layout) => layout.id !== activeId)
    .toSorted(
      (left, right) =>
        (right.openedAt ?? right.updatedAt) - (left.openedAt ?? left.updatedAt),
    )
    .slice(0, limit);
}

export function sortTradingViewNativeLayouts(
  layouts: readonly ITradingViewNativeLayoutSummary[],
  sort: ITradingViewNativeLayoutSort,
  getName: (layout: ITradingViewNativeLayoutSummary) => string,
  locale?: string,
) {
  const byName = (
    left: ITradingViewNativeLayoutSummary,
    right: ITradingViewNativeLayoutSummary,
  ) =>
    getName(left).localeCompare(getName(right), locale, {
      numeric: true,
      sensitivity: 'base',
    });
  return layouts.toSorted((left, right) => {
    switch (sort) {
      case 'nameAsc':
        return byName(left, right);
      case 'nameDesc':
        return byName(right, left);
      case 'modifiedAsc':
        return left.updatedAt - right.updatedAt || byName(left, right);
      default:
        return right.updatedAt - left.updatedAt || byName(left, right);
    }
  });
}

/** Matches the name or a symbol of each layout, ignoring case. */
export function filterTradingViewNativeLayouts(
  layouts: readonly ITradingViewNativeLayoutSummary[],
  query: string,
  getName: (layout: ITradingViewNativeLayoutSummary) => string,
) {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return [...layouts];
  return layouts.filter(
    (layout) =>
      getName(layout).toLowerCase().includes(wanted) ||
      layout.symbols?.some((symbol) => symbol.toLowerCase().includes(wanted)),
  );
}
