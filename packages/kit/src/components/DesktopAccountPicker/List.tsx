// The picker itself. The devices and app wallets are on the left, the accounts of the one on show on the right, by wallet: a
// device is a place, a wallet a heading, an account a row, so none looks like another. The search is in all of them. It is
// one layout wherever it is opened; what differs comes from how it was asked for: one network, the address there; only to
// choose from, nothing to add or manage.
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import {
  Command,
  CommandList,
} from '@onekeyhq/components/src/desktop/ui/command';
import { Skeleton } from '@onekeyhq/components/src/desktop/ui/skeleton';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { useHardwareWalletConnectStatus } from '../../hooks/useHardwareWalletConnectStatus';

import { AddBeside, AddButton } from './Add';
import { Nothing } from './Nothing';
import { Notices } from './Notices';
import { keepKeys } from './parts';
import { shutKey } from './People';
import { Places } from './Places';
import { Purpose, useIsForOne } from './Purpose';
import { Results, isNoneFound, useResults } from './Results';
import { Section } from './Section';
import { heightOf } from './sizes';
import { AccountPickerTestIDs } from './testIDs';
import { useFold } from './useFold';
import { useHand } from './useHand';
import { useKeyboard } from './useKeyboard';
import { usePlace } from './usePlace';
import { useReorder } from './useReorder';
import { holdsCurrent } from './walletKind';
import { useWords } from './words';

import type { IGroup, IPickSite } from './types';
import type { IPlaceProps } from './usePlace';

const { serviceAccount } = backgroundApiProxy;

const moveWallet = (id: string, before?: string, after?: string) =>
  serviceAccount.insertWalletOrder({
    targetWalletId: id,
    startWalletId: before,
    endWalletId: after,
    emitEvent: true,
  });
const moveIn =
  (group: IGroup) => (id: string, before?: string, after?: string) =>
    group.others
      ? serviceAccount.insertAccountOrder({
          targetAccountId: id,
          startAccountId: before,
          endAccountId: after,
          emitEvent: true,
        })
      : serviceAccount.insertIndexedAccountOrder({
          targetIndexedAccountId: id,
          startIndexedAccountId: before,
          endIndexedAccountId: after,
          emitEvent: true,
        });

// As tall as the shortest list.
function Loading() {
  return (
    <div
      className="tw:flex tw:h-60 tw:w-140 tw:flex-col tw:gap-3.5 tw:p-3"
      aria-hidden
    >
      {[0, 1, 2].map((row) => (
        <div key={row} className="tw:flex tw:items-center tw:gap-3">
          <Skeleton className="tw:size-6 tw:rounded-sm" />
          <Skeleton className="tw:h-3.5 tw:w-28" />
          <Skeleton className="tw:ml-auto tw:h-3.5 tw:w-16" />
        </div>
      ))}
    </div>
  );
}

// What a column is, said the same whatever is in it: the names in it are people's own, or are never translated.
function Title({
  says,
  children,
}: {
  says: string;
  // What can be added to it, on the line of its rows' own menus.
  children?: ReactNode;
}) {
  return (
    <div className="tw:flex tw:h-8 tw:shrink-0 tw:items-center tw:px-3 tw:pt-1 tw:text-xs tw:font-medium tw:text-muted-foreground tw:select-none">
      <span className="tw:shrink-0">{says}</span>
      <span className="tw:-mr-1 tw:ml-auto tw:flex tw:gap-0.5">{children}</span>
    </div>
  );
}

