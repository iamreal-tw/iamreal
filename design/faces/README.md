# 卡面例圖與縮圖

| 檔案 | 卡面 | 授權 | 來源 |
| --- | --- | --- | --- |
| `lily.png` | 台灣百合 | Apache License 2.0 | [本程式庫的例圖](lily.png) |
| `p-turtle.png` | 龜山島 | `iamreal-only`，只供島民證明使用 | [公開的 360 像素縮圖](https://test.iamreal.tw/face-img/89970ce0d1d27fa4126f1a2f0d447828080732c933eeed2706edc3c99f2eaa93.360.png) |
| `p-temple.png` | 廟的屋脊 | `iamreal-only`，只供島民證明使用 | [公開的 360 像素縮圖](https://test.iamreal.tw/face-img/3dc29373810642384b7cfe5221e4e1104799015c7e647879f92b3ccdc2480d26.360.png) |
| `p-hsr.png` | 高鐵 | `iamreal-only`，只供島民證明使用 | [公開的 360 像素縮圖](https://test.iamreal.tw/face-img/131ab599dbfab34bfaf8bafdf4fd00d892017c74f1befc3f09ea7fe458f51d40.360.png) |

海報系列的上架狀態、授權及原始圖檔的雜湊以[公開卡面清單](https://test-data.iamreal.tw/faces/index.jsonl)為準。授權範圍見[島民證明提供的卡面](../face-terms.md#島民證明提供的卡面)。

更新縮圖後，在程式庫根目錄執行 `node --experimental-strip-types studio/scripts/guidelines-assets.ts`，重新打包 Studio 的圖檔。
