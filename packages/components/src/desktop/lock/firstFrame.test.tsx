/** @jest-environment jsdom */
import { renderToStaticMarkup } from 'react-dom/server';

import { Door } from './Door';
import { FIRST_FRAME_CSS, colorsAsked, firstFrameHtml } from './firstFrame';
import { hourNow } from './hours';

// What only one of the two has, and why.
const APART = [
  // The pen waits for the field.
  '.unl-words',
];
const APART_ATTRIBUTES = new Set([
  // The first frame's own state.
  'data-booting',
  'data-rest',
  // The words, which the first frame's painter puts in.
  'aria-label',
  'placeholder',
]);

const treeOf = (html: string) => {
  const at = document.createElement('div');
  at.innerHTML = html;
  APART.forEach((what) => at.querySelectorAll(what).forEach((e) => e.remove()));
  const walk = (element: Element, depth: number): string[] => [
    `${'  '.repeat(depth)}${element.tagName} ${[...element.attributes]
      .filter(({ name }) => !APART_ATTRIBUTES.has(name))
      .map(({ name, value }) => `${name.toLowerCase()}="${value}"`)
      .toSorted()
      .join(' ')}`,
    ...[...element.children].flatMap((child) => walk(child, depth + 1)),
  ];
  return [...at.children].flatMap((child) => walk(child, 0));
};

it('is the lock’s own door, so nothing moves as the one takes over from the other', () => {
  const door = renderToStaticMarkup(
    <Door label="" loadingLabel="" asked={null} />,
  );
  expect(treeOf(firstFrameHtml(hourNow()))).toEqual(treeOf(door));
});

it('asks the app only for the app’s own colors', () => {
  const asked = colorsAsked();
  expect(asked).toEqual(expect.arrayContaining(['--text', '--textSubdued']));
  expect(asked.filter((name) => name.startsWith('--ws-'))).toEqual([]);
});

it('has every value of ours it uses', () => {
  const used = [...FIRST_FRAME_CSS.matchAll(/var\((--ws-[\w-]+)/g)];
  const missing = used
    .map(([, name]) => name)
    .filter((name) => !FIRST_FRAME_CSS.includes(`${name}:`));
  expect([...new Set(missing)]).toEqual([]);
});
