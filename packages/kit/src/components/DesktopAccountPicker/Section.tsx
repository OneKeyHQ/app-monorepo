// A wallet's accounts, under the column's title (List.tsx). On a device with hidden wallets each wallet is a group in it, by its
// name, which goes by with its accounts and folds them away. A hidden wallet never opens by itself, and until it was opened
// says nothing of what it holds.
/* oxlint-disable onekey/require-testid -- shadcn's Button is a DOM element: its test id is data-testid. */
import { useState } from 'react';
import type { MouseEvent, RefObject } from 'react';

import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import { CommandItem } from '@onekeyhq/components/src/desktop/ui/command';
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
} from '@onekeyhq/components/src/desktop/ui/empty';
import { Spinner } from '@onekeyhq/components/src/desktop/ui/spinner';

import { AddBeside } from './Add';
import { AT_ONCE, Later } from './Later';
import { askKeyOf, spotAt } from './Menus';
import { More, RowTip } from './parts';
import { PersonRow, shutKey, tallOf } from './People';
import { AccountPickerTestIDs } from './testIDs';
import { useAddStandard } from './useAddStandard';
import { slotOf, useReorder } from './useReorder';
import { canAddStandard, hasMany, hasMenu } from './walletKind';
import { useWords } from './words';

import type { IAsk } from './Menus';
import type { IGroup } from './types';
import type { IFold } from './useFold';
import type { IPlace } from './usePlace';

type IHead = {
  group: IGroup;
  place: IPlace;
  fold: Pick<IFold, 'isOpen' | 'turn'>;
};

// They are asked for again, and it says so while it is at it.
function Retry({ place }: { place: IPlace }) {
  const words = useWords();
  const [isBusy, setBusy] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      data-testid={AccountPickerTestIDs.retry}
      disabled={isBusy}
      focusableWhenDisabled
      onClick={async () => {
        setBusy(true);
        await place.reload();
        setBusy(false);
      }}
    >
      {isBusy ? <Spinner data-icon="inline-start" /> : null}
      {words.retry}
    </Button>
  );
}

// Said where the accounts would be.
function None({ group, place }: { group: IGroup; place: IPlace }) {
  const words = useWords();
  const addStandard = useAddStandard();
  if (group.failed) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>{words.notRead}</EmptyTitle>
        </EmptyHeader>
        <EmptyContent>
          <Retry place={place} />
        </EmptyContent>
      </Empty>
    );
  }
  let says = group.section?.emptyText;
  if (group.wallet.isMocked) {
    says = words.noStandardWallet;
  } else if (group.others && place.networkName) {
    // It has some, on other networks.
    says = words.noNetworkAccount(place.networkName);
  }
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{says}</EmptyTitle>
      </EmptyHeader>
      {place.editable && canAddStandard(group) ? (
        <EmptyContent>
          <Button
            variant="outline"
            size="sm"
            data-testid={AccountPickerTestIDs.addStandard}
            onClick={() => place.leave(() => addStandard(group))}
          >
            {words.addStandard}
          </Button>
        </EmptyContent>
      ) : null}
    </Empty>
  );
}

// Room at its end for what is there: nothing, its menu, that and adding to it.
const PADS = ['tw:pr-2', 'tw:pr-8', 'tw:pr-15', 'tw:pr-20'];

function Head({ group, place, fold }: IHead) {
  const asks = place.asks === askKeyOf({ group });
  // Only what is open can be added to.
  const isOpen = fold.isOpen(group);
  // Of what is at its end: adding one, and beside it what is done with many.
  const room = isOpen
    ? Number(!group.wallet.deprecated) + Number(hasMany(group))
    : 0;
  const asksHere = place.editable && hasMenu(group);
  const ask = (spot: IAsk['spot']) =>
    asksHere ? place.ask({ group, spot }) : undefined;
  return (
    <RowTip label={group.name} disabled={asks}>
      {(row) => (
        <CommandItem
          {...row}
          value={shutKey(group)}
          data-testid={AccountPickerTestIDs.section(group.id)}
          aria-expanded={isOpen}
          data-asks={asks ? '' : undefined}
          className={`tw:group/line tw:relative tw:flex tw:h-8 tw:cursor-default tw:items-center tw:gap-2 tw:rounded-sm! tw:py-0 tw:pl-2 tw:text-sm tw:select-none tw:[&>svg:last-child]:hidden ${PADS[place.editable ? Number(asksHere) + room : 0]}`}
          onSelect={() => fold.turn(group)}
          onContextMenu={(event: MouseEvent) => {
            event.preventDefault();
            ask(spotAt(event));
          }}
        >
          <span data-name className="tw:min-w-0 tw:truncate tw:font-medium">
            {group.name}
          </span>
          <span className="tw:-ml-1 tw:flex tw:items-center">
            <Glyph
              name="chevronRight"
              className={`tw:size-4 tw:shrink-0 tw:text-muted-foreground ${isOpen ? 'tw:invisible tw:rotate-90 tw:group-hover/line:visible tw:group-data-[selected=true]/command-item:visible' : ''}`}
            />
          </span>
          {asksHere ? (
            <More
              name={group.name}
              open={asks}
              className={`ws-pick-do tw:absolute ${['tw:right-1', 'tw:right-8', 'tw:right-13'][room]}`}
              onAsk={ask}
            />
          ) : null}
          {place.editable && isOpen ? (
            <span className="tw:absolute tw:right-1 tw:flex">
              <AddBeside group={group} place={place} />
            </span>
          ) : null}
        </CommandItem>
      )}
    </RowTip>
  );
}

export function Section({
  bare,
  scroller,
  onMove,
  ...head
}: IHead & {
  // The only one where it stands, which says its name already.
  bare: boolean;
  scroller: RefObject<HTMLDivElement | null>;
  onMove: (id: string, before?: string, after?: string) => Promise<unknown>;
}) {
  const { group, place, fold } = head;
  const isOpen = bare || fold.isOpen(group);
  const reorder = useReorder({
    scroller,
    kind: group.id,
    ids: group.people.map(({ key }) => key),
    on: place.editable && isOpen,
    onMove,
  });
  const byKey = new Map(group.people.map((person) => [person.key, person]));
  return (
    <div
      data-section={group.id}
      role="presentation"
      className="tw:flex tw:flex-col tw:gap-0.5"
    >
      {bare ? null : <Head {...head} />}
      {isOpen
        ? reorder.order.flatMap((id, index) => {
            const person = byKey.get(id);
            if (!person) return [];
            const row = { person, group, place };
            return (
              <div
                key={id}
                className="tw:data-lifted:rounded-sm"
                {...slotOf(reorder, id)}
              >
                <Later
                  scroller={scroller}
                  tall={tallOf(row)}
                  now={index < AT_ONCE || person.current}
                >
                  {() => <PersonRow {...row} />}
                </Later>
              </div>
            );
          })
        : null}
      {isOpen && !group.people.length ? (
        <None group={group} place={place} />
      ) : null}
    </div>
  );
}
