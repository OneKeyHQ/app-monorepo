import { Mutex } from 'async-mutex';
import { isEqual, isPlainObject, pickBy } from 'lodash';

import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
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

// Web tabs and desktop windows run a background each. Their chart state
// travels between them on this channel, and the same name locks their saves:
// each reads the stored rows and settings, merges and writes them back while
// the others wait, so none writes back a value another tab changed meanwhile.
const TABS_CHANNEL_NAME = 'onekey-trading-view-native-layouts';

function getLayoutsAtom(namespace: ITradingViewNativeLayoutNamespace) {
  return namespace === 'perps'
    ? perpsTradingViewLayoutsAtom
    : marketTradingViewLayoutsAtom;
}

type IChartStateAtom = JotaiCrossAtom<() => any>;

type ITabStateMessage = {
  name: string;
  value: unknown;
  // When and in which tab it changed: the latest change wins in every tab.
  at: number;
  from: string;
};

type ISharedAtom = Omit<ITabStateMessage, 'name'> & {
  crossAtom: IChartStateAtom;
};

// The chart state a layout saves that each web tab holds in memory of its
// own, as extension pages share it in one background. Intervals, pane heights
// and drawings are read from storage as the charts mount.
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
 * every chart reads them; it stays null until they are read. Web tabs and
 * desktop windows share it and the namespace's chart atoms with each other.
 */
@backgroundClass()
class ServiceTradingViewNativeLayouts extends ServiceBase {
  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  private readonly mutex = new Mutex();

  private tabsChannel: BroadcastChannel | undefined;

  private readonly tabId = generateUUID();

  private readonly sharedAtoms = new Map<string, ISharedAtom>();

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
      const tabsChannel = this.getTabsChannel();
      const chartStateAtoms = getChartStateAtoms(namespace);
      if (tabsChannel) {
        // Another tab may have changed them since this one started.
        for (const crossAtom of chartStateAtoms) {
          await reloadPersistedAtom(crossAtom);
        }
      }
      await atom.set(layouts);
      if (tabsChannel) {
        for (const crossAtom of [...chartStateAtoms, atom]) {
          await this.shareWithOtherTabs(crossAtom);
        }
      }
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
      }
    };
    await this.mutex.runExclusive(() =>
      locks ? locks.request(TABS_CHANNEL_NAME, save) : save(),
    );
  }

  // Extension pages share one background, which has no other tab to tell.
  private getTabsChannel() {
    if (
      !this.tabsChannel &&
      typeof BroadcastChannel !== 'undefined' &&
      !platformEnv.isExtensionBackground
    ) {
      this.tabsChannel = new BroadcastChannel(TABS_CHANNEL_NAME);
      this.tabsChannel.onmessage = ({
        data,
      }: MessageEvent<ITabStateMessage>) => {
        void this.takeFromOtherTab(data);
      };
    }
    return this.tabsChannel;
  }

  /**
   * Shares an atom with the other web tabs and desktop windows, as extension
   * pages share it: a change in one of them is taken by the others at once,
   * so they open, save and copy layouts on the same chart state.
   */
  private async shareWithOtherTabs(crossAtom: IChartStateAtom) {
    if (this.sharedAtoms.has(crossAtom.name)) return;
    const shared: ISharedAtom = {
      crossAtom,
      value: await crossAtom.get(),
      at: 0,
      from: '',
    };
    this.sharedAtoms.set(crossAtom.name, shared);
    crossAtom.sub(() => {
      void this.tellOtherTabs(shared);
    });
  }

  private async tellOtherTabs(shared: ISharedAtom) {
    const value: unknown = await shared.crossAtom.get();
    // Unchanged, or the value this tab just took from another one.
    if (isEqual(value, shared.value)) return;
    Object.assign(shared, { value, at: Date.now(), from: this.tabId });
    const message: ITabStateMessage = {
      name: shared.crossAtom.name,
      value,
      at: shared.at,
      from: shared.from,
    };
    this.tabsChannel?.postMessage(message);
  }

  private async takeFromOtherTab({ at, from, name, value }: ITabStateMessage) {
    const shared = this.sharedAtoms.get(name);
    // Two tabs changed it at once: both keep the later change.
    if (
      !shared ||
      at < shared.at ||
      (at === shared.at && from <= shared.from)
    ) {
      return;
    }
    Object.assign(shared, { value, at, from });
    if (!isEqual(await shared.crossAtom.get(), value)) {
      await shared.crossAtom.set(value);
    }
  }
}

export default ServiceTradingViewNativeLayouts;
