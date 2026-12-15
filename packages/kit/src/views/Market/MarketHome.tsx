import { TradingViewEmbedGlobalPreload } from '../../provider/TradingViewEmbedGlobalPreload';

import { MarketHomeV2, MarketTabLayoutHome } from './MarketHomeV2';

export default function MarketHome(props: any) {
  return (
    <>
      <TradingViewEmbedGlobalPreload />
      <MarketHomeV2 {...props} />
    </>
  );
}

export function MarketHomeInTabLayout() {
  return (
    <>
      <TradingViewEmbedGlobalPreload />
      <MarketTabLayoutHome />
    </>
  );
}
