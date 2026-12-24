import { useEffect, useReducer } from 'react';

import { usePerpsDepositSendingAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { PERPS_DEPOSIT_IN_FLIGHT_LIMIT_MS } from '@onekeyhq/shared/src/consts/perp';

import { createInPageStore } from '../../../components/InPageTwoColumn/createInPageStore';

type IPreparingDeposit = { receiverAddress: string; startedAt: number };

// Deposits that the forms of this window are preparing, closed forms included.
// Not a global atom: the note has to end with the window, which takes the
// deposit with it.
const preparingStore = createInPageStore<IPreparingDeposit[]>([]);

// Returns the function that ends the note.
export function notePerpsDepositPreparing(receiverAddress: string) {
  const deposit = {
    receiverAddress: receiverAddress.toLowerCase(),
    startedAt: Date.now(),
  };
  preparingStore.set([...preparingStore.get(), deposit]);
  return () => {
    preparingStore.set(preparingStore.get().filter((item) => item !== deposit));
  };
}

// Whether a deposit to this Perps account is being prepared, signed or sent,
// also when the form that started it was closed.
export function usePerpsDepositInFlight(receiverAddress?: string | null) {
  const preparing = preparingStore.useValue();
  const [sending] = usePerpsDepositSendingAtom();
  const [renderCount, renderAgain] = useReducer(
    (count: number) => count + 1,
    0,
  );
  const address = receiverAddress?.toLowerCase();
  // -Infinity when there is none
  const startedAt = Math.max(
    ...[...preparing, ...sending]
      .filter((deposit) => deposit.receiverAddress === address)
      .map((deposit) => deposit.startedAt),
  );
  // In both directions: the clock of the device can be set back meanwhile.
  const isInFlight =
    Math.abs(Date.now() - startedAt) < PERPS_DEPOSIT_IN_FLIGHT_LIMIT_MS;
  useEffect(() => {
    if (!isInFlight) return undefined;
    const timer = setTimeout(
      renderAgain,
      PERPS_DEPOSIT_IN_FLIGHT_LIMIT_MS - Math.abs(Date.now() - startedAt),
    );
    return () => clearTimeout(timer);
  }, [isInFlight, startedAt, renderCount]);
  return isInFlight;
}
