// PROTO(wide-sidebar) — the page under the top bar, settled 12-22: four kinds, chosen by what you are doing there, not
// by which module it is in. Grey stand-ins for the content; the widths, the tabs, the opening and going back are real.
//   Browse   look through a list                     one column, 1100
//   Act      watch something and act on it           what you watch, and 360 that stays put for the form
//   Fill     one thing to fill in                    one column, 544, centred
//   Website  any open site (SiteBar.tsx)             edge to edge, it scrolls itself
// Tabs are always in the page, never in the bar: on the same left edge on every page, right above what they switch, and
// they stop under the bar when the page scrolls. The form column comes only with something to watch beside it; when the
// page is under 900 wide it gives way first, to a button at the bottom.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { ReactNode, UIEvent } from 'react';

import {
  ActionList,
  SizableText,
  rootNavigationRef,
} from '@onekeyhq/components';
import { ERootRoutes } from '@onekeyhq/shared/src/routes';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';
import { ETabEarnRoutes } from '@onekeyhq/shared/src/routes/tabEarn';
import { ETabHomeRoutes } from '@onekeyhq/shared/src/routes/tabHome';
import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes/tabMarket';

import { WalletScope } from './Account';
import { Glyph } from './Glyph';

type IKind = 'browse' | 'act' | 'fill' | 'terminal';

const ACT_PAGES: Partial<Record<string, string>> = {
  [ETabMarketRoutes.MarketDetail]: 'Trade',
  [ETabMarketRoutes.MarketDetailV2]: 'Trade',
  [ETabMarketRoutes.MarketNativeDetail]: 'Trade',
  [ETabMarketRoutes.MarketStockDetail]: 'Trade',
  [ETabEarnRoutes.EarnProtocolDetails]: 'Deposit',
  [ETabEarnRoutes.BorrowReserveDetails]: 'Supply',
  [ETabHomeRoutes.TabHomeDustSweep]: 'Convert',
  [ETabHomeRoutes.TabHomeBulkSendAddressesInput]: 'Continue',
  [ETabHomeRoutes.TabHomeBulkSendAmountsInput]: 'Continue',
  [ETabHomeRoutes.TabHomeBulkSendProcess]: 'Continue',
};
// The ones about a list you work through; the others have a price or a rate to watch.
const TASKS = new Set<string>([
  ETabHomeRoutes.TabHomeDustSweep,
  ETabHomeRoutes.TabHomeBulkSendAddressesInput,
  ETabHomeRoutes.TabHomeBulkSendAmountsInput,
  ETabHomeRoutes.TabHomeBulkSendProcess,
]);
const PAGE_TABS: Partial<Record<string, string[]>> = {
  [ETabRoutes.Home]: ['Spot', 'Perps', 'DeFi', 'NFT', 'History'],
  [ETabRoutes.Market]: ['Watchlist', 'Trending', 'Stocks', 'Perps'],
  [ETabRoutes.Swap]: ['Swap', 'Stocks', 'TWAP'],
  [ETabRoutes.Earn]: ['Earn', 'Loans'],
};
const THING_TABS = ['Overview', 'Transactions', 'Holders'];

const open = (tab: ETabRoutes, screen: string, params?: object) =>
  rootNavigationRef.current?.navigate(ERootRoutes.Main, {
    screen: tab,
    params: { screen, params, initial: false },
  });

// Real tokens, so an opened page has a real name.
const TOKENS = [
  ['Tether', 'USDT', '0xdac17f958d2ee523a2206206994597c13d831ec7'],
  ['USD Coin', 'USDC', '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'],
  ['Wrapped Bitcoin', 'WBTC', '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599'],
  ['Chainlink', 'LINK', '0x514910771af9ca656af840dff83e8264ecf986ca'],
  ['Uniswap', 'UNI', '0x1f9840a85d5af5bf1d1762f925bdaddc4201f984'],
  ['Lido Staked Ether', 'stETH', '0xae7ab96520de3a18e5e111b5eaab095312d7fe84'],
] as const;
export const openToken = (index: number) => {
  const [name, symbol, tokenAddress] = TOKENS[index % TOKENS.length];
  open(ETabRoutes.Market, ETabMarketRoutes.MarketDetailV2, {
    network: 'eth',
    tokenAddress,
    pendingMarketAsset: { name, symbol },
  });
};
const openProtocol = () =>
  open(ETabRoutes.Earn, ETabEarnRoutes.EarnProtocolDetails, {
    networkId: 'evm--1',
    symbol: 'ETH',
    provider: 'lido',
    vaultName: 'Lido ETH',
  });
const openReserve = () =>
  open(ETabRoutes.Earn, ETabEarnRoutes.BorrowReserveDetails, {
    networkId: 'evm--1',
    symbol: 'USDC',
    provider: 'aave',
    marketAddress: '0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2',
    reserveAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  });
const OPENS: Partial<Record<string, (index: number) => void>> = {
  'Home/Spot': openToken,
  'Market/Watchlist': openToken,
  'Market/Trending': openToken,
  'Earn/Earn': openProtocol,
  'Earn/Loans': openReserve,
};

