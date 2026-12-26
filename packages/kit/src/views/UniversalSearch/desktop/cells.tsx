// What a row is made of, all of it shadcn's: Item with its media, title, description and actions, Avatar,
// Badge, Toggle and Button. Only the figures' formatting and what a press does are the app's.
/* oxlint-disable onekey/require-testid -- shadcn's Button is a DOM element: its test id is data-testid. */
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode, SyntheticEvent } from 'react';

import { useCommandState } from 'cmdk';
import { useIntl } from 'react-intl';

import { Icon, useClipboard } from '@onekeyhq/components';
import type { IKeyOfIcons } from '@onekeyhq/components';
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Tip } from '@onekeyhq/components/src/desktop/tip';
import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarImage,
} from '@onekeyhq/components/src/desktop/ui/avatar';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import { CommandShortcut } from '@onekeyhq/components/src/desktop/ui/command';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from '@onekeyhq/components/src/desktop/ui/item';
import { Toggle } from '@onekeyhq/components/src/desktop/ui/toggle';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  ECopyFrom,
  EWatchlistFrom,
} from '@onekeyhq/shared/src/logger/scopes/dex';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';

import { useNetworkLogoUri } from '../../../hooks/useNetworkLogoUri';
import {
  usePerpsStarV2Checked,
  useStarV2Checked,
} from '../../Market/components/MarketStarV2';

import { APP_ICONS } from './appIcons';
import { Change } from './figures';
import { DesktopSearchTestIDs } from './testIDs';
import { isTravel } from './useResults';

// A button inside a row answers for itself, never for the row around it.
export const own = {
  onKeyDown: (event: SyntheticEvent & { key: string }) => {
    if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
  },
};

// Which row the buttons in it belong to. Tab goes from the field to the selected row's own, never to another's.
export const RowId = createContext('');
export const useRowTab = () => {
  const id = useContext(RowId);
  return useCommandState(({ value }) => value === id.trim()) ? 0 : -1;
};

// One line of text; when it does not fit, resting on it says all of it.
function Cut({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [whole, setWhole] = useState('');
  useEffect(() => {
    const line = ref.current;
    if (!line) return undefined;
    // It also reports the first size.
    const room = new ResizeObserver(() =>
      setWhole(
        line.scrollWidth > line.clientWidth ? (line.textContent ?? '') : '',
      ),
    );
    room.observe(line);
    return () => room.disconnect();
  }, [children]);
  return (
    <Tip label={whole} side="top" disabled={!whole}>
      <span ref={ref} className="tw:block tw:min-w-0 tw:truncate">
        {children}
      </span>
    </Tip>
  );
}

// One of the app's icons, by the name a result brings; one that has no Central drawing yet is the app's own.
export const AppIcon = ({
  name,
  className,
}: {
  name: string;
  className?: string;
}) => {
  const drawing = APP_ICONS[name];
  return drawing ? (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{ __html: drawing }}
    />
  ) : (
    <Icon name={name as IKeyOfIcons} size="$4.5" color="$iconSubdued" />
  );
};

// The network's badge stands in a hole in the picture, 1 wider than itself: a ring in the window's color would show on
// its glass and on the selected row.
const CUT =
  'tw:mask-[radial-gradient(circle_at_19px_19px,transparent_7.75px,black_8.25px)]';

// A row's right end: a figure, then its change in a width of its own, so that the figures line up.
export const Figures = ({
  children,
  change,
}: {
  children: ReactNode;
  change?: { value?: number };
}) => (
  <CommandShortcut className="tw:flex tw:shrink-0 tw:items-center tw:gap-2 tw:text-sm tw:tracking-normal tw:text-foreground tw:tabular-nums">
    <span>{children}</span>
    {change ? (
      <span className="tw:w-17 tw:text-right">
        <Change value={change.value} />
      </span>
    ) : null}
  </CommandShortcut>
);

