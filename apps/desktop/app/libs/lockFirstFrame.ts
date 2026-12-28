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

// The app may be a newer or an older one than the window's shell, as it updates by itself: what does not fit is left out.
const isWords = (value: unknown): value is string => typeof value === 'string';
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const readKept = (): IFirstFrame | undefined => {
  try {
    if (sessionStorage.getItem(FIRST_FRAME_SKIP_KEY)) return undefined;
    const kept: unknown = JSON.parse(
      localStorage.getItem(FIRST_FRAME_KEY) ?? 'null',
    );
    if (!isRecord(kept) || !isRecord(kept.colors)) return undefined;
    const { label, loadingLabel, fonts, colors } = kept;
    if (!isRecord(colors.light) || !isRecord(colors.dark)) return undefined;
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

const isDark = () => {
  const theme = localStorage.getItem('ONEKEY_THEME_PRELOAD');
  return (
    theme === 'dark' ||
    (theme !== 'light' &&
      globalThis.matchMedia('(prefers-color-scheme: dark)').matches)
  );
};

const styleOf = (css: string, id = '') =>
  Object.assign(document.createElement('style'), { id, textContent: css });

// How often it looks whether the app is up, and how many times in a row that has to be without a lock.
const LOOK = 60;
const TIMES = 5;

function paint(kept: IFirstFrame) {
  const theme = isDark() ? 'dark' : 'light';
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
  // The font stays: it is in already, and the app's own would come in once more.
  document.head.append(css, styleOf(kept.fonts));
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

export function paintLockFirstFrame() {
  const kept = readKept();
  if (!kept) return;
  if (document.body) {
    paint(kept);
    return;
  }
  const wait = new MutationObserver(() => {
    if (!document.body) return;
    wait.disconnect();
    paint(kept);
  });
  wait.observe(document, { childList: true, subtree: true });
}
