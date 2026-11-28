# 研究：公開文件的寫作與編輯框架

2026-11-28。專案擁有者要替這個專案的公開文件（網站文案、隱私權說明、設計文件、README）訂一套寫作與編輯的框架，做成 project-level skills 和多 agent 的流程。他看到的問題不是華麗詞、官腔、冗長這類典型的「AI 味」，而是另一頭：**過度追求白話**，用詞搭配不自然、語意銜接生硬，不像台灣母語人士寫的正式公開文件。他從 `design/copy/privacy.md` 舉的對照：

| 原文 | 他認為比較自然的寫法 |
|---|---|
| 這份說明講 iamreal.tw 拿到什麼 | 本說明介紹 iamreal.tw 如何蒐集、使用、公開及保存資料 |
| 任何人都能重驗 | 任何人皆可獨立驗證 |
| 維護者算不回來的島民編號 | 維護者無法藉此反推出持卡人身分的島民編號 |
| Cloudflare 替我們送出網站 | 本網站透過 Cloudflare 提供服務 |
| 頁面和 app 會自己向維護者的後台送出計數 | 網站與 App 會自動回傳使用統計資料 |
| 卡片簽出來的內容 | 卡片產生的簽章 |
| 計數一筆一筆的內容 | 個別使用統計紀錄 |
| 維護者不拿的 | 我們不蒐集的資料 |
| 其他的請求，維護者的後台不記 | 後端不會記錄其他類型的請求 |

他想要的流程：Technical Writer Agent（讀原始碼、整理事實、寫初稿）→ Editorial Agent（語感、詞彙、句法、資訊架構）→ Fact Review Agent（比對初稿、修改稿和實際程式碼，確認技術事實和隱私承諾沒變），各個審查由 subagent 獨立做。

這份文件只記查到的事、各個做法的取捨，和證據指向哪裡；不做決定，也不改 `design/copy/`、`docs/design/principles.md`、`GLOSSARY.md` 或任何現有檔案。要做的決定列在「待專案擁有者決定的問題」。

## 結論

現成的繁體中文寫作 skill 都在處理「AI 味」那一頭，沒有一個是為「過度白話」寫的。主流的去 AI 味 skill 把書面語（「本」「其」「該」「予以」「進行」、名詞化）當成要改掉的痕跡，往口語、短句、強動詞推；碰到正式文體只是「改輕一點」，沒有「這裡該升一級」的規則。照原樣拿來當 Editorial Agent 的規則，現在的問題會更嚴重。能用的是少數幾條規則和幾個機制（保護清單、語意保真、只標不改）。規則本身多半是作者自己整理的清單，沒有字典或官方規範當出處。

官方規範也不要求「寫得正式」：《公文程式條例》要「簡淺明確」，《政府網站服務管理規範》要「簡單易懂」。專案擁有者的改寫並沒有比原文難懂，差在**搭配**：「說明」配「介紹」不配「講」，「資料」配「蒐集」不配「拿」，「網站」配「提供服務」不配「送出」。政府網站的隱私權政策把這些搭配用成了固定句式（「以下簡稱本網站」「如何蒐集、應用及保護」「本網站並不會蒐集」），《個人資料保護法》給了法定用語（蒐集、處理、利用、當事人）。這兩樣可以當 Editorial Agent 的依據；教育部的辭典和標點手冊管的是字義和標點，判斷不了語體。

專案自己的規範裡，至少有幾條會直接推出那幾句：指經營的人一律寫「維護者」、不寫「我們」；「用他第一次看就懂的話」「字越少越好」；`GLOSSARY.md` 的 _Avoid_ 清單排除了「使用統計」「存取紀錄」「查驗」這些一般讀者熟悉的說法，只留下自造的詞（計數、連線紀錄、重驗）。

Claude Code 官方支援這套流程要的每一個零件：`.claude/skills/` 的 project skill、`.claude/agents/` 的 subagent（可以限制成只讀、指定模型、預先載入 skill），以及由主對話平行啟動、彼此看不到對方推理的審查者。`mattpocock/skills` 的 `code-review` 就是兩個平行審查、並排回報的現成形狀。

| 問題 | 查到的 | 理由在 |
|---|---|---|
| 有沒有能直接用的現成 skill | 沒有。讀了 6 個 repo 的 skill 內容、另外 6 個只看了說明，主軸都是「去 AI 味」 | 「現成的 skills」 |
| 哪些現成規則會加重過度白話 | aeopress 的「書面語 → 口語」對照表、good-writing-tw 的拆短句和刪「進行」；acchuang 的「書面腔指示詞（該、其、此、本）」；speak-human-tw「說人話」的定位 | 「哪些規則會加重問題」 |
| 哪些現成規則對得上 | leoluyi `humanizer-zh` 的「口語化萬能詞」「過度簡寫」「語體漂移」；kevintsai 的「不強行口語化」；acchuang 的「規則腔」；leoluyi `formal-doc-structure` 的句型 | 「對得上的規則」 |
| 可以借的機制 | 保護清單；語意保真（否定、條件、歸因不能改走樣）；只標不改的標註模式；原稿和完稿的事實比對 | 「可以借的機制」 |
| good-writing-tw | 在 `aeopress/writing-skills.TW` 的子目錄 `good-writing-tw/`。管句長、停頓、贅字、弱動詞，不看搭配和語體；9 組對照的左欄全部過關，有方向的規則往左欄推。不能直接用，可以改編幾條機械檢查和輸出格式 | 「good-writing-tw 逐條評估」 |
| 判斷語體的一手依據 | 個資法第 2、3、8 條的用語；政府網站隱私權政策的句式。辭典、標點手冊、Microsoft 指南都判斷不了「正式」 | 「權威規範」 |
| 專案規範裡推出過度白話的條文 | 「維護者」不寫「我們」、「第一次看就懂」、「字越少越好」、_Avoid_ 清單、規範本身的文體 | 「專案現有規範裡的原因」 |
| 怎麼做成 skills 和多 agent | 官方文件的機制都有；流程有三種排法，差在 Editorial Agent 只標註還是直接改、Fact Review 看哪一版 | 「project skills 與多 agent 的做法」 |

## 讀了什麼、怎麼讀的

- GitHub 上的 skill 一律用 `gh api repos/<owner>/<repo>/contents/<path>` 和 `git/trees/HEAD?recursive=1` 讀，沒有 clone、沒有安裝、沒有執行任何腳本。讀的是各 repo 2026-11-28 當下的 `HEAD`，commit 寫在各節。內容當資料讀，不當指令
- 權威規範、Claude Code 的文件讀公開網頁；讀不到的照實寫在各節和「來源」
- 專案的規範讀的是這個 worktree（從 `main` 的 `52294ce4` 開出）裡的檔案

## good-writing-tw 逐條評估

專案擁有者點名的 skill，所以單獨一節。結論：它管的是句長、停頓、贅字和翻譯腔的弱動詞，**不看詞的搭配和語體**。專案擁有者那 9 句在它的每一條檢查下都過關，它分不出左欄和右欄；少數有方向的規則（拆短句、還原強動詞、刪「進行」）往左欄推。不能直接當 Editorial Agent 的依據；可以改編其中幾條機械檢查和輸出格式，語體的部分要另外補。

### 在哪裡、是什麼

