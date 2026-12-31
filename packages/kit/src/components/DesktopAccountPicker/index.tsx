// Picking an account: a component of its own, on shadcn's components. The desktop sidebar and the browser's
// address open it; the app's own selector (AccountManagerStacks) is as it was, and still opens everywhere else. It goes
// inside the account selector's provider of the scene it is for, and is told what that scene tells the app's own.
//
//   <AccountSelectorProviderMirror config={{ sceneName, sceneUrl }} enabledNum={[0]}>
//     <DesktopAccountPicker num={0} editable>
//       <DesktopAccountPickerTrigger render={<Who … />} />
//     </DesktopAccountPicker>
//   </AccountSelectorProviderMirror>
//
// Asked for by the app itself, with nothing to stand beside, it is in the middle of the window:
//
//   <DesktopAccountPicker num={0} open={open} onOpenChange={setOpen} />
//
// Desktop only: import it from desktop files alone.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { TipGroup } from '@onekeyhq/components/src/desktop/tip';

import { List } from './List';
import { useMenus } from './Menus';
import { AskReferrals } from './referral';
import { Beside, InMiddle } from './Surface';
import { TriggerContext } from './Trigger';
import { useAccounts } from './useAccounts';
import { useOpen } from './useOpen';
import { isDragging } from './useReorder';

import type { IPickParams, IPickSite } from './types';

export { DesktopAccountPickerTrigger } from './Trigger';

// A menu of its own, which closes first.
const MENU = '[data-ws-pick-menu][data-open]';

// The key comes up after the list has gone.
const KEY_UP_MS = 400;
// The window it stands in lets go of the focus only once it has faded, so it is asked again after that.
const FOCUS_MS = [50, 300];

function Warm({ params }: { params: IPickParams }) {
  useAccounts(params);
  return null;
}

// Esc is the list's alone while it is open: what it stands in closes on the next one.
function useOwnEscape(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return undefined;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      if (document.querySelector(MENU) || isDragging()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.type === 'keydown') close();
    };
    globalThis.addEventListener('keydown', onEscape, true);
    globalThis.addEventListener('keyup', onEscape, true);
    return () => {
      globalThis.removeEventListener('keydown', onEscape, true);
      setTimeout(
        () => globalThis.removeEventListener('keyup', onEscape, true),
        KEY_UP_MS,
      );
    };
  }, [open, close]);
}

export type IDesktopAccountPickerProps = IPickParams & {
  // With its trigger in it, which it stands beside. None, and no anchor: in the middle of the window.
  children?: ReactNode;
  // Left out, it opens and closes by its trigger.
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  // What it stands beside when that is no trigger of its own, and opens and closes it by itself.
  anchor?: () => HTMLElement | null;
  // Which end of what it stands beside it lines up with.
  align?: 'start' | 'end';
  // Under the sidebar's account, -4 puts its rows exactly where that one is.
  alignOffset?: number;
  // The site in view, where what is picked is for it as well.
  site?: IPickSite;
};

export function DesktopAccountPicker({
  children,
  open: said,
  onOpenChange,
  anchor,
  align,
  alignOffset,
  site,
  ...params
}: IDesktopAccountPickerProps) {
  const [open, setOpen] = useOpen(said, onOpenChange);
  const [isWarm, setWarm] = useState(false);
  const trigger = useRef<HTMLElement>(null);
  const context = useMemo(() => ({ trigger, warm: () => setWarm(true) }), []);
  const latest = useRef({ open, anchor });
  latest.current = { open, anchor };
  const close = useCallback(() => {
    setOpen(false);
    // Back to what it stood beside, without its ring or its label: nobody went there to read it.
    const back = () => {
      const { open: isOpen, anchor: beside } = latest.current;
      if (isOpen || document.activeElement !== document.body) return;
      const quietly: FocusOptions & { focusVisible?: boolean } = {
        preventScroll: true,
        focusVisible: false,
      };
      (beside?.() ?? trigger.current)?.focus(quietly);
    };
    FOCUS_MS.forEach((ms) => setTimeout(back, ms));
  }, [setOpen]);
  useOwnEscape(open, close);
  const menus = useMenus({
    num: params.num,
    networkId: params.linkNetworkId,
    leave: close,
  });
  const list = { params, menus, close, site };
  return (
    <TipGroup>
      {isWarm && !open ? <Warm params={params} /> : null}
      {open && params.editable ? <AskReferrals /> : null}
      {anchor || children ? (
        <TriggerContext.Provider value={context}>
          <Beside
            open={open}
            onOpen={() => setOpen(true)}
            onClose={close}
            anchor={anchor}
            trigger={trigger}
            align={align}
            alignOffset={alignOffset}
            list={
              <List
                {...list}
                className="tw:max-h-[min(32rem,var(--available-height))] tw:rounded-lg!"
              />
            }
          >
            {children}
          </Beside>
        </TriggerContext.Provider>
      ) : (
        <InMiddle open={open} onClose={close}>
          <List
            {...list}
            className="tw:max-h-[min(32rem,calc(100vh-4rem))] tw:rounded-xl!"
          />
        </InMiddle>
      )}
      {menus.source}
    </TipGroup>
  );
}
