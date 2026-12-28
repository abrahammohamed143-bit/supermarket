"use strict";

/* ===== النسخة والتحديث ===== */
const ANDROID_BUILD_NUMBER = "__ANDROID_BUILD_NUMBER__";
const APP_VERSION = "1";
const UPDATE_DISMISSED_STORAGE_KEY = "supermarketUpdateDismissedV1";
const LATEST_RELEASE_API_URL =
  "https://api.github.com/repos/abrahammohamed143-bit/supermarket/releases/latest";
const LATEST_RELEASE_PAGE_URL =
  "https://github.com/abrahammohamed143-bit/supermarket/releases/latest";

/* ===== ثوابت ===== */
const STORAGE_KEY = "supermarketStateV1";
const STATE_VERSION = 1;
const UNITS = ["كيلو", "علبة", "قطعة", "لتر", "باكت", "كيس"];
const SUGGESTED_SECTIONS = ["ألبان", "مشروبات", "بقالة", "منظفات", "مخبوزات", "مجمدات"];
const MAX_PHOTO_SIDE = 1000;
const PHOTO_QUALITY = 0.65;
const DATE_FMT = new Intl.DateTimeFormat("ar-EG-u-nu-latn", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

/* ===== حالة التطبيق ===== */
let state = null;
let route = { tab: "sections", sectionId: null };
let query = "";
let filter = "all";
let sortMode = "alpha";
let shareScope = "all";
let shareHideOut = true;
let formDraft = { photo: "", inStock: true };
let toastTimer = null;

/* ===== أدوات مساعدة ===== */
function $(selector, root) {
  return (root || document).querySelector(selector);
}

function esc(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function uid(prefix) {
  return prefix + "-" + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
}

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";

function toLatinDigits(value) {
  return String(value == null ? "" : value)
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
}

function parsePrice(value) {
  const cleaned = toLatinDigits(value)
    .replace(/[\u066B]/g, ".")
    .replace(/[\u066C\s]/g, "")
    .replace(/[^\d.,]/g, "")
    .replace(/,/g, ".");
  if (!cleaned) {
    return null;
  }
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) {
    return null;
  }
  return Math.round(num * 100) / 100;
}

function formatNumber(value) {
  const num = Math.round(Number(value) * 100) / 100;
  if (!Number.isFinite(num)) {
    return "0";
  }
  if (Number.isInteger(num)) {
    return String(num);
  }
  return num.toFixed(2).replace(/0$/, "");
}

function formatDate(iso) {
  const date = iso ? new Date(iso) : new Date();
  if (isNaN(date.getTime())) {
    return formatDate(new Date().toISOString());
  }
  try {
    return DATE_FMT.format(date);
  } catch (error) {
    return date.toLocaleDateString();
  }
}

function dateStamp() {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return date.getFullYear() + "-" + month + "-" + day;
}

function normArabic(value) {
  return String(value == null ? "" : value)
    .replace(/[\u064B-\u0652\u0640\u0670]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function isAndroidApp() {
  return /^\d+$/.test(ANDROID_BUILD_NUMBER);
}

/* ===== البيانات ===== */
function defaultState() {
  return {
    app: "supermarket",
    v: STATE_VERSION,
    shopName: "سوبر ماركت",
    sections: [],
    products: [],
    updatedAt: new Date().toISOString(),
  };
}

function normalizeProduct(raw, fallbackSectionId) {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const name = String(raw.name == null ? "" : raw.name).trim();
  if (!name) {
    return null;
  }
  const price = parsePrice(raw.price);
  const oldPrice = parsePrice(raw.oldPrice);
  return {
    id: typeof raw.id === "string" && raw.id ? raw.id : uid("prd"),
    sectionId: typeof raw.sectionId === "string" && raw.sectionId ? raw.sectionId : fallbackSectionId || "",
    name: name,
    price: price == null ? 0 : price,
    oldPrice: oldPrice == null || oldPrice <= 0 ? null : oldPrice,
    unit: String(raw.unit == null ? "" : raw.unit).trim(),
    note: String(raw.note == null ? "" : raw.note).trim(),
    photo: typeof raw.photo === "string" && raw.photo.indexOf("data:image") === 0 ? raw.photo : "",
    inStock: raw.inStock !== false,
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || raw.createdAt || new Date().toISOString(),
  };
}

function normalizeState(raw) {
  const next = defaultState();
  if (!raw || typeof raw !== "object") {
    return next;
  }
  if (typeof raw.shopName === "string" && raw.shopName.trim()) {
    next.shopName = raw.shopName.trim();
  }
  if (Array.isArray(raw.sections)) {
    const seen = new Set();
    raw.sections.forEach((section, index) => {
      if (!section || typeof section !== "object") {
        return;
      }
      const name = String(section.name == null ? "" : section.name).trim();
      if (!name) {
        return;
      }
      const id = typeof section.id === "string" && section.id && !seen.has(section.id) ? section.id : uid("sec");
      seen.add(id);
      next.sections.push({
        id: id,
        name: name,
        order: Number.isFinite(Number(section.order)) ? Number(section.order) : index,
        createdAt: section.createdAt || new Date().toISOString(),
      });
    });
  }
  if (Array.isArray(raw.products)) {
    const fallback = next.sections.length ? next.sections[0].id : "";
    raw.products.forEach((product) => {
      const clean = normalizeProduct(product, fallback);
      if (clean) {
        next.products.push(clean);
      }
    });
  }
  next.updatedAt = raw.updatedAt || next.updatedAt;
  return next;
}

function loadState() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch (error) {
    raw = null;
  }
  if (!raw) {
    state = defaultState();
    return;
  }
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    parsed = null;
  }
  state = normalizeState(parsed);
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch (error) {
    showToast("مساحة التخزين على الجهاز اتملت. امسح كام صورة قديمة أو اعمل نسخة احتياطية.");
    return false;
  }
}

function sectionsSorted() {
  return state.sections.slice().sort((a, b) => a.order - b.order);
}

function sectionById(id) {
  return state.sections.find((section) => section.id === id) || null;
}

function sectionName(id) {
  const section = sectionById(id);
  return section ? section.name : "من غير قسم";
}

function productsOf(sectionId) {
  return state.products.filter((product) => product.sectionId === sectionId);
}

function sortProducts(list) {
  const items = list.slice();
  if (sortMode === "new") {
    items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return items;
  }
  items.sort((a, b) => a.name.localeCompare(b.name, "ar"));
  return items;
}

function matchesQuery(product) {
  const needle = normArabic(query);
  if (!needle) {
    return true;
  }
  const haystack = [
    product.name,
    product.note,
    product.unit,
    sectionName(product.sectionId),
  ]
    .map(normArabic)
    .join(" ");
  return haystack.indexOf(needle) !== -1;
}

function matchesFilter(product) {
  if (filter === "out") {
    return !product.inStock;
  }
  if (filter === "offer") {
    return !!(product.oldPrice && product.oldPrice > product.price);
  }
  return true;
}

function productById(id) {
  return state.products.find((product) => product.id === id) || null;
}

function lastUpdatedISO(items) {
  let latest = "";
  (items || []).forEach((product) => {
    const stamp = product.updatedAt || product.createdAt || "";
    if (stamp > latest) {
      latest = stamp;
    }
  });
  return latest || state.updatedAt || new Date().toISOString();
}

/* ===== تنبيهات وشيت ===== */
function showToast(message) {
  const toast = document.getElementById("toast");
  if (!toast) {
    return;
  }
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 2500);
}

function openSheet(options) {
  const root = document.getElementById("sheetRoot");
  root.innerHTML =
    '<div class="sheet" role="dialog" aria-modal="true">' +
    '<div class="sheet-handle"></div>' +
    (options.title ? '<h2 class="sheet-title">' + esc(options.title) + "</h2>" : "") +
    (options.sub ? '<p class="sheet-sub">' + esc(options.sub) + "</p>" : "") +
    (options.body || "") +
    (options.actions ? '<div class="sheet-actions">' + options.actions + "</div>" : "") +
    "</div>";
  root.hidden = false;
  root.onclick = (event) => {
    if (event.target === root) {
      closeSheet();
    }
  };
  const focusable = root.querySelector("[data-autofocus]");
  if (focusable) {
    setTimeout(() => {
      focusable.focus();
      if (typeof focusable.select === "function") {
        focusable.select();
      }
    }, 80);
  }
  return root;
}

