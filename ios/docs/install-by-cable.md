## 怎麼用線裝到手機

開發用 build（Debug，識別碼 `tw.iamreal.app.dev`），不經過商店（ADR-0040）。它和從 TestFlight、App Store 裝的正式 app、測試 app 識別碼不同，三個可以同時留在手機上。需要付費的 Apple 開發者帳號，Xcode 登入過；識別碼 `tw.iamreal.app.dev` 在帳號裡註冊過、開了 NFC Tag Reading（[#161](https://github.com/iamreal-tw/iamreal/issues/161)）。

```
cd ios
(cd ../device-core && rustup target add aarch64-apple-ios)   # 第一次；在 device-core/ 裡跑，裝到 rust-toolchain.toml 的那一版
./build-core.sh device
xcrun devicectl list devices            # 找手機的識別碼
xcodebuild build -project IamrealApp.xcodeproj -scheme IamrealApp -configuration Debug \
  -destination "id=<手機的識別碼>" -derivedDataPath build \
  -allowProvisioningUpdates DEVELOPMENT_TEAM=<團隊的代號>
xcrun devicectl device install app --device <手機的識別碼> build/Build/Products/Debug-iphoneos/IamrealApp.app
```

團隊的代號不寫進專案檔，每次從命令列給（或在 Xcode 的 Signing & Capabilities 選，不要提交那個改動）。手機要先打開開發者模式。
