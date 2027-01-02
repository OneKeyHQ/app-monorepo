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
  useThemeName,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { SwapReviewVeil } from './SwapReviewBackground';

const PrivateReviewContext = createContext<
  ((active: boolean) => void) | undefined
>(undefined);

const lightSurface = {
  // Let the absolute veil fill the common parent of the header and content.
  position: 'static',
  // Dialog uses bg for the sheet and safe area. Keep the content above the veil clear.
  bg: '$bg',
  style: { backgroundColor: 'transparent' },
} as const;

const darkSurface = { ...lightSurface, bg: '#101010' } as const;
// On wide screens the centered card owns the rounded corners around the veil.
const centeredCard = { overflow: 'hidden' } as const;

function PrivateReviewDialog({
  dialogRef,
  children,
}: {
  dialogRef: RefObject<IDialogInstance | null>;
  children: ReactNode;
}) {
  const [active, setActive] = useState(true);
  const isDark = useThemeName() === 'dark';
  const surface = isDark ? darkSurface : lightSurface;
  const intl = useIntl();
  return (
    <PrivateReviewContext.Provider value={setActive}>
      <DialogContainer
        ref={dialogRef}
        title={intl.formatMessage({ id: ETranslations.global_review_order })}
        showFooter={false}
        contentContainerProps={active ? surface : undefined}
        floatingPanelProps={active ? centeredCard : undefined}
        renderContent={
          <>
            {active ? <SwapReviewVeil isDark={isDark} /> : null}
            {children}
          </>
        }
        onClose={async () => undefined}
      />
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
