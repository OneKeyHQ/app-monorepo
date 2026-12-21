#import <Foundation/Foundation.h>
#import <objc/runtime.h>

// Standalone macOS host harness for OneKeyTravelModeLaunchEpoch.m.
//
// Run with minimal React/UIKit stub headers on macOS:
//   STUB_DIR=$(mktemp -d)
//   mkdir -p "$STUB_DIR/React" "$STUB_DIR/UIKit"
//   cat <<'EOF' > "$STUB_DIR/React/RCTBridgeModule.h"
//   #import <Foundation/Foundation.h>
//   typedef void (^RCTPromiseResolveBlock)(id result);
//   typedef void (^RCTPromiseRejectBlock)(NSString *code, NSString *message, NSError *error);
//   @protocol RCTBridgeModule <NSObject>
//   @end
//   #define RCT_EXPORT_MODULE(name)
//   #define RCT_REMAP_METHOD(js_name, method) - (void)method
//   EOF
//   cat <<'EOF' > "$STUB_DIR/UIKit/UIKit.h"
//   #import <Foundation/Foundation.h>
//   @interface UIApplication : NSObject
//   + (instancetype)sharedApplication;
//   @property(nonatomic, readonly) BOOL supportsAlternateIcons;
//   @property(nonatomic, readonly, copy) NSString *alternateIconName;
//   - (void)setAlternateIconName:(NSString *)alternateIconName
//              completionHandler:(void (^)(NSError *error))completionHandler;
//   @end
//   EOF
//   clang -fobjc-arc -framework Foundation -I"$STUB_DIR" \
//     apps/mobile/ios/OneKeyWallet/OneKeyTravelModeLaunchEpoch.m \
//     apps/mobile/ios/Tests/OneKeyTravelModeLaunchEpochTests.m \
//     -o /tmp/OneKeyTravelModeLaunchEpochTests && \
//     /tmp/OneKeyTravelModeLaunchEpochTests

#import <React/RCTBridgeModule.h>
#import <UIKit/UIKit.h>

extern BOOL OneKeyClearTravelModePendingLaunchEpochForRecovery(void);

@interface OneKeyTravelModeLaunchEpoch : NSObject <RCTBridgeModule>
- (void)prepareRestartForProfile:(NSString *)profile
                        resolver:(RCTPromiseResolveBlock)resolve
                        rejecter:(RCTPromiseRejectBlock)reject;
- (void)clearPendingForRecoveryWithResolver:(RCTPromiseResolveBlock)resolve
                                   rejecter:(RCTPromiseRejectBlock)reject;
- (void)forceDisableForRecoveryWithResolver:(RCTPromiseResolveBlock)resolve
                                   rejecter:(RCTPromiseRejectBlock)reject;
@end

@implementation UIApplication
+ (instancetype)sharedApplication
{
  static UIApplication *shared = nil;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    shared = [[UIApplication alloc] init];
  });
  return shared;
}
- (BOOL)supportsAlternateIcons { return NO; }
- (NSString *)alternateIconName { return nil; }
- (void)setAlternateIconName:(NSString *)alternateIconName
           completionHandler:(void (^)(NSError *error))completionHandler
{
  (void)alternateIconName;
  if (completionHandler) {
    completionHandler(nil);
  }
}
@end

static NSString *const kEpochKey = @"onekey_travel_mode_launch_epoch";
static NSString *const kPendingEpochKey = @"onekey_travel_mode_pending_epoch";
static NSString *const kPendingProfileKey = @"onekey_travel_mode_pending_profile";
static NSString *const kPendingDeadlineKey = @"onekey_travel_mode_pending_deadline";
static NSString *const kMainAckKey = @"onekey_travel_mode_main_ack_epoch";
static NSString *const kBackgroundAckKey = @"onekey_travel_mode_background_ack_epoch";
static NSString *const kCompletedEpochKey = @"onekey_travel_mode_completed_epoch";
static NSString *const kSyntheticControlKey = @"travel_mode_control_synthetic_bytes";

@interface FakeUserDefaults : NSUserDefaults
@property(nonatomic, strong) NSMutableDictionary<NSString *, id> *memoryStore;
@property(nonatomic, strong) NSMutableDictionary<NSString *, id> *diskStore;
@property(nonatomic, assign) NSInteger failNextSynchronizeCount;
@property(nonatomic, assign) NSInteger synchronizeCount;
@end

@implementation FakeUserDefaults

- (instancetype)init
{
  self = [super init];
  if (self) {
    _memoryStore = [NSMutableDictionary dictionary];
    _diskStore = [NSMutableDictionary dictionary];
  }
  return self;
}

- (id)objectForKey:(NSString *)defaultName
{
  return self.memoryStore[defaultName];
}

