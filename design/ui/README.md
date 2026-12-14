# design/ui

主站、管理後台、設計師後台共用的純 UI 元件（React、shadcn/ui、Tailwind）。

## 讓人檢查什麼

三站的同一種控制項長得一樣、操作方式一樣，而且元件只管畫面：不碰登入、請求、儲存、Worker 的綁定、過卡和 PIN。這些留在各站自己的程式裡。`test/imports.test.ts` 檢查元件只引用 React、shadcn/ui 的元件用到的兩個套件（`class-variance-authority`、`clsx`）和彼此。

## 怎麼單獨執行

```sh
pnpm --dir design/ui run typecheck
pnpm --dir design/ui test
```

各站各自打包這裡的程式，這個目錄本身不建置。主站的訪客頁在伺服器上用 React 輸出 HTML（`worker/src/pages/react.ts`），不送 React 到瀏覽器。元件用到的 Tailwind class 由 `worker/scripts/ui-css.ts` 編進 `worker/site/pages.css` 最後的一段；改了元件的 class 之後，在 `worker/` 跑一次這支程式，和元件一起提交。

## 程式裡讀不出來的事

- 元件的 class 和 variant 照 shadcn/ui 的 new-york-v4（`shadcn-ui/ui` 的 `c257f688cf4de7ec10cc1be84cad29cd4631182c`，`apps/v4/registry/new-york-v4/ui/button.tsx`、`input-group.tsx`）。我們改了這幾處：
  - 顏色、圓角、字型對到 `design/tokens.json` 的變數（`src/theme.css`）
  - 按鈕拿掉 shadcn 的焦點樣式，沿用三站 3px 墨色的焦點框（`design/DESIGN.md`「無障礙」）
  - 輸入框的焦點照 `design/DESIGN.md`「無障礙」文字欄位的例外：外框改用 `focus-within`，聚焦時加深成墨色，外圍加一圈 `--frame` 的光暈；外框另外加 `outline-hidden`，系統的高對比模式拿掉光暈時，會改畫系統色的外框。shadcn 原本的 `outline-none` 在高對比模式下看不到焦點
  - 外框用 `span`，可以放在 `<p>` 或 `<label>` 裡，不加 `role="group"`；@ 那一格沒有 shadcn 點了就聚焦到輸入框的程式：訪客頁由伺服器輸出，不送程式
  - 按鈕的 variant 和尺寸照三站現有的按鈕，外觀和原本的規則相同：
    - `default`：覆盆子紅的主要按鈕
    - `secondary`：白底墨框；`aria-disabled` 時是等待中的灰框和灰字
    - `link`：安靜、有底線的字
    - 尺寸：`default` 是 48px；`lg` 是頁面的主要按鈕；`xl` 是首頁的大按鈕；`text` 只有字，配 `link` 用
    - 沒有 `whitespace-nowrap`，字太長時照原本的按鈕換行
  - 連結要做成按鈕的樣子，用 `buttonVariants()` 的 class 套在 `<a>` 上。每個 variant 都自己設定滑鼠移上去時的顏色和底線，頁面上連結的規則不會透出來。`Button` 沒有 `asChild`，所以不用 Radix
  - 原本按鈕的外距（例如 `.button` 的 `margin: 4px 0 2px`）由頁面自己決定，元件不帶
  - 沒有前綴的文字框：用 `InputGroup` 包 `InputGroupInput`，不放 `InputGroupAddon`。外框、焦點和錯誤的樣子都相同
- 元件寫成 `.ts`，用 `createElement`，不寫 JSX：`worker/` 的測試用 `node --experimental-strip-types` 載入頁面，Node 讀不了 `.tsx`。之後元件變多、變複雜，要重新評估這個做法（例如改用 JSX 並替測試加上轉譯）
- 元件的 class 寫在雙引號的字串裡：`ui-css.ts` 只從雙引號的字串找 class，`worker/test/style-sheet.test.ts` 檢查每個 class 都編出了規則。主題沒有的值（例如字重）要先加進 `src/theme.css`，否則 Tailwind 什麼都不編
- Tailwind 編出的 CSS 沒有再轉譯：高對比模式的那條外框寫成巢狀的 `@media`，不支援 CSS 巢狀的舊瀏覽器只少了這條外框，其他照常
- variant 和尺寸照 shadcn/ui 用 `class-variance-authority` 寫；`cn()` 只用 `clsx` 組 class，沒有 shadcn/ui 的 `tailwind-merge`，所以傳進來的 class 不會蓋掉元件的同類 class。等真的出現需要覆蓋 class 的元件（例如後台緊湊的尺寸）再評估加 `tailwind-merge`，以及部署建置的網址檢查怎麼對待它註解裡的網址
