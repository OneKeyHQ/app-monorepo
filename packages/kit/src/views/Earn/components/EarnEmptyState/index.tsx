import { useState } from 'react';

import { EarnEmptyFrame } from '../EarnListEmptyState';

import type { IEarnEmptyKind } from '../EarnListEmptyState';

export type IEarnEmptyStateAction = {
  label: string;
  /** May read again: the button waits while it does */
  onPress: () => void | Promise<void>;
  testID?: string;
};

/**
 * An empty list in the phone design (dev-doc §3.8): the line that says why,
 * a second line where one helps, and a button only where it does something
 * (Clear, Reset). My portfolio's empty list (P157) uses it; the home's lists
 * follow (P475, P482). The list's own header and filters stay above it
 */
export function EarnEmptyState({
  title,
  description,
  action,
  kind,
  testID,
}: {
  title: string;
  description?: string;
  action?: IEarnEmptyStateAction;
  /** An empty list unless said otherwise */
  kind?: IEarnEmptyKind;
  testID?: string;
}) {
  const [isPending, setIsPending] = useState(false);
  const handlePress = action
    ? async () => {
        setIsPending(true);
        try {
          await action.onPress();
        } finally {
          setIsPending(false);
        }
      }
    : undefined;
  return (
    <EarnEmptyFrame
      testID={testID}
      kind={kind}
      title={title}
      description={description}
      action={
        action && handlePress
          ? {
              testID: action.testID,
              label: action.label,
              loading: isPending,
              onPress: handlePress,
            }
          : undefined
      }
    />
  );
}
