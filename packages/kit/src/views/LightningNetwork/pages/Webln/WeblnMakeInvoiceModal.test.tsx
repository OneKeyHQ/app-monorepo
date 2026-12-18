/** @jest-environment jsdom */
import { render } from '@testing-library/react';

import WeblnMakeInvoiceModal from './WeblnMakeInvoiceModal';

let mockFormProps: Record<string, unknown> | undefined;
let mockDefaultValues: Record<string, unknown> | undefined;

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => ({
  Page: Object.assign(
    ({ children }: { children?: unknown }) => <div>{children as never}</div>,
    {
      Header: () => null,
      Body: ({ children }: { children?: unknown }) => (
        <div>{children as never}</div>
      ),
      Footer: ({ children }: { children?: unknown }) => (
        <div>{children as never}</div>
      ),
    },
  ),
  Toast: { success: jest.fn() },
  useForm: (opts: { defaultValues: Record<string, unknown> }) => {
    mockDefaultValues = opts.defaultValues;
    return { trigger: jest.fn(), getValues: jest.fn() };
  },
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceLightning: { createInvoice: jest.fn() } },
}));

jest.mock('@onekeyhq/kit/src/hooks/useDappApproveAction', () => ({
  __esModule: true,
  default: () => ({ resolve: jest.fn(), reject: jest.fn() }),
}));

jest.mock('@onekeyhq/kit/src/hooks/useDappQuery', () => ({
  __esModule: true,
  default: () => ({
    $sourceInfo: {
      id: 'req-1',
      origin: 'https://merchant.example',
      data: { method: 'makeInvoice' },
    },
    accountId: 'account-1',
    networkId: 'lightning--0',
    amount: 250,
    minimumAmount: 100,
    maximumAmount: 500,
    defaultMemo: 'Coffee',
  }),
}));

jest.mock(
  '@onekeyhq/kit/src/views/DAppConnection/pages/DappOpenModalPage',
  () => ({
    __esModule: true,
    default: ({ children }: { children?: unknown }) => (
      <div>{children as never}</div>
    ),
  }),
);

jest.mock('../../../DAppConnection/components/DAppAccountList', () => ({
  DAppAccountListStandAloneItem: () => null,
}));

jest.mock('../../../DAppConnection/components/DAppRequestLayout', () => ({
  DAppRequestLayout: ({ children }: { children?: unknown }) => (
    <div>{children as never}</div>
  ),
  DAppRequestFooter: () => null,
}));

jest.mock('../../../DAppConnection/hooks/useRiskDetection', () => ({
  useRiskDetection: () => ({
    showContinueOperate: false,
    continueOperate: true,
    setContinueOperate: jest.fn(),
    riskLevel: undefined,
    urlSecurityInfo: undefined,
  }),
}));

jest.mock('../../components/LNMakeInvoiceForm', () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => {
    mockFormProps = props;
    return null;
  },
}));

describe('WeblnMakeInvoiceModal', () => {
  beforeEach(() => {
    mockFormProps = undefined;
    mockDefaultValues = undefined;
  });

  it('reads invoice defaults and limits from top-level route params when $sourceInfo.data.params is omitted', () => {
    render(<WeblnMakeInvoiceModal />);
    expect(mockDefaultValues).toEqual({
      amount: '250',
      description: 'Coffee',
    });
    expect(mockFormProps).toMatchObject({
      accountId: 'account-1',
      networkId: 'lightning--0',
      amount: 250,
      minimumAmount: 100,
      maximumAmount: 500,
      amountReadOnly: true,
      memo: 'Coffee',
    });
  });
});
