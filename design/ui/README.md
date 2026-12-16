# design/ui

主站、管理後台、設計師後台共用的純 UI 元件（React、shadcn/ui、Tailwind）。

## 讓人檢查什麼

三站的同一種控制項長得一樣、操作方式一樣，而且元件只管畫面：不碰登入、請求、儲存、Worker 的綁定、過卡和 PIN。這些留在各站自己的程式裡。`test/imports.test.ts` 檢查元件只引用 React、shadcn/ui 的元件用到的套件（逐一列名：`class-variance-authority`、`clsx`、`tailwind-merge`、`lucide-react` 和 Radix 的個別元件 `@radix-ui/react-*`）和彼此，而且 `package.json` 的依賴就是這些、版本是精確的。

## 怎麼單獨執行

```sh
pnpm --dir design/ui run typecheck
pnpm --dir design/ui test
```

只跑一個檔：`node --experimental-strip-types --import ./jsx.ts --test test/<檔>.test.ts`；在 `worker/` 是 `--import iamreal-ui/jsx.ts`。

各站各自打包這裡的程式，這個目錄本身不建置。主站的訪客頁和管理後台的外框在伺服器上用 React 輸出 HTML（`worker/src/pages/react.ts`），不送 React 到瀏覽器；後台的帳號顯示管理等頁面和網頁的過卡頁在瀏覽器上跑 React（`worker/admin-ui/`、`web/src/ui/`）。

元件用到的 Tailwind class 由 `tailwind.ts` 編出：它從一個站的程式找出引用了哪些元件，只編那些元件的 class，用這裡的主題（`src/theme.css`）。主站的訪客頁由 `worker/scripts/ui-css.ts` 編進 `worker/site/pages.css` 最後的一段；管理後台由 `worker/scripts/admin-assets.ts` 編成 `worker/src/admin/utilities.ts`，接在管理後台的 `/admin/admin.css` 後面；設計師後台（設計師的頁面和審核頁）由 `studio/scripts/ui-assets.ts` 編成 `studio/src/ui-utilities.ts`，接在 `/studio.css` 和審核頁的 `/admin/admin.css` 後面。改了元件的 class 之後，跑一次這三支程式，和元件一起提交。網頁的過卡頁的建置（`web/vite.config.ts` 的 `sharedComponentsCss`）在每次建置時用 `tailwind.ts` 編 `web/src/ui/` 引用到的元件的 class，不必另外提交。

## 程式裡讀不出來的事

- 元件照抄 shadcn/ui 的 new-york-v4（`shadcn-ui/ui` 的 `c257f688cf4de7ec10cc1be84cad29cd4631182c`，`apps/v4/registry/new-york-v4/ui/` 下同名的檔）：`alert`、`badge`、`button`、`checkbox`、`dialog`、`field`、`input`、`input-group`、`label`、`native-select`、`radio-group`、`separator`、`textarea`，和 `sidebar` 的排版部分。import 改成 Radix 的個別套件（`@radix-ui/react-*`，不用整合包 `radix-ui`）和這裡的檔。照三站的規則，抄來的 class 改了這些，其餘照原樣：
  - `dark:` 開頭的 class：三站沒有深色模式
  - shadcn 的焦點樣式（`outline-none`、`focus-visible:ring-*`、`focus-visible:border-ring`）：沿用三站 3px 墨色的焦點框（`design/DESIGN.md`「無障礙」）。`outline-none` 留著會讓焦點框不見。文字欄位（`input`、`textarea`、`native-select`）照同一節的例外，和 `input-group` 一樣：聚焦時框變成墨色，外圍加一圈光暈
  - 只寫 `border` 的框加上 `border-border`：shadcn 靠 Tailwind 的基本樣式把框設成線的顏色，三站不載入那份基本樣式，沒有加的框會畫成字的顏色
  - 陰影（`shadow-xs`、`shadow-lg`）：三站用線分開，不用陰影
  - 動畫（`animate-in`、`fade-in-0`、`zoom-in-95` 和 `duration-200`、`transition-*`）：那些 class 要另一個套件 `tw-animate-css`，而且畫面不自己動（`design/DESIGN.md`「動態」）
  - 寬度斷點（`sm:`、`md:`）和 `field` 的 `responsive` 排法（容器查詢）：排版由頁面決定；元件只問一種寬度 `max-narrow:`，就是 `design/tokens.json` 的 `--breakpoint`（`src/theme.css`）
  - `dialog` 的遮罩改用墨色（`bg-foreground/50`，原本 `bg-black/50`），`badge` 的 `destructive` 字改用白（`text-primary-foreground`，原本 `text-white`）：顏色都從 `design/tokens.json` 來
  - `dialog` 的關閉按鈕（右上角的叉、`DialogFooter` 的按鈕）要頁面傳進字（`closeLabel`）才出現：畫面上的字都從 `design/copy/` 來，元件不寫字
  - 顏色、圓角、字型對到 `design/tokens.json` 的變數（`src/theme.css`）。shadcn 用到的其他名字（`card`、`secondary`、`border`、`destructive`、`sidebar-*`）也對到 token；`destructive` 是墨色：紅色是該做的事，不用來表示錯誤（`design/DESIGN.md`「顏色」）。字只有兩種粗細，shadcn 的 `font-medium`、`font-semibold` 都是標題的粗體。圓角只有一種
  - `sidebar` 只抄頁首、群組、群組標題、選單和選單的按鈕，不抄 `SidebarProvider`、`Sheet`、`Tooltip`、`useIsMobile` 和記住開合的 cookie：外框在伺服器上輸出，不送程式；手機選單用瀏覽器的 popover，讓鍵盤可關閉選單並把焦點還給開關。兩站共用 `desk` 的選取與滑過樣式，各自設定按鈕尺寸
  - 沒有抄 `spinner`：讀取中用文字說，不放會轉的圖示
