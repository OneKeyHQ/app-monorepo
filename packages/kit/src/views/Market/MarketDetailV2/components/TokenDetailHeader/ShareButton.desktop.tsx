// Sharing is about the whole page, so it is in the page's bar. On desktop it copies the link and says so.
import type { ComponentProps } from 'react';

import { useIntl } from 'react-intl';

import { useShare } from '@onekeyhq/components';
import { Tool } from '@onekeyhq/components/src/desktop/parts';
import {
  InBar,
  useBarSlot,
} from '@onekeyhq/kit/src/components/DesktopFrame/BarSlot';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';

import {
  buildMarketFullUrlV2,
  buildMarketStockFullUrlV2,
} from '../../../marketUtils';

// @ts-ignore The explicit extension reaches the shared file instead of this one.
import { ShareButton as SharedButton } from './ShareButton.tsx';

type IProps = ComponentProps<typeof SharedButton>;

function BarShare({ networkId, address, isNative, stockId }: IProps) {
  const intl = useIntl();
  const { shareText } = useShare();
  const share = () => {
    void shareText(
      stockId
        ? buildMarketStockFullUrlV2({ stockId })
        : buildMarketFullUrlV2({
            network:
              networkUtils.getNetworkShortCode({ networkId }) || networkId,
            address,
            isNative,
          }),
    );
  };
  return (
    <InBar>
      <Tool
        glyph="share"
        label={intl.formatMessage({ id: ETranslations.explore_share })}
        data-testid="desktop-token-share"
        onClick={share}
      />
    </InBar>
  );
}

export function ShareButton(props: IProps) {
  return useBarSlot() ? <BarShare {...props} /> : <SharedButton {...props} />;
}