function closeSheet() {
  const root = document.getElementById("sheetRoot");
  if (!root) {
    return;
  }
  root.hidden = true;
  root.innerHTML = "";
  root.onclick = null;
}

function askConfirm(options) {
  return new Promise((resolve) => {
    const root = document.getElementById("confirmRoot");
    root.innerHTML =
      '<div class="sheet" role="dialog" aria-modal="true">' +
      '<div class="sheet-handle"></div>' +
      '<h2 class="sheet-title">' + esc(options.title) + "</h2>" +
      '<p class="sheet-sub">' + esc(options.message) + "</p>" +
      '<div class="sheet-actions">' +
      '<button class="btn ' + (options.danger ? "btn-danger" : "btn-primary") + '" type="button" data-confirm="yes">' +
      esc(options.confirmLabel || "أيوه") +
      "</button>" +
      '<button class="btn btn-ghost" type="button" data-confirm="no">إلغاء</button>' +
      "</div></div>";
    root.hidden = false;
    const finish = (value) => {
      root.hidden = true;
      root.innerHTML = "";
      root.onclick = null;
      resolve(value);
    };
    root.querySelector('[data-confirm="yes"]').onclick = () => finish(true);
    root.querySelector('[data-confirm="no"]').onclick = () => finish(false);
    root.onclick = (event) => {
      if (event.target === root) {
        finish(false);
      }
    };
  });
}


/* ===== أيقونات الحالات الفاضية ===== */
const EMPTY_ICONS = {
  cart:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h2l2.4 10.2a2 2 0 0 0 2 1.6h7.2a2 2 0 0 0 2-1.5L20 7H6"/><circle cx="9.5" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/></svg>',
  box:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8.5 12 3.5 3 8.5v7L12 20.5l9-5z"/><path d="M3 8.5 12 13l9-4.5M12 13v7.5"/></svg>',
  list:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="4" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="4" cy="18" r="1.2" fill="currentColor" stroke="none"/></svg>',
  search:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  receipt:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>',
};

function emptyIcon(kind) {
  return '<div class="empty-icon">' + (EMPTY_ICONS[kind] || EMPTY_ICONS.cart) + "</div>";
}

/* ===== الرسم ===== */
function productRowHTML(product, showSection) {
  const out = !product.inStock;
  const initial = (product.name || "?").trim().charAt(0);
  const thumbStyle = product.photo ? ' style="background-image:url(&quot;' + product.photo + '&quot;)"' : "";
  const bits = [];
  if (product.unit) {
    bits.push(esc(product.unit));
  }
  if (product.note) {
    bits.push('<span class="product-note">' + esc(product.note) + "</span>");
  }
  if (showSection) {
    bits.push(esc(sectionName(product.sectionId)));
  }
  const oldPrice =
    product.oldPrice && product.oldPrice > product.price
      ? '<span class="price-old">' + formatNumber(product.oldPrice) + "</span>"
      : "";
  return (
    '<div class="product-row' + (out ? " is-out" : "") + '" data-id="' + product.id + '">' +
    '<div class="product-thumb"' + thumbStyle + ">" + (product.photo ? "" : esc(initial)) + "</div>" +
    '<div class="product-body">' +
    '<div class="product-name">' + esc(product.name) + (out ? ' <span class="badge-out">خلص</span>' : "") + "</div>" +
    '<div class="product-sub">' + bits.join('<span class="dot">·</span>') + "</div>" +
    "</div>" +
    '<div class="price-block">' +
    '<button class="price-btn" type="button" data-action="edit-price" data-id="' + product.id + '">' +
    formatNumber(product.price) + "<small>ج.م</small></button>" +
    oldPrice +
    "</div>" +
    '<button class="product-menu" type="button" data-action="product-menu" data-id="' + product.id + '" aria-label="خيارات الصنف">⋮</button>' +
    "</div>"
  );
}

function sectionsHTML() {
  const sections = sectionsSorted();
  if (!sections.length) {
    return (
      '<div class="empty">' +
      emptyIcon("cart") +
      "<h3>ابدأ بأول قسم</h3>" +
      "<p>قسّم بضاعتك زي ما تحب: ألبان، مشروبات، بقالة... وبعدها ضيف الأصناف والأسعار جوه كل قسم.</p>" +
      '<div class="suggest-row">' +
      SUGGESTED_SECTIONS.map(
        (name) => '<button class="suggest-chip" type="button" data-action="suggest-section" data-name="' + esc(name) + '">+ ' + esc(name) + "</button>"
      ).join("") +
      "</div>" +
      '<button class="btn btn-primary" type="button" data-action="new-section">قسم باسم تاني</button>' +
      "</div>"
    );
  }
  const cards = sections
    .map((section) => {
      const items = productsOf(section.id);
      const outCount = items.filter((product) => !product.inStock).length;
      const meta = items.length
        ? formatNumber(items.length) + " صنف" + (outCount ? " · " + formatNumber(outCount) + " خلص" : "")
        : "فاضي — ضيف أصناف";
      return (
        '<div class="section-card">' +
        '<button class="section-card-body" type="button" data-action="open-section" data-id="' + section.id + '">' +
        '<span class="section-card-name">' + esc(section.name) + "</span>" +
        '<span class="section-card-meta">' + meta + "</span>" +
        "</button>" +
        '<button class="section-card-menu" type="button" data-action="section-menu" data-id="' + section.id + '" aria-label="خيارات القسم">⋮</button>' +
        "</div>"
      );
    })
    .join("");
  const latest = lastUpdatedISO(state.products);
  return (
    '<div class="section-heading"><h2>أقسام المحل</h2><span class="hint">آخر تعديل ' + formatDate(latest) + "</span></div>" +
    '<div class="section-grid">' + cards +
    '<button class="add-tile" type="button" data-action="new-section"><span class="plus">+</span> قسم جديد</button>' +
    "</div>"
  );
}

function sectionDetailHTML(sectionId) {
  const section = sectionById(sectionId);
  if (!section) {
    route.sectionId = null;
    return sectionsHTML();
  }
  const items = sortProducts(productsOf(section.id));
  const list = items.length
    ? '<div class="product-list">' + items.map((product) => productRowHTML(product, false)).join("") + "</div>"
    : '<div class="empty">' + emptyIcon("box") + '<h3>القسم فاضي</h3>' +
      "<p>اكتب اسم الصنف وسعره فوق واضغط +، وتقدر تضيف كذا صنف مرة واحدة.</p>" +
      '<button class="btn btn-primary" type="button" data-action="new-product" data-id="' + section.id + '">ضيف صنف بتفاصيله</button></div>';
  return (
    '<div class="sub-header">' +
    '<button class="back-btn" type="button" data-action="back" aria-label="رجوع">→</button>' +
    '<div class="sub-header-title">' + esc(section.name) + "</div>" +
    '<div class="sub-header-count">' + formatNumber(items.length) + " صنف</div>" +
    "</div>" +
    '<form class="quick-add" data-form="quick-add" data-section="' + section.id + '">' +
    '<input type="text" name="name" placeholder="اسم الصنف" autocomplete="off" />' +
    '<input class="price-field" type="text" name="price" inputmode="decimal" placeholder="السعر" />' +
    '<button class="btn-icon" type="submit" aria-label="إضافة صنف">+</button>' +
    "</form>" +
    '<div class="quick-links">' +
    '<button class="btn btn-secondary btn-sm" type="button" data-action="new-product" data-id="' + section.id + '">+ صنف بتفاصيل</button>' +
    '<button class="btn btn-ghost btn-sm" type="button" data-action="bulk-add" data-id="' + section.id + '">إضافة كذا صنف مرة واحدة</button>' +
    "</div>" +
    list
  );
}

