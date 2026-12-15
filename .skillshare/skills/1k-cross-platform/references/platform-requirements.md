# Platform requirements

Read the target commit. Distinguish the tools used to build it from the
minimum OS or browser that can run the artifact. For a published build,
verify its generated manifest or build settings as well.

| Question | Where to check |
| --- | --- |
| Node and Yarn | [Root manifest](../../../../package.json) fields `engines.node` and `packageManager` |
| Android minimum | Follow `minSdkVersion` in [app Gradle](../../../../apps/mobile/android/app/build.gradle) to [Gradle properties](../../../../apps/mobile/android/gradle.properties). Check variant overrides. |
| Android build tools | [Gradle wrapper](../../../../apps/mobile/android/gradle/wrapper/gradle-wrapper.properties) and [Android shell CI](../../../../.github/workflows/mobile-dev-shell-android.yml) for the JDK |
| iOS minimum | Compare [deployment target](../../../../apps/mobile/ios/Podfile.properties.json), [Podfile fallback](../../../../apps/mobile/ios/Podfile) and [Xcode target](../../../../apps/mobile/ios/OneKeyWallet.xcodeproj/project.pbxproj). |
| iOS build tools | On macOS compare Xcode and Ruby with [iOS shell CI](../../../../.github/workflows/mobile-dev-shell-ios-simulator.yml) and CocoaPods with [Podfile.lock](../../../../apps/mobile/ios/Podfile.lock). |
| Extension | Check the target manifest selected by [the manifest builder](../../../../apps/ext/src/manifest/index.js), including [Chrome MV3](../../../../apps/ext/src/manifest/chrome_v3.js) or [Firefox](../../../../apps/ext/src/manifest/firefox.js). |
| Desktop | Resolve Electron from [the desktop manifest](../../../../apps/desktop/package.json) and [lockfile](../../../../yarn.lock). Check that release's OS support alongside [packaging settings](../../../../apps/desktop/electron-builder.config.js). |
