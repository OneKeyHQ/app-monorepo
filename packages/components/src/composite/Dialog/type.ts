import type {
  Dispatch,
  MutableRefObject,
  PropsWithChildren,
  ReactElement,
  ReactNode,
  SetStateAction,
} from 'react';

import type { IOverlayDialogCardProps } from './OverlayDialogPresentation';
import type { EPortalContainerConstantName, IPortalManager } from '../../hocs';
import type { ISheetOptions } from '../../hocs/NativeSheetPresentation/types';
import type {
  IButtonProps,
  IKeyOfIcons,
  IStackProps,
  IXStackProps,
} from '../../primitives';
import type { IOverlayLevel } from '@onekeyfe/react-native-native-overlay';
import type { UseFormProps, useForm } from 'react-hook-form';

export type IDialogContextType = {
  dialogInstance: IDialogInstanceRef;
  footerRef: {
    notifyUpdate?: () => void;
    props?: IDialogFooterProps;
  };
};

export interface IDialogContentProps extends PropsWithChildren {
  estimatedContentHeight?: number;
  testID?: string;
  trackID?: string;
  isAsync?: boolean;
}

export type IDialogButtonProps = Omit<IButtonProps, 'children'> & {
  disabledOn?: (params: Pick<IDialogInstance, 'getForm'>) => boolean;
};
export interface IDialogFooterProps extends PropsWithChildren {
  tone?: 'default' | 'destructive' | 'warning' | 'success' | 'info';
  trackID?: string;
  showFooter?: boolean;
  footerProps?: Omit<IXStackProps, 'children'>;
  contentContainerProps?: Omit<IStackProps, 'children'>;
  showExitButton?: boolean;
  showConfirmButton?: boolean;
  showCancelButton?: boolean;
  onConfirmText?: string;
  onCancelText?: string;
  confirmButtonProps?: IDialogButtonProps;
  cancelButtonProps?: IDialogButtonProps;
  onConfirm?: IOnDialogConfirm;
  onCancel?: () => void;
  /** Content rendered before the footer buttons, on the same row. */
  leadingContent?: ReactNode;
  /** Content rendered below the footer buttons */
  extraContent?: ReactNode;
}

export type IDialogHeaderProps = PropsWithChildren<{
  icon?: IKeyOfIcons;
  title?: string;
  description?: string | ReactElement;
  showExitButton?: boolean;
  tone?: 'default' | 'destructive' | 'warning' | 'success' | 'info';
  renderIcon?: ReactElement;
}>;

export interface IDialogHeaderContextType {
  headerProps: IDialogHeaderProps;
  setHeaderProps: Dispatch<SetStateAction<IDialogHeaderProps>>;
}
/** Runs when the dialog moves focus in (open) or back (close) on web. */
export type IDialogAutoFocusHandler = (event: Event) => void;

/** Styles the centered dialog card (wide windows). */
export type IDialogFloatingPanelProps = IOverlayDialogCardProps & {
  onOpenAutoFocus?: IDialogAutoFocusHandler;
  onCloseAutoFocus?: IDialogAutoFocusHandler;
  trapFocus?: boolean;
};