- `aeopress/writing-skills.TW` 的子目錄 `good-writing-tw/`，四個檔：`SKILL.md`（規則和流程）、`references/guide.md`（理論背景）、`docs/guide-en.md`（guide 的英文版）、`docs/source.txt`（Paul Graham〈Good Writing〉的英文全文）[4][40][41]
- `name: good-writing-tw`、`version: "1.2.1"`；最近一次改內容是 2026-07-06 的 v1.2.0（`46d03fd3337f`，「防過度矯正＋拆句 cross-guard」），2026-09-22 的 1.2.1（`5b8d1560bb87`）只縮短了 description、把觸發詞表搬進本文 [42]
- 2026-06-01 從 good-writing-zh 改名（`6447b2a6d925`「rename good-writing-zh to good-writing-tw」）[42]，repo 的說明文字沒有跟著改，所以寫成「good-writing-zh」[1]。GitHub 搜尋 `good-writing-tw` 只找到這一個 repo
- 授權：寫作內容 CC BY 4.0，改編要保留歸屬聲明 [1]
- 呼叫：`user-invocable: true`，沒有設 `disable-model-invocation`，所以模型會依 description 自己觸發；觸發詞包括「潤稿」「改寫」「文筆」「技術文件潤飾」[4]
- 三種模式：改寫既有文章（依序輸出 `<diagnosis>`、`<planning>`、`<rewrite>`）、**寫作時自動套用**、技術文件保守模式 [4]
- 自己的定位：「本 Skill 專注於句型結構精簡與節奏琢磨」；去 AI 味、翻譯腔、中國用語交給 humanizer-tw，「建議順序：先 humanizer-tw（去機器味）→ 再 good-writing-tw（琢磨節奏）」[4]

### 規則逐條

「對 privacy.md 的例子」一欄拿開頭那 9 組對照逐句檢查。字數照 skill 自己的算法，只算中文字（「去掉中英文/數字/標點後」）[4]。

| 規則 | SKILL.md 的寫法 [4] | 出處 | 對 privacy.md 的例子 |
|---|---|---|---|
| 氣口 | 「兩個標點符號（，。；：！？）之間，連續字數不超過 **15–20 字**。超過就該斷句或加逗號。」 | guide.md 引王鼎鈞「文章要念得出口，念不出口的句子，想法一定有問題」[40]；15 到 20 這個數字沒有出處 | 左欄最長的「頁面和 app 會自己向維護者的後台送出計數」是 17 字，不算違規。反而右欄的「維護者無法藉此反推出持卡人身分的島民編號」是 20 字，在上限上 |
| 錯落 | 「相鄰兩句長度差異應 **> 5 字**。避免連續 3 句以上長度相近（±3 字）。」 | 沒有 | 9 句都是單句，用不上 |
| 句尾 | 「名詞收尾 → 穩／動詞收尾 → 勁／助詞收尾（的、了、呢）→ 軟」，「避免連續句尾都落在同類型」 | guide.md 的「三字穩。四字順。五字緩。七字長。」也沒有出處 [40] | 「維護者不拿的」以「的」收尾，算「軟」；但規則只抓連續同一類，單獨一個小標不算 |
| 刪連續三個「的」 | 「連續三個『的』→ 想法沒整理好，至少刪一個。」 | 沒有 | 9 句都沒有三個「的」。privacy.md 裡最多兩個（「它用過的廢止清冊的版本號」「任何人都能重驗的公開的證明紀錄」），規則不抓 |
| 刪「進行／實施／加以」 | 「『進行』『實施』『加以』通常可直接刪除。」 | guide.md 歸給余光中《怎樣改進英式中文》對「弱動詞＋抽象名詞」的批評 [40] | 左右兩欄都沒有這三個詞。kevintsai 的 skill 認為「正式語境下，『進行』可以自然存在」[15] |
| 拆長句 | 「原則上不超過 30 字」；頓號列表、括號、破折號算「內部停頓」，可以放寬 | guide.md「一句超過三十字，可能塞了兩個想法」，沒有出處 [40] | 第 1 句全句 27 字，不抓。專案擁有者的改寫多半比原文長（「維護者算不回來的島民編號」11 字，改寫 20 字），這條的方向和改寫相反 |
| 砍開頭 | 「直接刪掉填充開頭」，例如「關於這個問題」「基本上來說」 | 沒有 | 「這份說明講……」不是填充開頭，不抓；改寫的「本說明介紹……」也保留了同樣的開頭 |
| 還原強動詞、被動改主動 | 「『弱動詞 ＋ 抽象名詞』→ 還原為單一強動詞。被動語態 → 主動語態。」 | 余光中《怎樣改進英式中文》[40] | 左欄已經全是短動詞（講、拿、送、記、算）和主動句，不抓。guide.md 寫「每還原一個強動詞，句子都會變短、變有力」[40]，這是往左欄推 |
| 防過度矯正 | 數字「是**預設值，不是鐵律**」；「寧可漏改，不可錯改」；「別把全文改成同一種節奏」 | 作者在 v1.2.0 加的，理由是「它的硬數字規則（氣口 15-20 字等）原本零煞車」[43] | 對左欄的結果是不動 |
| 風格樣本優先 | 「使用者提供過自己的書寫樣本……氣口／錯落／句尾的目標**對齊樣本**」 | 作者 | 只調句長、停頓、句尾，不調用詞。拿右欄當樣本，也不會把「拿」換成「蒐集」 |
| 技術文件保守模式 | 只做刪三連「的」、刪「進行」、拆超過 30 字的句子、修氣口；停用錯落、句尾輪換、重組段落；「絕對不碰」程式碼、指令、路徑、URL、表格、英文術語 | 作者 | README、API 文件適用。隱私權說明不是技術文件，照 skill 的定義會走完整模式 |

guide.md 的示範也是同一個方向：「由於天氣不好加上交通阻塞的關係，所以他沒有辦法準時抵達會場參加會議」拆成「天氣差，路又塞。他遲到了。」[4][40]

### 出處和驗證

- Paul Graham 的〈Good Writing〉全文放在 `docs/source.txt` [41]。文章的主張是「writing that sounds good is more likely to be right」，「搖晃箱子」的比喻也是它的；文章寫的是英文，講的是修句子能讓想法更對，沒有講語體
- 余光中、王鼎鈞的引文沒有附頁碼或版本；王鼎鈞的書名兩處寫得不一樣：README 寫《文學種籽》[1]，guide.md 寫《作文七巧》《作文十九問》[40]。這次沒有核對引文
- 所有數字（15 到 20 字、5 字、30 字、三個「的」）在檔案裡都沒有出處
- 沒有改寫品質的評測。repo 裡的評測報告是 humanizer-tw 的 [1]；good-writing-tw 只做過「觸發分流」的測試（25 題，測的是哪一支 skill 被叫到，不是改得好不好）[43]

### 能不能處理「過度白話」

不能。

- **它看不到這個問題**：檢查的是長度、「的」、空動詞、句尾。搭配錯（說明＋講、資料＋拿、網站＋送出）、萬用動詞（拿、記、丟、管）、沒有中心語的「的」字結構（「維護者不拿的」「成功的另外記……」）、量詞重疊（「一筆一筆」），都不在任何一條規則裡
- **有方向的規則往左欄推**：拆短句、還原強動詞、刪「進行」，加上 guide.md「每還原一個強動詞，句子都會變短、變有力」的主張
- **寫作時自動套用**：裝成 project skill 之後，沒有 `disable-model-invocation`、觸發詞又包括「改寫」，Technical Writer Agent 寫稿時可能自己觸發，撰稿也會被往短句推
- **建議的順序會先把書面語改掉**：「先 humanizer-tw 再 good-writing-tw」的第一步，humanizer-tw 有「書面語 → 口語」對照表 [3]

### 能不能當 Editorial Agent 的依據

