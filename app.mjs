import { SOURCES, GROUPS, ROOMS, canonicalURL, selectListings } from "./dashboard-core.mjs";
import { validatePublic, parsePublicScript } from "./public-schema.mjs";
import { createGallery, openLightbox } from "./gallery.mjs";

const $ = (id) => document.getElementById(id);
const make = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
};
const formatDate = (value) => value ? new Intl.DateTimeFormat("zh-TW", {
  timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit",
  ...(value.includes("T") ? { hour: "2-digit", minute: "2-digit", hour12: false } : {})
}).format(new Date(value)) : "未知";
const dollars = (value) => `S$${value.toLocaleString("en-SG")}`;
const groupCounts = (items) => Object.fromEntries(Object.keys(GROUPS).map((group) =>
  [group, items.filter((item) => item.group === group).length]));
const state = { group: "", page: 1 };
const pageSize = 24;
let data;

function showError(message) {
  $("notice").textContent = message;
  $("notice").setAttribute("role", "alert");
}

function renderOverview() {
  $("generated").textContent = `看板產生：${formatDate(data.generatedAt)}（新加坡時間） · 非即時資料`;
  const counts = groupCounts(data.listings);
  $("summary").replaceChildren(...[
    ["公開來源紀錄", data.listings.length],
    ...Object.entries(GROUPS).map(([group, label]) => [label, counts[group]])
  ].map(([label, count]) => {
    const box = make("div", undefined, "stat");
    box.append(make("strong", count.toLocaleString()), make("span", label));
    return box;
  }));
  $("coverage").replaceChildren(...data.coverage.map((row) => {
    const box = make("article");
    const search = {
      partial_access_limited: "搜尋未完成；來源存取受限，保留未詳讀佇列",
      queried_pages_exhausted: "當次查詢分頁已讀盡；仍有條件／照片待核",
      incomplete_or_unknown: "搜尋進度未完成或未知"
    }[row.searchStatus];
    box.append(make("h3", row.source), make("p", `發現 ${row.discovered} 筆 · 優先 ${row.priority} · 條件待核 ${row.pending}`),
      make("p", `附公開圖集 ${data.listings.filter((item) => item.source === row.source && item.photos.length).length} 筆（載入與現況仍待核）`),
      make("p", `未詳讀 ${row.unread} · 已排除／失效 ${row.excluded}`),
      make("p", `${row.uniqueSourceURLs} 個不同來源網址；重複網址的歷史紀錄仍保留`),
      make("p", `其中失效通知 ${row.unavailableNotices} 筆、歷史資料 ${row.historical} 筆（可能重疊）`),
      make("p", search), make("p", `覆蓋紀錄更新：${formatDate(row.sourceUpdatedAt)}`));
    return box;
  }));
  $("groups").replaceChildren(...[["", "全池"], ...Object.entries(GROUPS)].map(([group, label]) => {
    const count = group ? counts[group] : data.listings.length;
    const button = make("button", `${label} ${count}`);
    button.type = "button";
    button.dataset.group = group;
    button.setAttribute("aria-pressed", String(state.group === group));
    button.addEventListener("click", () => {
      state.group = group;
      state.page = 1;
      for (const tab of $("groups").children) tab.setAttribute("aria-pressed", String(tab === button));
      render();
    });
    return button;
  }));
}

