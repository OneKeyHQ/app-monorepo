import AVFoundation
import AVKit
import UIKit

enum FloatingChartError: Error {
  /// The device or the simulator has no picture in picture.
  case unsupported
  /// The system did not start the picture.
  case failed
  /// Closed before the picture started.
  case cancelled
}

/// The one picture-in-picture window the floating chart is shown in. The system
/// keeps it above the app's own pages and above other apps, and the user moves,
/// resizes and closes it there.
///
/// Main thread only.
final class FloatingChartController: NSObject {
  struct State: Equatable {
    let coin: String
  }

  static let shared = FloatingChartController()
  static var isSupported: Bool { AVPictureInPictureController.isPictureInPictureSupported() }

  /// The open window, or nil once it has closed.
  var onStateChange: ((State?) -> Void)?
  /// The user asked to return to the app from the window.
  var onRestore: ((String) -> Void)?

  private static let startTimeout: TimeInterval = 5
  private static let stopTimeout: TimeInterval = 2
  private var session: Session?

  private final class Session {
    let hostView: UIView
    let stream: FloatingChartStream
    let picture: AVPictureInPictureController
    var config: FloatingChartConfig
    var isActive = false
    var isPaused = false
    var possibleObservation: NSKeyValueObservation?
    var completions: [(Error?) -> Void]
    var closeCompletions: [() -> Void] = []

    init(hostView: UIView, stream: FloatingChartStream, picture: AVPictureInPictureController,
         config: FloatingChartConfig, completion: @escaping (Error?) -> Void) {
      self.hostView = hostView
      self.stream = stream
      self.picture = picture
      self.config = config
      completions = [completion]
    }

    func finish(_ error: Error?) {
      let pending = completions
      completions = []
      pending.forEach { $0(error) }
    }
  }

  func open(_ config: FloatingChartConfig, completion: @escaping (Error?) -> Void) {
    if let session {
      session.config = config
      session.stream.show(config)
      if session.isActive {
        onStateChange?(State(coin: config.instrument.coin))
        completion(nil)
      } else {
        session.completions.append(completion)
      }
      return
    }
    guard Self.isSupported, let window = (UIApplication.shared.delegate as? AppDelegate)?.window else {
      completion(FloatingChartError.unsupported)
      return
    }
    FloatingChartAudio.begin()
    let layer = AVSampleBufferDisplayLayer()
    layer.videoGravity = .resizeAspect
    let hostView = Self.makeHostView(layer, in: window)
    let stream = FloatingChartStream(layer: layer, config: config)
    let picture = AVPictureInPictureController(
      contentSource: .init(sampleBufferDisplayLayer: layer, playbackDelegate: self))
    picture.delegate = self
    // A live chart has nothing to skip to.
    picture.requiresLinearPlayback = true
    let session = Session(hostView: hostView, stream: stream, picture: picture, config: config, completion: completion)
    self.session = session
    // Possible only once the layer has a frame.
    session.possibleObservation = picture.observe(\.isPictureInPicturePossible, options: [.initial, .new]) {
      [weak self, weak session] _, _ in
      DispatchQueue.main.async {
        guard let self, let session, self.session === session, session.picture.isPictureInPicturePossible else { return }
        session.possibleObservation = nil
        session.picture.startPictureInPicture()
      }
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.startTimeout) { [weak self, weak session] in
      guard let self, let session, self.session === session, !session.isActive else { return }
      self.end(session, error: FloatingChartError.failed)
    }
  }

  func update(_ appearance: FloatingChartAppearance) {
    guard let session else { return }
    session.config = FloatingChartConfig(instrument: session.config.instrument, appearance: appearance)
    session.stream.show(appearance)
  }

  /// Calls back once the window has gone. The system takes a moment to put the
  /// picture away, and may not answer at all, e.g. while the app is suspended.
  func close(completion: @escaping () -> Void = {}) {
    guard let session else {
      completion()
      return
    }
    session.closeCompletions.append(completion)
    if session.isActive {
      session.picture.stopPictureInPicture()
      DispatchQueue.main.asyncAfter(deadline: .now() + Self.stopTimeout) { [weak self, weak session] in
        guard let self, let session, self.session === session else { return }
        self.end(session, error: FloatingChartError.cancelled)
      }
    } else {
      end(session, error: FloatingChartError.cancelled)
    }
  }

  /// For when nothing is left to answer the window, e.g. the app's JavaScript
  /// is being replaced.
  func closeImmediately() {
    guard let session else { return }
    session.picture.stopPictureInPicture()
    end(session, error: FloatingChartError.cancelled)
  }

