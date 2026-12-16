## 最低的 iOS 版本：15.0；只做 iPhone

沿用 iOS 15.0。最低版本寫在 `Config/Shared.xcconfig` 的 `IPHONEOS_DEPLOYMENT_TARGET`，Xcode 用於 app；`build-core.sh` 讀同一行給 Rust 和 C/C++。

只做 iPhone：`TARGETED_DEVICE_FAMILY = 1`（沒有 iPad 的介面），也不給 Mac 和 Vision Pro 當 iPhone app 裝（`SUPPORTS_MAC_DESIGNED_FOR_IPHONE_IPAD`、`SUPPORTS_XR_DESIGNED_FOR_IPHONE_IPAD` 都是 `NO`）。iPad 仍然能用相容模式裝 iPhone 的 app；要讓 iPad 裝不了，`Config/Info.plist` 的 `UIRequiredDeviceCapabilities` 要求 `nfc`（#174），沒有 NFC 的 iPhone 也裝不了。模擬器建置支援 Apple 晶片的 Mac。