function card(item, position) {
  const article = make("article", undefined, "card");
  article.dataset.source = item.source;
  article.dataset.group = item.group;
  article.dataset.id = item.id;
  article.append(createGallery(item, { priority: position === 0, onOpen: (index) => openLightbox(item, index) }));
  const body = make("div", undefined, "card-body");
  const top = make("div", undefined, "card-top");
  top.append(make("span", item.source), make("span", GROUPS[item.group], `badge ${item.group}`));
  body.append(top, make("h3", `${ROOMS[item.roomType]} · ${item.area ? `${item.area} 線索` : "區域待核"}`),
    make("p", item.id, "record-id"));
  const rent = make("div", item.rentSGD === null ? "租金未知" : dollars(item.rentSGD), "rent");
  rent.append(make("small", " ／月・廣告租金"));
  body.append(rent);
  const details = make("details", undefined, "card-details");
  details.append(make("summary", "費用、覆核與資料日期"));
  details.append(make("p", item.knownMonthlyMinimumSGD === null
    ? "已知最低月費：未知，不以 0 元計算"
    : `已知最低月費 ≥ ${dollars(item.knownMonthlyMinimumSGD)}（僅已知項目，非完整總額）`, "cost"));
  details.append(make("p", item.allInMonthlySGD === null
    ? "全包月費未知；水電、網路、清潔、冷氣及其他費用待核。押金／一次性費用另核。"
    : `記錄的完整月費 ${dollars(item.allInMonthlySGD)}，現行費用仍須原頁核實。`, "cost cost-warning"));
  const flags = make("div", undefined, "conditions");
  for (const [key, label] of Object.entries({
    privateBathroom: "獨立衛浴", ownerAbsent: "無同住房東", cooking: "可煮", window: "窗戶", airConditioning: "冷氣"
  })) {
    const value = item.conditions[key];
    const symbol = { yes: "✓", no: "✕", unknown: "?" }[value];
    const flag = make("span", `${symbol} ${label}`, `flag ${value}`);
    flag.title = { yes: "廣告聲稱，尚待確認；可煮範圍依原頁", no: "明示不具備，仍以現行原頁為準", unknown: "未知、分配不明或證據有衝突" }[value];
    flags.append(flag);
  }
  body.append(flags);
  const timing = {
    advertised_now_or_soon: "廣告曾稱現時／近期可入住，並未核實。",
    other_timing: "廣告入住時段另有條件，請查原頁。",
    conflicting: "入住日期有衝突，待核。",
    unknown: "入住時間未知，待核。"
  }[item.timing];
  body.append(make("p", item.availability === "unavailable_notice"
    ? "來源曾明示不可用／失效；不是現有空房。"
    : `實際空房未確認。${timing}`, "availability"));
  if (item.group === "excluded") details.append(make("p", "既有篩選已排除或來源失效；不作推薦，現況請核原頁。", "cost"));
  if (item.historical) details.append(make("p", "歷史來源參照；同網址採較新紀錄欄位，不是額外一間房。仍須核對現況。", "cost"));
  const times = make("div", undefined, "times");
  const stages = { card_only: "未詳讀，僅索引／卡片線索", card_screened: "僅卡片篩選", detail_reviewed: "已有文字覆核，條件未全部確認", platform_notice: "僅平台失效通知，非全文覆核" };
  times.append(make("p", stages[item.reviewStage]),
    make("p", `來源刊登／更新：${formatDate(item.sourceUpdatedAt)}`),
    make("p", `本機讀取／發現：${formatDate(item.observedAt)}`));
  details.append(times);
  body.append(details);
  const url = canonicalURL(item.source, item.url);
  if (url) {
    const link = make("a", "查看來源原頁與照片 ↗", "source-link");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.setAttribute("aria-label", `查看 ${item.source} ${item.id} 來源原頁與照片`);
    body.append(link);
  }
  article.append(body);
  return article;
}

function render() {
  const filtered = selectListings(data.listings, {
    ...state,
    ...Object.fromEntries(["query", "source", "room", "maxRent", "price", "photos", "sort"].map((id) => [id, $(id).value])),
    includeUnknown: $("includeUnknown").checked
  });
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  state.page = Math.min(state.page, pages);
  const start = (state.page - 1) * pageSize;
  $("count").textContent = `符合 ${filtered.length.toLocaleString()}／全池 ${data.listings.length.toLocaleString()} 筆來源紀錄`;
  if (filtered.length) {
    $("list").replaceChildren(...filtered.slice(start, start + pageSize).map(card));
  } else {
    const empty = make("div", undefined, "empty");
    empty.append(make("h3", "沒有符合篩選的來源紀錄"), make("p", "可清除搜尋、調整上限，或重設篩選。未知價格不代表免費。"));
    $("list").replaceChildren(empty);
  }
  $("page").textContent = `${state.page}／${pages} 頁`;
  $("previous").disabled = state.page === 1;
  $("next").disabled = state.page === pages;
  $("pagination").hidden = filtered.length === 0;
}

function reset() {
  for (const id of ["query", "source", "room", "maxRent", "price", "photos"]) $(id).value = "";
  $("sort").value = "photos";
  $("includeUnknown").checked = true;
  state.group = "";
  state.page = 1;
  renderOverview();
  render();
}

for (const id of ["query", "source", "room", "maxRent", "price", "photos", "sort", "includeUnknown"]) {
  $(id).addEventListener("input", () => { if (data) { state.page = 1; render(); } });
}
$("reset").addEventListener("click", () => { if (data) reset(); });
for (const [id, delta] of [["previous", -1], ["next", 1]]) {
  $(id).addEventListener("click", () => {
    state.page += delta;
    render();
    $("count").scrollIntoView({ block: "center" });
  });
}
$("refresh").addEventListener("click", async () => {
  $("refresh").disabled = true;
  $("notice").textContent = "正在讀取最近一次公開匯出…";
  try {
    const response = await fetch(`data.js?refresh=${Date.now()}`, { cache: "no-store", credentials: "omit" });
    if (!response.ok) throw new Error(`資料讀取失敗（HTTP ${response.status}）`);
    data = parsePublicScript(await response.text());
    state.page = 1;
    renderOverview();
    render();
    $("notice").textContent = `已載入 ${formatDate(data.generatedAt)} 的公開匯出；不代表來源即時更新。`;
    $("notice").setAttribute("role", "status");
  } catch (error) {
    showError(`重新載入失敗；保留先前已載入資料。${error.message}`);
  } finally {
    $("refresh").disabled = false;
  }
});

try {
  data = validatePublic(window.RENTALS);
  renderOverview();
  render();
} catch (error) {
  showError(`無法顯示房源。${error.message}`);
}
