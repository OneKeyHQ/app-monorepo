import type { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';

import type { IStackProps, IYStackProps } from '../../primitives/Stack';
import type { Placement } from '@floating-ui/dom';

export interface ITooltipRef {
  closeTooltip: () => Promise<void>;
  openTooltip: () => Promise<void>;
}

export interface ITooltipProps {
  renderTrigger: React.ReactNode;
  renderContent: React.ReactNode;
  placement?: Placement;
  offset?: number;
  /** Controlled open state; requests then go to `onOpenChange`. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Called when the overlay is dismissed, not when the trigger loses hover or focus. */
  onDismiss?: () => void;
  shortcutKey?: EShortcutEvents | string[];
  hovering?: boolean;
  /** Applies when the overlay is opened; controlled tooltips request closure. */
  dismissOnBackPress?: boolean;
  closeOnScroll?: boolean;
  contentProps?: IYStackProps;
  disabled?: boolean;
  onPress?: IStackProps['onPress'];
  triggerAsChild?: boolean | 'except-style';
  ref?: React.RefObject<ITooltipRef>;
}
