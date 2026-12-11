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

/** A tab stored a step of the namespace's layouts. */
type ITabSavedMessage = { namespace: ITradingViewNativeLayoutNamespace };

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

/** The layouts with a step a page made of them. */
function applyLayoutChanges(
  state: ITradingViewNativeLayouts,
  {
    deletedLayoutIds = [],
    layouts = [],
    settings,
  }: ITradingViewNativeLayoutsChanges,
): ITradingViewNativeLayouts {
  const byId = new Map(state.layouts.map((layout) => [layout.id, layout]));
  for (const change of layouts) {
    byId.set(change.layout.id, mergeLayout(byId.get(change.layout.id), change));
  }
  for (const id of deletedLayoutIds) byId.delete(id);
  return {
    ...state,
    ...settings,
    // In the order they were made, as the list adds them.
    layouts: [...byId.values()].toSorted(
      (left, right) => left.createdAt - right.createdAt,
    ),
  };
}

// When the open layout was opened: every open moves it, also one of the
// layout that is open, which writes its saved state back as well.
function getOpenedAt({
  activeLayoutId,
  layouts,
}: Pick<ITradingViewNativeLayouts, 'activeLayoutId' | 'layouts'>) {
  return layouts.find((layout) => layout.id === activeLayoutId)?.openedAt;
}

/**
 * Stores the chart layouts of TradingViewNative outside the shared Jotai
 * store: a table row per layout, and the open layout and autosave per
 * namespace in a map store. The namespace's atom holds them in memory, as
 * every chart reads them; it stays null until they are read. Web tabs and
 * desktop windows show the same layouts and share the namespace's chart
 * atoms with each other.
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

  // Steps this tab's pages made that are on their way to storage. Layouts
  // read from storage meanwhile, e.g. after another tab's save, get them
  // applied again, so the pages keep what they just did.
  private readonly pendingChanges = new Map<
    ITradingViewNativeLayoutNamespace,
    ITradingViewNativeLayoutsChanges[]
  >();

  private async readLayouts(
    namespace: ITradingViewNativeLayoutNamespace,
  ): Promise<ITradingViewNativeLayouts> {
    const [rows, settings] = await Promise.all([
      layoutTable.list(),
      settingsStore.get(namespace),
    ]);
    return applyLayoutChanges(
      { ...createTradingViewNativeLayouts(), ...settings },
      {
        layouts: rows
          .filter((row) => row.namespace === namespace)
          .map((row) => ({ layout: toSummary(row) })),
      },
    );
  }

  /**
   * Reads a namespace's layouts from storage into its atom and resolves with
   * what the atom holds then. Asked again, e.g. by a page before it reads the
   * chart state into a layout or writes a layout's back, it shows what other
   * tabs stored since, also when their word of it has not come yet.
   */
  @backgroundMethod()
  async loadLayouts(namespace: ITradingViewNativeLayoutNamespace) {
    return this.mutex.runExclusive(async () => {
      const atom = getLayoutsAtom(namespace);
      if (await atom.get()) {
        await this.showLayoutsFromStorage(namespace);
        return atom.get();
      }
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
        for (const crossAtom of chartStateAtoms) {
          await this.shareWithOtherTabs(crossAtom);
        }
      }
      return layouts;
    });
  }

  /**
   * Stores a step a page made of a namespace's layouts, which its atom shows
   * already. Every tab then shows what is stored: the fields of this step
   * merged with the ones other tabs stored meanwhile. Resolves with it, as a
   * step is stored in part when another tab's came first: a layout that tab
   * opened is not deleted.
   */
  @backgroundMethod()
  async saveLayoutChanges(
    namespace: ITradingViewNativeLayoutNamespace,
    asked: ITradingViewNativeLayoutsChanges,
  ): Promise<ITradingViewNativeLayouts> {
    // iOS/Android have no Web Locks and never save layouts.
    const locks = globalThis.navigator?.locks;
    const save = async () => {
      const before = await this.readLayouts(namespace);
      const changes: ITradingViewNativeLayoutsChanges = {
        ...asked,
        deletedLayoutIds: asked.deletedLayoutIds?.filter(
          (id) => id !== before.activeLayoutId,
        ),
      };
      const next = applyLayoutChanges(before, changes);
      const changed = new Set(changes.layouts?.map(({ layout }) => layout.id));
      if (changed.size) {
        await layoutTable.upsertMany(
          next.layouts
            .filter((layout) => changed.has(layout.id))
            .map((layout) => toRow(namespace, layout)),
        );
      }
      for (const id of changes.deletedLayoutIds ?? []) {
        await layoutTable.deleteById(`${namespace}:${id}`);
      }
      if (changes.settings) {
        await settingsStore.set(namespace, {
          activeLayoutId: next.activeLayoutId,
          autoSave: next.autoSave,
        });
      }
      return next;
    };
    const pending = this.pendingChanges.get(namespace) ?? [];
    this.pendingChanges.set(namespace, pending);
    pending.push(asked);
    const settle = () => {
      const index = pending.indexOf(asked);
      if (index >= 0) pending.splice(index, 1);
    };
    try {
      const stored = await this.mutex.runExclusive(async () => {
        const next = await (locks
          ? locks.request(TABS_CHANNEL_NAME, save)
          : save());
        settle();
        await this.showStoredLayouts(namespace, next);
        return next;
      });
      const message: ITabSavedMessage = { namespace };
      this.tabsChannel?.postMessage(message);
      return stored;
    } finally {
      settle();
    }
  }

  /**
   * Shows the stored layouts, with this tab's steps still on their way to
   * storage. A layout another tab opened opens here too, also the one that
   * is open here: its charts remount on the chart state that tab shared.
   */
  private async showStoredLayouts(
    namespace: ITradingViewNativeLayoutNamespace,
    stored: ITradingViewNativeLayouts,
  ) {
    const atom = getLayoutsAtom(namespace);
    const current = await atom.get();
    if (!current) return;
    const { activeLayoutId, autoSave, layouts } = (
      this.pendingChanges.get(namespace) ?? []
    ).reduce(applyLayoutChanges, stored);
    const opened =
      activeLayoutId !== current.activeLayoutId ||
      getOpenedAt({ activeLayoutId, layouts }) !== getOpenedAt(current);
    const shown: ITradingViewNativeLayouts = {
      activeLayoutId,
      autoSave,
      layouts,
      revision: current.revision + (opened ? 1 : 0),
    };
    if (!isEqual(current, shown)) await atom.set(shown);
  }

  // Runs inside the mutex.
  private async showLayoutsFromStorage(
    namespace: ITradingViewNativeLayoutNamespace,
  ) {
    try {
      await this.showStoredLayouts(
        namespace,
        await this.readLayouts(namespace),
      );
    } catch {
      // The layouts stay as they are until the next save.
    }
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
      }: MessageEvent<ITabStateMessage | ITabSavedMessage>) => {
        if ('namespace' in data) {
          void this.mutex.runExclusive(() =>
            this.showLayoutsFromStorage(data.namespace),
          );
        } else {
          void this.takeFromOtherTab(data);
        }
      };
    }
    return this.tabsChannel;
  }

  /**
   * Shares a chart atom with the other web tabs and desktop windows, as
   * extension pages share it: a change in one of them is taken by the others
   * at once, so they open, save and copy layouts on the same chart state.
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
