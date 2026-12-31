// Stocks and tokens. Among other kinds each is one line, like every other row; on a tab of their own they
// are shadcn's Table, with the columns and sorting of the Market selector on lines of the same height. Every row is one of the Command's
// items, so the arrow keys and Enter work here too.
/* oxlint-disable onekey/require-testid -- shadcn's Button is a DOM element: its test id is data-testid. */
import { memo, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { Command as CommandPrimitive } from 'cmdk';
import { useIntl } from 'react-intl';

import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Tip } from '@onekeyhq/components/src/desktop/tip';
import {
  Avatar,
  AvatarImage,
} from '@onekeyhq/components/src/desktop/ui/avatar';
import { Badge } from '@onekeyhq/components/src/desktop/ui/badge';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import { Skeleton } from '@onekeyhq/components/src/desktop/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@onekeyhq/components/src/desktop/ui/table';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { formatTokenSymbolForDisplay } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { IMarketStockPublicItem } from '@onekeyhq/shared/types/marketV2';
import { EUniversalSearchType } from '@onekeyhq/shared/types/search';
import type {
  IUniversalSearchResultItem,
  IUniversalSearchV2MarketToken,
} from '@onekeyhq/shared/types/search';

import { formatMarketStockListingLines } from '../../../utils/marketStockListingLines';
import { truncatePerpsSubtitle } from '../../Market/components/utils/perpsSubtitle';
import { getSelectorSearchAssetId } from '../../Market/MarketDetailV2/components/TokenSelector/constants';
import {
  getNextSelectorSortOrder,
  sortSelectorRows,
} from '../../Market/MarketDetailV2/components/TokenSelector/selectorTable';
import {
  isMarketStockAlwaysOpen,
  parseMarketStockNumber,
} from '../../Market/MarketHomeV2/components/MarketStockList/utils';
import { toUniversalSearchStockItem } from '../components/UniversalSearchMarketResults';

import {
  CopyContract,
  Line,
  Mark,
  MarketStar,
  Picture,
  RowId,
  own,
  useRowTab,
} from './cells';
import { Change, Num } from './figures';
import { keyOf } from './rows';
import { useShown } from './shown';
import { DesktopSearchTestIDs } from './testIDs';

import type { ISelectorSortOrder } from '../../Market/MarketDetailV2/components/TokenSelector/selectorTable';

const T = EUniversalSearchType;

type ITokenPayload = IUniversalSearchV2MarketToken['payload'];
const amount = (value?: string) => parseMarketStockNumber(value);
const volume = (t: ITokenPayload) => amount(t.volume24h || t.volume_24h);

type IColumn = {
  key: string;
  label?: string;
  tip?: string;
  width: string;
  sort?: { order?: ISelectorSortOrder; next: () => void };
};
// One set of widths, so that the columns of one table stand over those of the next.
const FIGURE = 'tw:w-21';
const VOLUME = FIGURE;
// Room for the arrows of a sorted column.
const SORTED = 'tw:w-25';
// As wide as a price in six figures.
const PRICE = SORTED;
// As high as a line of the Command.
const CELL = 'tw:h-9.5 tw:py-0';

const SORT_GLYPH = { asc: 'chevronUp', desc: 'chevronDown' } as const;
const SORT_NAME = {
  asc: ETranslations.low_to_high__action,
  desc: ETranslations.high_to_low__action,
} as const;

