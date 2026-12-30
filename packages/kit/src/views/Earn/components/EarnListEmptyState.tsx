import { useIntl } from 'react-intl';

import type { IButtonProps, IIllustrationName } from '@onekeyhq/components';
import { Empty, Stack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

/** A bar or a circle standing for a figure that could not be read */
export function EarnEmptyPlaceholder({
  width,
  height = 12,
}: {
  width: number;
  height?: number;
}) {
  return <Stack w={width} h={height} borderRadius="$full" bg="$bgActive" />;
}

/**
 * Why the list has nothing: none of what it lists exists yet, or a search or
 * a filter found none. A list that could not be read is neither: it has its
 * line with Retry (EarnAccountMarketsError)
 */
export type IEarnEmptyKind = 'empty' | 'miss';

// The product's own pictures: its empty lists', and its searches' that find
// nothing
const ILLUSTRATIONS: Record<IEarnEmptyKind, IIllustrationName> = {
  empty: 'BlockCoins',
  miss: 'QuestionMark',
};

export type IEarnEmptyAction = Pick<
  IButtonProps,
  'onPress' | 'testID' | 'loading'
> & { label: string };

/**
 * A list with nothing to show: the product's own empty state as it is, in
 * the list's place under its filters and header. One line says why, a second
 * where one helps, and a button only where it changes something.
 *
 * The list's rows were drawn here as faded outlines. Grey rows are what a
 * list shows while it loads, so an empty or missed list read as one still
 * loading (OK-69504, OK-68967)
 */
export function EarnEmptyFrame({
  title,
  description,
  action,
  kind = 'empty',
  testID,
}: {
  title: string;
  description?: string;
  action?: IEarnEmptyAction;
  kind?: IEarnEmptyKind;
  testID?: string;
}) {
  return (
    <Empty
      testID={testID}
      illustration={ILLUSTRATIONS[kind]}
      title={title}
      description={description}
      buttonProps={
        action
          ? {
              testID: action.testID,
              loading: action.loading,
              onPress: action.onPress,
              children: action.label,
            }
          : undefined
      }
    />
  );
}

/**
 * An Earn list with no rows, under the list's header rather than in place of
 * it.
 *
 * The two empty states are deliberately different. A filtered miss is the
 * user's own query coming back empty. An unfiltered miss means the data itself
 * is absent — telling the user "no search results" there would misread an
 * outage or an empty category as something they typed.
 */
export function EarnListEmptyState({
  isFiltered,
  onReset,
  resetTestID,
  title,
}: {
  isFiltered: boolean;
  /** Clears the filters a miss came from, where a list sets some itself */
  onReset?: () => void;
  resetTestID?: string;
  /** What the list is missing, where "No data" says too little */
  title?: string;
}) {
  const intl = useIntl();
  return (
    <EarnEmptyFrame
      testID="earn-list-empty"
      kind={isFiltered ? 'miss' : 'empty'}
      title={
        title ??
        intl.formatMessage({
          id: isFiltered
            ? ETranslations.global_search_no_results_title
            : ETranslations.global_no_data,
        })
      }
      action={
        isFiltered && onReset
          ? {
              testID: resetTestID,
              label: intl.formatMessage({ id: ETranslations.global_reset }),
              onPress: onReset,
            }
          : undefined
      }
    />
  );
}