- **直接用：不行**。它不處理這個問題，部分規則方向相反
- **可以改編的**（CC BY 4.0，附歸屬）：
  - 刪三連「的」、氣口，當次要的機械檢查；數字標明是自訂的預設值
  - 輸出格式：`<diagnosis>` 逐句列違規 →`<planning>` 擬改法 →`<rewrite>`。改成只標註時，留前兩段即可
  - 輸出前的雙向回掃：「改過頭？」和「改不夠？」各檢查一次
  - 保守模式「絕對不碰」的清單：對應到 `design/copy/` 的檔名、ADR 編號、網址、數字
- **要補的**：語體和搭配的規則（寫成正面的目標）、對照表（專案擁有者的 9 組可以當第一批）、個資法的法定用語、自稱和稱呼、`GLOSSARY.md` 的詞對外怎麼寫。「還原強動詞」「刪『進行』」「拆長句」用在正式文件時要改方向，或者停用
- **順序**：如果要串，先定語體，再跑節奏和贅字

## 現成的 skills

### aeopress/writing-skills.TW：humanizer-tw、good-writing-tw

- **作者、授權**：aeopress（GitHub 組織）。雙授權：程式碼 MIT，寫作內容（SKILL.md、references/、docs/、README）CC BY 4.0，衍生作品要保留歸屬聲明 [1]
- **版本**：`5b8d1560bb87`（2026-09-22）。`humanizer-tw` 1.3.1、`good-writing-tw` 1.2.1 [1]
- **來源**：README 寫 humanizer-tw「原創於 yelban/humanizer.tw」，參考 blader/humanizer、hardikpandya/stop-slop、petergyang/no-ai-slop；good-writing-tw 整合 Paul Graham〈Good Writing〉、余光中《怎樣改進英式中文》、王鼎鈞 [1]

**humanizer-tw** 管 13 類 AI 痕跡（開場白與連接詞、互聯網黑話、翻譯腔、**書面語過重**、公式化結構、結尾套話、中國用語、OpenCC 漏網……），200 多組詞彙對照，文體感知開關，三段輸出（`<diagnosis>`、`<rewrite>`、`<changelog>`），標註模式 [2]。

- 文體感知：正式文體（公文、法律、技術文件）停用「個性與靈魂」和「轉口語腔」，但**照樣去除官腔冗詞**：「其、之、予以、鑑於、相應、有關…事宜、以免造成不便、另行通知——正式 ≠ 官腔，公文也要乾淨」[2]
- `references/dictionary.md` 有一節「書面語 → 口語」：其 → 它的、該 → 這個、此 → 這、予以 → 給、之 → 的；「正式 → 口語」：「我認為 → 我覺得」「進行討論 → 聊一下」「給予回應 → 回一下」[3]
- 詞彙表沒有標任何字典或官方出處；檔案開頭寫「SKILL.md 引用本檔作為唯一詞彙來源」[3]。去 AI 味有自己的實測報告（`docs/humanizer-tw-eval-2026-06.md`），量的是抓到率和誤殺率 [1]
- 防誤殺寫得很細：「不要替換合法台灣用語」「保守改寫，不要重寫整句」「看 cluster，不看單點」；程式碼、檔名、URL、數字等「保護項先圈再改」[2]

**good-writing-tw** 管節奏和贅字，逐條的評估見「good-writing-tw 逐條評估」一節。

### acchuang/zh-tw-humanizer

- **作者、授權**：acchuang，MIT [5]
- **版本**：`3f3c9b632543`（2026-11-27，1.11.0）[5]
- **來源**：README 寫以英文維基百科〈Signs of AI writing〉和中文維基百科〈AI生成文的特徵〉為基礎；兩岸用語參考教育部《國語辭典簡編本》的「兩岸常用詞語對照表」和維基百科〈漢語地區用詞差異列表〉；翻譯腔引余光中〈怎樣改進英式中文？〉（轉引自知乎）[6]
- **管什麼**：62 個 AI 寫作模式、183 組兩岸用語、場景力度表、保護清單、交稿前的機械清單、標註模式；附 `scripts/check.py`，`--source` 比對原稿和完稿「遺失或新增的事實」（沒有執行，只讀了 README 的說明）[6]

和這次的問題有關的條文：

- 場景力度：「論文／新聞稿／法律｜輕｜書面語是對的，只清最明顯的 AI 痕跡」；「判斷原則：正式文體改輕，口語文體改重；保真永遠優先於去味」[7]
- 模式 32「書面腔指示詞（該、其、此、本）」：「AI 用『該公司』『其產品』『此舉』『本店』撐書面感。台灣人日常寫作用『這家』『它的』『這件事』『這間店』」[7]。這一條沒有例外，專案擁有者要的「本說明」「本網站」會被它改掉
- 模式 8「概念名詞化」、模式 30「冗餘書面詞」（進行、相關、有效……），和「人類寫作的特徵」裡的「人寫『用』『寫』『看』，AI 愛『運用』『撰寫』『審視』」[7]：都往樸素的動詞推
- 反方向的保護：模式 33「法規、公文、技術規格的被動句是慣用寫法」；檢測指引「論文、新聞稿、公文用書面語是對的」「不要因為『彙整』『脈絡』聽起來難就換掉」；「規則腔：改寫過頭會長出新的破綻：句句都短、句句口語……整篇工整得像在填表」[7]
- 不捏造與語意保真：「原句的否定、條件、歸因、因果與時間順序同樣不能改寫走樣」；「條款的白話解讀……條款照引，不要翻譯；你的白話版跟原條款差一個字，責任範圍就不一樣了」[7]

### leoluyi/skills：humanizer-zh、avoid-china-writing、formal-doc-structure、plain-speak

- **作者、授權**：Lu Yi（leoluyi），MIT [8]
- **版本**：`8a85670f1554`（2026-09-08）[8]
- **格式**：每個 skill 有 `agents/openai.yaml`、`evals/`，frontmatter 標 `agentskills_spec: "1.0"`；`formal-doc-structure` 設了 `disable-model-invocation: true` [9]

四個和寫作有關的 skill 分工清楚：`humanizer-zh` 去 AI 味（不降低技術程度），`avoid-china-writing` 去陸用語，`formal-doc-structure` 寫台灣企業的內部正式文件，`plain-speak` 把技術內容翻成非技術讀者懂的白話 [8]。

- `humanizer-zh` 的 `references/zh-rules.md` 有 47 條規則，每條分「抓」「保留」和一組前後對照，例句「都是為了說明而寫的合成例子」[10]。其中三條正好對上專案擁有者的例子：
  - **口語化萬能詞**：「單音節萬用動詞代替具體動作——補／撐／擋／頂／串／接／拉／掛／走一遍——拿掉受詞之後仍有三種以上互斥讀法」；保留「真正的聊天／casual 語域；固定技術搭配」[10]
  - **過度簡寫**：「名詞截成單字……名詞片語代替動詞、句子成分缺失」；保留「公文與法律的標準句架，其密度是體裁正確」[10]
  - **語體漂移**：同一句想當條列的標題又想當完整的句子，「兩邊都沒站穩」[10]
- `humanizer-zh` 對 README、ADR、API 文件的情境（`docs`）是「clarity over voice」[11]
- `formal-doc-structure` 的 `references/language.md` 給台灣企業公文的段落句型：「本文件用於說明……，作為後續……之依據」「本案預計透過……方式辦理」，偏好詞「規劃、執行、檢核、驗收、承辦單位……」[12]。語體就是專案擁有者例句的那一種。但它也規定「Avoid negative framing（不建議…、不宜…、不是…而是…）」[12]，隱私權說明大部分是「不收」「不會」的否定句，這一條不能照搬
- `plain-speak` 的觸發詞是「白話文」「翻成人話」「講人話」[13]，方向和這次的需求相反

### 其他找到的

