import Foundation
import React

@objc(OneKeyBootRecovery)
final class BootRecoveryModule: NSObject {
  @objc
  static func requiresMainQueueSetup() -> Bool {
    false
  }

  @objc(markBackgroundRuntimeReady:)
  func markBackgroundRuntimeReady(_ source: String) {
    BootRecoveryCoordinator.shared.handleBackgroundRuntimeReady(
      source: source,
      generation: 1
    )
  }

  @objc(markRuntimeReadyWithGeneration:source:)
  func markRuntimeReadyWithGeneration(_ generation: NSNumber, source: String) {
    BootRecoveryCoordinator.shared.handleBackgroundRuntimeReady(
      source: source,
      generation: generation.intValue
    )
  }

  @objc(markMainUIReady:source:hasLayout:resolver:rejecter:)
  func markMainUIReady(
    _ generation: NSNumber,
    source: String,
    hasLayout: Bool,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    BootRecoveryCoordinator.shared.handleMainUIReady(
      generation: generation.intValue,
      source: source,
      hasJSLayout: hasLayout,
      sourceToken: nil
    ) { accepted in
      resolve(accepted)
    }
  }

  @objc(markMainUIReadyWithToken:source:hasLayout:sourceToken:resolver:rejecter:)
  func markMainUIReadyWithToken(
    _ generation: NSNumber,
    source: String,
    hasLayout: Bool,
    sourceToken: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    BootRecoveryCoordinator.shared.handleMainUIReady(
      generation: generation.intValue,
      source: source,
      hasJSLayout: hasLayout,
      sourceToken: sourceToken
    ) { accepted in
      resolve(accepted)
    }
  }

  @objc(revokeMainUIReady:sourceToken:resolver:rejecter:)
  func revokeMainUIReady(
    _ generation: NSNumber,
    sourceToken: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    BootRecoveryCoordinator.shared.handleRevokeMainUIReady(
      generation: generation.intValue,
      sourceToken: sourceToken
    ) { accepted in
      resolve(accepted)
    }
  }

  @objc(beginInteractiveOperation:source:sourceToken:operationToken:maxDurationMs:resolver:rejecter:)
  func beginInteractiveOperation(
    _ generation: NSNumber,
    source: String,
    sourceToken: String,
    operationToken: String,
    maxDurationMs: NSNumber,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    BootRecoveryCoordinator.shared.handleBeginInteractiveOperation(
      generation: generation.intValue,
      source: source,
      sourceToken: sourceToken,
      operationToken: operationToken,
      maxDurationMs: maxDurationMs.doubleValue
    ) { accepted in
      resolve(accepted)
    }
  }

  @objc(endInteractiveOperation:operationToken:resolver:rejecter:)
  func endInteractiveOperation(
    _ generation: NSNumber,
    operationToken: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    BootRecoveryCoordinator.shared.handleEndInteractiveOperation(
      generation: generation.intValue,
      operationToken: operationToken
    ) { accepted in
      resolve(accepted)
    }
  }

  @objc(waitForMainUIStabilityProbe:sourceToken:resolver:rejecter:)
  func waitForMainUIStabilityProbe(
    _ generation: NSNumber,
    sourceToken: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    BootRecoveryCoordinator.shared.handleWaitForMainUIStabilityProbe(
      generation: generation.intValue,
      sourceToken: sourceToken
    ) { challenge in
      resolve(challenge ?? NSNull())
    }
  }

  @objc(ackMainUIStabilityProbe:sourceToken:challenge:resolver:rejecter:)
  func ackMainUIStabilityProbe(
    _ generation: NSNumber,
    sourceToken: String,
    challenge: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    BootRecoveryCoordinator.shared.handleAckMainUIStabilityProbe(
      generation: generation.intValue,
      sourceToken: sourceToken,
      challenge: challenge
    ) { accepted in
      resolve(accepted)
    }
  }

  @objc(getRuntimeGeneration:rejecter:)
  func getRuntimeGeneration(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    BootRecoveryCoordinator.shared.currentRuntimeGeneration { generation in
      resolve(generation)
    }
  }

  @objc(getRuntimeGenerationForRuntime:resolver:rejecter:)
  func getRuntimeGenerationForRuntime(
    _ runtime: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    BootRecoveryCoordinator.shared.currentRuntimeGeneration(for: runtime) { generation in
      resolve(generation)
    }
  }

  @objc(preparePlannedRestart:resolver:rejecter:)
  func preparePlannedRestart(
    _ reason: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    BootRecoveryCoordinator.shared.preparePlannedRestart(reason: reason, mode: nil) { result in
      resolve(result)
    }
  }

  @objc(preparePlannedRestartWithMode:mode:resolver:rejecter:)
  func preparePlannedRestartWithMode(
    _ reason: String,
    mode: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    BootRecoveryCoordinator.shared.preparePlannedRestart(reason: reason, mode: mode) { result in
      resolve(result)
    }
  }

  @objc(requestForcedRecovery:resolver:rejecter:)
  func requestForcedRecovery(
    _ source: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    BootRecoveryCoordinator.shared.requestForcedRecovery(source: source) {
      resolve(true)
    }
  }

  @objc(getState:rejecter:)
  func getState(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    BootRecoveryCoordinator.shared.currentStateSnapshot { snapshot in
      resolve(snapshot)
    }
  }
}
