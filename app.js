const SUPABASE_URL = "https://ditjugpsfgptdanmixba.supabase.co";
const SUPABASE_KEY = "sb_publishable_g5vB6FlgaUSU3TJkdlcwHw_vs04cf_H";
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const STORAGE_KEY = "personal_subscriptions_v1";

const CATEGORIES = {
  "Digital": ["Streaming video", "Music & audio", "Gaming", "Software & cloud", "News & learning"],
  "Home & Household": ["Household essentials", "Baby & kids", "Pets", "Food & meal kits", "Shopping memberships"],
  "Health & Personal Care": ["Fitness & gym", "Vitamins & supplements", "Personal care", "Contacts & pharmacy"],
  "Other": ["Roadside & services", "Miscellaneous"]
};

const CATEGORY_COLORS = {
  "Digital": "#2563eb",
  "Home & Household": "#0d9488",
  "Health & Personal Care": "#db2777",
  "Other": "#7c3aed"
};

const MS_PER_DAY = 86400000;

let currentUser = null;

function toDbRow(sub, userId) {
  return {
    id: sub.id,
    user_id: userId,
    name: sub.name,
    category: sub.category,
    subcategory: sub.subcategory,
    cost: sub.cost,
    every_n_months: sub.everyNMonths,
    start_date: sub.startDate,
    end_date: sub.endDate || null,
    next_charge_date: sub.nextChargeDate || null,
    auto_renew: Boolean(sub.autoRenew),
    is_free_trial: Boolean(sub.isFreeTrial),
    trial_end_date: sub.trialEndDate || null,
    status: sub.status,
    account_email: sub.accountEmail || null,
    payment_label: sub.paymentLabel || null,
    notes: sub.notes || null,
    created_at: sub.createdAt,
    updated_at: new Date().toISOString()
  };
}

function fromDbRow(row) {
  return createSubscription({
    id: row.id,
    name: row.name,
    category: row.category,
    subcategory: row.subcategory,
    cost: row.cost,
    everyNMonths: row.every_n_months,
    startDate: row.start_date,
    endDate: row.end_date,
    nextChargeDate: row.next_charge_date,
    autoRenew: row.auto_renew,
    isFreeTrial: row.is_free_trial,
    trialEndDate: row.trial_end_date,
    status: row.status,
    accountEmail: row.account_email || "",
    paymentLabel: row.payment_label || "",
    notes: row.notes || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at
  });
}

async function fetchSubscriptionsFromCloud() {
  const { data, error } = await sb
    .from("subscriptions")
    .select("*")
    .order("created_at", { ascending: true });

  if (error) {
    setStatus(`Load failed: ${error.message}`);
    return [];
  }
  return (data || []).map(fromDbRow);
}

async function upsertSubscriptionToCloud(record) {
  if (!currentUser) {
    setStatus("Please sign in before saving changes.");
    return false;
  }
  const { error } = await sb
    .from("subscriptions")
    .upsert(toDbRow(record, currentUser.id), { onConflict: "id" });

  if (error) {
    setStatus(`Save failed: ${error.message}`);
    return false;
  }
  return true;
}

async function deleteSubscriptionFromCloud(id) {
  if (!currentUser) {
    setStatus("Please sign in before deleting items.");
    return false;
  }
  const { error } = await sb
    .from("subscriptions")
    .delete()
    .eq("id", id);

  if (error) {
    setStatus(`Delete failed: ${error.message}`);
    return false;
  }
  return true;
}

async function syncLocalToCloud() {
  if (!currentUser) return;
  const localItems = loadSubscriptions();
  if (!localItems.length) {
    setStatus("No local subscriptions found to sync.");
    return;
  }

  const rows = localItems.map((item) => toDbRow(item, currentUser.id));
  const { error } = await sb
    .from("subscriptions")
    .upsert(rows, { onConflict: "id" });

  if (error) {
    setStatus(`Sync failed: ${error.message}`);
    return;
  }

  subscriptions = await fetchSubscriptionsFromCloud();
  renderAll();
  setStatus(`Synced ${rows.length} local item(s) to Supabase.`);
}

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function toYM(dateObj) {
  return `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, "0")}`;
}

function parseYM(ymStr) {
  if (!ymStr || !/^\d{4}-\d{2}$/.test(ymStr)) return null;
  const [y, m] = ymStr.split("-").map(Number);
  if (!y || m < 1 || m > 12) return null;
  return { year: y, monthIndex: m - 1 };
}

