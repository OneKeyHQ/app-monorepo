import {
  type ReactNode,
  type RefObject,
  createContext,
  useContext,
  useLayoutEffect,
  useState,
} from 'react';

import { useIntl } from 'react-intl';

import {
  DialogContainer,
  type IDialogInstance,
  Theme,
  useThemeName,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { SwapReviewVeil } from './SwapReviewBackground';

const PrivateReviewContext = createContext<
  ((active: boolean) => void) | undefined
>(undefined);

const surface = {
  // Let the absolute veil fill the common parent of the header and content.
  position: 'static',
  // Dialog uses bg for the sheet and safe area. Keep the content above the veil clear.
  bg: '#101010',
  style: { backgroundColor: 'transparent' },
} as const;

function PrivateReviewDialog({
  dialogRef,
  children,
}: {
  dialogRef: RefObject<IDialogInstance | null>;
  children: ReactNode;
}) {
  const [active, setActive] = useState(true);
  const theme = useThemeName();
  const intl = useIntl();
  return (
    <PrivateReviewContext.Provider value={setActive}>
      <Theme name={active ? 'dark' : theme}>
        <DialogContainer
          ref={dialogRef}
          title={intl.formatMessage({ id: ETranslations.global_review_order })}
          showFooter={false}
          contentContainerProps={active ? surface : undefined}
          renderContent={
            <>
              {active ? <SwapReviewVeil /> : null}
              {children}
            </>
          }
          onClose={async () => undefined}
        />
      </Theme>
    </PrivateReviewContext.Provider>
  );
}

export function getSwapReviewPresentation(
  isPrivate: boolean,
  renderContent: ReactNode,
) {
  if (!platformEnv.isNative || !isPrivate) {
    return { renderContent };
  }
  return {
    dialogContainer: ({ ref }: { ref: RefObject<IDialogInstance | null> }) => (
      <PrivateReviewDialog dialogRef={ref}>{renderContent}</PrivateReviewDialog>
    ),
  };
}

// Keep the original dialog mounted across slippage editing and result states.
export function usePrivateReviewBackground(isReview: boolean) {
  const setActive = useContext(PrivateReviewContext);
  useLayoutEffect(() => {
    setActive?.(isReview);
  }, [isReview, setActive]);
  return !!setActive && isReview;
}