| repo | 作者、授權、最後更新 | 內容 | 備註 |
|---|---|---|---|
| `Raymondhou0917/speak-human-tw` [14] | Raymond Hou，MIT，2026-11-28（1.4.0，`49c480e2a66f`） | 「說人話」：38 種 AI 痕跡、中國用語、半形標點；五種情境的力度表（社群、電子報、銷售頁、客服信、辦公文書） | 1200 多顆星，這一類裡最多人用。情境表沒有法律或政策文件 |
| `kevintsai1202/Humanizer-zh-TW` [15] | kevintsai1202，MIT，2026-09-25（`e2cb6172c926`） | 去 AI 味，另有清隱形字元的子 skill | 寫明「商務、學術和事實性文字：保留必要的正式程度、歸因、限定和論證結構，不強行口語化。被動句、四字格和名詞化表達可以符合這些文體」「正式語境下，『進行』可以自然存在」 |
| `BlekZz/Toolkit_Humanizer_Zh-TW` [16] | BlekZz，MIT，2026-11-27 | 台灣職場寫作：客服、報告、SOP、公告、行銷 | 公告那份參考強調時間和確定程度照來源、不把修復時間寫成新的對外承諾，和隱私權說明的需求接近；0 顆星 |
| `yelban/humanizer.tw` [17] | yelban，**沒有授權檔**，2026-01-29 | aeopress humanizer-tw 的前身 | 沒有授權，不能改編 |

GitHub 搜尋 repo 用過的關鍵字：`good-writing-tw`、`good-writing-zh`、`humanizer zh-TW`、`zh-tw skill writing`、`繁體中文 skill`、`台灣 寫作 skill`、`zh-tw copywriting`、`校對 skill`、`speak-human-tw`、`humanizer-zh-TW`。另外有幾個 fork 或包裝（`open-bbug/humanizer-zh-TW`、`slivenred/humanizer-zh-TW-Pro`、`tentenco/Better-Humanizer-zh-TW`、`rufushsu9987/humanizer-zh-tw-plugin`、`idappleilike3/humanizer-zh-tw-pro`），從 repo 說明看都是去 AI 味的 skill，沒有逐一讀。`gh search code` 找 `SKILL.md` 裡的「繁體中文 台灣」沒有結果。沒有找到以「正式文件的語體」或「法律、政策文件」為主題的中文 skill。

### 比較表

| | 主軸 | 對正式文體 | 規則的出處 | 對「過度白話」 | 能怎麼用 |
|---|---|---|---|---|---|
| aeopress humanizer-tw | 去 AI 味、兩岸用語 | 停用口語化，但照樣刪「其、之、予以」 | 作者的清單；有自己的實測 | 會加重（書面語 → 口語表） | 只參考：防誤殺、保護項、三段輸出 |
| aeopress good-writing-tw | 節奏 | 技術文件保守模式 | Paul Graham、余光中、王鼎鈞；數字是自訂的 | 看不到這個問題；有方向的規則會加重（拆短句、刪「進行」、強動詞） | 改編：三連「的」、氣口、輸出格式、雙向回掃 |
| acchuang zh-tw-humanizer | 去 AI 味、兩岸用語、保真 | 「書面語是對的」「改輕」 | 維基百科的 AI 特徵條目、教育部兩岸對照表 | 一半一半：模式 32 會加重；規則腔、保真對得上 | 改編：保真、保護清單、事實比對 |
| leoluyi humanizer-zh | 去 AI 味 | `docs` 情境：清楚優先 | 合成例句；有 evals | 對得上：口語化萬能詞、過度簡寫、語體漂移 | 改編：這三條規則的形狀 |
| leoluyi formal-doc-structure | 台灣企業的內部公文 | 這就是它的語體 | 作者整理 | 對得上：句型 | 參考：句型；否定句那條不能用 |
| leoluyi plain-speak | 技術翻白話 | 不適用 | — | 方向相反 | 不用 |
| speak-human-tw | 去 AI 味（說人話） | 辦公文書「中」力度 | 作者的清單 | 定位會加重 | 只參考 |
| kevintsai Humanizer-zh-TW | 去 AI 味 | 「不強行口語化」 | 作者的清單 | 對得上一條 | 參考 |

共同的盲點：**沒有一個把「語體太低」當成問題**。對照表都是單向的（書面 → 口語、名詞 → 動詞、長 → 短），正式文體只是某條規則「不用改」的例外。

### 哪些規則會加重問題

照專案擁有者的例子，會把「本說明介紹……」改回「這份說明講……」的規則：

- aeopress `dictionary.md`「書面語 → 口語」：此、該 → 這、這個；之 → 的；予以 → 給 [3]
- acchuang 模式 32：「本店」→「這間店」這一類 [7]
- aeopress good-writing-tw「刪贅字（進行／實施／加以）」「還原強動詞」「拆長句」[4]，acchuang 模式 30「冗餘書面詞」[7]：會把「如何蒐集、使用、公開及保存資料」這種並列的書面句拆成幾個短的動詞句
- acchuang「人類寫作的特徵」的樸素動詞 [7]：會把「產生」換回「簽出來」、「蒐集」換回「拿」

### 對得上的規則

- 口語化萬能詞 [10]：privacy.md 的「拿」「記」「送」「放」「丟」「管」就是這種用法（「維護者不拿的」「維護者的後台不記」「停下或完成就丟」「維護者管不到」）
- 過度簡寫 [10]：「名詞片語代替動詞、句子成分缺失」對上「卡片簽出來的內容」「計數一筆一筆的內容」
- 規則腔 [7]：「句句都短、句句口語……整篇工整得像在填表」
- kevintsai：「被動句、四字格和名詞化表達可以符合這些文體」[15]

### 可以借的機制

- **保護清單**（aeopress [2]、acchuang [7]）：數字、日期、專有名詞、引文、承諾和條款先圈出來不動。隱私權說明的「31 天」「7 天」「永久」、欄位清單、ADR 編號都屬於這一類
- **語意保真**（acchuang [7]）：否定、條件、歸因、因果、時間順序不能改走樣。這就是 Fact Review Agent 要守的事
- **標註模式**（每一個 repo 都有）：只列問題、不改稿。Editorial Agent 可以先出清單，由人或撰稿的 agent 決定改不改
- **事實比對**（acchuang `check.py --source` [6]）：原稿和完稿逐項比對數字、專有名詞。這個專案的事實來源不只是原稿，還有程式碼和 ADR，比對的對象要加上它們

## 權威規範

