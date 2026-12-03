import { Mutex } from 'async-mutex';
import { isEqual, isPlainObject, pickBy } from 'lodash';

import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import {
  TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
  createTradingViewNativeLayouts,
} from '@onekeyhq/shared/types/tradingViewNative';
import type {
  ITradingViewNativeLayoutNamespace,
  ITradingViewNativeLayoutSummary,
  ITradingViewNativeLayouts,
  ITradingViewNativeLayoutsChanges,
  ITradingViewNativeLayoutsSettings,
} from '@onekeyhq/shared/types/tradingViewNative';

import { createMapStore } from '../dbs/simple/mapStore/createMapStore';
import { createTableStore } from '../dbs/simple/tableStore/createTableStore';
import {
  marketTradingViewChartSettingsPersistAtom,
  marketTradingViewIndicatorSettingsPersistAtom,
  marketTradingViewLayoutsAtom,
} from '../states/jotai/atoms/market';
import {
  perpsTradingViewChartSettingsPersistAtom,
  perpsTradingViewIndicatorSettingsPersistAtom,
  perpsTradingViewLayoutsAtom,
  perpsTradingViewMultiChartPersistAtom,
} from '../states/jotai/atoms/perps';
import {
  buildJotaiStorageKey,
  onekeyJotaiStorage,
} from '../states/jotai/jotaiStorage';

import ServiceBase from './ServiceBase';

import type { IAtomNameKeys } from '../states/jotai/atomNames';
import type { JotaiCrossAtom } from '../states/jotai/utils/JotaiCrossAtom';

type ILayoutRow = {
  /** `<namespace>:<layout id>` */
  key: string;
  namespace: ITradingViewNativeLayoutNamespace;
  id: string;
  name?: string;
  createdAt: number;
  updatedAt: number;
  openedAt?: number;
  /** A JSON array: table columns hold scalars. */
  symbols?: string;
  interval?: string;
};

type IStoredSettings = Partial<ITradingViewNativeLayoutsSettings>;

type ILayoutChange = NonNullable<
  ITradingViewNativeLayoutsChanges['layouts']
>[number];

// Layouts the user names and keeps grow as a list, one row each, so a save
// rewrites only its own layout. What a namespace keeps beside them is small.
const layoutTable = createTableStore<ILayoutRow>({
  tableName: 'trading_view_native_layouts',
  primaryKey: 'key',
  columns: {
    key: 'TEXT',
    namespace: 'TEXT',
    id: 'TEXT',
    name: 'TEXT',
    createdAt: 'INTEGER',
    updatedAt: 'INTEGER',
    openedAt: 'INTEGER',
    symbols: 'TEXT',
    interval: 'TEXT',
  },
});
const settingsStore = createMapStore<IStoredSettings>({
  namespace: 'trading-view-native-layouts',
});

// Web tabs and desktop windows run a background each; a save tells the
// others to read the list again. The same name locks their saves: each reads
// the stored rows and settings, merges and writes them back while the others
// wait, so none writes back a value another tab changed meanwhile.
const CHANGES_CHANNEL_NAME = 'onekey-trading-view-native-layouts';

function getLayoutsAtom(namespace: ITradingViewNativeLayoutNamespace) {
  return namespace === 'perps'
    ? perpsTradingViewLayoutsAtom
    : marketTradingViewLayoutsAtom;
}

type IChartStateAtom = JotaiCrossAtom<() => any>;

// The chart state an opened layout writes that each web tab holds in memory
// of its own. Intervals, pane heights and drawings are read from storage as
// the charts mount.
function getChartStateAtoms(
  namespace: ITradingViewNativeLayoutNamespace,
): IChartStateAtom[] {
  return namespace === 'perps'
    ? [
        perpsTradingViewChartSettingsPersistAtom,
        perpsTradingViewIndicatorSettingsPersistAtom,
        perpsTradingViewMultiChartPersistAtom,
      ]
    : [
        marketTradingViewChartSettingsPersistAtom,
        marketTradingViewIndicatorSettingsPersistAtom,
      ];
}

