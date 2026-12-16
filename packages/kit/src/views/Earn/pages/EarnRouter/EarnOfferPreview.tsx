import { createContext, useContext, useLayoutEffect, useState } from 'react';
import type { PropsWithChildren } from 'react';

import type { IStakeTransactionConfirmation } from '@onekeyhq/shared/types/staking';

type IPreview = IStakeTransactionConfirmation | undefined;

const PreviewContext = createContext<IPreview>(undefined);
const PublishContext = createContext<((preview: IPreview) => void) | undefined>(
  undefined,
);

// Each deposit window has one active form. Its sibling facts strip can read
// the same confirmed preview without a second request or a global cache.
export function EarnOfferPreviewProvider({ children }: PropsWithChildren) {
  const [preview, setPreview] = useState<IPreview>();
  return (
    <PublishContext.Provider value={setPreview}>
      <PreviewContext.Provider value={preview}>
        {children}
      </PreviewContext.Provider>
    </PublishContext.Provider>
  );
}

export function usePublishEarnOfferPreview(preview: IPreview) {
  const publish = useContext(PublishContext);
  useLayoutEffect(() => {
    if (!publish || !preview) return undefined;
    publish(preview);
    return () => publish(undefined);
  }, [preview, publish]);
}

export function useEarnOfferPreview() {
  return useContext(PreviewContext);
}
