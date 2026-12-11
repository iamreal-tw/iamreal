## 快取（#203、#838）

證明系統遷移期間，推到 `integration/proof-migration` 也會填快取。以它為 base 的 PR 能還原該分支上鍵與版本相同的快取。兩個分支各有自己的執行佇列，共用整個程式庫的容量上限。#1328 併回 `main` 時，從 `cache.yml` 和 `worker/test/workflows.ts` 移除暫時的分支條件。[GitHub 的快取範圍規則](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching#restrictions-for-accessing-a-cache)

`device-core`、`android`、`ios-tests`、`ios-builds`、`ios-card-proof` 五個工作還原目標分支或 `main` 的 cargo 快取。PR 沒有動到鍵裡的檔時（下面「存什麼、鍵是什麼」），可沿用 cargo 判定仍有效的產物；`android` 另外還原 Gradle 的快取，Gradle 和它的依賴不必下載。`build-app`（`android-flow.yml`）還原的是和 `android` 相同的六份快取。測試、`cargo clippy` 對 `device-core/` 兩個 crate 的檢查，和 Android 的 lint 每次照跑。

PR 改了 `device-core/checks/` 或 `device-core/prover/` 裡的任何一個檔時，`target/` 不會還原，這些工作和 `build-app`（`android-flow.yml`）都從頭編 `device-core/`。上傳 app 的四個工作流程（`upload-*.yml`）不用快取，每次都從頭編（`cache-mode: none`）。

**快取裡沒有編好的 `device-core/` 時，編它要花多少時間。** 下表是 2026-12-02 量的，當時還沒有 #838 的改動。PR 沒有動 `device-core/` 時，省下的時間大約是「編 `device-core/`」那一欄，再扣掉還原快取的時間：