export function Picture({
  sources,
  name,
  networkId,
  square,
}: {
  sources: Array<string | undefined>;
  name: string;
  networkId?: string;
  square?: boolean;
}) {
  const all = [...new Set(sources.filter(Boolean))];
  const [at, setAt] = useState(0);
  const network = useNetworkLogoUri({ networkId });
  const [isIn, setIsIn] = useState(false);
  const shape = square ? 'tw:rounded-sm tw:after:rounded-sm' : undefined;
  const picture = (
    // Until the picture is in, its place is as grey as the waiting line it follows.
    <Avatar
      size="sm"
      className={`tw:size-5.5! ${shape ?? ''} ${isIn ? '' : 'tw:bg-muted'} ${network ? CUT : ''}`}
    >
      <AvatarImage
        src={all[at]}
        alt=""
        className={shape}
        onLoadingStatusChange={(status) => {
          setIsIn(status === 'loaded');
          if (status === 'error' && at < all.length - 1) setAt(at + 1);
        }}
      />
      {/* A picture on its way never flashes its letter first. */}
      <AvatarFallback
        delay={600}
        className={`tw:bg-transparent ${shape ?? ''}`}
      >
        {name.trim().slice(0, 1).toUpperCase()}
      </AvatarFallback>
    </Avatar>
  );
  if (!network) return picture;
  // Rows of one token on several networks differ only here, so the badge also says which.
  const where = networkId
    ? networkUtils.getLocalNetworkInfo(networkId)?.name
    : undefined;
  return (
    <span className="tw:relative tw:flex">
      {picture}
      <AvatarBadge
        role={where ? 'img' : undefined}
        aria-label={where}
        className="tw:-right-1 tw:-bottom-1 tw:size-3.5 tw:bg-transparent tw:ring-0"
      >
        <img src={network} alt="" className="tw:size-full tw:rounded-full" />
      </AvatarBadge>
    </span>
  );
}

// Actions wait for the row to be the selected one, which it also is under the pointer. They come and go with its color,
// at once: a fade would leave them behind on the rows the pointer has left. A finger never rests on a row, so on a touch
// screen they are always there.
const WAITS =
  'tw:opacity-0 tw:pointer-coarse:opacity-100 tw:focus-visible:opacity-100 tw:group-data-[selected=true]/command-item:opacity-100';

function Star({
  checked,
  disabled,
  onPress,
}: {
  checked: boolean;
  disabled?: boolean;
  onPress: () => unknown;
}) {
  const intl = useIntl();
  const tabIndex = useRowTab();
  const label = intl.formatMessage({
    id: checked
      ? ETranslations.market_remove_from_favorites
      : ETranslations.market_add_to_favorites,
  });
  return (
    <Tip label={label} side="top">
      {/* It answers in the whole height of the row, but no wider than itself: beside it a press opens the row.
          Pressed, it gives in place, as Button does. */}
      <Toggle
        size="sm"
        data-testid={DesktopSearchTestIDs.star}
        aria-label={label}
        pressed={checked}
        tabIndex={tabIndex}
        // Not `disabled` while it saves: the keyboard would fall off it.
        aria-disabled={disabled}
        className={`tw:relative tw:size-6 tw:min-w-6 tw:p-0 tw:before:absolute tw:before:inset-x-0 tw:before:-inset-y-1.5 tw:transition-[scale] tw:duration-150 tw:ease-out tw:motion-safe:active:scale-(--ws-press) tw:aria-pressed:bg-transparent tw:aria-pressed:opacity-100 ${WAITS}`}
        onPressedChange={() => {
          if (!disabled) void onPress();
        }}
        onClick={(event) => event.stopPropagation()}
        {...own}
      >
        <Glyph name={checked ? 'starOn' : 'star'} />
      </Toggle>
    </Tip>
  );
}

const canStar = () => !isTravel();

