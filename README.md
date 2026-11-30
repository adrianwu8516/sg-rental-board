# 新加坡租房看板

繁中、手機友好的靜態公開來源看板：<https://adrianwu8516.github.io/sg-rental-board/>。
GitHub Pages 從 `main` 根目錄部署，不需要框架、打包或外部服務。

## 公開資料邊界

- 只允許 PropertyGuru、Roomies、SOLO 公開房源的受控事實欄位與合法來源連結。`public-dashboard.json` 的 `publicSourcesOnly: true` 是公開看板識別標記，不可移除或由舊匯出器覆寫。
- `scripts/export-public.mjs` 採新建物件的欄位白名單，不複製原始物件。來源自由文字僅在本機辨識成有限枚舉；不輸出原文、引文、聯絡人、電話、電子郵件、私人條件理由、行程或原始資料路徑。不輸出任何 Facebook 來源資料或圖片。照片欄位僅保留允許的公開房源圖片 URL，不儲存原圖或來源 caption。
- `data.js` 只包含公開投影。`public-schema.mjs` 在匯出、檢查及瀏覽器載入時驗證完整鍵名、枚舉、數值與來源網址；格式不符即報錯。不以空資料偽裝成功。
- 來源連結僅限 `https://www.propertyguru.com.sg/listing/…`、`https://www.roomies.sg/rooms/…`、`https://solo.sg/listing/…`，須符合各平台房源路徑。拒絕帳密、非標準埠、其他主機與協定，移除查詢參數及片段。畫面以 `textContent` 建立，不將資料插入 HTML；另有限制性 CSP。不提供 CSV 匯出。
- 圖片只從本機已存公開詳頁抽取，直接載入公開圖床，不下載／提交原圖、不代理、不登入或繞過驗證。只接受 `https://cloudinary.roomies.pics/image/upload/…` 的公開圖片及 `https://solo.sg/media/…` 的對應房源媒體；拒絕 query／fragment、token／簽名、帳密、其他主機、私人媒體、Logo／頭像路徑。CSP 也只允許這兩個圖片主機。載入失敗有明確提示與原頁入口，不以圖片存在代表現場驗證。

## 圖片來源與使用限制

