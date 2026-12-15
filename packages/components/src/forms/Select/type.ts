import type { PropsWithChildren, ReactElement, ReactNode } from 'react';

import type { ListItemProps } from '@onekeyhq/components/src/shared/tamagui';

import type { IPopoverProps } from '../../actions';
import type { ISheetOptions } from '../../hocs/NativeSheetPresentation/types';
import type { IInputProps } from '../Input';
import type { GestureResponderEvent } from 'react-native';

export interface ISelectRenderTriggerProps {
  value?: string | number | boolean;
  label?: string;
  labelComponent?: ReactNode;
  placeholder?: string;
  disabled?: boolean;
  onPress?: (event: GestureResponderEvent) => void;
}

export interface ISelectTriggerProps {
  renderTrigger: (props: ISelectRenderTriggerProps) => ReactElement;
}

export interface ISelectItem {
  label: string;
  /** Horizontal padding for this option, using the component spacing scale. */
  paddingHorizontal?: ListItemProps['px'];
  /** Visual label for the trigger and options; label remains accessible text. */
  labelComponent?: ReactNode;
  value: string | number | boolean | undefined;
  leading?: ListItemProps['icon'];
  description?: string;
  /** Extra strings matched when `searchable` is set. `label` stays the visible name. */
  searchKeywords?: string[];
  disabled?: boolean;
}

export interface ISelectItemProps extends ISelectItem {
  onSelect: (item: ISelectItem) => void;
  selectedValue?: string | number | boolean | undefined | ISelectItem;
  testID?: string;
}

export interface ISelectSection {
  data: ISelectItem[];
  title?: string;
}

export type ISelectProps<
  T extends string | number | boolean | undefined | ISelectItem,
> = PropsWithChildren<{
  labelInValue?: boolean;
  items?: ISelectItem[];
  sections?: ISelectSection[];
  placeholder?: string;
  title: string;
  value?: T;
  open?: boolean;
  onChange?: (value: T) => void | Promise<void>;
  /** Keep the selector open until an asynchronous selection is ready to show. */
  waitForChangeBeforeClose?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
  renderTrigger?: ISelectTriggerProps['renderTrigger'];
  defaultTriggerInputProps?: IInputProps;
  disabled?: boolean;
  sheetProps?: ISheetOptions;
  floatingPanelProps?: IPopoverProps['floatingPanelProps'];
  placement?: IPopoverProps['placement'];
  testID?: string;
  offset?: IPopoverProps['offset'];
  usingPercentSnapPoints?: boolean;
  /** Pins a search field above the list and filters `items`. */
  searchable?: boolean;
  /** Use the full unfiltered list to cap a web search sheet's height. */
  fitSearchableSheet?: boolean;
  searchPlaceholder?: string;
}>;
