import {
  INTERCOM_MESSAGE_MAX_LENGTH,
  intercomMessageBlocks,
  parseIntercomPart,
} from './messengerModels';
import {
  buildSupportContext,
  parseSupportContext,
  parseSupportContextPart,
  supportContextToText,
} from './supportContext';

const HASH = `0x${'a1'.repeat(32)}`;
const build = (fields: Parameters<typeof buildSupportContext>[0]['fields']) =>
  buildSupportContext(
    {
      key: 'buy:1',
      title: 'buyOrder',
      description: '$100.00 → 0.0286 ETH',
      fields,
    },
    '6.9.0 (1) · iOS\u00A027.2',
  );
const image = {
  type: 'image',
  url: 'https://downloads.intercomcdn.com/a.png',
  width: 10,
  height: 10,
};

describe('support context', () => {
  it('reads its own message back after the server has stored it', () => {
    const context = build([
      { name: 'status', value: 'Refunded: <held> & "checked"' },
      { name: 'txHash', value: HASH },
    ]);
    const body = intercomMessageBlocks(supportContextToText(context));
    const part = parseIntercomPart({ id: '1', body });
    expect(parseSupportContextPart(part)).toEqual(context);
    expect(parseSupportContextPart({ ...part, isAdmin: true })).toBeUndefined();
  });

  it('reads it with images behind it, and only with images', () => {
    const context = build([{ name: 'orderId', value: '01J' }]);
    const body = intercomMessageBlocks(supportContextToText(context));
    const parse = (blocks: unknown[]) =>
      parseSupportContextPart(parseIntercomPart({ id: '1', body: blocks }));
    expect(parse([...body, image, image])).toEqual(context);
    expect(parse([image, ...body])).toBeUndefined();
    expect(parse([...body, image, ...body])).toBeUndefined();
    expect(parse([image])).toBeUndefined();
  });

  it('leaves out empty fields and always adds the app version', () => {
    expect(
      build([
        { name: 'status', value: '' },
        { name: 'provider', value: null },
        { name: 'statusCode', value: 0 },
      ]).fields,
    ).toEqual([
      { name: 'statusCode', value: '0' },
      { name: 'app', value: '6.9.0 (1) · iOS\u00A027.2' },
    ]);
  });

  it('removes key material, and keeps a hash only where one belongs', () => {
    const { fields } = build([
      { name: 'statusCode', value: `bad key ${HASH}` },
      { name: 'txHash', value: HASH },
      { name: 'provider', value: `${'abandon '.repeat(11)}about` },
    ]);
    expect(fields[0].value).toBe('bad key [REDACTED]');
    expect(fields[1].value).toBe(HASH);
    expect(fields[2].value).toBe('[REDACTED]');
  });

  it('cuts a long headline, and does without one', () => {
    const make = (description?: string) =>
      buildSupportContext(
        { key: 'x', title: 'buyOrder', description, fields: [] },
        '6.9.0',
      );
    expect(make('Long1 '.repeat(100)).description).toHaveLength(120);
    const bare = make();
    expect(parseSupportContext(supportContextToText(bare))).toEqual(bare);
  });

  it('caps a long value and keeps it on one line', () => {
    const [{ value }] = build([
      { name: 'statusCode', value: `a\nb ${'Long1 '.repeat(200)}` },
    ]).fields;
    expect(value).toHaveLength(500);
    expect(value.startsWith('a b Long1')).toBe(true);
    expect(value.endsWith('…')).toBe(true);
  });

  it('does not cut an emoji in half', () => {
    const [{ value }] = build([
      { name: 'statusCode', value: '😀'.repeat(300) },
    ]).fields;
    expect(value).toBe(`${'😀'.repeat(249)}…`);
  });

  it('reads back a headline that looks like a field', () => {
    const context = buildSupportContext(
      {
        key: 'x',
        title: 'buyOrder',
        description: 'Status: failed',
        fields: [{ name: 'orderId', value: '01J' }],
      },
      '6.9.0',
    );
    const text = supportContextToText(context);
    expect(parseSupportContext(text)).toEqual(context);
    // Without the blank line, all that is lost is which of the two it was.
    expect(
      parseSupportContext(text.replace('\n\n', '\n'))?.fields,
    ).toHaveLength(3);
    const bare = '[OneKey] Buy order\nApp version: 6.9.0';
    expect(parseSupportContext(bare)?.fields).toHaveLength(1);
  });

  it('shortens the longest values of a message that is too long as a whole', () => {
    const context = buildSupportContext(
      {
        key: 'buy:1',
        title: 'buyOrder',
        description: 'Long1 '.repeat(200),
        fields: [
          { name: 'txHash', value: HASH },
          ...Array.from({ length: 40 }, () => ({
            name: 'statusCode' as const,
            value: 'Long1 '.repeat(200),
          })),
        ],
      },
      '6.9.0 (1) · iOS 27.2',
    );
    const text = supportContextToText(context);
    expect(text.length).toBeLessThanOrEqual(INTERCOM_MESSAGE_MAX_LENGTH);
    expect(context.fields).toHaveLength(30);
    expect(context.fields[0].value).toBe(HASH);
    expect(context.fields.at(-1)?.value).toBe('6.9.0 (1) · iOS 27.2');
    // What the card shows is what goes out.
    expect(parseSupportContext(text)).toEqual(context);
  });

  it('leaves other messages alone', () => {
    for (const text of [
      '[OneKey] Buy order',
      '[OneKey] Unknown\nStatus: a',
      '[OneKey] Buy order\nETH\nStatus: a\nmy own line',
      'Status: a',
    ])
      expect(parseSupportContext(text)).toBeUndefined();
  });
});