/** Reads an atom back from storage, as `jotaiInit` reads it at start. */
async function reloadPersistedAtom(crossAtom: IChartStateAtom) {
  const stored: unknown = await onekeyJotaiStorage.getItem(
    buildJotaiStorageKey(crossAtom.name as IAtomNameKeys),
    undefined,
  );
  if (stored === undefined || stored === null) return;
  const { initialValue } = (await crossAtom.ready()) as {
    initialValue?: unknown;
  };
  const next =
    isPlainObject(stored) && isPlainObject(initialValue)
      ? { ...(initialValue as object), ...(stored as object) }
      : stored;
  if (!isEqual(await crossAtom.get(), next)) await crossAtom.set(next);
}

function isLayoutNamespace(
  value: unknown,
): value is ITradingViewNativeLayoutNamespace {
  return value === 'market' || value === 'perps';
}

function toRow(
  namespace: ITradingViewNativeLayoutNamespace,
  { symbols, ...layout }: ITradingViewNativeLayoutSummary,
): ILayoutRow {
  return pickBy(
    {
      key: `${namespace}:${layout.id}`,
      namespace,
      id: layout.id,
      name: layout.name,
      createdAt: layout.createdAt,
      updatedAt: layout.updatedAt,
      openedAt: layout.openedAt,
      symbols: symbols?.length ? JSON.stringify(symbols) : undefined,
      interval: layout.interval,
    },
    (value) => value !== undefined,
  ) as ILayoutRow;
}

function toSummary({
  key: _key,
  namespace: _namespace,
  symbols,
  ...summary
}: ILayoutRow): ITradingViewNativeLayoutSummary {
  let parsed: unknown;
  try {
    parsed = symbols ? JSON.parse(symbols) : undefined;
  } catch {
    parsed = undefined;
  }
  // The chart normalizes the rest of the summary as it reads it.
  return Array.isArray(parsed)
    ? { ...summary, symbols: parsed.filter((s) => typeof s === 'string') }
    : summary;
}

/** The stored layout with the fields the page changed. */
function mergeLayout(
  stored: ITradingViewNativeLayoutSummary | undefined,
  { fields, layout }: ILayoutChange,
): ITradingViewNativeLayoutSummary {
  // A layout another page deleted meanwhile is stored again whole: a page
  // still has it open.
  if (!stored || !fields) return layout;
  const merged: Record<string, unknown> = { ...stored };
  for (const field of fields) {
    if (layout[field] === undefined) delete merged[field];
    else merged[field] = layout[field];
  }
  return merged as ITradingViewNativeLayoutSummary;
}

/**
 * Stores the chart layouts of TradingViewNative outside the shared Jotai
 * store: a table row per layout, and the open layout and autosave per
 * namespace in a map store. The namespace's atom holds them in memory, as
 * every chart reads them; it stays null until they are read.
 */
@backgroundClass()
class ServiceTradingViewNativeLayouts extends ServiceBase {
  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  private readonly mutex = new Mutex();

  private changesChannel: BroadcastChannel | undefined;

  // What this background last read or stored of each namespace's settings.
  // A stored value that differs was changed by another tab since; this
  // tab's own change on its way to storage is not.
  private readonly knownSettings = new Map<
    ITradingViewNativeLayoutNamespace,
    ITradingViewNativeLayoutsSettings
  >();

  private async readLayouts(
    namespace: ITradingViewNativeLayoutNamespace,
  ): Promise<ITradingViewNativeLayouts> {
    const [rows, settings] = await Promise.all([
      layoutTable.list(),
      settingsStore.get(namespace),
    ]);
    return {
      ...createTradingViewNativeLayouts(),
      ...settings,
      // In the order they were made, as the list adds them.
      layouts: rows
        .filter((row) => row.namespace === namespace)
        .map(toSummary)
        .toSorted((left, right) => left.createdAt - right.createdAt),
    };
  }

  /** Reads a namespace's layouts into its atom unless they are there. */
  @backgroundMethod()
  async loadLayouts(namespace: ITradingViewNativeLayoutNamespace) {
    await this.mutex.runExclusive(async () => {
      const atom = getLayoutsAtom(namespace);
      if (await atom.get()) return;
      let layouts = createTradingViewNativeLayouts();
      try {
        layouts = await this.readLayouts(namespace);
      } catch {
        // Charts wait for the list; an unreadable one opens the default.
      }
      this.knownSettings.set(namespace, {
        activeLayoutId: layouts.activeLayoutId,
        autoSave: layouts.autoSave,
      });
      await atom.set(layouts);
      this.getChangesChannel();
    });
  }

