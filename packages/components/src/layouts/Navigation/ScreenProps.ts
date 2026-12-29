import type { ComponentProps, ComponentType, ReactElement } from 'react';

import type { HeaderButtonGroup } from './Header';
import type HeaderIconButton from './Header/HeaderIconButton';
import type { IInputAddOnProps } from '../../forms/Input/InputAddOnItem';
import type {
  NavigationProp,
  StackActionHelpers,
  StackNavigationState,
} from '@react-navigation/core';
import type { HeaderOptions } from '@react-navigation/elements';
import type { ParamListBase, Route, RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';
import type { StackNavigationEventMap } from '@react-navigation/stack';
import type { NativeSyntheticEvent, TargetedEvent } from 'react-native';
import type { SearchBarTextEventData } from 'react-native-screens';

export type {
  IModalScreenProps,
  IModalNavigationProp,
  IModalNavigationOptions,
} from './Modal/types';

export interface INavSearchBarProps {
  /**
   * The auto-capitalization behavior
   */
  autoCapitalize?: 'none' | 'words' | 'sentences' | 'characters';
  /**
   * The search field background color
   */
  barTintColor?: string;
  /**
   * Sets type of the input. Defaults to `text`.
   */
  inputType?: 'text' | 'phone' | 'number' | 'email';
  /**
   * A callback that gets called when search bar has lost focus
   */
  onBlur?: (e: NativeSyntheticEvent<TargetedEvent>) => void;

  onSearchTextChange?: (text: string) => void;
  /**
   * A callback that gets called when the text changes. It receives the current text value of the search bar.
   */
  onChangeText?: (e: NativeSyntheticEvent<SearchBarTextEventData>) => void;
  /**
   * A callback that gets called when search bar has received focus
   */
  onFocus?: (e: NativeSyntheticEvent<TargetedEvent>) => void;
  /**
   * A callback that gets called when the search button is pressed. It receives the current text value of the search bar.
   */
  onSearchButtonPress?: (
    e: NativeSyntheticEvent<SearchBarTextEventData>,
  ) => void;
  /**
   * Text displayed when search field is empty
   */
  placeholder?: string;
  /**
   * The search field text color
   */
  textColor?: string;
  /**
   * The search hint text color
   *
   * @platform android
   */
  hintTextColor?: string;
  /**
   * The search and close icon color shown in the header
   *
   * @platform android
   */
  headerIconColor?: string;
  /**
   * Show the search hint icon when search bar is focused
   *
   * @platform android
   * @default true
   */
  shouldShowHintSearchIcon?: boolean;
  hideNavigationBar?: boolean;

  // If this property is set to true, please ensure that `ScrollView.contentInsetAdjustmentBehavior` is set to `automatic`.
  hideWhenScrolling?: boolean;
  autoFocus?: boolean;
  cancelButtonText?: string;
  addOns?: IInputAddOnProps[];
  searchBarInputValue?: string;
}

export type IStackHeaderProps = {
  back?: {
    title: string;
  };
  options: IStackNavigationOptions & HeaderOptions;
  route: Route<string>;
  navigation: IPageNavigationProp<ParamListBase>;
};

export type IStackNavigationOptions = Omit<
  NativeStackNavigationOptions,
  'headerRight' | 'headerSearchBarOptions'
> & {
  /** Fill for the area surrounding the padded Web and Android header. */
  headerContainerBackgroundColor?: string;
  /** Styles consumed by the JavaScript navigation header. */
  headerTitleContainerStyle?: HeaderOptions['headerTitleContainerStyle'];
  headerRightContainerStyle?: HeaderOptions['headerRightContainerStyle'];
  headerSearchBarOptions?: INavSearchBarProps;
  modalContentMaxHeight?: number;
  modalContentMaxWidth?: number;
  headerRight?: (
    props: any,
  ) =>
    | ComponentType
    | null
    | ReactElement<
        | ComponentProps<typeof HeaderIconButton>
        | ComponentProps<typeof HeaderButtonGroup>
      >;
};

export type IPageScreenProps<
  ParamList extends ParamListBase,
  RouteName extends keyof ParamList = keyof ParamList,
  NavigatorID extends string | undefined = undefined,
> = {
  navigation: IPageNavigationProp<ParamList, RouteName, NavigatorID>;
  route: RouteProp<ParamList, RouteName>;
};

export type IPageNavigationProp<
  ParamList extends ParamListBase,
  RouteName extends keyof ParamList = string,
  NavigatorID extends string | undefined = undefined,
  Options extends IStackNavigationOptions = IStackNavigationOptions,
> = NavigationProp<
  ParamList,
  RouteName,
  NavigatorID,
  StackNavigationState<ParamList>,
  Options,
  StackNavigationEventMap
> &
  StackActionHelpers<ParamList>;
