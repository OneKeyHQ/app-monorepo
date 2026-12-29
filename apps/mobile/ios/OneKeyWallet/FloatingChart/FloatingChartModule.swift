import Foundation
import React

@objc(OneKeyFloatingChart)
final class FloatingChartModule: RCTEventEmitter {
  private static let stateEvent = "OneKeyFloatingChartStateChange"
  private static let restoreEvent = "OneKeyFloatingChartRestore"

  private var hasListeners = false
  /// Each JavaScript runtime has an instance of its own; only the one that
  /// opened the window hears from it and closes it.
  private var isOwner = false

  override static func requiresMainQueueSetup() -> Bool { false }

  override func constantsToExport() -> [AnyHashable: Any]! {
    ["isSupported": FloatingChartController.isSupported]
  }

  override func supportedEvents() -> [String]! { [Self.stateEvent, Self.restoreEvent] }

  override func startObserving() { hasListeners = true }

  override func stopObserving() { hasListeners = false }

  override func invalidate() {
    DispatchQueue.main.async {
      guard self.isOwner else { return }
      self.isOwner = false
      let controller = FloatingChartController.shared
      controller.onStateChange = nil
      controller.onRestore = nil
      controller.closeImmediately()
    }
    super.invalidate()
  }

  @objc(open:resolver:rejecter:)
  func open(_ config: String, resolver resolve: @escaping RCTPromiseResolveBlock,
            rejecter reject: @escaping RCTPromiseRejectBlock) {
    guard let config = try? JSONDecoder().decode(FloatingChartConfig.self, from: Data(config.utf8)) else {
      reject("FLOATING_CHART_INVALID", "Invalid floating chart configuration.", nil)
      return
    }
    DispatchQueue.main.async { [weak self] in
      guard let self else {
        reject("FLOATING_CHART_FAILED", "The floating chart could not be opened.", nil)
        return
      }
      let controller = FloatingChartController.shared
      self.isOwner = true
      controller.onStateChange = { [weak self] state in
        self?.emit(Self.stateEvent, state.map { ["isOpen": true, "coin": $0.coin] } ?? ["isOpen": false])
      }
      controller.onRestore = { [weak self] coin in self?.emit(Self.restoreEvent, ["coin": coin]) }
      controller.open(config) { error in
        guard let error else {
          resolve(nil)
          return
        }
        reject("FLOATING_CHART_FAILED", "The floating chart could not be opened.", error)
      }
    }
  }

  @objc(update:resolver:rejecter:)
  func update(_ appearance: String, resolver resolve: @escaping RCTPromiseResolveBlock,
              rejecter reject: @escaping RCTPromiseRejectBlock) {
    guard let appearance = try? JSONDecoder().decode(FloatingChartAppearance.self, from: Data(appearance.utf8)) else {
      reject("FLOATING_CHART_INVALID", "Invalid floating chart appearance.", nil)
      return
    }
    DispatchQueue.main.async {
      FloatingChartController.shared.update(appearance)
      resolve(nil)
    }
  }

  @objc(close:rejecter:)
  func close(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.main.async {
      let controller = FloatingChartController.shared
      // The system reports a close by the app as the user's return to it, too.
      controller.onRestore = nil
      controller.close { resolve(nil) }
    }
  }

  private func emit(_ event: String, _ body: [String: Any]) {
    guard hasListeners else { return }
    sendEvent(withName: event, body: body)
  }
}