- (NSString *)stringForKey:(NSString *)defaultName
{
  id value = self.memoryStore[defaultName];
  return [value isKindOfClass:[NSString class]] ? value : nil;
}

- (void)setObject:(id)value forKey:(NSString *)defaultName
{
  if (value == nil) {
    [self.memoryStore removeObjectForKey:defaultName];
  } else {
    self.memoryStore[defaultName] = value;
  }
}

- (void)removeObjectForKey:(NSString *)defaultName
{
  [self.memoryStore removeObjectForKey:defaultName];
}

- (BOOL)synchronize
{
  self.synchronizeCount += 1;
  if (self.failNextSynchronizeCount > 0) {
    self.failNextSynchronizeCount -= 1;
    // Mirrors NSUserDefaults: in-memory mutations remain applied even when
    // disk persistence fails.
    return NO;
  }
  self.diskStore = [self.memoryStore mutableCopy];
  return YES;
}

- (void)seedPendingKeysWithEpoch:(unsigned long long)epoch
                  completedEpoch:(unsigned long long)completedEpoch
                         profile:(NSString *)profile
                    controlBytes:(NSData *)controlBytes
{
  [self.memoryStore removeAllObjects];
  self.memoryStore[kEpochKey] = @(epoch);
  self.memoryStore[kCompletedEpochKey] = @(completedEpoch);
  self.memoryStore[kPendingEpochKey] = @(epoch);
  self.memoryStore[kPendingProfileKey] = profile;
  self.memoryStore[kPendingDeadlineKey] = @(123456789.0);
  self.memoryStore[kMainAckKey] = @(epoch);
  self.memoryStore[kBackgroundAckKey] = @(epoch);
  if (controlBytes != nil) {
    self.memoryStore[kSyntheticControlKey] = controlBytes;
  }
  self.diskStore = [self.memoryStore mutableCopy];
  self.synchronizeCount = 0;
  self.failNextSynchronizeCount = 0;
}

@end

static FakeUserDefaults *gCurrentFakeDefaults = nil;

@interface NSUserDefaults (OneKeyTravelModeTestSwizzle)
+ (NSUserDefaults *)onekey_testStandardUserDefaults;
@end

@implementation NSUserDefaults (OneKeyTravelModeTestSwizzle)
+ (NSUserDefaults *)onekey_testStandardUserDefaults
{
  return gCurrentFakeDefaults ?: [self onekey_testStandardUserDefaults];
}
@end

static int gCheckCount = 0;

static void check(BOOL condition, NSString *message)
{
  gCheckCount += 1;
  if (!condition) {
    fprintf(stderr, "FAIL: %s\n", message.UTF8String);
    exit(1);
  }
}

static void assertPendingKeysAbsent(NSDictionary<NSString *, id> *store, NSString *context)
{
  check(store[kPendingEpochKey] == nil, [NSString stringWithFormat:@"%@: pending_epoch absent", context]);
  check(store[kPendingProfileKey] == nil, [NSString stringWithFormat:@"%@: pending_profile absent", context]);
  check(store[kPendingDeadlineKey] == nil, [NSString stringWithFormat:@"%@: pending_deadline absent", context]);
  check(store[kMainAckKey] == nil, [NSString stringWithFormat:@"%@: main_ack absent", context]);
  check(store[kBackgroundAckKey] == nil, [NSString stringWithFormat:@"%@: bg_ack absent", context]);
}

static void assertPendingKeysPresent(NSDictionary<NSString *, id> *store, NSString *context)
{
  check(store[kPendingEpochKey] != nil, [NSString stringWithFormat:@"%@: pending_epoch present", context]);
  check(store[kPendingProfileKey] != nil, [NSString stringWithFormat:@"%@: pending_profile present", context]);
  check(store[kPendingDeadlineKey] != nil, [NSString stringWithFormat:@"%@: pending_deadline present", context]);
  check(store[kMainAckKey] != nil, [NSString stringWithFormat:@"%@: main_ack present", context]);
  check(store[kBackgroundAckKey] != nil, [NSString stringWithFormat:@"%@: bg_ack present", context]);
}

