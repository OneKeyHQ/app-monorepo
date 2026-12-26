// PROTO(unlock) — dev-only (12-26): the loading as the page starts. With a passcode the desktop app always
// starts locked, and yet it showed three things in turn: the app's green icon in the middle of a blank window, this lock with
// a spinner, and then the field. Now the first thing painted is this door, shut, with the field's own box in its place, and
// the app comes up behind it: nothing moves, only what one can use arrives. A copy of the door is left for the next start
// (no words, no account, nothing of the wallet), and unlock/window/boot.cjs paints it before the app's code is there.
// Since the thirty-eighth round one can type into it from that first frame on: what is typed goes along into the field when it
// comes, and Return counts. Lost, the first letters made a right passcode a wrong one, and ten of those erase the app's data.
import { useLayoutEffect } from 'react';
import type { RefObject } from 'react';

import { useIntl } from 'react-intl';

import { Loader2Icon } from '@onekeyhq/components/src/desktop/icons';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { unlock } from './store';

import type { IHour } from './hours';

const BOOT = 'unl-boot';
const KEPT = '$$proto_unlock_boot';

export function Waiting() {
  const intl = useIntl();
  const label = intl.formatMessage({
    id: ETranslations.auth_enter_your_passcode,
  });
  return (
    <div className="unl-waiting">
      <input
        type="password"
        autoComplete="current-password"
        spellCheck={false}
        aria-label={label}
        placeholder={label}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.dataset.sent = '';
          // Held still to be looked at, it is not the way in.
          else if (unlock.get().view) unlock.set({ view: undefined });
        }}
      />
      {/* The one it checks with, in the same place. */}
      <span
        role="progressbar"
        aria-label={intl.formatMessage({
          id: ETranslations.tray_loading_title,
        })}
      >
        <Loader2Icon aria-hidden />
      </span>
    </div>
  );
}

// What was typed before the field was there: into the first door's box, or into the lock's own.
const early = () =>
  document.querySelector<HTMLInputElement>(`#${BOOT} .unl-waiting input`) ??
  document.querySelector<HTMLInputElement>(
    '.unl:not([data-opening]) .unl-waiting input',
  );
export const typedEarly = () => early()?.value ?? '';
export const takeEarly = () => {
  const input = early();
  const taken = {
    typed: input?.value ?? '',
    isSent: input?.dataset.sent !== undefined,
  };
  if (input) {
    input.value = '';
    delete input.dataset.sent;
  }
  return taken;
};

const strip = (from: Element) => {
  const lock = from.cloneNode(true) as HTMLElement;
  lock
    .querySelectorAll(
      '.unl-words, .unl-forgot, .unl-asked > :not(.unl-waiting)',
    )
    .forEach((element) => element.remove());
  for (const element of [lock, ...lock.querySelectorAll('*')]) {
    for (const name of element.getAttributeNames())
      if (/^data-(sentry|testid|next|waited|base-ui)/.test(name))
        element.removeAttribute(name);
  }
  lock.setAttribute('data-booting', '');
  return lock.outerHTML;
};

// What the styles take from the app, which has not come yet then: in both themes, as it may start in the other.
const colors = (css: string) => {
  const own = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map(([, n]) => n));
  const asked = new Set(
    [...css.matchAll(/var\((--[\w-]+)/g)].map(([, n]) => n),
  );
  return ['light', 'dark']
    .map((theme) => {
      const probe = document.body.appendChild(document.createElement('i'));
      probe.className = `t_${theme}`;
      const style = getComputedStyle(probe);
      const said = [...asked]
        .filter((name) => !own.has(name))
        .map((name) => [name, style.getPropertyValue(name)])
        .filter(([, value]) => value)
        .map((pair) => pair.join(':'))
        .join(';');
      probe.remove();
      return `#${BOOT}.t_${theme}{${said}}`;
    })
    .join('');
};

