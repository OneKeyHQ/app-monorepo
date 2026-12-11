import { getWebEmbedLoggerScopeKeys } from '../logger.web-embed';

import type { ILoggerScopeKey } from '../loggerRegistry';

export function getLoggerDebugCatalogScopeKeys(): ILoggerScopeKey[] {
  return getWebEmbedLoggerScopeKeys();
}
