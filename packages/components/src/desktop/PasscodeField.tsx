// The field a passcode is typed into: how it looks and how it is typed into. The form it is in, when it is checked and when the
// finger is asked for come from where it is used (kit's components/Password/components/PassField.desktop.tsx). It takes what
// an input takes.
import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ComponentPropsWithRef, MouseEvent, ReactNode } from 'react';

import { Glyph } from './Glyph';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from './ui/input-group';
import { Spinner } from './ui/spinner';

const SHAKE = ['0', '-7px', '6px', '-4px', '2px', '0'];

// A Mac says no to a password by shaking its head. Of the field, given its input, it is the box that shakes and not its words.
export function shake(element?: Element | null) {
  if (globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = element?.closest('.ws-pass [data-slot="input-group"]');
  (box ?? element)?.animate(
    { transform: SHAKE.map((x) => `translateX(${x})`) },
    { duration: 320, easing: 'ease-out' },
  );
}

// Where it is, which is what its end and its hint show:
//   finger    Touch ID can be asked for
//   asking    it is being waited for
//   typed     what is typed can be shown, and sent
//   checking  it is being checked
//   done      it was right
export type IPasscodeState =
  | 'finger'
  | 'asking'
  | 'typed'
  | 'checking'
  | 'done';

export function PasscodeField({
  label,
  state,
  dots = 0,
  finger,
  send,
  said,
  until,
  action,
  className,
  'aria-invalid': isInvalid,
  ...input
}: Omit<ComponentPropsWithRef<'input'>, 'type' | 'placeholder'> & {
  // Its name, and its hint while nothing is typed.
  label: string;
  state?: IPasscodeState;
  // How many letters there were, once it is done and they are wiped.
  dots?: number;
  finger?: { label: string; icon?: ReactNode; onClick: () => void };
  // An arrow in the field, for a form without a button of its own.
  send?: { label: string; disabled?: boolean };
  said?: ReactNode;
  // How long to wait, which does not hide what else is said.
  until?: ReactNode;
  // What can be done about it.
  action?: ReactNode;
}) {
  const saidId = useId();
  const [isShown, setIsShown] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const hasDots = state === 'done' && dots > 0;
  const isFinger = state === 'asking' || state === 'done';
  const hint = (isFinger && finger?.label) || label;

  // Chromium puts the caret at the start when the type changes, and what is typed next would go there. It does so at the next
  // layout, so that is asked for first.
  const caretRef = useRef<[number | null, number | null]>(undefined);
  useLayoutEffect(() => {
    const element = boxRef.current?.querySelector('input');
    if (!element || !caretRef.current) return;
    element.getBoundingClientRect();
    element.setSelectionRange(...caretRef.current);
    caretRef.current = undefined;
  }, [isShown]);
  const show = useCallback(() => {
    const element = boxRef.current?.querySelector('input');
    caretRef.current = [
      element?.selectionStart ?? null,
      element?.selectionEnd ?? null,
    ];
    setIsShown((was) => !was);
  }, []);
  // Pressed on the way to typing on: the caret stays where it is. By key, the button keeps the focus.
  const keepCaret = useCallback((event: MouseEvent) => {
    event.preventDefault();
    boxRef.current?.querySelector('input')?.focus();
  }, []);

  return (
    <div
      className={className ? `ws-pass ${className}` : 'ws-pass'}
      data-asking={state === 'asking' ? '' : undefined}
      data-dots={hasDots ? '' : undefined}
    >
      <InputGroup ref={boxRef}>
        <InputGroupInput
          autoComplete="current-password"
          spellCheck={false}
          {...input}
          type={isShown ? 'text' : 'password'}
          aria-label={label}
          placeholder={hasDots ? '•'.repeat(dots) : hint}
          aria-invalid={isInvalid}
          aria-describedby={saidId}
        />
        <InputGroupAddon align="inline-end" onMouseDown={keepCaret}>
          {state === 'done' ? (
            <Glyph name="check" className="ws-pass-done" />
          ) : null}
          {state === 'checking' ? <Spinner /> : null}
          {finger && (state === 'finger' || state === 'asking') ? (
            // A plain button of the desktop's own, and there is one of it.
            // oxlint-disable-next-line onekey/require-testid
            <InputGroupButton
              size="icon-xs"
              aria-label={finger.label}
              onClick={finger.onClick}
            >
              {finger.icon ? (
                <span className="ws-pass-finger">{finger.icon}</span>
              ) : (
                <Glyph name="fingerprint" className="ws-pass-finger" />
              )}
            </InputGroupButton>
          ) : null}
          {state === 'typed' ? (
            <>
              <InputGroupButton
                size="icon-xs"
                aria-label={isShown ? 'Hide passcode' : 'Show passcode'}
                onClick={show}
              >
                <Glyph name={isShown ? 'eyeOff' : 'eye'} />
              </InputGroupButton>
              {send ? (
                <InputGroupButton
                  size="icon-xs"
                  type="submit"
                  aria-label={send.label}
                  disabled={send.disabled}
                  data-testid="verifying-password"
                >
                  <Glyph name="arrowRight" />
                </InputGroupButton>
              ) : null}
            </>
          ) : null}
        </InputGroupAddon>
      </InputGroup>
      <p
        id={saidId}
        className="ws-pass-said"
        role="status"
        data-error={isInvalid ? '' : undefined}
      >
        {said}
        {until ? <span className="ws-pass-until">{until}</span> : null}
        {action}
      </p>
    </div>
  );
}