  private func end(_ session: Session, error: Error? = nil) {
    guard self.session === session else { return }
    self.session = nil
    session.possibleObservation = nil
    session.picture.delegate = nil
    session.stream.stop()
    session.hostView.removeFromSuperview()
    FloatingChartAudio.end()
    let wasActive = session.isActive
    session.isActive = false
    session.finish(error ?? FloatingChartError.cancelled)
    if wasActive { onStateChange?(nil) }
    let closed = session.closeCompletions
    session.closeCompletions = []
    closed.forEach { $0() }
  }

  /// The system lifts the picture out of a layer in the app's window. The layer
  /// lies behind the app's views, where the picture also returns to.
  private static func makeHostView(_ layer: AVSampleBufferDisplayLayer, in window: UIWindow) -> UIView {
    let size = FloatingChartRenderer.size
    let hostView = UIView(frame: CGRect(
      x: window.bounds.width - size.width - 16, y: window.safeAreaInsets.top + 120,
      width: size.width, height: size.height))
    hostView.isUserInteractionEnabled = false
    hostView.accessibilityElementsHidden = true
    layer.frame = hostView.bounds
    hostView.layer.addSublayer(layer)
    window.insertSubview(hostView, at: 0)
    return hostView
  }
}

extension FloatingChartController: AVPictureInPictureControllerDelegate {
  func pictureInPictureControllerDidStartPictureInPicture(_ controller: AVPictureInPictureController) {
    guard let session, session.picture === controller else { return }
    session.isActive = true
    session.finish(nil)
    onStateChange?(State(coin: session.config.instrument.coin))
  }

  func pictureInPictureController(_ controller: AVPictureInPictureController,
                                  failedToStartPictureInPictureWithError error: Error) {
    guard let session, session.picture === controller else { return }
    end(session, error: error)
  }

  func pictureInPictureController(
    _ controller: AVPictureInPictureController,
    restoreUserInterfaceForPictureInPictureStopWithCompletionHandler completionHandler: @escaping (Bool) -> Void
  ) {
    if let session, session.picture === controller { onRestore?(session.config.instrument.coin) }
    completionHandler(true)
  }

  func pictureInPictureControllerDidStopPictureInPicture(_ controller: AVPictureInPictureController) {
    guard let session, session.picture === controller else { return }
    end(session)
  }
}

extension FloatingChartController: AVPictureInPictureSampleBufferPlaybackDelegate {
  func pictureInPictureController(_ controller: AVPictureInPictureController, setPlaying playing: Bool) {
    guard let session, session.picture === controller else { return }
    session.isPaused = !playing
    session.stream.setPaused(!playing)
    controller.invalidatePlaybackState()
  }

  func pictureInPictureControllerTimeRangeForPlayback(_ controller: AVPictureInPictureController) -> CMTimeRange {
    // The system takes an endless range for live video, and then adds a LIVE label
    // and greyed-out skip buttons. The clock counts the seconds since the device
    // started, so it never reaches this end, and with a start this far back the
    // progress bar always looks full.
    CMTimeRange(start: CMTime(value: -1_000_000_000_000, timescale: 1), end: CMTime(value: 1_000_000_000, timescale: 1))
  }

  func pictureInPictureControllerIsPlaybackPaused(_ controller: AVPictureInPictureController) -> Bool {
    guard let session, session.picture === controller else { return false }
    return session.isPaused
  }

  func pictureInPictureController(_ controller: AVPictureInPictureController,
                                  didTransitionToRenderSize newRenderSize: CMVideoDimensions) {}

  func pictureInPictureController(_ controller: AVPictureInPictureController, skipByInterval skipInterval: CMTime,
                                  completion completionHandler: @escaping () -> Void) {
    completionHandler()
  }
}

/// Picture in picture needs a playback audio session. The chart is silent, so
/// it never interrupts what the user is listening to.
private enum FloatingChartAudio {
  private static var previous: (category: AVAudioSession.Category, mode: AVAudioSession.Mode,
                                options: AVAudioSession.CategoryOptions)?

  static func begin() {
    let session = AVAudioSession.sharedInstance()
    if previous == nil { previous = (session.category, session.mode, session.categoryOptions) }
    try? session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
    try? session.setActive(true)
  }

  static func end() {
    guard let previous else { return }
    self.previous = nil
    let session = AVAudioSession.sharedInstance()
    // Something else has taken the session over since.
    guard session.category == .playback, session.categoryOptions == [.mixWithOthers] else { return }
    try? session.setActive(false, options: [.notifyOthersOnDeactivation])
    try? session.setCategory(previous.category, mode: previous.mode, options: previous.options)
  }
}
