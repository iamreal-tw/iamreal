## 工具和套件

版本都釘死，選發布滿 7 天的（`CONTRIBUTING.md`「套件」）。

| 東西 | 版本 | 發布 | 釘在哪裡 |
|---|---|---|---|
| Gradle | 9.9.1 | 2026-11-10 | `gradle/wrapper/gradle-wrapper.properties`，連發行檔的 SHA-256；`gradle-wrapper.jar` 的 SHA-256 由 `worker/test/workflows.test.ts` 核對 |
| Android Gradle Plugin | 9.5.1 | 2026-11-05 | `build.gradle.kts` |
| Kotlin（Gradle 外掛和標準函式庫） | 2.4.21 | 2026-10-08 | `build.gradle.kts` |
| Compose 的編譯器外掛（`org.jetbrains.kotlin.plugin.compose`，跟著 Kotlin 發布） | 2.4.21 | 2026-10-08 | `build.gradle.kts` |
| `androidx.compose.ui:ui`、`androidx.compose.foundation:foundation`（畫面） | 1.11.4 | 2026-07-01 | `app/build.gradle.kts` |
| `androidx.activity:activity`（讓畫面接上 Compose 的那個 `ComponentActivity`） | 1.13.0 | 2026-03-11 | `app/build.gradle.kts` |
| JUnit（只在測試） | 4.13.2 | 2021-02-13 | `app/build.gradle.kts` |
| `org.json:json`（只在測試：在 JVM 上讀 `spec/vectors/`；Android 內建同一套 JSON） | 20260814 | 2026-08-14 | `app/build.gradle.kts` |
| Zig | 0.15.1 | 2025-08-19 | `fetch-zig.sh`、`zig.sha256` |
| Android NDK | 29.0.14206865 | | `app/build.gradle.kts` |
| Android SDK：`build-tools;36.0.0`、`platforms;android-36` | | | `app/build.gradle.kts` |
| Rust、Barretenberg | 見 `device-core/README.md` | | |

Compose 用 1.11.4，不是最新的 1.13.0：1.12 起要用 Android 17 的 SDK（`compileSdk` 37）編，這裡的 `compileSdk` 是 36。沒有用 Compose 的 BOM、Material 元件、`activity-compose`：畫面只用 `foundation` 的基本元件自己畫按鈕和欄位。上面三個帶進來 60 幾個套件（`androidx.*` 的 lifecycle、savedstate、core、collection、annotation 等，`kotlinx-coroutines`、`kotlinx-serialization-core`，以及 `com.google.guava:listenablefuture`、`org.jspecify:jspecify` 兩個只有標註和介面的小套件），每一個的名稱都列在 `allowedLibraries`，版本和 SHA-256 在 `gradle/verification-metadata.xml`；`./gradlew :app:dependencies --configuration releaseRuntimeClasspath` 印得出解析到的版本。

Gradle 下載的每一個檔案（外掛、它們帶進來的套件、測試的程式庫）都照 `gradle/verification-metadata.xml` 核對 SHA-256，清單上沒有的不用。它相當於其他目錄的 lockfile。改版本之後重寫它：

```
./gradlew --write-verification-metadata sha256 clean build
```

寫出來的清單只有這台機器下載過的檔案。`aapt2` 每種作業系統一個檔，在 Mac 上重寫之後要補回 Linux 的那一筆（`aapt2-<版本>-linux.jar`，從 Google 的 Maven 下載後算 SHA-256），反過來也一樣；改動要逐行看。
