/* oxlint-disable @cspell/spellchecker */

import { useIntl } from 'react-intl';

import {
  Button,
  Dialog,
  QRCode,
  SizableText,
  XStack,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { PQ_SEPOLIA_NETWORK_ID } from '@onekeyhq/shared/src/config/pqDemo';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';

const explorer = 'https://sepolia.etherscan.io';
function short(value: string) {
  return `${value.slice(0, 8)}…${value.slice(-6)}`;
}

export function SepoliaPaymentDetails({
  accountId,
  submitting,
}: {
  accountId: string;
  submitting: boolean;
}) {
  const zh = useIntl().locale.startsWith('zh');
  const { copyText } = useClipboard();
  const { result: data } = usePromiseResult(async () => {
    if (submitting) return undefined;
    return backgroundApiProxy.serviceHardware.manageSepoliaQuantumAccount({
      action: 'read',
      accountId,
      networkId: PQ_SEPOLIA_NETWORK_ID,
    });
  }, [accountId, submitting]);
  const statusText: Record<string, string> = {
    pending: zh ? '已签名，等待回执' : 'Signed · Awaiting receipt',
    failed: zh ? '链上执行失败' : 'Reverted',
    unknown: zh ? '尚未核实，请查看交易详情' : 'Unverified · Check transaction',
  };
  const firstUse = zh
    ? '首次预览时会在 Pro 2 上核对地址并创建 Sepolia 测试账户。mUSDC 从该账户扣除，签名地址支付 Gas。'
    : 'First preview verifies the address on Pro 2 and creates a Sepolia test account. It pays mUSDC and the signer pays gas.';
  const working = zh
    ? '请保持 USB 连接，按 Pro 2 提示确认。'
    : 'Keep USB connected and follow the Pro 2 prompts.';
  let description = firstUse;
  if (data) {
    const label = zh ? '测试账户余额' : 'Test balance';
    description = `${label} ${data.musdc} mUSDC · Gas ${data.gas} ETH`;
  }
  return (
    <YStack mx="$5" my="$2" gap="$1" p="$3" bg="$bgSubdued" borderRadius="$3">
      <XStack justifyContent="space-between" alignItems="center">
        <SizableText size="$bodyMdMedium">
          Pro 2 · ECDSA + leanSPHINCS
        </SizableText>
        {data ? (
          <Button
            size="small"
            variant="tertiary"
            testID="pq-sepolia-details"
            onPress={() => {
              Dialog.show({
                title: zh
                  ? 'Sepolia 收款地址与记录'
                  : 'Sepolia receiving address and activity',
                showFooter: false,
                renderContent: (
                  <YStack gap="$3">
                    <YStack alignItems="center" gap="$2">
                      <QRCode value={data.account} size={144} />
                      <SizableText selectable textAlign="center">
                        {data.account}
                      </SizableText>
                      <Button
                        testID="pq-sepolia-copy"
                        onPress={() => copyText(data.account)}
                      >
                        {zh ? '复制 mUSDC 收款地址' : 'Copy mUSDC address'}
                      </Button>
                    </YStack>
                    <SizableText selectable>
                      Gas · {data.gas} ETH · {data.owner}
                    </SizableText>
                    {!data.history.length ? (
                      <SizableText color="$textSubdued">
                        {zh ? '暂无发送记录' : 'No sends yet'}
                      </SizableText>
                    ) : null}
                    {data.history.map((item) => (
                      <YStack gap="$1" key={item.hash}>
                        <XStack
                          alignItems="center"
                          justifyContent="space-between"
                        >
                          <SizableText size="$bodyMdMedium">
                            {item.amount} mUSDC → {short(item.recipient)}
                          </SizableText>
                          <Button
                            testID={`pq-sepolia-tx-${item.hash}`}
                            size="small"
                            variant="tertiary"
                            onPress={() =>
                              openUrlExternal(`${explorer}/tx/${item.hash}`)
                            }
                          >
                            {short(item.hash)} ↗
                          </Button>
                        </XStack>
                        {item.status === 'verified' ? (
                          <>
                            <SizableText color="$textSuccess" size="$bodySm">
                              {zh
                                ? 'ECDSA 签名地址已核对 · 链上 PQ 验签通过'
                                : 'ECDSA signer matched · PQ execution confirmed'}
                            </SizableText>
                            <SizableText size="$bodySm" color="$textSubdued">
                              #{item.block} · {item.gasUsed} Gas
                            </SizableText>
                          </>
                        ) : (
                          <SizableText color="$textCaution" size="$bodySm">
                            {statusText[item.status]}
                          </SizableText>
                        )}
                      </YStack>
                    ))}
                  </YStack>
                ),
              });
            }}
          >
            {short(data.account)} ↗
          </Button>
        ) : null}
      </XStack>
      <SizableText size="$bodySm" color="$textSubdued">
        {submitting ? working : description}
      </SizableText>
    </YStack>
  );
}
