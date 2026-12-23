import { createContext, useContext, useMemo } from 'react';

import { useIsFocused, useNavigation } from '@react-navigation/native';

import type { IModalNavigationProp } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import type {
  EIntercomRoutes,
  IIntercomParamList,
  IIntercomSupportRoute,
} from '@onekeyhq/shared/src/routes/intercom';

type ISupportPanelContext = {
  // The panel is open and the app is not locked.
  visible: boolean;
  show: (screen: EIntercomRoutes, params: IIntercomSupportRoute) => void;
  close: () => void;
};

// Set for the pages of the support panel, which has a navigation of its own.
export const SupportPanelContext = createContext<
  ISupportPanelContext | undefined
>(undefined);

type ISupportNavigation = {
  push: ISupportPanelContext['show'];
  pop: () => void;
  close: () => void;
  setParams: (params: Partial<IIntercomSupportRoute>) => void;
};

// The support pages are the same in the panel and in the app's modal stack.
// They move through this, so that neither has to know where it is.
export function useSupportNavigation(): ISupportNavigation {
  const panel = useContext(SupportPanelContext);
  const page = useAppNavigation<IModalNavigationProp<IIntercomParamList>>();
  const stack = useNavigation<IModalNavigationProp<IIntercomParamList>>();
  return useMemo(
    () =>
      panel
        ? {
            push: panel.show,
            pop: () => {
              if (stack.canGoBack()) stack.goBack();
              else panel.close();
            },
            close: panel.close,
            setParams: (params) => stack.setParams(params),
          }
        : {
            push: (screen, params) => page.push(screen, params),
            pop: page.pop,
            close: page.popStack,
            setParams: (params) => page.setParams(params),
          },
    [panel, page, stack],
  );
}

// Whether the user sees this support page. The app's own check also counts the
// pages opened after it, which cover a page but not the panel.
export function useSupportIsFocused() {
  const panel = useContext(SupportPanelContext);
  const pageFocused = useRouteIsFocused();
  const focused = useIsFocused();
  return panel ? panel.visible && focused : pageFocused;
}