type IStar = Omit<Parameters<typeof useStarV2Checked>[0], 'from'>;
function MarketStarButton(props: IStar) {
  return (
    <Star {...useStarV2Checked({ ...props, from: EWatchlistFrom.Search })} />
  );
}
export const MarketStar = (props: IStar) =>
  canStar() ? <MarketStarButton {...props} /> : null;

function PerpsStarButton({ coin }: { coin: string }) {
  return <Star {...usePerpsStarV2Checked({ perpsCoin: coin })} />;
}
export const PerpsStar = ({ coin }: { coin: string }) =>
  canStar() ? <PerpsStarButton coin={coin} /> : null;

const shortContract = (address: string) =>
  accountUtils.shortenAddress({
    address,
    leadingLength: 6,
    trailingLength: 4,
  });

// The contract, shortened; pressing it copies all of it.
export function CopyContract({ address }: { address: string }) {
  const intl = useIntl();
  const { copyText } = useClipboard();
  const tabIndex = useRowTab();
  const label = intl.formatMessage({ id: ETranslations.global_copy_address });
  return (
    <Tip label={label} side="top">
      <Button
        variant="link"
        size="xs"
        className="tw:relative tw:-ml-1 tw:h-auto tw:shrink-0 tw:p-0 tw:font-normal tw:before:absolute tw:before:-inset-x-1 tw:before:-inset-y-2 tw:text-muted-foreground tw:hover:text-foreground"
        data-testid={DesktopSearchTestIDs.copyContract}
        aria-label={`${label} ${shortContract(address)}`}
        tabIndex={tabIndex}
        onClick={(event) => {
          event.stopPropagation();
          defaultLogger.dex.actions.dexCopyCA({
            copyFrom: ECopyFrom.Search,
            copiedContent: address,
          });
          copyText(address);
        }}
        {...own}
      >
        {shortContract(address)}
        <span className={`tw:flex ${WAITS}`}>
          <Glyph name="copy" />
        </span>
      </Button>
    </Tip>
  );
}

// An icon that says something about the name beside it.
export const Mark = ({
  name,
  label,
  className,
}: {
  name: string;
  label: string;
  className?: string;
}) => (
  <Tip label={label} side="top">
    <span
      role="img"
      aria-label={label}
      className={className ?? 'tw:text-muted-foreground'}
    >
      <AppIcon name={name} className="tw:size-3.5" />
    </span>
  </Tip>
);

// shadcn's Item on one line: picture, name, what tells it apart in grey, then what can be done with it.
export const Line = ({
  media,
  title,
  marks,
  note,
  code,
  actions,
}: {
  media: ReactNode;
  title: ReactNode;
  marks?: ReactNode;
  note?: ReactNode;
  // Never shortened to make room.
  code?: ReactNode;
  actions?: ReactNode;
}) => (
  <Item
    size="sm"
    className="tw:min-w-0 tw:flex-1 tw:flex-nowrap tw:gap-3 tw:border-0 tw:p-0"
  >
    <ItemMedia
      variant="icon"
      className="tw:size-5.5 tw:translate-y-0! tw:self-center! tw:text-muted-foreground"
    >
      {media}
    </ItemMedia>
    <ItemContent className="tw:min-w-0 tw:flex-row tw:items-center tw:gap-3">
      <ItemTitle className="tw:flex tw:max-w-3/4 tw:min-w-0 tw:shrink-0 tw:gap-1.5 tw:font-normal">
        <Cut>{title}</Cut>
        {marks}
      </ItemTitle>
      {note ? (
        <ItemDescription className="tw:block tw:min-w-0">
          <Cut>{note}</Cut>
        </ItemDescription>
      ) : null}
      {code}
      {/* Right after what they act on, not at the column's far end; closer to a contract, which already
          leaves room for its copy icon. */}
      {actions ? (
        <ItemActions className="tw:-mr-1 tw:-ml-1.5 tw:gap-1 tw:[button+&]:-ml-2.5">
          {actions}
        </ItemActions>
      ) : null}
    </ItemContent>
  </Item>
);
