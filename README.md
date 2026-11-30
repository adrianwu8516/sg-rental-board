# 新加坡租房看板

繁中、手機友好的靜態公開來源看板：<https://adrianwu8516.github.io/sg-rental-board/>。
GitHub Pages 從 `main` 根目錄部署，不需要框架、打包或外部服務。

## 公開資料邊界

- 只允許 PropertyGuru、Roomies、SOLO 公開房源的受控事實欄位與合法來源連結。`public-dashboard.json` 的 `publicSourcesOnly: true` 是公開看板識別標記，不可移除或由舊匯出器覆寫。
- `scripts/export-public.mjs` 採新建物件的欄位白名單，不複製原始物件。來源自由文字僅在本機辨識成有限枚舉；不輸出原文、引文、聯絡人、電話、電子郵件、照片、私人條件理由、行程或原始資料路徑。不輸出任何 Facebook 來源資料。
- `data.js` 只包含公開投影。`public-schema.mjs` 在匯出、檢查及瀏覽器載入時驗證完整鍵名、枚舉、數值與來源網址；格式不符即報錯。不以空資料偽裝成功。
- 來源連結僅限 `https://www.propertyguru.com.sg/listing/…`、`https://www.roomies.sg/rooms/…`、`https://solo.sg/listing/…`，須符合各平台房源路徑。拒絕帳密、非標準埠、其他主機與協定，移除查詢參數及片段。畫面以 `textContent` 建立，不將資料插入 HTML；另有限制性 CSP。不提供 CSV 匯出。
- 照片不重發、不 hotlink；需到原頁看圖，現行完整相簿與實際空房均未確認。不會登入來源、聯絡房東或存取個人瀏覽器設定檔。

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
  --solo-coverage /private-input/solo-coverage.json
npm test
npm run check
```

匯出會重新讀取完整輸入，並檢查讀取期間檔案是否變更；變更或格式錯誤會停止並報錯，需重跑。禁止將 `fullReview`、私有覆核原文或私有來源統計直接公開。發佈前必須再跑一次匯出及白名單檢查。

有 Roomies 補充 coverage 時，使用 `--roomies-supplement-coverage` 一併讀取（無補充檔時可省略）。同來源採時間較新的 coverage 狀態與更新時間；公開計數仍由完整白名單池重新計算，不直接複製 coverage 內文、查詢、聯絡資料或私有統計。補充查詢完成不代表所有搜尋範圍完成。

實際瀏覽器驗證使用 Python Playwright 與獨立的無登入 Chrome 暫存 context；不連接既有 browser、遠端除錯埠或個人 profile。已有 `playwright` Python 套件與 Chrome 時執行：

```sh
python3 test/browser.py
# 可選：將測試截圖存至 repo 以外的本機目錄
python3 test/browser.py --artifacts /test-artifacts
```

測試自建僅綁定 `127.0.0.1` 的暫時伺服器，結束即關閉；驗證手機與桌面、全池逐頁可達、篩選／排序、未知價格、空結果、安全連結、XSS 拒收、手動刷新與無外部請求。也可加 `--base-url` 指向已部署站點，與本機公開資料逐筆比對。

手動刷新按鈕只重新讀取最近公開的 `data.js`，不是即時搜尋；失敗會顯示錯誤並保留已載入版本。發佈時只 stage 本任務的公開檔案與明確舊照片刪除，檢查 staged blob，而不是把包含舊敏感刪除內容的 diff 誤認成新公開資料。部署成功後仍須核對 Pages 對應 commit、線上檔案內容及實際 UI。
