const make = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
};
const button = (label, action, className) => {
  const element = make("button", label, className);
  element.type = "button";
  element.addEventListener("click", action);
  return element;
};

export function createGallery(item, { initial = 0, priority = false, expanded = false, onOpen } = {}) {
  const root = make("section", undefined, `gallery${expanded ? " expanded" : ""}`);
  root.setAttribute("aria-label", `${item.id} 公開來源照片`);
  root.dataset.id = item.id;
  if (!item.photos.length) {
    root.classList.add("no-gallery");
    root.append(make("p", item.photoStatus === "permission_required"
      ? "此來源照片需另行授權，請到原頁看圖。"
      : "本機來源資料沒有可用的公開房源圖集，請看原頁。"));
    return root;
  }
  let index = initial;
  const failed = new Set();
  const stage = make("div", undefined, "photo-stage");
  const image = make("img", undefined, "listing-photo");
  image.width = 1280;
  image.height = 960;
  image.loading = priority || expanded ? "eager" : "lazy";
  image.decoding = "async";
  image.referrerPolicy = "no-referrer";
  if (priority) image.fetchPriority = "high";
  const fallback = make("div", "正在載入來源照片…", "photo-fallback");
  const open = expanded ? make("div", undefined, "photo-open")
    : button("", () => {
      if (!dragged && !failed.has(index)) onOpen?.(index);
    }, "photo-open");
  if (!expanded) open.setAttribute("aria-label", `放大 ${item.id} 完整圖集`);
  open.append(image, fallback);
  stage.append(open);
  const count = make("span", undefined, "photo-count");
  count.setAttribute("aria-live", "polite");
  stage.append(count);
  const previous = button("‹", () => select(index - 1), "photo-nav photo-prev");
  previous.setAttribute("aria-label", "上一張照片");
  const next = button("›", () => select(index + 1), "photo-nav photo-next");
  next.setAttribute("aria-label", "下一張照片");
  if (item.photos.length > 1) stage.append(previous, next);
  const thumbnails = make("div", undefined, "thumbnails");
  thumbnails.setAttribute("aria-label", "選擇照片");
  const thumbs = item.photos.map((url, position) => {
    const thumb = button("", () => select(position), "thumbnail");
    thumb.setAttribute("aria-label", `照片 ${position + 1}`);
    const preview = make("img");
    preview.width = 72;
    preview.height = 54;
    preview.alt = "";
    preview.loading = "lazy";
    preview.decoding = "async";
    preview.referrerPolicy = "no-referrer";
    preview.src = url;
    preview.addEventListener("error", () => {
      preview.hidden = true;
      thumb.classList.add("failed");
      thumb.setAttribute("aria-label", `照片 ${position + 1} 載入失敗`);
    });
    thumb.append(preview, make("span", position + 1, "thumbnail-number"));
    return thumb;
  });
  thumbnails.append(...thumbs);
  const status = make("p", "公開來源照片，未現場驗證；可能含多個房型，須核對分配。", "photo-note");
  function showFailure() {
    image.hidden = true;
    fallback.hidden = false;
    fallback.textContent = failed.size === item.photos.length
      ? "這組照片目前無法載入，請到來源原頁看圖。"
      : "這張照片無法載入，可切換其他照片或查看原頁。";
    root.dataset.loaded = "false";
  }
  function select(position) {
    index = (position + item.photos.length) % item.photos.length;
    count.textContent = `${index + 1} / ${item.photos.length}${expanded ? "" : " · 點圖放大"}`;
    image.alt = `${item.source} ${item.id} 房源照片 ${index + 1}，未現場驗證`;
    root.dataset.index = String(index);
    root.dataset.loaded = "false";
    image.hidden = false;
    fallback.hidden = false;
    fallback.textContent = "正在載入來源照片…";
    image.src = item.photos[index];
    if (failed.has(index)) showFailure();
    thumbs.forEach((thumb, position) => thumb.setAttribute("aria-pressed", String(position === index)));
  }
  image.addEventListener("load", () => {
    if (!image.naturalWidth) return;
    image.hidden = false;
    fallback.hidden = true;
    failed.delete(index);
    root.dataset.loaded = "true";
  });
  image.addEventListener("error", () => {
    failed.add(index);
    showFailure();
  });
  let start = null;
  let dragged = false;
  stage.addEventListener("pointerdown", (event) => {
    start = { x: event.clientX, y: event.clientY };
    dragged = false;
  });
  stage.addEventListener("pointerup", (event) => {
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    dragged = Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy);
    if (dragged) select(index + (dx < 0 ? 1 : -1));
    start = null;
  });
  stage.addEventListener("pointercancel", () => { start = null; });
  root.addEventListener("keydown", (event) => {
    const target = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: item.photos.length - 1 }[event.key];
    if (target !== undefined) {
      event.preventDefault();
      select(target);
    }
  });
  root.append(stage);
  if (item.photos.length > 1) root.append(thumbnails);
  root.append(status);
  select(index);
  return root;
}

export function openLightbox(item, index) {
  const dialog = document.getElementById("lightbox");
  const title = document.getElementById("lightbox-title");
  title.textContent = `${item.source} · ${item.id} 完整可用圖集`;
  const gallery = createGallery(item, { initial: index, expanded: true });
  gallery.tabIndex = 0;
  document.getElementById("lightbox-gallery").replaceChildren(gallery);
  const link = document.getElementById("lightbox-source");
  link.href = item.url;
  dialog.showModal();
  gallery.focus();
}

const dialog = document.getElementById("lightbox");
document.getElementById("lightbox-close").addEventListener("click", () => dialog.close());
dialog.addEventListener("close", () => document.getElementById("lightbox-gallery").replaceChildren());
dialog.addEventListener("click", (event) => {
  if (event.target === dialog) {
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
  }
});
