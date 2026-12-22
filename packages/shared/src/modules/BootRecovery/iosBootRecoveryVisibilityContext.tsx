import type { PropsWithChildren } from 'react';
import { createContext, useContext } from 'react';

const IOSBootRecoveryMainUIVisibilityContext = createContext(true);

export function IOSBootRecoveryMainUIVisibilityProvider({
  visible,
  children,
}: PropsWithChildren<{ visible: boolean }>) {
  const parentVisible = useContext(IOSBootRecoveryMainUIVisibilityContext);
  return (
    <IOSBootRecoveryMainUIVisibilityContext.Provider
      value={parentVisible && visible}
    >
      {children}
    </IOSBootRecoveryMainUIVisibilityContext.Provider>
  );
}

export function useIOSBootRecoveryMainUIVisibility(): boolean {
  return useContext(IOSBootRecoveryMainUIVisibilityContext);
}
