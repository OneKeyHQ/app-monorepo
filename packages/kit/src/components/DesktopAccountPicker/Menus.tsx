// The picker's menus: an account's, a wallet's or device's, what can be added to a device, and what is done with all the
// accounts of a wallet. One menu serves them all, beside whatever asked for it. What is in them comes from MenuSource.tsx.
import { Fragment, useCallback, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Badge } from '@onekeyhq/components/src/desktop/ui/badge';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@onekeyhq/components/src/desktop/ui/dropdown-menu';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';

import { useSelectedAccount } from '../../states/jotai/contexts/accountSelector';

import { leaveFor } from './leave';
import { glyphOf, isDestructive, startsPart } from './menuItems';
import {
  AccountsSource,
  AddsSource,
  PersonSource,
  WalletSource,
} from './MenuSource';
import { sayError } from './sayError';
import { AccountPickerTestIDs } from './testIDs';

import type { IEntry } from './menuItems';
import type { IGroup, IPerson } from './types';

type ISpot = { getBoundingClientRect: () => DOMRect };
// What of a wallet is meant: itself, the device it stands for, its accounts, or what can be added to the device.
type ILevel = 'wallet' | 'device' | 'accounts' | 'adds';
export type IAsk = {
  group: IGroup;
  person?: IPerson;
  level?: ILevel;
  // Where the menu opens; without it the account's address is copied, with no menu.
  spot?: ISpot;
};
export const askKeyOf = ({ group, person, level = 'wallet' }: IAsk) =>
  person?.key ?? `${level}:${group.id}`;

// Where a menu opens for a right-click.
export const spotAt = ({
  clientX,
  clientY,
}: {
  clientX: number;
  clientY: number;
}): ISpot => ({
  getBoundingClientRect: () => new DOMRect(clientX, clientY, 0, 0),
});

const BESIDE = {
  side: 'right',
  align: 'start',
  sideOffset: 8,
  alignOffset: -4,
} as const;
const UNDER = { side: 'bottom', align: 'end', sideOffset: 4 } as const;
const PLACES = {
  // Beside the list, level with the row, so it does not cover what it is about.
  wallet: BESIDE,
  device: BESIDE,
  accounts: UNDER,
  adds: { ...UNDER, align: 'start' },
} as const;
const AT_POINT = { sideOffset: 2, alignOffset: 0 } as const;

// It stays open, to show what was set.
function Tick({ entry }: { entry: IEntry }) {
  const [on, setOn] = useState(Boolean(entry.checked));
  return (
    <DropdownMenuCheckboxItem
      data-testid={AccountPickerTestIDs.menuItem(entry.id)}
      checked={on}
      onCheckedChange={(next) => {
        setOn(next);
        entry.onTick?.(next).catch((error: unknown) => {
          setOn(!next);
          sayError(error);
        });
      }}
      // At an icon's grey the tick is missed, and it is all there is to see.
      className="tw:[&>[data-slot$=indicator]_svg]:text-foreground!"
    >
      <Glyph name={glyphOf(entry)} />
      {entry.label}
    </DropdownMenuCheckboxItem>
  );
}

type IGo = (entry: IEntry) => void;

function MenuItem({ entry, go }: { entry: IEntry; go: IGo }) {
  const glyph = <Glyph name={glyphOf(entry)} />;
  if (entry.sub) {
    return (
      <DropdownMenuSub>
        <DropdownMenuSubTrigger
          data-testid={AccountPickerTestIDs.menuItem(entry.id)}
        >
          {glyph}
          {entry.label}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="tw:w-48">
          {entry.sub.map((one) => (
            <MenuItem key={one.label} entry={one} go={go} />
          ))}
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    );
  }
  if (entry.checked !== undefined) return <Tick entry={entry} />;
  return (
    <DropdownMenuItem
      data-testid={AccountPickerTestIDs.menuItem(entry.id)}
      variant={isDestructive(entry) ? 'destructive' : 'default'}
      disabled={entry.disabled}
      onClick={() => go(entry)}
    >
      {glyph}
      {entry.label}
      {entry.badge ? (
        <Badge variant="secondary" className="tw:ml-auto">
          {entry.badge}
        </Badge>
      ) : null}
    </DropdownMenuItem>
  );
}