  /** Stores what a page changed of a namespace's layouts. */
  @backgroundMethod()
  async saveLayoutChanges(
    namespace: ITradingViewNativeLayoutNamespace,
    {
      deletedLayoutIds = [],
      layouts = [],
      settings,
    }: ITradingViewNativeLayoutsChanges,
  ) {
    // iOS/Android have no Web Locks and never save layouts.
    const locks = globalThis.navigator?.locks;
    const save = async () => {
      if (layouts.length) {
        const stored = new Map(
          (await layoutTable.list())
            .filter((row) => row.namespace === namespace)
            .map((row) => [row.id, toSummary(row)]),
        );
        await layoutTable.upsertMany(
          layouts.map((change) =>
            toRow(namespace, mergeLayout(stored.get(change.layout.id), change)),
          ),
        );
      }
      for (const id of deletedLayoutIds) {
        await layoutTable.deleteById(`${namespace}:${id}`);
      }
      if (settings) {
        await settingsStore.set(namespace, {
          ...(await settingsStore.get(namespace)),
          ...settings,
        });
        const known = this.knownSettings.get(namespace);
        if (known) this.knownSettings.set(namespace, { ...known, ...settings });
      }
    };
    await this.mutex.runExclusive(() =>
      locks ? locks.request(CHANGES_CHANNEL_NAME, save) : save(),
    );
    this.getChangesChannel()?.postMessage(namespace);
  }

  /** Hears other pages' saves once this page has read the layouts. */
  private getChangesChannel() {
    if (!this.changesChannel && typeof BroadcastChannel !== 'undefined') {
      this.changesChannel = new BroadcastChannel(CHANGES_CHANNEL_NAME);
      this.changesChannel.onmessage = ({ data }: MessageEvent<unknown>) => {
        if (isLayoutNamespace(data)) void this.refreshLayouts(data);
      };
    }
    return this.changesChannel;
  }

  /**
   * Takes what another tab saved. A layout it opened opens here too, as on
   * extension pages sharing one background: this tab reads back the chart
   * state the other tab wrote for it, and the charts remount on it keeping
   * their symbols. Otherwise the open layout stays this tab's, also if the
   * other tab deleted it.
   */
  private async refreshLayouts(namespace: ITradingViewNativeLayoutNamespace) {
    await this.mutex.runExclusive(async () => {
      const atom = getLayoutsAtom(namespace);
      const current = await atom.get();
      if (!current) return;
      let saved: ITradingViewNativeLayouts;
      try {
        saved = await this.readLayouts(namespace);
      } catch {
        return;
      }
      const known = this.knownSettings.get(namespace) ?? current;
      this.knownSettings.set(namespace, {
        activeLayoutId: saved.activeLayoutId,
        autoSave: saved.autoSave,
      });
      const autoSave =
        saved.autoSave === known.autoSave ? current.autoSave : saved.autoSave;
      const opened =
        saved.activeLayoutId !== known.activeLayoutId &&
        saved.activeLayoutId !== current.activeLayoutId &&
        (saved.activeLayoutId === TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID ||
          saved.layouts.some((layout) => layout.id === saved.activeLayoutId));
      if (opened) {
        for (const chartStateAtom of getChartStateAtoms(namespace)) {
          await reloadPersistedAtom(chartStateAtom);
        }
        await atom.set({
          activeLayoutId: saved.activeLayoutId,
          autoSave,
          layouts: saved.layouts,
          revision: current.revision + 1,
        });
        return;
      }
      const active = current.layouts.find(
        (layout) => layout.id === current.activeLayoutId,
      );
      await atom.set({
        ...current,
        autoSave,
        layouts:
          active && !saved.layouts.some((layout) => layout.id === active.id)
            ? [...saved.layouts, active]
            : saved.layouts,
      });
    });
  }
}

export default ServiceTradingViewNativeLayouts;