function productsHTML() {
  const visible = state.products.filter((product) => matchesQuery(product) && matchesFilter(product));
  if (!state.products.length) {
    return (
      '<div class="empty">' + emptyIcon("list") + '<h3>مفيش أصناف لسه</h3>' +
      "<p>ضيف الأصناف من جوه الأقسام، وهتلاقيها كلها هنا في قايمة واحدة.</p>" +
      '<button class="btn btn-primary" type="button" data-action="goto-sections">افتح الأقسام</button></div>'
    );
  }
  if (!visible.length) {
    return (
      '<div class="empty">' + emptyIcon("search") + '<h3>مفيش نتايج</h3>' +
      "<p>جرّب كلمة تانية أو شيَل الفلتر.</p>" +
      '<button class="btn btn-secondary" type="button" data-action="clear-search">مسح البحث والفلتر</button></div>'
    );
  }
  const sections = sectionsSorted();
  let html = "";
  let total = 0;
  sections.forEach((section) => {
    const items = sortProducts(visible.filter((product) => product.sectionId === section.id));
    if (!items.length) {
      return;
    }
    total += items.length;
    html +=
      '<div class="group-label">' + esc(section.name) + " · " + formatNumber(items.length) + "</div>" +
      '<div class="product-list">' + items.map((product) => productRowHTML(product, false)).join("") + "</div>";
  });
  const orphans = sortProducts(visible.filter((product) => !sectionById(product.sectionId)));
  if (orphans.length) {
    total += orphans.length;
    html +=
      '<div class="group-label">من غير قسم · ' + formatNumber(orphans.length) + "</div>" +
      '<div class="product-list">' + orphans.map((product) => productRowHTML(product, false)).join("") + "</div>";
  }
  return '<div class="section-heading"><h2>' + (query ? "نتايج البحث" : "كل الأصناف") +
    '</h2><span class="hint">' + formatNumber(total) + " صنف</span></div>" + html;
}

function listGroups(scope, excludeOut) {
  const groups = [];
  sectionsSorted().forEach((section) => {
    if (scope !== "all" && scope !== section.id) {
      return;
    }
    const items = sortProducts(productsOf(section.id)).filter((product) =>
      excludeOut ? product.inStock : true
    );
    if (items.length) {
      groups.push({ id: section.id, name: section.name, items: items });
    }
  });
  return groups;
}

function buildListText(scope) {
  const groups = listGroups(scope, shareHideOut);
  const all = groups.reduce((acc, group) => acc.concat(group.items), []);
  const lines = [];
  lines.push("*" + state.shopName + "*");
  lines.push("قايمة الأسعار — " + formatDate(lastUpdatedISO(all)));
  lines.push("");
  if (!groups.length) {
    lines.push("مفيش أصناف متاحة دلوقتي.");
    return lines.join("\n");
  }
  groups.forEach((group) => {
    lines.push("*" + group.name + "*");
    group.items.forEach((product) => {
      const unit = product.unit ? " (" + product.unit + ")" : "";
      const old =
        product.oldPrice && product.oldPrice > product.price
          ? " — قبل " + formatNumber(product.oldPrice)
          : "";
      lines.push("- " + product.name + unit + ": " + formatNumber(product.price) + " ج.م" + old);
    });
    lines.push("");
  });
  lines.push("الأسعار بالجنيه المصري.");
  return lines.join("\n").trim();
}

function listHTML() {
  const sections = sectionsSorted();
  if (!state.products.length) {
    return (
      '<div class="empty">' + emptyIcon("receipt") + '<h3>القايمة فاضية</h3>' +
      "<p>لما تضيف أصناف وأسعار، هتقدر تعمل منها قايمة نضيفة تبعتها لأي حد على واتساب — صورة أو نص.</p>" +
      '<button class="btn btn-primary" type="button" data-action="goto-sections">افتح الأقسام</button></div>'
    );
  }
  const scopeButtons =
    '<button class="scope-option' + (shareScope === "all" ? " is-active" : "") + '" type="button" data-action="set-scope" data-value="all">كل المحل</button>' +
    sections
      .map(
        (section) =>
          '<button class="scope-option' + (shareScope === section.id ? " is-active" : "") +
          '" type="button" data-action="set-scope" data-value="' + section.id + '">' + esc(section.name) + "</button>"
      )
      .join("");
  const text = buildListText(shareScope);
  const groups = listGroups(shareScope, shareHideOut);
  const count = groups.reduce((acc, group) => acc + group.items.length, 0);
  return (
    '<div class="panel">' +
    "<h2>القايمة اللي هتتشارك</h2>" +
    '<div class="scope-row">' + scopeButtons + "</div>" +
    '<div class="toggle-row"><span>استبعد اللي خلص من القايمة</span>' +
    '<button class="switch' + (shareHideOut ? " is-on" : "") + '" type="button" data-action="toggle-hideout" aria-label="استبعد اللي خلص"></button></div>' +
    '<div class="list-preview">' + esc(text) + "</div>" +
    '<p class="hint">' + formatNumber(count) + " صنف في القايمة · الأسعار بالجنيه المصري</p>" +
    "</div>" +
    '<div class="share-actions">' +
    '<button class="btn btn-primary" type="button" data-action="share-image">مشاركة صورة</button>' +
    '<button class="btn btn-secondary" type="button" data-action="share-text">مشاركة نص</button>' +
    "</div>"
  );
}

function settingsHTML() {
  const versionLine = "نسخة " + APP_VERSION + (isAndroidApp() ? " · أندرويد " + ANDROID_BUILD_NUMBER : " · ويب");
  return (
    '<div class="panel settings-card">' +
    '<div class="settings-row">' +
    '<div class="settings-row-text"><div class="settings-row-title">اسم المحل</div>' +
    '<div class="settings-row-sub">' + esc(state.shopName) + "</div></div>" +
    '<button class="btn btn-secondary btn-sm" type="button" data-action="rename-shop">تعديل</button>' +
    "</div>" +
    '<div class="settings-row">' +
    '<div class="settings-row-text"><div class="settings-row-title">نسخة احتياطية</div>' +
    '<div class="settings-row-sub">نزّل ملف فيه كل الأقسام والأصناف والأسعار</div></div>' +
    '<button class="btn btn-secondary btn-sm" type="button" data-action="export-backup">تصدير</button>' +
    "</div>" +
    '<div class="settings-row">' +
    '<div class="settings-row-text"><div class="settings-row-title">استيراد نسخة</div>' +
    '<div class="settings-row-sub">رجّع قايمتك على تليفون تاني من ملف</div></div>' +
    '<button class="btn btn-secondary btn-sm" type="button" data-action="import-backup">استيراد</button>' +
    "</div>" +
    '<div class="settings-row">' +
    '<div class="settings-row-text"><div class="settings-row-title">مسح كل البيانات</div>' +
    '<div class="settings-row-sub">' + formatNumber(state.sections.length) + " قسم و" + formatNumber(state.products.length) + " صنف</div></div>" +
    '<button class="btn btn-danger btn-sm" type="button" data-action="clear-all">مسح</button>' +
    "</div>" +
    "</div>" +
    '<div class="panel">' +
    "<h2>عن التطبيق</h2>" +
    '<p class="hint">قايمة أسعارك على تليفونك: تضيف الأقسام والأصناف والأسعار، تعدّل السعر بضغطة، وتشارك القايمة صورة أو نص.</p>' +
    '<p class="hint">البيانات محفوظة على الجهاز بس، والتطبيق شغال من غير إنترنت. اعمل نسخة احتياطية قبل ما تغيّر التليفون.</p>' +
    '<p class="hint">' + versionLine + "</p>" +
    "</div>"
  );
}

function renderChips() {
  const chips = document.getElementById("chips");
  const options = [
    { value: "all", label: "الكل" },
    { value: "out", label: "اللي خلص" },
    { value: "offer", label: "عليه خصم" },
  ];
  chips.innerHTML =
    options
      .map(
        (option) =>
          '<button class="chip' + (filter === option.value ? " is-active" : "") +
          '" type="button" data-action="set-filter" data-value="' + option.value + '">' + option.label + "</button>"
      )
      .join("") +
    '<button class="chip chip-sort" type="button" data-action="toggle-sort">' +
    (sortMode === "alpha" ? "أبجدي" : "الأحدث") + "</button>";
}

function render() {
  document.getElementById("shopTitle").textContent = state.shopName;
  document.getElementById("statCount").textContent = formatNumber(state.products.length);
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.classList.toggle("is-active", tab.dataset.tab === route.tab);
  });
  const showSearch = route.tab === "sections" || route.tab === "products";
  document.getElementById("searchBar").classList.toggle("is-hidden", !showSearch);
  const searchInput = document.getElementById("searchInput");
  if (searchInput.value !== query) {
    searchInput.value = query;
  }
  document.getElementById("searchClear").hidden = !query;
  const chips = document.getElementById("chips");
  chips.hidden = route.tab !== "products";
  if (!chips.hidden) {
    renderChips();
  }
  const view = document.getElementById("view");
  if (route.tab === "sections") {
    view.innerHTML = route.sectionId ? sectionDetailHTML(route.sectionId) : sectionsHTML();
  } else if (route.tab === "products") {
    view.innerHTML = productsHTML();
  } else if (route.tab === "list") {
    view.innerHTML = listHTML();
  } else {
    view.innerHTML = settingsHTML();
  }
}

