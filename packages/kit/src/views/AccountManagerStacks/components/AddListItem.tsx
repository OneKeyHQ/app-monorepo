import { Icon, Stack } from '@onekeyhq/components';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';

export function AddListItem({
  title,
  subtitle,
  testID,
  onPress,
  isLoading,
}: {
  title: string;
  subtitle?: string;
  testID: string;
  onPress: () => void | Promise<void>;
  isLoading?: boolean;
}) {
  return (
    <ListItem
      testID={testID}
      title={title}
      subtitle={subtitle}
      titleProps={{ color: '$textSubdued' }}
      renderIcon={
        <Stack bg="$bgStrong" borderRadius="$2" p="$1" borderCurve="continuous">
          <Icon name="PlusSmallOutline" />
        </Stack>
      }
      isLoading={isLoading}
      disabled={isLoading}
      onPress={onPress}
    />
  );
}
