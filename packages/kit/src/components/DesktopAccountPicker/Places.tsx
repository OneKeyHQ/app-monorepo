// Where accounts are: a device, or a wallet of the app's. In the left column one of them is on show at a time, its accounts
// beside it. A device is not a wallet: those it holds are the sections beside it (Section.tsx).
import { useId } from 'react';
import type { MouseEvent, RefObject } from 'react';

import { AddToDevice } from './AddToDevice';
import { useMarks } from './marks';
import { askKeyOf, spotAt } from './Menus';
import { More, RowTip, WalletIcon } from './parts';
import { AccountPickerTestIDs } from './testIDs';
import { slotOf } from './useReorder';
import { useWords } from './words';

import type { IAsk } from './Menus';
import type { IGroup, IHome } from './types';
import type { IPlace } from './usePlace';
import type { IReorder } from './useReorder';

// No larger than an account, or it is what one sees first, and it is an account one comes for. Filled when it is on show, as
// the page's row is in the sidebar. Only names, all alike and as far apart: what each holds is said by its accounts.
function Place({
  home,
  place,
  on,
  connected,
  onShow,
}: {
  home: IHome;
  place: IPlace;
  on: boolean;
  // The device is there to be used now.
  connected: boolean;
  onShow: () => void;
}) {
  const { group, name, isDevice } = home;
  const id = useId();
  const { marks, said } = useMarks(group, connected);
  const level = isDevice ? 'device' : 'wallet';
  const asks = place.asks === askKeyOf({ group, level });
  const adds = place.asks === askKeyOf({ group, level: 'adds' });
  const canAsk = place.editable && !group.others;
  const ask = (spot: IAsk['spot']) =>
    canAsk ? place.ask({ group, level, spot }) : undefined;
  // The name goes out under the menu; what is said after it does not, and stands clear of it.
  const tail = marks ? 'ws-pick-marked tw:pr-6.5' : 'ws-pick-tail';
  const line =
    'tw:group/line tw:relative tw:flex tw:h-9 tw:shrink-0 tw:cursor-default tw:items-center tw:gap-2 tw:rounded-sm tw:pr-1 tw:pl-2 tw:text-sm tw:select-none';
  const onContextMenu = (event: MouseEvent) => {
    event.preventDefault();
    ask(spotAt(event));
  };
  const inside = (
    <>
      <span className="tw:flex tw:min-w-0 tw:flex-1 tw:items-center tw:gap-3">
        <span className="tw:flex tw:shrink-0" aria-hidden>
          <WalletIcon wallet={group.wallet} />
        </span>
        <span
          className={`tw:flex tw:min-w-0 tw:flex-1 tw:items-center tw:gap-1.5 ${canAsk ? tail : ''}`}
        >
          <span data-name className="tw:min-w-0 tw:truncate">
            {name}
          </span>
          {marks}
          {said.length ? (
            <span className="tw:sr-only">{said.join(', ')}</span>
          ) : null}
        </span>
      </span>
      <AddToDevice home={home} place={place} on={on} />
      {canAsk ? (
        <More
          name={name}
          open={asks}
          className={`tw:absolute tw:right-1.75 tw:hidden tw:before:-right-1.75 tw:group-hover/line:inline-flex ${asks || on ? 'tw:inline-flex!' : ''}`}
          onAsk={ask}
        />
      ) : null}
    </>
  );
  return (
    <RowTip
      label={[name, ...said].join(' · ')}
      always={said.length > 0}
      disabled={asks || adds}
    >
      {(row) => (
        // The keyboard is the list's (useKeyboard.ts).
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events
        <div
          {...row}
          role="option"
          tabIndex={-1}
          id={id}
          aria-selected={on}
          data-wallet={home.id}
          data-testid={AccountPickerTestIDs.wallet(home.id)}
          data-asks={asks || adds ? '' : undefined}
          className={`${line} ${on ? 'ws-pick-on' : 'ws-pick-off'}`}
          onClick={onShow}
          onContextMenu={onContextMenu}
        >
          {inside}
        </div>
      )}
    </RowTip>
  );
}

export function Places({
  homes,
  place,
  view,
  scroller,
  reorder,
  isConnected,
  onShow,
}: {
  // In the order they are in.
  homes: IHome[];
  place: IPlace;
  view?: string;
  scroller: RefObject<HTMLDivElement | null>;
  reorder: IReorder;
  isConnected: (group: IGroup) => boolean;
  onShow: (id: string) => void;
}) {
  return (
    <div
      ref={scroller}
      role="listbox"
      id={useId()}
      aria-label={useWords().wallets}
      data-wallets
      className="no-scrollbar ws-pick-more tw:relative tw:flex tw:min-h-0 tw:flex-1 tw:flex-col tw:gap-0.5 tw:overflow-x-hidden tw:overflow-y-auto tw:p-1"
    >
      {homes.map((home) => (
        <div
          key={home.id}
          role="presentation"
          className="tw:data-lifted:rounded-sm"
          {...slotOf(reorder, home.id)}
        >
          <Place
            home={home}
            place={place}
            on={view === home.id}
            connected={isConnected(home.group)}
            onShow={() => onShow(home.id)}
          />
        </div>
      ))}
    </div>
  );
}