/* ===== شيتات الإضافة والتعديل ===== */
function openSectionForm(section) {
  const isEdit = !!section;
  openSheet({
    title: isEdit ? "تعديل اسم القسم" : "قسم جديد",
    sub: isEdit ? "الاسم الجديد هيظهر في كل حاجة." : "مثال: ألبان، مشروبات، منظفات.",
    body:
      '<form data-form="section" data-id="' + (isEdit ? section.id : "") + '">' +
      '<div class="field"><label for="sfName">اسم القسم</label>' +
      '<input id="sfName" name="name" type="text" data-autofocus autocomplete="off" value="' +
      esc(isEdit ? section.name : "") + '" placeholder="اسم القسم" /></div>' +
      "</form>",
    actions:
      '<button class="btn btn-primary" type="button" data-action="submit-section" data-id="' +
      (isEdit ? section.id : "") + '">' + (isEdit ? "احفظ" : "ضيف القسم") + "</button>" +
      '<button class="btn btn-ghost" type="button" data-action="close-sheet">إلغاء</button>',
  });
}

function openSectionMenu(sectionId) {
  const section = sectionById(sectionId);
  if (!section) {
    return;
  }
  const ordered = sectionsSorted();
  const index = ordered.findIndex((item) => item.id === sectionId);
  const items = productsOf(sectionId).length;
  openSheet({
    title: section.name,
    sub: formatNumber(items) + " صنف في القسم",
    body:
      '<div class="menu-list">' +
      '<button class="menu-item" type="button" data-action="rename-section" data-id="' + sectionId + '">تعديل الاسم</button>' +
      '<button class="menu-item" type="button" data-action="move-section" data-id="' + sectionId + '" data-dir="-1"' +
      (index <= 0 ? " disabled" : "") + ">تحريك لفوق</button>" +
      '<button class="menu-item" type="button" data-action="move-section" data-id="' + sectionId + '" data-dir="1"' +
      (index === ordered.length - 1 ? " disabled" : "") + ">تحريك لتحت</button>" +
      '<button class="menu-item is-danger" type="button" data-action="delete-section" data-id="' + sectionId + '">مسح القسم</button>' +
      "</div>",
  });
}

function openProductMenu(productId) {
  const product = productById(productId);
  if (!product) {
    return;
  }
  openSheet({
    title: product.name,
    sub: formatNumber(product.price) + " ج.م" + (product.unit ? " · " + product.unit : ""),
    body:
      '<div class="menu-list">' +
      '<button class="menu-item" type="button" data-action="edit-product" data-id="' + productId + '">تعديل الصنف</button>' +
      '<button class="menu-item" type="button" data-action="toggle-stock-product" data-id="' + productId + '">' +
      (product.inStock ? "علّمه خلص" : "رجّعه متوفر") + "</button>" +
      '<button class="menu-item is-danger" type="button" data-action="delete-product" data-id="' + productId + '">مسح الصنف</button>' +
      "</div>",
  });
}

function openProductForm(options) {
  const product = options.product || null;
  const sections = sectionsSorted();
  if (!sections.length) {
    openSectionForm(null);
    return;
  }
  const sectionId = product ? product.sectionId : options.sectionId || sections[0].id;
  formDraft = {
    photo: product ? product.photo : "",
    inStock: product ? product.inStock : true,
  };
  const unit = product ? product.unit : "";
  const unitChips = UNITS.map(
    (value) =>
      '<button class="unit-chip' + (value === unit ? " is-active" : "") +
      '" type="button" data-action="pick-unit" data-value="' + esc(value) + '">' + esc(value) + "</button>"
  ).join("");
  const photoStyle = formDraft.photo
    ? ' style="background-image:url(&quot;' + formDraft.photo + '&quot;)"'
    : "";
  openSheet({
    title: product ? "تعديل الصنف" : "صنف جديد",
    sub: product ? "" : "املأ اللي يهمك، والباقي سيبه فاضي.",
    body:
      '<form data-form="product" data-id="' + (product ? product.id : "") + '">' +
      '<div class="field"><label for="pfName">اسم الصنف</label>' +
      '<input id="pfName" name="name" type="text" data-autofocus autocomplete="off" value="' +
      esc(product ? product.name : "") + '" placeholder="مثال: لبن جهينة 1 لتر" /></div>' +
      '<div class="field"><label for="pfPrice">السعر بالجنيه</label>' +
      '<input id="pfPrice" name="price" type="text" inputmode="decimal" value="' +
      (product ? formatNumber(product.price) : "") + '" placeholder="0" /></div>' +
      '<div class="field"><label for="pfOld">السعر قبل الخصم (اختياري)</label>' +
      '<input id="pfOld" name="oldPrice" type="text" inputmode="decimal" value="' +
      (product && product.oldPrice ? formatNumber(product.oldPrice) : "") +
      '" placeholder="سيبه فاضي لو مفيش خصم" /></div>' +
      '<div class="field"><label>الوحدة</label><div class="unit-row">' + unitChips + "</div>" +
      '<input name="unit" type="text" value="' + esc(unit) +
      '" placeholder="أو اكتب الوحدة بنفسك" style="margin-top:8px" /></div>' +
      '<div class="field"><label for="pfSection">القسم</label><select id="pfSection" name="sectionId">' +
      sections
        .map(
          (section) =>
            '<option value="' + section.id + '"' + (section.id === sectionId ? " selected" : "") + ">" +
            esc(section.name) + "</option>"
        )
        .join("") +
      "</select></div>" +
      '<div class="field"><label for="pfNote">ملاحظة (اختياري)</label>' +
      '<input id="pfNote" name="note" type="text" value="' + esc(product ? product.note : "") +
      '" placeholder="مثال: عرض لحد آخر الشهر" /></div>' +
      '<div class="field"><label>صورة (اختياري)</label><div class="photo-row">' +
      '<div class="photo-preview" id="pfPhotoPreview"' + photoStyle + ">" +
      (formDraft.photo ? "" : "مفيش صورة") + "</div>" +
      '<button class="btn btn-secondary btn-sm" type="button" data-action="pick-photo">اختار صورة</button>' +
      '<button class="btn btn-ghost btn-sm" type="button" data-action="clear-photo">امسح</button>' +
      "</div>" +
      '<input type="file" id="pfPhotoInput" accept="image/*" hidden /></div>' +
      '<div class="toggle-row"><span>متوفر في المحل</span>' +
      '<button class="switch' + (formDraft.inStock ? " is-on" : "") +
      '" type="button" data-action="toggle-stock" aria-label="متوفر"></button></div>' +
      "</form>",
    actions:
      '<button class="btn btn-primary" type="button" data-action="submit-product" data-id="' +
      (product ? product.id : "") + '">' + (product ? "احفظ التعديل" : "ضيف الصنف") + "</button>" +
      '<button class="btn btn-ghost" type="button" data-action="close-sheet">إلغاء</button>',
  });
}

function openBulkAdd(sectionId) {
  const section = sectionById(sectionId);
  openSheet({
    title: "إضافة كذا صنف مرة واحدة",
    sub: "كل سطر: اسم الصنف - السعر. مثال: لبن جهينة 1 لتر - 45",
    body:
      '<form data-form="bulk" data-id="' + sectionId + '">' +
      '<div class="field"><textarea name="lines" data-autofocus placeholder="لبن جهينة 1 لتر - 45&#10;جبنة بيضاء كيلو - 120&#10;مياه 1.5 لتر - 6"></textarea></div>' +
      (section ? '<p class="hint">هيتضافوا في قسم ' + esc(section.name) + "</p>" : "") +
      "</form>",
    actions:
      '<button class="btn btn-primary" type="button" data-action="submit-bulk" data-id="' + sectionId + '">ضيف الأصناف</button>' +
      '<button class="btn btn-ghost" type="button" data-action="close-sheet">إلغاء</button>',
  });
}

