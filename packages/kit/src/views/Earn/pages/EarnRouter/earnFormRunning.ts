import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';

// A form in the Earn window that has started a deposit or a swap holds the
// window still until it ends (D205, D234): the offer cards, the kind's
// comparison row, the facts' way to the details page and the title's pick.
// Otherwise a switch mid-run lands the done view on another offer, or none
type IEarnFormRunningBegin = () => () => void;

export const EarnFormRunningContext = createContext<
  IEarnFormRunningBegin | undefined
>(undefined);

// The window's side: whether any of its forms runs. Each run is counted, so
// a form handing over to the next (a swap to its deposit) never reads idle
// while either one still runs
export function useEarnFormRunningState() {
  const [runs, setRuns] = useState(0);
  const begin = useCallback<IEarnFormRunningBegin>(() => {
    let isEnded = false;
    setRuns((count) => count + 1);
    return () => {
      if (isEnded) return;
      isEnded = true;
      setRuns((count) => Math.max(0, count - 1));
    };
  }, []);
  return { isRunning: runs > 0, begin };
}

export type IEarnServerOrderDepositReceipt = {
  target?: string;
  targetLogoURI?: string;
  provider?: string;
};

export type IEarnServerOrderDepositHost = {
  portfolioLabel: string;
  getReceipt?: () => IEarnServerOrderDepositReceipt;
  onPortfolio: (provider?: string) => void;
};

export const EarnServerOrderDepositContext =
  createContext<IEarnServerOrderDepositHost | null>(null);

// A form's side: running while `isRunning`, and no longer once it unmounts
export function useReportEarnFormRunning(isRunning: boolean) {
  const begin = useContext(EarnFormRunningContext);
  useEffect(() => {
    if (!begin || !isRunning) return undefined;
    return begin();
  }, [begin, isRunning]);
}
