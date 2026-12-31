// The accounts: of the wallet on show, or, once something is typed, of all of them, each with its wallet.
/* oxlint-disable onekey/require-testid -- shadcn's Button is a DOM element: its test id is data-testid. */
import { memo } from 'react';
import type { ReactNode } from 'react';

import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import { CommandItem } from '@onekeyhq/components/src/desktop/ui/command';
import { Spinner } from '@onekeyhq/components/src/desktop/ui/spinner';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { AccountAvatar } from '../AccountAvatar';

import { askKeyOf, spotAt } from './Menus';
import { Hits, Lead, More, RowTip, WalletIcon } from './parts';
import { addressBitsOf, bitsOf, wordsOf } from './search';
import { AccountPickerTestIDs } from './testIDs';
import { whereOf } from './walletKind';
import { useWords } from './words';

import type { IGroup, IPerson } from './types';
import type { IPlace } from './usePlace';

type IRow = {
  person: IPerson;
  group: IGroup;
  place: IPlace;
  // What was typed. Then the wallet, which is not on show beside it, is said too.
  words?: string;
};

// Beside the wallets, which are the longer ones: a device's name and which wallet on it. It ends where the
// accounts start when nothing is typed, so the wallets stand on their line.
const NAMES = 'tw:w-41.5 tw:shrink-0';

const shortOf = (address: string) =>
  accountUtils.shortenAddress({ address, leadingLength: 6, trailingLength: 4 });

const ROW = 36;
const TALL = 44;
// What is under its name: what is wrong with it, or its address where one is meant.
const hasMore = ({ person, group, place }: IRow) =>
  Boolean(
    person.noAddress ||
    person.unreadable ||
    person.away ||
    person.found ||
    (person.address && (place.withAddress || group.others)),
  );
export const tallOf = (row: IRow) => (hasMore(row) ? TALL : ROW);

function PersonRowView(props: IRow) {
  const { person, group, place, words } = props;
  const says = words !== undefined;
  const typed = wordsOf(words ?? '');
  const said = useWords();
  const asks = place.asks === askKeyOf({ group, person });
  const { withAddress, editable } = place;
  let address: ReactNode = null;
  if (person.unreadable) {
    const { unreadable } = person;
    address = (
      <button
        type="button"
        data-testid={AccountPickerTestIDs.unavailable}
        className="tw:text-destructive tw:underline-offset-2 tw:hover:underline"
        onClick={(event) => {
          event.stopPropagation();
          place.fix(unreadable);
        }}
      >
        {said.unavailable}
      </button>
    );
  } else if (person.away) {
    address = <span className="ws-pick-caution">{said.notConnected}</span>;
  } else if (person.noAddress) {
    address = <span className="ws-pick-caution">{said.noAddress}</span>;
  } else if (person.address && (withAddress || group.others)) {
    address = shortOf(person.address);
  }
  let end: ReactNode = person.money ? (
    <span className="tw:tabular-nums">{person.money}</span>
  ) : null;
  // Left empty it could be nothing, or still to come, or a mistake. Where the row says why, that is enough.
  if (
    person.unread &&
    !person.noAddress &&
    !person.unreadable &&
    !person.away
  ) {
    end = (
      <>
        {/* As the app writes it. One long dash, under the plus, looks like a button that removes. */}
        <span aria-hidden>--</span>
        <span className="tw:sr-only">{said.noValue}</span>
      </>
    );
  }
  const isBusy = person.creating || place.busy === person.key;
  if (isBusy) {
    end = <Spinner />;
  } else if (person.found && !person.unreadable && !person.away) {
    // Found by one of its addresses: that is what was asked for.
    address = <Hits bits={addressBitsOf(person.found, typed)} />;
  }
  return (
    <RowTip
      label={says ? `${person.name} · ${whereOf(group)}` : person.name}
      disabled={asks}
    >
      {(row) => (
        <CommandItem
          {...row}
          value={person.key}
          data-testid={AccountPickerTestIDs.account(person.key)}
          data-asks={asks ? '' : undefined}
          aria-current={person.current ? 'true' : undefined}
          className={`tw:gap-3 tw:py-0 tw:[&>svg:last-child]:hidden ${hasMore(props) ? 'tw:h-11' : 'tw:h-9'}`}
          onSelect={() => place.pick(person)}
          onContextMenu={(event) => {
            event.preventDefault();
            if (editable && !isBusy && !person.needsAddress) {
              place.ask({ group, person, spot: spotAt(event) });
            }
          }}
        >
          <Lead>
            {/* As in the sidebar, without its wallet on it: that one is right by it. */}
            <AccountAvatar
              size="small"
              borderRadius="$1"
              dbAccount={person.account}
              indexedAccount={person.indexedAccount}
              networkId={person.account ? person.avatarNetworkId : undefined}
            />
          </Lead>
          {/* Found in many wallets, these stand in one column of their own. */}
          <span
            className={`tw:flex tw:min-w-0 tw:flex-col ${says ? NAMES : ''}`}
          >
            <span className="tw:flex tw:min-w-0 tw:items-center tw:gap-1">
              <span data-name className="tw:min-w-0 tw:truncate">
                {says ? (
                  <Hits bits={bitsOf(person.name, typed)} />
                ) : (
                  person.name
                )}
              </span>
            </span>
            {address ? (
              <span className="tw:truncate tw:text-xs tw:text-muted-foreground tw:tabular-nums">
                {address}
              </span>
            ) : null}
          </span>
          {says ? (
            <span className="tw:flex tw:min-w-0 tw:items-center tw:gap-1 tw:text-xs tw:text-muted-foreground">
              <span className="tw:flex tw:size-4 tw:shrink-0 tw:items-center tw:justify-center">
                <WalletIcon wallet={group.wallet} size="small" />
              </span>
              <span data-name className="tw:truncate">
                <Hits bits={bitsOf(whereOf(group), typed)} />
              </span>
            </span>
          ) : null}
          {/* The amounts stand at the edge, and make room there for what is done with the one in hand. */}
          <span className="tw:ml-auto tw:flex tw:shrink-0 tw:items-center tw:gap-1.5">
            {end}
            {editable && !person.needsAddress && !isBusy ? (
              <More
                name={person.name}
                open={asks}
                className="ws-pick-do tw:relative tw:-mr-1"
                onAsk={(spot) => place.ask({ group, person, spot })}
              />
            ) : null}
            {/* Until it has an address there is nothing to do with it but make one. */}
            {editable && person.needsAddress && !isBusy ? (
              <Button
                variant="ghost"
                size="icon-xs"
                data-testid={AccountPickerTestIDs.createAddress}
                aria-label={said.createAddressFor(person.name)}
                className="tw:relative tw:-mr-1 tw:text-muted-foreground tw:before:absolute tw:before:-inset-1.25 tw:hover:bg-foreground/10 tw:[&_svg]:size-4!"
                onClick={(event) => {
                  event.stopPropagation();
                  place.makeAddress(person);
                }}
              >
                <Glyph name="plus" />
              </Button>
            ) : null}
          </span>
        </CommandItem>
      )}
    </RowTip>
  );
}

