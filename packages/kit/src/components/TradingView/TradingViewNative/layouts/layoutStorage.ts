import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';
import { TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID } from '@onekeyhq/shared/types/tradingViewNative';
import type { ITradingViewNativeLayoutNamespace } from '@onekeyhq/shared/types/tradingViewNative';

import {
  listChartLocalStorageKeys,
  observeChartLocalStorageWrites,
  readChartLocalStorage,
  removeChartLocalStorage,
  runChartLocalStorageStep,
  writeChartLocalStorage,
} from '../chartLocalStorage';
import { parseIndicatorPanePreferences } from '../indicatorPanes/model';
import {
  TRADING_VIEW_NATIVE_MULTI_CHART_MAIN_PANEL_ID,
  TRADING_VIEW_NATIVE_MULTI_CHART_PANEL_IDS,
} from '../multiChart/multiChartLayout';

import { normalizeTradingViewNativeLayoutSnapshot } from './layoutSnapshot';

import type { ITradingViewNativeLayoutSnapshot } from './layoutSnapshot';
import type { IIndicatorPanePreferences } from '../indicatorPanes/model';
import type { ITradingViewNativeStorageNamespace } from '../types';

// The chart's main runtime owns these keys, like the rest of chart local
// storage. Saved layouts have no bg writer.
const SNAPSHOT_KEY_PREFIX = 'trading-view-native-layout:v1:';
const DRAWING_BACKUP_KEY_PREFIX = 'trading-view-native-layout-drawings:v1:';
// Owned by the drawing document and the pane hook; mirrored here to find a
// layout's keys.
export const TRADING_VIEW_NATIVE_DRAWINGS_KEY_PREFIX =
  'trading-view-web-drawings:v1:';
const INDICATOR_PANES_KEY_PREFIX = 'trading-view-indicator-panes:v1:';
// Drawings of every layout but the default one sit under this scope.
const LAYOUT_DRAWING_SCOPE = 'layout:';
// Data provider keys begin with the source kind; see
// `getTradingViewNativeSourceKey`.
const MARKET_DRAWING_SOURCE_KINDS = [
  'asset:',
  'hyperliquid:',
  'market:',
  'stock:',
];

export const TRADING_VIEW_NATIVE_LAYOUT_DEFAULT_NAMES_MIGRATION_VERSION = 1;
// Set once a namespace's list had its legacy default names migrated.
const LEGACY_DEFAULT_NAMES_MIGRATED_KEY_PREFIX = `trading-view-native-layout-default-names:v${TRADING_VIEW_NATIVE_LAYOUT_DEFAULT_NAMES_MIGRATION_VERSION}:`;

export async function isTradingViewNativeLayoutLegacyDefaultNamesMigrated(
  namespace: ITradingViewNativeLayoutNamespace,
) {
  return Boolean(
    await readChartLocalStorage(
      `${LEGACY_DEFAULT_NAMES_MIGRATED_KEY_PREFIX}${namespace}`,
    ),
  );
}

export function markTradingViewNativeLayoutLegacyDefaultNamesMigrated(
  namespace: ITradingViewNativeLayoutNamespace,
) {
  return writeChartLocalStorage(
    `${LEGACY_DEFAULT_NAMES_MIGRATED_KEY_PREFIX}${namespace}`,
    '1',
    { silent: true },
  );
}

export function getTradingViewNativeLayoutNamespace(
  storageNamespace: ITradingViewNativeStorageNamespace | undefined,
): ITradingViewNativeLayoutNamespace | undefined {
  if (storageNamespace === 'swap') return undefined;
  return storageNamespace ?? 'market';
}

function getSnapshotKey(
  namespace: ITradingViewNativeLayoutNamespace,
  id: string,
) {
  return `${SNAPSHOT_KEY_PREFIX}${namespace}:${id}`;
}

export async function readTradingViewNativeLayoutSnapshot(
  namespace: ITradingViewNativeLayoutNamespace,
  id: string,
): Promise<ITradingViewNativeLayoutSnapshot | undefined> {
  try {
    const saved = await readChartLocalStorage(getSnapshotKey(namespace, id));
    return saved
      ? normalizeTradingViewNativeLayoutSnapshot(JSON.parse(saved))
      : undefined;
  } catch {
    return undefined;
  }
}

