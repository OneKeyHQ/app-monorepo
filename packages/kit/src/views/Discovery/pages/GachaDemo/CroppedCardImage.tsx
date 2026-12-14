import { memo, useState } from 'react';

import { View } from 'react-native';

import { Icon, Image } from '@onekeyhq/components';

import { getCardImageFrame } from './cardImageFrame';

export const CroppedCardImage = memo(function CroppedCardImage({
  uri,
  maxWidth,
  maxHeight,
  accessibilityLabel,
  onLoad,
}: {
  uri: string;
  maxWidth: number;
  maxHeight: number;
  accessibilityLabel?: string;
  onLoad?: () => void;
}) {
  const [measured, setMeasured] = useState<{ uri: string; ratio: number }>();
  const sourceRatio = measured?.uri === uri ? measured.ratio : 1;
  const frame = getCardImageFrame(uri, sourceRatio, 1);
  const scale = Math.min(maxWidth / frame.width, maxHeight / frame.height);
  return (
    <View
      collapsable={false}
      style={{
        width: frame.width * scale,
        height: frame.height * scale,
        overflow: 'hidden',
        borderRadius: frame.radius * scale,
      }}
    >
      <Image
        position="absolute"
        left={-frame.x * scale}
        top={-frame.y * scale}
        width={sourceRatio * scale}
        height={scale}
        contentFit="contain"
        source={{ uri }}
        onLoad={({ source }) => {
          if (source.width > 0 && source.height > 0) {
            const ratio = source.width / source.height;
            setMeasured((prev) =>
              prev?.uri === uri && prev.ratio === ratio ? prev : { uri, ratio },
            );
          }
          onLoad?.();
        }}
        accessibilityLabel={accessibilityLabel}
        loadingStrategy="static"
        fallback={<Icon name="ImageSquareWavesOutline" color="$iconSubdued" />}
      />
    </View>
  );
});
