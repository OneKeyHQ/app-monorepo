// Hands the focus on when what had it scrolls or goes away. Web only.
const MAX_FRAMES = 120;

// The target may only mount a few frames later (a folded protocol, new chips).
export function focusWhenReady(
  find: () => HTMLElement | null | undefined,
  options?: FocusOptions,
) {
  let frames = 0;
  const tick = () => {
    const element = find();
    if (element) {
      element.focus(options);
      return;
    }
    frames += 1;
    if (frames < MAX_FRAMES) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

export function buildProtocolFocusKey({
  protocol,
  networkId,
}: {
  protocol: string;
  networkId: string;
}) {
  return `${networkId}|${protocol}`;
}

export function findProtocolBar(key: string) {
  return document.querySelector<HTMLElement>(
    `[data-defi-card-header="${CSS.escape(key)}"] > button`,
  );
}

// Makes a plain box act like a button from the keyboard.
export function buttonKeyboardProps(onPress: () => void) {
  return {
    tabIndex: 0 as const,
    onKeyDown: (event: { key: string; preventDefault: () => void }) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onPress();
      }
    },
  };
}