export function writeTradingViewNativeLayoutSnapshot(
  namespace: ITradingViewNativeLayoutNamespace,
  id: string,
  snapshot: ITradingViewNativeLayoutSnapshot,
) {
  return writeChartLocalStorage(
    getSnapshotKey(namespace, id),
    JSON.stringify(snapshot),
    { silent: true },
  );
}

/**
 * Drawings were first saved while the data provider key folded the case of a
 * whole `0x` token address, Move names included. They keep that key.
 */
function getDrawingSourceKey(dataProviderKey: string) {
  return dataProviderKey.replace(
    /^(market:[^:]*:)(0x(?:[^:]|::)*)/,
    (_key, scope: string, tokenAddress: string) =>
      `${scope}${tokenAddress.toLowerCase()}`,
  );
}

/**
 * The key a token's drawings are saved under. The default layout keeps the
 * keys drawings had before layouts existed; Swap charts keep no layouts.
 */
export function getTradingViewNativeLayoutDrawingKey({
  dataProviderKey,
  layoutId,
  storageNamespace,
}: {
  dataProviderKey: string;
  layoutId?: string;
  storageNamespace?: ITradingViewNativeStorageNamespace;
}) {
  const namespace = getTradingViewNativeLayoutNamespace(storageNamespace);
  const sourceKey = getDrawingSourceKey(dataProviderKey);
  if (
    namespace &&
    layoutId &&
    layoutId !== TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID
  ) {
    return `${LAYOUT_DRAWING_SCOPE}${namespace}:${layoutId}:${sourceKey}`;
  }
  return storageNamespace === 'perps' ? `perps:${sourceKey}` : sourceKey;
}

/** The layout a stored drawings key belongs to, if any. */
function getDrawingKeyOwner(
  key: string,
):
  | { namespace: ITradingViewNativeLayoutNamespace; layoutId: string }
  | undefined {
  if (!key.startsWith(TRADING_VIEW_NATIVE_DRAWINGS_KEY_PREFIX))
    return undefined;
  const scope = key.slice(TRADING_VIEW_NATIVE_DRAWINGS_KEY_PREFIX.length);
  if (scope.startsWith(LAYOUT_DRAWING_SCOPE)) {
    const [namespace, layoutId] = scope
      .slice(LAYOUT_DRAWING_SCOPE.length)
      .split(':');
    return (namespace === 'market' || namespace === 'perps') && layoutId
      ? { namespace, layoutId }
      : undefined;
  }
  if (scope.startsWith('perps:')) {
    return {
      namespace: 'perps',
      layoutId: TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
    };
  }
  return MARKET_DRAWING_SOURCE_KINDS.some((kind) => scope.startsWith(kind))
    ? { namespace: 'market', layoutId: TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID }
    : undefined;
}

export function isTradingViewNativeLayoutDrawingKey(
  key: string,
  namespace: ITradingViewNativeLayoutNamespace,
  layoutId: string,
) {
  const owner = getDrawingKeyOwner(key);
  return owner?.namespace === namespace && owner.layoutId === layoutId;
}

/** Every token a layout has drawings for, by stored key. */
async function listLayoutDrawings(
  namespace: ITradingViewNativeLayoutNamespace,
  layoutId: string,
) {
  const isDefault = layoutId === TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID;
  const scope = isDefault
    ? getTradingViewNativeLayoutDrawingKey({
        dataProviderKey: '',
        storageNamespace: namespace,
      })
    : getTradingViewNativeLayoutDrawingKey({
        dataProviderKey: '',
        layoutId,
        storageNamespace: namespace,
      });
  const prefix = `${TRADING_VIEW_NATIVE_DRAWINGS_KEY_PREFIX}${scope}`;
  const keys = await listChartLocalStorageKeys(prefix);
  return keys
    .filter((key) =>
      isTradingViewNativeLayoutDrawingKey(key, namespace, layoutId),
    )
    .map((key) => ({ key, dataProviderKey: key.slice(prefix.length) }));
}