int main(void)
{
  @autoreleasepool {
    Method originalMethod = class_getClassMethod(
        [NSUserDefaults class], @selector(standardUserDefaults));
    Method swizzledMethod = class_getClassMethod(
        [NSUserDefaults class], @selector(onekey_testStandardUserDefaults));
    method_exchangeImplementations(originalMethod, swizzledMethod);

    OneKeyTravelModeLaunchEpoch *module = [[OneKeyTravelModeLaunchEpoch alloc] init];

    // 1. Single synchronize failure retains dirty flag so retry persists and reports didChange=YES.
    {
      FakeUserDefaults *defaults = [[FakeUserDefaults alloc] init];
      gCurrentFakeDefaults = defaults;
      NSData *controlBytes = [@"{\"enabled\":true,\"profile\":\"travel-mode\"}" dataUsingEncoding:NSUTF8StringEncoding];
      [defaults seedPendingKeysWithEpoch:21 completedEpoch:20 profile:@"travel-mode" controlBytes:controlBytes];
      defaults.failNextSynchronizeCount = 1;

      __block id resolvedValue = nil;
      __block NSString *rejectedCode = nil;
      [module clearPendingForRecoveryWithResolver:^(id result) {
        resolvedValue = result;
      } rejecter:^(NSString *code, NSString *message, NSError *error) {
        (void)message;
        (void)error;
        rejectedCode = code;
      }];

      check(resolvedValue == nil, @"case1 attempt1 did not resolve");
      check([rejectedCode isEqualToString:@"TRAVEL_MODE_RECOVERY_FAILED"], @"case1 attempt1 rejected");
      check(defaults.synchronizeCount == 1, @"case1 attempt1 called synchronize");
      assertPendingKeysAbsent(defaults.memoryStore, @"case1 attempt1 memory");
      assertPendingKeysPresent(defaults.diskStore, @"case1 attempt1 disk");
      check([defaults.memoryStore[kEpochKey] isEqual:@(21)], @"case1 attempt1 epoch preserved");
      check([defaults.memoryStore[kCompletedEpochKey] isEqual:@(20)], @"case1 attempt1 completedEpoch preserved");
      check([defaults.memoryStore[kSyntheticControlKey] isEqual:controlBytes], @"case1 attempt1 control bytes preserved");

      // Retry must still synchronize and report didChange=YES despite empty in-memory pending keys.
      resolvedValue = nil;
      rejectedCode = nil;
      [module clearPendingForRecoveryWithResolver:^(id result) {
        resolvedValue = result;
      } rejecter:^(NSString *code, NSString *message, NSError *error) {
        (void)message;
        (void)error;
        rejectedCode = code;
      }];

      check(rejectedCode == nil, @"case1 retry did not reject");
      check([resolvedValue isEqual:@(YES)], @"case1 retry resolved didChange=YES");
      check(defaults.synchronizeCount == 2, @"case1 retry called synchronize");
      assertPendingKeysAbsent(defaults.memoryStore, @"case1 retry memory");
      assertPendingKeysAbsent(defaults.diskStore, @"case1 retry disk");
      check([defaults.diskStore[kEpochKey] isEqual:@(21)], @"case1 retry disk epoch preserved");
      check([defaults.diskStore[kCompletedEpochKey] isEqual:@(20)], @"case1 retry disk completedEpoch preserved");
      check([defaults.diskStore[kSyntheticControlKey] isEqual:controlBytes], @"case1 retry disk control bytes preserved");

      // Subsequent call after successful persistence is a no-op with didChange=NO and no extra synchronize.
      resolvedValue = nil;
      rejectedCode = nil;
      [module clearPendingForRecoveryWithResolver:^(id result) {
        resolvedValue = result;
      } rejecter:^(NSString *code, NSString *message, NSError *error) {
        (void)message;
        (void)error;
        rejectedCode = code;
      }];

      check(rejectedCode == nil, @"case1 noop did not reject");
      check([resolvedValue isEqual:@(NO)], @"case1 noop resolved didChange=NO");
      check(defaults.synchronizeCount == 2, @"case1 noop skipped synchronize");
    }

    // 2. Repeated synchronize failures keep dirty flag set and preserve malformed control bytes.
    {
      FakeUserDefaults *defaults = [[FakeUserDefaults alloc] init];
      gCurrentFakeDefaults = defaults;
      const uint8_t rawBytes[] = {0xFF, 0x00, 0xFE, 0x7B, 0x22, 0x01};
      NSData *malformedControlBytes = [NSData dataWithBytes:rawBytes length:sizeof(rawBytes)];
      [defaults seedPendingKeysWithEpoch:25 completedEpoch:24 profile:@"travel-mode" controlBytes:malformedControlBytes];
      defaults.failNextSynchronizeCount = 2;

      for (NSInteger attempt = 1; attempt <= 2; attempt++) {
        __block id resolvedValue = nil;
        __block NSString *rejectedCode = nil;
        [module clearPendingForRecoveryWithResolver:^(id result) {
          resolvedValue = result;
        } rejecter:^(NSString *code, NSString *message, NSError *error) {
          (void)message;
          (void)error;
          rejectedCode = code;
        }];
        check(resolvedValue == nil, @"case2 failed attempt did not resolve");
        check([rejectedCode isEqualToString:@"TRAVEL_MODE_RECOVERY_FAILED"], @"case2 failed attempt rejected");
        check(defaults.synchronizeCount == attempt, @"case2 synchronize count incremented");
        assertPendingKeysAbsent(defaults.memoryStore, @"case2 failed attempt memory");
        assertPendingKeysPresent(defaults.diskStore, @"case2 failed attempt disk");
      }

      __block id resolvedValue = nil;
      __block NSString *rejectedCode = nil;
      [module forceDisableForRecoveryWithResolver:^(id result) {
        resolvedValue = result;
      } rejecter:^(NSString *code, NSString *message, NSError *error) {
        (void)message;
        (void)error;
        rejectedCode = code;
      }];

      check(rejectedCode == nil, @"case2 retry via alias did not reject");
      check([resolvedValue isEqual:@(YES)], @"case2 retry via alias resolved didChange=YES");
      check(defaults.synchronizeCount == 3, @"case2 retry called synchronize");
      assertPendingKeysAbsent(defaults.diskStore, @"case2 retry disk");
      check([defaults.diskStore[kSyntheticControlKey] isEqual:malformedControlBytes], @"case2 malformed control bytes preserved");

      // Clean no-op after recovery persisted.
      resolvedValue = nil;
      [module forceDisableForRecoveryWithResolver:^(id result) {
        resolvedValue = result;
      } rejecter:^(NSString *code, NSString *message, NSError *error) {
        (void)code;
        (void)message;
        (void)error;
        check(NO, @"case2 noop should not reject");
      }];
      check([resolvedValue isEqual:@(NO)], @"case2 noop resolved didChange=NO");
      check(defaults.synchronizeCount == 3, @"case2 noop skipped synchronize");
    }

    // 3. Native C entry point used by BootRecoveryCoordinator retries persistence after failure.
    {
      FakeUserDefaults *defaults = [[FakeUserDefaults alloc] init];
      gCurrentFakeDefaults = defaults;
      NSData *controlBytes = [@"{\"enabled\":true}" dataUsingEncoding:NSUTF8StringEncoding];
      [defaults seedPendingKeysWithEpoch:30 completedEpoch:29 profile:@"standard" controlBytes:controlBytes];
      defaults.failNextSynchronizeCount = 1;

      check(OneKeyClearTravelModePendingLaunchEpochForRecovery() == NO, @"case3 attempt1 returns NO");
      check(defaults.synchronizeCount == 1, @"case3 attempt1 called synchronize");
      assertPendingKeysPresent(defaults.diskStore, @"case3 attempt1 disk");

      check(OneKeyClearTravelModePendingLaunchEpochForRecovery() == YES, @"case3 retry returns YES");
      check(defaults.synchronizeCount == 2, @"case3 retry called synchronize");
      assertPendingKeysAbsent(defaults.diskStore, @"case3 retry disk");
      check([defaults.diskStore[kSyntheticControlKey] isEqual:controlBytes], @"case3 control bytes preserved");

      // Subsequent C call is a clean no-op without calling synchronize again.
      check(OneKeyClearTravelModePendingLaunchEpochForRecovery() == YES, @"case3 noop returns YES");
      check(defaults.synchronizeCount == 2, @"case3 noop skipped synchronize");
    }

    // 4. prepareRestart commit resets dirty flag cleanly.
    {
      FakeUserDefaults *defaults = [[FakeUserDefaults alloc] init];
      gCurrentFakeDefaults = defaults;
      [defaults seedPendingKeysWithEpoch:40 completedEpoch:39 profile:@"travel-mode" controlBytes:nil];
      defaults.failNextSynchronizeCount = 1;

      check(OneKeyClearTravelModePendingLaunchEpochForRecovery() == NO, @"case4 seed dirty flag");

      __block id preparedEpoch = nil;
      [module prepareRestartForProfile:@"standard" resolver:^(id result) {
        preparedEpoch = result;
      } rejecter:^(NSString *code, NSString *message, NSError *error) {
        (void)code;
        (void)message;
        (void)error;
        check(NO, @"case4 prepareRestart should succeed");
      }];
      check([preparedEpoch isEqual:@(41)], @"case4 prepareRestart advanced epoch");

      __block id resolvedValue = nil;
      [module clearPendingForRecoveryWithResolver:^(id result) {
        resolvedValue = result;
      } rejecter:^(NSString *code, NSString *message, NSError *error) {
        (void)code;
        (void)message;
        (void)error;
        check(NO, @"case4 clear after prepare should succeed");
      }];
      check([resolvedValue isEqual:@(YES)], @"case4 clear after prepare cleared new pending keys");
      assertPendingKeysAbsent(defaults.diskStore, @"case4 disk cleared");
    }

    printf("OneKeyTravelModeLaunchEpochTests: ALL %d checks passed\n", gCheckCount);
  }
  return 0;
}
