export type ISuiExecuteTransactionRequestType =
  | 'WaitForEffectsCert'
  | 'WaitForLocalExecution';

export type IEncodedTxSui = {
  rawTx: string;
  fixedProposal?: true;
  // TODO IFeeInfoUnit
  requestType?: ISuiExecuteTransactionRequestType;
  sender: string;
};