function Block({
  w = '100%',
  h,
  r = 8,
}: {
  w?: number | string;
  h?: number | string;
  r?: number;
}) {
  return (
    <span
      className="ws-block"
      style={{ width: w, height: h, borderRadius: r }}
    />
  );
}

function Rows({
  seed,
  count = 18,
  onOpen,
}: {
  seed: number;
  count?: number;
  onOpen?: (index: number) => void;
}) {
  return (
    <div className="ws-rows" aria-hidden={onOpen ? undefined : true}>
      {Array.from({ length: count }, (_, i) => {
        const n = i + seed * 5;
        const line = (
          <>
            <Block w={36} h={36} r={18} />
            <Block w={96 + ((n * 37) % 80)} h={14} r={4} />
            <span className="ws-page-gap" />
            <Block w={56 + ((n * 23) % 40)} h={14} r={4} />
          </>
        );
        return onOpen ? (
          <button
            key={i}
            type="button"
            className="ws-line"
            aria-label={`Open item ${i + 1}`}
            onClick={() => onOpen(i)}
          >
            {line}
          </button>
        ) : (
          <div key={i} className="ws-line">
            {line}
          </div>
        );
      })}
    </div>
  );
}

function Tabs({
  tabs,
  selected,
  onSelect,
}: {
  tabs: string[];
  selected: number;
  onSelect: (index: number) => void;
}) {
  return (
    <div className="ws-tab-strip">
      <div className="ws-tab-strip-in" role="tablist">
        {tabs.map((label, i) => (
          <button
            key={label}
            type="button"
            role="tab"
            className="ws-page-tab"
            aria-selected={i === selected}
            onClick={() => onSelect(i)}
          >
            <SizableText size="$bodyMdMedium" color="inherit" userSelect="none">
              {label}
            </SizableText>
          </button>
        ))}
      </div>
    </div>
  );
}

// The real pages the wallet's "more" leads to. Bulk send is left out: signed out, the real page under this one asks
// to sign in.
const MORE = [
  [
    'Approval list',
    'ShieldCheckDoneOutline',
    ETabHomeRoutes.TabHomeApprovalList,
  ],
  ['Convert small balances', 'BroomOutline', ETabHomeRoutes.TabHomeDustSweep],
] as const;

function Total({ more }: { more?: boolean }) {
  return (
    <div className="ws-total" data-scoped={more ? '' : undefined}>
      {more ? <WalletScope /> : null}
      <Block w={220} h={44} />
      <div className="ws-pills">
        {[0, 1, 2].map((i) => (
          <Block key={i} w={96} h={36} r={18} />
        ))}
        {more ? (
          <button
            type="button"
            className="ws-more"
            aria-label="More"
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              ActionList.show({
                title: '',
                triggerPosition: { x: box.left, y: box.bottom + 4 },
                items: MORE.map(([label, icon, screen]) => ({
                  label,
                  icon,
                  onPress: () => open(ETabRoutes.Home, screen, {}),
                })),
              });
            }}
          >
            <Glyph name="more" />
          </button>
        ) : (
          <Block w={96} h={36} r={18} />
        )}
      </div>
    </div>
  );
}

// What you do: the form, or for a task its summary, with the page's one main button at the end.
function Do({ task }: { task?: boolean }) {
  return (
    <div className="ws-form" aria-hidden="true">
      {task ? (
        [120, 88, 104, 72].map((w) => (
          <div key={w} className="ws-pair">
            <Block w={w} h={14} r={4} />
            <Block w={64} h={14} r={4} />
          </div>
        ))
      ) : (
        <>
          <Block h={36} r={18} />
          <Block h={112} r={16} />
          <Block h={112} r={16} />
        </>
      )}
      <span className="ws-block ws-main" />
    </div>
  );
}

function Act({ tabs, task }: { tabs?: ReactNode; task?: boolean }) {
  return (
    <div className="ws-act">
      <div className="ws-look">
        {task ? null : (
          <div className="ws-thing" aria-hidden="true">
            <Block w={160} h={36} />
            <Block h={400} r={12} />
          </div>
        )}
        {tabs}
        <Rows seed={task ? 3 : 1} />
      </div>
      <aside className="ws-do">
        <Do task={task} />
      </aside>
    </div>
  );
}

// Where each page was left, so coming back to it is coming back to the same spot.
const LEFT_AT = new Map<string, { tab: number; top: number }>();

