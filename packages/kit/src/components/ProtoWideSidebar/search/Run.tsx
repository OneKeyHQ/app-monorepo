// PROTO(search) — opens a result with the app's own row, so what a press does is exactly today's: the row is rendered out
// of sight and pressed.
import { useEffect, useRef } from 'react';

import { EUniversalSearchType } from '@onekeyhq/shared/types/search';
import type {
  EUniversalSearchSource,
  IUniversalSearchResultItem,
} from '@onekeyhq/shared/types/search';

import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector';
import { UniversalSearchAccountAssetItem } from '../../../views/UniversalSearch/components/SearchResultItems/UniversalSearchAccountAssetItem';
import { UniversalSearchAddressItem } from '../../../views/UniversalSearch/components/SearchResultItems/UniversalSearchAddressItem';
import { UniversalSearchCustomerSupportItem } from '../../../views/UniversalSearch/components/SearchResultItems/UniversalSearchCustomerSupportItem';
import { UniversalSearchDappItem } from '../../../views/UniversalSearch/components/SearchResultItems/UniversalSearchDappItem';
import { UniversalSearchHelpCenterItem } from '../../../views/UniversalSearch/components/SearchResultItems/UniversalSearchHelpCenterItem';
import { UniversalSearchPerpItem } from '../../../views/UniversalSearch/components/SearchResultItems/UniversalSearchPerpItem';
import { UniversalSearchSettingsItem } from '../../../views/UniversalSearch/components/SearchResultItems/UniversalSearchSettingsItem';
import { useUniversalSearchMarketPress } from '../../../views/UniversalSearch/hooks/useUniversalSearchMarketPress';

const T = EUniversalSearchType;
type IRunProps = {
  item: IUniversalSearchResultItem;
  text: string;
  source: EUniversalSearchSource;
  hex64?: string;
};

function Row({ item, text, source, hex64 }: IRunProps) {
  const { activeAccount } = useActiveAccount({ num: 0 });
  const rest = { getSearchInput: () => text, source };
  switch (item.type) {
    case T.Address:
      return (
        <UniversalSearchAddressItem
          item={item}
          contextNetworkId={activeAccount?.network?.id}
          {...rest}
        />
      );
    case T.AccountAssets:
      return <UniversalSearchAccountAssetItem item={item} {...rest} />;
    case T.Dapp:
      return (
        <UniversalSearchDappItem
          item={item}
          hex64WebSearchText={hex64}
          {...rest}
        />
      );
    case T.Perp:
      return <UniversalSearchPerpItem item={item} {...rest} />;
    case T.Settings:
      return <UniversalSearchSettingsItem item={item} {...rest} />;
    case T.HelpCenter:
      return <UniversalSearchHelpCenterItem item={item} {...rest} />;
    case T.CustomerSupport:
      return <UniversalSearchCustomerSupportItem item={item} {...rest} />;
    default:
      return null;
  }
}

export function Run(props: IRunProps) {
  const { item, text, source } = props;
  const ref = useRef<HTMLDivElement | null>(null);
  const pressMarket = useUniversalSearchMarketPress({
    source,
    getSearchInput: () => text,
    isTrending: !text,
  });
  const press = useRef(() => {});
  press.current = () => {
    if (item.type === T.MarketStock || item.type === T.V2MarketToken) {
      pressMarket(item);
    } else {
      (ref.current?.firstElementChild as HTMLElement | null)?.click();
    }
  };
  useEffect(() => press.current(), []);
  return (
    <div ref={ref} hidden>
      <Row {...props} />
    </div>
  );
}