function openRenameShop() {
  openSheet({
    title: "اسم المحل",
    sub: "بيظهر في أول القايمة اللي بتشاركها.",
    body:
      '<form data-form="shop">' +
      '<div class="field"><label for="shopNameInput">الاسم</label>' +
      '<input id="shopNameInput" name="name" type="text" data-autofocus value="' + esc(state.shopName) +
      '" placeholder="سوبر ماركت" /></div></form>',
    actions:
      '<button class="btn btn-primary" type="button" data-action="submit-shop">احفظ</button>' +
      '<button class="btn btn-ghost" type="button" data-action="close-sheet">إلغاء</button>',
  });
}

/* ===== تعديل السعر في المكان ===== */
function beginPriceEdit(productId) {
  const product = productById(productId);
  const row = document.querySelector('.product-row[data-id="' + productId + '"]');
  if (!product || !row) {
    return;
  }
  const button = row.querySelector(".price-btn");
  if (!button) {
    return;
  }
  const input = document.createElement("input");
  input.className = "price-input";
  input.type = "text";
  input.inputMode = "decimal";
  input.value = formatNumber(product.price);
  button.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const commit = (save) => {
    if (done) {
      return;
    }
    done = true;
    if (save) {
      const value = parsePrice(input.value);
      if (value === null) {
        showToast("السعر ده مش مفهوم، جرّب رقم زي 12.5");
      } else if (value !== product.price) {
        product.price = value;
        product.updatedAt = new Date().toISOString();
        saveState();
        showToast("اتحفظ السعر");
      }
    }
    render();
  };
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commit(true);
    } else if (event.key === "Escape") {
      commit(false);
    }
  });
  input.addEventListener("blur", () => commit(true));
}

/* ===== الأحداث ===== */
function focusField(form, name) {
  const field = form.querySelector('[name="' + name + '"]');
  if (field) {
    field.focus();
    if (typeof field.select === "function") {
      field.select();
    }
  }
}

function createSection(name) {
  const trimmed = String(name || "").trim();
  if (!trimmed) {
    showToast("اكتب اسم القسم");
    return null;
  }
  const exists = state.sections.some((section) => normArabic(section.name) === normArabic(trimmed));
  if (exists) {
    showToast("فيه قسم بالاسم ده بالفعل");
    return null;
  }
  const maxOrder = state.sections.reduce((acc, section) => Math.max(acc, section.order), -1);
  const section = { id: uid("sec"), name: trimmed, order: maxOrder + 1, createdAt: new Date().toISOString() };
  state.sections.push(section);
  saveState();
  return section;
}

function submitSectionForm(id) {
  const form = document.querySelector('#sheetRoot [data-form="section"]');
  if (!form) {
    return;
  }
  const name = form.querySelector('[name="name"]').value.trim();
  if (!name) {
    showToast("اكتب اسم القسم");
    focusField(form, "name");
    return;
  }
  if (id) {
    const section = sectionById(id);
    if (!section) {
      return;
    }
    section.name = name;
    saveState();
    closeSheet();
    render();
    showToast("اتغير اسم القسم");
    return;
  }
  const section = createSection(name);
  if (!section) {
    return;
  }
  closeSheet();
  route.tab = "sections";
  route.sectionId = section.id;
  render();
  showToast("اتضاف قسم " + section.name);
}

function submitProductForm(id) {
  const form = document.querySelector('#sheetRoot [data-form="product"]');
  if (!form) {
    return;
  }
  const name = form.querySelector('[name="name"]').value.trim();
  const price = parsePrice(form.querySelector('[name="price"]').value);
  const oldPrice = parsePrice(form.querySelector('[name="oldPrice"]').value);
  const unit = form.querySelector('[name="unit"]').value.trim();
  const note = form.querySelector('[name="note"]').value.trim();
  const sectionId = form.querySelector('[name="sectionId"]').value;
  if (!name) {
    showToast("اكتب اسم الصنف");
    focusField(form, "name");
    return;
  }
  if (price === null) {
    showToast("اكتب سعر الصنف بالأرقام");
    focusField(form, "price");
    return;
  }
  const now = new Date().toISOString();
  const keepOld = oldPrice !== null && oldPrice > price ? oldPrice : null;
  if (id) {
    const product = productById(id);
    if (!product) {
      return;
    }
    product.name = name;
    product.price = price;
    product.oldPrice = keepOld;
    product.unit = unit;
    product.note = note;
    product.sectionId = sectionId || product.sectionId;
    product.photo = formDraft.photo;
    product.inStock = formDraft.inStock;
    product.updatedAt = now;
    saveState();
    closeSheet();
    render();
    showToast("اتحفظ التعديل");
    return;
  }
  state.products.push({
    id: uid("prd"),
    sectionId: sectionId,
    name: name,
    price: price,
    oldPrice: keepOld,
    unit: unit,
    note: note,
    photo: formDraft.photo,
    inStock: formDraft.inStock,
    createdAt: now,
    updatedAt: now,
  });
  saveState();
  closeSheet();
  render();
  showToast("اتضاف " + name);
}

function parseBulkLines(text) {
  const added = [];
  const skipped = [];
  String(text)
    .split(/\r?\n/)
    .forEach((line) => {
      const raw = line.trim();
      if (!raw) {
        return;
      }
      const match = raw.match(/^(.*?)[\s\-–—:|]+\s*([\d٠-٩۰-۹][\d٠-٩۰-۹.,]*)\s*$/);
      if (!match) {
        skipped.push(raw);
        return;
      }
      const name = match[1].replace(/[\s\-–—:|]+$/, "").trim();
      const price = parsePrice(match[2]);
      if (!name || price === null) {
        skipped.push(raw);
        return;
      }
      added.push({ name: name, price: price });
    });
  return { added: added, skipped: skipped };
}

function submitBulkForm(sectionId) {
  const form = document.querySelector('#sheetRoot [data-form="bulk"]');
  if (!form) {
    return;
  }
  const text = form.querySelector('[name="lines"]').value;
  const result = parseBulkLines(text);
  if (!result.added.length) {
    showToast("مفيش سطور مفهومة. اكتب: اسم الصنف - السعر");
    return;
  }
  const now = new Date().toISOString();
  result.added.forEach((item) => {
    state.products.push({
      id: uid("prd"),
      sectionId: sectionId,
      name: item.name,
      price: item.price,
      oldPrice: null,
      unit: "",
      note: "",
      photo: "",
      inStock: true,
      createdAt: now,
      updatedAt: now,
    });
  });
  saveState();
  closeSheet();
  render();
  showToast(
    "اتضاف " + formatNumber(result.added.length) + " صنف" +
      (result.skipped.length ? " · و" + formatNumber(result.skipped.length) + " سطر مش مفهوم" : "")
  );
}

function submitShopForm() {
  const form = document.querySelector('#sheetRoot [data-form="shop"]');
  if (!form) {
    return;
  }
  const name = form.querySelector('[name="name"]').value.trim();
  if (!name) {
    showToast("اكتب اسم المحل");
    return;
  }
  state.shopName = name;
  saveState();
  closeSheet();
  render();
  showToast("اتحفظ اسم المحل");
}

function moveSection(sectionId, direction) {
  const ordered = sectionsSorted();
  const index = ordered.findIndex((section) => section.id === sectionId);
  const swapIndex = index + direction;
  if (index < 0 || swapIndex < 0 || swapIndex >= ordered.length) {
    return;
  }
  const current = ordered[index];
  const other = ordered[swapIndex];
  const temp = current.order;
  current.order = other.order;
  other.order = temp;
  saveState();
  closeSheet();
  render();
}

async function deleteSection(sectionId) {
  const section = sectionById(sectionId);
  if (!section) {
    return;
  }
  const count = productsOf(sectionId).length;
  const ok = await askConfirm({
    title: "مسح قسم " + section.name,
    message: count
      ? "هيتم مسح القسم و" + formatNumber(count) + " صنف جواه. مش هينفع نرجّعهم بعد كده."
      : "القسم فاضي، هيتم مسحه.",
    confirmLabel: "امسح",
    danger: true,
  });
  if (!ok) {
    return;
  }
  state.products = state.products.filter((product) => product.sectionId !== sectionId);
  state.sections = state.sections.filter((item) => item.id !== sectionId);
  if (route.sectionId === sectionId) {
    route.sectionId = null;
  }
  if (shareScope === sectionId) {
    shareScope = "all";
  }
  saveState();
  closeSheet();
  render();
  showToast("اتمسح القسم");
}

