// The invite profile endpoint masks the nickname itself (first and last
// characters kept, the rest as `*`) and can send a dozen or more stars for a
// long name. Only the run is shortened here, so the server's masking stays
// the single source of truth for which characters are shown.
const MAX_MASK_STARS = 3;
const LONG_MASK_RUN = new RegExp(`\\*{${MAX_MASK_STARS + 1},}`, 'g');

export function collapseNicknameMask(nickname: string): string {
  return nickname.replace(LONG_MASK_RUN, '*'.repeat(MAX_MASK_STARS));
}
