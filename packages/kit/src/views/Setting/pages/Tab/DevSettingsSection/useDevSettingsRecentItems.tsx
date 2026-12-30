import {
  Children,
  cloneElement,
  isValidElement,
  useCallback,
  useRef,
  useState,
} from 'react';
import type { ComponentProps, ReactElement, ReactNode } from 'react';

import { Switch } from '@onekeyhq/components';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { EAppSyncStorageKeys } from '@onekeyhq/shared/src/storage/syncStorage';

import { SectionFieldItem } from './SectionFieldItem';
import { SectionPressItem } from './SectionPressItem';

const storageKey = EAppSyncStorageKeys.onekey_dev_settings_recent_items;
const limit = 5;

function loadRecentIds(): string[] {
  try {
    const raw = appStorage.syncStorage.getString(storageKey);
    const ids: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(ids)) {
      return [
        ...new Set(
          ids.filter((id): id is string => typeof id === 'string' && !!id),
        ),
      ].slice(0, limit);
    }
  } catch {
    // Settings remain usable with malformed or unavailable local storage.
  }
  return [];
}

type IPress = ComponentProps<typeof SectionPressItem>;
type IField = ComponentProps<typeof SectionFieldItem>;

function recentTestId(testID?: string) {
  return testID ? `dev-settings-recent-${testID}` : undefined;
}

// Inspect only the rows declared in the currently available sections. Reuse the
// live elements, including their validation and visibility rules, on each render.
export function useDevSettingsRecentItems(children: ReactNode) {
  const [ids, setIds] = useState(loadRecentIds);
  const current = useRef(ids);
  // Uncontrolled switches otherwise keep two independent values in the
  // original section and the recent shortcut. Never persist these values.
  const [localValues, setLocalValues] = useState<Record<string, boolean>>({});
  const record = useCallback((id: string) => {
    if (current.current[0] === id) return;
    const next = [id, ...current.current.filter((key) => key !== id)].slice(
      0,
      limit,
    );
    current.current = next;
    setIds(next);
    try {
      void appStorage.syncStorage
        .set(storageKey, JSON.stringify(next))
        ?.catch(() => undefined);
    } catch {
      // A storage failure must never prevent the original action.
    }
  }, []);

  const available = new Map<string, ReactElement>();
  const register = (
    id: string,
    row: ReactElement<{ testID?: string; children?: ReactNode }>,
  ) => {
    if (ids.includes(id)) {
      const { testID, children: control } = row.props;
      const recentControl =
        isValidElement<{ testID?: string }>(control) && control.props.testID
          ? cloneElement(control, {
              testID: recentTestId(control.props.testID),
            })
          : control;
      available.set(
        id,
        cloneElement(
          row,
          { key: id, testID: recentTestId(testID) },
          recentControl,
        ),
      );
    }
    return row;
  };
  const visit = (node: ReactNode): ReactNode => {
    if (Array.isArray(node)) return Children.map(node, visit);
    if (!isValidElement<{ children?: ReactNode }>(node)) return node;
    if (node.type === SectionFieldItem) {
      const item = node as ReactElement<IField>;
      const { name, onValueChange } = item.props;
      if (!name) return node;
      const id = `setting:${name}`;
      return register(
        id,
        cloneElement(item, {
          onValueChange: (value: unknown) => {
            record(id);
            onValueChange?.(value);
          },
        }),
      );
    }
    if (node.type === SectionPressItem || node.type === ListItem) {
      const item = node as ReactElement<IPress>;
      const {
        title,
        testID,
        onPress,
        copyable,
        children: control,
      } = item.props;
      // Copy-only rows can display a device identifier in the title.
      if (copyable || typeof title !== 'string') return node;
      const id = `action:${testID || title}`;
      if (onPress) {
        return register(
          id,
          cloneElement(item, {
            onPress: () => {
              record(id);
              return onPress();
            },
          }),
        );
      }
      if (
        isValidElement<ComponentProps<typeof Switch>>(control) &&
        control.type === Switch
      ) {
        const { onChange, isUncontrolled, defaultChecked } = control.props;
        if (!onChange) return node;
        const tracked = cloneElement(control, {
          ...(isUncontrolled
            ? {
                isUncontrolled: false,
                defaultChecked: undefined,
                value: localValues[id] ?? !!defaultChecked,
              }
            : undefined),
          onChange: (checked: boolean) => {
            if (isUncontrolled)
              setLocalValues((prev) => ({ ...prev, [id]: checked }));
            record(id);
            onChange(checked);
          },
        });
        return register(id, cloneElement(item, undefined, tracked));
      }
      return node;
    }
    const nested = node.props.children;
    return nested && typeof nested === 'object'
      ? cloneElement(node, undefined, visit(nested))
      : node;
  };
  const sections = visit(children);
  const recent = ids.flatMap((id) => {
    const row = available.get(id);
    return row ? [row] : [];
  });
  return { sections, recent };
}