// And its letters, or the first words would change shape half a second later. Until they are in, there are none.
const letters = () => {
  const [family] = getComputedStyle(document.documentElement)
    .getPropertyValue('--ws-font')
    .split(',');
  return [...document.styleSheets]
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

export function useBoot(inside: RefObject<Element | null>, time?: IHour) {
  // In the same frame the real one is there, the copy goes.
  useLayoutEffect(() => {
    const lock = inside.current?.parentElement;
    const boot = document.getElementById(BOOT);
    if (!lock) return;
    const isThere = Boolean(lock.querySelector('.unl-asked .unl-field input'));
    lock.toggleAttribute('data-waited', Boolean(boot) || !isThere);
    const box = lock.querySelector<HTMLInputElement>('.unl-waiting input');
    if (box && !isThere) {
      const { typed, isSent } = takeEarly();
      box.value = typed;
      if (isSent) box.dataset.sent = '';
      box.focus();
    }
    if (!boot) return;
    // Both count from when the page began, so the ring goes on turning from where it is.
    lock
      .querySelector('.unl-waiting svg')
      ?.getAnimations()
      .forEach((animation) => {
        animation.startTime = 0;
      });
    boot.remove();
    document.getElementById(`${BOOT}-css`)?.remove();
  }, [inside]);

  // As a lock comes, the app gives the focus to the layer it is in, and all that is typed then would be lost: it goes on to
  // the field, or to its box while there is none.
  useLayoutEffect(() => {
    const lock = inside.current?.parentElement;
    const pass = ({ target }: FocusEvent) => {
      if (!lock || !(target instanceof Element) || !target.contains(lock))
        return;
      const input =
        lock.querySelector<HTMLInputElement>('.unl-asked .unl-field input') ??
        lock.querySelector<HTMLInputElement>('.unl-waiting input');
      input?.focus();
    };
    document.addEventListener('focusin', pass);
    return () => document.removeEventListener('focusin', pass);
  }, [inside]);

  useLayoutEffect(() => {
    const timer = setTimeout(() => {
      const lock = inside.current?.parentElement;
      // As it opens it is no longer the door to begin with: the one kept before stays.
      if (!lock || 'opening' in lock.dataset) return;
      const css = document.getElementById('proto-unl-css')?.textContent ?? '';
      localStorage.setItem(
        KEPT,
        JSON.stringify({
          html: strip(lock),
          letters: letters(),
          css: colors(css) + css,
        }),
      );
    }, 800);
    return () => clearTimeout(timer);
  }, [inside, time]);
}

const HELD = '[data-view="start"], [data-view="slow"]';
const WAITS = `.unl:is([data-booting], ${HELD}, :has(.unl-asked > :not(.unl-waiting) [role="progressbar"]):not(:has(.unl-asked .unl-field input)))`;
export const BOOT_CSS = `
#${BOOT} { position: fixed; inset: 0; z-index: 2147483000; -webkit-app-region: drag; }
#${BOOT}[data-over] { opacity: 0; pointer-events: none; transition: opacity 150ms ease-out; }
/* The field's own box, at its own place, ready to be typed into: what comes, comes into it. */
.unl-waiting { position: absolute; inset: 0 0 auto; display: none; height: 40px; border-radius: 10px; background: var(--unl-in); box-shadow: var(--ws-ring), var(--ws-shadow-sm); -webkit-app-region: no-drag; }
.unl-waiting:has(input:focus-visible) { box-shadow: 0 0 0 1px color-mix(in srgb, var(--text) 32%, transparent), 0 0 0 4px color-mix(in srgb, var(--text) 9%, transparent), var(--ws-shadow-sm); }
.unl-waiting input { position: absolute; inset: 0; box-sizing: border-box; width: 100%; height: 100%; margin: 0; padding: 0 46px 0 13px; border: 0; outline: 0; background: none; color: inherit; font: inherit; font-size: 15px; }
.unl-waiting input::placeholder { color: var(--unl-hint); opacity: 1; }
${WAITS} .unl-waiting { display: block; }
${WAITS} .unl-asked:has(> .unl-waiting) > :not(.unl-waiting) { visibility: hidden; }
${WAITS} .unl-forgot { visibility: hidden; }
/* A quick start says nothing. Where the field shows that it is checking, a slow one shows that it is coming. */
.unl-waiting svg { position: absolute; right: 8.2px; top: 12px; width: 16px; height: 16px; color: var(--iconSubdued); pointer-events: none; animation: unl-w-come 200ms ease-out 600ms backwards, unl-w-turn 1s linear infinite; will-change: transform; }
[data-view="start"] .unl-waiting svg { display: none; }
[data-view="slow"] .unl-waiting svg { animation: unl-w-turn 1s linear infinite; }
@keyframes unl-w-come { from { opacity: 0; } }
@keyframes unl-w-turn { to { transform: rotate(1turn); } }
/* What else can be used arrives at once, and only where it was waited for: locking by hand covers at once, as ever. */
.unl[data-waited]:has(.unl-asked .unl-field input) :is(.unl-field [data-slot="input-group-addon"], .unl-forgot) { animation: unl-w-come 180ms ease-out; }
/* And only then the pen. */
.unl:not(:has(.unl-asked .unl-field input)) .unl-words { animation-play-state: paused; }
@media (prefers-reduced-motion: reduce) { .unl-waiting svg { animation: unl-w-come 200ms ease-out 600ms backwards, unl-w-turn 2.4s linear infinite; } }
`;
