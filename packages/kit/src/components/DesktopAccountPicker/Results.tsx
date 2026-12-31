// What a search found, in all the wallets at once.
import { useMemo } from 'react';
import type { ReactNode, RefObject } from 'react';

import { CommandList } from '@onekeyhq/components/src/desktop/ui/command';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@onekeyhq/components/src/desktop/ui/empty';

import { AT_ONCE, Later } from './Later';
import { PersonRow, ShutRow, shutKey, tallOf } from './People';
import { startsShut } from './useFold';
import { useSearch } from './useSearch';
import { isHiddenWallet } from './walletKind';
import { useWords } from './words';

import type { IGroup, IPerson } from './types';
import type { IFold } from './useFold';
import type { IPlace } from './usePlace';

type IHit = { person: IPerson; group: IGroup };

export function useResults(place: IPlace, query: string, fold: IFold) {
  const { shown, wasShown } = fold;
  const found = useSearch(query ? place.groups : undefined, query, wasShown);
  // Accounts found by themselves come before those only their wallet was found by.
  const results = useMemo(() => {
    const own: IHit[] = [];
    const rest: IHit[] = [];
    // Hidden wallets that are closed, by their name.
    const shut: IGroup[] = [];
    found?.forEach((group) => {
      if (isHiddenWallet(group) && !wasShown(group)) {
        shut.push(group);
        return;
      }
      group.people.forEach((person, index) =>
        (index < (group.hits ?? 0) ? own : rest).push({ person, group }),
      );
    });
    return { people: [...own, ...rest], shut, isRead: Boolean(found) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found, shown]);
  // Enter picks the first one, or opens it where that is a hidden wallet.
  const [person] = results.people;
  const [group] = results.shut;
  return {
    ...results,
    first: person?.person.key ?? (group && shutKey(group)),
  };
}
export type IResults = ReturnType<typeof useResults>;
export const isNoneFound = ({ isRead, people, shut }: IResults) =>
  isRead && !people.length && !shut.length;

export function Results({
  title,
  results,
  query,
  place,
  fold,
  scroller,
  onOpen,
}: {
  title: ReactNode;
  results: IResults;
  query: string;
  place: IPlace;
  fold: IFold;
  scroller: RefObject<HTMLDivElement | null>;
  // Shows a hidden wallet that was found.
  onOpen: (group: IGroup) => void;
}) {
  const words = useWords();
  const { people, shut } = results;
  const isPartial = place.groups?.some(
    (group) => startsShut(group) && !fold.wasShown(group),
  );
  return (
    <div className="tw:flex tw:min-w-0 tw:flex-1 tw:flex-col">
      {title}
      <CommandList
        ref={scroller}
        label={words.accounts}
        data-people
        data-finds
        className="ws-pick-more tw:max-h-none tw:min-h-0 tw:flex-1 tw:p-1"
      >
        <div className="tw:flex tw:flex-col tw:gap-0.5">
          {people.map(({ person, group }, index) => (
            <Later
              key={person.key}
              scroller={scroller}
              tall={tallOf({ person, group, place })}
              now={index < AT_ONCE}
            >
              {() => (
                <PersonRow
                  words={query}
                  person={person}
                  group={group}
                  place={place}
                />
              )}
            </Later>
          ))}
          {shut.map((group) => (
            <ShutRow
              key={group.id}
              group={group}
              words={query}
              onOpen={() => onOpen(group)}
            />
          ))}
        </div>
        {isNoneFound(results) ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle className="tw:wrap-anywhere">
                {words.noMatch(query.trim())}
              </EmptyTitle>
              {isPartial ? (
                <EmptyDescription>{words.openHidden}</EmptyDescription>
              ) : null}
            </EmptyHeader>
          </Empty>
        ) : null}
      </CommandList>
    </div>
  );
}
