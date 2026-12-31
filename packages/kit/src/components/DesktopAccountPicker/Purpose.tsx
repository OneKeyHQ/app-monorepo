// Over the list when the account is for something in particular: a site, by its name and network, or an address on one
// network. The kind of address it takes there is chosen in it, in the same place wherever the list is opened. In the sidebar
// it comes with a site that shares the wallet's account, and so says that the site goes along. Grey as the search: it is about
// what is chosen from, not something in it.
import type { ReactNode } from 'react';

import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { usePromiseResult } from '../../hooks/usePromiseResult';
import { useAccountSelectorSceneInfo } from '../../states/jotai/contexts/accountSelector';
import { Favicon } from '../../views/Discovery/desktop/tabModel';
import { NetworkAvatar } from '../NetworkAvatar';

import { AddressType, useAddressTypes } from './AddressType';
import { keepKeys } from './parts';

import type { IGroup, IPickSite } from './types';
import type { IPlace } from './usePlace';

// None where it is the wallet's own account that is chosen, for the whole app and no site with it.
export function useIsForOne(site?: IPickSite) {
  const { sceneName } = useAccountSelectorSceneInfo();
  return (
    Boolean(site) ||
    sceneName === EAccountSelectorSceneName.discover ||
    sceneName === EAccountSelectorSceneName.addressInput
  );
}

function Line({
  picture,
  children,
}: {
  picture: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <span className="tw:flex tw:size-6 tw:shrink-0 tw:items-center tw:justify-center">
        {picture}
      </span>
      <span className="tw:flex tw:min-w-0 tw:flex-1 tw:gap-2">{children}</span>
    </>
  );
}

function useNetworkName(networkId?: string) {
  const { result } = usePromiseResult(
    async () =>
      networkId
        ? backgroundApiProxy.serviceNetwork.getNetworkSafe({ networkId })
        : undefined,
    [networkId],
    { checkIsFocused: false },
  );
  return result?.name;
}

export function Purpose({
  group,
  place,
  site,
}: {
  // The wallet on show. A watched or an imported account has the one address it came with.
  group: IGroup;
  place: IPlace;
  site?: IPickSite;
}) {
  const networkId = site ? site.networkId : place.linkedNetworkId;
  const siteNetwork = useNetworkName(site?.networkId);
  const networkName = site ? siteNetwork : place.networkName;
  const scene = useAccountSelectorSceneInfo();
  const sceneUrl = site?.origin ?? scene.sceneUrl ?? '';
  const types = useAddressTypes(networkId);
  // An app connected by WalletConnect has no address here, and is told by its network, as a field is.
  const { host } = /^https?:/.test(sceneUrl) ? new URL(sceneUrl) : { host: '' };
  // The one the app shows for a site when it asks to be connected.
  const { result: icon } = usePromiseResult(
    async () =>
      host
        ? backgroundApiProxy.serviceDiscovery.buildWebsiteIconUrl(sceneUrl)
        : undefined,
    [host, sceneUrl],
    { checkIsFocused: false },
  );
  const asksType =
    types.items.length > 1 &&
    !accountUtils.isOthersWallet({ walletId: group.wallet.id });
  return (
    // The picture is as large as the wallets' under it, and the frame ends where the rows' fills do, which has its arrow over
    // the "+".
    <div
      data-purpose=""
      role="presentation"
      onKeyDown={keepKeys}
      className="ws-pick-back ws-pick-line tw:flex tw:h-10 tw:shrink-0 tw:cursor-default tw:items-center tw:gap-3 tw:border-b tw:pr-1 tw:pl-3 tw:text-sm tw:select-none"
    >
      {host ? (
        <Line picture={<Favicon src={icon} />}>
          {/* Too long, it gives way from its start: how a domain ends is who it is. */}
          <span dir="rtl" className="tw:truncate">
            <bdi>{host}</bdi>
          </span>
          <span className="tw:shrink-0 tw:text-muted-foreground">
            {networkName}
          </span>
        </Line>
      ) : (
        <Line picture={<NetworkAvatar networkId={networkId} size="$6" />}>
          <span className="tw:truncate">{networkName}</span>
        </Line>
      )}
      {asksType ? (
        <AddressType types={types} place={place} site={site} />
      ) : null}
    </div>
  );
}
