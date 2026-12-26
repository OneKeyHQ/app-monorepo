// PROTO(wide-sidebar) — lets a state that needs a pointer or the keyboard be held, to see all of them side by side
// (sink/): the very same rules also answer data-is="hover", "active" and "focus". Nothing else has that attribute, and
// inside :is() it weighs what the state weighs, so nothing changes anywhere else.
export const heldStates = (css: string) =>
  css.replace(
    /(?<!\\):(hover|active|focus-visible|focus)(?![\w-])/g,
    (state, name: string) =>
      `:is(${state}, [data-is~="${name.replace('-visible', '')}"])`,
  );
