// The lock's door as the window's first frame, before the app's code is there. Only where the last start had a passcode, which
// is what the lock leaves something behind for (IFirstFrame); the lock takes the door away as it comes up itself, and if the
// app comes up without one, the door goes by itself. It is only a picture with a box to type into: it unlocks nothing, and the
// app checks what was typed as always.
import {
  FIRST_FRAME_CSS,
  FIRST_FRAME_ID,
  FIRST_FRAME_KEY,
  FIRST_FRAME_SKIP_KEY,
  colorsAsked,
  firstFrameHtml,
} from '@onekeyhq/components/src/desktop/lock/firstFrame';
import type { IFirstFrame } from '@onekeyhq/components/src/desktop/lock/firstFrame';
import { hourNow } from '@onekeyhq/components/src/desktop/lock/hours';
import { MS } from '@onekeyhq/components/src/desktop/tokens';

import {
  fontsOf,
  isRecord,
  isWords,
  onceThereIsABody,
  readColors,
  styleOf,
  themeNow,
} from './firstFrameTools';

const readKept = (): IFirstFrame | undefined => {
  try {
    if (sessionStorage.getItem(FIRST_FRAME_SKIP_KEY)) return undefined;
    const kept: unknown = JSON.parse(
      localStorage.getItem(FIRST_FRAME_KEY) ?? 'null',
    );
    if (!isRecord(kept)) return undefined;
    const { label, loadingLabel, fonts } = kept;
    const colors = readColors(kept.colors);
    if (!colors) return undefined;
    return {
      label: isWords(label) ? label : '',
      loadingLabel: isWords(loadingLabel) ? loadingLabel : '',
      fonts: isWords(fonts) ? fonts : '',
      colors: colors as IFirstFrame['colors'],
    };
  } catch {
    return undefined;
  }
};

// How often it looks whether the app is up, and how many times in a row that has to be without a lock.
const LOOK = 60;
const TIMES = 5;

function paint(kept: IFirstFrame) {
  const theme = themeNow();
  const css = styleOf(FIRST_FRAME_CSS, `${FIRST_FRAME_ID}-css`);
  const door = document.createElement('div');
  door.id = FIRST_FRAME_ID;
  door.className = `t_${theme}`;
  door.innerHTML = firstFrameHtml(hourNow());
  colorsAsked().forEach((name) => {
    const color = kept.colors[theme][name];
    if (isWords(color)) door.style.setProperty(name, color);
  });
  const input = door.querySelector('input');
  if (input) {
    input.placeholder = kept.label;
    input.setAttribute('aria-label', kept.label);
    // What is typed from here on, and that it was sent, go along into the lock's field.
    input.addEventListener('keydown', ({ key }) => {
      if (key === 'Enter') input.dataset.sent = '';
    });
  }
  door
    .querySelector('[role="progressbar"]')
    ?.setAttribute('aria-label', kept.loadingLabel);
  document.head.append(css, fontsOf(kept.fonts));
  document.body.append(door);
  input?.focus();
  // It counts from when the page began, as the lock's own does after it.
  door
    .querySelector('.unl-waiting svg')
    ?.getAnimations?.()
    .forEach((animation) => {
      animation.startTime = 0;
    });

  let without = 0;
  const timer = setInterval(() => {
    if (!door.isConnected) {
      clearInterval(timer);
      return;
    }
    const isUp =
      !document.querySelector('.onekey-index-html-preload-image') &&
      !document.querySelector('.unl:not([data-booting])');
    without = isUp ? without + 1 : 0;
    if (without < TIMES) return;
    clearInterval(timer);
    // There is no passcode any more: the next start is the app's plain one.
    localStorage.removeItem(FIRST_FRAME_KEY);
    door.setAttribute('data-over', '');
    setTimeout(() => {
      door.remove();
      css.remove();
    }, MS.fade);
  }, LOOK);
}

// Says whether there is a door to paint.
export function paintLockFirstFrame() {
  const kept = readKept();
  if (!kept) return false;
  onceThereIsABody(() => paint(kept));
  return true;
}