// The list is drawn again whenever another row is in hand, which is nothing to the rest of them.
const isSame = (was: IRow, now: IRow) => {
  const { key } = now.person;
  return (
    was.person === now.person &&
    was.group === now.group &&
    was.words === now.words &&
    was.place.pick === now.place.pick &&
    was.place.ask === now.place.ask &&
    was.place.editable === now.place.editable &&
    was.place.withAddress === now.place.withAddress &&
    (was.place.asks === key) === (now.place.asks === key) &&
    (was.place.busy === key) === (now.place.busy === key)
  );
};
export const PersonRow = memo(PersonRowView, isSame);

// A hidden wallet that has not been shown yet, found by its name: which one it is, never what is in it.
export const shutKey = (group: IGroup) => `wallet:${group.id}`;
export function ShutRow({
  group,
  words,
  onOpen,
}: {
  group: IGroup;
  words: string;
  onOpen: () => void;
}) {
  const typed = wordsOf(words);
  const { on, parent } = group;
  return (
    <CommandItem
      value={shutKey(group)}
      data-testid={AccountPickerTestIDs.section(group.id)}
      className="tw:h-9 tw:gap-3 tw:py-0 tw:[&>svg:last-child]:hidden"
      onSelect={onOpen}
    >
      <Lead>
        <WalletIcon wallet={group.wallet} />
      </Lead>
      {/* In the columns of the accounts: its own name, then the device it is on. */}
      <span className={`${NAMES} tw:truncate`}>
        <Hits bits={bitsOf(group.name, typed)} />
      </span>
      {parent ? (
        <span className="tw:flex tw:min-w-0 tw:items-center tw:gap-1 tw:text-xs tw:text-muted-foreground">
          <span className="tw:flex tw:size-4 tw:shrink-0 tw:items-center tw:justify-center">
            <WalletIcon wallet={parent} size="small" />
          </span>
          <span className="tw:truncate">
            <Hits bits={bitsOf(on ?? parent.name, typed)} />
          </span>
        </span>
      ) : null}
    </CommandItem>
  );
}