| 工作 | 編 `device-core/` | 整個工作 | 量的執行 |
|---|---|---|---|
| `device-core` | 5 分 22 秒（`cargo test` 的編譯 4 分 32 秒、測試 `c_link` 叫 cargo 編的函式庫 50 秒） | 6 分 43 秒 | [46841099948](https://github.com/iamreal-tw/iamreal/actions/runs/46841099948)（已還原依賴的快取） |
| `android` | 5 分（要編的五次 `cargo build`，各 50 到 76 秒） | 9 分 45 秒 | 同上 |
| `ios`（那時是一個工作） | 8 分 40 秒（模擬器 6 分 19 秒、iPhone 2 分 21 秒） | 28 分 13 秒 | [46839098021](https://github.com/iamreal-tw/iamreal/actions/runs/46839098021)（沒有快取） |

`device-core` 和 `android` 依賴的套件從 #203 起就有快取，當時量到省下的時間不多：

2026-11-20（UTC）量的，同一個提交各跑一次沒有快取、有快取（只重跑那一個工作）：

| 工作 | 沒有快取 | 有快取 | 量的執行 |
|---|---|---|---|
| `device-core` | 6 分 21 秒（`cargo clippy` 25 秒、`cargo test` 301 秒） | 5 分 46 秒（2 秒、275 秒） | [44802298028](https://github.com/iamreal-tw/iamreal/actions/runs/44802298028) 第 1、2 次 |
| `android` | 7 分 19 秒（`gradlew build` 361 秒） | 6 分 31 秒（299 秒，還原六份 25 秒） | [44811758760](https://github.com/iamreal-tw/iamreal/actions/runs/44811758760) 第 1、2 次 |

那時有快取，時間仍然大半花在 `device-core/` 自己的兩個 crate（`checks`、`prover`）：`device-core/` 的 release 設定是 `lto = true`、`codegen-units = 1`，每次都要重做 LTO。#838 把這兩個 crate 編好的結果也留在快取裡：

- **鍵多了原始碼。** 存 `target/` 的五份快取（`device-core-target`、`android-target-` 開頭的三份、`ios-target`），鍵裡多了 `device-core/checks/**` 和 `device-core/prover/**` 每個檔的雜湊。
- **還原之後，把這兩個目錄的檔的修改時間改成 2020-01-01。** cargo 看修改時間判斷原始碼有沒有改，剛 checkout 的檔都比快取新，不改修改時間的話會全部重編。鍵要完全相同才還原，所以還原回來的 `target/` 是從同樣內容的原始碼編的（`hashFiles` 只算檔案的內容和順序，不算檔名：只把幾個測試檔的名字依序往後挪、內容一個字都沒改的 PR，鍵不會變）；測試讀工作流程檔，核對改修改時間的目錄都在每一份 `target/` 快取的鍵裡、各個工作的那一行指令相同。這兩個目錄以外的檔維持 checkout 的時間：如果之後 `checks`、`prover` 在編譯時讀到外面的檔，而且 cargo 知道它讀了（例如 `include_str!`），cargo 會重編，不會沿用舊的結果。cargo 不知道的（`build.rs` 沒有宣告就讀、程序巨集自己讀檔），要把那個檔加進鍵裡；現在的程式沒有這種情況。

**誰能寫、誰能讀：靠每個工作流程最上面的 `cache-mode`。**

| 工作流程 | `cache-mode` | 快取的 action |
|---|---|---|
| `cache.yml`（推到 `main`，遷移期間也包含整合分支） | `write`：能還原、能存 | `actions/cache` |
| `checks.yml`（PR 和合併佇列）、`checks-ios.yml`（PR 和 `main`）、`android-flow.yml`（PR 和 `main`）、`checks-browser.yml`（PR、`main` 和手動） | `read`：能還原、不能存 | `actions/cache/restore` |
| `deploy-test.yml`、`deploy-studio-test.yml`、`checks-circuits.yml`、`upload-android.yml`、`upload-android-test.yml`、`upload-ios.yml`、`upload-ios-test.yml`、`pr-description.yml`、`rerun-ios.yml`、`reverify.yml`、`watch-test.yml` | `none`：都不能 | 沒有 |

- **界線是 `cache-mode`，不是用哪個 action。** `read`「allows cache restores but prevents cache saves」，`none`「prevents all cache access」（[2026-09-10 的 changelog](https://github.blog/changelog/2026-09-10-control-github-actions-cache-access-with-cache-mode)）；「Access is enforced with scoped cache tokens, so a job cannot restore or save caches beyond the mode it is granted」（[workflow syntax 的 `cache-mode`](https://docs.github.com/actions/reference/workflows-and-actions/workflow-syntax#cache-mode)，2026-11-21 讀）。`checks.yml` 的 `run` 步驟跑的是 PR 的程式；工作裡的程式可以不經過任何 action，拿工作自己的權杖直接對快取服務存東西（[Cacheract](https://adnanthekhan.com/2024/12/21/cacheract-the-monster-in-your-build-cache/)）。所以只用沒有存檔步驟的 `actions/cache/restore` 擋不住它，擋住它的是權杖本身不能存。
- **每個檔都寫明，不靠預設。** 沒寫的時候「a `read` or `write` default is used based on the trigger type」（同一頁）。工作層級不准設：「Job-level settings override workflow-level settings」（changelog）。新的工作流程要寫 `none`。
- **action 跟著 `cache-mode` 走，是讓檔案看得出它在做什麼。** `checks.yml`、`checks-ios.yml`、`android-flow.yml`、`checks-browser.yml` 只用 `actions/cache/restore`（「It works similarly to the `cache` action except that it doesn't have a post step to save the cache」，[restore 的 README](https://github.com/actions/cache/blob/v6.1.0/restore/README.md)），`none` 的檔不用任何快取的 action。不被允許的快取步驟不會失敗（「the cache step logs an informational message and continues」，workflow syntax 那一頁），寫錯了不會有人發現，所以由 `worker/test/workflows.ts` 擋。
- **`cache-mode` 底下還有 GitHub 替快取劃的範圍**（[Dependency caching 的 Restrictions for accessing a cache](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching#restrictions-for-accessing-a-cache)，2026-11-21 讀）。一次執行讀得到的只有自己分支和預設分支的快取：「Workflow runs can restore caches created in either the current branch or the default branch (usually `main`)」；PR 的執行「can also restore caches created in the base branch」。PR 的執行存的快取，別的執行讀不到：它「can only be restored by re-runs of the pull request. It cannot be restored by the base branch or other pull requests targeting that base branch」。那一頁沒有提合併佇列；佇列的執行跑在這個程式庫的暫時分支上，它存不了快取靠的是 `cache-mode: read`，不是這一條。
- `cache.yml` 只接受表中列出的分支推送，不引用任何 secret，`GITHUB_TOKEN` 只能讀（`contents: read`）：存快取的那一步手上只有寫快取的權杖（`cache-mode: write`），沒有 secret，也沒有能改程式庫的權杖。
- `deploy-test.yml` 是 `cache-mode: none`，部署的那一包和快取無關。這是它為了快取唯一多的一行，作用是拿掉它碰快取的能力。
- 快取裡只有公開的東西（crates.io 的套件、Google 和 Maven Central 的程式庫、Gradle 的發行檔，和編出來的檔）。GitHub 的文件提醒快取誰都讀得到：「Anyone who can open a pull request against your repository can read the contents of caches in the base branch」（Dependency caching 那一頁），所以不能把金鑰放進去；這裡的工作流程本來就拿不到金鑰。

**還剩的風險**（ADR-0029）：一段進了 `main` 的惡意程式，可以在 `cache.yml` 裡把東西留在快取，影響之後的檢查。它既然在 `main`，本來就跑在之後的每一次檢查裡；部署碰不到快取，部署的權杖不受影響。`worker/test/workflows.ts` 看不到 `cache.yml` 的指令在快取裡留下什麼。

**存什麼、鍵是什麼。** 每個快取一個路徑（`worker/test/workflows.ts` 的 YAML 讀法不讀多行的值，所以一個步驟一個路徑；分開存，`gh cache list` 也看得到每一份多大）。每個工作只還原自己的快取：

| 工作 | 快取的名稱 | 路徑 | 內容 |
|---|---|---|---|
| `device-core` | `device-core-cargo-registry` | `~/.cargo/registry` | `Cargo.lock` 列的套件，下載和解開之後的樣子 |
| | `device-core-target` | `device-core/target` | `cargo clippy`、`cargo test` 編出來的東西 |
| `android` | `android-cargo-registry` | `~/.cargo/registry` | 同上，Android 的建置用到的那些 |
| | `android-target-host` | `device-core/target/release` | 給 JVM 測試用的那份（`build-native.sh host`），和兩個 Android 架構的建置腳本、程序巨集（cargo 交叉編譯時把它們編在這裡） |
| | `android-target-aarch64-linux-android` | `device-core/target/aarch64-linux-android` | 手機的架構 |
| | `android-target-x86_64-linux-android` | `device-core/target/x86_64-linux-android` | 模擬器的架構 |
| | `android-gradle-caches` | `~/.gradle/caches` | Gradle 下載的外掛和程式庫，和它從中做出來的東西（轉換過的程式庫、編好的建置腳本） |
| | `android-gradle-wrapper` | `~/.gradle/wrapper` | wrapper 下載的 Gradle 9.9.1 |
| `ios-tests`、`ios-builds`、`ios-card-proof` | `ios-cargo-registry` | `~/.cargo/registry` | 同上，iOS 的建置用到的那些 |
| | `ios-target` | `device-core/target` | `ios/build-core.sh` 編的三份函式庫：模擬器的、測試用的、iPhone 的；和 Mac 上的建置腳本、程序巨集。Xcode 建的 app 不存 |

`~/.gradle` 只存 `caches` 和 `wrapper`，不存整個目錄：裡面還有 init script（`init.d/`，每次建置都會先跑）和 `gradle.properties`，Gradle 的文件提醒「A shared cache directory that carries init scripts across jobs is a persistence vector」（[Securing the Build Tool](https://docs.gradle.org/current/userguide/securing_build_tool.html#sec:init_scripts)，2026-11-21 讀）。`android` 的兩個工作都用 `--no-daemon`，存快取的時候沒有 Gradle 還在跑、拿著鎖；`actions/cache` 的範例提醒「Ensure no Gradle daemons are running anymore when your workflow completes. Creating the cache package might fail due to locks being held by Gradle」（[examples.md 的 Java - Gradle](https://github.com/actions/cache/blob/v6.1.0/examples.md#java---gradle)，2026-11-21 讀）。`cache-android` 的最後一步、存快取之前，刪掉 `~/.gradle/caches` 裡的 `*.lock` 和 `gc.properties`：Gradle 講複製它的依賴快取時寫「Do not copy the `*.lock` or `gc.properties` files if they exist.」（[Dependency caching 的 Copying and reusing the cache](https://docs.gradle.org/current/userguide/dependency_caching.html#sec:cache-copy)，2026-11-21 讀）。

**還原回來的東西，大多不會再核對一次。**

- cargo 在下載套件時照 `Cargo.lock` 裡的 checksum 核對；已經在 registry 裡的套件（還原回來的就是）不會再對，`target/` 裡編好的檔也沒有雜湊可對。
- Gradle 的程式庫會再核對：`verification-metadata.xml` 在的時候，「Gradle automatically verifies all dependencies during every build」，核對不過時文件寫的情況之一是「Dependency tampered in local cache - Delete the file from cache and Gradle will re-download」（[Securing Dependencies 的 Enabling Dependency Verification](https://docs.gradle.org/current/userguide/securing_dependencies.html#sub:enabling-verification)，2026-11-21 讀）。文件沒有說它每次重算檔案的雜湊，還是用記下來的；Gradle 9.9.1 的原始碼是重算：核對時用的 `ChecksumService`（[ChecksumAndSignatureVerificationOverride.java](https://github.com/gradle/gradle/blob/v9.9.1/platforms/software/dependency-management/src/main/java/org/gradle/api/internal/artifacts/ivyservice/ivyresolve/verification/ChecksumAndSignatureVerificationOverride.java)）把算過的雜湊記在一個 `CrossBuildFileHashCache`（[DefaultChecksumService.java](https://github.com/gradle/gradle/blob/v9.9.1/platforms/core-execution/hashing-services/src/main/java/org/gradle/internal/hash/DefaultChecksumService.java)），它放在建置自己的快取目錄（[CoreBuildSessionServices.java](https://github.com/gradle/gradle/blob/v9.9.1/subprojects/core/src/main/java/org/gradle/internal/service/scopes/CoreBuildSessionServices.java)），沒有另外指定時是建置根目錄底下的 `.gradle`（[BuildScopeCacheDir.java](https://github.com/gradle/gradle/blob/v9.9.1/subprojects/core/src/main/java/org/gradle/cache/internal/BuildScopeCacheDir.java)），這裡就是 `android/.gradle/`，不在快取裡，剛 checkout 時也沒有。所以從還原回來的快取拿的每個程式庫，都重算一次 SHA-256 再對（2026-11-21 讀的原始碼，`v9.9.1` 這個標籤，和 `gradle-wrapper.properties` 的版本相同）。Gradle 從程式庫做出來的東西（轉換過的程式庫、編好的建置腳本）不再核對。
- wrapper 只在下載 Gradle 時核對 `distributionSha256Sum`：「If the computed sum matches `distributionSha256Sum`, the Wrapper unpacks the distribution and writes an `.ok` marker file next to it. Subsequent invocations skip verification.」（[Securing the Build Tool 的 distribution checksum](https://docs.gradle.org/current/userguide/securing_build_tool.html#sec:distribution_checksum)，同一天讀）。還原回來的 Gradle 不會再對。

所以有快取的那一次檢查，信任的是 `main` 上那一次 `cache.yml` 留下的內容，就是上面那條還剩的風險。沒有快取的那一次，套件、程式庫和 Gradle 都是當場下載、核對的。

鍵是名稱、runner 的作業系統和架構，加上一組檔的雜湊。三個建置快取工作的鍵都納入 `.github/workflows/cache.yml`，以及 `device-core/` 的 `Cargo.lock`、三個 `Cargo.toml` 和 `rust-toolchain.toml`。這些檔案決定建置步驟、套件和 Rust 版本。三個工作也將各自重建 circom 電路時使用的輸入納入鍵；`cache.yml` 裡是填快取的指令，改了指令或參數（連註解也算）就是新的鍵。`target/` 的五份快取，鍵裡再加上 `device-core/checks/**`、`device-core/prover/**`：cargo 的 registry 和 Gradle 的快取不從它們產生，所以鍵裡不列這些檔，改 `device-core/` 的程式時只換 `target/` 的鍵。`ios` 的快取，鍵裡再加上 `ios/build-core.sh`（cargo 的指令）和 `ios/Config/Shared.xcconfig`（最低的 iOS 版本，rustc 和 C 編譯器會讀）；用哪一個 Xcode 寫在 `cache.yml` 裡。`android` 的快取，鍵裡再加上 `android/` 的：

- `build-native.sh`：cargo 的指令和參數，交給 cc-rs 的 NDK 編譯器
- `settings.gradle.kts`、`build.gradle.kts`、`app/build.gradle.kts`、`gradle.properties`：外掛、程式庫、SDK、NDK 的版本和 `minSdk`（NDK 編譯器的 API level）
- `gradle/verification-metadata.xml`：Gradle 下載的每個檔的 SHA-256，換了任何一個版本，這個檔就變
- `gradle/wrapper/gradle-wrapper.properties`：哪一版 Gradle

`fetch-zig.sh`、`zig.sha256` 不在鍵裡：Zig 只做最後的連結，輸出在 Gradle 的建置目錄，那裡不快取。`android` 的六份快取，除了 `target/` 的三份多了 `device-core/` 的原始碼以外，鍵都用同一組檔：Rust 的依賴改了，Gradle 的快取也換新的鍵，反過來也一樣；分開算會多一組要對齊的清單，換來的只是少下載一次。`checks.yml`、`checks-ios.yml`、`android-flow.yml` 和 `ios-card-proof-nightly.yml` 的還原鍵各自與 `cache.yml` 的儲存鍵逐字相同。鍵裡的每個檔都要在程式庫裡（`hashFiles` 碰到不存在的路徑不會報錯，只是少算一個檔），`worker/test/workflows.test.ts` 會核對。

- **不設 `restore-keys`。** 鍵要完全相同才還原，不然就當沒有快取：換了依賴或工具鏈的 PR 不會拿到替舊的 `Cargo.lock` 或舊的 Rust 編的 `target/`。代價是這種 PR 的 `device-core`、`android`、`build-app`（`android-flow.yml`）、`ios-tests`、`ios-builds`、`ios-card-proof` 從零編，合併後 `cache.yml` 才存新的鍵。改了 `checks/`、`prover/` 的 PR 也一樣，連依賴的套件都重編：照上面 #203 的表，`device-core` 和 `android` 比依賴有快取時各多花不到 1 分鐘。
- **同一個鍵只存一次。** 「You cannot change the contents of an existing cache」（GitHub 的 Dependency caching 那一頁）；鍵已經有快取時 `cache.yml` 還原它、編完、不再存。`target/` 的鍵含 `device-core/` 自己的原始碼，所以同一個鍵的內容也不需要更新。Gradle 的快取也停在第一次存的樣子；改了建置腳本就是新的鍵，所以裡面的程式庫和編好的建置腳本是這個鍵的那一版。
- **`cache.yml` 和檢查編的是相同的東西**：`cache-device-core` 和 `device-core` 使用相同的 circom 重建指令和 `IAMREAL_NATIVE_WITNESS_DIR`。寫入快取時用 `cargo test --no-run` 只編測試，另外多一步 `cargo build --lib`：測試 `c_link` 執行時會叫 cargo 編這一份函式庫，`cargo test --no-run` 不會編它。`cache-android` 和 `android` 的步驟相同：同樣的 SDK、同樣的 JDK 17、同一行 `./gradlew --no-daemon build`（都經過 `gradle-retry.sh`，[Gradle 拿不到外掛或程式庫時重跑](gradle-retry.md)），測試和 lint 也照跑；`cache-android` 只在最後多一步刪掉鎖檔和 `gc.properties`。`cache-ios` 在同一種 runner 上、用同一個 Xcode 跑 `ios-builds` 裡編 `device-core/` 的四個步驟（`ios-tests` 和 `ios-card-proof` 只跑給模擬器的步驟），不建置 app；iOS 還原 Rust 快取後仍重建電路產物和原生見證程式，cargo 會依原生函式庫的修改時間判定是否重編 prover。各工作流程分別列出建置步驟。改動建置指令時同步核對寫入與還原兩端。
- **沒有快取就重新下載和建置**：第一次、換了鍵、被刪掉的時候。`actions/cache/restore` 的 `fail-on-cache-miss` 預設是 `false`，這裡不設。Gradle 解析外掛或程式庫失敗時會重試，並留下失敗模組的下載診斷，見[Gradle 的來源與重試診斷](gradle-retry.md)。快取 7 天沒人讀會被刪（「GitHub will remove any cache entries that have not been accessed in over 7 days」），整個程式庫超過 10 GB 時從最久沒用的開始刪（[Usage limits and eviction policy](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching#usage-limits-and-eviction-policy)）；被刪之後要等該分支下一次推送才會再存。

**大小：10 GB 是整個程式庫所有快取加起來的上限。** 一組十份的大小（2026-12-02，`gh cache list` 的 `sizeInBytes`，壓縮後，單位 MiB；`ios-target` 還沒有存過，表裡是在本機用同樣的指令編完、用 zstd 壓縮後的大小；`ios-cargo-registry` 也還沒有存過，寫的是另外兩份 cargo registry 的快取的大小；`device-core-target` 是 #838 之前存的，之後多一份 `c_link` 連結的靜態函式庫，會再大一些）：

| 快取 | MiB |
|---|---|
| `ios-target` | 499 |
| `android-gradle-caches` | 417 |
| `device-core-target` | 212 |
| `android-target-aarch64-linux-android` | 154 |
| `android-target-x86_64-linux-android` | 150 |
| `android-target-host` | 145 |
| `android-gradle-wrapper` | 127 |
| `device-core-cargo-registry`、`android-cargo-registry`、`ios-cargo-registry` | 各 16 |

鍵裡的檔改了，`cache.yml` 就多存一組快取。舊的那一組不會馬上刪除，要等 7 天沒人讀或被擠掉：

- 改 `device-core/checks/` 或 `prover/` 裡 `Cargo.toml` 以外的檔：多一組 `target/`，五份約 1.2 GB。2026-11-20 到 12-02，`main` 上改到這兩個目錄或 `Cargo.lock` 的合併有 32 次。
- 改 `Cargo.lock`、`device-core/` 的 `Cargo.toml` 或 `cache.yml`：十份全部換新，約 1.8 GB（只改 `android/` 的建置檔，例如 Gradle 的版本時，是 `android` 的六份，約 1.1 GB）。

2026-12-02 整個程式庫的快取已經用到 10 GB，裡面大半是 `android` 的舊鍵存下的快取。到上限時 GitHub 從最久沒用的開始刪；PR 和合併佇列讀的是最新的 `main` 的那一組，所以先被刪的是沒人讀的舊鍵。重新量：

```sh
gh cache list --repo iamreal-tw/iamreal --ref refs/heads/main --limit 100 --sort size_in_bytes \
  --json key,sizeInBytes --jq '.[] | "\(.sizeInBytes / 1048576 | floor) MB  \(.key)"'
```

整個程式庫用了多少：`gh api repos/iamreal-tw/iamreal/actions/cache/usage`。

如果最新的那一組也常被擠掉，就要減少快取的份數，照每 GB 省下的時間決定先停存哪一份：兩個 Android 架構每次 `gradlew build` 都會編（除錯版是兩個都編），沒有哪一份是用不到的。一組約 1.8 GB，現在不必減少。被擠掉的快取只會讓下一次檢查變慢，不會讓它失敗。

`worker/test/workflows.ts` 擋下的改動：任何一個檔的 `cache-mode` 和上表不同或沒寫，新的工作流程不是 `none`，工作層級設了 `cache-mode`；`checks.yml`、`checks-ios.yml`、`android-flow.yml`、`checks-browser.yml` 的工作用會存快取的 `actions/cache` 或 `actions/cache/save`；`deploy-test.yml`、`deploy-studio-test.yml`、`checks-circuits.yml`、四個上傳 app 的工作流程或新的工作流程用任何一種快取的 action（測試對每一個 `upload-*.yml` 各試一次，之後新增的也算）；`cache.yml` 由表中允許的分支推送以外的事件觸發、引用 secret、權限不是恰好 `contents: read`；工作還原的快取，鍵裡有不在那個工作的路徑清單裡的檔。規則不檢查的，由改它的人和審查的人逐行看：工作還原的是不是自己的快取，快取的 `path`、`key`、`restore-keys`，`cache.yml` 的工作跑什麼。

怎麼部署、上傳那一步還信任什麼：[從 GitHub Actions 部署](../../worker/docs/deploy-test.md#從-github-actions-部署)。

## 瀏覽器截圖的中文字型（#998）

2026-12-04 有三次瀏覽器檢查在下載 61 MB 的 Ubuntu `fonts-noto-cjk` 時用完四次重試，測試沒有開始。瀏覽器工作現在先還原這個套件，由 `cache.yml` 在推到 `main` 時存下一份，三份測試和合併截圖的工作共用。鍵含 Ubuntu 版本和 `browser-fonts.sh` 的雜湊。更新字型時，在腳本裡一起換版本和 [Ubuntu 公布的 SHA-256](https://packages.ubuntu.com/noble/all/fonts-noto-cjk/download)。

有快取時，先核對套件的 SHA-256，再用 `dpkg` 從本機安裝。Ubuntu 的字型和 fontconfig 設定都隨同一份套件安裝，還原這一步不用查 Ubuntu 鏡像。沒有快取時，用 `apt-get` 從 runner 的鏡像下載釘住的版本。每次更新套件清單和下載各限兩分鐘，最多試四次，中間等 30、60、90 秒。驗過 SHA-256 的套件才移進快取的目錄。四次都失敗時，工作記下字型下載失敗，以及該工作停在測試或產生截圖之前。四次嘗試連同等待最多 19 分鐘，所以填字型快取和合併截圖的工作各有 25 分鐘。
