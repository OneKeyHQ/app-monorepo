import { BaseScene } from '../../../base/baseScene';
import { LogToLocal } from '../../../base/decorators';

// Local-only timing of the Market detail chart. Never add @LogToServer() here,
// and never log which token was opened.
export class MarketChartScene extends BaseScene {
  @LogToLocal({ level: 'info' })
  public detailChartShown(params: {
    chart: 'candles' | 'line';
    // From the JS handler of the tap on the token to the first frame with its
    // chart. A wait for a busy JS thread before that handler is not included.
    durationMs: number;
    // The first time this session that this chart of the token is drawn. One
    // drawn behind another page counts, because its data is kept.
    isFirstOpen: boolean;
    // Drawn from data kept from an earlier open, before this open's response.
    isKeptData: boolean;
    // The chart's first request was sent with the tap.
    isRequestedEarly: boolean;
  }) {
    return params;
  }
}