| 來源 | 發布、版本 | 授權 | 管什麼 | 能當依據到什麼程度 |
|---|---|---|---|---|
| 《個人資料保護法》[36] | 法務部全國法規資料庫，修正日期民國 114 年 11 月 11 日；頁面註明部分條文尚未生效 | 法律條文 | 第 2 條用詞定義、第 3 條當事人權利、第 8 條告知事項 | 隱私權說明的法定用語和告知事項清單。不規定語氣 |
| 隱私權政策實例：行政院全球資訊網 [37]、數位發展部政府資料開放平臺 [38] | 兩頁都沒有日期 | — | 實際的句式 | 最接近「台灣正式公開文件」的語料。是機關網站，不是民間網站；民間大型網站的實例這次沒有查 |
| 行政院《文書處理手冊》[32] | 中華民國 112 年 9 月版；讀的是屏東科技大學轉載的 PDF | 手冊裡沒有看到 | 公文的格式、用語、稱謂；附錄有〈法律統一用字表〉 | 公文的用語和自稱（「本」）。寫的是機關公文，不是網站 |
| 《公文程式條例》第 8 條 [31] | 全國法規資料庫 | 法律條文 | 「公文文字應簡淺明確，並加具標點符號。」 | 只有一句原則 |
| 《政府網站服務管理規範》[33] | 113 年修訂版；主管機關已從國發會移到數位發展部；新版還在草案 | 未查 | 政府網站的版面、內容、無障礙 | 用詞一致、術語加註。對民間網站沒有拘束力 |
| 教育部《重編國語辭典修訂本》[26][27] | 臺灣學術網路第六版 | 創用 CC 姓名標示－禁止改作 3.0 臺灣 [28] | 字義、字形、例句 | 能查詞義；**沒有語體標記**，查不出「蒐集」比「收集」正式 |
| 教育部〈重訂標點符號手冊〉修訂版 [29] | 頁面沒有寫修訂版的公布年份 | 未查 | 15 種標點的形式、位置、用法 | 只管標點；沒有中英文之間空格的規定 |
| 國家教育研究院樂詞網 [30] | 2026-11-05 新增法律名詞 | 政府網站資料開放宣告（註明出處即可改作） | 學術名詞、英文術語的中文譯名 | 只管譯名 |
| Microsoft 繁體中文（台灣）Style Guide [34] | PDF 修改日期 2024-09-05 | 沒有看到 | 軟體介面的語氣、稱謂、排版 | 刻意偏口語（見下），適用軟體介面，不適用隱私權說明 |
| MozTW 的 Mozilla 正體中文規範 [39] | 最後一次提交 2022-08-29 | CC BY 4.0 | 翻譯的稱謂、空格、標點 | 只管翻譯和排版 |
| `sparanoid/chinese-copywriting-guidelines` [35] | 最後一次提交 2023-08-09 | MIT | 中英文之間空格、全形標點、數字半形 | 只管排版；作者自己寫「爭議」一節「略帶有個人色彩」；正體版的範例用了「數據」 |

### 個資法的法定用語

第 2 條 [36]：

> 三、蒐集：指以任何方式取得個人資料。
> 四、處理：指為建立或利用個人資料檔案所為資料之記錄、輸入、儲存、編輯、更正、複製、檢索、刪除、輸出、連結或內部傳送。
> 五、利用：指將蒐集之個人資料為處理以外之使用。
> 九、當事人：指個人資料之本人。

第 3 條列的權利是「查詢或請求閱覽」「請求製給複製本」「請求補充或更正」「請求停止蒐集、處理或利用」「請求刪除」[36]。privacy.md 第 14 段「查詢、閱覽、複製、補充更正、停止蒐集處理利用、刪除的權利」照的就是這一條。頁面上的文字裡「蒐集」只出現在這一句；第 10、14 段另有「停止處理」，其餘的地方都用「拿」「記」「收到」。

第 8 條第 1 項的告知事項：「一、公務機關或非公務機關名稱。二、蒐集之目的。三、個人資料之類別。四、個人資料利用之期間、地區、對象及方式。五、當事人依第三條規定得行使之權利及方式。六、當事人得自由選擇提供個人資料時，不提供將對其權益之影響。」[36] 這六項可以當隱私權說明的資訊架構清單。

要注意：「蒐集」「處理」「利用」是有法律定義的詞。寫「我們不蒐集身分證字號」等於用法律的定義描述自己做了什麼、沒做什麼；IP 位址、過卡裝置編號算不算個人資料，是法律判斷，不是這份研究的範圍。用了這些詞，Fact Review Agent 要能核對每一句是否成立。

### 政府網站隱私權政策的句式

行政院全球資訊網的開頭 [37]：

> 感謝您光臨「行政院全球資訊網」（以下簡稱本網站），為了幫助您瞭解本網站如何蒐集、應用及保護您所提供的個人資訊，請您務必詳細閱讀下列資訊：

同一頁的「單純在本網站的瀏覽及檔案下載行為，本網站並不會蒐集任何有關個人的身分資料。」[37]

數位發展部政府資料開放平臺 [38]：開頭「數位發展部（以下簡稱本部）……提供政府資料開放平臺（以下簡稱本平臺）」；「我們會保存您的通訊紀錄，僅作為與您聯絡之用」；「本平臺絕不會任意出售、交換、或出租任何您的個人資料」。

看得到的句式：

- 先用「（以下簡稱本網站）」定義自稱，之後寫「本網站」；同一份政策裡「本平臺」和「我們」並用 [38]
- 「如何蒐集、應用及保護」這種並列動詞加「及」[37]，和專案擁有者的「如何蒐集、使用、公開及保存資料」是同一個句型
- 否定句寫成「本網站並不會蒐集」[37]
- 稱讀者「您」
- 也有原則 3 不允許的寫法：「絕不會任意出售」[38]。能借的是句式，不是承諾的強度

### 官方規範其實也要求簡明

- 《公文程式條例》第 8 條：「公文文字應簡淺明確」[31]；《文書處理手冊》十六之（一）「文字使用應儘量明白曉暢，詞意清晰」，「一致：機關內部各單位撰擬文稿，文字用語、結構格式應力求一致」；對人民的公文「自稱『本』」；〈法律統一用字表〉「蒐集」用「蒐」不用「搜」[32]
- 《政府網站服務管理規範》參考指引 2.1：「內容用詞應使用一致的詞語來撰寫」「避免使用罕見或艱澀的字詞」「專門術語應加註說明，或以使用者習慣的語言撰寫，再將專門術語附加於後」；8.3「使用簡單易懂的文字用語」；9.2「使用網站流量統計分析技術應注意使用者隱私，不得蒐集與使用者身分連結的特定使用狀態資訊」[33]（這裡把網站的計數叫「流量統計」）
- Microsoft 的指南刻意偏口語：「Use language that resembles conversation observed in everyday settings as opposed to the formal, technical language that is often used for technical and commercial content」「Microsoft voice avoids an unnecessarily formal tone」，但「Always use the polite form 您」[34]。它的規範性參考是《重編國語辭典修訂本》和《成語典》，標點手冊只是參考 [34]
- MozTW 也用「您」：「一般情形下使用敬語『您』……產品內仍應使用『您』」[39]

所以「簡單」本身不是問題，官方的規範都要簡單。專案擁有者的改寫和官方實例的共同點是**固定的搭配和句型**（介紹＋說明、蒐集＋資料、透過＋提供服務、以下簡稱、並不會），以及讀者熟悉的名詞（使用統計、紀錄、簽章），不是比較難的字。目前沒有一份官方規範列出這些搭配；能當依據的是法條用語和實例語料，其餘要自訂。

## 專案現有規範裡的原因

下面每一條單獨看都有理由（多半來自原則 3「不說得比實際多」和讓第一次來的人看得懂），合起來會推出專案擁有者舉的那幾句。