export function PageBody({
  page,
  detail,
  detailKey,
}: {
  page: string;
  detail?: string;
  detailKey?: string;
}) {
  const id = detailKey ?? page;
  const [tab, setTab] = useState(() => LEFT_AT.get(id)?.tab ?? 0);
  const [formOpen, setFormOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const doRef = useRef<HTMLDivElement>(null);

  const tabs = detail ? undefined : PAGE_TABS[page];
  const tabName = tabs?.[tab] ?? '';
  const action = detail ? ACT_PAGES[detail] : undefined;
  let kind: IKind = 'browse';
  if (action || (page === ETabRoutes.Swap && tabName === 'Stocks')) {
    kind = 'act';
  } else if (!detail && page === ETabRoutes.Swap) {
    kind = 'fill';
  } else if (!detail && page === ETabRoutes.Perp) {
    kind = 'terminal';
  }

  useLayoutEffect(() => {
    const top = LEFT_AT.get(id)?.top;
    if (top && ref.current) ref.current.scrollTop = top;
  }, [id]);

  // Attributes rather than state: scrolling never re-renders the page. The line under the bar moves under the tabs once
  // they have stopped there, so there is only ever one.
  const mark = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    LEFT_AT.set(id, { tab: LEFT_AT.get(id)?.tab ?? 0, top: el.scrollTop });
    const strip = el.querySelector('.ws-tab-strip');
    const scrolled = el.scrollTop > 0;
    const stuck =
      scrolled &&
      strip !== null &&
      strip.getBoundingClientRect().top <= el.getBoundingClientRect().top + 0.5;
    strip?.toggleAttribute('data-stuck', stuck);
    // Tabs over one column leave the rest of the bar's edge without a line, so there the bar keeps its own.
    const covers = stuck && strip?.parentElement === el;
    el.parentElement?.toggleAttribute('data-scrolled', scrolled && !covers);
  }, [id]);
  useLayoutEffect(mark, [mark, tab]);
  const onScroll = useCallback(
    (event: UIEvent<HTMLDivElement>) => {
      if (event.target === event.currentTarget) mark();
    },
    [mark],
  );

  // Switching with the tabs stopped under the bar starts the new list at its top and leaves the tabs where they are.
  const select = useCallback(
    (index: number) => {
      const el = ref.current;
      const strip = el?.querySelector<HTMLElement>('.ws-tab-strip');
      const before = strip?.previousElementSibling as HTMLElement | null;
      if (el && strip) {
        const base = el.getBoundingClientRect().top;
        const rest = before
          ? before.getBoundingClientRect().bottom - base + el.scrollTop
          : 0;
        el.scrollTop = Math.min(el.scrollTop, rest);
      }
      LEFT_AT.set(id, { tab: index, top: el?.scrollTop ?? 0 });
      setTab(index);
    },
    [id],
  );

  useEffect(() => {
    if (!formOpen) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFormOpen(false);
    };
    const onDown = (event: PointerEvent) => {
      if (!doRef.current?.contains(event.target as Node)) setFormOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [formOpen]);

  const strip = tabs ? (
    <Tabs tabs={tabs} selected={tab} onSelect={select} />
  ) : null;
  const isTask = Boolean(detail && TASKS.has(detail));
  let body: ReactNode;
  if (kind === 'terminal') {
    body = (
      <div className="ws-terminal" aria-hidden="true">
        <span className="ws-block ws-terminal-chart" />
        <span className="ws-block ws-terminal-book" />
        <aside className="ws-do">
          <Do />
        </aside>
        <span className="ws-block ws-terminal-orders" />
      </div>
    );
  } else if (kind === 'fill') {
    body = (
      <div className="ws-fill" aria-hidden="true">
        <Block h={148} r={16} />
        <Block h={148} r={16} />
        {tabName === 'TWAP' ? <Block h={96} r={16} /> : null}
        <span className="ws-block ws-main" />
      </div>
    );
  } else if (kind === 'act') {
    body = (
      <Act
        task={isTask}
        tabs={
          detail && !isTask ? (
            <Tabs tabs={THING_TABS} selected={tab} onSelect={select} />
          ) : null
        }
      />
    );
  } else {
    body = (
      <div className="ws-browse">
        {!detail && page === ETabRoutes.Discovery ? (
          <div className="ws-start" aria-hidden="true">
            <Block h={48} r={24} />
          </div>
        ) : null}
        {detail === ETabHomeRoutes.TabHomeApprovalList ? (
          <div className="ws-pair" aria-hidden="true">
            <Block w={160} h={14} r={4} />
            <Block w={96} h={36} r={18} />
          </div>
        ) : null}
        <Rows
          key={tab}
          seed={tab}
          onOpen={detail ? undefined : OPENS[`${page}/${tabName}`]}
        />
      </div>
    );
  }

  return (
    <>
      <div ref={ref} className="ws-scroll" onScroll={onScroll}>
        {!detail && (page === ETabRoutes.Home || page === ETabRoutes.Earn) ? (
          <Total more={page === ETabRoutes.Home} />
        ) : null}
        {strip}
        {body}
      </div>
      {kind === 'act' || kind === 'terminal' ? (
        <div ref={doRef} className="ws-do-bar">
          {formOpen ? (
            <div className="ws-do-pop">
              <Do task={isTask} />
            </div>
          ) : null}
          <button
            type="button"
            className="ws-do-button"
            aria-expanded={formOpen}
            onClick={() => setFormOpen((value) => !value)}
          >
            <SizableText size="$bodyLgMedium" color="inherit" userSelect="none">
              {action ?? 'Trade'}
            </SizableText>
          </button>
        </div>
      ) : null}
    </>
  );
}
