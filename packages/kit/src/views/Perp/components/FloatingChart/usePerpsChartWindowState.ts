import { useEffect, useState } from 'react';

import { PERPS_CHART_WINDOW_IPC } from '@onekeyhq/shared/src/types/desktop/perpsChartWindow';
import type { IPerpsChartWindowState } from '@onekeyhq/shared/src/types/desktop/perpsChartWindow';

const CLOSED_STATE: IPerpsChartWindowState = { isOpen: false };

/** Whether the desktop floating chart window is open, and on which token. */
export function usePerpsChartWindowState(): IPerpsChartWindowState {
  const [state, setState] = useState(CLOSED_STATE);
  useEffect(() => {
    let isPushed = false;
    const unsubscribe = globalThis.desktopApi?.addIpcEventListener(
      PERPS_CHART_WINDOW_IPC.STATE,
      (nextState: IPerpsChartWindowState) => {
        isPushed = true;
        setState(nextState?.isOpen ? nextState : CLOSED_STATE);
      },
    );
    // The window may have been opened before this chart mounted. A state
    // pushed while the answer was on its way is the newer one.
    void globalThis.desktopApi
      ?.getPerpsChartWindowState?.()
      .then((currentState) => {
        if (!isPushed && currentState?.isOpen) setState(currentState);
      })
      .catch(() => undefined);
    return () => {
      isPushed = true;
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, []);
  return state;
}
