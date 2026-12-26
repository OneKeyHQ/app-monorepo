// Every result that is not a stock or a token, as one of shadcn's Command items, one line each.
import { memo, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Badge } from '@onekeyhq/components/src/desktop/ui/badge';
import { CommandItem } from '@onekeyhq/components/src/desktop/ui/command';
import {
  useCurrencyPersistAtom,
  useSettingsPersistAtom,
  useSettingsValuePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { isGoogleSearchItem } from '@onekeyhq/shared/src/consts/discovery';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { buildCoinFromSearchAssetType } from '@onekeyhq/shared/src/utils/perpsDexUtils';
import { getHyperliquidTokenImageUris } from '@onekeyhq/shared/src/utils/perpsUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import { EUniversalSearchType } from '@onekeyhq/shared/types/search';
import type {
  IUniversalSearchAccountAssets,
  IUniversalSearchAddress,
  IUniversalSearchPerp,
  IUniversalSearchResultItem,
} from '@onekeyhq/shared/types/search';
import type { IAccountToken } from '@onekeyhq/shared/types/token';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { AccountAvatar } from '../../../components/AccountAvatar';
import { useAccountData } from '../../../hooks/useAccountData';
import { useEnabledNetworksCompatibleWithWalletIdInAllNetworks } from '../../../hooks/useAllNetwork';
import { useNetworkLogoUri } from '../../../hooks/useNetworkLogoUri';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector';
import { convertFiat } from '../../../utils/fiatConvert';
import { AccountValueWithSpotlight } from '../../AccountManagerStacks/pages/AccountSelectorStack/WalletDetails/AccountValue';

import {
  AppIcon,
  Figures,
  Line,
  Mark,
  PerpsStar,
  Picture,
  RowId,
} from './cells';
import { Num } from './figures';
import { useShown } from './shown';
import { DesktopSearchTestIDs } from './testIDs';

const T = EUniversalSearchType;

export const keyOf = (item: IUniversalSearchResultItem): string => {
  switch (item.type) {
    case T.Address:
      return `address:${item.payload.accountInfo?.accountId ?? ''}:${
        item.payload.account?.id ?? ''
      }:${item.payload.network?.id ?? ''}:${
        item.payload.addressInfo?.displayAddress ?? ''
      }`;
    case T.V2MarketToken:
    case T.MarketStock:
      return `${item.type}:${item.payload.stockId ?? ''}:${
        item.payload.network
      }:${item.payload.address}:${item.payload.symbol}`;
    case T.Perp:
      return `perp:${item.payload.assetType}:${item.payload.name}`;
    case T.AccountAssets:
      return `asset:${item.payload.token.$key}`;
    case T.Dapp:
      return `dapp:${item.payload.dappId}:${item.payload.url}`;
    case T.Settings:
      return `settings:${item.payload.id ?? ''}:${item.payload.sectionTitle}:${
        item.payload.title
      }`;
    case T.HelpCenter:
      return `help:${item.payload.id}`;
    default:
      return item.type;
  }
};

function Account({ payload }: { payload: IUniversalSearchAddress['payload'] }) {
  const { activeAccount } = useActiveAccount({ num: 0 });
  const here = activeAccount?.network?.id;
  const networkId = payload.network?.id ?? here;
  const { vaultSettings } = useAccountData({ networkId });
  const { enabledNetworksCompatibleWithWalletId, networkInfoMap } =
    useEnabledNetworksCompatibleWithWalletIdInAllNetworks({
      walletId: payload.wallet?.id ?? '',
      networkId,
      withNetworksInfo: true,
    });
  const indexedAccountId = payload.indexedAccount?.id;
  const { result: accounts } = usePromiseResult(
    async () =>
      indexedAccountId && here
        ? backgroundApiProxy.serviceAccount.getNetworkAccountsInSameIndexedAccountId(
            { indexedAccountId, networkIds: [here] },
          )
        : [],
    [here, indexedAccountId],
    { initResult: [] },
  );
  const isLinked =
    !payload.account &&
    !vaultSettings?.mergeDeriveAssetsEnabled &&
    !networkUtils.isAllNetwork({ networkId: here }) &&
    indexedAccountId &&
    networkId &&
    accounts.length > 0;
  const address = accountUtils.shortenAddress({
    address: payload.addressInfo?.displayAddress,
  });
  return (
    <Line
      media={
        // As in the sidebar, the account's own picture with its wallet's badge; the app draws it at 24, a row's is 22.
        <span className="tw:flex tw:[zoom:calc(22/24)]">
          <AccountAvatar
            size="small"
            borderRadius="$1"
            wallet={payload.wallet}
            account={payload.account}
            indexedAccount={payload.indexedAccount}
            compactWalletBadge
          />
        </span>
      }
      title={payload.accountInfo?.formattedName}
      note={
        <span className="tw:flex tw:items-center tw:gap-1.5">
          {/* The app's own sum of an account, over its networks, DeFi and perps. */}
          <AccountValueWithSpotlight
            walletId={payload.wallet?.id ?? ''}
            isOthersUniversal={accountUtils.isOthersAccount({
              accountId: payload.account?.id,
            })}
            index={0}
            accountValue={payload.accountsValue}
            linkedAccountId={
              isLinked ? accounts[0].account?.id : payload.account?.id
            }
            linkedNetworkId={networkId}
            indexedAccountId={indexedAccountId}
            mergeDeriveAssetsEnabled={vaultSettings?.mergeDeriveAssetsEnabled}
            isSingleAddress={!!payload.addressInfo?.displayAddress}
            enabledNetworksCompatibleWithWalletId={
              enabledNetworksCompatibleWithWalletId
            }
            networkInfoMap={networkInfoMap}
            accountDeFiOverview={payload.accountsDeFiOverview}
          />
          {address ? <span>{`· ${address}`}</span> : null}
        </span>
      }
    />
  );
}

function Address({ payload }: { payload: IUniversalSearchAddress['payload'] }) {
  const logo = useNetworkLogoUri({ networkId: payload.network?.id });
  const name = payload.network?.shortname ?? '';
  return (
    <Line
      media={<Picture sources={[logo]} name={name} />}
      title={name}
      note={accountUtils.shortenAddress({
        address: payload.addressInfo?.displayAddress,
      })}
    />
  );
}

function Perp({ payload }: { payload: IUniversalSearchPerp['payload'] }) {
  const { assetType, logoUrl, name, maxLeverage, midPx, subtitle } = payload;
  const isMain = assetType === 'perps';
  const coin = buildCoinFromSearchAssetType({ assetType, name }) ?? '';
  return (
    <>
      <Line
        media={
          <Picture
            sources={
              isMain ? [logoUrl] : (getHyperliquidTokenImageUris(coin) ?? [])
            }
            name={name}
          />
        }
        title={name}
        marks={
          <>
            {maxLeverage > 0 ? (
              <Badge variant="secondary">{`${maxLeverage}x`}</Badge>
            ) : null}
            {isMain ? null : <Badge variant="secondary">{assetType}</Badge>}
          </>
        }
        note={subtitle}
        actions={<PerpsStar coin={coin} />}
      />
      <Figures>
        <Num
          value={midPx}
          formatter="price"
          formatterOptions={{ currency: '$' }}
        />
      </Figures>
    </>
  );
}

function Asset({
  payload,
  aggregates,
}: {
  payload: IUniversalSearchAccountAssets['payload'];
  aggregates?: IAggregates;
}) {
  const intl = useIntl();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const [{ hideValue }] = useSettingsValuePersistAtom();
  const { token, tokenFiat } = payload;
  const isAll = networkUtils.isAllNetwork({
    networkId: activeAccount?.network?.id,
  });
  // In All networks a name also says where: on several at once, or on which.
  const { network } = useAccountData({ networkId: token.networkId });
  let tag: string | undefined;
  if (isAll && token.isAggregateToken) {
    tag =
      (aggregates?.[token.$key]?.tokens.length ?? 0) > 1
        ? intl.formatMessage({ id: ETranslations.global__multichain })
        : undefined;
  } else if (isAll && !network?.isAggregateNetwork) {
    tag = network?.name;
  }
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const [{ currencyInfo }] = useSettingsPersistAtom();
  const source = tokenFiat?.currency ?? currencyInfo?.id;
  return (
    <>
      <Line
        media={
          <Picture
            sources={[token.logoURI]}
            name={token.symbol}
            networkId={token.networkId}
          />
        }
        title={token.name}
        marks={
          <>
            {tag ? <Badge variant="secondary">{tag}</Badge> : null}
            {token.isNative && !isAll ? (
              <Mark
                name="GasSolid"
                label={intl.formatMessage({
                  id: ETranslations.native_token_tooltip,
                })}
              />
            ) : null}
          </>
        }
        note={
          hideValue ? (
            `**** ${token.symbol}`
          ) : (
            <Num
              value={
                tokenRebaseUtils.applyBalanceMultiplier({
                  amount: tokenFiat?.balanceParsed,
                  balanceMultiplier: tokenFiat?.balanceMultiplier,
                }) ?? '0'
              }
              formatter="balance"
              formatterOptions={{ tokenSymbol: token.symbol }}
            />
          )
        }
      />
      <Figures change={{ value: tokenFiat?.price24h ?? 0 }}>
        {hideValue ? (
          '****'
        ) : (
          <Num
            value={convertFiat({
              value: String(tokenFiat?.fiatValue ?? 0),
              sourceCurrency: source,
              targetCurrency: currencyInfo?.id,
              currencyMap,
            })}
            formatter="value"
            formatterOptions={{
              currency:
                currencyMap[currencyInfo?.id]?.unit ??
                currencyMap[source]?.unit,
            }}
          />
        )}
      </Figures>
    </>
  );
}

export type IAggregates = Record<string, { tokens: IAccountToken[] }>;

function Content({
  item,
  aggregates,
}: {
  item: IUniversalSearchResultItem;
  aggregates?: IAggregates;
}) {
  switch (item.type) {
    case T.Address: {
      const { payload } = item;
      if (payload.account || payload.isSearchedByAccountName) {
        return <Account payload={payload} />;
      }
      return <Address payload={payload} />;
    }
    case T.Perp:
      return <Perp payload={item.payload} />;
    case T.AccountAssets:
      return <Asset payload={item.payload} aggregates={aggregates} />;
    case T.Dapp: {
      const { dappId, logo, originLogo, name } = item.payload;
      return (
        <Line
          media={<Picture sources={[logo, originLogo]} name={name} square />}
          title={
            isGoogleSearchItem(dappId) ? (
              <span className="tw:text-muted-foreground">{name}</span>
            ) : (
              name
            )
          }
        />
      );
    }
    case T.Settings:
      return (
        <Line
          media={<AppIcon name={item.payload.icon} />}
          title={item.payload.title}
          note={item.payload.sectionTitle}
        />
      );
    case T.HelpCenter:
      return (
        <Line
          media={<Glyph name="book" />}
          title={item.payload.title}
          note={item.payload.summary.replace(/\s+/g, ' ').trim()}
        />
      );
    case T.CustomerSupport:
      return (
        <Line media={<Glyph name="support" />} title={item.payload.title} />
      );
    default:
      return null;
  }
}

export function ItemRow({
  item,
  aggregates,
  onOpen,
  ...place
}: {
  item: IUniversalSearchResultItem;
  aggregates?: IAggregates;
  onOpen: () => void;
  'aria-posinset'?: number;
  'aria-setsize'?: number;
}) {
  // A market nobody can name cannot be opened or starred.
  if (item.type === T.Perp && !buildCoinFromSearchAssetType(item.payload)) {
    return null;
  }
  const id = keyOf(item);
  return (
    <CommandItem
      value={id}
      data-testid={DesktopSearchTestIDs.result(item.type)}
      onSelect={onOpen}
      {...place}
    >
      <RowId.Provider value={id}>
        <Content item={item} aggregates={aggregates} />
      </RowId.Provider>
    </CommandItem>
  );
}

// Selecting a row, or scrolling, draws none of the others again.
const OwnRow = memo(
  ({
    open,
    ...rest
  }: Omit<Parameters<typeof ItemRow>[0], 'onOpen'> & {
    open: (item: IUniversalSearchResultItem) => void;
  }) => <ItemRow {...rest} onOpen={() => open(rest.item)} />,
);
OwnRow.displayName = 'OwnRow';

export function ItemRows({
  items,
  aggregates,
  open,
}: {
  items: IUniversalSearchResultItem[];
  aggregates?: IAggregates;
  open: (item: IUniversalSearchResultItem) => void;
}) {
  const ids = useMemo(() => items.map(keyOf), [items]);
  const { holder, show } = useShown<HTMLDivElement>(ids);
  return (
    <div ref={holder}>
      {show(
        (index, place) => (
          <OwnRow
            item={items[index]}
            aggregates={aggregates}
            open={open}
            {...place}
          />
        ),
        (style) => (
          <div aria-hidden style={style} />
        ),
      )}
    </div>
  );
}

export function MoreRow({ id, onOpen }: { id: string; onOpen: () => void }) {
  const intl = useIntl();
  return (
    <CommandItem
      value={id}
      data-testid={DesktopSearchTestIDs.showMore}
      onSelect={onOpen}
    >
      <Line
        media={<Glyph name="chevronRight" />}
        title={
          <span className="tw:text-muted-foreground">
            {intl.formatMessage({ id: ETranslations.global_show_more })}
          </span>
        }
      />
    </CommandItem>
  );
}