function Header({ name, columns }: { name: string; columns: IColumn[] }) {
  const intl = useIntl();
  return (
    <TableHeader className="tw:[&_tr]:border-0">
      <TableRow className="tw:border-0 tw:hover:bg-transparent">
        <TableHead className="tw:h-8 tw:pt-1.5 tw:pb-0 tw:text-xs tw:font-normal tw:text-muted-foreground">
          {name}
        </TableHead>
        {columns.map(({ key, label, tip, width, sort }) => (
          <TableHead
            key={key}
            className={`${width} tw:h-8 tw:pt-1.5 tw:pb-0 tw:text-right tw:text-xs tw:font-normal tw:text-muted-foreground`}
          >
            {sort ? (
              <Button
                variant="ghost"
                size="xs"
                className="tw:-mx-2.5 tw:font-normal"
                data-testid={DesktopSearchTestIDs.sortBy(key)}
                aria-pressed={Boolean(sort.order)}
                onClick={sort.next}
                {...own}
              >
                {label}
                {sort.order ? (
                  <span className="tw:sr-only">
                    {intl.formatMessage({ id: SORT_NAME[sort.order] })}
                  </span>
                ) : null}
                <Glyph name={sort.order ? SORT_GLYPH[sort.order] : 'switch'} />
              </Button>
            ) : null}
            {!sort && tip ? (
              <Tip label={tip} side="top">
                <span className="tw:underline tw:decoration-dashed tw:underline-offset-4">
                  {label}
                  {/* Resting on it needs a mouse. */}
                  <span className="tw:sr-only">{tip}</span>
                </span>
              </Tip>
            ) : null}
            {!sort && !tip ? label : null}
          </TableHead>
        ))}
      </TableRow>
    </TableHeader>
  );
}

// To a screen reader the rows are the search's own options; the table is only how they are laid out. Its body has to be
// their group: Chrome gives a row straight inside a table that is none no role and no name at all.
const LAID_OUT = { role: 'none' } as const;

const Row = ({
  id,
  type,
  onOpen,
  children,
  ...place
}: {
  id: string;
  type: EUniversalSearchType;
  onOpen: () => void;
  children: ReactNode;
  'aria-posinset'?: number;
  'aria-setsize'?: number;
}) => (
  <CommandPrimitive.Item
    asChild
    value={id}
    data-testid={DesktopSearchTestIDs.result(type)}
    onSelect={onOpen}
    {...place}
  >
    <TableRow className="tw:group/command-item tw:cursor-default tw:border-0 tw:transition-none tw:select-none tw:hover:bg-transparent tw:data-[selected=true]:*:bg-muted tw:*:first:rounded-l-lg tw:*:last:rounded-r-lg">
      <RowId.Provider value={id}>{children}</RowId.Provider>
    </TableRow>
  </CommandPrimitive.Item>
);
// The room of the rows that are not drawn.
const Gap = ({ style }: { style: { height: number } }) => (
  <tr role="none" style={style} />
);

// Price and change are what a row is read for; the other figures stand back in grey.
const Figure = ({
  label,
  children,
  isQuiet,
}: {
  // A row is read out on its own, so each figure says which it is.
  label?: string;
  children?: ReactNode;
  isQuiet?: boolean;
}) => (
  <TableCell
    className={`${CELL} tw:relative tw:text-right tw:tabular-nums ${
      isQuiet ? 'tw:text-muted-foreground' : ''
    }`}
  >
    {label ? <span className="tw:sr-only">{label}</span> : null}
    {/* A figure too long for its column runs out to the left, so that the right ends stay in line. */}
    <div className="tw:flex tw:justify-end">
      <span>{children}</span>
    </div>
  </TableCell>
);

const useLabels = () => {
  const intl = useIntl();
  return useMemo(() => {
    const say = (id: ETranslations, values?: Record<string, string>) =>
      intl.formatMessage({ id }, values);
    const range = { range: '24h' };
    return {
      company: say(ETranslations.market_stock_company),
      name: say(ETranslations.global_name),
      price: say(ETranslations.global_price),
      change: say(ETranslations.market_stock_change__title),
      change24h: say(ETranslations.market_change_in_range, range),
      cap: say(ETranslations.global_market_cap),
      volume: say(ETranslations.market_stock_volume__title),
      volume24h: say(ETranslations.market_volume_in_range, range),
      liquidity: say(ETranslations.global_liquidity),
      turnover: say(ETranslations.dexmarket_turnover),
      underlying: say(ETranslations.market_stock_price_underlying_tooltip),
      trade: say(ETranslations.global_trade),
    };
  }, [intl]);
};

