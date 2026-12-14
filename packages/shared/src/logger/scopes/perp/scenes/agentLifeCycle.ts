import { BaseScene } from '../../../base/baseScene';
import { LogToLocal, LogToServer } from '../../../base/decorators';

export type IPerpAgentLifeCycleReason =
  | 'account_not_activated'
  | 'builder_fee_not_approved'
  | 'internal_rebate_not_bound'
  | 'agent_not_found'
  | 'agent_near_expiry'
  | 'agent_address_mismatch'
  | 'agent_credential_missing'
  | 'config_version_changed_reset'
  | 'runtime_invalid_agent_error'
  | 'agent_removed_for_slot_recovery'
  | 'agent_create_success'
  | 'agent_create_failed'
  | 'signing_mode_rollback_failed'
  | 'signing_client_restore_failed'
  // v3 withToast.ts reasons
  | 'runtime_invalid_agent_recovery_failed'
  | 'runtime_handle_error_failed'
  // v4 decrypt anomaly tracking
  | 'credential_legacy_no_password'
  | 'credential_decrypt_corrupted'
  | 'credential_unknown_format';

type IPerpAgentLifeCycleStatusDetails = {
  activatedOk?: boolean;
  agentOk?: boolean;
  referralCodeOk?: boolean;
  builderFeeOk?: boolean;
  internalRebateBoundOk?: boolean;
  stage?:
    | 'extra_agents_empty'
    | 'agent_address_missing'
    | 'no_valid_agent_credential'
    | 'created_but_local_credential_missing';
  agentName?: string;
  agentAddress?: string;
  chainAgentAddress?: string;
  localAgentAddress?: string;
  validUntil?: number;
  extraAgentsCount?: number;
  removeResultStatus?: string;
  configVersionOld?: string | number;
  configVersionNew?: string | number;
  expectBuilderAddress?: string;
  expectMaxBuilderFee?: number;
  currentMaxBuilderFee?: number;
  approveResultStatus?: string;
  errorMessage?: string;
};

export type IPerpAgentLifeCycleTrackReasonParams = {
  accountAddress?: string | null;
  accountId?: string | null;
  isEnableTradingTrigger?: boolean;
  reason: IPerpAgentLifeCycleReason;
  statusDetails?: IPerpAgentLifeCycleStatusDetails;
};

export class AgentLifeCycleScene extends BaseScene {
  @LogToServer()
  @LogToLocal({ level: 'info' })
  public trackReason(
    params: IPerpAgentLifeCycleTrackReasonParams,
  ): Pick<
    IPerpAgentLifeCycleTrackReasonParams,
    'reason' | 'isEnableTradingTrigger' | 'statusDetails'
  > {
    const { reason, isEnableTradingTrigger, statusDetails: details } = params;
    return {
      reason,
      isEnableTradingTrigger,
      statusDetails: details && {
        activatedOk: details.activatedOk,
        agentOk: details.agentOk,
        referralCodeOk: details.referralCodeOk,
        builderFeeOk: details.builderFeeOk,
        internalRebateBoundOk: details.internalRebateBoundOk,
        stage: details.stage,
        validUntil: details.validUntil,
        extraAgentsCount: details.extraAgentsCount,
        removeResultStatus: details.removeResultStatus,
        configVersionOld: details.configVersionOld,
        configVersionNew: details.configVersionNew,
        expectMaxBuilderFee: details.expectMaxBuilderFee,
        currentMaxBuilderFee: details.currentMaxBuilderFee,
        approveResultStatus: details.approveResultStatus,
      },
    };
  }
}