interface IBasicDialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: ReactNode;
  /* If true, the content will be rendered later and fit content height. */
  isAsync?: boolean;
  /**
   * Renders the dialog in the native overlay at this level (sheet on narrow
   * windows, centered card otherwise) instead of a Tamagui portal.
   */
  overlayLevel?: IOverlayLevel;
  /** Centers and bounds native dialogs on phone screens. */
  nativeCentered?: boolean;
  /** On iOS, pin a non-draggable global sheet with its own keypad to the window. */
  iosSheetWithInlineKeyboard?: boolean;
  onOpen?: () => void;
  /** Runs once per opening after presentation completes on a visible owning page. */
  onVisible?: () => void;
  /** Controls initial focus for both the floating panel and sheet on web. */
  onOpenAutoFocus?: IDialogAutoFocusHandler;
  onHeaderCloseButtonPress?: () => void;
  /** Runs when dismissal starts, before the close animation. */
  onCloseRequested?: () => void;
  onClose: (extra?: { flag?: string }) => Promise<void>;
  /** Return false to keep the dialog open before any dismissal or cleanup. */
  onBeforeClose?: (extra?: { flag?: string }) => boolean | Promise<boolean>;
  isExist?: () => boolean;
  icon?: IKeyOfIcons;
  renderIcon?: ReactElement;
  title?: string;
  description?: string | ReactElement;
  trackID?: string;
  /* estimatedContentHeight is a single numeric value that hints Dialog about the approximate size of the content before they're rendered. */
  estimatedContentHeight?: number;
  renderContent?: ReactNode;
  // Close on overlay or backdrop press
  dismissOnOverlayPress?: boolean;
  sheetProps?: Omit<ISheetOptions, 'dismissOnOverlayPress'>;
  floatingPanelProps?: IDialogFloatingPanelProps;
  contextValue?: IDialogContextType;
  disableDrag?: boolean; // Disable drag gesture to close
  // Where a swipe can drag the phone sheet away. 'sheet' (default) is the
  // whole sheet, which is what Tamagui does; 'header' limits it to the grabber and the
  // title row, so a scrollable body never competes with the sheet for the
  // vertical drag (OK-61140). No effect on the floating dialog or with
  // disableDrag.
  sheetDragArea?: 'sheet' | 'header';
  // When true, system-level close paths (Android hardware back, Escape) do
  // not trigger onClose. Use for blocking dialogs (force-update, etc.) that
  // already opt out of dismissOnOverlayPress + disableDrag.
  disableSystemClose?: boolean;
  showHeader?: boolean; // When false, the header container is not rendered at all (defaults to true)
  trapFocus?: boolean; // Enable focus trapping within the dialog
  testID?: string;
  onConfirm?: IOnDialogConfirm;
  onCancel?: (close: () => Promise<void>) => void;
  /**
   * When dialog's modal is not true and it's not a sheet, overlay won't show by default.
   * forceMount controls whether to force show the overlay in this case.
   */
  forceMount?: boolean;
  /** Fall back to the initial window bottom inset when the current safe-area inset is zero. */
  useInitialSafeAreaBottomInsetFallback?: boolean;
  /**
   * Native-only opt-in: cap the sheet to the usable viewport above the
   * keyboard, scroll overflowing content (including a tall header), and keep
   * the close button fixed. No effect on web, desktop, or extension.
   */
  boundedSheetLayout?: boolean;
  /** Anchor a non-draggable Android sheet to the window as its content resizes. */
  anchorSheetContentToBottom?: boolean;
  /**
   * Native bounded-layout opt-in: keep the header and footer outside the
   * scrolling body. A number keeps the frame at its preferred height, while
   * 'auto' fits short content. Both are capped to the available viewport.
   */
  fixedHeaderFooterHeight?: number | 'auto';
  /**
   * Binds the dialog to the page it was opened from: it renders in that
   * page's root-route overlay host and hides while the page is covered.
   * Set by `useInPageDialog`.
   */
  overlayPage?: { hostKey: string; ownerKey: string };
  /** Internal: the exit animation finished (`Dialog.show` cleanup). */
  onExited?: () => void;
}

export type IDialogProps = IBasicDialogProps &
  Omit<IDialogFooterProps, 'onConfirm' | 'onCancel'>;

export type IOnDialogConfirm = (
  dialogInstance: IDialogInstance & {
    preventClose: () => void;
  },
) => void | Promise<void>;

export type IDialogContainerProps = PropsWithChildren<
  Omit<IDialogProps, 'onConfirm'> & {
    onConfirm?: IOnDialogConfirm;
  }
>;

export interface IDialogShowProps extends Omit<
  IDialogContainerProps,
  'name' | 'onClose'
> {
  portalContainer?: EPortalContainerConstantName;
  /**
   * Another document the dialog is opened from, e.g. a floating window of the
   * page (see `useHostDocument`), where it then shows. Web only.
   */
  hostDocument?: Document;
  /** Runs synchronously when closing starts, before the exit animation. */
  onCloseStart?: () => void;
  /* Run it after dialog is closed */
  onClose?: (extra?: { flag?: string }) => void | Promise<void>;
}

export type IDialogConfirmProps = Omit<
  IDialogShowProps,
  'onCancel' | 'onCancelText' | 'cancelButtonProps' | 'showFooter'
>;

export type IDialogCancelProps = Omit<
  IDialogShowProps,
  'onConfirm' | 'onConfirmText' | 'ConfirmButtonProps' | 'showFooter'
>;

export type IDialogForm = ReturnType<typeof useForm>;

export interface IDialogInstanceRef {
  close: (extra?: { flag?: string }) => Promise<void>;
  ref: MutableRefObject<IDialogForm | undefined>;
  isExist: () => boolean;
  /**
   * Announce the form `Dialog.Form` has just mounted onto this dialog. It is
   * lazy, so it registers after the rest of the dialog has rendered and
   * registers again whenever it remounts; anything reading `ref` needs to hear
   * about that rather than keep whatever it saw first.
   */
  registerForm?: (form: IDialogForm | undefined) => void;
  /** Subscribe to `registerForm`. Returns the unsubscribe function. */
  subscribeFormChange?: (listener: () => void) => () => void;
}

export interface IDialogInstance {
  close: (extra?: { flag?: string }) => Promise<void> | void;
  getForm: () => IDialogForm | undefined;
  isExist: () => boolean;
}

export type IDialogFormProps = PropsWithChildren<{
  formProps: UseFormProps;
}>;

export type IRenderToContainer = (
  container: EPortalContainerConstantName,
  element: ReactElement,
  page?: { hostKey: string; ownerKey: string },
  onPageUnavailable?: () => void,
) => IPortalManager;
