#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(OneKeyBootRecovery, NSObject)

RCT_EXTERN_METHOD(markBackgroundRuntimeReady:(NSString *)source)

RCT_EXTERN_METHOD(markRuntimeReadyWithGeneration:(nonnull NSNumber *)generation
                  source:(NSString *)source)

RCT_EXTERN_METHOD(markMainUIReady:(nonnull NSNumber *)generation
                  source:(NSString *)source
                  hasLayout:(BOOL)hasLayout
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(markMainUIReadyWithToken:(nonnull NSNumber *)generation
                  source:(NSString *)source
                  hasLayout:(BOOL)hasLayout
                  sourceToken:(NSString *)sourceToken
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(revokeMainUIReady:(nonnull NSNumber *)generation
                  sourceToken:(NSString *)sourceToken
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(beginInteractiveOperation:(nonnull NSNumber *)generation
                  source:(NSString *)source
                  sourceToken:(NSString *)sourceToken
                  operationToken:(NSString *)operationToken
                  maxDurationMs:(nonnull NSNumber *)maxDurationMs
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(endInteractiveOperation:(nonnull NSNumber *)generation
                  operationToken:(NSString *)operationToken
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(waitForMainUIStabilityProbe:(nonnull NSNumber *)generation
                  sourceToken:(NSString *)sourceToken
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(ackMainUIStabilityProbe:(nonnull NSNumber *)generation
                  sourceToken:(NSString *)sourceToken
                  challenge:(NSString *)challenge
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getRuntimeGeneration:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getRuntimeGenerationForRuntime:(NSString *)runtime
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(preparePlannedRestart:(NSString *)reason
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(preparePlannedRestartWithMode:(NSString *)reason
                  mode:(NSString *)mode
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(requestForcedRecovery:(NSString *)source
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getState:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

@end