**PropertyGuru 暫不嵌圖。**[官方 Terms of Service 3.3](https://www.propertyguru.com.sg/customer-service/terms-of-service) 限制將素材張貼至其他網站；公開 CDN 可讀不等於取得跨站使用授權。因此 499 筆來源紀錄照常保留，圖片欄位為空、狀態為 `permission_required`，提供原頁看圖。需先取得適用此公開看板的明確授權，才能另行修訂圖片政策，不因使用者想看圖而假定已有權利。

Roomies 的圖片依詳頁 `RealEstateListing.url`、`image` 定位當前主圖，再只保留緊接的同相簿圖片；遇到旗幟／地圖／不同 alt 即停止，不掃進推薦其他房源、廣告主頭像或相同廣告主的其他房間。來源 alt 僅用於本機關聯，不公開姓名。對應同一 opaque 媒體 ID 的裁圖／縮圖去重，使用公開 Cloudinary `c_limit` 等比例縮放，不裁掉原圖內容。

SOLO 只接受與詳頁原網址相符的 `RealEstateListing.image` 圖集，且媒體 UUID 前綴必須吻合房源 ID。不使用同頁推薦、圖示、影片縮圖或 Supabase 帳戶／驗證素材。這不是對圖片權利的轉授權；圖片權利仍屬原權利人。若來源變更使用限制或圖片不再公開，應停用對應 URL 並改用原頁入口，不繞過限制。

不保證每個來源都有可嵌入圖片，亦不保證本機保存的相簿就是現行原頁全部照片；房源可能包含多個房型，圖片分配、現行空房與真實狀況仍須核實。卡片大圖等比例完整呈現，支援滑動、前後切換、縮圖、點擊放大與鍵盤／Esc 關閉。預設有圖優先，但無圖、未知與已排除紀錄都可篩選找到；「有公開圖集」只表示有通過 URL 白名單的資料，不代表目前成功載入。不得將圖片載入成功當作實地驗證。

**舊資料移除限制：**本次已從目前部署 tree 移除舊 Facebook 資料內容及 1,092 個 tracked 複製照片。這不會清除既有 Git 歷史、舊 commit 的檔案、既有副本或外部快取；歷史並未完成去敏。本任務不改寫歷史，也不改變 repo 公開狀態。

## 狀態與統計

全量保留允許來源的紀錄，含未詳讀、已排除及歷史紀錄，不僅限優先項目。每筆來源紀錄不等於一間實體房，同一頁可能提供多個房型；跨來源也可能重複。歷史紀錄以 `-H` 編號區別，與當前紀錄網址相同時仍分別保留，但公開欄位採較新的當前紀錄，避免把同一已排除來源誤顯示為新的未詳讀機會。Coverage 同時提供紀錄數與不同來源網址數，不推稱實體房數。

「優先待核」是有限證據下的覆核佇列，不是確認推薦；「條件待核」表示有文字覆核但仍缺條件；「未詳讀」不等於不符合；「已排除／失效」保留原篩選結果或平台失效通知，不代表每筆現在皆已出租。只有明示的平台不可用通知才標成失效通知。

條件分「廣告聲稱具備／明示不具備／未知或衝突」，沒有將未知當作否定。可煮的範圍仍須原頁核實。區域只從卡片辨識固定地名作搜尋線索，可能為鄰近區域或車站，並非精確位置；不推算通勤。無法可靠辨識的房型、區域、租金及時間保留未知。

廣告租金優先採已覆核的對應房型，不與較便宜的其他卡片房型混用。「已知最低月費」僅包含已知項目，不代表完整應付總額；未知費用不當成零、估算不當成全包。押金及一次性費用不計為月費，亦待原頁確認。未完成的費用資料，即使廣告聲稱包水電也不推定全包。

來源刊登／更新時間、讀取／發現時間、coverage 更新時間、公開看板產生時間各自標示，以新加坡時間顯示。Coverage 只限公開來源，不揭露其他來源統計。查詢分頁已讀盡僅限當次查詢，不能宣稱全市場搜尋完成；coverage 比新增紀錄舊時會顯示進度未完成或未知。

## 本機匯出與驗證

Node.js 內建模組即可執行，不需 `npm install`。私有輸入必須留在原本私有資料目錄，僅透過 CLI 參數讀取，不複製至本 repo。下列路徑是通用佔位，請替換為實際本機檔案；不要將真實私有路徑寫進公開檔案。

```sh
npm run export -- \
  --pool /private-input/candidate-pool.json \
  --ranking /private-input/candidate-ranking.json \
  --propertyguru-coverage /private-input/propertyguru-coverage.json \
  --roomies-coverage /private-input/roomies-coverage.json \
  --roomies-supplement-coverage /private-input/roomies-supplement-coverage.json \
  --solo-coverage /private-input/solo-coverage.json \
  --archive-dir /private-input
npm test
npm run check
```

匯出會重新讀取完整輸入，並檢查讀取期間檔案是否變更；變更或格式錯誤會停止並報錯，需重跑。禁止將 `fullReview`、私有覆核原文或私有來源統計直接公開。發佈前必須再跑一次匯出及白名單檢查。

`--archive-dir` 指向原本存放詳頁 JSON 的私有目錄，僅在該目錄以參照檔案的 basename 讀取；拒絕 traversal、越界 symlink、非 JSON 或房源網址不符，並檢查檔案讀取期間是否變更。不讀 Facebook archive，不複製私有檔案。公開資料 schema 升為 2（`photos` URL 陣列及受控 `photoStatus`）；安全 marker 維持 `schemaVersion: 1`、`publicSourcesOnly: true`。

有 Roomies 補充 coverage 時，使用 `--roomies-supplement-coverage` 一併讀取（無補充檔時可省略）。同來源採時間較新的 coverage 狀態與更新時間；公開計數仍由完整白名單池重新計算，不直接複製 coverage 內文、查詢、聯絡資料或私有統計。補充查詢完成不代表所有搜尋範圍完成。

實際瀏覽器驗證使用 Python Playwright 與獨立的無登入 Chrome 暫存 context；不連接既有 browser、遠端除錯埠或個人 profile。已有 `playwright` Python 套件與 Chrome 時執行：

```sh
python3 test/browser.py
# 可選：將測試截圖存至 repo 以外的本機目錄
python3 test/browser.py --artifacts /test-artifacts
python3 test/photos-browser.py --artifacts /test-artifacts
```

測試自建僅綁定 `127.0.0.1` 的暫時伺服器，結束即關閉。`browser.py` 保留手機與桌面、全池逐頁可達、篩選／排序、未知價格、空結果、安全連結、XSS 拒收與手動刷新驗證；全池遍歷時阻擋圖片請求，避免反覆下載。`photos-browser.py` 另用真實圖片驗證載入後 `naturalWidth/Height > 0`、切換／縮圖／滑動／放大／鍵盤關閉與失敗回退，並以有界批次驗證每筆有圖紀錄至少一張真能解碼（不是抽樣；首圖失敗時續試該紀錄其他圖片），列出各來源實際可用圖片紀錄數與無法載入數，不宣稱每張圖都成功。圖片不寫入 repo。可加 `--base-url` 指向已部署站點；只需重測交互而不重複整池圖片載入時，可用 `--interactions-only`。

手動刷新按鈕只重新讀取最近公開的 `data.js`，不是即時搜尋；失敗會顯示錯誤並保留已載入版本。發佈時只 stage 本任務的公開檔案與明確舊照片刪除，檢查 staged blob，而不是把包含舊敏感刪除內容的 diff 誤認成新公開資料。部署成功後仍須核對 Pages 對應 commit、線上檔案內容及實際 UI。
