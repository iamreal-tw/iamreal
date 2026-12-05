## 最低的 iOS 版本：15.0；只做 iPhone

最低版本取兩個要求裡較高的（[#98](https://github.com/iamreal-tw/iamreal/issues/98) 第 3 點），不往上加：

- **Barretenberg 預先編好的 iOS 函式庫：15.0。** 讀它的 `LC_BUILD_VERSION`：

  ```
  xcrun otool -l "$(../device-core/fetch-barretenberg.sh arm64-ios)/libbb-external.a" | grep -A4 LC_BUILD_VERSION | grep minos | sort -u
  ```

  2026-11-20 讀 `v6.0.0` 的 `arm64-ios` 和 `arm64-ios-sim`，每一個目的檔都是 `minos 15.0`。
- **用 NFC 讀 ISO 7816 的卡片：13.0**（[#85](https://github.com/iamreal-tw/iamreal/issues/85)）。

這個數字寫在 `Config/Shared.xcconfig` 的 `IPHONEOS_DEPLOYMENT_TARGET`，`build-core.sh` 編 Rust 時讀同一行。這台開發用的電腦上只有 iOS 18.3 和 26.0 的模擬器，15.0 的手機或模擬器上還沒有跑過。

只做 iPhone：`TARGETED_DEVICE_FAMILY = 1`（沒有 iPad 的介面），也不給 Mac 和 Vision Pro 當 iPhone app 裝（`SUPPORTS_MAC_DESIGNED_FOR_IPHONE_IPAD`、`SUPPORTS_XR_DESIGNED_FOR_IPHONE_IPAD` 都是 `NO`）。iPad 仍然能用相容模式裝 iPhone 的 app；要讓 iPad 裝不了，`Config/Info.plist` 的 `UIRequiredDeviceCapabilities` 要求 `nfc`（#174），沒有 NFC 的 iPhone 也裝不了。模擬器只支援 Apple 晶片的 Mac：Aztec 沒有給 Intel Mac 的 iOS 模擬器用的函式庫。
