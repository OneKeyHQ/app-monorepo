import {
  Popover,
  ScrollView,
  SizableText,
  Stack,
  Tooltip,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
import {
  DOTTED_UNDERLINE_PROPS,
  DottedRule,
} from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/DottedUnderline';
import { EarnText } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  IEarnDetailFact,
  IEarnDetailFactItem,
  IEarnText,
  IStakeEarnDetail,
} from '@onekeyhq/shared/types/staking';

export type IVaultFact = {
  key: string;
  // Above the value on the phone, before it in a desktop pill
  title?: IEarnText;
  value: IEarnText;
  logoURI?: string;
  // The protocol's own desktop pill goes by its name alone (D300)
  isProtocol?: boolean;
  // The parts behind the value, listed when the fact is pointed at (P217)
  items?: IEarnDetailFactItem[];
};

// The phone's strip holds three facts (P200)
export const VAULT_FACTS_PHONE_MAX = 3;

function hasText(text?: IEarnText): text is IEarnText {
  return Boolean(text?.text?.trim());
}

// One name, however it is cased or dotted: "ether.fi", "EtherFi"
function isSameName(a: string | undefined, b: string) {
  const plain = (name?: string) =>
    (name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return Boolean(plain(a)) && plain(a) === plain(b);
}

// The row keeps its own sizes; the server's text keeps its color. EarnText
// lets the server's props win, so an absent color must not be passed at all
function withoutSize({ text, color }: IEarnText): IEarnText {
  return color ? { text, color } : { text };
}

/**
 * The facts under the vault's name: the server's (B10) when it sends them,
 * otherwise the protocol and the vault's managers (curator and the like) the
 * details already carry. A fact with nothing to say is left out.
 */
export function buildVaultFacts({
  facts,
  providerDetail,
  managers,
  protocolLabel,
}: {
  facts?: IEarnDetailFact[];
  providerDetail?: { name?: string; logoURI?: string };
  managers?: IStakeEarnDetail['managers'];
  protocolLabel: string;
}): IVaultFact[] {
  const configured = (facts ?? []).filter((fact) => hasText(fact.value));
  if (configured.length) {
    return configured.map((fact) => {
      const items = (fact.items ?? []).filter((item) => hasText(item.title));
      return {
        key: fact.key,
        title: hasText(fact.title) ? fact.title : undefined,
        value: fact.value,
        ...(items.length ? { items } : {}),
      };
    });
  }
  const derived: IVaultFact[] = [];
  const providerName = providerDetail?.name?.trim();
  if (providerName) {
    derived.push({
      key: 'protocol',
      title: { text: protocolLabel },
      value: { text: providerName },
      logoURI: providerDetail?.logoURI || undefined,
      isProtocol: true,
    });
  }
  (managers?.items ?? []).forEach((item, index) => {
    if (!hasText(item.description)) {
      return;
    }
    // The protocol named again as its own manager ("ether.fi" beside
    // "ether.fi Management") says nothing its pill has not (QA 059, 063)
    if (
      providerName &&
      (isSameName(item.title?.text, providerName) ||
        isSameName(item.description.text, providerName))
    ) {
      return;
    }
    derived.push({
      key: `manager-${index}`,
      title: hasText(item.title) ? item.title : undefined,
      value: item.description,
      logoURI: item.logoURI || undefined,
    });
  });
  return derived;
}

// A part's share as the home's split writes one: whole percents, "<1%" for
// a part that rounds to nothing, and no part short of all of it claiming 100%
export function formatFactShare(share?: string): string | undefined {
  const percent = Number(share);
  if (!share || !Number.isFinite(percent) || percent <= 0) {
    return undefined;
  }
  if (percent < 1) {
    return '<1%';
  }
  return `${percent >= 100 ? 100 : Math.min(Math.round(percent), 99)}%`;
}

function FactValue({ fact }: { fact: IVaultFact }) {
  const value = (
    <EarnText
      text={withoutSize(fact.value)}
      size="$bodyMdMedium"
      numberOfLines={1}
      // A value with parts behind it is marked as the APY figure is
      {...(fact.items ? DOTTED_UNDERLINE_PROPS : undefined)}
    />
  );
  return (
    <XStack ai="center" gap="$2" minWidth={0}>
      {fact.logoURI ? <Token size="xxs" tokenImageUri={fact.logoURI} /> : null}
      {fact.items ? (
        <YStack minWidth={0}>
          {value}
          {platformEnv.isNativeAndroid ? <DottedRule /> : null}
        </YStack>
      ) : (
        value
      )}
    </XStack>
  );
}

// What a fact breaks down into, e.g. the coins borrowers put up and each
// one's share of the lent asset (D, P217)
function FactSplitList({ items }: { items: IEarnDetailFactItem[] }) {
  return (
    <YStack testID="earn-vault-fact-split" gap="$3">
      {items.map((item, index) => {
        const share = formatFactShare(item.share);
        return (
          <XStack
            key={`${item.title.text}-${index}`}
            ai="center"
            jc="space-between"
            gap="$4"
          >
            <XStack ai="center" gap="$2" minWidth={0} flexShrink={1}>
              {item.logoURI ? (
                <Token size="xs" tokenImageUri={item.logoURI} />
              ) : null}
              <EarnText
                text={withoutSize(item.title)}
                size="$bodyMd"
                numberOfLines={1}
              />
            </XStack>
            {share ? (
              <SizableText size="$bodyMdMedium" flexShrink={0}>
                {share}
              </SizableText>
            ) : null}
          </XStack>
        );
      })}
    </YStack>
  );
}

function factLabel(fact: IVaultFact) {
  return [fact.title?.text, fact.value.text].filter(Boolean).join(': ');
}

/**
 * The vault's facts: wrapping pills on the desktop design (D300), a one-line
 * strip of label-over-value cells on the phone layout (P200)
 */
export function VaultFactsRow({
  facts,
  layout,
}: {
  facts: IVaultFact[];
  layout: 'pills' | 'strip';
}) {
  if (!facts.length) {
    return null;
  }

  if (layout === 'pills') {
    return (
      <XStack testID="earn-vault-facts" flexWrap="wrap" gap="$2">
        {facts.map((fact, index) => {
          const pill = (
            <XStack
              key={`${fact.key}-${index}`}
              testID="earn-vault-fact"
              ai="center"
              gap="$2"
              h="$7"
              px="$3"
              borderRadius="$full"
              bg="$bgSubdued"
              maxWidth="100%"
              aria-label={fact.items ? factLabel(fact) : undefined}
            >
              {fact.title && !fact.isProtocol ? (
                <EarnText
                  text={withoutSize(fact.title)}
                  size="$bodyMd"
                  color="$textSubdued"
                  numberOfLines={1}
                />
              ) : null}
              <FactValue fact={fact} />
            </XStack>
          );
          return fact.items ? (
            // Pointing at the pill lists the parts (D, = P217)
            <Tooltip
              key={`${fact.key}-${index}`}
              placement="bottom-start"
              triggerAsChild
              contentProps={{ maxWidth: 320 }}
              renderTrigger={pill}
              renderContent={<FactSplitList items={fact.items} />}
            />
          ) : (
            pill
          );
        })}
      </XStack>
    );
  }

  return (
    <ScrollView
      testID="earn-vault-facts"
      horizontal
      showsHorizontalScrollIndicator={false}
    >
      <XStack ai="stretch">
        {facts.slice(0, VAULT_FACTS_PHONE_MAX).map((fact, index) => (
          <XStack key={`${fact.key}-${index}`} ai="stretch">
            {index > 0 ? <Stack w={1} mx="$4" bg="$borderSubdued" /> : null}
            {fact.items ? (
              // A tap on the cell lists the parts in a sheet (P217)
              <Popover
                title={fact.title?.text ?? fact.value.text}
                renderTrigger={
                  <YStack
                    testID="earn-vault-fact"
                    gap="$1"
                    jc="center"
                    role="button"
                    aria-label={factLabel(fact)}
                  >
                    {fact.title ? (
                      <EarnText
                        text={withoutSize(fact.title)}
                        size="$bodySm"
                        color="$textSubdued"
                        numberOfLines={1}
                      />
                    ) : null}
                    <FactValue fact={fact} />
                  </YStack>
                }
                renderContent={
                  <YStack px="$5" py="$4">
                    <FactSplitList items={fact.items} />
                  </YStack>
                }
              />
            ) : (
              <YStack testID="earn-vault-fact" gap="$1" jc="center">
                {fact.title ? (
                  <EarnText
                    text={withoutSize(fact.title)}
                    size="$bodySm"
                    color="$textSubdued"
                    numberOfLines={1}
                  />
                ) : null}
                <FactValue fact={fact} />
              </YStack>
            )}
          </XStack>
        ))}
      </XStack>
    </ScrollView>
  );
}
