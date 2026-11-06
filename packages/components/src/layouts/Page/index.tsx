import { useMemo, useRef } from 'react';

import { withStaticProperties } from '@onekeyhq/components/src/shared/tamagui';

import { PageBody } from './PageBody';
import { PageBackButton, PageClose, PageCloseButton } from './PageClose';
import { PageContainer } from './PageContainer';
import { PageContentContainer } from './PageContentContainer';
import { PageContext } from './PageContext';
import { Every, PageEvery } from './PageEvery';
import { PageFooter } from './PageFooter';
import {
  FooterActions,
  FooterCancelButton,
  FooterConfirmButton,
  usePageNavigation,
} from './PageFooterActions';
import { PageHeader } from './PageHeader';
import { PageLifeCycle } from './PageLifeCycle';
import { PageOverlayOwner } from './PageOverlayOwner';

import type { IPageFooterRef } from './PageContext';
import type { IPageProps } from './type';

export type {
  IPageProps,
  IPageFooterProps,
  IPageFooterSafeAreaBottomMode,
  IPageLifeCycle,
  IPageContentContainerProps,
  IPageContentContainerLayout,
} from './type';

const DEFAULT_SCROLL_PROPS = { showsVerticalScrollIndicator: false };

function PageProvider({
  children,
  scrollEnabled = false,
  scrollProps = DEFAULT_SCROLL_PROPS,
  scrollFollowsKeyboard,
  safeAreaEnabled = true,
  fullPage,
  testID,
  backgroundColor,
  directFooter,
  onMounted,
  onUnmounted,
  onClose,
  onCancel,
  onConfirm,
  shouldRedirect,
  onRedirected,
}: IPageProps) {
  const footerRef = useRef<IPageFooterRef>({});
  const closeExtraRef = useRef<{ flag?: string }>({});

  const redirect = useMemo(() => !!shouldRedirect?.(), [shouldRedirect]);
  const pagePortalId = useMemo(() => {
    return Math.random().toString();
  }, []);
  const value = useMemo(
    () => ({
      scrollEnabled,
      scrollProps,
      scrollFollowsKeyboard,
      safeAreaEnabled,
      footerRef,
      closeExtraRef,
      pagePortalId,
    }),
    [
      pagePortalId,
      safeAreaEnabled,
      scrollEnabled,
      scrollFollowsKeyboard,
      scrollProps,
    ],
  );

  const isEnablePageLifeCycle =
    onMounted || onUnmounted || onClose || onCancel || onRedirected;

  return (
    <>
      {redirect ? null : (
        <PageContext.Provider value={value}>
          <PageOverlayOwner>
            <PageContainer
              fullPage={fullPage}
              testID={testID}
              backgroundColor={backgroundColor}
              directFooter={directFooter}
            >
              {children}
            </PageContainer>
          </PageOverlayOwner>
        </PageContext.Provider>
      )}
      {isEnablePageLifeCycle ? (
        <PageLifeCycle
          shouldRedirect={shouldRedirect}
          onRedirected={onRedirected}
          onMounted={onMounted}
          onUnmounted={onUnmounted}
          onCancel={onCancel}
          onClose={onClose}
          onConfirm={onConfirm}
          closeExtraRef={closeExtraRef}
        />
      ) : null}
      <PageEvery />
    </>
  );
}

export const Page = withStaticProperties(PageProvider, {
  Header: PageHeader,
  Body: PageBody,
  Footer: PageFooter,
  Container: PageContentContainer,
  FooterActions,
  CancelButton: FooterCancelButton,
  ConfirmButton: FooterConfirmButton,
  Close: PageClose,
  CloseButton: PageCloseButton,
  BackButton: PageBackButton,
  Every,
});

export * from './hooks';
export { usePageNavigation };

export * from './iPadModalPageContext';
