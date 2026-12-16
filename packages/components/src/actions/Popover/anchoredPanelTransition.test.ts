/** @jest-environment jsdom */

import { dirname, join } from 'node:path';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

type IAnimateTransition = (
  element: HTMLElement,
  contentRoot: HTMLElement,
  transition: Record<string, unknown>,
  direction: 'in' | 'out',
) => unknown;

// The overlay package's web transition as installed, with the app's patch.
// The package's exports do not reach the file by name.
const { animateTransition } = jest.requireActual<{
  animateTransition: IAnimateTransition;
}>(
  join(
    dirname(
      require.resolve('@onekeyfe/react-native-native-overlay/package.json'),
    ),
    'lib/module/web/animateTransition.js',
  ),
);

// How a Popover or Tooltip panel enters (the `anchored` presentation).
const ANCHORED_ENTER = {
  type: 'scale',
  scale: 0.95,
  fade: true,
  origin: 'anchor',
  motion: {
    type: 'timing',
    timing: { durationMs: 150, easing: [0, 0, 1, 1] },
  },
};

// An overlay entry as the package renders it: the full-window content
// wrapper, the React Native root, and the panel Floating UI positions in the
// wrapper.
function renderEntry(doc: Document) {
  const content = doc.createElement('div');
  const root = doc.createElement('div');
  const panel = doc.createElement('div');
  panel.dataset.placement = 'bottom-start';
  root.append(panel);
  content.append(root);
  doc.body.append(content);
  // jsdom has no Web Animations.
  const contentAnimate = jest.fn();
  const panelAnimate = jest.fn();
  Object.assign(content, { animate: contentAnimate });
  Object.assign(panel, { animate: panelAnimate });
  return { content, root, panel, contentAnimate, panelAnimate };
}

describe('the enter transition of an anchored panel', () => {
  it('scales the panel in another window of the page, e.g. a floating chart window', () => {
    // An iframe has DOM classes of its own, as such a window does.
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const frameDocument = frame.contentDocument;
    if (!frameDocument) throw new OneKeyLocalError('Missing frame document');
    const { content, root, panel, contentAnimate, panelAnimate } =
      renderEntry(frameDocument);
    // What a plain instanceof gets wrong there.
    expect(panel instanceof HTMLElement).toBe(false);

    animateTransition(content, root, ANCHORED_ENTER, 'in');

    // Scaling the wrapper scales the box the panel is positioned in: the
    // panel slid while it entered and jumped back as it settled (OK-69182).
    expect(contentAnimate).not.toHaveBeenCalled();
    expect(panelAnimate).toHaveBeenCalledTimes(1);
    expect(panel.style.transformOrigin).toBe('left top');
    frame.remove();
  });

  it('scales the panel in the page', () => {
    const { content, root, panel, contentAnimate, panelAnimate } =
      renderEntry(document);

    animateTransition(content, root, ANCHORED_ENTER, 'in');

    expect(contentAnimate).not.toHaveBeenCalled();
    expect(panelAnimate).toHaveBeenCalledTimes(1);
    expect(panel.style.transformOrigin).toBe('left top');
    content.remove();
  });
});