export function List({
  className,
  site,
  ...props
}: IPlaceProps & { className: string; site?: IPickSite }) {
  const words = useWords();
  const place = usePlace(props);
  const { homes, current, editable, focusedWallet } = place;
  const root = useRef<HTMLDivElement>(null);
  const left = useRef<HTMLDivElement>(null);
  const right = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [viewId, setViewId] = useState<string>();
  const home =
    homes?.find(({ id }) => id === viewId) ??
    homes?.find(({ wallets }) => wallets.some(holdsCurrent)) ??
    homes?.[0];
  const isForOne = useIsForOne(site);
  const { isWalletConnected } = useHardwareWalletConnectStatus();
  const reorder = useReorder({
    scroller: left,
    kind: 'wallets',
    ids: homes?.map(({ id }) => id) ?? [],
    on: editable,
    onMove: moveWallet,
  });
  const fold = useFold(root);
  const hand = useHand(root, current?.key);
  const { free, take, put, setAt } = hand;
  const results = useResults(place, query, fold);

  const show = (id: string) => {
    setViewId(id);
    setQuery('');
    hand.setSide('wallets');
    free();
    requestAnimationFrame(() => {
      right.current?.scrollTo({ top: 0 });
      left.current
        ?.querySelector(`[data-wallet="${id}"]`)
        ?.scrollIntoView({ block: 'nearest' });
    });
  };
  const goTo = (walletId: string) => {
    const to = homes?.find(({ wallets }) =>
      wallets.some(({ id }) => id === walletId),
    );
    if (to && to.id !== home?.id) show(to.id);
  };
  const { onKeyDown, onPointerMoveCapture } = useKeyboard({
    root,
    hand,
    fold,
    place,
    home,
    homeIds: reorder.order,
    query,
    show,
  });

  // What the app does can ask for another wallet, as the one of a device just added.
  const asked = useRef(focusedWallet);
  useEffect(() => {
    const before = asked.current;
    asked.current = focusedWallet;
    if (before && focusedWallet && before !== focusedWallet) {
      goTo(focusedWallet);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedWallet]);

  const isReady = Boolean(home);
  const currentKey = current?.key;
  // It opens on the account in use, with the keyboard in it.
  useEffect(() => {
    if (!isReady) return undefined;
    if (currentKey) {
      take();
      setAt(currentKey);
    }
    // Again a frame later: the list marks its first row itself when the rows arrive.
    const later = requestAnimationFrame(() => {
      if (currentKey) setAt(currentKey);
      else free();
      right.current
        ?.querySelector('[cmdk-item][aria-current]')
        ?.scrollIntoView({ block: 'center' });
      left.current
        ?.querySelector('[data-wallet][aria-selected="true"]')
        ?.scrollIntoView({ block: 'nearest' });
    });
    root.current?.querySelector('input')?.focus({ preventScroll: true });
    return () => cancelAnimationFrame(later);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady]);
  const { first } = results;
  useEffect(() => {
    if (!query || !first) return undefined;
    const later = requestAnimationFrame(() => {
      setAt(first);
      right.current?.scrollTo({ top: 0 });
    });
    return () => cancelAnimationFrame(later);
  }, [query, first, setAt]);
  const search = (next: string) => {
    take();
    setQuery(next);
    if (next) return;
    if (currentKey && home?.wallets.some(holdsCurrent)) {
      put(currentKey, 'center');
    } else free();
  };

  if (homes && !home) return <Nothing place={place} />;
  if (!homes || !home) return <Loading />;

  const body = query ? (
    <Results
      title={<Title says={words.accounts} />}
      results={results}
      query={query}
      place={place}
      fold={fold}
      scroller={right}
      onOpen={(group) => {
        setViewId(group.parent?.id);
        setQuery('');
        if (!fold.isOpen(group)) fold.turn(group);
        put(shutKey(group));
      }}
    />
  ) : (
    <>
      {/* Under the sidebar it stands on the sidebar's own lines: pictures, names, what is at the end of a row, and its edge,
          where the page's color begins. */}
      <div className="ws-pick-back ws-pick-line tw:flex tw:w-53.5 tw:shrink-0 tw:flex-col tw:border-r">
        <Title says={words.wallets}>
          {editable ? (
            <span className="tw:mr-0.75 tw:flex">
              <AddButton
                testID={AccountPickerTestIDs.addWallet}
                label={words.addWallet}
                onAdd={place.addWallet}
              />
            </span>
          ) : null}
        </Title>
        <Places
          homes={reorder.order.flatMap(
            (id) => homes.find((one) => one.id === id) ?? [],
          )}
          place={place}
          view={home.id}
          scroller={left}
          reorder={reorder}
          isConnected={({ wallet }) => isWalletConnected(wallet)}
          onShow={show}
        />
      </div>
      <div className="tw:flex tw:min-w-0 tw:flex-1 tw:flex-col">
        <Title says={words.accounts}>
          {/* On a device each wallet's name has its own. */}
          {home.isDevice ? null : (
            <AddBeside key={home.id} group={home.group} place={place} />
          )}
        </Title>
        <Notices group={home.group} place={place} goTo={goTo} />
        <CommandList
          ref={right}
          label={words.accounts}
          data-people
          className="ws-pick-more tw:relative tw:max-h-none tw:min-h-0 tw:flex-1 tw:px-1 tw:pb-1"
        >
          <div className="tw:h-1" />
          {home.wallets.map((group, index) => (
            <div
              key={group.id}
              role="presentation"
              className={index ? 'tw:mt-2' : ''}
            >
              <Section
                group={group}
                bare={!home.isDevice}
                place={place}
                scroller={right}
                fold={fold}
                onMove={moveIn(group)}
              />
            </div>
          ))}
        </CommandList>
      </div>
    </>
  );

  return (
    <Command
      ref={root}
      shouldFilter={false}
      label={words.accounts}
      value={hand.at}
      onValueChange={hand.onValueChange}
      onPointerMoveCapture={onPointerMoveCapture}
      // The search keeps the keyboard, whatever is pressed.
      onMouseDown={(event) => {
        if (!(event.target as Element).closest('input')) event.preventDefault();
      }}
      onKeyDown={onKeyDown}
      data-side={hand.side}
      className={`ws-pick tw:h-auto tw:w-140 tw:p-0 tw:outline-none ${className}`}
    >
      {/* Plain, with a line under it rather than a field of its own: it is the top of the list, not something in it. */}
      <input
        type="text"
        role="combobox"
        data-testid={AccountPickerTestIDs.search}
        aria-autocomplete="list"
        aria-expanded
        aria-controls={undefined}
        aria-label={words.search}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        value={query}
        onChange={(event) => search(event.target.value)}
        placeholder={words.search}
        className="ws-pick-back ws-pick-line tw:h-10 tw:w-full tw:shrink-0 tw:border-b tw:px-3 tw:text-sm tw:outline-hidden"
      />
      {/* Heard, since the keyboard stays in the search. It is there before it has anything to say. */}
      <div role="status" className="tw:sr-only">
        {query && isNoneFound(results) ? words.noMatch(query.trim()) : null}
      </div>
      {isForOne ? (
        <Purpose group={home.group} place={place} site={site} />
      ) : null}
      {/* Its buttons are reached by Tab, and what is pressed on one is not for the list. */}
      <div
        role="presentation"
        onKeyDown={keepKeys}
        className="tw:flex tw:min-h-0 tw:shrink"
        style={{
          height: heightOf({ homes, fold, place, hasPurpose: isForOne }),
        }}
      >
        {body}
      </div>
      {place.menu}
      {place.work}
    </Command>
  );
}
