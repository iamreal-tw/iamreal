# App Store 交易的信任根

維護者合併前從 [Apple PKI](https://www.apple.com/certificateauthority/) 另下載 [Apple Root CA - G3](https://www.apple.com/certificateauthority/AppleRootCA-G3.cer)，比對 DER 和自行算出的 SHA-256。下載頁沒有列指紋，可另對照 [Apple 支援文件的 Apple Root CA - G3 列](https://support.apple.com/en-us/126047)及 [Apple 官方測試的 REAL_APPLE_ROOT_BASE64_ENCODED](https://github.com/apple/app-store-server-library-node/blob/main/tests/unit-tests/jws_verification.test.ts)。

```sh
cd worker/apple
cmp AppleRootCA-G3.cer ~/Downloads/AppleRootCA-G3.cer
shasum -a 256 AppleRootCA-G3.cer
```

預期為 `63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179`。只釘這張，換根須重審新鏈、指紋及建置檢查。
