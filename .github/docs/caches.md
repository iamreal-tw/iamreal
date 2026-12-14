## 快取（#203、#838、#1380）

`device-core`、`android-apk`、`android-jvm`、`ios-tests`、`ios-builds`、`ios-card-proof-build` 還原 `main` 的 Cargo 快取。每日 iOS 完整流程的建置工作還原相同的 iOS 快取。`android-apk` 和 `build-app`（`android-flow.yml`）還原相同的六份 Cargo／Gradle 依賴快取。`android-jvm` 用同鍵還原 Cargo registry、Host target、Gradle caches 和 wrapper。兩份 Android 交叉編譯 target 由 `android-apk` 和 `build-app` 使用。三個工作另讀同一份 [Gradle 建置快取](#android-的-gradle-建置快取1648)。

每份快取的還原結果、秒數和鍵列在工作的摘要。看 `hit` 或 `miss` 判斷有沒有命中，步驟清單顯示 0 秒也可能已下載。秒數從還原前量到還原後，含 runner 切換步驟的時間。`skipped` 表示沒有嘗試還原。命中後，電路、原生產物和 Gradle 編譯輸出仍須通過檢查才能用。寫入工作的還原結果也只代表讀取，寫入要看存檔步驟的紀錄。

五份 `target/` 快取只存依賴的產物與指紋。每個讀取工作都從自己的 checkout 建置 `checks` 和 `prover`。只改兩個 crate 的原始碼仍用同一個鍵，改它們的 `Cargo.toml` 則會換鍵。測試、`cargo clippy` 和 Android 的 lint 每次照跑。四個上傳 app 的工作流程（`upload-*.yml`）每次從頭編（`cache-mode: none`）。

2026-11-20（UTC）曾用同一個提交各跑一次沒有快取、有依賴快取（#203）的工作：

| 工作 | 沒有快取 | 有快取 | 量的執行 |
|---|---|---|---|
| `device-core` | 6 分 21 秒（`cargo clippy` 25 秒、`cargo test` 301 秒） | 5 分 46 秒（2 秒、275 秒） | [44802298028](https://github.com/iamreal-tw/iamreal/actions/runs/44802298028) 第 1、2 次 |
| `android` | 7 分 19 秒（`gradlew build` 361 秒） | 6 分 31 秒（299 秒，還原六份 25 秒） | [44811758760](https://github.com/iamreal-tw/iamreal/actions/runs/44811758760) 第 1、2 次 |

#838 曾把兩個 crate 的原始碼加進鍵，還原後把這些檔的修改時間調早。2026-12-11 的三個 CI 工作精確命中並還原全部五份 `target/`，執行調整時間的步驟後仍重新檢查或編譯兩個 crate。當時 Android 每次 Cargo 建置約 14–18 秒，iOS 模擬器兩次約 25 和 27 秒。[device-core](https://github.com/iamreal-tw/iamreal/actions/runs/48705434524/job/149715394511)、[Android](https://github.com/iamreal-tw/iamreal/actions/runs/48714165803/job/149744591727)、[iOS](https://github.com/iamreal-tw/iamreal/actions/runs/48714165724/job/149744551827)

要沿用兩個 crate 的產物，還得固定 `IAMREAL_NATIVE_WITNESS_DIR` 的路徑、處理重建的 `libiamreal_witness.a` 和 `libgmp.a` 比快取新的修改時間，並把 `checks` 用 `include_str!` 讀的 `spec/vectors/poseidon7*` 加進鍵和調整時間的清單。這三處都要維護，才可能省掉 Android 每次約十幾秒的 Cargo 建置。只靠修改時間也可能誤用其他提交的產物：讀取工作先 checkout、另一個工作稍後才存同鍵快取時，Cargo 可能因快取裡的 dep-info 較新而直接執行舊的測試。#1380 在寫入端清除兩個 crate 的產物與指紋，讓 Cargo 從讀取端的 checkout 建置。

**誰能寫、誰能讀：靠每個工作流程最上面的 `cache-mode`。**

| 工作流程 | `cache-mode` | 快取的 action |
|---|---|---|
| `cache.yml`（推到 `main`） | `write`：能還原、能存 | `actions/cache`、`actions/cache/restore`、`actions/cache/save` |
| `checks.yml`（PR 和合併佇列）、`checks-ios.yml`（PR 和 `main`）、`android-flow.yml`（PR 和 `main`）、`checks-browser.yml`（PR、`main` 和手動）、`ios-card-proof-nightly.yml`（每日和手動） | `read`：能還原、不能存 | `actions/cache/restore` |
| `deploy-test.yml`、`deploy-studio-test.yml`、`checks-circuits.yml`、`upload-android.yml`、`upload-android-test.yml`、`upload-ios.yml`、`upload-ios-test.yml`、`pr-description.yml`、`rerun-ios.yml`、`reverify.yml`、`watch-test.yml` | `none`：都不能 | 沒有 |

- **界線是 `cache-mode`，不是用哪個 action。** `read`「allows cache restores but prevents cache saves」，`none`「prevents all cache access」（[2026-09-10 的 changelog](https://github.blog/changelog/2026-09-10-control-github-actions-cache-access-with-cache-mode)）；「Access is enforced with scoped cache tokens, so a job cannot restore or save caches beyond the mode it is granted」（[workflow syntax 的 `cache-mode`](https://docs.github.com/actions/reference/workflows-and-actions/workflow-syntax#cache-mode)，2026-11-21 讀）。`checks.yml` 的 `run` 步驟跑的是 PR 的程式；工作裡的程式可以不經過任何 action，拿工作自己的權杖直接對快取服務存東西（[Cacheract](https://adnanthekhan.com/2024/12/21/cacheract-the-monster-in-your-build-cache/)）。所以只用沒有存檔步驟的 `actions/cache/restore` 擋不住它，擋住它的是權杖本身不能存。
- **每個檔都寫明，不靠預設。** 沒寫的時候「a `read` or `write` default is used based on the trigger type」（同一頁）。工作層級不准設：「Job-level settings override workflow-level settings」（changelog）。新的工作流程要寫 `none`。
- **action 跟著 `cache-mode` 走，是讓檔案看得出它在做什麼。** `checks.yml`、`checks-ios.yml`、`android-flow.yml`、`checks-browser.yml`、`ios-card-proof-nightly.yml` 只用 `actions/cache/restore`（「It works similarly to the `cache` action except that it doesn't have a post step to save the cache」，[restore 的 README](https://github.com/actions/cache/blob/v6.1.0/restore/README.md)），`none` 的檔不用任何快取的 action。不被允許的快取步驟不會失敗（「the cache step logs an informational message and continues」，workflow syntax 那一頁），寫錯了不會有人發現，所以由 `worker/test/workflows.ts` 擋。
- **`cache-mode` 底下還有 GitHub 替快取劃的範圍**（[Dependency caching 的 Restrictions for accessing a cache](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching#restrictions-for-accessing-a-cache)，2026-11-21 讀）。一次執行讀得到的只有自己分支和預設分支的快取：「Workflow runs can restore caches created in either the current branch or the default branch (usually `main`)」；PR 的執行「can also restore caches created in the base branch」。PR 的執行存的快取，別的執行讀不到：它「can only be restored by re-runs of the pull request. It cannot be restored by the base branch or other pull requests targeting that base branch」。那一頁沒有提合併佇列；佇列的執行跑在這個程式庫的暫時分支上，它存不了快取靠的是 `cache-mode: read`，不是這一條。
- `cache.yml` 只接受推到 `main` 的事件，不引用任何 secret，`GITHUB_TOKEN` 只能讀（`contents: read`）：存快取的那一步手上只有寫快取的權杖（`cache-mode: write`），沒有 secret，也沒有能改程式庫的權杖。
- `deploy-test.yml` 是 `cache-mode: none`，部署的那一包和快取無關。這是它為了快取唯一多的一行，作用是拿掉它碰快取的能力。
- 快取裡只有公開的東西（crates.io 的套件、Google 和 Maven Central 的程式庫、Gradle 的發行檔，和編出來的檔）。GitHub 的文件提醒快取誰都讀得到：「Anyone who can open a pull request against your repository can read the contents of caches in the base branch」（Dependency caching 那一頁），所以不能存簽章、部署等用途的秘密金鑰。電路產物的 PK、VK 是公開參數。

**還剩的風險**（ADR-0029）：一段進了 `main` 的惡意程式，可以在 `cache.yml` 裡把東西留在快取，影響之後的檢查。它既然在 `main`，本來就跑在之後的每一次檢查裡；部署碰不到快取，部署的權杖不受影響。`worker/test/workflows.ts` 看不到 `cache.yml` 的指令在快取裡留下什麼。

**存什麼、鍵是什麼。** 每個快取一個路徑（`worker/test/workflows.ts` 的 YAML 讀法不讀多行的值，所以一個步驟一個路徑；分開存，`gh cache list` 也看得到每一份多大）。Cargo 和 Gradle 的依賴快取如下：

| 工作 | 快取的名稱 | 路徑 | 內容 |
|---|---|---|---|
| `device-core` | `device-core-cargo-registry` | `~/.cargo/registry` | `Cargo.lock` 列的套件，下載和解開之後的樣子 |
| | `device-core-target` | `device-core/target` | Clippy、測試和函式庫建置使用的編譯依賴 |
| Android 建置與測試 | `android-cargo-registry` | `~/.cargo/registry` | 同上，Android 的建置用到的那些 |
| | `android-target-host` | `device-core/target/release` | JVM 測試用的編譯依賴，和兩個 Android 目標的依賴建置腳本與程序巨集 |
| | `android-target-aarch64-linux-android` | `device-core/target/aarch64-linux-android` | 手機目標的編譯依賴 |
| | `android-target-x86_64-linux-android` | `device-core/target/x86_64-linux-android` | 模擬器目標的編譯依賴 |
| | `android-gradle-caches` | `~/.gradle/caches` | Gradle 下載的外掛和程式庫，和它從中做出來的東西（轉換過的程式庫、編好的建置腳本） |
| | `android-gradle-wrapper` | `~/.gradle/wrapper` | wrapper 下載的 Gradle 9.9.1 |
| `ios-tests`、`ios-builds`、`ios-card-proof-build`（含每日完整流程） | `ios-cargo-registry` | `~/.cargo/registry` | 同上，iOS 的建置用到的那些 |
| | `ios-target` | `device-core/target` | 模擬器、模擬器測試（`target/test-issuers`）和 iPhone 的編譯依賴，含在 Mac 上執行的依賴建置腳本與程序巨集 |

`~/.gradle` 只存 `caches` 和 `wrapper`，不存整個目錄：裡面還有 init script（`init.d/`，每次建置都會先跑）和 `gradle.properties`，Gradle 的文件提醒「A shared cache directory that carries init scripts across jobs is a persistence vector」（[Securing the Build Tool](https://docs.gradle.org/current/userguide/securing_build_tool.html#sec:init_scripts)，2026-11-21 讀）。`android` 的兩個工作都用 `--no-daemon`，存快取的時候沒有 Gradle 還在跑、拿著鎖；`actions/cache` 的範例提醒「Ensure no Gradle daemons are running anymore when your workflow completes. Creating the cache package might fail due to locks being held by Gradle」（[examples.md 的 Java - Gradle](https://github.com/actions/cache/blob/v6.1.0/examples.md#java---gradle)，2026-11-21 讀）。`cache-android` 在 Gradle 建置完成後、清理 Rust 的 `target/` 之前，刪掉 `~/.gradle/caches` 裡的 `*.lock` 和 `gc.properties`：Gradle 講複製它的依賴快取時寫「Do not copy the `*.lock` or `gc.properties` files if they exist.」（[Dependency caching 的 Copying and reusing the cache](https://docs.gradle.org/current/userguide/dependency_caching.html#sec:cache-copy)，2026-11-21 讀）。

**還原的 Cargo、Gradle 產物哪些會再核對。**

- cargo 在下載套件時照 `Cargo.lock` 裡的 checksum 核對；已經在 registry 裡的套件（還原回來的就是）不會再對，`target/` 裡編好的檔也沒有雜湊可對。
- Gradle 的程式庫會再核對：`verification-metadata.xml` 在的時候，「Gradle automatically verifies all dependencies during every build」，核對不過時文件寫的情況之一是「Dependency tampered in local cache - Delete the file from cache and Gradle will re-download」（[Securing Dependencies 的 Enabling Dependency Verification](https://docs.gradle.org/current/userguide/securing_dependencies.html#sub:enabling-verification)，2026-11-21 讀）。文件沒有說它每次重算檔案的雜湊，還是用記下來的；Gradle 9.9.1 的原始碼是重算：核對時用的 `ChecksumService`（[ChecksumAndSignatureVerificationOverride.java](https://github.com/gradle/gradle/blob/v9.9.1/platforms/software/dependency-management/src/main/java/org/gradle/api/internal/artifacts/ivyservice/ivyresolve/verification/ChecksumAndSignatureVerificationOverride.java)）把算過的雜湊記在一個 `CrossBuildFileHashCache`（[DefaultChecksumService.java](https://github.com/gradle/gradle/blob/v9.9.1/platforms/core-execution/hashing-services/src/main/java/org/gradle/internal/hash/DefaultChecksumService.java)），它放在建置自己的快取目錄（[CoreBuildSessionServices.java](https://github.com/gradle/gradle/blob/v9.9.1/subprojects/core/src/main/java/org/gradle/internal/service/scopes/CoreBuildSessionServices.java)），沒有另外指定時是建置根目錄底下的 `.gradle`（[BuildScopeCacheDir.java](https://github.com/gradle/gradle/blob/v9.9.1/subprojects/core/src/main/java/org/gradle/cache/internal/BuildScopeCacheDir.java)），這裡就是 `android/.gradle/`，不在快取裡，剛 checkout 時也沒有。所以從還原回來的快取拿的每個程式庫，都重算一次 SHA-256 再對（2026-11-21 讀的原始碼，`v9.9.1` 這個標籤，和 `gradle-wrapper.properties` 的版本相同）。Gradle 從程式庫做出來的東西（轉換過的程式庫、編好的建置腳本）不再核對。
- wrapper 只在下載 Gradle 時核對 `distributionSha256Sum`：「If the computed sum matches `distributionSha256Sum`, the Wrapper unpacks the distribution and writes an `.ok` marker file next to it. Subsequent invocations skip verification.」（[Securing the Build Tool 的 distribution checksum](https://docs.gradle.org/current/userguide/securing_build_tool.html#sec:distribution_checksum)，同一天讀）。還原回來的 Gradle 不會再對。

所以有快取的那一次檢查，信任的是 `main` 上那一次 `cache.yml` 留下的內容，就是上面那條還剩的風險。沒有快取的那一次，套件、程式庫和 Gradle 都是當場下載、核對的。

鍵是快取名稱、runner 的作業系統和架構，加上一組檔的雜湊。`device-core` 和 Android 的 host 使用 runner 的原生目標。Android 的兩個交叉編譯目標各有一個鍵，iOS 的鍵共用給模擬器和 iPhone，目標由 `ios/build-core.sh` 和 `cache.yml` 決定。

三個建置快取工作的鍵都納入 `.github/workflows/cache.yml`（建置指令和參數）、`device-core/Cargo.lock`（解析後的依賴）、三個 `Cargo.toml`（release profile、套件和 features）、`device-core/rust-toolchain.toml`（Rust 版本），以及各自重建 circom 電路時使用的輸入。程式庫目前沒有 `.cargo` 設定檔。`ios` 的快取也納入 `ios/build-core.sh`（Cargo 目標和 features）和 `ios/Config/Shared.xcconfig`（最低 iOS 版本），Xcode 版本寫在 `cache.yml` 裡。`android` 的快取也納入 `android/` 的：

- `build-native.sh`：cargo 的指令和參數，交給 cc-rs 的 NDK 編譯器
- `settings.gradle.kts`、`build.gradle.kts`、`app/build.gradle.kts`、`gradle.properties`：外掛、程式庫、SDK、NDK 的版本和 `minSdk`（NDK 編譯器的 API level）
- `gradle/verification-metadata.xml`：Gradle 下載的每個檔的 SHA-256，換了任何一個版本，這個檔就變
- `gradle/wrapper/gradle-wrapper.properties`：哪一版 Gradle

`fetch-zig.sh` 和 `zig.sha256` 只決定最後連結的工具，輸出留在 Gradle 的建置目錄。Android 的六份 Cargo／Gradle 依賴快取雜湊同一組檔，所以改 Rust 依賴或改 Gradle 建置設定都會換六個鍵。`checks.yml`、`checks-ios.yml`、`android-flow.yml` 和 `ios-card-proof-nightly.yml` 的還原鍵各自與 `cache.yml` 的儲存鍵逐字相同。`worker/test/workflows.test.ts` 核對鍵中的路徑都存在，也確認五份 `target/` 的鍵涵蓋目標、工具鏈、依賴、features 和 profile。

- **精確比對。** 鍵要完全相同才還原。換了依賴或工具鏈的 PR 會從頭編，合併後 `cache.yml` 才存新的鍵。`worker/test/workflows.ts` 會擋下 `restore-keys`。
- **同一個鍵只存一次。** `cache.yml` 在命中時還原快取，照常執行建置。同一鍵的快取保留第一次存下的內容。三個寫入工作都在建置後執行 `cargo clean --locked --release -p iamreal-device-checks -p iamreal-device-core -p spartan2`，按快取涵蓋的目標清除 workspace 的函式庫、測試執行檔、建置腳本產物和指紋。iOS 另外清獨立的 `target/test-issuers`。因此兩個 workspace crate 和庫內的 Spartan2 都由 Cargo 從讀取端的 checkout 建置。[GitHub 的快取命中與未命中規則](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching#cache-hits-and-misses)
- **填快取的建置。** `cache-device-core` 和 `device-core` 使用相同的 circom 重建指令和 `IAMREAL_NATIVE_WITNESS_DIR`。寫入端用 `cargo test --no-run` 編測試，再用 `cargo build --lib` 編出 `c_link` 要連結的函式庫，填齊兩種建置需要的依賴。`cache-android` 用同樣的 SDK 和 JDK 17 跑完整的 `./gradlew --no-daemon build`，填入兩個 Android ABI、Host、JVM 測試及 lint 的依賴。檢查端拆到兩台 runner，由 `android-apk` 加跑 release 和 trial 的完整 lint，`android-jvm` 跑 JVM 測試。寫入端和兩個檢查工作都經過同一支重試腳本。`cache-ios` 在同一種 runner 上用同版 Xcode 編給模擬器和 iPhone 的 Rust 函式庫，填入它們用的依賴。改動建置指令時同步核對寫入與還原兩端。[Gradle 拿不到外掛或程式庫時重跑](gradle-retry.md)
- **沒有快取就重新下載和建置**：第一次、換了鍵、被刪掉的時候。`actions/cache/restore` 的 `fail-on-cache-miss` 預設是 `false`，這裡不設。Gradle 解析外掛或程式庫失敗時會重試，並留下失敗模組的下載診斷，見[Gradle 的來源與重試診斷](gradle-retry.md)。快取 7 天沒人讀會被刪（「GitHub will remove any cache entries that have not been accessed in over 7 days」），整個程式庫超過 10 GB 時從最久沒用的開始刪（[Usage limits and eviction policy](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching#usage-limits-and-eviction-policy)）；被刪之後要等該分支下一次推送才會再存。

**大小。** 2026-12-11 的三個工作從 log 的 `Cache Size` 量到這組壓縮大小，封存時仍含 workspace 產物。五份 `target/` 合計 852,637,550 bytes（約 0.85 GB），十份合計約 1.61 GB。[device-core](https://github.com/iamreal-tw/iamreal/actions/runs/48705434524/job/149715394511)、[Android](https://github.com/iamreal-tw/iamreal/actions/runs/48714165803/job/149744591727)、[iOS](https://github.com/iamreal-tw/iamreal/actions/runs/48714165724/job/149744551827)

| 快取 | MiB |
|---|---|
| `ios-target` | 339 |
| `android-gradle-caches` | 418 |
| `device-core-target` | 162 |
| `android-target-aarch64-linux-android` | 108 |
| `android-target-x86_64-linux-android` | 102 |
| `android-target-host` | 101 |
| `android-gradle-wrapper` | 128 |
| `device-core-cargo-registry` | 63 |
| `android-cargo-registry` | 59 |
| `ios-cargo-registry` | 58 |

上表十份依賴快取的鍵裡的檔改了，`cache.yml` 就多存一組快取。舊的那一組不會馬上刪除，要等 7 天沒人讀或被擠掉：

- 兩個 crate 只有原始碼變動時，下次建置沿用同一組鍵，省下重存五份 `target/` 快取。
- 改 `Cargo.lock`、三個 `Cargo.toml` 或 `cache.yml` 會換十份鍵。只改 Android 的 Gradle 設定會換 Android 的六份。

2026-12-02 整個程式庫的快取已經用到 10 GB，裡面大半是 `android` 的舊鍵存下的快取。到上限時 GitHub 從最久沒用的開始刪；PR 和合併佇列讀的是最新的 `main` 的那一組，所以先被刪的是沒人讀的舊鍵。重新量：

```sh
gh cache list --repo iamreal-tw/iamreal --ref refs/heads/main --limit 100 --sort size_in_bytes \
  --json key,sizeInBytes --jq '.[] | "\(.sizeInBytes / 1048576 | floor) MB  \(.key)"'
```

整個程式庫用了多少：`gh api repos/iamreal-tw/iamreal/actions/cache/usage`。

兩個 Android 目標每次 `gradlew build` 都會用到，除錯版也會編兩個目標。被擠掉的快取會讓下一次檢查從頭建置。

`worker/test/workflows.ts` 擋下的改動：任何一個檔的 `cache-mode` 和上表不同或沒寫，新的工作流程不是 `none`，工作層級設了 `cache-mode` 或任何工作流程設了 `restore-keys`；`read` 的工作用會存快取的 `actions/cache` 或 `actions/cache/save`；`deploy-test.yml`、`deploy-studio-test.yml`、`checks-circuits.yml`、四個上傳 app 的工作流程或新的工作流程用任何一種快取的 action（測試對每一個 `upload-*.yml` 各試一次，之後新增的也算）；`cache.yml` 由推到 `main` 以外的事件觸發、引用 secret、權限不是恰好 `contents: read`；工作還原的快取，鍵裡有不在那個工作的路徑清單裡的檔。`worker/test/workflows.test.ts` 核對每個工作還原的 `target/` 路徑和對應的儲存鍵，以及每個寫入工作最後的清理指令。建置步驟的其他內容由改的人和審查的人逐行看。

怎麼部署、上傳那一步還信任什麼：[從 GitHub Actions 部署](../../worker/docs/deploy-test.md#從-github-actions-部署)。

## Android 的 Gradle 建置快取（#1648）

`checks.yml` 的 `android-apk` 和 `android-jvm`、`android-flow.yml` 的 `build-app` 只讀，`cache.yml` 的 `cache-android` 在推到 `main` 時讀，未命中才填。這四處才傳 `--build-cache --init-script ci-cache.init.gradle`。[初始化腳本](../../android/ci-cache.init.gradle)把 [Gradle 的本機建置快取](https://docs.gradle.org/current/userguide/build_cache.html#sec:build_cache_configure_local) 放在 `$RUNNER_TEMP/gradle-build`，和上面的依賴、wrapper 分開。Gradle 預設會寫入本機建置快取，這裡只在寫入工作查無精確鍵時開啟 `push`。其他情況只在驗證和安裝成功後才開啟讀取。兩個 Android 上傳工作流程都不載入這支腳本，維持冷建。

**哪些輸出能沿用。** 在 Gradle 和外掛本來就允許快取的任務中，只沿用 Kotlin 編譯（含測試程式）、DEX 建置與合併、R8 的輸出。Gradle 還能沿用外掛標了 [`@CacheableTransform`](https://docs.gradle.org/current/kotlin-dsl/gradle/org.gradle.api.artifacts.transform/-cacheable-transform/index.html) 的相依庫轉換。原生建置、電路檔案核對、APK 打包和成品檢查照舊。測試、lint 和檢查另用 [`upToDateWhen`](https://docs.gradle.org/current/kotlin-dsl/gradle/org.gradle.api.tasks/-task-outputs/up-to-date-when.html) 要求重跑。熱建要在 log 看見編譯的 `FROM-CACHE`，也要看見三個 `test*UnitTest`、各版 `checkApk*` 和 lint 的執行。

[Gradle 的 Android 指南](https://docs.gradle.org/current/userguide/caching_android_projects.html) 有些說明用的是早期外掛。換版時查實際任務。2026-12-14 核對 [AGP 9.5.1](https://developer.android.com/build/releases/gradle-plugin) 的 `gradle-9.5.1.jar`，SHA-256 符合 `verification-metadata.xml`。`AndroidUnitTest`、`AndroidLintAnalysisTask`、`DexArchiveBuilderTask`、`DexMergingTask`、`R8Task` 標了 `@CacheableTask`，所以測試和 lint 分析都要排除。`AndroidLintTask`、`MergeNativeLibsTask` 和 `PackageApplication` 標了 `@DisableCachingByDefault`。

**兩層鍵。** [外層的鍵](../../android/gradle-cache.py) 含格式版號、runner 的系統和架構。SHA-256 涵蓋 JDK 17 的 `release`、SDK 平台、build-tools、NDK 的 `source.properties`，以及 Git 索引裡的路徑、模式和內容雜湊。包括 app、Gradle wrapper、外掛與依賴設定、打包的設計檔、寫入端的 `cache.yml`、共用建置腳本、JNI、Rust 核心、GMP 與 witness 的來源和校驗值、電路的 `artifacts.sha256` 和 `witness-cpp.sha256`。不把各工作還原的 `target/` 算進去。列出的路徑若有一項沒對到受版控的檔，就不還原也不存。外層鍵涵蓋原生函式庫的建置輸入。JNI 函式庫由當次 checkout 編譯和連結，Kotlin、DEX 和 R8 都不以編好的 JNI 函式庫為輸入，這份快取也不含它。內層仍由 [Gradle 對每個任務算鍵](https://docs.gradle.org/current/userguide/build_cache.html#sec:task_output_caching)，輸入不同的任務照常執行。

**命中後仍可能冷建。** 摘要的 `gradle-build` 和秒數來自 [Actions 還原](https://github.com/actions/cache/blob/v6.1.0/restore/README.md)，只表示外層精確命中與否。兩分鐘內沒還原完、沒命中、還原失敗或 checkout 受版控檔改變時，都不安裝。寫入端只在建置成功後封存 Gradle 的資料項目和一份列出外鍵及各檔 SHA-256 的清單，排除鎖和 `gc.properties`。還原到獨立目錄後，逐一核對檔名、一般檔案類型、完整清單和雜湊，再把整份目錄移到 Gradle 使用的位置。驗不過就停用這份建置快取。清單防止封存缺損，仍信任產生它的主線工作。若命中壞項，須刪掉該鍵或升格式版號才會再存。Gradle 的編譯、測試或檢查失敗，工作仍失敗。

**三輪對照。** [2026-12-14 的配對實驗](https://github.com/iamreal-tw/iamreal/actions/runs/49209924602)在同一提交、每組同一台 runner 比較主線原命令與唯讀命中。先在本機填快取，這段不計時。兩次量測前都還原相同的依賴和原生輸入，清掉專案輸出。每輪四個 APK 共 505 個解壓項目的檔名和 SHA-256、484 個 JVM 測試的名稱和結果逐項相同。每輪 APK 有 14 個任務命中，JVM 有 6 個。兩個 Gradle 步驟的中位數分別從 418 秒降到 233 秒、377 秒降到 336 秒。兩邊平行執行，逐輪取較慢的步驟，中位數只從 418 秒降至 336 秒。未含新封存的下載與驗證。完整方法和限制見 [#1649](https://github.com/iamreal-tw/iamreal/pull/1649)。

**空間。** 配對實驗用 tar 和 zstd 量資料項目，APK 和 JVM 的中位數各約 30.7 和 5.7 MiB。主線建置兩者共用一份，內容有重疊。2026-12-14 查 `gh api repos/iamreal-tw/iamreal/actions/cache/storage-limit` 和 `.../cache/usage`，上限 10 GB，已用 10,706,057,425 bytes。新鍵可能擠掉久未使用的項目。更新 `cache.yml` 還會讓上表十份依賴快取換鍵。合併後用 `gh cache list --ref refs/heads/main --key android-gradle-build- --json key,sizeInBytes,lastAccessedAt` 查真正存下的大小，另查同期間舊鍵的逐出情形。比較命中率時分開算摘要的精確命中、安裝成功，以及編譯任務的 `FROM-CACHE`。[GitHub 的逐出規則](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching#usage-limits-and-eviction-policy)

## 電路產物（#1379）

`cache.yml` 的 `cache-circuit-artifacts` 在 Ubuntu 24.04 x64 查找三份精確鍵並核對命中的檔案。有任一組未命中或無法使用時，完整重建一次，再存尚無精確快取的組別。PK 和 VK 各含兩代電路的金鑰。Witness 含兩代生成的 C++ 來源、見證資料、WASM 和 JS 見證計算器。三份各自保留 `2048/` 和 `4096/` 下的相對路徑。

| 工作 | 還原組別 |
|---|---|
| `checks.yml` 的 `android-apk` 和 `android-jvm`、`cache.yml` 的 `cache-android` | PK、Witness |
| `checks-browser.yml` 的 `browser-tests`（只限過卡分片） | PK、VK、Witness |
| `checks.yml` 的 `device-core` 和 `go-container`、`android-flow.yml` 的 `build-app`、`cache.yml` 的 `cache-device-core` | PK、VK、Witness |
| `checks-ios.yml` 的 `ios-circuits`（Linux） | PK、Witness |
| `checks.yml` 的 `go-tests`、`checks-ios.yml` 的 `ios-card-proof-verify`（Linux） | VK |

鍵含格式版號、組別、寫入端 runner 標籤和架構、Node 版本及重建輸入的雜湊。兩個存 Cargo 或 Gradle 快取的工作等寫入工作結束後，走同一套還原流程。PR 及合併佇列的檢查唯讀。各組先還原到 runner 暫存的獨立目錄，每組最多五分鐘。還原後先檢查 checkout 的受版控檔。若有變動，記錄檔名、還原這些檔並走重建。需要的組別都精確命中，且相對路徑、一般檔案類型和 SHA-256 全部吻合後，才把檔案以唯讀權限放到建置使用的位置。期望值取自 checkout 的 `artifacts.sha256`、`witness-cpp.sha256`、`spec/proof-verification.md` 和 `web/scripts/build-wasm.sh`。

`checks-ios.yml` 在 Linux 一次備好兩代的 PK 和 Witness。任一組未命中或驗證失敗就用 `--artifacts-only` 重建。只把核對過的兩組檔案上傳為同一輪的產物。三個 Mac 工作依上傳端傳回的 ID 下載，各自用 checkout 的固定雜湊再驗一次，缺檔或不符就停止。Rust、C++ 和 GMP 仍由各工作為自己的 SDK 編譯。每日 iOS 完整流程仍自行重建電路。

鍵漏列輸入時，每個還原檔仍須通過 checkout 的固定 SHA-256 核對。熱命中可能掩蓋冷重建會失敗的情況，例如編譯腳本只掉了執行位元，要等 `checks-circuits` 從原始碼重建或下一次換鍵時才會發現。

遇到新鍵、快取被逐出、還原失敗、超時或內容不符，工作先嘗試讓還原的各組目錄可寫並刪除，再照原本的指令重建。即使清理失敗，仍執行重建。`ios-card-proof-verify` 的重建仍用 `--artifacts-only`。精確命中但驗證失敗時，寫入工作會記下組別、鍵和原因。若三組都精確命中但有一組驗不過，寫入工作會重建一次，這次沒有組別能存，讀取端仍各自回退，直到維護者刪除壞項或升格式版號。

`go-tests` 只需 VK 和測試自帶的向量。`go-container` 每次產生並驗證兩代電路的 leaf、empty 共四份證明，再跑 Container 和容量測試。快取命中時，`--proofs-only` 先重新核對已安裝的 PK、VK 和 Witness，再從釘版的 zkID 編譯證明工具。證明和它的公開輸入都不存進快取。任一組還原、安裝驗證或使用前驗證失敗時，該工作以 `rebuild-keys.sh` 完整重建。

`browser-tests` 只有選到訪客與過卡測試時才準備電路。純後台分片略過電路、WASM 和驗證器。三組都精確命中且驗過時，分片直接建置瀏覽器 WASM 和驗證器。瀏覽器用當次的假卡資料算證明，Worker 會驗證，兩者都不讀原生工具預先產生的四份 `card.proof`。因此命中時不需要另跑 `--proofs-only`。未命中或驗證失敗時沿用完整重建，保留原本從原始碼產生並驗證兩代各兩案證明的檢查。

`checks-circuits` 每次從原始碼重建，也核對 `witness-cpp.sha256`。部署、簽章、四條商店上傳和 `reverify` 都不讀這三份快取。`worker/test/workflows.test.ts` 核對讀寫範圍、精確鍵、唯讀和重建條件。要量收益時，在同類 runner 比較同一路徑的冷、熱執行，記錄快取大小、還原／驗證／重建耗時、排隊、整次執行牆鐘與 runner 分鐘，也看既有快取有沒有被逐出。

## Android 的 GMP 和 witness 函式庫（#1379）

每個 Android ABI（`arm64-v8a`、`x86_64`）各存兩份。GMP 存 `libgmp.a` 和生成的 `gmp.h`。Witness 存 `libiamreal_witness.a`。兩份都附檔案的 SHA-256。建置時仍從 checkout 編譯 `key_mapping.c`、Rust 核心和 JNI，並依原來的設定連結安裝檔。JVM 測試用的 Host 函式庫每次從頭建置。

| 工作 | 還原 | 儲存 |
|---|---|---|
| `checks.yml` 的 `android-apk` | 兩個 Android ABI | 無 |
| `android-flow.yml` 的 `build-app` | 兩個 Android ABI | 無 |
| `cache.yml` 的 `cache-android` | 兩個 Android ABI | 同一工作內未命中的鍵 |

GMP 的精確鍵含 ABI、runner 的系統和架構、NDK 釘住的版本、API 及建置腳本的內容。GMP 腳本裡釘住版本和封存檔校驗值。Witness 的鍵另含 GMP 鍵、`witness-cpp.sha256` 和 `device-core/prover/native/` 下所有檔案的路徑及雜湊，包含生成 C++ 之前會先找到的本地標頭。NDK 由官方 SDK 安裝釘住的版本。同版本號但內容不同的 NDK 不在防護範圍。鍵雜湊的是檔案內容，腳本遺失執行位元會在冷建置時發現。

四份快取的鍵都納入同一組工作流程檔（`checks.yml`、`android-flow.yml`、`cache.yml`）與 `gradle-retry.sh`，涵蓋工作流程設定的編譯環境。改其中任何一個檔案都會換掉四個鍵，下一次 `cache.yml` 存好新鍵後即可恢復命中。

`android/build-native.sh` 在 Gradle 建置當下檢查一份固定的外部編譯變數清單，例如 `CFLAGS`、`CXXFLAGS`、`CPPFLAGS`、`LDFLAGS`、`CC_FOR_BUILD` 和 `CONFIG_SITE`。其中任何一個有設定（即使是空字串），腳本會記錄變數名、照原設定從頭編譯，並略過這次的讀取和暫存。

還原只寫進 runner 暫存目錄，每組最多一分鐘。精確命中後核對檔名、一般檔案類型和 SHA-256。要用 witness 函式庫時，也核對這次建置的電路 C++ 原始碼。通過的檔案複製到另一個暫存目錄，以唯讀權限交給建置腳本。單組沒命中、還原出錯或驗不過時，照常編譯該組。封存由寫入端從真實建置產生，驗證依據是寫入端附的雜湊。若有雜湊相符但無法連結的壞項，維護者刪除該鍵或升格式版號，再由寫入端建立。部署、簽章和四條商店上傳工作都從頭建置。工作範圍、精確還原和驗證回退由 `worker/test/workflows.test.ts` 核對。

寫入工作只在獨立目錄暫存未命中的組別。建置通過後才把新封存移到空的還原路徑儲存，讓儲存和還原的 cache version 使用同一條路徑。已有封存的目錄不會被覆蓋。

## 瀏覽器截圖的中文字型（#998）

2026-12-04 有三次瀏覽器檢查在下載 61 MB 的 Ubuntu `fonts-noto-cjk` 時用完四次重試，測試沒有開始。瀏覽器工作現在先還原這個套件，由 `cache.yml` 在推到 `main` 時存下一份，三份測試和合併截圖的工作共用。鍵含 Ubuntu 版本和 `browser-fonts.sh` 的雜湊。更新字型時，在腳本裡一起換版本和 [Ubuntu 公布的 SHA-256](https://packages.ubuntu.com/noble/all/fonts-noto-cjk/download)。

有快取時，先核對套件的 SHA-256，再用 `dpkg` 從本機安裝。Ubuntu 的字型和 fontconfig 設定都隨同一份套件安裝。沒有快取時，直接從 Ubuntu 官方封存下載釘住的套件。每次下載最多兩分鐘，只有暫時的網路失敗才會再試，最多三次，間隔 5、10 秒。驗過 SHA-256 的套件才移進快取目錄。下載或驗證失敗時，工作會停在測試或產生截圖之前。[下載的重試規則](download-retries.md)
