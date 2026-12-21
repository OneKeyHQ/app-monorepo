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
    BootRecoveryCoordinator.shared.handleBackgroundRuntimeReady(source: source)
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
      hasJSLayout: hasLayout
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

  @objc(preparePlannedRestart:resolver:rejecter:)
  func preparePlannedRestart(
    _ reason: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    BootRecoveryCoordinator.shared.preparePlannedRestart(reason: reason) { result in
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
