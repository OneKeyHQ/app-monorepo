import { Image, InnerStroke, Stack } from '@onekeyhq/components';
import {
  OneKeyIdFallbackAvatar,
  isOneKeyIdPlaceholderAvatar,
} from '@onekeyhq/kit/src/components/OneKeyIdAvatar';

const AVATAR_SIZE = '$12';

// The inviter's OneKey ID photo from the public invite profile. Not the
// signed-in user's avatar, so it does not read the local OneKey ID state.
export function InviterAvatar({ avatar }: { avatar: string | null }) {
  const avatarUrl =
    avatar && !isOneKeyIdPlaceholderAvatar(avatar) ? avatar : undefined;
  return (
    <Stack
      width={AVATAR_SIZE}
      height={AVATAR_SIZE}
      borderRadius="$full"
      borderCurve="continuous"
      overflow="hidden"
    >
      {avatarUrl ? (
        <Image
          size={AVATAR_SIZE}
          source={{ uri: avatarUrl }}
          fallback={<OneKeyIdFallbackAvatar size={AVATAR_SIZE} />}
        />
      ) : (
        <OneKeyIdFallbackAvatar size={AVATAR_SIZE} />
      )}
      <InnerStroke
        borderRadius="$full"
        borderColor="$borderSubdued"
        opacity={0.6}
      />
    </Stack>
  );
}
