## minSdk：29（Android 10）

`minSdk` 是 NDK 和 Barretenberg 的 Android 函式庫要求的較高者（[#155](https://github.com/iamreal-tw/iamreal/issues/155)），不往上加：

| 來源 | 要求 | 依據 |
|---|---|---|
| NDK 29.0.14206865 | 21 | sysroot 裡最低的 API 是 21 |
| Barretenberg 6.0.0 的 Android 函式庫 | **29** | 它的執行緒區域變數用 ELF TLS（目的檔裡是 `R_AARCH64_TLSDESC_*` 的重定位，沒有 `__emutls` 的符號），連結出來的 `.so` 有 `PT_TLS` 區段。Android 從 API 29 才支援：「Android supports ELF TLS starting at API level 29」（[Android changes for NDK developers](https://android.googlesource.com/platform/bionic/+/HEAD/android-changes-for-ndk-developers.md)，「ELF TLS」，2026-11-20 讀） |

自己核對：

```
NDK=$ANDROID_HOME/ndk/29.0.14206865/toolchains/llvm/prebuilt/<darwin-x86_64 或 linux-x86_64>/bin
$NDK/llvm-readelf -r ../device-core/vendor/barretenberg/arm64-android/libbb-external.a | grep -c TLSDESC
$NDK/llvm-readelf -lW app/build/intermediates/merged_native_libs/release/mergeReleaseNativeLibs/out/lib/arm64-v8a/libiamreal_device_core_jni.so | grep TLS
```

量測時的實驗 app（#88）用 26 連結，但裡面的函式庫是同一份，要的同樣是 29；Android 9 以下沒有實際裝過。殼在 API 29 的模擬器（`arm64-v8a`）上跑過 debug 和 release 兩種建置。`x86_64` 的函式庫同樣有 `PT_TLS`，有編、有連結、有包進 debug 的安裝檔，但還沒有在 x86-64 的模擬器上載入過（這裡沒有那種電腦）。

`targetSdk` 和 `compileSdk` 是 36。