async function deleteProduct(productId) {
  const product = productById(productId);
  if (!product) {
    return;
  }
  const ok = await askConfirm({
    title: "مسح " + product.name,
    message: "هيتشال من القايمة خالص.",
    confirmLabel: "امسح",
    danger: true,
  });
  if (!ok) {
    return;
  }
  state.products = state.products.filter((item) => item.id !== productId);
  saveState();
  closeSheet();
  render();
  showToast("اتمسح الصنف");
}

function handleAction(event) {
  const target = event.target.closest ? event.target.closest("[data-action]") : null;
  if (!target) {
    return;
  }
  const action = target.dataset.action;
  const id = target.dataset.id || "";
  switch (action) {
    case "open-section":
      route.tab = "sections";
      route.sectionId = id;
      render();
      window.scrollTo({ top: 0 });
      break;
    case "back":
      route.sectionId = null;
      render();
      break;
    case "new-section":
      openSectionForm(null);
      break;
    case "suggest-section": {
      const section = createSection(target.dataset.name);
      if (section) {
        route.tab = "sections";
        route.sectionId = section.id;
        render();
        showToast("اتضاف قسم " + section.name + " — ضيف الأصناف جواه");
      }
      break;
    }
    case "section-menu":
      openSectionMenu(id);
      break;
    case "rename-section": {
      const section = sectionById(id);
      if (section) {
        openSectionForm(section);
      }
      break;
    }
    case "move-section":
      moveSection(id, Number(target.dataset.dir));
      break;
    case "delete-section":
      deleteSection(id);
      break;
    case "new-product":
      openProductForm({ sectionId: id });
      break;
    case "bulk-add":
      openBulkAdd(id);
      break;
    case "product-menu":
      openProductMenu(id);
      break;
    case "edit-product": {
      const product = productById(id);
      if (product) {
        openProductForm({ product: product });
      }
      break;
    }
    case "edit-price":
      beginPriceEdit(id);
      break;
    case "toggle-stock-product": {
      const product = productById(id);
      if (!product) {
        return;
      }
      product.inStock = !product.inStock;
      product.updatedAt = new Date().toISOString();
      saveState();
      closeSheet();
      render();
      showToast(product.inStock ? "رجع متوفر" : "اتعلّم خلص");
      break;
    }
    case "delete-product":
      deleteProduct(id);
      break;
    case "submit-section":
      submitSectionForm(id);
      break;
    case "submit-product":
      submitProductForm(id);
      break;
    case "submit-bulk":
      submitBulkForm(id);
      break;
    case "submit-shop":
      submitShopForm();
      break;
    case "close-sheet":
      closeSheet();
      break;
    case "pick-unit": {
      const row = target.parentElement;
      if (row) {
        row.querySelectorAll(".unit-chip").forEach((chip) => {
          chip.classList.toggle("is-active", chip === target);
        });
      }
      const form = target.closest("form");
      const input = form && form.querySelector('[name="unit"]');
      if (input) {
        input.value = target.dataset.value || "";
      }
      break;
    }
    case "pick-photo": {
      const input = document.getElementById("pfPhotoInput");
      if (input) {
        input.click();
      }
      break;
    }
    case "clear-photo": {
      formDraft.photo = "";
      const preview = document.getElementById("pfPhotoPreview");
      if (preview) {
        preview.style.backgroundImage = "";
        preview.textContent = "مفيش صورة";
      }
      break;
    }
    case "toggle-stock": {
      formDraft.inStock = !formDraft.inStock;
      target.classList.toggle("is-on", formDraft.inStock);
      break;
    }
    case "rename-shop":
      openRenameShop();
      break;
    case "set-filter":
      filter = target.dataset.value || "all";
      render();
      break;
    case "toggle-sort":
      sortMode = sortMode === "alpha" ? "new" : "alpha";
      render();
      break;
    case "set-scope":
      shareScope = target.dataset.value || "all";
      render();
      break;
    case "toggle-hideout":
      shareHideOut = !shareHideOut;
      render();
      break;
    case "share-image":
      sharePriceListImage();
      break;
    case "share-text":
      sharePriceListText();
      break;
    case "export-backup":
      exportBackup();
      break;
    case "import-backup":
      document.getElementById("importFileInput").click();
      break;
    case "clear-all":
      clearAll();
      break;
    case "goto-sections":
      route.tab = "sections";
      route.sectionId = null;
      render();
      break;
    case "clear-search":
      query = "";
      filter = "all";
      render();
      break;
    default:
      break;
  }
}

function handleSubmit(event) {
  const form = event.target;
  const kind = form.dataset ? form.dataset.form : "";
  if (!kind) {
    return;
  }
  event.preventDefault();
  if (kind === "quick-add") {
    const nameInput = form.querySelector('[name="name"]');
    const priceInput = form.querySelector('[name="price"]');
    const name = nameInput.value.trim();
    const price = parsePrice(priceInput.value);
    if (!name) {
      showToast("اكتب اسم الصنف");
      nameInput.focus();
      return;
    }
    if (price === null) {
      showToast("اكتب السعر");
      priceInput.focus();
      return;
    }
    const now = new Date().toISOString();
    state.products.push({
      id: uid("prd"),
      sectionId: form.dataset.section,
      name: name,
      price: price,
      oldPrice: null,
      unit: "",
      note: "",
      photo: "",
      inStock: true,
      createdAt: now,
      updatedAt: now,
    });
    saveState();
    render();
    const fresh = document.querySelector('[data-form="quick-add"]');
    if (fresh) {
      fresh.querySelector('[name="name"]').focus();
    }
    showToast("اتضاف " + name + " — " + formatNumber(price) + " ج.م");
    return;
  }
  if (kind === "product") {
    submitProductForm(form.dataset.id || "");
  } else if (kind === "section") {
    submitSectionForm(form.dataset.id || "");
  } else if (kind === "bulk") {
    submitBulkForm(form.dataset.id || "");
  } else if (kind === "shop") {
    submitShopForm();
  }
}

function handleChange(event) {
  const target = event.target;
  if (!target || !target.id) {
    return;
  }
  if (target.id === "pfPhotoInput") {
    const file = target.files && target.files[0];
    if (!file) {
      return;
    }
    readPhoto(file)
      .then((dataUrl) => {
        formDraft.photo = dataUrl;
        const preview = document.getElementById("pfPhotoPreview");
        if (preview) {
          preview.style.backgroundImage = 'url("' + dataUrl + '")';
          preview.textContent = "";
        }
      })
      .catch(() => showToast("مش عارف أقرا الصورة دي"));
  }
}

/* ===== الصور ===== */
function readPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        const scale = Math.min(1, MAX_PHOTO_SIDE / Math.max(image.width, image.height));
        const width = Math.max(1, Math.round(image.width * scale));
        const height = Math.max(1, Math.round(image.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(image, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", PHOTO_QUALITY));
      };
      image.onerror = () => reject(new Error("image"));
      image.src = String(reader.result || "");
    };
    reader.onerror = () => reject(new Error("read"));
    reader.readAsDataURL(file);
  });
}

/* ===== صورة القايمة ===== */
const FONT_STACK = '"Noto Kufi Arabic","Segoe UI",Tahoma,Arial,sans-serif';

function truncateToWidth(ctx, text, maxWidth) {
  const value = String(text == null ? "" : text);
  if (ctx.measureText(value).width <= maxWidth) {
    return value;
  }
  let result = value;
  while (result.length > 1 && ctx.measureText(result + "…").width > maxWidth) {
    result = result.slice(0, -1);
  }
  return result + "…";
}

function wrapToWidth(ctx, text, maxWidth, maxLines) {
  const words = String(text == null ? "" : text).split(/\s+/).filter(Boolean);
  const lines = [];
  let current = "";
  let index = 0;
  while (index < words.length) {
    const test = current ? current + " " + words[index] : words[index];
    if (!current || ctx.measureText(test).width <= maxWidth) {
      current = test;
      index += 1;
      continue;
    }
    lines.push(current);
    current = "";
    if (lines.length === maxLines) {
      break;
    }
  }
  if (lines.length < maxLines) {
    if (current) {
      lines.push(current);
    }
  } else if (index < words.length || current) {
    lines[maxLines - 1] = lines[maxLines - 1] + " …";
  }
  const result = lines.length ? lines : [""];
  return result.map((line) => truncateToWidth(ctx, line, maxWidth));
}

