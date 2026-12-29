import { Skeleton, Switch } from '@onekeyhq/components';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';

export function NotificationSettingsSwitchSkeleton() {
  return <Skeleton w={38} h="$6" radius="round" flexShrink={0} />;
}

export function NotificationSwitchRow({
  title,
  description,
  value,
  isLoading,
  disabled,
  onChange,
  testID,
}: {
  title: string;
  description: string;
  value: boolean;
  isLoading?: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  testID: string;
}) {
  return (
    <ListItem testID={testID}>
      <ListItem.Text
        flex={1}
        // Dim the text only: a disabled Switch already dims itself.
        opacity={disabled ? 0.5 : 1}
        primary={title}
        secondary={description}
        secondaryTextProps={{
          maxWidth: '$96',
        }}
      />
      {isLoading ? (
        <NotificationSettingsSwitchSkeleton />
      ) : (
        <Switch
          testID="setting-switch"
          size="small"
          // Nothing is delivered while the parent switch is off; the stored
          // value comes back when it is turned on again.
          value={disabled ? false : value}
          disabled={disabled}
          onChange={onChange}
        />
      )}
    </ListItem>
  );
}
