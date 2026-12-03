import { Mutex } from 'async-mutex';
import { pickBy } from 'lodash';

import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { createTradingViewNativeLayouts } from '@onekeyhq/shared/types/tradingViewNative';
import type {
  ITradingViewNativeLayoutNamespace,
  ITradingViewNativeLayoutSummary,
  ITradingViewNativeLayouts,
  ITradingViewNativeLayoutsChanges,
  ITradingViewNativeLayoutsSettings,
} from '@onekeyhq/shared/types/tradingViewNative';

import { createMapStore } from '../dbs/simple/mapStore/createMapStore';
import { createTableStore } from '../dbs/simple/tableStore/createTableStore';
import { marketTradingViewLayoutsAtom } from '../states/jotai/atoms/market';
import { perpsTradingViewLayoutsAtom } from '../states/jotai/atoms/perps';

import ServiceBase from './ServiceBase';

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
// others to read the list again.
const CHANGES_CHANNEL_NAME = 'onekey-trading-view-native-layouts';

function getLayoutsAtom(namespace: ITradingViewNativeLayoutNamespace) {
  return namespace === 'perps'
    ? perpsTradingViewLayoutsAtom
    : marketTradingViewLayoutsAtom;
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
    await this.mutex.runExclusive(async () => {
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
      }
    });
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
   * Takes the list another page saved. The open layout, autosave and the
   * revision stay this page's; so does the open layout if the other page
   * deleted it.
   */
  private async refreshLayouts(namespace: ITradingViewNativeLayoutNamespace) {
    await this.mutex.runExclusive(async () => {
      const atom = getLayoutsAtom(namespace);
      const current = await atom.get();
      if (!current) return;
      let saved: ITradingViewNativeLayoutSummary[];
      try {
        saved = (await this.readLayouts(namespace)).layouts;
      } catch {
        return;
      }
      const active = current.layouts.find(
        (layout) => layout.id === current.activeLayoutId,
      );
      await atom.set({
        ...current,
        layouts:
          active && !saved.some((layout) => layout.id === active.id)
            ? [...saved, active]
            : saved,
      });
    });
  }
}

export default ServiceTradingViewNativeLayouts;
