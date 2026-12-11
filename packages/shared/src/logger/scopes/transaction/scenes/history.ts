import { BaseScene } from '../../../base/baseScene';
import { LogToLocal } from '../../../base/decorators';

// Local notes about the wallet History filter. Shapes only: no account ids,
// addresses, transaction hashes, cursors or search text.
export class HistoryScene extends BaseScene {
  @LogToLocal({ level: 'warn' })
  public filterQueryFailed(params: {
    networkId: string;
    // `refresh`: the same question was answered before; `more`: a retry or
    // the next batch, asked for with Load more.
    stage: 'initial' | 'refresh' | 'more';
    // The page that failed, counted from 1.
    page: number;
    // The error's class, never its message.
    error: string;
    // What the list shows instead.
    fallback: 'lastAnswer' | 'loadedPages';
  }) {
    return params;
  }

  @LogToLocal()
  public networkInfoFallback(params: { error: string }) {
    return params;
  }
}