function buildListCanvas(scope) {
  const groups = listGroups(scope, shareHideOut);
  const all = groups.reduce((acc, group) => acc.concat(group.items), []);
  const W = 1080;
  const PAD = 64;
  const contentW = W - PAD * 2;
  const headH = 250;
  const footerH = 110;
  const sectionH = 92;
  const gapH = 16;
  const lineH = 38;

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");

  const nameFont = "600 34px " + FONT_STACK;
  const unitFont = "400 27px " + FONT_STACK;
  const priceFont = "700 34px " + FONT_STACK;
  const oldFont = "400 26px " + FONT_STACK;

  /* قياس مسبق: كل صنف ممكن ياخد سطر أو سطرين للاسم */
  const prepared = groups.map((group) => ({
    name: group.name,
    items: group.items.map((product) => {
      const priceText = formatNumber(product.price) + " ج.م";
      ctx.font = priceFont;
      const priceWidth = ctx.measureText(priceText).width;
      const unitText = product.unit ? "(" + product.unit + ")" : "";
      ctx.font = unitFont;
      const unitWidth = unitText ? ctx.measureText(unitText).width : 0;
      ctx.font = nameFont;
      const nameMax = contentW - priceWidth - 36 - (unitWidth ? unitWidth + 14 : 0);
      const lines = wrapToWidth(ctx, product.name, Math.max(110, nameMax), 2);
      const rowH = lines.length > 1 ? 108 : 66;
      return { product: product, priceText: priceText, priceWidth: priceWidth, unitText: unitText, lines: lines, rowH: rowH };
    }),
  }));

  let height = headH + 22 + footerH;
  prepared.forEach((group, index) => {
    height += sectionH;
    group.items.forEach((item) => {
      height += item.rowH;
    });
    if (index < prepared.length - 1) {
      height += gapH;
    }
  });
  if (!prepared.length) {
    height += 120;
  }

  canvas.width = W;
  canvas.height = Math.max(height, 760);

  ctx.fillStyle = "#f7f4ec";
  ctx.fillRect(0, 0, W, canvas.height);
  ctx.direction = "rtl";
  ctx.textBaseline = "alphabetic";

  /* الهيدر */
  ctx.fillStyle = "#14532d";
  ctx.fillRect(0, 0, W, headH);
  ctx.textAlign = "right";
  ctx.fillStyle = "#f6faf6";
  ctx.font = "700 64px " + FONT_STACK;
  ctx.fillText(truncateToWidth(ctx, state.shopName, contentW - 170), W - PAD, 118);
  ctx.fillStyle = "#bcd8c4";
  ctx.font = "400 31px " + FONT_STACK;
  ctx.fillText("قايمة الأسعار · " + formatDate(lastUpdatedISO(all)), W - PAD, 174);
  ctx.fillStyle = "#e08b09";
  ctx.fillRect(W - PAD - 104, 202, 104, 7);
  ctx.textAlign = "left";
  ctx.fillStyle = "#bcd8c4";
  ctx.font = "400 30px " + FONT_STACK;
  ctx.fillText(formatNumber(all.length) + " صنف", PAD, 174);

  let y = headH + 22;

  if (!prepared.length) {
    ctx.textAlign = "center";
    ctx.fillStyle = "#6d7c72";
    ctx.font = "400 34px " + FONT_STACK;
    ctx.fillText("مفيش أصناف متاحة دلوقتي", W / 2, y + 70);
    y += 120;
  }

  prepared.forEach((group, groupIndex) => {
    /* عنوان القسم */
    ctx.textAlign = "right";
    ctx.fillStyle = "#14532d";
    ctx.font = "700 40px " + FONT_STACK;
    ctx.fillText(truncateToWidth(ctx, group.name, contentW), W - PAD, y + 50);
    ctx.fillStyle = "#e08b09";
    ctx.fillRect(W - PAD - 58, y + 62, 58, 5);
    ctx.fillStyle = "#e6e1d6";
    ctx.fillRect(PAD, y + 84, contentW, 1);
    y += sectionH;

    group.items.forEach((item, index) => {
      const product = item.product;
      if (index % 2 === 0) {
        ctx.fillStyle = "rgba(255,255,255,0.62)";
        ctx.fillRect(PAD - 16, y, contentW + 32, item.rowH - 6);
      }
      const single = item.lines.length === 1;
      const firstBaseline = y + (single ? 43 : 41);

      /* اسم الصنف */
      ctx.textAlign = "right";
      ctx.font = nameFont;
      ctx.fillStyle = product.inStock ? "#17241d" : "#8b978f";
      item.lines.forEach((line, lineIndex) => {
        ctx.fillText(line, W - PAD, firstBaseline + lineIndex * lineH);
      });
      if (item.unitText) {
        const lastIndex = item.lines.length - 1;
        const lastWidth = ctx.measureText(item.lines[lastIndex]).width;
        ctx.font = unitFont;
        ctx.fillStyle = "#6d7c72";
        ctx.fillText(item.unitText, W - PAD - lastWidth - 12, firstBaseline + lastIndex * lineH);
      }

      /* السعر */
      const priceLeft = PAD + 6;
      ctx.textAlign = "left";
      ctx.font = priceFont;
      ctx.fillStyle = "#14532d";
      ctx.fillText(item.priceText, priceLeft, firstBaseline);
      if (product.oldPrice && product.oldPrice > product.price) {
        ctx.font = oldFont;
        ctx.fillStyle = "#9aa79f";
        const oldText = formatNumber(product.oldPrice);
        ctx.fillText(oldText, priceLeft + item.priceWidth + 14, firstBaseline);
        const oldWidth = ctx.measureText(oldText).width;
        ctx.fillRect(priceLeft + item.priceWidth + 14, firstBaseline - 9, oldWidth, 2);
      }
      y += item.rowH;
    });

    if (groupIndex < prepared.length - 1) {
      y += gapH;
    }
  });

  /* الفوتر */
  ctx.fillStyle = "#e6e1d6";
  ctx.fillRect(PAD, canvas.height - footerH + 6, contentW, 1);
  ctx.textAlign = "center";
  ctx.fillStyle = "#9aa79f";
  ctx.font = "400 26px " + FONT_STACK;
  ctx.fillText("اتعملت بتطبيق سوبر ماركت", W / 2, canvas.height - 46);

  return canvas;
}

/* ===== المشاركة والتنزيل ===== */
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    link.remove();
  }, 1500);
}

function copyText(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
  }
  return Promise.resolve(fallbackCopy(text));
}

function fallbackCopy(text) {
  const area = document.createElement("textarea");
  area.value = text;
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  try {
    document.execCommand("copy");
  } catch (error) {
    /* المتصفح مش سامح بالنسخ */
  }
  area.remove();
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error("read"));
    reader.readAsDataURL(blob);
  });
}

function canvasToBlob(canvas) {
  return new Promise((resolve) => {
    if (canvas.toBlob) {
      canvas.toBlob((blob) => resolve(blob), "image/png");
      return;
    }
    const dataUrl = canvas.toDataURL("image/png");
    const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    resolve(new Blob([bytes], { type: "image/png" }));
  });
}

function hasAndroidBridge() {
  return !!(window.AndroidBridge && typeof window.AndroidBridge.shareBase64 === "function");
}

async function shareOrSave(blob, filename, text) {
  if (hasAndroidBridge()) {
    try {
      const base64 = await blobToBase64(blob);
      window.AndroidBridge.shareBase64(filename, blob.type || "application/octet-stream", base64);
      return;
    } catch (error) {
      showToast("مش عارف أشارك الملف، هحاول أنزّله.");
    }
  }
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text: text || undefined });
      return;
    } catch (error) {
      if (error && error.name === "AbortError") {
        return;
      }
    }
  }
  downloadBlob(blob, filename);
  if (text) {
    copyText(text);
    showToast("نزّلت الصورة، والنص اتنسخ — الصقهم في واتساب.");
  } else {
    showToast("نزّلت الملف.");
  }
}

async function sharePriceListImage() {
  const groups = listGroups(shareScope, shareHideOut);
  const total = groups.reduce((acc, group) => acc + group.items.length, 0);
  if (!total) {
    showToast("مفيش أصناف في القايمة دي");
    return;
  }
  showToast("بجهّز الصورة...");
  const canvas = buildListCanvas(shareScope);
  const blob = await canvasToBlob(canvas);
  const filename = "price-list-" + dateStamp() + ".png";
  await shareOrSave(blob, filename, buildListText(shareScope));
}