- `button`、`input-group` 從 shadcn 改得比較多：
  - 按鈕拿掉 shadcn 的焦點樣式，沿用三站 3px 墨色的焦點框（`design/DESIGN.md`「無障礙」）
  - 輸入框的焦點照 `design/DESIGN.md`「無障礙」文字欄位的例外：外框改用 `focus-within`，聚焦時加深成墨色，外圍加一圈 `--frame` 的光暈；外框另外加 `outline-hidden`，系統的高對比模式拿掉光暈時，會改畫系統色的外框。shadcn 原本的 `outline-none` 在高對比模式下看不到焦點
  - 外框用 `span`，可以放在 `<p>` 或 `<label>` 裡，不加 `role="group"`；@ 那一格沒有 shadcn 點了就聚焦到輸入框的程式：訪客頁由伺服器輸出，不送程式
  - 按鈕的 variant 和尺寸照三站現有的按鈕規則（`src/button.tsx` 的註解寫了對應哪一條），外觀相同。沒有 `whitespace-nowrap`：原本的按鈕字太長時會換行。`outline` 和 `sm` 是後台用的：細灰框的次要按鈕，34px 高，窄螢幕 44px
  - 連結做成按鈕的樣子：用 `buttonVariants()` 的 class 套在 `<a>` 上，或照 shadcn 用 `asChild`。每個 variant 都自己設定字色、hover 時的字色和底線；`hover:` 是一般的 `:hover`，不像 Tailwind 那樣包在 `@media (hover: hover)` 裡（`src/theme.css`）。這樣手機點過連結之後，頁面上 `a:hover` 的顏色也不會透出來
  - 外距、寬度和手機版的排版由頁面決定，元件不帶。例如 `.button` 的 `margin: 4px 0 2px`、手機上大按鈕的滿版寬度
  - 沒有前綴的文字框：用 `InputGroup` 包 `InputGroupInput`，不放 `InputGroupAddon`。外框、焦點和錯誤的樣子都相同
- 元件照 shadcn/ui 寫成 `.tsx`。Node 讀不了 JSX，所以 `jsx.ts` 在 Node 載入 `.tsx` 時用 esbuild 轉成 JavaScript，React 用 automatic runtime，和兩個 Worker 的建置相同。凡是會載入 `.tsx` 的測試和程式，都要加上 `--import iamreal-ui/jsx.ts`：`worker/` 的 `pnpm test`、CI 的 worker 測試，和這個目錄自己的測試。只有這幾處要記得加，換來的是能照抄 shadcn 的原始碼
- 元件的 class 寫在雙引號的字串裡：`tailwind.ts` 只從雙引號的字串找 class，`worker/test/style-sheet.test.ts` 檢查一個站用到的元件，每個 class 都編出了規則。主題沒有的值（例如字重）要先加進 `src/theme.css`，否則 Tailwind 什麼都不編
- Tailwind 編出的 CSS 沒有再轉譯：高對比模式的那條外框寫成巢狀的 `@media`，不支援 CSS 巢狀的舊瀏覽器只少了這條外框，其他照常
- variant 和尺寸照 shadcn/ui 用 `class-variance-authority` 寫；`cn()` 和 shadcn/ui 一樣用 `clsx` 組 class，再用 `tailwind-merge` 讓傳進來的 class 蓋掉元件的同類 class（例如後台把文字框改成 34px 高）。`tailwind-merge` 的註解寫了說明網址，部署建置的網址檢查先去掉註解再掃描（`worker/scripts/deploy-build-checks.ts` 的 `withoutComments`）
- 後台的全域規則（`button`、`input[type="text"]`、`select`）不套到共用元件：元件都有 `data-slot`，規則寫成 `:where(:not([data-slot]))`，不提高規則的權重，頁面原本蓋過全域規則的寫法照舊有效（`worker/src/admin/style.ts`）
