/** @jest-environment jsdom */

import { useNavigation, useRoute } from '@react-navigation/native';
import { renderHook } from '@testing-library/react';

import { LentNavigation } from './LentNavigation';

import type {
  NavigationProp,
  ParamListBase,
  RouteProp,
} from '@react-navigation/native';

it('navigates as the screen, but leaves its header alone', () => {
  const navigate = jest.fn();
  const setOptions = jest.fn();
  const navigation = {
    navigate,
    setOptions,
  } as unknown as NavigationProp<ParamListBase>;
  const route = { key: 'detail', name: 'Detail' } as RouteProp<ParamListBase>;

  const { result } = renderHook(
    () => ({
      navigation: useNavigation<NavigationProp<ParamListBase>>(),
      route: useRoute(),
    }),
    {
      wrapper: ({ children }) => (
        <LentNavigation navigation={navigation} route={route}>
          {children}
        </LentNavigation>
      ),
    },
  );
  expect(result.current.route).toBe(route);
  result.current.navigation.navigate('Other');
  expect(navigate).toHaveBeenCalledWith('Other');
  result.current.navigation.setOptions({ title: 'List' });
  expect(setOptions).not.toHaveBeenCalled();
});