const Price = ({ value }: { value?: number }) => (
  <Num
    value={value}
    formatter="price"
    formatterOptions={{ currency: '$', capAtMaxT: true }}
  />
);
const Amount = ({ value }: { value?: number }) => (
  <Num
    value={value || undefined}
    formatter="marketCap"
    formatterOptions={{ currency: '$', capAtMaxT: true }}
  />
);

export type IOpen = (item: IUniversalSearchResultItem) => void;

function Stock({ stock }: { stock: IMarketStockPublicItem }) {
  const lines = formatMarketStockListingLines({
    name: stock.name,
    ticker: stock.symbol,
  });
  return (
    <Line
      media={<Picture sources={[stock.logoUrl]} name={stock.symbol} />}
      title={lines.title}
      marks={
        <>
          {stock.tags?.filter(Boolean).map((tag) => (
            <Badge key={tag} variant="secondary">
              {tag}
            </Badge>
          ))}
          {isMarketStockAlwaysOpen(stock) ? (
            <Badge variant="outline">24/7</Badge>
          ) : null}
        </>
      }
      note={lines.subtitle}
      actions={
        <MarketStar
          stockId={stock.stockId}
          chainId=""
          contractAddress=""
          tokenSymbol={stock.symbol}
        />
      }
    />
  );
}

function Token({ token: t }: { token: ITokenPayload }) {
  const intl = useIntl();
  const symbol = formatTokenSymbolForDisplay(t.symbol);
  const contract = t.network ? t.address : '';
  const { stock } = t;
  return (
    <Line
      media={
        <Picture
          sources={[t.logoUrl, ...(t.logoUrls ?? [])]}
          name={symbol}
          networkId={t.network}
        />
      }
      title={symbol}
      marks={
        <>
          {stock?.sourceLogoUri ? (
            <Tip label={stock.title ?? ''} side="top">
              <Avatar
                size="sm"
                role="img"
                aria-label={stock.title}
                className="tw:size-3.5!"
              >
                <AvatarImage src={stock.sourceLogoUri} alt="" />
              </Avatar>
            </Tip>
          ) : null}
          {t.communityRecognized ? (
            <Mark
              name="BadgeRecognizedSolid"
              label={intl.formatMessage({
                id: ETranslations.dexmarket_communityRecognized,
              })}
            />
          ) : null}
          {stock?.subtitle ? (
            <Badge variant="secondary">
              {truncatePerpsSubtitle(stock.subtitle)}
            </Badge>
          ) : null}
        </>
      }
      note={t.name}
      code={contract ? <CopyContract address={contract} /> : null}
      actions={
        <MarketStar
          assetId={getSelectorSearchAssetId(t)}
          chainId={t.network}
          contractAddress={t.address}
          tokenSymbol={t.symbol}
          isNative={t.isNative}
        />
      }
    />
  );
}
const Named = ({
  children,
  isWide,
}: {
  children: ReactNode;
  isWide?: boolean;
}) => (
  <TableCell className={isWide ? `${CELL} tw:w-full tw:max-w-0` : CELL}>
    {children}
  </TableCell>
);

const tokensIn = (items: IUniversalSearchResultItem[]) =>
  items.filter(
    (item): item is IUniversalSearchV2MarketToken =>
      item.type === T.V2MarketToken,
  );

type IPlace = { 'aria-posinset'?: number; 'aria-setsize'?: number };

