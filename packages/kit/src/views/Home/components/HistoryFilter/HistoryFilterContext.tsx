import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { MutableRefObject, ReactNode } from 'react';

import type { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { defaultHistoryFilterConditions } from './historyFilterUtils';

import type { IHistoryFilterConditions, IHistoryFilterDerived } from './types';

type IConditionsContext = {
  conditions: IHistoryFilterConditions;
  setConditions: (patch: Partial<IHistoryFilterConditions>) => void;
  clearConditions: () => void;
  // The account and network the History list last showed. Kept here because
  // the list remounts when either changes; a token belongs to one network.
  listOwnerRef: MutableRefObject<string | undefined>;
};

const ConditionsContext = createContext<IConditionsContext | null>(null);
const DerivedContext = createContext<IHistoryFilterDerived | null>(null);
// Kept apart from the derived value so the list that publishes it does not
// re-render on its own updates.
const SetDerivedContext = createContext<
  ((patch: Partial<IHistoryFilterDerived>) => void) | null
>(null);

const emptyDerived: IHistoryFilterDerived = {
  tokens: [],
};

// Small screens set the filters on a modal page, which the navigator mounts
// outside the home page; each provider hands its values over through here.
// Entries are per provider: a URL account page stacks a second home page over
// the first, and the page must reach the one it was opened from.
type IHandedOver = {
  conditions: IConditionsContext | null;
  derived: IHistoryFilterDerived | null;
};
const nothingHandedOver: IHandedOver = { conditions: null, derived: null };
const handedOver = new Map<string, IHandedOver>();
const handOverListeners = new Set<() => void>();
function handOver(owner: string, next?: IHandedOver) {
  if (next) handedOver.set(owner, next);
  else handedOver.delete(owner);
  handOverListeners.forEach((listener) => listener());
}
function subscribeHandOver(listener: () => void) {
  handOverListeners.add(listener);
  return () => {
    handOverListeners.delete(listener);
  };
}

// What the filter page needs to find its home page and that page's account.
export type IHistoryFilterOwner = {
  owner: string;
  sceneName: EAccountSelectorSceneName;
};
const OwnerContext = createContext<IHistoryFilterOwner | null>(null);

// The filter row lives in the home page's sub-header and the list in the
// History tab; both sit under this provider.
export function HistoryFilterProvider({
  sceneName,
  children,
}: {
  sceneName: EAccountSelectorSceneName;
  children: ReactNode;
}) {
  const owner = useId();
  const [conditions, setConditionsState] = useState(
    defaultHistoryFilterConditions,
  );
  const [derived, setDerivedState] = useState(emptyDerived);
  const listOwnerRef = useRef<string | undefined>(undefined);
  const setConditions = useCallback(
    (patch: Partial<IHistoryFilterConditions>) =>
      setConditionsState((prev) => ({ ...prev, ...patch })),
    [],
  );
  const clearConditions = useCallback(
    () => setConditionsState(defaultHistoryFilterConditions),
    [],
  );
  const setDerived = useCallback(
    (patch: Partial<IHistoryFilterDerived>) =>
      setDerivedState((prev) => ({ ...prev, ...patch })),
    [],
  );
  const conditionsValue = useMemo(
    () => ({ conditions, setConditions, clearConditions, listOwnerRef }),
    [conditions, setConditions, clearConditions],
  );
  useEffect(() => {
    handOver(owner, { conditions: conditionsValue, derived });
  }, [owner, conditionsValue, derived]);
  useEffect(() => () => handOver(owner), [owner]);
  const ownerValue = useMemo(() => ({ owner, sceneName }), [owner, sceneName]);
  return (
    <OwnerContext.Provider value={ownerValue}>
      <ConditionsContext.Provider value={conditionsValue}>
        <SetDerivedContext.Provider value={setDerived}>
          <DerivedContext.Provider value={derived}>
            {children}
          </DerivedContext.Provider>
        </SetDerivedContext.Provider>
      </ConditionsContext.Provider>
    </OwnerContext.Provider>
  );
}

// Null outside the home page.
export function useHistoryFilterOwner() {
  return useContext(OwnerContext);
}

// Null outside the home page (for example other users of the history list).
export function useHistoryFilterConditions() {
  return useContext(ConditionsContext);
}

export function useHistoryFilterDerived() {
  return useContext(DerivedContext) ?? emptyDerived;
}

export function useSetHistoryFilterDerived() {
  return useContext(SetDerivedContext);
}

// For the filter page: its home page's filter, as if the page sat inside it.
// Null conditions mean that home page is gone.
export function HistoryFilterHandOverProvider({
  owner,
  children,
}: {
  owner: string;
  children: ReactNode;
}) {
  const read = useCallback(
    () => handedOver.get(owner) ?? nothingHandedOver,
    [owner],
  );
  const value = useSyncExternalStore(subscribeHandOver, read, read);
  return (
    <ConditionsContext.Provider value={value.conditions}>
      <DerivedContext.Provider value={value.derived}>
        {children}
      </DerivedContext.Provider>
    </ConditionsContext.Provider>
  );
}