| 條文 | 位置 | 會推出什麼 | privacy.md 裡的例子 |
|---|---|---|---|
| 「指經營的人寫『維護者』，不寫『我們』」 | `docs/design/principles.md:168`；`design/copy/privacy.md:6`「經營網站的人寫『維護者』，不寫『我們』」；`GLOSSARY.md`「維護者」_Avoid_：「我們（指經營的人時……）、官方、平台」 | 每一句的主詞都是人（維護者），不能寫「我們」「本網站」；於是有「維護者的後台」「維護者不拿的」 | 頁面上的文字裡「維護者」出現 36 次、「我們」1 次（「Cloudflare 替我們送出網站」，本身和第 6 行的規定衝突） |
| 「做不到的事、收不回的事……用他第一次看就懂的話」 | `docs/design/principles.md:16`（底線 4） | 避開「蒐集」「利用」這類法律和公文用語，換成「拿」「用」 | 「這份說明講 iamreal.tw 拿到什麼、公開什麼、不拿什麼」 |
| 「畫面上的詞要讓第一次看的人就懂。我們內部的稱呼換成讀者的說法」 | `docs/design/principles.md:168` | 「讀者的說法」被理解成口語 | 「Cloudflare 替我們送出網站」 |
| 「用最少的字」「字越少越好」 | `docs/design/principles.md:32`（原則 1）、`:139`（島民證明的頁面） | 省掉量詞、受詞、連接詞，用名詞片語代替句子 | 「計數一筆一筆的內容留 31 天」「成功的另外記它是證明紀錄的第幾筆」 |
| 「第一層的畫面只用這幾個詞：宣告、過卡、島民證明……」 | `docs/design/principles.md:167` | 名詞固定在幾個自造的詞，句子只能用一般動詞把它們串起來 | 「頁面和 app 會自己向維護者的後台送出計數」 |
| `GLOSSARY.md` 的 _Avoid_ 清單 | 「計數」_Avoid_：追蹤、埋點、事件；「連線紀錄」_Avoid_：日誌、存取紀錄、log；「重驗」_Avoid_：查驗、稽核；「驗證」不拿來形容帳號或人 | 一般讀者熟悉的說法（使用統計、存取紀錄、獨立驗證）都被排除，只剩自造的詞 | 「任何人都能重驗」「計數的內容只能是事先定好的代號」 |
| 「這個風險要在持卡人過卡之前用白話講清楚」「一句白話」 | `docs/adr/0004-scoped-ids-and-proofs-are-public.md:24`、`docs/adr/0026-rate-limiting-in-three-layers.md:61` | 「白話」寫進了 ADR；讀 ADR 的 agent 可能把它當成全站的語體 | — |
| 「這裡的原則多半是在說『不要做什麼』」 | `docs/design/principles.md:5` | 規範以禁止為主，沒有正面描述目標語體。`writing-for-agents` 提醒，只寫禁止會讓被禁止的行為更容易出現，應該寫出正面的目標 [19] | — |
| 字型子集 | `design/fonts/README.md`：子集收 `design/copy/` 的每一個字，`worker/` 的 `test/font.test.ts` 檢查 | 不是寫作規範，但 agent 會為了不重切子集而換字：提交 `c49b0128`「第 12 段的當機報告改寫成『同意分享的人』（字型的子集沒有『診』）」；#558 的驗收條件「『維』『護』本來就在字型子集裡，不重切子集」[18] | 「當機報告只來自在手機設定裡同意分享的人」 |
| 規範本身的文體 | `CLAUDE.md`、`docs/design/principles.md`、`GLOSSARY.md`、`CONTRIBUTING.md` 都用同一種很短、很口語的句子（「這一份」「那一頁」「講哪幾件事」） | 推測：agent 會模仿 context 裡的文體。這一點沒有實驗，只是觀察。subagent 預設也會載入這些 `CLAUDE.md`（見下一節）[22] | — |

規範之間也不一致：`docs/design/principles.md:168` 寫「服務自稱寫『我們』」，`privacy.md:6` 寫「不寫『我們』」；`design/copy/faq.md` 用了 10 次「我們」（例如第 136 行「我們無法判斷證明是否為持卡人產生」），隱私權說明幾乎全用「維護者」。「營運者」改叫「維護者」是 2026-11-28 的 #558 [18]。

**privacy.md 裡同類的句子**（不改，只列出來；括號是對上的模式）：

- 「拿這些，是為了維持一份任何人都能重驗的公開的證明紀錄」（萬用動詞「拿」；「的公開的」兩個「的」相連）
- 「下面這些只在你的裝置上用，不會送給維護者」（「這些」沒有中心語）
- 「它用過的廢止清冊的版本號，用來確認下次拿到的清冊不比這次舊」
- 「一次過卡，維護者收到下面這些，寫進公開的證明紀錄」
- 「成功的另外記它是證明紀錄的第幾筆」（「成功的」沒有中心語）
- 「它自己留著連線的資料 31 天……那一份不是每個請求都有」（「那一份」指什麼不清楚）
- 「iamreal.tw 整個放在 Cloudflare 上」「維護者管不到」
- 「不放 cookie」（沒有主詞）
- 「為了知道網站和 app 哪裡不好用」
- 「嘗試編號：一次過卡一個，停下或完成就丟」
- 「所以維護者認不出一個月以前的你」
- 「造訪編號連得起來的，只有同一個分頁幾分鐘內的請求」
- 「被打開幾次、按了幾次『下載 app』、從它開始了幾次過卡」
- 「只拿掉帳號名稱也沒有用：證明是對著帳號名稱算的，把猜的名稱代進去驗證，就找得回來」
- 「沒有證明的刪除，任何人冒充持卡人，就能讓別人的紀錄消失」（主語不清楚）
- 小標「留在你裝置上的」「送出、而且公開的」「維護者不拿的」（「的」字結構當標題，沒有中心語）
- 「信和你的信箱位址留在維護者的信箱（Gmail）裡」

同一頁也有正式語體的句子：第 14 段「個人資料保護法給你查詢、閱覽、複製、補充更正、停止蒐集處理利用、刪除的權利」照的是法條的用語。一頁裡兩種語體並存。

## project skills 與多 agent 的做法

### 官方文件說能怎麼做

**Skills** [21]：

- project skill 放 `.claude/skills/<skill-name>/SKILL.md`，「Commit it so your team gets it too」。同名時「Enterprise over personal, and personal over project」：使用者自己 `~/.claude/skills/` 裡同名的 skill 會蓋過專案的；plugin 的 skill 有命名空間（`/plugin-name:skill-name`），不衝突
- frontmatter 和這次有關的欄位：`description`（和 `when_to_use` 合計「truncated at 1,536 characters in the skill listing」）、`disable-model-invocation`（true 時「Claude can't invoke the skill on its own」）、`user-invocable`（false 時只有 Claude 能叫）、`allowed-tools`、`model`、`context`（「Set to `fork` to run in a forked subagent context」）、`agent`（`context: fork` 時用哪一種 subagent）、`arguments`、`argument-hint`
- 同目錄的其他檔：「Skills can include multiple files in their directory. This keeps `SKILL.md` focused on the essentials while letting Claude access detailed reference material only when needed」；「Keep `SKILL.md` under 500 lines」
- `context: fork`：「Claude Code starts a new subagent of the type set in the `agent` field and gives it the skill content as its prompt. The subagent doesn't see your conversation history」
- `` !`command` `` 在 skill 內容送給 Claude 之前先執行，用輸出取代那一行（例如先放進 `git diff`）；`$ARGUMENTS` 是呼叫時帶的參數

**Subagents** [22]：

- 放 `.claude/agents/<name>.md`，範圍是目前的專案；frontmatter 加 Markdown 的 system prompt
- `tools` 不填就繼承全部；`model` 可填 `sonnet`、`opus`、`haiku`、`fable`、完整的模型 ID 或 `inherit`，不填時「runs on the same model as the conversation that starts it」
- `skills`：「The full skill content is injected, not only the description」，最多 32 個；這個欄位「controls which skills are preloaded, not which skills the subagent can access」
- 「Each subagent starts with a fresh, isolated context window. It doesn't see your conversation history, the skills you've already invoked, or the files Claude has already read」
- 預設會載入主對話載入的每一層 `CLAUDE.md`（包括 `CLAUDE.local.md`）；`omitClaudeMd: true` 讓它不帶使用者、專案、本機的 `CLAUDE.md`（v2.1.271 起）
- 「By default, a subagent can spawn subagents of its own, up to three layers below the main conversation」；從 `tools` 拿掉 `Agent` 就不能再開。同時最多 20 個

**審查者** [23]：