// Selecting a row, or scrolling, draws none of the others again.
const StockRow = memo(
  ({
    stock,
    open,
    ...place
  }: { stock: IMarketStockPublicItem; open: IOpen } & IPlace) => {
    const say = useLabels();
    const item = toUniversalSearchStockItem(stock);
    return (
      <Row
        id={keyOf(item)}
        type={item.type}
        onOpen={() => open(item)}
        {...place}
      >
        <Named>
          <Stock stock={stock} />
        </Named>
        <Figure label={say.price}>
          <Price value={amount(stock.price)} />
        </Figure>
        <Figure label={say.change}>
          <Change value={amount(stock.priceChange24hPercent)} />
        </Figure>
        <Figure label={say.cap} isQuiet>
          <Amount value={amount(stock.marketCap)} />
        </Figure>
        <Figure label={say.volume} isQuiet>
          <Amount value={amount(stock.volume24h)} />
        </Figure>
      </Row>
    );
  },
);
StockRow.displayName = 'StockRow';

export function StockTable({
  title,
  items,
  open,
}: {
  // Among the other kinds the table is headed by its kind.
  title?: string;
  items: IMarketStockPublicItem[];
  open: IOpen;
}) {
  const say = useLabels();
  const ids = useMemo(
    () => items.map((stock) => keyOf(toUniversalSearchStockItem(stock))),
    [items],
  );
  const { holder, show } = useShown<HTMLTableSectionElement>(ids);
  return (
    <Table {...LAID_OUT} className="tw:table-fixed">
      <Header
        name={title ?? say.company}
        columns={[
          { key: 'price', label: say.price, tip: say.underlying, width: PRICE },
          { key: 'change', label: say.change, width: FIGURE },
          { key: 'cap', label: say.cap, width: FIGURE },
          { key: 'volume', label: say.volume, width: VOLUME },
        ]}
      />
      <TableBody ref={holder} role="group" aria-label={title}>
        {show(
          (index, place) => (
            <StockRow stock={items[index]} open={open} {...place} />
          ),
          (style) => (
            <Gap style={style} />
          ),
        )}
      </TableBody>
    </Table>
  );
}

function Trade({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Button
      variant="outline"
      size="xs"
      tabIndex={useRowTab()}
      data-testid={DesktopSearchTestIDs.trade}
      onClick={(event) => {
        event.stopPropagation();
        onPress();
      }}
      {...own}
    >
      {label}
    </Button>
  );
}

type IFigure = 'liquidity' | 'price' | 'change' | 'cap' | 'volume' | 'turnover';
const SORTS = {
  liquidity: (t: ITokenPayload) => amount(t.liquidity),
  cap: (t: ITokenPayload) => amount(t.marketCap),
  volume: volume as (t: ITokenPayload) => number | undefined,
};
type ISort = { by: keyof typeof SORTS; order: ISelectorSortOrder };
const isSortable = (key: IFigure): key is ISort['by'] => key in SORTS;

const FIGURES: Record<IFigure, (t: ITokenPayload) => ReactNode> = {
  liquidity: (t) => <Amount value={amount(t.liquidity)} />,
  price: (t) => <Price value={amount(t.price)} />,
  change: (t) => <Change value={amount(t.priceChange24hPercent)} />,
  cap: (t) => <Amount value={amount(t.marketCap)} />,
  volume: (t) => <Amount value={volume(t)} />,
  turnover: (t) => <Amount value={volume(t)} />,
};
// Trending has its own columns.
const TRENDING: IFigure[] = ['price', 'change', 'liquidity', 'turnover'];
const FOUND: IFigure[] = ['liquidity', 'price', 'change', 'cap', 'volume'];

const useFigureLabels = () => {
  const say = useLabels();
  return useMemo(
    (): Record<IFigure, string> => ({
      liquidity: say.liquidity,
      price: say.price,
      change: say.change24h,
      cap: say.cap,
      volume: say.volume24h,
      turnover: say.turnover,
    }),
    [say],
  );
};

