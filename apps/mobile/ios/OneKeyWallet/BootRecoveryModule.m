#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(OneKeyBootRecovery, NSObject)

RCT_EXTERN_METHOD(markBackgroundRuntimeReady:(NSString *)source)

RCT_EXTERN_METHOD(markMainUIReady:(nonnull NSNumber *)generation
                  source:(NSString *)source
                  hasLayout:(BOOL)hasLayout
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getRuntimeGeneration:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(preparePlannedRestart:(NSString *)reason
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(requestForcedRecovery:(NSString *)source
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getState:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

@end
