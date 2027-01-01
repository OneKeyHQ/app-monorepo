import appGlobals from '../../appGlobals';
import { OneKeyLocalError } from '../../errors';
import platformEnv from '../../platformEnv';
import { getLoggerExtension } from '../extensions';
import { loggerConfig } from '../loggerConfig';
import { guardLogPayload } from '../privacyGuard';
import { loggerRuntime } from '../runtime/loggerRuntime';
import { stringifyFunc } from '../stringifyFunc';

import type { IMethodDecoratorMetadata } from '../types';

export type ILogEntry = {
  scopeName: string;
  sceneName: string;
  methodName: string;
  args: unknown[];
  metadataList: IMethodDecoratorMetadata[];
  durationInfo: {
    duration: string;
    totalDuration: number;
    lastDuration: number;
  };
  timestamp: () => string;
};

// ---------------------------------------------------------------------------
// Log handlers — one per log target type
// ---------------------------------------------------------------------------

function handleServerLog(
  entry: ILogEntry,
  waitForServer?: boolean,
): Promise<void> | undefined {
  const eventProps = (entry.args as Record<string, string>[]).reduce(
    (prev, current, index) => {
      if (!current) {
        return prev;
      }
      const value =
        typeof current === 'object' && !Array.isArray(current)
          ? current
          : { [index]: current };
      return { ...prev, ...value };
    },
    {} as Record<string, string>,
  );
  // UTM attribution is emitted as its own event to avoid reading mutable route state here.
  if (waitForServer) {
    if (!appGlobals?.$analytics) {
      return Promise.reject(new Error('Analytics is unavailable'));
    }
    return appGlobals.$analytics.trackEventAsync(entry.methodName, {
      ...eventProps,
    });
  }
  if (
    !appGlobals?.$analytics &&
    entry.metadataList.some((metadata) => metadata.enqueueImmediately)
  ) {
    throw new OneKeyLocalError('Analytics is unavailable');
  }
  appGlobals?.$analytics?.trackEvent(entry.methodName, {
    ...eventProps,
  });
  return undefined;
}

// ---------------------------------------------------------------------------
// Entry point — computes shared values once, dispatches per metadata
// ---------------------------------------------------------------------------

function processEntry(entry: ILogEntry) {
  const shouldLog = loggerConfig.shouldLog(entry.scopeName, entry.sceneName);

  // Lazy message: only computed when a local/console handler needs it.
  // stringifyFunc is expensive (stableStringify + depth check + error conversion).
  let _msg: string | undefined;
  let _safeArgs: unknown[] | undefined;
  const getSafeArgs = () => {
    _safeArgs ??= guardLogPayload(entry.args, {
      destination: 'local',
      event: entry.methodName,
      silent: true,
    });
    return _safeArgs;
  };
  const getMsg = () => {
    if (_msg !== undefined) return _msg;
    const prefix = `${entry.scopeName} => ${entry.sceneName} => ${entry.methodName} : `;
    const rawMsg = stringifyFunc(...getSafeArgs());
    _msg = `${prefix} ${rawMsg}`;
    if (process.env.NODE_ENV !== 'production' && platformEnv.isNative) {
      _msg = _msg.replace(/"/g, "'");
    }
    return _msg;
  };

  // Track whether any local/console handler ran, for a single colorful output
  let needsColorful = false;
  const pendingServerLogs: Promise<void>[] = [];

  const enabledMetadataList = entry.metadataList.filter(
    (metadata) => !metadata.devOnly || platformEnv.isDev,
  );
  for (const metadata of enabledMetadataList) {
    switch (metadata.type) {
      case 'local':
        // Dedup is handled per-platform in the transport layer:
        //   web/ext: consoleFunc in utils/index.ts
        //   desktop: file.format hook in apps/desktop/app/logger.ts
        //   native:  OneKeyLog.swift / OneKeyLog.kt
        if (!platformEnv.isWebEmbed && shouldLog) {
          const logger = getLoggerExtension('');
          logger[metadata.level || 'info'](getMsg());
          if (metadata.level === 'error' && platformEnv.isDev) {
            console.error(entry.timestamp(), getMsg());
          }
          needsColorful = true;
        }
        break;
      case 'server':
        {
          const pendingServerLog = handleServerLog(
            entry,
            metadata.waitForServer,
          );
          if (pendingServerLog) {
            pendingServerLogs.push(pendingServerLog);
          }
        }
        break;
      case 'console':
      default:
        if (shouldLog) {
          if (platformEnv.isNative) {
            console[metadata.level || 'info'](
              `${entry.timestamp()} ${getMsg()}`,
            );
          }
          needsColorful = true;
        }
        break;
    }
  }

  // Colorful log fires at most once per entry, not per metadata
  if (needsColorful && platformEnv.isDev && loggerConfig.colorfulLog) {
    const prefix = `${entry.scopeName} => ${entry.sceneName} => ${entry.methodName} : `;
    const shouldHighlight =
      entry.durationInfo.lastDuration >=
      parseInt(loggerConfig.highlightDurationGt, 10) / 1000;
    console.log(
      `%c${entry.timestamp()} ###${prefix}`,
      shouldHighlight ? 'color: red; font-weight: bold;' : '',
      ...getSafeArgs(),
    );
  }

  if (pendingServerLogs.length > 0) {
    return Promise.all(pendingServerLogs).then(() => undefined);
  }
  return undefined;
}

export const logFn = (entry: ILogEntry) => {
  if (process.env.NODE_ENV !== 'production') {
    // Reported here, where the stack still leads to the log call. The values
    // are masked where they leave: in processEntry and in Analytics.
    guardLogPayload(entry.args, {
      destination: entry.metadataList.some(({ type }) => type === 'server')
        ? 'server'
        : 'local',
      event: entry.methodName,
    });
  }
  if (entry.metadataList.some((metadata) => metadata.enqueueImmediately)) {
    // Process-level flags may be committed only after this handoff succeeds.
    // Do not defer it to a timer that a React runtime reload can discard.
    loggerRuntime.enqueueOrProcess(loggerConfig.isReady, entry, processEntry);
    return undefined;
  }
  const waitForServer = entry.metadataList.some(
    (metadata) => metadata.type === 'server' && metadata.waitForServer,
  );
  if (waitForServer) {
    return new Promise<void>((resolve, reject) => {
      setTimeout(() => {
        try {
          if (!loggerConfig.isReady) {
            reject(new Error('Logger is not ready'));
            return;
          }
          void Promise.resolve(processEntry(entry)).then(resolve, reject);
        } catch (error) {
          console.error('Logger error:', error);
          reject(error);
        }
      });
    });
  }

  // Single async deferral with error boundary.
  // If config is not ready yet, regular logs queue until init drains them.
  setTimeout(() => {
    try {
      loggerRuntime.enqueueOrProcess(loggerConfig.isReady, entry, processEntry);
    } catch (error) {
      console.error('Logger error:', error);
    }
  });
  return undefined;
};