/** Gives a new layout the drawings of the one it copies. */
export async function copyTradingViewNativeLayoutDrawings({
  fromLayoutId,
  namespace,
  toLayoutId,
}: {
  fromLayoutId: string;
  namespace: ITradingViewNativeLayoutNamespace;
  toLayoutId: string;
}) {
  const drawings = await listLayoutDrawings(namespace, fromLayoutId);
  await Promise.all(
    drawings.map(async ({ dataProviderKey, key }) => {
      const saved = await readChartLocalStorage(key);
      if (saved === null) return;
      await writeChartLocalStorage(
        `${TRADING_VIEW_NATIVE_DRAWINGS_KEY_PREFIX}${getTradingViewNativeLayoutDrawingKey(
          {
            dataProviderKey,
            layoutId: toLayoutId,
            storageNamespace: namespace,
          },
        )}`,
        saved,
        { silent: true },
      );
    }),
  );
}

function getDrawingBackupKey(
  namespace: ITradingViewNativeLayoutNamespace,
  layoutId: string,
) {
  return `${DRAWING_BACKUP_KEY_PREFIX}${namespace}:${layoutId}`;
}

/** What each drawings key held when the layout was last saved; null if empty. */
type IDrawingBackup = Record<string, string | null>;

// Changes of a backup still on their way on this runtime.
const backupQueues = new Map<string, Promise<void>>();

// A backup is read, changed and written back one change at a time, so none
// writes back entries another one changed meanwhile: in a queue on this
// runtime, and under a Web Lock per backup among the web tabs, desktop windows
// and extension pages, which each run this module on the storage they share.
// It is not the layout flows' turn lock: a turn changes the backup itself as
// it saves or drops the changes, and puts drawings back behind the writes
// that record here, so each would wait for the other. Without Web Locks only
// this runtime's changes take turns. `change` never waits for the write queue
// of a drawings key: edits and drops hold theirs as they come here.
function changeDrawingBackup<T>(
  backupKey: string,
  change: () => Promise<T>,
): Promise<T> {
  const locks = globalThis.navigator?.locks;
  const run = (backupQueues.get(backupKey) ?? Promise.resolve()).then(() =>
    locks ? locks.request(`onekey-${backupKey}`, change) : change(),
  );
  const settled = run.then(
    () => undefined,
    () => undefined,
  );
  backupQueues.set(backupKey, settled);
  void settled.then(() => {
    if (backupQueues.get(backupKey) === settled) backupQueues.delete(backupKey);
  });
  return run;
}

type IDrawingBackupStage =
  | 'backup_parse'
  | 'check_backup_read'
  | 'discard_backup_read'
  | 'discard_backup_cleanup'
  | 'edit_backup_lock'
  | 'edit_backup_read'
  | 'edit_backup_write';

// The stage and the kind of error only: an error's text can quote the key it
// failed on.
function logDrawingBackupFailure(
  stage: IDrawingBackupStage,
  error: unknown,
  operation?: 'remove' | 'rewrite',
) {
  const { name, className, code } = toPlainErrorObject(error);
  defaultLogger.app.error.log(
    `Chart layout ${stage} failed: ${stringUtils.stableStringify({
      operation,
      name,
      className,
      code,
    })}`,
  );
}

// Storage that stays broken fails every edit and every check for changes
// again, so a page logs these stages once each.
const loggedDrawingBackupStages = new Set<IDrawingBackupStage>();

function logDrawingBackupFailureOnce(
  stage: IDrawingBackupStage,
  error: unknown,
) {
  if (loggedDrawingBackupStages.has(stage)) return;
  loggedDrawingBackupStages.add(stage);
  logDrawingBackupFailure(stage, error);
}

// Rejects when storage cannot read the backup, which is not an empty one.
async function readDrawingBackup(
  namespace: ITradingViewNativeLayoutNamespace,
  layoutId: string,
): Promise<IDrawingBackup> {
  const saved = await readChartLocalStorage(
    getDrawingBackupKey(namespace, layoutId),
  );
  try {
    const parsed: unknown = saved ? JSON.parse(saved) : undefined;
    const backup: IDrawingBackup = {};
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [key, value] of Object.entries(parsed)) {
        if (
          isTradingViewNativeLayoutDrawingKey(key, namespace, layoutId) &&
          (typeof value === 'string' || value === null)
        ) {
          backup[key] = value;
        }
      }
    }
    return backup;
  } catch (error) {
    // Broken content stays broken: as a failure it would hold the user in the
    // layout, so it counts as empty.
    logDrawingBackupFailureOnce('backup_parse', error);
    return {};
  }
}

