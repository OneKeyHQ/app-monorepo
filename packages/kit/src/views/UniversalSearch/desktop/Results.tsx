// What is in the search's window: the kinds, order and behavior of the page other platforms have (UniversalSearch.tsx),
// every part of it one of shadcn's. A field with only its words, the results, and the kinds in one line at the bottom. For
// the spacing, see PROPORTIONS.
/* cspell:words cmdk */
/* oxlint-disable onekey/require-testid -- shadcn's Button is a DOM element: its test id is data-testid. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode, RefObject, UIEvent } from 'react';

import { Command as CommandPrimitive, useCommandState } from 'cmdk';
import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { TipGroup } from '@onekeyhq/components/src/desktop/tip';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import {
  Command,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@onekeyhq/components/src/desktop/ui/command';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@onekeyhq/components/src/desktop/ui/empty';
import { InputGroup } from '@onekeyhq/components/src/desktop/ui/input-group';
import { Separator } from '@onekeyhq/components/src/desktop/ui/separator';
import { Spinner } from '@onekeyhq/components/src/desktop/ui/spinner';
import {
  ToggleGroup,
  ToggleGroupItem,
} from '@onekeyhq/components/src/desktop/ui/toggle-group';
import {
  GOOGLE_LOGO_URL,
  SEARCH_ITEM_ID,
} from '@onekeyhq/shared/src/consts/discovery';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';
import { EUniversalSearchType } from '@onekeyhq/shared/types/search';
import type {
  EUniversalSearchSource,
  IUniversalSearchResultItem,
} from '@onekeyhq/shared/types/search';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { usePromiseResult } from '../../../hooks/usePromiseResult';

import { Line, own } from './cells';
import { ItemRow, ItemRows, MoreRow } from './rows';
import { StockTable, TokenTable, Waiting } from './tables';
import { DesktopSearchTestIDs } from './testIDs';
import { KIND_NAME, isTravel, useResults, useTrending } from './useResults';

import type { IGroup, IKind } from './useResults';

const T = EUniversalSearchType;
const ALL = 'all';

export type IPick = {
  item: IUniversalSearchResultItem;
  text: string;
  hex64?: string;
};

// The spacing: 8 from the window to a row and 8 inside it on every side, so that everything
// starts 16 in; rows 38 with pictures of 22, 12 to the name and 12 after it; titles 32, their words a little low, nearer
// to what they name; the field 52, as high as the window's own top row.
const PROPORTIONS =
  'tw:p-2! tw:**:[[cmdk-group]]:p-0! tw:**:[[cmdk-item]]:h-9.5! tw:**:[[cmdk-group-heading]]:pt-[11px]! tw:**:[[cmdk-group-heading]]:pb-[5px]! tw:**:[[cmdk-group-heading]]:font-normal!';

// A line inside is as light as the one around the window.
const EDGE = 'tw:-mx-2 tw:shrink-0 tw:bg-foreground/10';

const MOVES = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End']);

const fieldOf = (inside: Element | null) =>
  inside
    ?.closest('[cmdk-root]')
    ?.querySelector<HTMLInputElement>('[data-slot="command-input"]');

function Field({
  query,
  setQuery,
}: {
  query: string;
  setQuery: (query: string) => void;
}) {
  const intl = useIntl();
  const input = useRef<HTMLInputElement | null>(null);
  useEffect(() => input.current?.focus(), []);
  const placeholder = intl.formatMessage({
    id: ETranslations.global_search_everything,
  });
  return (
    // shadcn's CommandInput, with only its words: no glass before them, no clear button after.
    <div data-slot="command-input-wrapper" className="tw:-mt-2 tw:shrink-0">
      <InputGroup className="tw:h-13! tw:border-0! tw:bg-transparent! tw:px-2! tw:shadow-none! tw:ring-0!">
        <CommandPrimitive.Input
          ref={input}
          data-slot="command-input"
          data-testid={DesktopSearchTestIDs.field}
          className="tw:h-full tw:w-full tw:min-w-0 tw:px-0! tw:text-base tw:outline-hidden tw:placeholder:text-muted-foreground"
          value={query}
          onValueChange={setQuery}
          placeholder={placeholder}
          aria-label={placeholder}
        />
      </InputGroup>
    </div>
  );
}

// Which row a screen reader reads. cmdk says it too, but not for a first row chosen here and one row late by key, so this
// has the last word whenever cmdk has spoken.
function ReadOut({
  list,
  changed,
}: {
  list: RefObject<HTMLDivElement | null>;
  changed: unknown;
}) {
  const selected = useCommandState(({ value }) => value);
  const said = useCommandState(({ selectedItemId }) => selectedItemId);
  useEffect(() => {
    const row = [
      ...(list.current?.querySelectorAll<HTMLElement>('[cmdk-item]') ?? []),
    ].find(({ dataset }) => dataset.value === selected);
    const input = fieldOf(list.current);
    if (row) input?.setAttribute('aria-activedescendant', row.id);
    else input?.removeAttribute('aria-activedescendant');
  }, [changed, list, said, selected]);
  return null;
}

// Which row is selected is kept here, apart from the rows: an arrow key would otherwise draw every one of them again.
function Rows({
  list,
  start,
  loaded,
  label,
  onKeyDown,
  children,
}: {
  list: RefObject<HTMLDivElement | null>;
  // A new answer, another tab or another order starts from its first row.
  start: string;
  loaded: unknown;
  label: string;
  onKeyDown: (event: KeyboardEvent) => void;
  children: ReactNode;
}) {
  const [selected, setSelected] = useState('');
  useEffect(() => {
    list.current?.scrollTo({ top: 0 });
    const first = list.current?.querySelector<HTMLElement>('[cmdk-item]');
    setSelected(first?.dataset.value ?? '');
  }, [list, start]);
  // The keyboard leaves a row's button when another row is selected.
  useEffect(() => {
    const row = document.activeElement?.closest<HTMLElement>('[cmdk-item]');
    if (row && row.dataset.value !== selected) fieldOf(list.current)?.focus();
  }, [list, selected]);
  return (
    <Command
      className={PROPORTIONS}
      label={label}
      shouldFilter={false}
      loop
      value={selected}
      onValueChange={setSelected}
      onKeyDown={(event) => {
        onKeyDown(event);
        // cmdk brings the row before the one just reached into sight, so this follows it, before anything is painted.
        if (MOVES.has(event.key) || event.ctrlKey) {
          requestAnimationFrame(() =>
            list.current
              ?.querySelector('[cmdk-item][aria-selected="true"]')
              ?.scrollIntoView({ block: 'nearest' }),
          );
        }
      }}
      onMouseDown={(event) => {
        // A pressed button never takes the keyboard from the field.
        if ((event.target as Element).closest('button')) {
          event.preventDefault();
        }
      }}
    >
      {children}
      <ReadOut key={start} list={list} changed={loaded} />
    </Command>
  );
}

export function Results({
  query,
  setQuery,
  kinds,
  initialKind,
  marketFirst,
  pick,
  source,
}: {
  query: string;
  setQuery: (query: string) => void;
  kinds?: EUniversalSearchType[];
  initialKind?: IKind;
  marketFirst: boolean;
  pick: (pick: IPick) => void;
  source: EUniversalSearchSource;
}) {
  const intl = useIntl();
  const search = useResults({ query, kinds, marketFirst, source });
  const { answered, pending, groups, support, stocks, secret } = search;
  const { isLookedUp } = search;
  const { trending, isTrendingError, askAgain } = useTrending(
    !isTravel() && (!kinds?.length || kinds.includes(T.V2MarketToken)),
  );
  const { result: aggregates } = usePromiseResult(
    () => backgroundApiProxy.serviceToken.getAllAggregateTokenInfo(),
    [],
  );
  const text = query.trim();
  const nameOf = (kind: IKind) => intl.formatMessage({ id: KIND_NAME[kind] });

  // Every search starts from the tab it was opened on; one without results is not shown.
  const [chosen, setChosen] = useState<string>(initialKind ?? ALL);
  const change = (next: string) => {
    if (next.trim() !== text) setChosen(initialKind ?? ALL);
    setQuery(next);
  };
  const tabs = groups.filter(({ items }) => items.length);
  const alone = tabs.find(({ kind }) => kind === chosen);
  const tab = alone ? alone.kind : ALL;
  // While the next answer is on its way the last one's kinds hold their place, though they cannot be pressed.
  const [held, setHeld] = useState<IKind[]>([]);
  const kindsNow = tabs.map(({ kind }) => kind).join();
  useEffect(() => {
    if (!text) setHeld([]);
    else if (!pending) setHeld(kindsNow.split(',').filter(Boolean) as IKind[]);
  }, [kindsNow, pending, text]);
  const kindsShown = pending ? held : tabs.map(({ kind }) => kind);

  const list = useRef<HTMLDivElement | null>(null);
  const hasTrending = Boolean(trending?.length);
  const [sorted, setSorted] = useState(0);

  const open = useCallback(
    (item: IUniversalSearchResultItem) => pick({ item, text }),
    [pick, text],
  );

  // Enter pressed before the answer is in opens the answer's first row.
  const wanted = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (wanted.current === undefined || pending) return;
    const isSame = wanted.current === answered;
    wanted.current = undefined;
    const first = support ?? groups[0]?.few[0];
    if (isSame && first) open(first);
  }, [answered, groups, open, pending, support]);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter') wanted.current = undefined;
    else if (pending && !support && !event.nativeEvent.isComposing) {
      event.preventDefault();
      wanted.current = text;
    }
  };

  // Stocks come in pages wherever they are the only rows.
  const isStocksOnly =
    tab === T.MarketStock ||
    (tabs.length === 1 && tabs[0].kind === T.MarketStock);
  const onScroll = (event: UIEvent<HTMLDivElement>) => {
    const { scrollTop, clientHeight, scrollHeight } = event.currentTarget;
    if (
      isStocksOnly &&
      stocks.canLoadMore &&
      !stocks.isLoadingMore &&
      !stocks.isLoadMoreError &&
      scrollTop + clientHeight >= scrollHeight - 200
    ) {
      void stocks.loadMore();
    }
  };

  const retry = (again: () => void) => (
    <Button
      variant="ghost"
      size="sm"
      data-testid={DesktopSearchTestIDs.retry}
      onClick={again}
      {...own}
    >
      {intl.formatMessage({ id: ETranslations.global_retry })}
    </Button>
  );
  const offline = intl.formatMessage({
    id: ETranslations.global_connet_error_try_again,
  });
  const failed = (again: () => void) => (
    <div className="tw:flex tw:flex-col tw:items-center tw:gap-2 tw:py-4 tw:text-muted-foreground">
      {offline}
      {retry(again)}
    </div>
  );
  const stocksEnd = () => {
    if (!isStocksOnly) return null;
    let end: ReactNode = null;
    if (stocks.isLoadingMore) end = <Spinner />;
    else if (stocks.isLoadMoreError) end = retry(() => void stocks.loadMore());
    else if (tab !== ALL && !stocks.canLoadMore) {
      end = <Separator className="tw:w-24!" />;
    }
    return end ? (
      <div className="tw:flex tw:justify-center tw:py-4">{end}</div>
    ) : null;
  };
  const rowsOf = ({ kind, items, few }: IGroup, isAlone: boolean) => {
    const shown = isAlone ? items : few;
    if (kind === T.MarketStock) {
      if (stocks.isError) {
        return failed(() => void stocks.refresh());
      }
      return (
        <>
          <StockTable
            title={isAlone ? undefined : nameOf(kind)}
            items={stocks.items.slice(0, shown.length)}
            open={open}
          />
          {stocksEnd()}
        </>
      );
    }
    if (kind === T.V2MarketToken) {
      return (
        <TokenTable
          title={isAlone ? undefined : nameOf(kind)}
          items={shown}
          open={open}
          onSort={() => setSorted((times) => times + 1)}
          trade={search.isMatched ? !isAlone : false}
        />
      );
    }
    return (
      <ItemRows
        items={shown}
        aggregates={aggregates?.allAggregateTokenMap}
        open={open}
      />
    );
  };

  // The text being looked up.
  const [looking, setLooking] = useState<string>();
  const isLooking = looking === text;
  const notSearched = (
    <p className="tw:px-2 tw:pt-2.5 tw:pb-1 tw:text-muted-foreground">
      {intl.formatMessage({
        id: ETranslations.universal_search_not_searched__desc,
      })}
    </p>
  );
  const noResults = (
    <Empty className="tw:h-full">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Glyph name="search" />
        </EmptyMedia>
        <EmptyTitle>
          {intl.formatMessage({ id: ETranslations.global_no_results })}
        </EmptyTitle>
        <EmptyDescription>
          {intl.formatMessage({
            id: ETranslations.global_search_no_results_desc,
          })}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
  const nothing = () => {
    // Text that may be a private key is not searched; only a press looks it up, or takes it to the web.
    if (secret && !isLookedUp) {
      const web: IUniversalSearchResultItem = {
        type: T.Dapp,
        payload: {
          dappId: SEARCH_ITEM_ID,
          name: `${intl.formatMessage({
            id: ETranslations.explore_search_placeholder,
          })} "${text}"`,
          url: uriUtils.buildGoogleSearchUrl(text),
          logo: GOOGLE_LOGO_URL,
          description: '',
          networkIds: [],
          tags: [],
        },
      };
      return (
        <>
          {notSearched}
          <CommandGroup>
            <CommandItem
              value="look-up"
              data-testid={DesktopSearchTestIDs.lookUp}
              disabled={isLooking}
              onSelect={() => {
                setLooking(text);
                search
                  .lookUp()
                  .catch((error) => {
                    // Said here, once, and only of the text still there.
                    errorToastUtils.toastIfErrorDisable(error);
                    if (!search.isStill(text)) return;
                    Toast.error({
                      title: intl.formatMessage({
                        id: ETranslations.token_selector_search_failed__title,
                      }),
                    });
                  })
                  .finally(() => setLooking(undefined));
              }}
            >
              <Line
                media={isLooking ? <Spinner /> : <Glyph name="search" />}
                title={intl.formatMessage({
                  id: ETranslations.universal_search_look_up_by_address__action,
                })}
                note={accountUtils.shortenAddress({ address: text })}
              />
            </CommandItem>
            {!kinds?.length || kinds.includes(T.Dapp) ? (
              <ItemRow
                item={web}
                onOpen={() => pick({ item: web, text, hex64: text })}
              />
            ) : null}
          </CommandGroup>
        </>
      );
    }
    return support ? null : noResults;
  };

  // A table names itself: by its kind among the others, by its tab on its own.
  const isTabled = (kind: IKind) =>
    kind === T.V2MarketToken || (kind === T.MarketStock && !stocks.isError);
  const content = () => {
    if (!text) {
      if (isTravel()) return noResults;
      return (
        <>
          {trending ? null : <Waiting />}
          {isTrendingError ? failed(askAgain) : null}
          {hasTrending ? (
            <CommandGroup>
              <TokenTable
                title={intl.formatMessage({
                  id: ETranslations.market_trending,
                })}
                items={trending ?? []}
                open={open}
                trending
              />
            </CommandGroup>
          ) : null}
        </>
      );
    }
    if (alone) {
      const isTable = isTabled(alone.kind);
      return (
        <CommandGroup
          key={`${tab}:${answered ?? ''}`}
          heading={isTable ? undefined : nameOf(alone.kind)}
        >
          {rowsOf(alone, true)}
        </CommandGroup>
      );
    }
    return (
      <>
        {isLookedUp && groups.length ? notSearched : null}
        {support ? (
          <CommandGroup heading={nameOf(T.CustomerSupport)}>
            <ItemRow item={support} onOpen={() => open(support)} />
          </CommandGroup>
        ) : null}
        {pending ? <Waiting /> : null}
        {groups.map((group) => (
          <CommandGroup
            key={group.kind}
            heading={isTabled(group.kind) ? undefined : nameOf(group.kind)}
          >
            {rowsOf(group, false)}
            {group.more ? (
              <MoreRow
                id={`more:${group.kind}`}
                onOpen={() => setChosen(group.kind)}
              />
            ) : null}
          </CommandGroup>
        ))}
        {!pending && !groups.length ? nothing() : null}
      </>
    );
  };

  // What a screen reader is told when there is no row to read.
  const said = () => {
    if (text ? !pending && stocks.isError : isTrendingError) return offline;
    const isNothing =
      text &&
      !pending &&
      !groups.length &&
      !support &&
      !(secret && !isLookedUp);
    return isNothing
      ? intl.formatMessage({ id: ETranslations.global_no_results })
      : '';
  };

  return (
    <TipGroup>
      <Rows
        list={list}
        start={[answered, hasTrending, isLookedUp, sorted, tab].join()}
        loaded={stocks.items}
        label={intl.formatMessage({ id: ETranslations.global_search })}
        onKeyDown={onKeyDown}
      >
        <Field query={query} setQuery={change} />
        <CommandSeparator alwaysRender className={EDGE} />
        <CommandList
          ref={list}
          data-ws-results=""
          className={`tw:max-h-none tw:min-h-0 tw:flex-1 tw:[&>[cmdk-list-sizer]]:min-h-full tw:[&>[cmdk-list-sizer]]:pb-2 ${
            // With no kinds under it the list runs to the window's own edge.
            text ? '' : 'tw:-mb-2'
          }`}
          aria-busy={pending}
          onScroll={onScroll}
        >
          {content()}
        </CommandList>
        {text ? (
          <>
            <CommandSeparator alwaysRender className={EDGE} />
            {/* A little past its own edge, so that the ring of a focused kind is whole. */}
            <div className="tw:-mx-1 tw:-mb-1 tw:no-scrollbar tw:shrink-0 tw:overflow-x-auto tw:px-1 tw:pt-2 tw:pb-1">
              <ToggleGroup
                spacing={1}
                value={[tab]}
                // One is always chosen: pressing it again changes nothing.
                onValueChange={([next]) => next && !pending && setChosen(next)}
                {...own}
              >
                {[ALL, ...kindsShown].map((kind) => (
                  <ToggleGroupItem
                    key={kind}
                    value={kind}
                    data-testid={DesktopSearchTestIDs.kind(kind)}
                    aria-disabled={pending && kind !== ALL}
                    className="tw:px-2 tw:font-normal tw:text-muted-foreground tw:aria-disabled:pointer-events-none tw:aria-pressed:text-foreground"
                  >
                    {kind === ALL
                      ? intl.formatMessage({ id: ETranslations.global_all })
                      : nameOf(kind as IKind)}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
          </>
        ) : null}
        {/* There before its words are, or they would not be read out. */}
        <div role="status" className="tw:sr-only">
          {said()}
        </div>
      </Rows>
    </TipGroup>
  );
}
