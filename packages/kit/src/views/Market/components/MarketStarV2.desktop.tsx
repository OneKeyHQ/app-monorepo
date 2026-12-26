// A token's own page is about that one token, so its star is in the page's bar. In a list it stays on its row.
import { memo } from 'react';
import type { ComponentProps } from 'react';

import { useIntl } from 'react-intl';

import { Tool } from '@onekeyhq/components/src/desktop/parts';
import {
  InBar,
  useBarSlot,
} from '@onekeyhq/kit/src/components/DesktopFrame/BarSlot';
import { isTravelMode } from '@onekeyhq/kit/src/components/DesktopFrame/pageTools';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EWatchlistFrom } from '@onekeyhq/shared/src/logger/scopes/dex';

import {
  MarketStarV2 as SharedStar,
  useStarV2Checked,
  // @ts-ignore The explicit extension reaches the shared file instead of this one.
} from './MarketStarV2.tsx';

import type { IMarketStarV2Props } from './MarketStarV2.types';

export {
  MarketPerpsStarV2,
  usePerpsStarV2Checked,
  useStarV2Checked,
} from './MarketStarV2.tsx';

function BarStar({
  assetId,
  stockId,
  chainId,
  contractAddress,
  from,
  tokenSymbol,
  isNative,
}: IMarketStarV2Props) {
  const intl = useIntl();
  const { checked, disabled, onPress } = useStarV2Checked({
    assetId,
    stockId,
    chainId,
    contractAddress,
    from,
    tokenSymbol,
    isNative,
  });
  if (isTravelMode()) return null;
  return (
    <InBar>
      <Tool
        glyph={checked ? 'starOn' : 'star'}
        label={intl.formatMessage({
          id: checked
            ? ETranslations.market_remove_from_favorites
            : ETranslations.market_add_to_favorites,
        })}
        className="ws-first"
        data-testid="desktop-token-star"
        disabled={disabled}
        onClick={() => void onPress()}
      />
    </InBar>
  );
}

function Star(props: ComponentProps<typeof SharedStar>) {
  const hasBar = Boolean(useBarSlot());
  return hasBar && props.from === EWatchlistFrom.Detail ? (
    <BarStar {...props} />
  ) : (
    <SharedStar {...props} />
  );
}

export const MarketStarV2 = memo(Star);
