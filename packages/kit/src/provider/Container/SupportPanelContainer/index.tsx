import {
  Suspense,
  lazy,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ComponentProps } from 'react';

import { notifyIntercomOpenFailed } from '@onekeyhq/shared/src/modules3rdParty/intercom/openFailure';

import { ErrorBoundarySimple } from '../../../components/ErrorBoundary';
import {
  closeSupportPanel,
  getSupportPanel,
  removeSupportPanel,
  subscribeToSupportPanel,
} from '../../../views/Intercom/client/supportPanel';

import type { SupportPanel } from '../../../views/Intercom/components/SupportPanel';

type ISupportPanelProps = ComponentProps<typeof SupportPanel>;

// Lazy: the panel and its pages stay off the startup graph.
const loadSupportPanel = () =>
  import('../../../views/Intercom/components/SupportPanel').then((m) => ({
    default: m.SupportPanel,
  }));

function OpenSupportPanel(props: ISupportPanelProps) {
  // Made for each opening, so the next one loads again after a failure.
  const [Panel] = useState(() => lazy(loadSupportPanel));
  return (
    <ErrorBoundarySimple
      fallback={null}
      onError={(error) => {
        closeSupportPanel();
        removeSupportPanel(props.panel.id);
        notifyIntercomOpenFailed(error);
      }}
    >
      <Suspense fallback={null}>
        <Panel {...props} />
      </Suspense>
    </ErrorBoundarySimple>
  );
}

/** Support beside the pages of a wide window. Phones have a page for it. */
export function SupportPanelContainer() {
  const panel = useSyncExternalStore(subscribeToSupportPanel, getSupportPanel);
  const ownsKey: ISupportPanelProps['ownsKey'] = useRef(undefined);

  // Some of the app listens for keys in the capture phase, so it sees them
  // before the panel does: Escape closes the page, the dialog or the chart
  // tool behind it, or cancels a device step. Listeners on one target run in
  // the order they were added. These are the first, added before the effects
  // of any page, and keep the keys of the panel from all others.
  useLayoutEffect(() => {
    // The rest of a key press belongs to where it began.
    let isPanelKey = false;
    const onKey = (event: KeyboardEvent) => {
      if (event.type === 'keydown')
        isPanelKey = ownsKey.current?.(event) ?? false;
      // Other keys pass: the text field that has the focus needs them, and the
      // panel stops them on their way back.
      if (
        isPanelKey &&
        (event.key === 'Escape' || event.target === document.body)
      )
        event.stopImmediatePropagation();
    };
    globalThis.addEventListener('keydown', onKey, true);
    globalThis.addEventListener('keypress', onKey, true);
    globalThis.addEventListener('keyup', onKey, true);
    return () => {
      globalThis.removeEventListener('keydown', onKey, true);
      globalThis.removeEventListener('keypress', onKey, true);
      globalThis.removeEventListener('keyup', onKey, true);
    };
  }, []);

  return panel ? (
    <OpenSupportPanel key={panel.id} panel={panel} ownsKey={ownsKey} />
  ) : null;
}
