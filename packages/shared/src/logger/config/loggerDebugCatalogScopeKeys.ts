import { getLoggerScopeKeys } from '../loggerRegistry';

import type { ILoggerScopeKey } from '../loggerRegistry';

export function getLoggerDebugCatalogScopeKeys(): ILoggerScopeKey[] {
  return getLoggerScopeKeys();
}