function parseLocalDate(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  return y && m && d ? new Date(y, m - 1, d) : null;
}

function formatDateISO(dateObj) {
  if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return "";
  return `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, "0")}-${String(dateObj.getDate()).padStart(2, "0")}`;
}

function computeEndDateFromMonths(startISO, monthsCount) {
  const start = parseLocalDate(startISO);
  const n = Math.max(1, Math.round(Number(monthsCount) || 1));
  if (!start) return "";
  const end = new Date(start.getFullYear(), start.getMonth() + n, start.getDate() - 1);
  return formatDateISO(end);
}

// Inclusive day count between two local Date objects
function inclusiveDaysBetween(startDate, endDate) {
  const s = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  const e = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
  if (e < s) return 0;
  return Math.round((e - s) / MS_PER_DAY) + 1;
}

function createSubscription(input) {
  const now = new Date().toISOString();
  const status = input.status === "cancelled" ? "cancelled" : "active";

  let months = Number(input.everyNMonths);
  if (!months) {
    if (input.billingCycle === "yearly") months = 12;
    else if (input.billingCycle === "quarterly") months = 3;
    else months = 1;
  }
  const everyNMonths = Math.max(1, Math.round(months));
  const startDate = input.startDate || todayISO();
  const computedEnd = computeEndDateFromMonths(startDate, everyNMonths);

  const isFreeTrial = Boolean(input.isFreeTrial);
  const subsForCat = CATEGORIES[input.category] || CATEGORIES["Other"];

  return {
    id: input.id || `sub_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: String(input.name || "").trim(),
    category: CATEGORIES[input.category] ? input.category : "Other",
    subcategory: subsForCat.includes(input.subcategory) ? input.subcategory : subsForCat[0],
    cost: Math.max(0, Number(input.cost) || 0),
    everyNMonths,
    startDate,
    endDate: input.endDate || computedEnd || startDate,
    nextChargeDate: status === "active" ? (input.nextChargeDate || null) : null,
    autoRenew: input.autoRenew !== undefined ? Boolean(input.autoRenew) : true,
    isFreeTrial,
    trialEndDate: isFreeTrial ? (input.trialEndDate || null) : null,
    status,
    accountEmail: String(input.accountEmail || "").trim(),
    paymentLabel: String(input.paymentLabel || "").trim(),
    notes: String(input.notes || "").trim(),
    createdAt: input.createdAt || now,
    updatedAt: now
  };
}

// Local fallback reader used only for one-time migration / backup import
function loadSubscriptions() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : parsed?.subscriptions;
    return Array.isArray(list) ? list.map(createSubscription) : [];
  } catch {
    return [];
  }
}

function saveSubscriptions(list) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

function exportBackup(list) {
  const payload = { app: "Personal Subscription Manager", version: 1, exportedAt: new Date().toISOString(), subscriptions: list };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `subscriptions-backup-${todayISO()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function importBackupFile(file, onSuccess, onError) {
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const parsed = JSON.parse(reader.result);
      const list = Array.isArray(parsed) ? parsed : parsed.subscriptions;
      if (!Array.isArray(list)) throw new Error("Invalid backup file.");
      const normalized = list.map(createSubscription);
      saveSubscriptions(normalized);

      if (currentUser) {
        const rows = normalized.map((item) => toDbRow(item, currentUser.id));
        const { error } = await sb
          .from("subscriptions")
          .upsert(rows, { onConflict: "id" });
        if (error) throw new Error(error.message);
        const cloudList = await fetchSubscriptionsFromCloud();
        onSuccess(cloudList);
        return;
      }

      onSuccess(normalized);
    } catch (err) {
      onError(err.message || "Could not import backup.");
    }
  };
  reader.readAsText(file);
}

// --- DOM References ---
const $ = (id) => document.getElementById(id);
const statusMsg = $("status-msg");
const form = $("sub-form");
const formTitle = $("form-title");
const cancelEditBtn = $("cancel-edit-btn");

const idInput = $("sub-id");
const nameInput = $("sub-name");
const costInput = $("sub-cost");
const categorySelect = $("sub-category");
const subcategorySelect = $("sub-subcategory");
const nMonthsInput = $("sub-n-months");
const statusSelect = $("sub-status");
const startDateInput = $("sub-start-date");
const nextChargeWrap = $("next-charge-wrap");
const nextChargeInput = $("sub-next-charge");
const endDateWrap = $("end-date-wrap");
const endDateInput = $("sub-end-date");
const autoRenewInput = $("sub-auto-renew");
const freeTrialInput = $("sub-free-trial");
const trialEndWrap = $("trial-end-wrap");
const trialEndInput = $("sub-trial-end");
const emailInput = $("sub-email");
const paymentLabelInput = $("sub-payment-label");
const notesInput = $("sub-notes");

const filterStatus = $("filter-status");
const filterCategory = $("filter-category");
const filterSubcategory = $("filter-subcategory");
const sortBySelect = $("sort-by");
const subListEl = $("sub-list");

let subscriptions = [];
let rangeStartYM = null;
let rangeEndYM = null;
let endDateManuallyEdited = false;

function setStatus(msg) {
  statusMsg.textContent = msg;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatMoney(amount) {
  return `$${Number(amount || 0).toFixed(2)}`;
}

function formatCycle(sub) {
  const n = sub.everyNMonths || 1;
  if (n === 1) return "Monthly";
  if (n === 3) return "Quarterly (3 mo)";
  if (n === 12) return "Yearly";
  return `Every ${n} months`;
}

function daysFromToday(iso) {
  const target = parseLocalDate(iso);
  if (!target) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / MS_PER_DAY);
}

// Spread subscription cost evenly across its inclusive start..end date span,
// then return the spend for a specific calendar month [mStart, mEnd].
function dailyProratedMonthSpend(sub, mStart, mEnd) {
  const cost = Number(sub.cost) || 0;
  if (cost <= 0) return 0;

  const start = parseLocalDate(sub.startDate);
  if (!start) return 0;

  const fallbackEnd = parseLocalDate(computeEndDateFromMonths(sub.startDate, sub.everyNMonths)) || start;
  const end = parseLocalDate(sub.endDate) || fallbackEnd;
  const effectiveEnd = end < start ? start : end;

  const totalDays = inclusiveDaysBetween(start, effectiveEnd);
  if (totalDays <= 0) return 0;

  const overlapStart = start > mStart ? start : mStart;
  const overlapEnd = effectiveEnd < mEnd ? effectiveEnd : mEnd;
  const overlapDays = inclusiveDaysBetween(overlapStart, overlapEnd);
  if (overlapDays <= 0) return 0;

  return (cost / totalDays) * overlapDays;
}

function syncAutoEndDate(force = false) {
  if (!endDateInput || !startDateInput.value) return;
  if (!force && endDateManuallyEdited) return;
  endDateInput.value = computeEndDateFromMonths(startDateInput.value, nMonthsInput.value);
}

function setPresetMonths(count) {
  const now = new Date();
  const end = { year: now.getFullYear(), monthIndex: now.getMonth() };
  const startDate = new Date(now.getFullYear(), now.getMonth() - (count - 1), 1);
  const start = { year: startDate.getFullYear(), monthIndex: startDate.getMonth() };

  rangeStartYM = `${start.year}-${String(start.monthIndex + 1).padStart(2, "0")}`;
  rangeEndYM = `${end.year}-${String(end.monthIndex + 1).padStart(2, "0")}`;

  if ($("range-start-month")) $("range-start-month").value = rangeStartYM;
  if ($("range-end-month")) $("range-end-month").value = rangeEndYM;

  document.querySelectorAll(".range-btn").forEach((b) => {
    b.classList.toggle("active", Number(b.dataset.months) === count);
  });
}

function getMonthsBetween(startYM, endYM) {
  let s = parseYM(startYM);
  let e = parseYM(endYM);
  const now = new Date();
  const fallback = { year: now.getFullYear(), monthIndex: now.getMonth() };

  if (!s) s = fallback;
  if (!e) e = fallback;

  const startOrdinal = s.year * 12 + s.monthIndex;
  const endOrdinal = e.year * 12 + e.monthIndex;
  const [minOrd, maxOrd] = startOrdinal <= endOrdinal ? [startOrdinal, endOrdinal] : [endOrdinal, startOrdinal];

  const list = [];
  for (let ord = minOrd; ord <= maxOrd; ord++) {
    const year = Math.floor(ord / 12);
    const monthIndex = ord % 12;
    const mStart = new Date(year, monthIndex, 1);
    const mEnd = new Date(year, monthIndex + 1, 0);
    list.push({
      ym: `${year}-${String(monthIndex + 1).padStart(2, "0")}`,
      label: mStart.toLocaleDateString(undefined, { month: "short", year: "2-digit" }),
      mStart,
      mEnd
    });
  }
  return list;
}

function populateCategoryDropdowns() {
  const cats = Object.keys(CATEGORIES);
  categorySelect.innerHTML = cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
  filterCategory.innerHTML = `<option value="all">All Categories</option>` +
    cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
  syncFormSubcategories();
  syncFilterSubcategories();
}

function syncFormSubcategories(preferred = null) {
  const subs = CATEGORIES[categorySelect.value] || [];
  subcategorySelect.innerHTML = subs.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");
  if (preferred && subs.includes(preferred)) subcategorySelect.value = preferred;
}

function syncFilterSubcategories(preferred = "all") {
  const cat = filterCategory.value;
  const options = cat === "all" ? [...new Set(Object.values(CATEGORIES).flat())] : (CATEGORIES[cat] || []);
  filterSubcategory.innerHTML = `<option value="all">All Subcategories</option>` +
    options.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");
  filterSubcategory.value = options.includes(preferred) ? preferred : "all";
}

function syncConditionalFields() {
  const isCancelled = statusSelect.value === "cancelled";
  endDateWrap.classList.toggle("hidden", !isCancelled);
  nextChargeWrap.classList.toggle("hidden", isCancelled);
  nextChargeInput.required = !isCancelled;
  if (isCancelled && !endDateInput.value) {
    endDateInput.value = computeEndDateFromMonths(startDateInput.value || todayISO(), nMonthsInput.value) || todayISO();
  }
  trialEndWrap.classList.toggle("hidden", !freeTrialInput.checked);
}

function resetForm() {
  form.reset();
  idInput.value = "";
  endDateManuallyEdited = false;
  formTitle.textContent = "Add Subscription";
  cancelEditBtn.classList.add("hidden");
  nMonthsInput.value = 1;
  statusSelect.value = "active";
  startDateInput.value = todayISO();
  endDateInput.value = computeEndDateFromMonths(startDateInput.value, 1);
  autoRenewInput.checked = true;
  freeTrialInput.checked = false;
  syncFormSubcategories();
  syncConditionalFields();
}

function startEdit(id) {
  const sub = subscriptions.find((s) => s.id === id);
  if (!sub) return;

  idInput.value = sub.id;
  endDateManuallyEdited = true;
  formTitle.textContent = `Edit: ${sub.name}`;
  cancelEditBtn.classList.remove("hidden");

  nameInput.value = sub.name;
  costInput.value = sub.cost;
  categorySelect.value = sub.category;
  syncFormSubcategories(sub.subcategory);
  nMonthsInput.value = sub.everyNMonths || 1;
  statusSelect.value = sub.status;
  startDateInput.value = sub.startDate || "";
  nextChargeInput.value = sub.nextChargeDate || "";
  endDateInput.value = sub.endDate || computeEndDateFromMonths(sub.startDate || todayISO(), sub.everyNMonths || 1);
  autoRenewInput.checked = Boolean(sub.autoRenew);
  freeTrialInput.checked = Boolean(sub.isFreeTrial);
  trialEndInput.value = sub.trialEndDate || "";
  emailInput.value = sub.accountEmail || "";
  paymentLabelInput.value = sub.paymentLabel || "";
  notesInput.value = sub.notes || "";

  syncConditionalFields();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function cancelSubscription(id) {
  const idx = subscriptions.findIndex((s) => s.id === id);
  if (idx === -1) return;
  const sub = subscriptions[idx];
  const updated = createSubscription({
    ...sub,
    status: "cancelled",
    endDate: sub.endDate || todayISO(),
    nextChargeDate: null,
    autoRenew: false
  });

  const ok = await upsertSubscriptionToCloud(updated);
  if (!ok) return;

  subscriptions[idx] = updated;
  renderAll();
  setStatus(`Marked "${sub.name}" as cancelled.`);
}

async function deleteSubscription(id) {
  const target = subscriptions.find((s) => s.id === id);
  if (!target || !window.confirm(`Permanently delete "${target.name}"?`)) return;

  const ok = await deleteSubscriptionFromCloud(id);
  if (!ok) return;

  if (idInput.value === id) resetForm();
  subscriptions = subscriptions.filter((s) => s.id !== id);
  renderAll();
  setStatus(`Deleted "${target.name}".`);
}

function renderUpcoming() {
  $("upcoming-as-of").textContent = `As of ${todayISO()}`;

  const renderWindow = (maxDays, listEl, totalEl, emptyMsg) => {
    const items = subscriptions
      .filter((s) => s.status === "active" && s.nextChargeDate)
      .filter((s) => {
        const diff = daysFromToday(s.nextChargeDate);
        return diff !== null && diff >= 0 && diff <= maxDays;
      })
      .sort((a, b) => a.nextChargeDate.localeCompare(b.nextChargeDate));

    totalEl.textContent = formatMoney(items.reduce((sum, s) => sum + s.cost, 0));

    if (!items.length) {
      listEl.innerHTML = `<p class="empty-state">${emptyMsg}</p>`;
      return;
    }

    listEl.innerHTML = items.map((s) => {
      const flags = [];
      if (s.isFreeTrial && s.trialEndDate) {
        const d = daysFromToday(s.trialEndDate);
        if (d !== null && d >= 0 && d <= 30) {
          flags.push(d === 0 ? "Free trial ends today — cancel if not needed." : `Free trial ends in ${d}d (${s.trialEndDate}).`);
        }
      } else if (s.isFreeTrial) {
        flags.push("Free trial active — review before paid billing.");
      }
      if (s.autoRenew) flags.push("Auto-renew is on — cancel if no longer needed.");

      return `
        <div class="upcoming-item">
          <div class="upcoming-top">
            <div>
              <div class="upcoming-name">${escapeHtml(s.name)}</div>
              <div class="upcoming-meta">${escapeHtml(s.category)} › ${escapeHtml(s.subcategory)}</div>
              <div class="upcoming-meta">Due: <strong>${escapeHtml(s.nextChargeDate)}</strong></div>
            </div>
            <div class="upcoming-amount">${formatMoney(s.cost)}</div>
          </div>
          ${flags.length ? `<div class="flag-note">${flags.map((f) => `<div>• ${escapeHtml(f)}</div>`).join("")}</div>` : ""}
          <div class="upcoming-actions">
            <button type="button" class="secondary" data-action="edit" data-id="${escapeHtml(s.id)}">Edit</button>
            <button type="button" class="warn" data-action="cancel" data-id="${escapeHtml(s.id)}">Cancel Subscription</button>
          </div>
        </div>
      `;
    }).join("");
  };

  renderWindow(7, $("upcoming-7-list"), $("total-7-days"), "No charges in the next 7 days.");
  renderWindow(30, $("upcoming-30-list"), $("total-30-days"), "No charges in the next 30 days.");
}

function renderDonutSvg(categoryTotals, grandTotal, monthCount) {
  if (!grandTotal || !categoryTotals.length) {
    return `<p class="empty-state">No overlapping spend in this range yet.</p>`;
  }

  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  const slices = categoryTotals.map(([cat, amt]) => {
    const dash = (amt / grandTotal) * circumference;
    const color = CATEGORY_COLORS[cat] || "#64748b";
    const el = `
      <circle
        cx="64" cy="64" r="${radius}" fill="none"
        stroke="${color}" stroke-width="18"
        stroke-dasharray="${dash.toFixed(2)} ${circumference.toFixed(2)}"
        stroke-dashoffset="${(-offset).toFixed(2)}"
        transform="rotate(-90 64 64)"
      />
    `;
    offset += dash;
    return el;
  }).join("");

  const rows = categoryTotals.map(([cat, amt]) => {
    const pct = Math.round((amt / grandTotal) * 100);
    const color = CATEGORY_COLORS[cat] || "#64748b";
    return `
      <div class="bar-label-line">
        <span class="legend-item">
          <span class="legend-swatch" style="background:${color};"></span>
          ${escapeHtml(cat)} (${pct}%)
        </span>
        <strong>${formatMoney(amt / monthCount)}/mo</strong>
      </div>
    `;
  }).join("");

  return `
    <svg class="donut-svg" viewBox="0 0 128 128" role="img" aria-label="Average monthly spend by category donut chart">
      <circle cx="64" cy="64" r="${radius}" fill="none" stroke="#eef2f6" stroke-width="18" />
      ${slices}
      <text x="64" y="61" text-anchor="middle" font-size="10" fill="#6b7280">Avg / Mo</text>
      <text x="64" y="77" text-anchor="middle" font-size="12.5" font-weight="700" fill="#111827">${escapeHtml(formatMoney(grandTotal / monthCount))}</text>
    </svg>
    <div class="donut-summary">${rows}</div>
  `;
}

function renderAnalytics() {
  if (!rangeStartYM || !rangeEndYM) {
    setPresetMonths(12);
  }

  const months = getMonthsBetween(rangeStartYM, rangeEndYM);
  const monthCount = months.length || 1;
  const activeNowCount = subscriptions.filter((s) => s.status === "active").length;

  let rangeTotal = 0;
  const byCat = new Map();
  const byItem = new Map();

  const monthlySeries = months.map((m) => {
    let monthSum = 0;
    const monthByCat = new Map();

    for (const s of subscriptions) {
      const spendInMonth = dailyProratedMonthSpend(s, m.mStart, m.mEnd);
      if (spendInMonth <= 0) continue;

      monthSum += spendInMonth;
      monthByCat.set(s.category, (monthByCat.get(s.category) || 0) + spendInMonth);
      byCat.set(s.category, (byCat.get(s.category) || 0) + spendInMonth);

      const itemKey = `${s.name} (${s.category} › ${s.subcategory})`;
      const prev = byItem.get(itemKey) || { cat: s.category, totalInRange: 0 };
      byItem.set(itemKey, { cat: s.category, totalInRange: prev.totalInRange + spendInMonth });
    }

    rangeTotal += monthSum;
    return { ...m, total: monthSum, byCat: monthByCat };
  });

  const avgMonthly = rangeTotal / monthCount;

  if ($("kpi-month-count")) $("kpi-month-count").textContent = String(monthCount);
  if ($("kpi-avg-monthly")) $("kpi-avg-monthly").textContent = formatMoney(avgMonthly);
  if ($("kpi-range-total")) $("kpi-range-total").textContent = formatMoney(rangeTotal);
  if ($("kpi-active-count")) $("kpi-active-count").textContent = String(activeNowCount);

  if ($("category-legend")) {
    $("category-legend").innerHTML = Object.keys(CATEGORIES).map((cat) => `
      <span class="legend-item">
        <span class="legend-swatch" style="background:${CATEGORY_COLORS[cat] || "#64748b"};"></span>
        ${escapeHtml(cat)}
      </span>
    `).join("");
  }

  const catRows = [...byCat.entries()].sort((a, b) => b[1] - a[1]);
  if ($("donut-chart-area")) {
    $("donut-chart-area").innerHTML = renderDonutSvg(catRows, rangeTotal, monthCount);
  }

  const itemRows = [...byItem.entries()].sort((a, b) => b[1].totalInRange - a[1].totalInRange);
  const maxItemAvg = itemRows.length ? itemRows[0][1].totalInRange / monthCount : 0;

  if ($("category-breakdown")) {
    $("category-breakdown").innerHTML = itemRows.length
      ? itemRows.map(([label, info]) => {
          const avgPerMo = info.totalInRange / monthCount;
          const pct = maxItemAvg ? Math.round((avgPerMo / maxItemAvg) * 100) : 0;
          const color = CATEGORY_COLORS[info.cat] || "#2563eb";
          return `
            <div class="bar-row">
              <div class="bar-label-line"><span>${escapeHtml(label)}</span><strong>${formatMoney(avgPerMo)}/mo avg</strong></div>
              <div class="bar-track"><div class="bar-fill" style="width:${pct}%; background:${color};"></div></div>
            </div>
          `;
        }).join("")
      : `<p class="empty-state">No overlapping subscriptions in ${escapeHtml(rangeStartYM)} to ${escapeHtml(rangeEndYM)}.</p>`;
  }

  const currentYM = toYM(new Date());
  const maxMonth = Math.max(...monthlySeries.map((m) => m.total), 0);

  if ($("monthly-trend")) {
    $("monthly-trend").innerHTML = monthlySeries.map((m) => {
      const barWidthPct = maxMonth && m.total > 0 ? (m.total / maxMonth) * 100 : 0;
      const isCurrent = m.ym === currentYM;

      const catEntries = [...m.byCat.entries()].sort((a, b) => b[1] - a[1]);
      const segmentsHtml = catEntries.map(([cat, amt]) => {
        const sharePct = m.total > 0 ? (amt / m.total) * 100 : 0;
        const color = CATEGORY_COLORS[cat] || "#64748b";
        return `<div style="width:${sharePct.toFixed(2)}%; height:100%; background:${color};" title="${escapeHtml(cat)}: ${escapeHtml(formatMoney(amt))}"></div>`;
      }).join("");

      return `
        <div class="bar-row">
          <div class="bar-label-line">
            <span>${escapeHtml(m.label)}${isCurrent ? " (Current)" : ""}</span>
            <strong>${formatMoney(m.total)}</strong>
          </div>
          <div class="bar-track" style="background:transparent; overflow:visible;">
            <div style="display:flex; width:${barWidthPct.toFixed(2)}%; height:100%; border-radius:999px; overflow:hidden; background:${m.total > 0 ? "#eef2f6" : "transparent"};">
              ${segmentsHtml}
            </div>
          </div>
        </div>
      `;
    }).join("");
  }
}

function renderList() {
  const items = subscriptions
    .filter((s) => filterStatus.value === "all" || s.status === filterStatus.value)
    .filter((s) => filterCategory.value === "all" || s.category === filterCategory.value)
    .filter((s) => filterSubcategory.value === "all" || s.subcategory === filterSubcategory.value)
    .sort((a, b) => {
      if (sortBySelect.value === "costDesc") return b.cost - a.cost;
      if (sortBySelect.value === "costAsc") return a.cost - b.cost;
      if (sortBySelect.value === "name") return a.name.localeCompare(b.name);
      return (a.nextChargeDate || "9999-12-31").localeCompare(b.nextChargeDate || "9999-12-31");
    });

  $("visible-count").textContent = items.length;

  if (!items.length) {
    subListEl.innerHTML = `<p class="empty-state">No matching subscriptions yet.</p>`;
    return;
  }

  subListEl.innerHTML = items.map((s) => {
    const isCancelled = s.status === "cancelled";
    const meta = [
      s.paymentLabel ? `Pay: ${escapeHtml(s.paymentLabel)}` : "",
      s.accountEmail ? `Acct: ${escapeHtml(s.accountEmail)}` : "",
      !isCancelled ? (s.autoRenew ? "Auto-renew: On" : "Auto-renew: Off") : ""
    ].filter(Boolean).join(" • ");

    return `
      <article class="sub-item ${isCancelled ? "is-cancelled" : ""}">
        <div class="sub-main">
          <div class="sub-title-row">
            <span class="sub-name">${escapeHtml(s.name)}</span>
            <span class="badge ${isCancelled ? "badge-cancelled" : "badge-active"}">${isCancelled ? "Cancelled" : "Active"}</span>
            ${s.isFreeTrial ? `<span class="badge badge-trial">Free Trial${s.trialEndDate ? ` until ${escapeHtml(s.trialEndDate)}` : ""}</span>` : ""}
          </div>
          <div class="sub-meta">${escapeHtml(s.category)} › ${escapeHtml(s.subcategory)}</div>
          <div class="sub-meta">${isCancelled ? `Started ${escapeHtml(s.startDate)} • Ended ${escapeHtml(s.endDate || "—")}` : `Next charge: ${escapeHtml(s.nextChargeDate || "—")} • Started ${escapeHtml(s.startDate)}`}</div>
          ${meta ? `<div class="sub-meta">${meta}</div>` : ""}
          ${s.notes ? `<div class="sub-notes">${escapeHtml(s.notes)}</div>` : ""}
        </div>
        <div class="sub-price-col">
          <div class="sub-cost">${formatMoney(s.cost)}</div>
          <div class="sub-cycle">${escapeHtml(formatCycle(s))}</div>
        </div>
        <div class="sub-actions">
          <button type="button" class="secondary" data-action="edit" data-id="${escapeHtml(s.id)}">Edit</button>
          ${!isCancelled ? `<button type="button" class="warn" data-action="cancel" data-id="${escapeHtml(s.id)}">Cancel Subscription</button>` : ""}
          <button type="button" class="danger" data-action="delete" data-id="${escapeHtml(s.id)}">Delete</button>
        </div>
      </article>
    `;
  }).join("");
}

function renderAll() {
  renderUpcoming();
  renderList();
  renderAnalytics();
}

function handleActionClick(e) {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  const { action, id } = btn.dataset;
  if (action === "edit") startEdit(id);
  if (action === "cancel") cancelSubscription(id);
  if (action === "delete") deleteSubscription(id);
}

function syncAuthUI() {
  const signedIn = Boolean(currentUser);
  $("auth-panel")?.classList.toggle("hidden", signedIn);
  $("app-shell")?.classList.toggle("hidden", !signedIn);
  if ($("user-email-label")) {
    $("user-email-label").textContent = signedIn ? `Signed in as ${currentUser.email}` : "";
  }
}

// --- Events ---

$("auth-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("auth-email").value.trim();
  const password = $("auth-password").value;
  $("auth-status").textContent = "Signing in...";

  const { error } = await sb.auth.signInWithPassword({ email, password });
  $("auth-status").textContent = error ? error.message : "Signed in.";
});

$("auth-signup-btn")?.addEventListener("click", async () => {
  const email = $("auth-email").value.trim();
  const password = $("auth-password").value;
  if (!email || !password) {
    $("auth-status").textContent = "Enter an email and password first.";
    return;
  }
  $("auth-status").textContent = "Creating account...";

  const { error } = await sb.auth.signUp({ email, password });
  $("auth-status").textContent = error
    ? error.message
    : "Account created. Check your email to confirm (if enabled), then sign in.";
});

$("sign-out-btn")?.addEventListener("click", async () => {
  await sb.auth.signOut();
  setStatus("Signed out.");
});

$("migrate-local-btn")?.addEventListener("click", syncLocalToCloud);

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const existing = idInput.value ? subscriptions.find((s) => s.id === idInput.value) : null;
  const record = createSubscription({
    ...(existing || {}),
    id: existing?.id,
    name: nameInput.value,
    cost: costInput.value,
    category: categorySelect.value,
    subcategory: subcategorySelect.value,
    everyNMonths: nMonthsInput.value,
    status: statusSelect.value,
    startDate: startDateInput.value,
    nextChargeDate: nextChargeInput.value,
    endDate: endDateInput.value,
    autoRenew: autoRenewInput.checked,
    isFreeTrial: freeTrialInput.checked,
    trialEndDate: trialEndInput.value,
    accountEmail: emailInput.value,
    paymentLabel: paymentLabelInput.value,
    notes: notesInput.value,
    createdAt: existing?.createdAt
  });

  const ok = await upsertSubscriptionToCloud(record);
  if (!ok) return;

  subscriptions = existing
    ? subscriptions.map((s) => (s.id === existing.id ? record : s))
    : [...subscriptions, record];

  renderAll();
  resetForm();
  setStatus(existing ? `Updated "${record.name}".` : `Added "${record.name}".`);
});

