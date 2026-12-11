import type { ReactNode } from 'react';

import { createPortal } from 'react-dom';

import { Theme, useThemeName } from '@onekeyhq/components';

export function EarnDesktopGuidePortal({ children }: { children: ReactNode }) {
  const themeName = useThemeName();
  return typeof document === 'undefined'
    ? null
    : createPortal(
        <Theme name={themeName === 'dark' ? 'dark' : 'light'} forceClassName>
          {children}
        </Theme>,
        document.body,
      );
}
