// What can stand in the picker's menus, how each looks, and in which order a wallet's are.
import type { IGlyph } from '@onekeyhq/components/src/desktop/glyphs';

export type IItemId =
  | 'copy'
  | 'rename'
  | 'privateKey'
  | 'publicKey'
  | 'phrase'
  | 'top'
  | 'remove'
  | 'avatar'
  | 'device'
  | 'backup'
  | 'resetPin'
  | 'cloud'
  | 'hide'
  | 'manage'
  | 'copyAll'
  | 'addStandard'
  | 'addHidden'
  | 'referral'
  | 'removeStandard'
  // One the app adds later, not known here.
  | 'other';

export type IEntry = {
  id: IItemId;
  label: string;
  // Its own, where the item's says too little.
  glyph?: IGlyph;
  disabled?: boolean;
  // What it takes, after its name.
  badge?: string;
  // Set here and now, and shown.
  checked?: boolean;
  onTick?: (on: boolean) => Promise<unknown>;
  // Done here and now, with nothing of the app's opening over it.
  stays?: boolean;
  sub?: IEntry[];
  run?: () => void;
};

const LOOKS: Record<IItemId, IGlyph> = {
  copy: 'copy',
  rename: 'pencil',
  privateKey: 'key',
  publicKey: 'key',
  phrase: 'file',
  top: 'moveTop',
  remove: 'trash',
  avatar: 'emoji',
  device: 'device',
  backup: 'backup',
  resetPin: 'lock',
  cloud: 'cloud',
  hide: 'eyeOff',
  manage: 'checklist',
  copyAll: 'copy',
  addStandard: 'plus',
  addHidden: 'plus',
  referral: 'gift',
  removeStandard: 'trash',
  other: 'more',
};
export const glyphOf = ({ id, glyph }: IEntry) => glyph ?? LOOKS[id];

export const isDestructive = ({ id }: Pick<IEntry, 'id'>) =>
  id === 'remove' || id === 'removeStandard';

// A wallet's menu, in three parts with a line between two: it itself, what is in it, and taking it away. What every one of
// them has always stands in the same place.
const PARTS: IItemId[][] = [
  ['rename', 'avatar', 'device', 'backup', 'resetPin', 'cloud', 'hide'],
  ['manage', 'copyAll', 'addStandard', 'addHidden', 'referral', 'other'],
  ['removeStandard', 'remove'],
];
const ORDER = PARTS.flat();
const partOf = (id: IItemId) => PARTS.findIndex((ids) => ids.includes(id));

export const inWalletOrder = (entries: IEntry[]) =>
  entries.toSorted((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));

// Whether a line goes before it. In an account's menu, which the app orders, there is one: before taking it away.
export const startsPart = (
  entry: IEntry,
  before: IEntry | undefined,
  ofWallet: boolean,
) => {
  if (!before) return false;
  return ofWallet
    ? partOf(entry.id) !== partOf(before.id)
    : isDestructive(entry) !== isDestructive(before);
};
