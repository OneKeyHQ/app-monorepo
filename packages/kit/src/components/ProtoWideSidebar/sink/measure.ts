// PROTO(wide-sidebar) — reads back what was painted, so that no number on the page is typed in.
import { useEffect, useState } from 'react';

const canvas = Object.assign(document.createElement('canvas'), {
  width: 1,
  height: 1,
});
const pen = canvas.getContext('2d', { willReadFrequently: true });

// Colors laid over each other, from the bottom up, as one: r, g, b.
function mix(colors: string[]) {
  if (!pen) return [0, 0, 0];
  colors.forEach((color) => {
    pen.fillStyle = color;
    pen.fillRect(0, 0, 1, 1);
  });
  return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3);
}

const light = (rgb: number[]) => {
  const [r, g, b] = rgb.map((value) => {
    const part = value / 255;
    return part <= 0.040_45 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const under = (el: Element | null) => {
  const colors: string[] = [];
  for (let at = el; at; at = at.parentElement) {
    colors.unshift(getComputedStyle(at).backgroundColor);
  }
  return ['#fff', ...colors];
};

// WCAG's ratio of an element's text to all that lies under it.
export function contrastOf(el: Element) {
  const back = under(el);
  const a = light(mix([...back, getComputedStyle(el).color]));
  const b = light(mix(back));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export const hexOf = (el: Element) =>
  `#${mix(under(el))
    .map((part) => part.toString(16).padStart(2, '0'))
    .join('')}`;

export function fontOf(el: Element) {
  const { fontFamily, fontSize, fontWeight, lineHeight } = getComputedStyle(el);
  const px = (value: string) => String(Number.parseFloat(value));
  const family = fontFamily.split(',')[0].replaceAll('"', '');
  // A family whose file did not come shows another's letters under the same name.
  const came = [...document.fonts].some(
    (font) =>
      font.family.replaceAll('"', '') === family && font.status === 'loaded',
  );
  return `${came ? family : `${family} missing`} ${px(fontSize)}/${px(lineHeight)} ${fontWeight}`;
}

// Changes with the theme, whose colors reach the page a moment after its name does.
export function useThemeTurn() {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const again = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setTurn((last) => last + 1), 300);
    };
    const observer = new MutationObserver(again);
    observer.observe(document.body, { attributeFilter: ['class'] });
    void document.fonts.ready.then(again);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, []);
  return turn;
}