async function sharePriceListText() {
  const groups = listGroups(shareScope, shareHideOut);
  const total = groups.reduce((acc, group) => acc + group.items.length, 0);
  if (!total) {
    showToast("مفيش أصناف في القايمة دي");
    return;
  }
  const text = buildListText(shareScope);
  if (hasAndroidBridge() && typeof window.AndroidBridge.shareText === "function") {
    window.AndroidBridge.shareText(text);
    return;
  }
  if (navigator.share) {
    try {
      await navigator.share({ text: text });
      return;
    } catch (error) {
      if (error && error.name === "AbortError") {
        return;
      }
    }
  }
  await copyText(text);
  showToast("اتنسخ النص — الصقه في واتساب أو أي مكان.");
}

/* ===== النسخة الاحتياطية ===== */
function exportBackup() {
  const payload = {
    app: "supermarket",
    exportedAt: new Date().toISOString(),
    version: APP_VERSION,
    shopName: state.shopName,
    sections: state.sections,
    products: state.products,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const filename = "supermarket-backup-" + dateStamp() + ".json";
  shareOrSave(blob, filename, "");
}

function importBackup(file) {
  const reader = new FileReader();
  reader.onload = () => {
    let data = null;
    try {
      data = JSON.parse(String(reader.result || ""));
    } catch (error) {
      data = null;
    }
    if (!data || !Array.isArray(data.sections) || !Array.isArray(data.products)) {
      showToast("الملف ده مش نسخة احتياطية صالحة");
      return;
    }
    askConfirm({
      title: "استيراد نسخة",
      message:
        "هيتم استبدال اللي عندك (" + formatNumber(state.products.length) + " صنف) بـ " +
        formatNumber(data.products.length) + " صنف و" + formatNumber(data.sections.length) + " قسم من الملف.",
      confirmLabel: "استورد",
    }).then((ok) => {
      if (!ok) {
        return;
      }
      const restored = normalizeState(data);
      state.sections = restored.sections;
      state.products = restored.products;
      if (typeof data.shopName === "string" && data.shopName.trim()) {
        state.shopName = data.shopName.trim();
      }
      route.sectionId = null;
      shareScope = "all";
      saveState();
      render();
      showToast("تم الاستيراد: " + formatNumber(state.products.length) + " صنف");
    });
  };
  reader.onerror = () => showToast("مش عارف أقرا الملف");
  reader.readAsText(file);
}

async function clearAll() {
  const ok = await askConfirm({
    title: "مسح كل البيانات",
    message: "هيتم مسح كل الأقسام والأصناف (" + formatNumber(state.products.length) + " صنف). اعمل نسخة احتياطية الأول لو محتاجها.",
    confirmLabel: "امسح الكل",
    danger: true,
  });
  if (!ok) {
    return;
  }
  state.sections = [];
  state.products = [];
  route.sectionId = null;
  route.tab = "sections";
  shareScope = "all";
  saveState();
  render();
  showToast("اتمسح كل حاجة");
}

/* ===== إشعار التحديث ===== */
function readStoredValue(key) {
  try {
    return localStorage.getItem(key) || "";
  } catch (error) {
    return "";
  }
}

function writeStoredValue(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (error) {
    return false;
  }
}

function showUpdateBanner(message, buttonLabel, onPress, versionKey) {
  const banner = document.getElementById("updateBanner");
  const text = document.getElementById("updateBannerText");
  const button = document.getElementById("updateBannerButton");
  const close = document.getElementById("updateBannerClose");
  if (!banner || !text || !button || !close) {
    return;
  }
  if (readStoredValue(UPDATE_DISMISSED_STORAGE_KEY) === versionKey) {
    return;
  }
  text.textContent = message;
  button.textContent = buttonLabel;
  button.onclick = onPress;
  close.onclick = () => {
    writeStoredValue(UPDATE_DISMISSED_STORAGE_KEY, versionKey);
    banner.hidden = true;
  };
  banner.hidden = false;
}

function openLatestReleasePage() {
  window.location.href = LATEST_RELEASE_PAGE_URL;
}

function setupWebUpdate() {
  if (!("serviceWorker" in navigator)) {
    return;
  }
  let registration = null;
  let announced = false;
  const hadController = !!navigator.serviceWorker.controller;

  const applyWebUpdate = () => {
    let reloaded = false;
    const reload = () => {
      if (reloaded) {
        return;
      }
      reloaded = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", reload, { once: true });
    if (registration && registration.waiting) {
      registration.waiting.postMessage({ type: "SKIP_WAITING" });
      window.setTimeout(reload, 1500);
      return;
    }
    reload();
  };

  const announce = () => {
    if (announced) {
      return;
    }
    fetch("./sw.js?ts=" + Date.now(), { cache: "no-store" })
      .then((response) => (response.ok ? response.text() : ""))
      .then((text) => {
        const match = /CACHE_NAME\s*=\s*"supermarket-v(\d+)"/.exec(text);
        const latestVersion = match ? Number(match[1]) : 0;
        if (!latestVersion || latestVersion <= Number(APP_VERSION)) {
          return;
        }
        announced = true;
        showUpdateBanner(
          "فيه نسخة جديدة من التطبيق. اضغط تحديث عشان تشتغل عليها.",
          "تحديث",
          applyWebUpdate,
          "web:" + latestVersion
        );
      })
      .catch(() => {});
  };

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadController) {
      announce();
    }
  });

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("./sw.js")
      .then((registered) => {
        registration = registered;
        registered.addEventListener("updatefound", () => {
          const installing = registered.installing;
          if (!installing) {
            return;
          }
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed") {
              announce();
            }
          });
        });
        announce();
      })
      .catch(() => {});
  });
}

function setupAndroidUpdate() {
  if (!isAndroidApp()) {
    return;
  }
  const ownBuild = Number(ANDROID_BUILD_NUMBER);
  const options = { cache: "no-store" };
  let timeoutId = null;
  if (typeof AbortController === "function") {
    const controller = new AbortController();
    options.signal = controller.signal;
    timeoutId = window.setTimeout(() => controller.abort(), 8000);
  }
  const clearTimer = () => {
    if (timeoutId) {
      window.clearTimeout(timeoutId);
      timeoutId = null;
    }
  };
  fetch(LATEST_RELEASE_API_URL, options)
    .then((response) => {
      clearTimer();
      return response.ok ? response.json() : null;
    })
    .then((release) => {
      const tag = release && release.tag_name ? String(release.tag_name) : "";
      const match = /apk-build-(\d+)/.exec(tag);
      if (!match) {
        return;
      }
      const latestBuild = Number(match[1]);
      if (!Number.isFinite(latestBuild) || latestBuild <= ownBuild) {
        return;
      }
      showUpdateBanner(
        "نزلت نسخة جديدة من التطبيق. نزّلها عشان يوصلك آخر تحديث.",
        "تحميل النسخة الجديدة",
        openLatestReleasePage,
        "android:" + latestBuild
      );
    })
    .catch(() => clearTimer());
}

/* ===== البداية ===== */
function init() {
  loadState();
  document.addEventListener("click", handleAction);
  document.addEventListener("submit", handleSubmit);
  document.addEventListener("change", handleChange);

  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      route.tab = tab.dataset.tab;
      route.sectionId = null;
      query = "";
      filter = "all";
      render();
      window.scrollTo({ top: 0 });
    });
  });

  const searchInput = document.getElementById("searchInput");
  searchInput.addEventListener("input", () => {
    query = searchInput.value;
    if (query && route.tab !== "products") {
      route.tab = "products";
      route.sectionId = null;
    }
    render();
  });

  document.getElementById("searchClear").addEventListener("click", () => {
    query = "";
    render();
    searchInput.focus();
  });

  document.getElementById("importFileInput").addEventListener("change", (event) => {
    const file = event.target.files && event.target.files[0];
    if (file) {
      importBackup(file);
    }
    event.target.value = "";
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      const sheet = document.getElementById("sheetRoot");
      if (sheet && !sheet.hidden) {
        closeSheet();
      }
    }
  });

  render();
  setupWebUpdate();
  setupAndroidUpdate();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
