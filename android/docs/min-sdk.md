## minSdk：29（Android 10）

Gradle 和 NDK 都以 API 29 為目標。當初的下限是原生函式庫使用 ELF TLS 的要求。Android 自 API 29 支援這種執行緒區域變數。 [#155](https://github.com/iamreal-tw/iamreal/issues/155) · [Android changes for NDK developers](https://android.googlesource.com/platform/bionic/+/HEAD/android-changes-for-ndk-developers.md)

`targetSdk` 和 `compileSdk` 是 36。
