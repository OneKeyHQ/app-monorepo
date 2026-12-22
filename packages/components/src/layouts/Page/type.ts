import type { PropsWithChildren, ReactNode } from 'react';

import type { IFooterActionsProps } from './PageFooterActions';
import type { IStackProps } from '../../primitives';
import type { IScrollViewProps } from '../ScrollView';

export interface IPageLifeCycle {
  // registers a callback to be called after the component has been mounted.
  onMounted?: () => void;
  // registers a callback to be called after the component has been unmounted.
  onUnmounted?: () => void;
  // registers a callback to be called when the page closed but the page confirm button has been not clicked.
  onCancel?: () => void;
  // registers a callback to be called when the page closed but the page confirm button has been clicked.
  onConfirm?: () => void;
  // registers a callback to be called when the page closed.
  onClose?: (extra?: { flag?: string }) => void;
  // registers a callback to be called when the page needs to redirect.
  onRedirected?: () => void;
  // determines whether to redirect the page.
  shouldRedirect?: () => boolean;
}

export type IBasicPageProps = PropsWithChildren<
  {
    fullPage?: boolean;
    /** @platform cross-platform
     * @description Enable the insets that you use to determine the safe area for this view. The default value is true
     *  @default false
     */
    safeAreaEnabled?: boolean;
    /** @platform cross-platform
     * @description ScrollEnabled. When false, the view cannot be scrolled via interaction.
     * Note: If there are other scroll containers within the page, it may cause scroll conflicts on Native platforms.
     * @default false
     */
    scrollEnabled?: boolean;
    scrollProps?: Omit<IScrollViewProps, 'children'>;
    /** @platform native
     * @description Whether the scroll view moves a focused field above the keyboard and leaves room for it. Turn it
     * off when the page's own container already rises above the keyboard (an iOS form sheet).
     * @default true
     */
    scrollFollowsKeyboard?: boolean;
    /** @platform cross-platform
     * @description Test ID for end-to-end testing.
     */
    testID?: string;
    /** @platform cross-platform
     * @description Background color for the page root, including safe areas.
     * @default $bgApp
     */
    backgroundColor?: IStackProps['backgroundColor'];
  } & IPageLifeCycle
>;

export type IPageFooterSafeAreaBottomMode = 'container' | 'content';

export type IPageFooterProps = PropsWithChildren<
  IFooterActionsProps & {
    disableKeyboardAnimation?: boolean;
    /**
     * Controls which layer owns the footer bottom safe-area spacing.
     * `container` lets Page.Footer handle it; `content` is for custom content
     * that already applies the native bottom inset itself.
     * @default container
     */
    safeAreaBottomMode?: IPageFooterSafeAreaBottomMode;
    /** @platform native
     * @description The system keyboard covers the footer, which stays at the page's bottom, instead of pushing it up.
     * The page still ends at the keyboard's top, so all of its content can be scrolled into view.
     * @default false
     */
    coveredByKeyboard?: boolean;
    /** What stays in sight on top of the keyboard while it covers the footer (e.g. an amount's percentages). Where no
     * keyboard covers the footer (wide screens, Android's floating keyboard, non-native) it stands under its content.
     */
    keyboardAccessory?: ReactNode;
  }
>;

export type IPageDirectFooterProps = IPageFooterProps & {
  enabled?: boolean;
};

export type IPageProps = IBasicPageProps & {
  /**
   * Opts into rendering with the page; disabled by default. When disabling it
   * while mounted, retain the object with enabled=false and current content
   * until the registered Page.Footer takes over.
   */
  directFooter?: IPageDirectFooterProps;
};

export type IPageContentContainerLayout = 'full' | 'regular' | 'compact';
export type IPageContentContainerProps = Omit<IStackProps, 'layout'> & {
  layout?: IPageContentContainerLayout;
  padded?: boolean;
};