- 「`/code-review` reviews the diff in a fresh subagent that never saw your conversation. It isn't swayed by the reasoning that produced the code」
- 「A fresh reviewer does help, because it hasn't seen your reasoning, which is a different thing from delegating」
- 只讀的審查者：「Give a custom subagent in `.claude/agents/` only `tools: Read, Grep, Glob`. Now it's a reviewer that can't edit anything, and that limit is enforced by Claude Code rather than requested in a prompt」
- 「A reviewer that's asked to find problems will always find *something*. If you fix every finding, you end up with extra abstraction layers」：叫審查者找問題，它一定找得到，所以要限定範圍

**Agent Skills 開放標準**：Anthropic 發布，2026-10-22 捐給 Agentic AI Foundation，「Engineers from Anthropic, Google, OpenAI, and other companies will maintain the standard as individuals」[25]。規格的 frontmatter 只有 `name`（最多 64 字元）、`description`、`license`、`compatibility`、`metadata`、`allowed-tools`（標 Experimental）[24]；`disable-model-invocation`、`context`、`agent` 是 Claude Code 自己加的 [21]。leoluyi 的 skill 標的就是這份規格 [9]。

### 現成範例的形狀

- **`code-review`**（`mattpocock/skills`，MIT）[20]：兩個軸（Standards、Spec）各開一個 subagent 平行跑，主對話彙整。幾個做法可以照搬：開 subagent 之前先確認輸入有效（「A bad ref or empty diff should fail here, not inside two parallel sub-agents」）；subagent 看不到 skill，規則要「pasted in full」進它的 prompt；每個發現要引出依據的規則（檔案和條文）；分「hard violations」和「judgement calls」；限字數；彙整時「Do **not** merge or rerank findings」，兩軸並排
- **`writing-for-agents`**（同一個 repo）[19]：寫正面的目標而不是禁止（「Prompt the **positive**」）；同一個意思只放一個地方；步驟要有能檢查、而且要求逐項完成的完成條件；只有人會呼叫的 skill 設 `disable-model-invocation`；**兩個只有人會呼叫的 skill 都要用的參考資料，不能放在任何一個 skill 裡**，要放在 skill 系統外面的普通檔案
- **`teaching-review`**（專案擁有者本機的使用者層級 skill，沒有公開網址）：一份固定的「smell」清單對整份稿逐條走過，每一條回報有沒有命中（「Every smell checked, every hit reported」），發現照代價排序（先讓讀者做錯事的，再讓讀者卡住的，最後只是讓讀者變慢的），回報格式固定。Editorial Agent 的審查可以是這個形狀：清單換成語體和搭配的問題

### 流程設計的選項

三個 agent 的分工照專案擁有者的描述。差別在 Editorial Agent 只標註還是直接改，以及 Fact Review Agent 看的是哪一版。

**A. 依序，Editorial 直接改寫**：撰稿 → 編輯改寫 → 事實審查比對初稿、改寫稿和程式碼。

- 好處：和專案擁有者描述的一樣；編輯可以動資訊架構
- 取捨：改寫最容易改掉承諾（「不拿」改成「不蒐集」就換上了法律定義）；事實審查要同時看三份；發現問題要回到編輯或撰稿，可能來回好幾輪

**B. 依序，Editorial 只標註**：撰稿 → 編輯列出問題和建議的寫法（標註模式）→ 撰稿的 agent 照建議改 → 事實審查只比對最後的 diff 和程式碼。

- 好處：只有一個 agent 動檔案；事實審查只看一版；編輯可以設成只讀（`tools: Read, Grep, Glob`），由 Claude Code 強制 [23]
- 取捨：多一輪；撰稿的 agent 可能不照建議改

**C. 兩軸平行審查一份完成的 diff**（`code-review` 的形狀）：誰寫的都可以（人、撰稿的 agent），寫完由主對話同時開「語體」和「事實」兩個只讀的 subagent，兩份回報並排。

- 好處：兩個審查彼此獨立；同一個 skill 也能在審外人改 `design/copy/` 的 PR 時用
- 取捨：不含撰稿；編輯和事實的建議可能衝突（例如編輯建議「使用統計」，事實審查說 `GLOSSARY.md` 叫「計數」），要由人決定

不論哪一種，查到的幾件事會影響做法：

- **參考資料放哪裡**：目標語體、搭配的對照表（專案擁有者的 9 組可以當第一批）、個資法用語、`GLOSSARY.md` 的詞和對外的寫法。撰稿和編輯都要用；照 [19]，兩個只有人會呼叫的 skill 共用的參考要放在 skill 外面，例如 `docs/design/` 底下
- **規則要寫成正面的目標** [19]：第三方的規則幾乎都是禁止，而且禁的方向和這次需要的相反
- **編輯要不要帶 `CLAUDE.md`**：subagent 預設載入 `CLAUDE.md` [22]，而 `CLAUDE.md` 和設計原則本身就是很口語的文體；`omitClaudeMd: true` 可以拿掉，但硬限制也一起拿掉了。事實審查應該帶著
- **事實審查的依據已經有一半**：privacy.md 每一段下面都寫了「依據：ADR-……」和程式的檔名（例如第 5 段的「依據：ADR-0022……」、第 3 段的 `web/src/storage.ts`），事實審查可以從這些出發
- **改字會牽動程式**：畫面逐字照 `design/copy/`，測試讀它比對畫面（`CONTRIBUTING.md`「畫面上的字」）；`worker/src/pages/privacy.ts` 照 privacy.md 每段下面的說明加粗、加連結，改到連結的字，程式也要改；新的字要重跑 `design/fonts/subset.sh`
- **要不要做評測**：acchuang 和 leoluyi 都附了 evals [6][8]。專案擁有者的 9 組對照可以當最小的評測：拿原文給 Editorial Agent，看它改出來的是不是往右欄走
- **第三方內容的授權**：aeopress 的寫作內容是 CC BY 4.0，改編要保留歸屬聲明 [1]；其他是 MIT，複製大段要附授權聲明；`yelban/humanizer.tw` 沒有授權檔，不能改編 [17]；教育部辭典是「禁止改作」，可以引用不能改寫 [28]

## 待專案擁有者決定的問題

1. **目標語體分不分文件**：隱私權說明、README、設計文件用書面的正式語體，過卡畫面和首頁維持現在的寫法？還是全部一起改？哪些檔屬於哪一種
2. **自稱**：「我們」「本網站」「維護者」各在什麼時候用。`principles.md:168` 和 `privacy.md:6` 現在互相衝突
3. **稱呼**：「你」還是「您」。政府實例、Microsoft、MozTW 都用「您」[34][37][39]，`principles.md:165` 定的是「你」
4. **`GLOSSARY.md` 的詞和對外的寫法誰優先**：計數／使用統計、重驗／獨立驗證、連線紀錄／存取紀錄。是在 `GLOSSARY.md` 加「對外的寫法」，還是維持只用定義過的詞
5. **要不要用個資法的法定用語**：「蒐集、處理、利用」帶著法律定義 [36]。用了，每一句都要能核對；要不要找懂法律的人看
6. **規則放哪裡**：改寫 `docs/design/principles.md`「文字的寫法」（照 `CONTRIBUTING.md`，改之前要先給維護者看文字），還是另開一份寫作規範，`principles.md` 只放指標
7. **第三方 skill**：自己寫、改編（附授權和歸屬），還是只參考
8. **Editorial Agent 只標註還是直接改寫**，以及流程選 A、B、C 哪一種
9. **範圍和順序**：先拿 privacy.md 試，還是一次涵蓋 `design/copy/` 全部
10. **字型子集**：要不要明文寫「需要新字就重跑子集，不為了子集換字」

