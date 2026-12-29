import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import {
  IconButton,
  SizableText,
  XStack,
  useTheme,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

const RING_SIZE = 20;
const RING_STROKE = 2.5;
// 44 tall, a thumb's reach on a phone (P402); the desktop pill is the same
const BAR_HEIGHT = 44;

function GuideProgressRing({ done, total }: { done: number; total: number }) {
  const theme = useTheme();
  const radius = (RING_SIZE - RING_STROKE) / 2;
  const circumference = 2 * Math.PI * radius;
  const center = RING_SIZE / 2;
  const share = total > 0 ? Math.min(done / total, 1) : 0;
  return (
    <Svg width={RING_SIZE} height={RING_SIZE}>
      <Circle
        cx={center}
        cy={center}
        r={radius}
        fill="none"
        stroke={theme.neutral5.val}
        strokeWidth={RING_STROKE}
      />
      {share > 0 ? (
        <Circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke={theme.iconSuccess.val}
          strokeWidth={RING_STROKE}
          strokeLinecap="round"
          strokeDasharray={`${circumference * share} ${circumference}`}
          transform={`rotate(-90 ${center} ${center})`}
        />
      ) : null}
    </Svg>
  );
}

/**
 * The folded guide (D125, P402): "Start earning" with the steps done, which
 * opens the current step's card; its X hides the guide until the next launch
 * (D126, P462). The phone's bar over the tab bar, the desktop's pill in the
 * corner
 */
export function EarnPhoneGuideBar({
  done,
  total,
  onPress,
  onHide,
}: {
  done: number;
  total: number;
  onPress: () => void;
  onHide: () => void;
}) {
  const intl = useIntl();
  const title = intl.formatMessage({
    id: ETranslations.wallet_defi_portfolio_empty_cta,
  });
  return (
    <XStack
      testID="earn-guide-bar"
      h={BAR_HEIGHT}
      ai="center"
      alignSelf="center"
      pr="$1"
      borderRadius="$full"
      borderCurve="continuous"
      bg="$bg"
      borderWidth={StyleSheet.hairlineWidth}
      borderColor="$borderSubdued"
      elevation={10}
    >
      <XStack
        testID="earn-guide-bar-open"
        role="button"
        aria-label={title}
        h={BAR_HEIGHT}
        ai="center"
        gap="$2"
        pl="$3"
        pr="$1"
        userSelect="none"
        pressStyle={{ opacity: 0.6 }}
        onPress={onPress}
      >
        <GuideProgressRing done={done} total={total} />
        <SizableText size="$bodyMdMedium">{title}</SizableText>
        <SizableText size="$bodyMd" color="$textSubdued">
          {`${done}/${total}`}
        </SizableText>
      </XStack>
      <IconButton
        testID="earn-guide-bar-hide"
        size="small"
        variant="tertiary"
        icon="CrossedSmallOutline"
        aria-label={intl.formatMessage({ id: ETranslations.global_close })}
        onPress={onHide}
      />
    </XStack>
  );
}