/** The layout has drawing edits that are not saved yet. */
export async function hasTradingViewNativeLayoutDrawingChanges(
  namespace: ITradingViewNativeLayoutNamespace,
  layoutId: string,
) {
  try {
    return Object.keys(await readDrawingBackup(namespace, layoutId)).length > 0;
  } catch (error) {
    logDrawingBackupFailureOnce('check_backup_read', error);
    return false;
  }
}

/** Saving the layout keeps its drawings as they are. */
export function clearTradingViewNativeLayoutDrawingChanges(
  namespace: ITradingViewNativeLayoutNamespace,
  layoutId: string,
) {
  const backupKey = getDrawingBackupKey(namespace, layoutId);
  return changeDrawingBackup(backupKey, () =>
    removeChartLocalStorage(backupKey, { silent: true }),
  );
}

/** Puts back the drawings the layout had when it was last saved. */
export async function discardTradingViewNativeLayoutDrawingChanges(
  namespace: ITradingViewNativeLayoutNamespace,
  layoutId: string,
) {
  const backupKey = getDrawingBackupKey(namespace, layoutId);
  // Without the backup nothing can be put back: the drop fails, as it does
  // when storage turns the drawings down, and can be tried again.
  const readBackup = () =>
    readDrawingBackup(namespace, layoutId).catch((error: unknown) => {
      logDrawingBackupFailureOnce('discard_backup_read', error);
      throw error;
    });
  const backup = await readBackup();
  await Promise.all(
    Object.keys(backup).map((key) =>
      // One step of the drawings' own queue and one change of the backup: an
      // edit of them, on this page or another, comes before it and is dropped
      // with the rest, or after it and keeps the drawings as put back. Each
      // entry leaves the backup by itself, so one another tab adds meanwhile
      // stays.
      runChartLocalStorageStep(key, (store) =>
        changeDrawingBackup(backupKey, async () => {
          const current = await readBackup();
          // Saved or dropped meanwhile: the drawings are the saved ones.
          if (!(key in current)) return;
          // First: when storage turns the drawings down, e.g. on a full
          // disk, their entry stays for another try.
          await store(current[key]);
          const kept = Object.entries(current).filter(
            ([keptKey]) => keptKey !== key,
          );
          try {
            await (kept.length
              ? writeChartLocalStorage(
                  backupKey,
                  JSON.stringify(Object.fromEntries(kept)),
                  { silent: true },
                )
              : removeChartLocalStorage(backupKey, { silent: true }));
          } catch (error) {
            // The drawings are back, so the drop is done. An entry storage
            // would not let go only keeps the layout marked as changed until
            // the next drop or save; the log tells that from a new edit.
            logDrawingBackupFailure(
              'discard_backup_cleanup',
              error,
              kept.length ? 'rewrite' : 'remove',
            );
          }
        }),
      ),
    ),
  );
}

interface ILayoutPolicy {
  activeLayoutId: string;
  autoSave: boolean;
}

// The open layout of each namespace as the charts on this runtime last saw it.
const layoutPolicies = new Map<
  ITradingViewNativeLayoutNamespace,
  ILayoutPolicy
>();
let stopObservingDrawings: (() => void) | undefined;

