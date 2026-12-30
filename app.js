(() => {
  "use strict";

  const STORAGE_KEY = "stock_tracker_pwa_v1";
  const REDUCTIONS_KEY = "stock_tracker_reductions_v1";
  const THEME_KEY = "stock_tracker_theme_v1";
  const LOW_THRESHOLD = 5;
  const MAX_IMG_DIM = 480;

  function createSampleItems() {
    const now = Date.now();
    return [
      { id: "sample_1", code: "TS-101", size: "M", qty: 14, image: "", updatedAt: now - 5000 },
      { id: "sample_2", code: "TS-101", size: "L", qty: 4, image: "", updatedAt: now - 4000 },
      { id: "sample_3", code: "JN-204", size: "32", qty: 9, image: "", updatedAt: now - 3000 },
      { id: "sample_4", code: "SH-305", size: "42", qty: 0, image: "", updatedAt: now - 2000 },
      { id: "sample_5", code: "HD-110", size: "XL", qty: 18, image: "", updatedAt: now - 1000 }
    ];
  }

  function loadItems() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createSampleItems();
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : createSampleItems();
    } catch {
      return createSampleItems();
    }
  }

  function loadReductions() {
    try {
      const raw = localStorage.getItem(REDUCTIONS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  let items = loadItems();
  let reductions = loadReductions();
  let filterMode = "all";
  let searchQuery = "";
  let sortMode = "code";
  let weeklyOffset = 0;
  let weeklyTab = "summary";

  let pendingAddImage = "";
  let pendingEditImage = "";
  let rowUploadTargetId = null;
  let lightboxItemId = null;
  let deferredInstallPrompt = null;

  const $ = (id) => document.getElementById(id);

  function uid() {
    return "st_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function escapeHtml(val) {
    return String(val == null ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function saveItems() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
      return true;
    } catch {
      showToast("Storage is full — remove unused photos or back up JSON.");
      return false;
    }
  }

  function saveReductions() {
    try {
      localStorage.setItem(REDUCTIONS_KEY, JSON.stringify(reductions));
      return true;
    } catch {
      return false;
    }
  }

  /* =========================
     Saturday -> Thursday Week Logic
     ========================= */
  function getSatThuWeek(weekOffset = 0, referenceDate = new Date()) {
    const base = new Date(referenceDate);
    base.setHours(0, 0, 0, 0);
    // Sat=6 -> 0, Sun=0 -> 1, Mon=1 -> 2, Tue=2 -> 3, Wed=3 -> 4, Thu=4 -> 5, Fri=5 -> 6
    const daysSinceSat = (base.getDay() + 1) % 7;
    const start = new Date(base);
    start.setDate(base.getDate() - daysSinceSat + weekOffset * 7);
    start.setHours(0, 0, 0, 0);

    const end = new Date(start);
    end.setDate(start.getDate() + 5); // Thursday
    end.setHours(23, 59, 59, 999);

    return { start, end };
  }

  function formatIsoDate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function getWeekReductions(weekOffset = 0) {
    const { start, end } = getSatThuWeek(weekOffset);
    const startMs = start.getTime();
    const endMs = end.getTime();
    return reductions
      .filter((r) => r.timestamp >= startMs && r.timestamp <= endMs)
      .sort((a, b) => b.timestamp - a.timestamp);
  }

  function logReduction(item, qtyReduced, qtyBefore, qtyAfter) {
    if (!item || qtyReduced <= 0) return null;
    const entry = {
      id: uid(),
      itemId: item.id,
      code: item.code,
      size: item.size,
      qtyReduced,
      qtyBefore,
      qtyAfter,
      timestamp: Date.now()
    };
    reductions.unshift(entry);
    saveReductions();
    return entry.id;
  }

  /* =========================
     Theme Management
     ========================= */
  function getSavedTheme() {
    try {
      return localStorage.getItem(THEME_KEY);
    } catch {
      return null;
    }
  }

  function setSavedTheme(val) {
    try {
      localStorage.setItem(THEME_KEY, val);
    } catch {
      // Ignore storage restrictions in Safari private/local contexts
    }
  }

  function applyTheme(theme) {
    const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    const resolved = theme || (prefersDark ? "dark" : "light");
    document.documentElement.setAttribute("data-theme", resolved);
    $("themeIconSun").classList.toggle("hidden", resolved !== "dark");
    $("themeIconMoon").classList.toggle("hidden", resolved === "dark");
  }

  function initTheme() {
    applyTheme(getSavedTheme());
    if (window.matchMedia) {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      const onChange = () => {
        if (!getSavedTheme()) applyTheme(null);
      };
      if (mq.addEventListener) mq.addEventListener("change", onChange);
      else if (mq.addListener) mq.addListener(onChange);
    }
  }

  $("themeToggleBtn").addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme") || "light";
    const next = current === "dark" ? "light" : "dark";
    setSavedTheme(next);
    applyTheme(next);
  });

  /* =========================
     Offline Indicator & PWA
     ========================= */
  function updateOnlineState() {
    $("offlineBadge").classList.toggle("hidden", navigator.onLine);
  }
  window.addEventListener("online", updateOnlineState);
  window.addEventListener("offline", updateOnlineState);
  updateOnlineState();

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    $("nativeInstallBtn").classList.remove("hidden");
  });

  $("nativeInstallBtn").addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    $("nativeInstallBtn").classList.add("hidden");
    closeModal("installModal");
  });

  if ("serviceWorker" in navigator && window.location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  /* =========================
     Toast System (with Undo)
     ========================= */
  function showToast(message, undoFn) {
    const container = $("toastContainer");
    const el = document.createElement("div");
    el.className = "toast";

    const msgSpan = document.createElement("span");
    msgSpan.className = "toast-msg";
    msgSpan.textContent = message;
    el.appendChild(msgSpan);

    if (typeof undoFn === "function") {
      const undoBtn = document.createElement("button");
      undoBtn.type = "button";
      undoBtn.className = "toast-undo";
      undoBtn.textContent = "Undo";
      undoBtn.addEventListener("click", () => {
        undoFn();
        el.remove();
      });
      el.appendChild(undoBtn);
    }

    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.2s ease";
      setTimeout(() => el.remove(), 220);
    }, 4200);
  }

  /* =========================
     Client-Side Image Compression
     ========================= */
  function compressImageFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith("image/")) {
        reject(new Error("Please select an image file."));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read image."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Invalid image file."));
        img.onload = () => {
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (w > MAX_IMG_DIM || h > MAX_IMG_DIM) {
            if (w >= h) {
              h = Math.round((h * MAX_IMG_DIM) / w);
              w = MAX_IMG_DIM;
            } else {
              w = Math.round((w * MAX_IMG_DIM) / h);
              h = MAX_IMG_DIM;
            }
          }
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, w);
          canvas.height = Math.max(1, h);
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/jpeg", 0.82));
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });
  }

  /* =========================
     Rendering
     ========================= */
  function qtyClass(qty) {
    if (qty <= 0) return "qty-out";
    if (qty <= LOW_THRESHOLD) return "qty-low";
    return "qty-ok";
  }

  function thumbHtml(item, sizeClass) {
    if (item.image) {
      return `
        <button type="button" data-action="preview-image" data-id="${item.id}" title="View or change photo" class="photo-btn has-photo ${sizeClass}">
          <img src="${item.image}" alt="${escapeHtml(item.code)} size ${escapeHtml(item.size)}" />
        </button>
      `;
    }
    return `
      <button type="button" data-action="quick-upload-image" data-id="${item.id}" title="Upload photo" aria-label="Upload photo for ${escapeHtml(item.code)}" class="photo-btn ${sizeClass}">
        <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7">
          <path stroke-linecap="round" stroke-linejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
          <path stroke-linecap="round" stroke-linejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z" />
        </svg>
      </button>
    `;
  }

  function getVisibleItems() {
    const q = searchQuery.trim().toLowerCase();
    const list = items.filter((item) => {
      if (filterMode === "out" && item.qty !== 0) return false;
      if (filterMode === "low" && (item.qty === 0 || item.qty > LOW_THRESHOLD)) return false;
      if (q && !(item.code + " " + item.size).toLowerCase().includes(q)) return false;
      return true;
    });

    list.sort((a, b) => {
      if (sortMode === "qty-asc") return a.qty - b.qty || a.code.localeCompare(b.code, undefined, { numeric: true });
      if (sortMode === "qty-desc") return b.qty - a.qty || a.code.localeCompare(b.code, undefined, { numeric: true });
      if (sortMode === "recent") return (b.updatedAt || 0) - (a.updatedAt || 0);
      const cmp = a.code.localeCompare(b.code, undefined, { numeric: true });
      return cmp !== 0 ? cmp : a.size.localeCompare(b.size, undefined, { numeric: true });
    });

    return list;
  }

  function render() {
    const totalItems = items.length;
    const totalQty = items.reduce((sum, it) => sum + it.qty, 0);
    const lowOrOut = items.filter((it) => it.qty <= LOW_THRESHOLD).length;

    $("headerStats").textContent =
      `${totalItems} ${totalItems === 1 ? "item" : "items"} · ${totalQty.toLocaleString()} total qty`;
    $("statItems").textContent = totalItems.toLocaleString();
    $("statTotalQty").textContent = totalQty.toLocaleString();
    $("statLowOut").textContent = lowOrOut.toLocaleString();

    const currentWeekTotal = getWeekReductions(0).reduce((sum, r) => sum + r.qtyReduced, 0);
    $("weeklyBadgeCount").textContent = currentWeekTotal.toLocaleString();
    if (!$("weeklyModal").classList.contains("hidden")) {
      renderWeeklyModal();
    }

    const visible = getVisibleItems();
    const tbody = $("stockTableBody");
    const mobileList = $("stockMobileList");
    const emptyState = $("emptyState");

    if (visible.length === 0) {
      tbody.innerHTML = "";
      mobileList.innerHTML = "";
      emptyState.classList.remove("hidden");
      $("emptyTitle").textContent = items.length === 0 ? "Your stock list is empty" : "No matching items";
      $("emptySubtitle").textContent = items.length === 0
        ? "Enter an Item Code, Size, and Qty above to add your first item."
        : "Try a different search term or filter.";
      return;
    }

    emptyState.classList.add("hidden");

    tbody.innerHTML = visible.map((it) => `
      <tr data-row-id="${it.id}">
        <td>${thumbHtml(it, "thumb-sm")}</td>
        <td class="code-label">${escapeHtml(it.code)}</td>
        <td><span class="size-tag">${escapeHtml(it.size)}</span></td>
        <td style="text-align:right;">
          <span class="qty-pill tabular ${qtyClass(it.qty)}">${it.qty}</span>
        </td>
        <td>
          <div class="stock-ops">
            <button type="button" data-action="step" data-id="${it.id}" data-delta="-1" class="btn btn-sub op-step" ${it.qty <= 0 ? "disabled" : ""} title="Subtract 1">−1</button>
            <button type="button" data-action="step" data-id="${it.id}" data-delta="1" class="btn btn-add op-step" title="Add 1">+1</button>
            <span class="op-divider" aria-hidden="true"></span>
            <input type="number" min="1" step="1" placeholder="Qty" aria-label="Custom quantity for ${escapeHtml(it.code)} size ${escapeHtml(it.size)}" data-custom-input="${it.id}" class="input tabular op-custom-input" />
            <button type="button" data-action="custom-sub" data-id="${it.id}" class="btn btn-sub op-custom-btn" ${it.qty <= 0 ? "disabled" : ""} title="Subtract custom amount">− Sub</button>
            <button type="button" data-action="custom-add" data-id="${it.id}" class="btn btn-add op-custom-btn" title="Add custom amount">+ Add</button>
          </div>
        </td>
        <td style="text-align:right;white-space:nowrap;">
          <div class="row-actions">
            <button type="button" data-action="edit" data-id="${it.id}" class="btn btn-ghost btn-icon" title="Edit item" aria-label="Edit ${escapeHtml(it.code)}">
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8"><path stroke-linecap="round" stroke-linejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z" /></svg>
            </button>
            <button type="button" data-action="delete" data-id="${it.id}" class="btn btn-ghost btn-icon btn-danger-text" title="Delete item" aria-label="Delete ${escapeHtml(it.code)}">
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8"><path stroke-linecap="round" stroke-linejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" /></svg>
            </button>
          </div>
        </td>
      </tr>
    `).join("");

    mobileList.innerHTML = visible.map((it) => `
      <article class="item-card" data-card-id="${it.id}">
        <div class="item-card-head">
          <div class="item-card-ident">
            ${thumbHtml(it, "thumb-md")}
            <div class="item-card-meta">
              <span class="code-label">${escapeHtml(it.code)}</span>
              <div><span class="size-tag">Size ${escapeHtml(it.size)}</span></div>
            </div>
          </div>
          <div class="item-card-qty">
            <span class="item-card-qty-label">Qty</span>
            <span class="qty-pill tabular ${qtyClass(it.qty)}">${it.qty}</span>
          </div>
        </div>

        <div class="mobile-ops">
          <button type="button" data-action="step" data-id="${it.id}" data-delta="-1" class="btn btn-sub" ${it.qty <= 0 ? "disabled" : ""}>−1</button>
          <button type="button" data-action="step" data-id="${it.id}" data-delta="1" class="btn btn-add">+1</button>
          <input type="number" min="1" step="1" placeholder="Amt" aria-label="Custom quantity" data-custom-input-mobile="${it.id}" class="input tabular" />
          <button type="button" data-action="custom-sub-mobile" data-id="${it.id}" class="btn btn-sub" ${it.qty <= 0 ? "disabled" : ""} aria-label="Subtract custom quantity">−</button>
          <button type="button" data-action="custom-add-mobile" data-id="${it.id}" class="btn btn-add" aria-label="Add custom quantity">+</button>
        </div>

        <div class="item-card-foot">
          <button type="button" data-action="edit" data-id="${it.id}" class="btn btn-ghost">Edit</button>
          <button type="button" data-action="delete" data-id="${it.id}" class="btn btn-ghost btn-danger-text">Delete</button>
        </div>
      </article>
    `).join("");
  }

  /* =========================
     Photo Previews
     ========================= */
  function syncAddImageUi() {
    const preview = $("addImagePreview");
    const icon = $("addImageIcon");
    const slot = $("addImageSlot");
    const clearBtn = $("clearAddImageBtn");
    if (pendingAddImage) {
      preview.src = pendingAddImage;
      preview.classList.remove("hidden");
      icon.classList.add("hidden");
      slot.classList.add("has-photo");
      clearBtn.classList.remove("hidden");
    } else {
      preview.removeAttribute("src");
      preview.classList.add("hidden");
      icon.classList.remove("hidden");
      slot.classList.remove("has-photo");
      clearBtn.classList.add("hidden");
    }
  }

  function syncEditImageUi() {
    const preview = $("editImagePreview");
    const placeholder = $("editImagePlaceholder");
    const removeBtn = $("removeEditImageBtn");
    if (pendingEditImage) {
      preview.src = pendingEditImage;
      preview.classList.remove("hidden");
      placeholder.classList.add("hidden");
      removeBtn.classList.remove("hidden");
    } else {
      preview.removeAttribute("src");
      preview.classList.add("hidden");
      placeholder.classList.remove("hidden");
      removeBtn.classList.add("hidden");
    }
  }

  $("addImageInput").addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      pendingAddImage = await compressImageFile(file);
      syncAddImageUi();
    } catch (err) {
      showToast(err.message || "Could not load image");
    }
  });

  $("clearAddImageBtn").addEventListener("click", () => {
    pendingAddImage = "";
    syncAddImageUi();
  });

  $("editImageInput").addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      pendingEditImage = await compressImageFile(file);
      syncEditImageUi();
    } catch (err) {
      showToast(err.message || "Could not load image");
    }
  });

  $("removeEditImageBtn").addEventListener("click", () => {
    pendingEditImage = "";
    syncEditImageUi();
  });

  $("rowImageInput").addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    const targetId = rowUploadTargetId;
    rowUploadTargetId = null;
    if (!file || !targetId) return;

    const item = items.find((x) => x.id === targetId);
    if (!item) return;

    try {
      const dataUrl = await compressImageFile(file);
      const prevImg = item.image || "";
      item.image = dataUrl;
      item.updatedAt = Date.now();
      if (saveItems()) {
        render();
        if (lightboxItemId === item.id) $("lightboxImg").src = dataUrl;
        showToast(`Photo updated for ${item.code} (${item.size})`, () => {
          item.image = prevImg;
          saveItems();
          render();
          if (lightboxItemId === item.id && !prevImg) closeModal("imageModal");
        });
      } else {
        item.image = prevImg;
      }
    } catch (err) {
      showToast(err.message || "Could not load image");
    }
  });

  /* =========================
     Stock Mutations
     ========================= */
  function adjustQty(id, delta) {
    const item = items.find((x) => x.id === id);
    if (!item || !delta) return;
    const prev = item.qty;
    const next = Math.max(0, prev + delta);
    if (next === prev) {
      showToast(`${item.code} (${item.size}) is already at 0`);
      return;
    }
    const diff = next - prev;
    item.qty = next;
    item.updatedAt = Date.now();
    saveItems();

    let logId = null;
    if (diff < 0) {
      logId = logReduction(item, Math.abs(diff), prev, next);
    }

    render();

    const sign = diff > 0 ? "+" : "−";
    showToast(`${item.code} (${item.size}): ${sign}${Math.abs(diff)} → Qty ${next}`, () => {
      item.qty = prev;
      item.updatedAt = Date.now();
      saveItems();
      if (logId) {
        reductions = reductions.filter((r) => r.id !== logId);
        saveReductions();
      }
      render();
    });
  }

  $("addItemForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const codeEl = $("addCode");
    const sizeEl = $("addSize");
    const qtyEl = $("addQty");

    const code = codeEl.value.trim().toUpperCase();
    const size = sizeEl.value.trim().toUpperCase();
    const qty = Math.max(0, parseInt(qtyEl.value, 10) || 0);
    if (!code || !size) return;

    const existing = items.find((x) => x.code === code && x.size === size);
    if (existing) {
      const prevQty = existing.qty;
      const prevImg = existing.image || "";
      existing.qty += qty;
      if (pendingAddImage) existing.image = pendingAddImage;
      existing.updatedAt = Date.now();
      if (saveItems()) {
        render();
        showToast(`Added +${qty} to ${code} (${size}) → Qty ${existing.qty}`, () => {
          existing.qty = prevQty;
          existing.image = prevImg;
          saveItems();
          render();
        });
      } else {
        existing.qty = prevQty;
        existing.image = prevImg;
      }
    } else {
      const created = { id: uid(), code, size, qty, image: pendingAddImage, updatedAt: Date.now() };
      items.unshift(created);
      if (saveItems()) {
        render();
        showToast(`Added ${code} (${size}) · Qty ${qty}`, () => {
          items = items.filter((x) => x.id !== created.id);
          saveItems();
          render();
        });
      } else {
        items.shift();
      }
    }

    codeEl.value = "";
    sizeEl.value = "";
    qtyEl.value = "1";
    pendingAddImage = "";
    syncAddImageUi();
    codeEl.focus();
  });

  /* =========================
     Modals
     ========================= */
  function openModal(id) {
    $(id).classList.remove("hidden");
  }

  function closeModal(id) {
    $(id).classList.add("hidden");
    if (id === "imageModal") lightboxItemId = null;
  }

  function closeAllModals() {
    ["editModal", "imageModal", "dataModal", "installModal", "weeklyModal"].forEach(closeModal);
  }

  ["editModal", "imageModal", "dataModal", "installModal", "weeklyModal"].forEach((id) => {
    $(id).addEventListener("click", (e) => {
      if (e.target.id === id) closeModal(id);
    });
  });

  $("closeEditModalBtn").addEventListener("click", () => closeModal("editModal"));
  $("cancelEditBtn").addEventListener("click", () => closeModal("editModal"));
  $("closeImageModalBtn").addEventListener("click", () => closeModal("imageModal"));
  $("lightboxDoneBtn").addEventListener("click", () => closeModal("imageModal"));
  $("openDataModalBtn").addEventListener("click", () => openModal("dataModal"));
  $("closeDataModalBtn").addEventListener("click", () => closeModal("dataModal"));
  $("installAppBtn").addEventListener("click", () => openModal("installModal"));
  $("closeInstallModalBtn").addEventListener("click", () => closeModal("installModal"));
  $("doneInstallBtn").addEventListener("click", () => closeModal("installModal"));
  $("openWeeklyBtn").addEventListener("click", () => {
    weeklyOffset = 0;
    renderWeeklyModal();
    openModal("weeklyModal");
  });
  $("closeWeeklyModalBtn").addEventListener("click", () => closeModal("weeklyModal"));

  $("lightboxReplaceBtn").addEventListener("click", () => {
    if (!lightboxItemId) return;
    rowUploadTargetId = lightboxItemId;
    $("rowImageInput").click();
  });

  $("lightboxRemoveBtn").addEventListener("click", () => {
    if (!lightboxItemId) return;
    const item = items.find((x) => x.id === lightboxItemId);
    if (!item) return;
    const prevImg = item.image;
    item.image = "";
    item.updatedAt = Date.now();
    saveItems();
    closeModal("imageModal");
    render();
    showToast(`Removed photo from ${item.code} (${item.size})`, () => {
      item.image = prevImg;
      saveItems();
      render();
    });
  });

  $("editItemForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const id = $("editId").value;
    const item = items.find((x) => x.id === id);
    if (!item) return;
    const prev = { ...item };
    item.code = $("editCode").value.trim().toUpperCase();
    item.size = $("editSize").value.trim().toUpperCase();
    item.qty = Math.max(0, parseInt($("editQty").value, 10) || 0);
    item.image = pendingEditImage;
    item.updatedAt = Date.now();
    if (saveItems()) {
      if (item.qty < prev.qty) {
        logReduction(item, prev.qty - item.qty, prev.qty, item.qty);
      }
      closeModal("editModal");
      render();
      showToast(`Updated ${item.code} (${item.size})`);
    } else {
      Object.assign(item, prev);
    }
  });

  /* =========================
     Delegated Item Actions
     ========================= */
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.getAttribute("data-action");
    const id = btn.getAttribute("data-id");

    if (action === "step") {
      adjustQty(id, parseInt(btn.getAttribute("data-delta"), 10));
    } else if (action === "custom-sub" || action === "custom-add") {
      const input = document.querySelector(`[data-custom-input="${id}"]`);
      const val = parseInt(input && input.value, 10);
      const amt = val > 0 ? val : 1;
      adjustQty(id, action === "custom-add" ? amt : -amt);
      if (input) input.value = "";
    } else if (action === "custom-sub-mobile" || action === "custom-add-mobile") {
      const input = document.querySelector(`[data-custom-input-mobile="${id}"]`);
      const val = parseInt(input && input.value, 10);
      const amt = val > 0 ? val : 1;
      adjustQty(id, action === "custom-add-mobile" ? amt : -amt);
      if (input) input.value = "";
    } else if (action === "quick-upload-image") {
      rowUploadTargetId = id;
      $("rowImageInput").click();
    } else if (action === "preview-image") {
      const item = items.find((x) => x.id === id);
      if (!item || !item.image) return;
      lightboxItemId = item.id;
      $("imageModalTitle").textContent = `${item.code} · Size ${item.size} · Qty ${item.qty}`;
      $("lightboxImg").src = item.image;
      openModal("imageModal");
    } else if (action === "edit") {
      const item = items.find((x) => x.id === id);
      if (!item) return;
      $("editId").value = item.id;
      $("editCode").value = item.code;
      $("editSize").value = item.size;
      $("editQty").value = item.qty;
      pendingEditImage = item.image || "";
      syncEditImageUi();
      openModal("editModal");
      setTimeout(() => $("editCode").focus(), 30);
    } else if (action === "delete") {
      const idx = items.findIndex((x) => x.id === id);
      if (idx === -1) return;
      const removed = items.splice(idx, 1)[0];
      saveItems();
      render();
      showToast(`Deleted ${removed.code} (${removed.size})`, () => {
        items.splice(idx, 0, removed);
        saveItems();
        render();
      });
    } else if (action === "delete-reduction") {
      const idx = reductions.findIndex((r) => r.id === id);
      if (idx === -1) return;
      const removed = reductions.splice(idx, 1)[0];
      saveReductions();
      render();
      showToast(`Removed log −${removed.qtyReduced} ${removed.code} (${removed.size})`, () => {
        reductions.splice(idx, 0, removed);
        saveReductions();
        render();
      });
    }
  });

  /* =========================
     Weekly Report (Sat -> Thu)
     ========================= */
  function summarizeWeek(entries) {
    const map = new Map();
    entries.forEach((r) => {
      const key = `${r.code}__${r.size}`;
      const existing = map.get(key);
      if (existing) {
        existing.qtyReduced += r.qtyReduced;
        existing.count += 1;
        existing.lastTimestamp = Math.max(existing.lastTimestamp, r.timestamp);
      } else {
        map.set(key, {
          code: r.code,
          size: r.size,
          qtyReduced: r.qtyReduced,
          count: 1,
          lastTimestamp: r.timestamp
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => {
      const c = a.code.localeCompare(b.code, undefined, { numeric: true });
      return c !== 0 ? c : a.size.localeCompare(b.size, undefined, { numeric: true });
    });
  }

  function formatShortDate(d) {
    return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  }

  function renderWeeklyModal() {
    const { start, end } = getSatThuWeek(weeklyOffset);
    const entries = getWeekReductions(weeklyOffset);
    const summary = summarizeWeek(entries);
    const totalReduced = entries.reduce((sum, r) => sum + r.qtyReduced, 0);

    $("weekRangeText").textContent = `${formatShortDate(start)} – ${formatShortDate(end)}, ${end.getFullYear()}`;
    $("weekRangeSub").textContent =
      weeklyOffset === 0
        ? "Current week · Saturday to Thursday only"
        : `${Math.abs(weeklyOffset)} week${Math.abs(weeklyOffset) === 1 ? "" : "s"} ago · Saturday to Thursday only`;

    $("nextWeekBtn").disabled = weeklyOffset >= 0;
    $("weekTotalReduced").textContent = totalReduced.toLocaleString();
    $("weekUniqueItems").textContent = summary.length.toLocaleString();
    $("weekLogCount").textContent = entries.length.toLocaleString();

    $("shareWeeklyFileBtn").disabled = entries.length === 0;
    $("downloadWeeklyFileBtn").disabled = entries.length === 0;
    $("clearWeekLogBtn").classList.toggle("hidden", entries.length === 0);

    const listEl = $("weeklyList");
    const emptyEl = $("weeklyEmpty");

    if (entries.length === 0) {
      listEl.innerHTML = "";
      emptyEl.classList.remove("hidden");
      return;
    }

    emptyEl.classList.add("hidden");

    if (weeklyTab === "summary") {
      listEl.innerHTML = summary.map((row) => {
        const live = items.find((it) => it.code === row.code && it.size === row.size);
        const remText = live ? `Remaining: ${live.qty}` : "Item removed";
        return `
          <div class="weekly-row">
            <div class="weekly-row-left">
              <div class="weekly-row-top">
                <span class="code-label">${escapeHtml(row.code)}</span>
                <span class="size-tag">Size ${escapeHtml(row.size)}</span>
              </div>
              <div class="weekly-row-meta tabular">${row.count} ${row.count === 1 ? "entry" : "entries"} · ${remText}</div>
            </div>
            <div class="weekly-row-right">
              <span class="qty-pill qty-out tabular">−${row.qtyReduced}</span>
            </div>
          </div>
        `;
      }).join("");
    } else {
      listEl.innerHTML = entries.map((r) => {
        const dt = new Date(r.timestamp);
        const dateStr = dt.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
        const timeStr = dt.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
        return `
          <div class="weekly-row">
            <div class="weekly-row-left">
              <div class="weekly-row-top">
                <span class="code-label">${escapeHtml(r.code)}</span>
                <span class="size-tag">Size ${escapeHtml(r.size)}</span>
              </div>
              <div class="weekly-row-meta tabular">${dateStr} · ${timeStr} (${r.qtyBefore} → ${r.qtyAfter})</div>
            </div>
            <div class="weekly-row-right">
              <span class="qty-pill qty-out tabular">−${r.qtyReduced}</span>
              <button type="button" data-action="delete-reduction" data-id="${r.id}" class="btn btn-ghost btn-icon btn-danger-text" title="Remove log entry" aria-label="Remove log entry">
                <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.9"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
          </div>
        `;
      }).join("");
    }
  }

  function csvEscape(v) {
    const s = String(v == null ? "" : v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function buildWeeklyCsvPayload() {
    const { start, end } = getSatThuWeek(weeklyOffset);
    const satIso = formatIsoDate(start);
    const thuIso = formatIsoDate(end);
    const entries = getWeekReductions(weeklyOffset);
    const totalReduced = entries.reduce((sum, r) => sum + r.qtyReduced, 0);

    if (weeklyTab === "detail") {
      const chronological = entries.slice().sort((a, b) => a.timestamp - b.timestamp);
      const rows = [
        "date,day,time,item_code,size,reduced_qty,qty_before,qty_after",
        ...chronological.map((r) => {
          const dt = new Date(r.timestamp);
          const dayName = dt.toLocaleDateString("en-US", { weekday: "short" });
          const timeStr = dt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
          return [formatIsoDate(dt), dayName, timeStr, r.code, r.size, r.qtyReduced, r.qtyBefore, r.qtyAfter]
            .map(csvEscape)
            .join(",");
        }),
        `TOTAL,${satIso} to ${thuIso},,,,${totalReduced},, `
      ];
      return {
        filename: `stock-reduced-log_${satIso}_to_${thuIso}.csv`,
        content: "\uFEFF" + rows.join("\n"),
        title: `Weekly Stock Log (${satIso} to ${thuIso})`,
        text: `Stock reduced from Sat ${satIso} to Thu ${thuIso}: ${totalReduced} unit(s) across ${entries.length} log entries.`
      };
    }

    const summary = summarizeWeek(entries);
    const rows = [
      "week_start,week_end,item_code,size,reduced_qty,current_stock_qty",
      ...summary.map((row) => {
        const live = items.find((it) => it.code === row.code && it.size === row.size);
        return [satIso, thuIso, row.code, row.size, row.qtyReduced, live ? live.qty : ""]
          .map(csvEscape)
          .join(",");
      }),
      `TOTAL,${satIso} to ${thuIso},,,${totalReduced},`
    ];
    return {
      filename: `stock-reduced_${satIso}_to_${thuIso}.csv`,
      content: "\uFEFF" + rows.join("\n"),
      title: `Weekly Reduced Stock (${satIso} to ${thuIso})`,
      text: `Weekly reduced stock from Sat ${satIso} to Thu ${thuIso}: ${totalReduced} total unit(s) across ${summary.length} item(s).`
    };
  }

  $("prevWeekBtn").addEventListener("click", () => {
    weeklyOffset -= 1;
    renderWeeklyModal();
  });

  $("nextWeekBtn").addEventListener("click", () => {
    if (weeklyOffset < 0) {
      weeklyOffset += 1;
      renderWeeklyModal();
    }
  });

  document.querySelectorAll("[data-weekly-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      weeklyTab = btn.getAttribute("data-weekly-tab");
      document.querySelectorAll("[data-weekly-tab]").forEach((b) => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      renderWeeklyModal();
    });
  });

  $("clearWeekLogBtn").addEventListener("click", () => {
    const { start, end } = getSatThuWeek(weeklyOffset);
    const startMs = start.getTime();
    const endMs = end.getTime();
    const removed = reductions.filter((r) => r.timestamp >= startMs && r.timestamp <= endMs);
    if (removed.length === 0) return;
    reductions = reductions.filter((r) => r.timestamp < startMs || r.timestamp > endMs);
    saveReductions();
    render();
    showToast(`Cleared ${removed.length} weekly log entr${removed.length === 1 ? "y" : "ies"}`, () => {
      reductions = removed.concat(reductions);
      saveReductions();
      render();
    });
  });

  $("downloadWeeklyFileBtn").addEventListener("click", () => {
    const payload = buildWeeklyCsvPayload();
    downloadBlob(payload.filename, payload.content, "text/csv;charset=utf-8");
    showToast(`Downloaded ${payload.filename}`);
  });

  $("shareWeeklyFileBtn").addEventListener("click", async () => {
    const payload = buildWeeklyCsvPayload();
    const file = new File([payload.content], payload.filename, { type: "text/csv;charset=utf-8" });

    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: payload.title,
          text: payload.text
        });
        showToast("Weekly report shared");
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return;
      }
    }

    // Fallback: download the CSV file directly so user can attach/send it anywhere
    downloadBlob(payload.filename, payload.content, "text/csv;charset=utf-8");
    showToast(`Saved ${payload.filename} — ready to send`);
  });

  /* =========================
     Search, Filters & Sort
     ========================= */
  $("searchInput").addEventListener("input", (e) => {
    searchQuery = e.target.value;
    render();
  });

  document.querySelectorAll("[data-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      filterMode = btn.getAttribute("data-filter");
      document.querySelectorAll("[data-filter]").forEach((b) => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      render();
    });
  });

  $("sortSelect").addEventListener("change", (e) => {
    sortMode = e.target.value;
    render();
  });

  /* =========================
     Export / Backup / Clear
     ========================= */
  function downloadBlob(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  $("exportCsvBtn").addEventListener("click", () => {
    const rows = [
      "item_code,size,qty",
      ...items.map((it) => [it.code, it.size, it.qty].map(csvEscape).join(","))
    ];
    downloadBlob("stock-tracker.csv", "\uFEFF" + rows.join("\n"), "text/csv;charset=utf-8");
    closeModal("dataModal");
    showToast("Exported stock-tracker.csv");
  });

  $("exportJsonBtn").addEventListener("click", () => {
    const backup = { version: 2, items, reductions };
    downloadBlob("stock-tracker-backup.json", JSON.stringify(backup, null, 2), "application/json");
    closeModal("dataModal");
    showToast("Downloaded full backup (items, photos & weekly logs)");
  });

  $("triggerImportJsonBtn").addEventListener("click", () => {
    $("importJsonInput").click();
  });

  $("importJsonInput").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const rawItems = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.items) ? parsed.items : null);
        if (!rawItems) throw new Error("Invalid backup");
        const sanitizedItems = rawItems
          .filter((x) => x && x.code && x.size != null)
          .map((x) => ({
            id: String(x.id || uid()),
            code: String(x.code).trim().toUpperCase(),
            size: String(x.size).trim().toUpperCase(),
            qty: Math.max(0, parseInt(x.qty, 10) || 0),
            image: typeof x.image === "string" ? x.image : "",
            updatedAt: Number(x.updatedAt) || Date.now()
          }));
        const rawReductions = !Array.isArray(parsed) && Array.isArray(parsed.reductions) ? parsed.reductions : null;
        const prevItems = items.slice();
        const prevReductions = reductions.slice();
        items = sanitizedItems;
        if (rawReductions) {
          reductions = rawReductions
            .filter((r) => r && r.code && r.qtyReduced > 0 && r.timestamp)
            .map((r) => ({
              id: String(r.id || uid()),
              itemId: String(r.itemId || ""),
              code: String(r.code).trim().toUpperCase(),
              size: String(r.size || "").trim().toUpperCase(),
              qtyReduced: Math.max(1, parseInt(r.qtyReduced, 10) || 1),
              qtyBefore: Math.max(0, parseInt(r.qtyBefore, 10) || 0),
              qtyAfter: Math.max(0, parseInt(r.qtyAfter, 10) || 0),
              timestamp: Number(r.timestamp)
            }));
        }
        if (saveItems()) {
          saveReductions();
          closeModal("dataModal");
          render();
          showToast(`Restored ${sanitizedItems.length} item(s)`, () => {
            items = prevItems;
            reductions = prevReductions;
            saveItems();
            saveReductions();
            render();
          });
        } else {
          items = prevItems;
          reductions = prevReductions;
        }
      } catch {
        showToast("Could not restore — invalid JSON backup file");
      }
    };
    reader.readAsText(file);
  });

  $("loadSamplesBtn").addEventListener("click", () => {
    const prev = items.slice();
    items = createSampleItems();
    saveItems();
    closeModal("dataModal");
    render();
    showToast("Loaded sample stock items", () => {
      items = prev;
      saveItems();
      render();
    });
  });

  $("clearAllBtn").addEventListener("click", () => {
    if (items.length === 0) return;
    const prev = items.slice();
    items = [];
    saveItems();
    closeModal("dataModal");
    render();
    showToast("Cleared all items", () => {
      items = prev;
      saveItems();
      render();
    });
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeAllModals();
  });

  initTheme();
  render();
})();
