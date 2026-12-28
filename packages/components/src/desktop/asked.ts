// The style the preload puts the kept fonts in. It stays on the page, so whoever keeps them for the next start leaves it out:
// or there would be one more of each every time.
export const FIRST_FONTS_ID = 'ws-first-fonts';

// The app's own variables a piece of CSS asks for: all it names and does not set itself. Drawn before the app is there, these
// have to be kept from the start before. Not the `--ws-` ones: those are the frame's, and may have changed since (its width).
export const namesAsked = (css: string) => {
  const own = new Set(
    [...css.matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name),
  );
  return [
    ...new Set([...css.matchAll(/var\((--[\w-]+)/g)].map(([, name]) => name)),
  ].filter((name) => !own.has(name) && !name.startsWith('--ws-'));
};
