// What the stories show: the app's networks with their logos, and two accounts.
import type { ComponentProps } from 'react';

import type { WhoAvatar } from '@onekeyhq/kit/src/components/DesktopFrame/WhoAvatar';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';

export const { eth, sol, btc } = getNetworkIdsMap();
export const logoOf = (id: string) =>
  networkUtils.getLocalNetworkInfo(id)?.logoURI;

const pictureOf = (id: string) =>
  ({ indexedAccount: { idHash: id } }) as Pick<
    ComponentProps<typeof WhoAvatar>,
    'indexedAccount'
  >;
export const ONE = pictureOf('onekey-one');
export const TWO = pictureOf('onekey-two');
