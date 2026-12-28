// What a frame painted before the app is there needs of the app's look, taken from the page as it is now: the colors it asks
// for in both themes, and the font.
import { FIRST_FONTS_ID } from '@onekeyhq/components/src/desktop/asked';

const colorsOf = (theme: 'light' | 'dark', names: string[]) => {
  const probe = document.body.appendChild(document.createElement('i'));
  probe.className = `t_${theme}`;
  const style = getComputedStyle(probe);
  const colors = Object.fromEntries(
    names
      .map((name) => [name, style.getPropertyValue(name)] as const)
      .filter(([, value]) => value),
  );
  probe.remove();
  return colors;
};

// The app's font, or the first words would change shape as it comes. Until it is in, there are none.
const fontsNow = () => {
  const [family] = getComputedStyle(document.documentElement)
    .getPropertyValue('--ws-font')
    .split(',');
  const kept = document.querySelector<HTMLStyleElement>(`#${FIRST_FONTS_ID}`);
  return [...document.styleSheets]
    .filter((sheet) => sheet !== kept?.sheet)
    .flatMap((sheet) => {
      try {
        return [...sheet.cssRules];
      } catch {
        return [];
      }
    })
    .filter(
      (rule) =>
        rule instanceof CSSFontFaceRule &&
        rule.style.getPropertyValue('font-family') === family.trim() &&
        /^[45]00$/.test(rule.style.getPropertyValue('font-weight')),
    )
    .map((rule) => rule.cssText.replace('swap', 'block'))
    .join('');
};

export const lookNow = (names: string[]) => ({
  colors: { light: colorsOf('light', names), dark: colorsOf('dark', names) },
  fonts: fontsNow(),
});