startDateInput.addEventListener("change", () => syncAutoEndDate(false));
nMonthsInput.addEventListener("input", () => syncAutoEndDate(false));
endDateInput.addEventListener("input", () => {
  endDateManuallyEdited = Boolean(endDateInput.value);
});

document.querySelectorAll(".range-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    setPresetMonths(Number(btn.dataset.months) || 12);
    renderAnalytics();
  });
});

if ($("range-start-month")) {
  $("range-start-month").addEventListener("change", (e) => {
    rangeStartYM = e.target.value || null;
    document.querySelectorAll(".range-btn").forEach((b) => b.classList.remove("active"));
    renderAnalytics();
  });
}

if ($("range-end-month")) {
  $("range-end-month").addEventListener("change", (e) => {
    rangeEndYM = e.target.value || null;
    document.querySelectorAll(".range-btn").forEach((b) => b.classList.remove("active"));
    renderAnalytics();
  });
}

cancelEditBtn.addEventListener("click", () => { resetForm(); setStatus("Edit cancelled."); });
$("reset-form-btn").addEventListener("click", () => setTimeout(resetForm, 0));

categorySelect.addEventListener("change", () => syncFormSubcategories());
statusSelect.addEventListener("change", syncConditionalFields);
freeTrialInput.addEventListener("change", syncConditionalFields);

filterStatus.addEventListener("change", renderList);
filterCategory.addEventListener("change", () => { syncFilterSubcategories(); renderList(); });
filterSubcategory.addEventListener("change", renderList);
sortBySelect.addEventListener("change", renderList);

subListEl.addEventListener("click", handleActionClick);
$("upcoming-7-list").addEventListener("click", handleActionClick);
$("upcoming-30-list").addEventListener("click", handleActionClick);

$("export-btn").addEventListener("click", () => { exportBackup(subscriptions); setStatus("Backup exported."); });
$("import-input").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  importBackupFile(
    file,
    (loaded) => { subscriptions = loaded; renderAll(); setStatus(`Imported ${loaded.length} record(s).`); },
    (err) => setStatus(`Import failed: ${err}`)
  );
  e.target.value = "";
});

// --- Init ---
populateCategoryDropdowns();
resetForm();
setPresetMonths(12);
syncAuthUI();

sb.auth.onAuthStateChange(async (_event, session) => {
  currentUser = session?.user ?? null;
  syncAuthUI();
  if (currentUser) {
    subscriptions = await fetchSubscriptionsFromCloud();
    renderAll();
  } else {
    subscriptions = [];
    renderAll();
  }
});