function Sources({
  asked: { group, person, level = 'wallet' },
  num,
  networkId,
  onRead,
}: {
  asked: IAsk;
  num: number;
  networkId?: string;
  onRead: (entries: IEntry[]) => void;
}) {
  const { wallet, device } = group;
  const allNetworks = Boolean(
    !person?.account && networkId && networkUtils.isAllNetwork({ networkId }),
  );
  if (person) {
    return (
      <PersonSource
        group={group}
        person={person}
        networkId={networkId}
        allNetworks={allNetworks}
        onRead={onRead}
      />
    );
  }
  const shared = { wallet, device, onRead };
  if (level === 'adds') return <AddsSource {...shared} />;
  if (level === 'accounts') {
    return (
      <AccountsSource
        {...shared}
        num={num}
        networkId={networkId}
        allNetworks={allNetworks}
      />
    );
  }
  return <WalletSource {...shared} />;
}

// `leave` is called before something of the app's own opens over the picker.
export function useMenus({
  num,
  networkId: asksFor,
  leave,
}: {
  num: number;
  // The network the list is for, where that is not the one that is on.
  networkId?: string;
  leave: () => void;
}) {
  const [asked, setAsked] = useState<IAsk & { id: number }>();
  const [entries, setEntries] = useState<IEntry[]>();
  const [open, setOpen] = useState(false);
  const { selectedAccount } = useSelectedAccount({ num });
  const latestLeave = useRef(leave);
  latestLeave.current = leave;

  const go = useCallback((entry: IEntry) => {
    if (entry.stays) entry.run?.();
    else leaveFor(latestLeave.current, () => entry.run?.());
  }, []);
  const spot = asked?.spot;
  // The one it opened from, as long as it is open.
  const from = useRef<ISpot>(undefined);
  from.current = open ? spot : undefined;
  const asks = useRef(0);
  const ask = useCallback((next: IAsk) => {
    // Pressed again, its button closes it.
    if (next.spot instanceof Element && next.spot === from.current) {
      setOpen(false);
      return;
    }
    asks.current += 1;
    setEntries(undefined);
    setAsked({ ...next, id: asks.current });
    setOpen(Boolean(next.spot));
  }, []);
  const onRead = useCallback(
    (next: IEntry[]) => {
      setEntries(next);
      if (spot) return;
      const copy = next.find(({ id }) => id === 'copy');
      if (copy) go(copy);
    },
    [go, spot],
  );

  // It stays when the menu has closed: what was pressed may still be at work.
  const source = asked ? (
    <Sources
      key={asked.id}
      asked={asked}
      num={num}
      networkId={asksFor || selectedAccount.networkId}
      onRead={onRead}
    />
  ) : null;

  const isOpen = open && Boolean(entries?.length);
  const level = asked?.level ?? 'wallet';
  const ofWallet = !asked?.person;
  const lines: ReactNode = entries?.map((entry, index) => (
    <Fragment key={entry.id === 'other' ? entry.label : entry.id}>
      {startsPart(entry, entries[index - 1], ofWallet) ? (
        <DropdownMenuSeparator />
      ) : null}
      <MenuItem entry={entry} go={go} />
    </Fragment>
  ));
  // Inside what it opens from, so that one stays open under it.
  const menu = (
    <DropdownMenu
      open={isOpen}
      onOpenChange={(next, details) => {
        // One menu serves every button, so to it they are all outside. Closed as this one goes down, it would be opened
        // again as it comes up.
        const { target } = details.event;
        if (
          !next &&
          details.reason === 'outside-press' &&
          spot instanceof Element &&
          target instanceof Node &&
          spot.contains(target)
        ) {
          details.cancel();
          return;
        }
        setOpen(next);
      }}
    >
      <DropdownMenuContent
        anchor={spot}
        {...PLACES[level]}
        // A right-click opens it where it was.
        {...(spot instanceof Element ? {} : AT_POINT)}
        // Wide enough that copying all the addresses, with its badge, stays on one line in English.
        className={level === 'accounts' ? 'tw:w-60' : 'tw:w-52'}
        data-ws-pick-menu=""
      >
        {lines}
      </DropdownMenuContent>
    </DropdownMenu>
  );
  return {
    ask,
    menu,
    source,
    // Whose menu is open.
    asks: isOpen && asked ? askKeyOf(asked) : undefined,
  };
}
export type IMenus = ReturnType<typeof useMenus>;
