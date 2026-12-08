import { memo } from 'react';
import type { PropsWithChildren } from 'react';

import {
  Accordion,
  Icon,
  Image,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IGachaDemoPack } from '@onekeyhq/shared/src/routes';

import type { IPackView } from './PackOverview';

const renaissLogo: number = require('./artwork/renaiss.png');

function duration(seconds: number) {
  if (seconds > 0 && seconds % 3600 === 0) return `${seconds / 3600} 小时`;
  if (seconds > 0 && seconds % 60 === 0) return `${seconds / 60} 分钟`;
  return `${seconds} 秒`;
}

function RuleItem({
  value,
  question,
  children,
}: PropsWithChildren<{ value: string; question: string }>) {
  return (
    <Accordion.Item value={value}>
      <Accordion.Trigger
        unstyled
        flexDirection="row"
        alignItems="center"
        gap="$3"
        width="100%"
        minHeight="$12"
        py="$3"
        px={0}
        cursor="pointer"
        pressStyle={{ opacity: 0.72 }}
      >
        {({ open }: { open: boolean }) => (
          <>
            <SizableText
              flex={1}
              minWidth={0}
              textAlign="left"
              size="$bodyLgMedium"
            >
              {question}
            </SizableText>
            <Stack transition="quick" rotate={open ? '180deg' : '0deg'}>
              <Icon
                name="ChevronDownSmallOutline"
                size="$5"
                color="$iconSubdued"
              />
            </Stack>
          </>
        )}
      </Accordion.Trigger>
      <Accordion.HeightAnimator transition="quick">
        <Accordion.Content unstyled px={0} pt={0} pb="$4" gap="$2">
          {children}
        </Accordion.Content>
      </Accordion.HeightAnimator>
    </Accordion.Item>
  );
}

export const PackRules = memo(function PackRules({
  pack,
  metrics,
}: {
  pack: IGachaDemoPack;
  metrics: IPackView['metrics'];
}) {
  const lastOffer = metrics?.offers.at(-1);
  return (
    <YStack gap="$5">
      <Accordion type="single" collapsible defaultValue="opening">
        <RuleItem value="opening" question="怎么开包？每包能抽几张卡？">
          <SizableText size="$bodyMd" color="$textSubdued">
            {pack.name} 每包 {pack.price}{' '}
            USDT。选好包数后，底部按钮会显示总价。点按按钮，在钱包中确认购买，每包会从这个卡包的卡池里随机开出一张卡。
          </SizableText>
        </RuleItem>
        <RuleItem
          value="approval"
          question="USDT 授权和 Permit2 签名分别确认什么？"
        >
          <SizableText size="$bodyMd" color="$textSubdued">
            USDT 授权决定 Permit2 合约可以使用多少
            USDT。如果已有额度不够支付本次总价，钱包会先请你授权本次所需的金额。这是链上交易，需要用
            BNB 支付网络费。额度足够时会跳过这一步。
          </SizableText>
          <SizableText size="$bodyMd" color="$textSubdued">
            Permit2
            签名用于确认这一次开包。请核对卡包、包数和总价，再签名允许本次付款。这一步是消息签名，本身无需支付网络费。
          </SizableText>
        </RuleItem>
        {metrics ? (
          <RuleItem
            value="buyback"
            question="回购报价怎么算？从什么时候开始计时？"
          >
            {lastOffer ? (
              <>
                <SizableText size="$bodyMd" color="$textSubdued">
                  从抽卡结果确定时开始计时。用这张卡的回购基准值乘以当前时段的比例，就能算出该档的报价。以下是这个卡包的回购时间表。
                </SizableText>
                {metrics.offers.map((offer, index) => (
                  <XStack
                    key={offer.buybackExpiredInSeconds}
                    gap="$3"
                    alignItems="center"
                    py="$1"
                  >
                    <SizableText flex={1} minWidth={0} size="$bodyMd">
                      {index
                        ? `超过 ${duration(metrics.offers[index - 1].buybackExpiredInSeconds)} 至 ${duration(offer.buybackExpiredInSeconds)}`
                        : `${duration(offer.buybackExpiredInSeconds)}内`}
                    </SizableText>
                    <SizableText
                      size="$bodyMdMedium"
                      fontVariant={['tabular-nums']}
                    >
                      {offer.buybackPercentage}%
                    </SizableText>
                  </XStack>
                ))}
              </>
            ) : (
              <SizableText size="$bodyMd" color="$textSubdued">
                Renaiss 暂未提供这个卡包的回购时间表。
              </SizableText>
            )}
          </RuleItem>
        ) : null}
        {lastOffer ? (
          <RuleItem value="sell" question="现在保留卡片，稍后还能卖出吗？">
            <SizableText size="$bodyMd" color="$textSubdued">
              可以。开包时选「保留卡片」后，只要回购报价仍然有效，就能在「我的卡册」打开这张卡，查看剩余时间和可得的
              USDT。决定卖出时，核对最新报价，再用钱包签名确认。
            </SizableText>
          </RuleItem>
        ) : null}
        {lastOffer ? (
          <RuleItem value="expiry" question="如果一直保留卡片，到期后会怎样？">
            <SizableText size="$bodyMd" color="$textSubdued">
              抽中后超过 {duration(lastOffer.buybackExpiredInSeconds)}
              ，本卡包的回购报价就会失效。Renaiss
              会自动将未卖出的卡片转到开包时使用的钱包，无需手动领取。实际到账时间取决于链上交易何时确认。
            </SizableText>
          </RuleItem>
        ) : null}
        <RuleItem value="collection" question="在哪里查看我的卡和开包记录？">
          <SizableText size="$bodyMd" color="$textSubdued">
            点页面右上角的卡册图标，进入「我的卡册」。Collections
            展示当前钱包的藏卡，点开可看详情。Activities
            可以查看这个钱包的开包和回购记录。卡包页的「开包记录」展示的是这个卡包最近公开的抽卡结果。
          </SizableText>
        </RuleItem>
        {metrics?.tiers.length ? (
          <RuleItem
            value="odds"
            question="哪里能看卡池？每个等级的百分比是什么意思？"
          >
            <SizableText size="$bodyMd" color="$textSubdued">
              在「卡池一览」选择卡片等级，就能查看该等级的卡片。百分比表示该等级的卡片占卡池总数的比例。随着卡片被抽走，剩余卡片的占比可能不同。
            </SizableText>
            <SizableText size="$bodyMd" color="$textSubdued">
              占比四舍五入到整数，所以各等级的占比之和可能略高于或低于
              100%。占比小于 1% 的等级会单独标出。
            </SizableText>
          </RuleItem>
        ) : null}
        {metrics?.expectedValue && metrics.expectedValue !== '—' ? (
          <RuleItem
            value="value"
            question="「卡池期望值」和我抽到的卡有什么关系？"
          >
            <SizableText size="$bodyMd" color="$textSubdued">
              期望值用来了解整个卡池的平均价值。你抽到的卡可能高于或低于这个数。想知道手里的卡能卖多少，可以打开卡片详情查看当前回购报价。
            </SizableText>
          </RuleItem>
        ) : null}
      </Accordion>
      <XStack alignItems="center" gap="$2">
        <Image
          source={renaissLogo}
          width={14}
          height={20}
          contentFit="contain"
        />
        <SizableText size="$bodySmMedium" color="$textSubdued">
          Powered by Renaiss
        </SizableText>
      </XStack>
    </YStack>
  );
});