const TokenRow = memo(
  ({
    item,
    open,
    figures,
    trade,
    ...place
  }: {
    item: IUniversalSearchV2MarketToken;
    open: IOpen;
    figures: IFigure[];
    trade?: boolean;
  } & IPlace) => {
    const say = useLabels();
    const labels = useFigureLabels();
    const t = item.payload;
    return (
      <Row
        id={keyOf(item)}
        type={item.type}
        onOpen={() => open(item)}
        {...place}
      >
        <Named isWide={trade}>
          <Token token={t} />
        </Named>
        {figures.map((key) => (
          <Figure
            key={key}
            label={labels[key]}
            isQuiet={key !== 'price' && key !== 'change'}
          >
            {FIGURES[key](t)}
          </Figure>
        ))}
        {trade ? (
          <Figure>
            {amount(t.liquidity) ? (
              <Trade label={say.trade} onPress={() => open(item)} />
            ) : null}
          </Figure>
        ) : null}
      </Row>
    );
  },
);
TokenRow.displayName = 'TokenRow';

export function TokenTable({
  title,
  items,
  open,
  onSort,
  trending,
  trade,
}: {
  // Among the other kinds the table is headed by its kind; on its own it can be sorted.
  title?: string;
  items: IUniversalSearchResultItem[];
  open: IOpen;
  onSort?: () => void;
  trending?: boolean;
  // Ends each row with a button, after a pasted contract address.
  trade?: boolean;
}) {
  const say = useLabels();
  const [sort, setSort] = useState<ISort>();
  const tokens = useMemo(() => {
    const all = tokensIn(items);
    return sort
      ? sortSelectorRows(
          all,
          ({ payload }) => SORTS[sort.by](payload),
          sort.order,
        )
      : all;
  }, [items, sort]);
  const by = (key: ISort['by']) => ({
    order: sort?.by === key ? sort.order : undefined,
    next: () => {
      const order = getNextSelectorSortOrder(
        sort?.by === key ? sort.order : undefined,
      );
      setSort(order && { by: key, order });
      onSort?.();
    },
  });
  const labels = useFigureLabels();
  const widthOf = (key: IFigure) => {
    // The pasted contract's own row leaves its name all the room its figures do not need.
    if (trade) return '';
    if (key === 'price') return PRICE;
    if (key === 'change' || key === 'liquidity') return FIGURE;
    if (!title) return SORTED;
    return key === 'cap' ? FIGURE : VOLUME;
  };
  const figures = trending ? TRENDING : FOUND;
  const ids = useMemo(() => tokens.map(keyOf), [tokens]);
  const { holder, show } = useShown<HTMLTableSectionElement>(ids);
  return (
    <Table {...LAID_OUT} className={trade ? undefined : 'tw:table-fixed'}>
      <Header
        name={title ?? say.name}
        columns={[
          ...figures.map((key) => ({
            key,
            label: labels[key],
            width: widthOf(key),
            sort: !title && isSortable(key) ? by(key) : undefined,
          })),
          ...(trade ? [{ key: 'trade', width: '' }] : []),
        ]}
      />
      <TableBody ref={holder} role="group" aria-label={title}>
        {show(
          (index, place) => (
            <TokenRow
              item={tokens[index]}
              open={open}
              figures={figures}
              trade={trade}
              {...place}
            />
          ),
          (style) => (
            <Gap style={style} />
          ),
        )}
      </TableBody>
    </Table>
  );
}

// The same lines while the answer is on its way.
export const Waiting = () => (
  <div aria-hidden>
    {/* Where the title will be, so that nothing moves when the answer is in. */}
    <div className="tw:flex tw:h-8 tw:items-center tw:justify-between tw:px-2 tw:pt-1.5">
      <Skeleton className="tw:h-2.5 tw:w-12" />
      <Skeleton className="tw:h-2.5 tw:w-28" />
    </div>
    {[18, 32, 24, 28, 20, 30, 22].map((width) => (
      <div
        key={width}
        className="tw:flex tw:h-9.5 tw:items-center tw:gap-3 tw:px-2"
      >
        <Skeleton className="tw:size-5.5 tw:shrink-0 tw:rounded-full" />
        <Skeleton className="tw:h-3" style={{ width: `${width}%` }} />
        <Skeleton className="tw:ml-auto tw:h-3 tw:w-28" />
      </div>
    ))}
  </div>
);
