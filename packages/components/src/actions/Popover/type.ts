/* cspell:ignore hoverable */
import type {
  ComponentType,
  PropsWithChildren,
  ReactElement,
  ReactNode,
} from 'react';

import type { IPopoverHoverable } from './anchoredPopover';
import type { ISheetOptions } from '../../hocs/NativeSheetPresentation/types';
import type { IYStackProps } from '../../primitives';
import type { IIconButtonProps } from '../IconButton';
import type { FlipOptions, OffsetOptions, Placement } from '@floating-ui/dom';

export interface IPopoverProps {
  title: string | ReactElement;
  description?: string;
  showHeader?: boolean;
  /** Narrow web windows use a sheet by default; native always uses a sheet. */
  usingSheet?: boolean;
  /** Web only. Overrides the responsive presentation. */
  webPresentation?: 'anchored' | 'sheet';
  renderTrigger: ReactNode;
  renderContent:
    | ReactElement
    | ComponentType<{ isOpen?: boolean; closePopover: () => void }>
    | null;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  openPopover?: () => void;
  closePopover?: () => void;
  /** Anchored panel (web, wide windows): side and alignment. */
  placement?: Placement;
  /** Anchored panel: gap to the trigger (px, or per-axis). */
  offset?: OffsetOptions;
  /** Anchored panel: flip to the other side when it does not fit. */
  allowFlip?: boolean | FlipOptions;
  /**
   * Anchored panel: open on hover instead of press. Without a trigger, hovering
   * `webAnchorElement` opens it.
   */
  hoverable?: IPopoverHoverable;
  /** Keep the content mounted (hidden) while closed. */
  keepChildrenMounted?: boolean | 'lazy';
  /** Styles the anchored panel. */
  floatingPanelProps?: IYStackProps & {
    onOpenAutoFocus?: (event: Event) => void;
    onCloseAutoFocus?: (event: Event) => void;
    trapFocus?: boolean;
  };
  sheetProps?: ISheetOptions;
  /** Web percent sheet only. Measured body height before the header and bottom inset. */
  sheetContentHeight?: number;
  /** Native fit card only. Keep the parent page's body height as the sheet
   * frame and align a shorter page to the bottom during in-place navigation. */
  nativeSheetPageHeight?: number;
  /** Disable when sheet content owns its bounded scrolling region. */
  sheetContentScrollable?: boolean;
  /**
   * Native sheet only. `card` (default) floats the content in an inset card;
   * `edge` attaches it to the screen edges with a grabber, like a Dialog.
   */
  nativeSheetVariant?: 'card' | 'edge';
  /**
   * Native only. `auto` (default) anchors the panel to `renderTrigger` in
   * expanded windows (>= 768 wide) and uses a sheet below that, like web;
   * `sheet` always uses a sheet; `anchored` always anchors. Without
   * `renderTrigger` there is nothing to anchor to, so a sheet is used. An open
   * popover closes when the presentation changes, such as on folding.
   */
  nativePresentation?: 'auto' | 'anchored' | 'sheet';
  /**
   * Window (web: viewport) rect to anchor to instead of measuring
   * `renderTrigger`, for popovers opened imperatively from a known position.
   * Web uses it only when there is no `renderTrigger`.
   */
  nativeAnchorRect?: { x: number; y: number; width: number; height: number };
  /** Web only. Tracks a trigger rendered outside React as it moves. */
  webAnchorElement?: HTMLElement;
  mountNativePortalBeforeOpen?: boolean;
  /**
   * Unique identifier for tracking/analytics purposes.
   */
  trackID?: string;
}

export interface IPopoverContent extends PropsWithChildren {
  isOpen?: boolean;
  closePopover: () => void;
}

export interface IPopoverTooltip {
  tooltip?: string;
  title: string;
  placement?: IPopoverProps['placement'];
  renderContent?: IPopoverProps['renderContent'];
  triggerProps?: Partial<IIconButtonProps>;
}