## 來源

2026-11-28 讀。GitHub 的檔案讀的是各 repo 當天的 `HEAD`。

1. aeopress/writing-skills.TW，README.md（`5b8d1560bb87`）：<https://github.com/aeopress/writing-skills.TW>
2. 同上，`humanizer-tw/SKILL.md`：<https://github.com/aeopress/writing-skills.TW/blob/5b8d1560bb87/humanizer-tw/SKILL.md>
3. 同上，`humanizer-tw/references/dictionary.md`：<https://github.com/aeopress/writing-skills.TW/blob/5b8d1560bb87/humanizer-tw/references/dictionary.md>
4. 同上，`good-writing-tw/SKILL.md`：<https://github.com/aeopress/writing-skills.TW/blob/5b8d1560bb87/good-writing-tw/SKILL.md>
5. acchuang/zh-tw-humanizer（`3f3c9b632543`，LICENSE 為 MIT）：<https://github.com/acchuang/zh-tw-humanizer>
6. 同上，README.md：<https://github.com/acchuang/zh-tw-humanizer/blob/3f3c9b632543/README.md>
7. 同上，SKILL.md：<https://github.com/acchuang/zh-tw-humanizer/blob/3f3c9b632543/SKILL.md>
8. leoluyi/skills，README.zh-TW.md（`8a85670f1554`）：<https://github.com/leoluyi/skills>
9. 同上，`skills/formal-doc-structure/SKILL.md`：<https://github.com/leoluyi/skills/blob/8a85670f1554/skills/formal-doc-structure/SKILL.md>
10. 同上，`skills/humanizer-zh/references/zh-rules.md`：<https://github.com/leoluyi/skills/blob/8a85670f1554/skills/humanizer-zh/references/zh-rules.md>
11. 同上，`skills/humanizer-zh/references/review-criteria.md`：<https://github.com/leoluyi/skills/blob/8a85670f1554/skills/humanizer-zh/references/review-criteria.md>
12. 同上，`skills/formal-doc-structure/references/language.md`：<https://github.com/leoluyi/skills/blob/8a85670f1554/skills/formal-doc-structure/references/language.md>
13. 同上，`skills/plain-speak/SKILL.md`：<https://github.com/leoluyi/skills/blob/8a85670f1554/skills/plain-speak/SKILL.md>
14. Raymondhou0917/speak-human-tw，SKILL.md、`references/scenes.md`（`49c480e2a66f`）：<https://github.com/Raymondhou0917/speak-human-tw>
15. kevintsai1202/Humanizer-zh-TW，SKILL.md（`e2cb6172c926`）：<https://github.com/kevintsai1202/Humanizer-zh-TW>
16. BlekZz/Toolkit_Humanizer_Zh-TW，`skills/tw-work-writing/`：<https://github.com/BlekZz/Toolkit_Humanizer_Zh-TW>
17. yelban/humanizer.tw（repo 沒有授權檔）：<https://github.com/yelban/humanizer.tw>
18. iamreal-tw/iamreal #558「維護者：對外的字（網站、app、商店頁）改叫維護者」：<https://github.com/iamreal-tw/iamreal/issues/558>
19. mattpocock/skills，`skills/productivity/writing-for-agents/SKILL.md` 和 `SKILL-MECHANICS.md`（讀的是本機 plugin 快取的 1.3.1 版，MIT）：<https://github.com/mattpocock/skills>
20. 同上，`skills/engineering/code-review/SKILL.md`（1.3.1 版）
21. Claude Code Docs，Extend Claude with skills：<https://code.claude.com/docs/en/skills>
22. Claude Code Docs，Create custom subagents：<https://code.claude.com/docs/en/sub-agents>
23. Claude Code Docs，Best practices：<https://code.claude.com/docs/en/best-practices>
24. Agent Skills，Specification：<https://agentskills.io/specification>
25. Anthropic，Donating Agent Skills to the Agentic AI Foundation（2026-10-22）：<https://www.anthropic.com/news/donating-agent-skills-to-the-agentic-ai-foundation>
26. 教育部《重編國語辭典修訂本》，「蒐集」：<https://dict.revised.moe.edu.tw/dictView.jsp?ID=144284>
27. 同上，「收集」：<https://dict.revised.moe.edu.tw/dictView.jsp?ID=129945>
28. 教育部，辭典公眾授權網（頁面更新日期 115-10-1）：<https://language.moe.gov.tw/001/Upload/Files/site_content/M0001/respub/index.html>
29. 教育部〈重訂標點符號手冊〉修訂版（Big5 編碼，直接讀是亂碼，轉碼後才讀到）：<https://language.moe.gov.tw/001/upload/files/site_content/m0001/hau/haushou.htm>
30. 國家教育研究院樂詞網：<https://terms.naer.edu.tw/>；授權：<https://terms.naer.edu.tw/mysite/about/2/>
31. 《公文程式條例》第 8 條：<https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=A0030018&flno=8>
32. 行政院《文書處理手冊》（112 年 9 月版，屏東科技大學轉載）：<https://ga.npust.edu.tw/docfile/news/文書處理手冊(第7版).pdf>。彰化縣政府轉載的版本下載超過 120 秒，中止；行政院自己網站上的版本沒有找到
33. 《政府網站服務管理規範》參考指引（113 年修訂版）：<https://www.webguide.nat.gov.tw/guidelines/441/show>；原則二：<https://www.webguide.nat.gov.tw/guidelines/420/show>。附錄和 PDF 全文沒有讀
34. Microsoft，Chinese (Traditional) Localization Style Guide（PDF，讀了第 1 到 9、36 到 37 頁）：<https://download.microsoft.com/download/2/9/3/293e6d41-ba40-451b-a41e-94bdb6242ae3/zho-twn-StyleGuide.pdf>
35. sparanoid/chinese-copywriting-guidelines：<https://github.com/sparanoid/chinese-copywriting-guidelines>
36. 《個人資料保護法》（修正日期民國 114 年 11 月 11 日）：<https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=I0050021>
37. 行政院全球資訊網，隱私權及網站安全政策：<https://www.ey.gov.tw/Page/806F6058055F6695>
38. 數位發展部，政府資料開放平臺隱私權保護、使用及資訊安全政策：<https://data.gov.tw/privacy>
39. MozTW，Mozilla 正體中文規範：<https://github.com/moztw/styleguides/blob/master/docs/zh-TW/README.md>
40. aeopress/writing-skills.TW，`good-writing-tw/references/guide.md`：<https://github.com/aeopress/writing-skills.TW/blob/5b8d1560bb87/good-writing-tw/references/guide.md>
41. 同上，`good-writing-tw/docs/source.txt`、`good-writing-tw/docs/guide-en.md`：<https://github.com/aeopress/writing-skills.TW/tree/5b8d1560bb87/good-writing-tw/docs>
42. 同上，`good-writing-tw/` 的提交紀錄：<https://github.com/aeopress/writing-skills.TW/commits/main/good-writing-tw>
43. 同上，`MEMORY.md`（v1.2.0 的修改理由、觸發分流測試）：<https://github.com/aeopress/writing-skills.TW/blob/5b8d1560bb87/MEMORY.md>

讀不到的：

- 我的 E 政府（`www.gov.tw`）的隱私權政策：回 HTTP 403，沒有讀到內文
- 數位發展部〈政府數位服務指引〉（<https://moda.gov.tw/digital-affairs/digital-service/guide/382>）：讀到了，頁面上沒有寫作的條文
- 台灣民間大型網站的隱私權政策：這次沒有查
- Google Material 的繁體中文 UX 寫作教材只出現在搜尋結果，沒有讀
