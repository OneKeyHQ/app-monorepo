// How tall the list is: as its fullest wallet needs, so going from one to another moves nothing.
import { tallOf } from './People';
import { startsShut } from './useFold';
import { isNotBackedUp } from './walletKind';

import type { IGroup, IHome } from './types';
import type { IFold } from './useFold';
import type { IPlace } from './usePlace';

// The rows of the left column, the titles of the columns and of a device's wallets, and what is between them.
const PLACE = 36;
const TITLE = 32;
const SECTION = 32;
const GAP = 2;
const PAD = 8;
const APART = 8;
// What the wallet on show needs, and what the account is for: a line each.
const LINE = 40;
// A wallet with nothing in it says so, as tall as two or three accounts.
const NONE = 100;
// With one account it is still a list, not a strip; with many it scrolls. The search is over it.
const LEAST = 200;
const MOST = 440;

export function heightOf({
  homes,
  fold,
  place,
  hasPurpose,
}: {
  homes: IHome[];
  fold: Pick<IFold, 'wasShown'>;
  place: IPlace;
  hasPurpose: boolean;
}) {
  const ofAccounts = (group: IGroup) =>
    group.people.reduce(
      (sum, person) => sum + tallOf({ person, group, place }) + GAP,
      0,
    ) || NONE;
  const ofHome = ({ group, isDevice, wallets }: IHome) =>
    wallets.reduce(
      (sum, one, index) =>
        sum +
        (isDevice ? SECTION + (index ? APART : 0) : 0) +
        (startsShut(one) && !fold.wasShown(one) ? 0 : ofAccounts(one)),
      PAD + (isNotBackedUp(group) ? LINE : 0),
    );
  const places = PAD + homes.length * (PLACE + GAP);
  const height = TITLE + Math.max(places, ...homes.map(ofHome)) + 1;
  return Math.min(Math.max(height, LEAST), hasPurpose ? MOST - LINE : MOST);
}
