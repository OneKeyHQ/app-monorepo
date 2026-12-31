import { BaseScope } from '../../base/baseScope';
import { EScopeName } from '../../types';

import { RevokeScene } from './scenes/revoke';
import { RevokeSuggestionScene } from './scenes/revokeSuggestion';

export class ApprovalScope extends BaseScope {
  protected override scopeName = EScopeName.approval;

  revoke = this.createScene('revoke', RevokeScene);

  revokeSuggestion = this.createScene(
    'revokeSuggestion',
    RevokeSuggestionScene,
  );
}