function recordDrawingBackup(
  key: string,
  previous: () => Promise<string | null>,
  write: () => Promise<void>,
) {
  const owner = getDrawingKeyOwner(key);
  if (!owner) return;
  const policy = layoutPolicies.get(owner.namespace);
  if (!policy || policy.autoSave || policy.activeLayoutId !== owner.layoutId) {
    return;
  }
  const backupKey = getDrawingBackupKey(owner.namespace, owner.layoutId);
  // Where keeping the backup is; unset once it is kept.
  let stage: IDrawingBackupStage | undefined = 'edit_backup_lock';
  // Two tokens' drawings can change at once: each change adds its own entry.
  return changeDrawingBackup(backupKey, async () => {
    // A failed read ends it here: written back as if empty, the backup would
    // lose the entries of the other tokens.
    stage = 'edit_backup_read';
    const backup = await readDrawingBackup(owner.namespace, owner.layoutId);
    stage = 'edit_backup_write';
    if (!(key in backup)) {
      backup[key] = await previous();
      await writeChartLocalStorage(backupKey, JSON.stringify(backup), {
        silent: true,
      });
    }
    stage = undefined;
    // Under the same lock, so a drop or save in another tab never takes the
    // entry of an edit whose drawings are still on their way.
    await write();
  }).catch((error: unknown) => {
    // The drawings are stored all the same. When storage turns them down, that
    // is no failure of the backup: the write reports it to the chart.
    if (stage) logDrawingBackupFailureOnce(stage, error);
  });
}

/**
 * Tells the drawing writes which layout is open and whether it saves as it
 * changes. While it does not, the first edit of each token's drawings keeps
 * what they were, so leaving the layout without saving can put them back.
 */
export function setTradingViewNativeLayoutPolicy(
  namespace: ITradingViewNativeLayoutNamespace,
  policy: ILayoutPolicy,
) {
  layoutPolicies.set(namespace, policy);
  stopObservingDrawings ??= observeChartLocalStorageWrites({
    beforeWrite: recordDrawingBackup,
  });
}

/** Removes a deleted layout's state, drawings included. */
export async function deleteTradingViewNativeLayoutStorage(
  namespace: ITradingViewNativeLayoutNamespace,
  layoutId: string,
) {
  const drawings = await listLayoutDrawings(namespace, layoutId);
  await Promise.all([
    removeChartLocalStorage(getSnapshotKey(namespace, layoutId), {
      silent: true,
    }),
    clearTradingViewNativeLayoutDrawingChanges(namespace, layoutId),
    ...drawings.map(({ key }) =>
      removeChartLocalStorage(key, { silent: true }),
    ),
  ]);
}

// The pane scopes `TradingViewNativeContainer` saves under: the namespace for
// a chart of its own or the first split-view panel, plus one per extra panel.
function getIndicatorPaneScopes(namespace: ITradingViewNativeLayoutNamespace) {
  return [
    namespace,
    ...TRADING_VIEW_NATIVE_MULTI_CHART_PANEL_IDS.filter(
      (id) => id !== TRADING_VIEW_NATIVE_MULTI_CHART_MAIN_PANEL_ID,
    ).map((id) => `${namespace}:panel:${id}`),
  ];
}

export function isTradingViewNativeLayoutIndicatorPaneKey(
  key: string,
  namespace: ITradingViewNativeLayoutNamespace,
) {
  return getIndicatorPaneScopes(namespace).some(
    (scope) => key === `${INDICATOR_PANES_KEY_PREFIX}${scope}`,
  );
}

export async function readTradingViewNativeLayoutIndicatorPanes(
  namespace: ITradingViewNativeLayoutNamespace,
) {
  const panes: Record<string, IIndicatorPanePreferences> = {};
  await Promise.all(
    getIndicatorPaneScopes(namespace).map(async (scope) => {
      try {
        const saved = await readChartLocalStorage(
          `${INDICATOR_PANES_KEY_PREFIX}${scope}`,
        );
        if (saved) panes[scope] = parseIndicatorPanePreferences(saved);
      } catch {
        // Unreadable pane heights save as the defaults.
      }
    }),
  );
  return panes;
}

/** A scope the layout keeps no heights for goes back to the default heights. */
export async function writeTradingViewNativeLayoutIndicatorPanes(
  namespace: ITradingViewNativeLayoutNamespace,
  panes: Record<string, IIndicatorPanePreferences>,
) {
  await Promise.all(
    getIndicatorPaneScopes(namespace).map((scope) => {
      const key = `${INDICATOR_PANES_KEY_PREFIX}${scope}`;
      const saved = panes[scope];
      return saved
        ? writeChartLocalStorage(key, JSON.stringify(saved), { silent: true })
        : removeChartLocalStorage(key, { silent: true });
    }),
  );
}
