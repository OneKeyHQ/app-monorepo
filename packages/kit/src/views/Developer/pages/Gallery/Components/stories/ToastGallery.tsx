import { useCallback, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import {
  Button,
  Dialog,
  SizableText,
  Switch,
  Toast,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IToastAction } from '@onekeyhq/components/src/actions/Toast';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import { Layout } from './utils/Layout';

type ILang = 'zh' | 'en';

const AVATAR_URI = 'https://uni.onekey-asset.com/static/logo/onekey.png';
const THUMBNAIL_URI = 'https://uni.onekey-asset.com/static/chain/eth.png';

let sequence = 0;
// Fresh ids keep repeated presses from replacing each other.
const nextId = (name: string) => {
  sequence += 1;
  return `gallery-${name}-${sequence}`;
};

function Row({ children }: { children: ReactNode }) {
  return (
    <XStack gap="$2" flexWrap="wrap">
      {children}
    </XStack>
  );
}

function Trigger({
  label,
  onPress,
}: {
  label: string;
  onPress: () => unknown;
}) {
  return (
    <Button size="small" onPress={onPress}>
      {label}
    </Button>
  );
}

function ToastScenes() {
  const [lang, setLang] = useState<ILang>('zh');
  const [sticky, setSticky] = useState(false);
  const t = useCallback(
    (zh: string, en: string) => (lang === 'zh' ? zh : en),
    [lang],
  );
  // Sticky toasts stay until swiped or closed, for gesture and visual checks.
  const duration = sticky ? Infinity : undefined;

  const view: IToastAction = useMemo(
    () => ({ label: t('查看', 'View'), variant: 'primary' }),
    [t],
  );

  const showStorageRecovery = () => {
    Toast.error({
      duration,
      title: t('数据读取失败', 'Couldn’t read app data'),
      message: t(
        '本地存储暂时不可用，可以稍后再试。',
        'Local storage is unavailable for now. Try again later.',
      ),
      actions: [
        { label: t('稍后', 'Later') },
        {
          label: t('重试', 'Retry'),
          variant: 'primary',
          onPress: async () => {
            const loading = Toast.loading({
              title: t('正在恢复…', 'Recovering…'),
            });
            await timerUtils.wait(1500);
            loading?.settle('success', { title: t('已恢复', 'Recovered') });
          },
        },
      ],
    });
  };

  // `keepOpen`: copying leaves the card up so support is one more tap away.
  const showDiagnostics = () => {
    Toast.error({
      duration,
      title: t('兑换失败', 'Swap failed'),
      message: t(
        '报价已过期，请刷新后重试。',
        'The quote expired. Refresh and try again.',
      ),
      actions: [
        {
          label: t('复制诊断信息', 'Copy diagnostics'),
          icon: 'Copy3Outline',
          keepOpen: true,
          onPress: () => {
            Toast.success({ title: t('已复制', 'Copied') });
          },
        },
        { label: t('联系客服', 'Contact support'), variant: 'primary' },
      ],
    });
  };

  const sections = [
    {
      title: t('设置', 'Settings'),
      element: (
        <YStack gap="$2">
          <XStack gap="$3" alignItems="center">
            <Switch
              value={lang === 'en'}
              onChange={(value) => setLang(value ? 'en' : 'zh')}
            />
            <SizableText>
              {t('文案：中文（打开切英文）', 'Copy: English (off for Chinese)')}
            </SizableText>
          </XStack>
          <XStack gap="$3" alignItems="center">
            <Switch value={sticky} onChange={setSticky} />
            <SizableText>
              {t(
                '常驻：不自动消失，方便试手势和看样式',
                'Sticky: no timeout, for gestures and visuals',
              )}
            </SizableText>
          </XStack>
        </YStack>
      ),
    },
    {
      title: t('基础类型', 'Basics'),
      element: (
        <Row>
          <Trigger
            label="success"
            onPress={() =>
              Toast.success({ duration, title: t('已复制', 'Copied') })
            }
          />
          <Trigger
            label="error"
            onPress={() =>
              Toast.error({ duration, title: t('发送失败', 'Couldn’t send') })
            }
          />
          <Trigger
            label="warning"
            onPress={() =>
              Toast.warning({
                duration,
                title: t('网络不稳定', 'Network is unstable'),
              })
            }
          />
          <Trigger
            label="message (info)"
            onPress={() =>
              Toast.message({
                duration,
                title: t('已切换到 Ethereum', 'Switched to Ethereum'),
              })
            }
          />
          <Trigger
            label={t('超长标题', 'Long title')}
            onPress={() =>
              Toast.success({
                duration,
                title: t(
                  '地址已添加到地址簿，之后转账时可以直接从地址簿里选择这个地址',
                  'Address added to your address book. Pick it from the address book next time you send.',
                ),
              })
            }
          />
        </Row>
      ),
    },
    {
      title: t('带描述', 'With a message'),
      element: (
        <Row>
          <Trigger
            label={t('标题 + 一行描述', 'Title + one line')}
            onPress={() =>
              Toast.success({
                duration,
                title: t('交易已发送', 'Transaction sent'),
                message: t(
                  '通常一分钟内确认。',
                  'Usually confirms within a minute.',
                ),
              })
            }
          />
          <Trigger
            label={t('超长描述（截断）', 'Long message (clamped)')}
            onPress={() =>
              Toast.error({
                duration,
                title: t('签名失败', 'Couldn’t sign'),
                message: t(
                  '硬件钱包断开了连接。请确认设备已解锁、数据线连接稳定，并且没有在其他应用里打开钱包，然后重新发起这笔交易。如果问题仍然存在，可以尝试重启设备或更换数据线后再试一次。',
                  'The hardware wallet disconnected. Make sure it is unlocked, the cable is secure, and no other app has the wallet open, then start the transaction again. If it keeps happening, restart the device or try another cable.',
                ),
              })
            }
          />
          <Trigger
            label={t('描述带链接', 'Message with a link')}
            onPress={() =>
              Toast.warning({
                duration,
                title: t('需要更新固件', 'Firmware update required'),
                message: t(
                  '当前版本不支持这条链。<url>https://help.onekey.so<underline>查看说明</underline></url>',
                  'This version doesn’t support the network. <url>https://help.onekey.so<underline>Learn more</underline></url>',
                ),
              })
            }
          />
        </Row>
      ),
    },
    {
      title: t(
        '一个按钮（放得下在标题行，放不下在下方）',
        'One action (title row when it fits, otherwise below)',
      ),
      element: (
        <Row>
          <Trigger
            label={t('只有标题', 'Title only')}
            onPress={() =>
              Toast.success({
                duration,
                title: t('交易已发送', 'Transaction sent'),
                actions: view,
              })
            }
          />
          <Trigger
            label={t('标题 + 描述', 'Title + message')}
            onPress={() =>
              Toast.message({
                duration,
                title: t('客服回复了你', 'Support replied'),
                message: t('点击查看完整对话。', 'Open the full conversation.'),
                actions: view,
              })
            }
          />
          <Trigger
            label={t('带图标', 'With an icon')}
            onPress={() =>
              Toast.success({
                duration,
                title: t('交易已确认', 'Transaction confirmed'),
                actions: {
                  label: t('浏览器', 'Explorer'),
                  icon: 'OpenOutline',
                },
              })
            }
          />
          <Trigger
            label={t('长按钮（放下方）', 'Long label (below)')}
            onPress={() =>
              Toast.success({
                duration,
                title: t('转账成功', 'Sent'),
                message: t(
                  '可以把收款地址加入地址簿。',
                  'Save the recipient for next time.',
                ),
                actions: {
                  label: t('添加到地址簿并命名', 'Add to address book'),
                  variant: 'primary',
                },
              })
            }
          />
          <Trigger
            label="10 USDC"
            onPress={() =>
              Toast.error({
                duration,
                title: t(
                  '订单金额低于最小值 10 USDC',
                  'Order is below the 10 USDC minimum',
                ),
                actions: { label: t('修改', 'Edit') },
              })
            }
          />
          <Trigger
            label="1,000 USDC"
            onPress={() =>
              Toast.error({
                duration,
                title: t(
                  '订单金额低于最小值 1,000 USDC',
                  'Order is below the 1,000 USDC minimum',
                ),
                actions: { label: t('修改', 'Edit') },
              })
            }
          />
          <Trigger
            label={t('开通 Prime', 'Get Prime')}
            onPress={() =>
              Toast.message({
                duration,
                title: t('自动翻译次数已用完', 'Auto-translate limit reached'),
                message: t(
                  '已关闭当前标签页的自动翻译。',
                  'Auto-translate is off for this tab.',
                ),
                actions: {
                  label: t('开通 Prime', 'Get Prime'),
                  variant: 'primary',
                },
              })
            }
          />
        </Row>
      ),
    },
    {
      title: t(
        '两个按钮（下方，左次右主）',
        'Two actions (below, primary right)',
      ),
      element: (
        <Row>
          <Trigger
            label={t('稍后 + 重试', 'Later + Retry')}
            onPress={showStorageRecovery}
          />
          <Trigger
            label={t('复制诊断 + 联系客服', 'Diagnostics + Support')}
            onPress={showDiagnostics}
          />
          <Trigger
            label={t('稍后 + 立即重启', 'Later + Restart')}
            onPress={() =>
              Toast.message({
                duration,
                title: t('新版本已下载', 'Update downloaded'),
                message: t('重启后完成更新。', 'Restart to finish updating.'),
                actions: [
                  { label: t('稍后', 'Later') },
                  {
                    label: t('立即重启', 'Restart now'),
                    icon: 'RotateClockwiseOutline',
                    variant: 'primary',
                  },
                ],
              })
            }
          />
        </Row>
      ),
    },
    {
      title: t('通知', 'Notifications'),
      element: (
        <Row>
          <Trigger
            label={t('客服消息', 'Support message')}
            onPress={() =>
              Toast.notification({
                duration,
                title: 'OneKey Support',
                message: t(
                  '你好，我们已经收到你的反馈，正在排查这笔交易的状态，稍后会在这里回复你。',
                  'Hi, we got your report and are checking this transaction. We’ll reply here soon.',
                ),
                iconImageUri: AVATAR_URI,
                onPress: () => Toast.message({ title: 'onPress' }),
              })
            }
          />
          <Trigger
            label={t('站内通知', 'In-app notice')}
            onPress={() =>
              Toast.notification({
                duration,
                title: t('ETH 质押收益已到账', 'ETH staking reward received'),
                message: t(
                  '0.0123 ETH 已发放到你的账户。',
                  '0.0123 ETH was added to your account.',
                ),
                icon: 'BellOutline',
                imageUri: THUMBNAIL_URI,
                actions: view,
              })
            }
          />
        </Row>
      ),
    },
    {
      title: t('加载变结果', 'Loading to result'),
      element: (
        <Row>
          <Trigger
            label={t('→ 成功', '→ Success')}
            onPress={async () => {
              const loading = Toast.loading({
                title: t('正在下单…', 'Placing order…'),
              });
              await timerUtils.wait(1500);
              loading?.settle('success', {
                duration,
                title: t('订单已提交', 'Order placed'),
              });
            }}
          />
          <Trigger
            label={t('→ 失败', '→ Error')}
            onPress={async () => {
              const loading = Toast.loading({
                title: t('正在下单…', 'Placing order…'),
              });
              await timerUtils.wait(1500);
              loading?.settle('error', {
                duration,
                title: t('下单失败', 'Couldn’t place order'),
                message: t('保证金不足。', 'Not enough margin.'),
              });
            }}
          />
          <Trigger
            label="Toast.promise"
            onPress={() => {
              void Toast.promise(timerUtils.wait(1500), {
                loading: t('正在检查更新…', 'Checking for updates…'),
                success: t('已是最新版本', 'You’re up to date'),
                error: t('检查失败', 'Couldn’t check'),
              });
            }}
          />
        </Row>
      ),
    },
    {
      title: t('堆叠、去重、替换', 'Stack, dedupe, replace'),
      element: (
        <Row>
          <Trigger
            label={t('混合 5 条', 'Five at once')}
            onPress={() => {
              Toast.success({ duration, title: t('已复制', 'Copied') });
              Toast.error({ duration, title: t('发送失败', 'Couldn’t send') });
              Toast.warning({
                duration,
                title: t('网络不稳定', 'Network is unstable'),
                message: t(
                  '部分数据可能不是最新的。',
                  'Some data may be out of date.',
                ),
              });
              Toast.message({
                duration,
                title: t('已切换到 Ethereum', 'Switched to Ethereum'),
              });
              Toast.success({
                duration,
                title: t('交易已发送', 'Transaction sent'),
                actions: view,
              });
            }}
          />
          <Trigger
            label={t('连续复制 3 次（去重）', 'Copy 3 times (dedupe)')}
            onPress={() => {
              Toast.success({ duration, title: t('已复制', 'Copied') });
              setTimeout(
                () => Toast.success({ duration, title: t('已复制', 'Copied') }),
                400,
              );
              setTimeout(
                () => Toast.success({ duration, title: t('已复制', 'Copied') }),
                800,
              );
            }}
          />
          <Trigger
            label={t(
              '同一 toastId 连发 3 次（只显示一条）',
              'Same toastId 3 times (one card)',
            )}
            onPress={() => {
              const toastId = nextId('same-id');
              [0, 400, 800].forEach((delay) =>
                setTimeout(
                  () =>
                    Toast.message({
                      duration,
                      toastId,
                      title: t('已开启自动翻译', 'Auto-translate on'),
                    }),
                  delay,
                ),
              );
            }}
          />
          <Trigger
            label={t(
              '拦截风险签名（连发 5 次）',
              'Risky signature (5 in a row)',
            )}
            onPress={() => {
              for (let i = 0; i < 5; i += 1) {
                setTimeout(
                  () =>
                    Toast.warning({
                      duration,
                      title: t(
                        '已拦截风险签名请求',
                        'Blocked a risky signature request',
                      ),
                    }),
                  i * 200,
                );
              }
            }}
          />
        </Row>
      ),
    },
    {
      title: t('遮挡', 'Overlap'),
      element: (
        <Row>
          <Trigger
            label={t('在弹窗上触发', 'From a dialog')}
            onPress={() =>
              Dialog.show({
                title: t('确认转账', 'Confirm transfer'),
                description: t(
                  '点“确认”会弹出一条 toast，看它是否在弹窗之上、是否挡住按钮。',
                  'Confirm shows a toast above this dialog. Check it doesn’t cover the buttons.',
                ),
                onConfirm: ({ preventClose }) => {
                  preventClose();
                  Toast.success({
                    duration,
                    title: t('交易已发送', 'Transaction sent'),
                    actions: view,
                  });
                },
              })
            }
          />
        </Row>
      ),
    },
  ];

  return (
    <Layout
      getFilePath={() => __CURRENT_FILE_PATH__}
      componentName="Toast"
      description={t(
        '手机：收起时整组上滑关闭、下拉展开；展开后上推收起，左右滑走单条。桌面：悬停展开，左上角关闭按钮。',
        'Phone: swipe a collapsed stack up to dismiss it, pull down to expand; push an expanded stack up to collapse it, swipe one card sideways to dismiss it. Desktop: hover to expand, close button top-left.',
      )}
      elements={sections}
    />
  );
}

export default ToastScenes;
