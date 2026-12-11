import { generateSampleEndpoints, importPreferredText, mergePreferredTexts } from "../core/address.js";
import { buildFeedUrl } from "../core/compiler.js";
import { renderQrSvg } from "../core/qr.js";
import {
  buildGrantUpsertPayload,
  buildSaveConfig,
  createInitialState,
  createStore,
  summarizeGrant
} from "../core/state.js";

const INPUT_DEBOUNCE_MS = 120;
const MAX_IMPORT_FILE_BYTES = 1024 * 1024;

const pathname = window.location.pathname.replace(/\/+$/, "") || "";
const apiBase = pathname.endsWith("/admin") ? `${pathname}/api` : "/admin/api";
const isStandalonePages = window.location.hostname.includes("github.io");

const store = createStore(
  createInitialState({
    isStandalonePages,
    origin: window.location.origin
  })
);

const dom = {
  checkingView: document.getElementById("checking-view"),
  standaloneView: document.getElementById("standalone-view"),
  loginView: document.getElementById("login-view"),
  dashboardView: document.getElementById("dashboard-view"),
  loginForm: document.getElementById("login-form"),
  loginPassword: document.getElementById("admin-password"),
  loginError: document.getElementById("login-error"),
  loginBtn: document.getElementById("login-btn"),
  logoutBtn: document.getElementById("logout-btn"),
  diagBtn: document.getElementById("diag-btn"),
  dirtyBadge: document.getElementById("dirty-badge"),
  popBadge: document.getElementById("pop-badge"),
  serverAlert: document.getElementById("server-alert"),
  factHost: document.getElementById("fact-host"),
  factWsPath: document.getElementById("fact-wspath"),
  factProtoA: document.getElementById("fact-proto-a"),
  factProtoB: document.getElementById("fact-proto-b"),
  factRelays: document.getElementById("fact-relays"),
  diagPanel: document.getElementById("diag-panel"),
  diagSummary: document.getElementById("diag-summary"),
  diagError: document.getElementById("diag-error"),
  diagList: document.getElementById("diag-list"),
  distributionForm: document.getElementById("distribution-form"),
  cfgPrefix: document.getElementById("cfg-prefix"),
  cfgPreferred: document.getElementById("cfg-preferred"),
  preferredErrors: document.getElementById("preferred-errors"),
  chk0Rtt: document.getElementById("chk-0rtt"),
  chkIpv4: document.getElementById("chk-ipv4"),
  chkIpv6: document.getElementById("chk-ipv6"),
  chkDomain: document.getElementById("chk-domain"),
  addressError: document.getElementById("address-error"),
  payloadError: document.getElementById("payload-error"),
  saveError: document.getElementById("save-error"),
  saveBtn: document.getElementById("save-btn"),
  inspectorBadge: document.getElementById("inspector-badge"),
  inspectorPassSelect: document.getElementById("inspector-pass-select"),
  feedUrlInput: document.getElementById("feed-url-input"),
  copyFeedBtn: document.getElementById("copy-feed-btn"),
  qrFeedBtn: document.getElementById("qr-feed-btn"),
  filterProtocol: document.getElementById("filter-protocol"),
  filterTransport: document.getElementById("filter-transport"),
  nodesMeta: document.getElementById("nodes-meta"),
  copyVisibleBtn: document.getElementById("copy-visible-btn"),
  visibleCount: document.getElementById("visible-count"),
  rawNodesView: document.getElementById("raw-nodes-view"),
  payloadMeter: document.getElementById("payload-meter"),
  usagePanel: document.getElementById("usage-panel"),
  usageStatus: document.getElementById("usage-status"),
  usageReset: document.getElementById("usage-reset"),
  usageRefreshBtn: document.getElementById("usage-refresh-btn"),
  usageError: document.getElementById("usage-error"),
  usageGrid: document.getElementById("usage-grid"),
  usagePct: document.getElementById("usage-pct"),
  usageTotal: document.getElementById("usage-total"),
  usageMax: document.getElementById("usage-max"),
  usageBarW: document.getElementById("usage-bar-w"),
  usageBarP: document.getElementById("usage-bar-p"),
  usageWorkers: document.getElementById("usage-workers"),
  usageWPct: document.getElementById("usage-w-pct"),
  usagePages: document.getElementById("usage-pages"),
  usagePPct: document.getElementById("usage-p-pct"),
  usageErrRate: document.getElementById("usage-err-rate"),
  usageErrors: document.getElementById("usage-errors"),
  qrModal: document.getElementById("qr-modal"),
  qrTitle: document.getElementById("qr-title"),
  qrSvgHost: document.getElementById("qr-svg-host"),
  qrUriInput: document.getElementById("qr-uri-input"),
  qrCloseBtn: document.getElementById("qr-close-btn"),
  endpointsToolBtn: document.getElementById("endpoints-tool-btn"),
  endpointsModal: document.getElementById("endpoints-modal"),
  endpointsCloseBtn: document.getElementById("endpoints-close-btn"),
  epModeAppend: document.getElementById("ep-mode-append"),
  epImportFile: document.getElementById("ep-import-file"),
  epGenerateBtn: document.getElementById("ep-generate-btn"),
  passesPanel: document.getElementById("passes-panel"),
  passesCount: document.getElementById("passes-count"),
  issuePassBtn: document.getElementById("issue-pass-btn"),
  passesError: document.getElementById("passes-error"),
  passesNoKv: document.getElementById("passes-no-kv"),
  passesList: document.getElementById("passes-list"),
  passesFoot: document.getElementById("passes-foot"),
  passModal: document.getElementById("pass-modal"),
  passModalTitle: document.getElementById("pass-modal-title"),
  passCloseBtn: document.getElementById("pass-close-btn"),
  passForm: document.getElementById("pass-form"),
  passModalError: document.getElementById("pass-modal-error"),
  passLabel: document.getElementById("pass-label"),
  passDuration: document.getElementById("pass-duration"),
  passCustomDaysField: document.getElementById("pass-custom-days-field"),
  passCustomDays: document.getElementById("pass-custom-days"),
  passProtoA: document.getElementById("pass-proto-a"),
  passProtoB: document.getElementById("pass-proto-b"),
  passTransport: document.getElementById("pass-transport"),
  passMaxConc: document.getElementById("pass-max-conc"),
  passAllowRelay: document.getElementById("pass-allow-relay"),
  passEnabled: document.getElementById("pass-enabled"),
  passDeleteBtn: document.getElementById("pass-delete-btn"),
  passSaveBtn: document.getElementById("pass-save-btn"),
  toast: document.getElementById("toast")
};

const TEXT_FIELDS = [
  ["prefix", dom.cfgPrefix],
  ["preferredText", dom.cfgPreferred]
];

const TOGGLE_FIELDS = [
  ["enable0Rtt", dom.chk0Rtt],
  ["useIpv4", dom.chkIpv4],
  ["useIpv6", dom.chkIpv6],
  ["useDomain", dom.chkDomain]
];

const FILTER_FIELDS = [
  ["protocol", dom.filterProtocol],
  ["transport", dom.filterTransport]
];

let toastSeq = 0;
let toastTimer = null;
let inputTimer = null;
let lastRenderedDiag = null;
let lastRenderedUsageKey = null;
let lastRenderedGrantsKey = null;
let lastRenderedSelectedGrantId = null;
let lastRenderedHasKv = null;
let lastRenderedRawText = null;
let lastRenderedQrUri = null;

function notify(message) {
  const id = ++toastSeq;
  if (toastTimer !== null) clearTimeout(toastTimer);
  store.dispatch({ type: "TOAST_SHOWN", id, message });
  toastTimer = setTimeout(() => {
    toastTimer = null;
    store.dispatch({ type: "TOAST_CLEARED", id });
  }, 2200);
}

async function copyText(text, successLabel) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    notify(successLabel);
  } catch {
    notify("Clipboard unavailable");
  }
}

async function requestJson(path, init) {
  try {
    const res = await fetch(`${apiBase}${path}`, init);
    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    return { ok: res.ok && Boolean(data?.ok), status: res.status, data, networkError: false };
  } catch {
    return { ok: false, status: 0, data: null, networkError: true };
  }
}

function setVisible(el, show) {
  el.classList.toggle("hidden", !show);
}

function syncInput(el, value) {
  if (document.activeElement !== el && el.value !== value) {
    el.value = value;
  }
}

function formatKiB(bytes) {
  return `${(bytes / 1024).toFixed(1)} KiB`;
}

function formatNum(value) {
  return Number(value).toLocaleString("en-US");
}

function formatResetLabel(summary) {
  const mins = Math.max(0, Math.round(summary.resetInMs / 60000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `Resets in ${h}h ${m}m`;
}

function renderUsage(snapshot) {
  const hasUsage = snapshot.server.hasUsage;
  const usage = snapshot.usage;
  const summary = snapshot.usageSummary;
  if (lastRenderedUsageKey === usage && Boolean(hasUsage) === !dom.usagePanel.classList.contains("hidden")) {
    return;
  }
  lastRenderedUsageKey = usage;

  setVisible(dom.usagePanel, hasUsage);
  if (!hasUsage) return;

  dom.usageRefreshBtn.disabled = usage.loading;
  dom.usageRefreshBtn.textContent = usage.loading ? "Refreshing…" : "Refresh";

  setVisible(dom.usageError, Boolean(usage.error));
  dom.usageError.textContent = usage.error || "";
  setVisible(dom.usageGrid, Boolean(summary) || usage.loading);

  if (!summary) {
    dom.usageStatus.textContent = usage.loading ? "Loading…" : "Unavailable";
    dom.usageStatus.className = usage.error ? "status-chip is-err" : "status-chip";
    dom.usageReset.textContent = "";
    return;
  }

  dom.usageStatus.textContent = summary.statusLabel;
  dom.usageStatus.className =
    summary.tier === "danger"
      ? "status-chip is-err"
      : summary.tier === "warn"
        ? "status-chip is-warn"
        : "status-chip is-ok";
  dom.usageReset.textContent = formatResetLabel(summary);

  dom.usagePct.textContent = `${summary.usedPct.toFixed(1)}%`;
  dom.usageTotal.textContent = formatNum(summary.total);
  dom.usageMax.textContent = `/ ${formatNum(summary.max)}`;
  dom.usageBarW.style.width = `${summary.workersPct.toFixed(2)}%`;
  dom.usageBarW.classList.toggle("is-nonzero", summary.workers > 0);
  dom.usageBarP.style.width = `${summary.pagesPct.toFixed(2)}%`;
  dom.usageBarP.classList.toggle("is-nonzero", summary.pages > 0);

  dom.usageWorkers.textContent = formatNum(summary.workers);
  dom.usageWPct.textContent = `${summary.workersPct.toFixed(2)}% of quota`;

  dom.usagePages.textContent = formatNum(summary.pages);
  dom.usagePPct.textContent = `${summary.pagesPct.toFixed(2)}% of quota`;

  dom.usageErrors.textContent = formatNum(summary.errors);
  dom.usageErrors.className = summary.errors > 0 ? "quota-num is-err" : "quota-num";
  dom.usageErrRate.textContent = `${summary.errorRate.toFixed(2)}% error rate`;
}

function flushPendingTextInputs() {
  if (inputTimer !== null) {
    clearTimeout(inputTimer);
    inputTimer = null;
  }
  const snap = store.getSnapshot();
  for (const [field, el] of TEXT_FIELDS) {
    if (el.value !== snap.form[field]) {
      store.dispatch({ type: "FORM_FIELD_CHANGED", field, value: el.value });
    }
  }
}

function scheduleTextInputFlush() {
  if (inputTimer !== null) clearTimeout(inputTimer);
  inputTimer = setTimeout(() => {
    inputTimer = null;
    flushPendingTextInputs();
  }, INPUT_DEBOUNCE_MS);
}

function applyPreferredText(nextText) {
  if (inputTimer !== null) {
    clearTimeout(inputTimer);
    inputTimer = null;
  }
  if (dom.cfgPreferred.value !== nextText) {
    dom.cfgPreferred.value = nextText;
  }
  store.dispatch({ type: "FORM_FIELD_CHANGED", field: "preferredText", value: nextText });
}

function applyPreferredImport(incomingText, count, verb, mode = "replace", closeModal = false) {
  const snap = store.getSnapshot();
  const merged = mergePreferredTexts(snap.form.preferredText, incomingText, mode);
  if (mode === "append" && merged.addedCount === 0) {
    notify("All endpoints already present");
    return;
  }
  applyPreferredText(merged.text);
  if (closeModal) {
    store.dispatch({ type: "ENDPOINTS_MODAL_CLOSED" });
  }
  const appliedCount = mode === "append" ? merged.addedCount : count;
  const label = appliedCount === 1 ? "endpoint" : "endpoints";
  notify(`${mode === "append" ? "Appended" : verb} ${appliedCount} ${label}`);
}

async function importPreferredFile(file, mode = "replace", closeModal = false) {
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    notify("File too large (max 1 MiB)");
    return;
  }
  let raw;
  try {
    raw = await file.text();
  } catch {
    notify("Failed to read file");
    return;
  }
  if (raw.includes("\0")) {
    notify("Unsupported binary file");
    return;
  }
  const imported = importPreferredText(raw);
  if (imported.entries.length === 0) {
    notify("No valid endpoints found in file");
    return;
  }
  applyPreferredImport(imported.text, imported.entries.length, "Imported", mode, closeModal);
}

function renderRuntime(snapshot) {
  setVisible(dom.dirtyBadge, snapshot.dirty);

  const colo = snapshot.diag.result?.colo;
  setVisible(dom.popBadge, Boolean(colo));
  if (colo) dom.popBadge.textContent = `PoP: ${colo}`;

  dom.diagBtn.disabled = snapshot.diag.loading;
  dom.diagBtn.textContent = snapshot.diag.loading ? "Probing…" : "Diagnostics";

  const alerts = [];
  if (snapshot.configError) alerts.push(snapshot.configError);
  if (!snapshot.server.configOk) {
    alerts.push(`Relay configuration error: ${snapshot.server.configError || "UNKNOWN"}.`);
  }
  if (snapshot.configLoaded && !snapshot.server.hasKv) {
    alerts.push(
      'KV is not bound: bind a KV namespace named "KV" in Worker Settings -> Bindings to save configuration and serve /feed.'
    );
  }
  if (snapshot.configLoaded && !snapshot.hasAnyProtocol) {
    alerts.push("Missing server credentials: configure UUID or TOKEN in Worker settings.");
  }
  const alertMsg = alerts.join(" ");
  setVisible(dom.serverAlert, Boolean(alertMsg));
  dom.serverAlert.textContent = alertMsg;

  dom.factHost.textContent = snapshot.server.host || "-";
  dom.factWsPath.textContent = snapshot.server.wsPath || "Any (default /relay)";

  dom.factProtoA.textContent = snapshot.server.hasProtocolA ? "Enabled" : "Off";
  dom.factProtoA.className = snapshot.server.hasProtocolA ? "status-chip is-ok" : "status-chip";

  dom.factProtoB.textContent = snapshot.server.hasProtocolB ? "Enabled" : "Off";
  dom.factProtoB.className = snapshot.server.hasProtocolB ? "status-chip is-ok" : "status-chip";

  const relayCount = snapshot.server.relays.length;
  dom.factRelays.textContent =
    relayCount > 0 ? `${relayCount} ${relayCount === 1 ? "hop" : "hops"}` : "Direct";
}

function renderDiag(diag) {
  if (lastRenderedDiag === diag) return;
  lastRenderedDiag = diag;

  const showDiag = diag.loading || Boolean(diag.result) || Boolean(diag.error);
  setVisible(dom.diagPanel, showDiag);
  if (!showDiag) return;

  if (diag.loading) {
    dom.diagSummary.textContent = "Probing…";
  } else if (diag.result) {
    const kvText = diag.result.kvOk ? "KV OK" : "KV Error";
    const hops = diag.result.relays.length;
    dom.diagSummary.textContent = `${kvText} · ${hops} ${hops === 1 ? "upstream" : "upstreams"}`;
  } else {
    dom.diagSummary.textContent = "";
  }

  setVisible(dom.diagError, Boolean(diag.error));
  dom.diagError.textContent = diag.error || "";

  const relays = diag.result?.relays || [];
  if (relays.length === 0 && diag.result && !diag.loading) {
    const empty = document.createElement("li");
    empty.className = "kv-row muted";
    empty.textContent = "No upstream relays configured (direct mode)";
    dom.diagList.replaceChildren(empty);
    return;
  }

  dom.diagList.replaceChildren(
    ...relays.map((hop) => {
      const li = document.createElement("li");
      li.className = "diag-item";

      const left = document.createElement("span");
      left.className = hop.ok ? "status-chip is-ok mono" : "status-chip is-err mono";
      left.textContent = `#${hop.index + 1} ${hop.kind}://${hop.hostname}:${hop.port}`;

      const right = document.createElement("span");
      right.className = hop.ok ? "muted mono" : "is-err";
      right.textContent = hop.ok ? `${hop.latencyMs} ms` : `Failed (${hop.error || "unreachable"})`;

      li.append(left, right);
      return li;
    })
  );
}

function renderForm(snapshot) {
  for (const [field, el] of TEXT_FIELDS) {
    syncInput(el, snapshot.form[field]);
  }
  for (const [field, el] of TOGGLE_FIELDS) {
    el.checked = snapshot.form[field];
  }

  const lineErrors = snapshot.parsedPreferred.errors;
  setVisible(dom.preferredErrors, lineErrors.length > 0);
  if (lineErrors.length > 0) {
    const items = lineErrors.slice(0, 5).map((err) => {
      const li = document.createElement("li");
      li.textContent = `Line ${err.line} (${err.raw}): ${err.reason}`;
      return li;
    });
    if (lineErrors.length > 5) {
      const more = document.createElement("li");
      more.textContent = `…and ${lineErrors.length - 5} more errors (${lineErrors.length} total)`;
      items.push(more);
    }
    dom.preferredErrors.replaceChildren(...items);
  } else {
    dom.preferredErrors.replaceChildren();
  }

  const addrError = !snapshot.hasAddressSelection
    ? "Select at least one address type."
    : snapshot.configLoaded &&
        snapshot.parsedPreferred.errors.length === 0 &&
        snapshot.compiledTemplate.length === 0
      ? "No endpoints match the selected address types."
      : "";
  setVisible(dom.addressError, Boolean(addrError));
  dom.addressError.textContent = addrError;

  const limits = snapshot.payloadLimits;
  dom.payloadMeter.textContent = `Template ${formatKiB(limits.templateBytes)} / ${formatKiB(limits.maxFeedBytes)}`;

  setVisible(dom.payloadError, snapshot.payloadTooLarge);
  dom.payloadError.textContent = snapshot.payloadTooLarge
    ? `Payload exceeds server limit (Config ${formatKiB(limits.configBytes)} / ${formatKiB(limits.maxConfigBytes)}, ` +
      `Template ${formatKiB(limits.templateBytes)} / ${formatKiB(limits.maxFeedBytes)}). Reduce endpoints.`
    : "";

  setVisible(dom.saveError, Boolean(snapshot.saveError));
  dom.saveError.textContent = snapshot.saveError || "";

  dom.saveBtn.disabled = !snapshot.canSave;
  dom.saveBtn.textContent = snapshot.saving ? "Saving…" : "Save Pool";
}

function renderDistribution(snapshot) {
  const { inspector, grants } = snapshot;
  dom.inspectorBadge.textContent = inspector.label;

  const hasPassList = snapshot.server.hasKv !== false && grants.items.length > 0;
  setVisible(dom.inspectorPassSelect, hasPassList);
  if (hasPassList) {
    const existingOpts = Array.from(dom.inspectorPassSelect.options).map((o) => `${o.value}:${o.textContent}`);
    const nextOpts = grants.items.map((g) => `${g.id}:${g.label || g.id}`);
    if (existingOpts.join("|") !== nextOpts.join("|")) {
      dom.inspectorPassSelect.replaceChildren(
        ...grants.items.map((g) => {
          const opt = document.createElement("option");
          opt.value = g.id;
          opt.textContent = g.label || g.id;
          return opt;
        })
      );
    }
    if (snapshot.selectedGrantId && dom.inspectorPassSelect.value !== snapshot.selectedGrantId) {
      dom.inspectorPassSelect.value = snapshot.selectedGrantId;
    }
  }

  if (inspector.feedUrl) {
    dom.feedUrlInput.value = inspector.feedUrl;
    dom.copyFeedBtn.disabled = false;
    dom.qrFeedBtn.disabled = false;
  } else {
    dom.feedUrlInput.value = inspector.isPass
      ? "No feed token on pass"
      : snapshot.server.hasKv !== false
        ? "Issue an access pass below for /feed"
        : "FEED_TOKEN is not configured";
    dom.copyFeedBtn.disabled = true;
    dom.qrFeedBtn.disabled = true;
  }

  const optionActive = {
    protocol: { A: inspector.hasProtocolA, B: inspector.hasProtocolB },
    transport: { xhttp: inspector.hasXhttp, ws: inspector.hasWs }
  };
  for (const [field, el] of FILTER_FIELDS) {
    const activeMap = optionActive[field];
    for (const opt of el.options) {
      if (opt.value === "all") continue;
      const active = Boolean(activeMap[opt.value]);
      opt.disabled = !active;
      opt.hidden = !active;
    }
    el.value = snapshot.filters[field];
  }

  const visibleCount = snapshot.visibleNodes.length;
  const totalCount = snapshot.compiled.nodes.length;
  dom.visibleCount.textContent = String(visibleCount);
  dom.copyVisibleBtn.disabled = visibleCount === 0;
  dom.nodesMeta.textContent =
    visibleCount === totalCount
      ? `${totalCount} ${totalCount === 1 ? "link" : "links"}`
      : `${visibleCount} of ${totalCount}`;

  if (lastRenderedRawText !== snapshot.visiblePlainText) {
    lastRenderedRawText = snapshot.visiblePlainText;
    dom.rawNodesView.value = snapshot.visiblePlainText;
  }
}

function renderQrModal(qrTarget) {
  const nextUri = qrTarget?.uri || null;
  if (lastRenderedQrUri === nextUri) return;
  lastRenderedQrUri = nextUri;

  setVisible(dom.qrModal, Boolean(nextUri));
  if (!nextUri) {
    dom.qrSvgHost.innerHTML = "";
    return;
  }
  dom.qrTitle.textContent = qrTarget.label;
  dom.qrUriInput.value = nextUri;
  const svg = renderQrSvg(nextUri);
  dom.qrSvgHost.innerHTML = svg || "<p class='muted'>URL too long for QR code</p>";
}

function renderPasses(snapshot) {
  const hasKv = snapshot.server.hasKv !== false;
  const grants = snapshot.grants;
  setVisible(dom.passesNoKv, snapshot.configLoaded && !hasKv);
  setVisible(dom.passesFoot, hasKv && grants.items.length > 0 && !snapshot.hasPublishedTemplate);
  dom.issuePassBtn.disabled = !hasKv || grants.loading || grants.saving;

  setVisible(dom.passesError, Boolean(grants.error));
  dom.passesError.textContent = grants.error || "";

  const count = grants.items.length;
  dom.passesCount.textContent = grants.loading
    ? "Loading…"
    : `${count} ${count === 1 ? "pass" : "passes"}`;

  if (
    lastRenderedGrantsKey === grants &&
    lastRenderedHasKv === hasKv &&
    lastRenderedSelectedGrantId === snapshot.selectedGrantId
  ) {
    return;
  }
  lastRenderedGrantsKey = grants;
  lastRenderedHasKv = hasKv;
  lastRenderedSelectedGrantId = snapshot.selectedGrantId;

  if (!hasKv) {
    dom.passesList.replaceChildren();
    return;
  }

  if (count === 0) {
    const empty = document.createElement("li");
    empty.className = "kv-row muted";
    empty.textContent = grants.loading ? "Loading access passes…" : "No access passes issued yet";
    dom.passesList.replaceChildren(empty);
    return;
  }

  const nowMs = Date.now();
  dom.passesList.replaceChildren(
    ...grants.items.map((grant) => {
      const summary = summarizeGrant(grant, nowMs);
      const isSelected = grant.id === snapshot.selectedGrantId;
      const li = document.createElement("li");
      li.className = isSelected ? "pass-row is-selected" : "pass-row";

      const main = document.createElement("div");
      main.className = "pass-main";

      const titleLine = document.createElement("div");
      titleLine.className = "pass-title-line";
      const chip = document.createElement("span");
      chip.className =
        summary.statusTier === "err"
          ? "status-chip is-err"
          : summary.statusTier === "warn"
            ? "status-chip is-warn"
            : "status-chip is-ok";
      chip.textContent = summary.statusLabel;

      const labelEl = document.createElement("span");
      labelEl.className = "pass-label";
      labelEl.textContent = grant.label || grant.id;

      const expiryEl = document.createElement("span");
      expiryEl.className = summary.statusTier === "err" ? "muted is-err" : "muted";
      expiryEl.textContent = summary.expiryLabel;
      titleLine.append(chip, labelEl, expiryEl);

      const metaLine = document.createElement("div");
      metaLine.className = "pass-meta-line";
      for (const badgeText of summary.badges) {
        const badge = document.createElement("span");
        badge.className = "badge";
        badge.textContent = badgeText;
        metaLine.append(badge);
      }

      main.append(titleLine, metaLine);

      const actions = document.createElement("div");
      actions.className = "pass-actions";

      const inspectBtn = document.createElement("button");
      inspectBtn.type = "button";
      inspectBtn.className = "btn btn-secondary btn-xs";
      inspectBtn.textContent = isSelected ? "Inspecting" : "Inspect";
      inspectBtn.disabled = isSelected;
      inspectBtn.addEventListener("click", () => {
        store.dispatch({ type: "PASS_SELECTED", grantId: grant.id });
      });

      const passFeedUrl = buildFeedUrl(snapshot.origin, grant.feedToken);
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "btn btn-secondary btn-xs";
      copyBtn.textContent = "Copy Feed";
      copyBtn.disabled = !passFeedUrl;
      copyBtn.addEventListener("click", () => {
        if (passFeedUrl) void copyText(passFeedUrl, "Copied pass feed URL");
      });

      const qrBtn = document.createElement("button");
      qrBtn.type = "button";
      qrBtn.className = "btn btn-secondary btn-xs";
      qrBtn.textContent = "QR";
      qrBtn.disabled = !passFeedUrl;
      qrBtn.addEventListener("click", () => {
        if (passFeedUrl) {
          store.dispatch({
            type: "QR_SELECTED",
            target: { label: `${grant.label || grant.id} Feed QR`, uri: passFeedUrl }
          });
        }
      });

      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "btn btn-secondary btn-xs";
      toggleBtn.textContent = grant.enabled ? "Disable" : "Enable";
      toggleBtn.disabled = grants.saving;
      toggleBtn.addEventListener("click", () => {
        void submitGrantMutation(
          { action: "upsert", grant: { id: grant.id, enabled: !grant.enabled } },
          grant.enabled ? "Pass disabled" : "Pass enabled",
          false
        );
      });

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn-secondary btn-xs";
      editBtn.textContent = "Edit";
      editBtn.disabled = grants.saving;
      editBtn.addEventListener("click", () => {
        store.dispatch({ type: "PASS_MODAL_OPENED", grant });
      });

      actions.append(inspectBtn, copyBtn, qrBtn, toggleBtn, editBtn);
      li.append(main, actions);
      return li;
    })
  );
}

function renderPassModal(snapshot) {
  const modal = snapshot.passModal;
  setVisible(dom.passModal, Boolean(modal));
  if (!modal) return;

  const isEdit = modal.mode === "edit";
  dom.passModalTitle.textContent = isEdit ? "Edit Access Pass" : "Issue Access Pass";
  const keepOpt = dom.passDuration.querySelector('option[value="keep"]');
  if (keepOpt) {
    keepOpt.hidden = !isEdit;
    keepOpt.disabled = !isEdit;
  }

  syncInput(dom.passLabel, modal.label);
  if (dom.passDuration.value !== modal.durationPreset) {
    dom.passDuration.value = modal.durationPreset;
  }
  setVisible(dom.passCustomDaysField, modal.durationPreset === "custom");
  syncInput(dom.passCustomDays, modal.customDays);

  dom.passProtoA.checked = modal.useProtocolA;
  dom.passProtoB.checked = modal.useProtocolB;
  if (dom.passTransport.value !== modal.transportMode) {
    dom.passTransport.value = modal.transportMode;
  }
  syncInput(dom.passMaxConc, modal.maxConcurrent);
  dom.passAllowRelay.checked = modal.allowRelay;
  dom.passEnabled.checked = modal.enabled;

  setVisible(dom.passModalError, Boolean(modal.error));
  dom.passModalError.textContent = modal.error || "";
  setVisible(dom.passDeleteBtn, isEdit);
  dom.passDeleteBtn.disabled = snapshot.grants.saving;
  dom.passSaveBtn.disabled = snapshot.grants.saving;
  dom.passSaveBtn.textContent = snapshot.grants.saving
    ? "Saving…"
    : isEdit
      ? "Save Pass"
      : "Issue Pass";
}

function render(snapshot) {
  setVisible(dom.checkingView, snapshot.auth === "checking");
  setVisible(dom.standaloneView, snapshot.auth === "standalone");
  setVisible(dom.loginView, snapshot.auth === "unauthenticated");
  setVisible(dom.dashboardView, snapshot.auth === "authenticated");

  dom.toast.textContent = snapshot.toast ? snapshot.toast.message : "";
  dom.toast.classList.toggle("show", Boolean(snapshot.toast));

  if (snapshot.auth === "unauthenticated") {
    setVisible(dom.loginError, Boolean(snapshot.loginError));
    dom.loginError.textContent = snapshot.loginError || "";
    dom.loginBtn.disabled = snapshot.loginPending;
    dom.loginBtn.textContent = snapshot.loginPending ? "Signing in…" : "Sign In";
    return;
  }

  if (snapshot.auth !== "authenticated") return;

  renderUsage(snapshot);
  renderRuntime(snapshot);
  renderDiag(snapshot.diag);
  renderForm(snapshot);
  renderDistribution(snapshot);
  renderPasses(snapshot);
  renderPassModal(snapshot);
  renderQrModal(snapshot.qrTarget);
  setVisible(dom.endpointsModal, snapshot.endpointsModalOpen);
}

async function fetchGrants() {
  store.dispatch({ type: "GRANTS_LOAD_STARTED" });
  const res = await requestJson("/grants");
  if (!res.ok) {
    store.dispatch({
      type: "GRANTS_LOAD_FAILED",
      error: res.networkError ? "Network error loading passes" : `Failed to load passes (HTTP ${res.status})`
    });
    return;
  }
  store.dispatch({ type: "GRANTS_LOADED", grants: res.data.grants });
}

async function submitGrantMutation(body, successMsg, closeModal) {
  store.dispatch({ type: "GRANT_MUTATION_STARTED" });
  const res = await requestJson("/grants", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    store.dispatch({
      type: "GRANT_MUTATION_FAILED",
      error: res.networkError
        ? "Network error updating pass"
        : `Pass update failed: ${res.data?.error || `HTTP ${res.status}`}`
    });
    return;
  }
  store.dispatch({
    type: "GRANT_MUTATION_SUCCEEDED",
    grants: res.data.grants,
    selectId: res.data.grant?.id,
    closeModal
  });
  notify(successMsg);
}

async function fetchUsage(refresh = false) {
  store.dispatch({ type: "USAGE_STARTED" });
  const res = await requestJson(refresh ? "/usage?refresh=1" : "/usage");
  if (!res.ok) {
    store.dispatch({
      type: "USAGE_FAILED",
      error: res.networkError
        ? "Network error loading usage"
        : `Usage unavailable (${res.data?.detail || `HTTP ${res.status}`})`
    });
    return;
  }
  store.dispatch({
    type: "USAGE_SUCCEEDED",
    data: res.data,
    nowMs: Date.now()
  });
}

async function fetchConfig() {
  const res = await requestJson("/config");
  if (!res.ok) {
    store.dispatch({
      type: "CONFIG_LOAD_FAILED",
      error: res.networkError ? "Network error loading configuration" : `Failed to load config (HTTP ${res.status})`
    });
    return;
  }
  store.dispatch({
    type: "CONFIG_LOADED",
    server: res.data.server,
    config: res.data.config
  });
  if (res.data.server?.hasUsage) {
    void fetchUsage(false);
  }
  if (res.data.server?.hasKv !== false) {
    void fetchGrants();
  }
}

async function bootstrap() {
  store.subscribe(render);
  render(store.getSnapshot());
  if (isStandalonePages) return;

  const res = await requestJson("/status");
  const authenticated = Boolean(res.status === 200 && res.data?.authenticated);
  if (authenticated) {
    await fetchConfig();
  }
  store.dispatch({ type: "AUTH_STATUS_LOADED", authenticated });
}

dom.loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  store.dispatch({ type: "LOGIN_STARTED" });
  const res = await requestJson("/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: dom.loginPassword.value })
  });
  if (res.ok) {
    dom.loginPassword.value = "";
    await fetchConfig();
    store.dispatch({ type: "LOGIN_SUCCEEDED" });
    notify("Signed in");
  } else if (res.networkError) {
    store.dispatch({ type: "LOGIN_FAILED", error: "Connection failed" });
  } else if (res.status === 429) {
    store.dispatch({ type: "LOGIN_FAILED", error: `Too many attempts. Retry in ${res.data?.retryAfterSec || 60}s.` });
  } else {
    store.dispatch({ type: "LOGIN_FAILED", error: "Invalid admin token" });
  }
});

dom.logoutBtn.addEventListener("click", async () => {
  if (inputTimer !== null) {
    clearTimeout(inputTimer);
    inputTimer = null;
  }
  await requestJson("/logout", { method: "POST" });
  store.dispatch({ type: "LOGOUT_SUCCEEDED" });
  notify("Signed out");
});

dom.diagBtn.addEventListener("click", async () => {
  store.dispatch({ type: "DIAG_STARTED" });
  const res = await requestJson("/diag", { method: "POST" });
  if (!res.ok) {
    store.dispatch({
      type: "DIAG_FAILED",
      error: res.networkError ? "Network error running diagnostics" : `Diagnostics failed (HTTP ${res.status})`
    });
    return;
  }
  store.dispatch({ type: "DIAG_SUCCEEDED", result: res.data });
});

dom.usageRefreshBtn.addEventListener("click", () => {
  void fetchUsage(true);
});

for (const [, el] of TEXT_FIELDS) {
  el.addEventListener("input", scheduleTextInputFlush);
  el.addEventListener("blur", flushPendingTextInputs);
}

dom.cfgPreferred.addEventListener("paste", (e) => {
  const file = e.clipboardData?.files?.[0];
  if (file) {
    e.preventDefault();
    void importPreferredFile(file);
    return;
  }
  const pasted = e.clipboardData?.getData("text/plain") || "";
  if (!pasted) return;
  const imported = importPreferredText(pasted);
  if (!imported.isCsv || imported.entries.length === 0) return;

  e.preventDefault();
  const el = dom.cfgPreferred;
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? el.value.length;
  const before = el.value.slice(0, start);
  const after = el.value.slice(end);
  const prefix = before && !before.endsWith("\n") ? "\n" : "";
  const suffix = after && !after.startsWith("\n") ? "\n" : "";
  applyPreferredText(`${before}${prefix}${imported.text}${suffix}${after}`);
  notify(`Imported ${imported.entries.length} ${imported.entries.length === 1 ? "endpoint" : "endpoints"}`);
});

dom.cfgPreferred.addEventListener("dragenter", (e) => {
  if (!e.dataTransfer?.types?.includes("Files")) return;
  e.preventDefault();
  dom.cfgPreferred.classList.add("is-dragover");
});

dom.cfgPreferred.addEventListener("dragover", (e) => {
  if (!e.dataTransfer?.types?.includes("Files")) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "copy";
  dom.cfgPreferred.classList.add("is-dragover");
});

dom.cfgPreferred.addEventListener("dragleave", () => {
  dom.cfgPreferred.classList.remove("is-dragover");
});

dom.cfgPreferred.addEventListener("drop", (e) => {
  dom.cfgPreferred.classList.remove("is-dragover");
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  e.preventDefault();
  void importPreferredFile(file);
});

dom.epImportFile.addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (file) {
    void importPreferredFile(file, dom.epModeAppend.checked ? "append" : "replace", true);
  }
});

dom.epGenerateBtn.addEventListener("click", () => {
  flushPendingTextInputs();
  const snap = store.getSnapshot();
  const generated = generateSampleEndpoints({
    useIpv4: snap.form.useIpv4,
    useIpv6: snap.form.useIpv6,
    useDomain: snap.form.useDomain,
    fallbackHost: snap.server.host
  });
  if (generated.entries.length === 0) {
    notify("Select at least one address type");
    return;
  }
  applyPreferredImport(
    generated.text,
    generated.entries.length,
    "Generated",
    dom.epModeAppend.checked ? "append" : "replace",
    true
  );
});

for (const [field, el] of TOGGLE_FIELDS) {
  el.addEventListener("change", (e) => {
    flushPendingTextInputs();
    store.dispatch({ type: "FORM_FIELD_CHANGED", field, value: e.target.checked });
  });
}

for (const [field, el] of FILTER_FIELDS) {
  el.addEventListener("change", (e) => {
    store.dispatch({ type: "FILTER_CHANGED", field, value: e.target.value });
  });
}

dom.inspectorPassSelect.addEventListener("change", (e) => {
  store.dispatch({ type: "PASS_SELECTED", grantId: e.target.value });
});

dom.distributionForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  flushPendingTextInputs();
  const snap = store.getSnapshot();
  if (!snap.canSave) return;

  store.dispatch({ type: "SAVE_STARTED" });
  const res = await requestJson("/save", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      config: buildSaveConfig(snap.form),
      templates: { default: snap.compiledTemplate }
    })
  });
  if (res.ok) {
    store.dispatch({ type: "SAVE_SUCCEEDED", timestamp: res.data.timestamp });
    notify("Saved");
  } else {
    store.dispatch({
      type: "SAVE_FAILED",
      error: res.networkError
        ? "Network error saving configuration"
        : `Save failed: ${res.data?.error || `HTTP ${res.status}`}`
    });
  }
});

dom.copyFeedBtn.addEventListener("click", () => {
  const { feedUrl } = store.getSnapshot();
  if (feedUrl) copyText(feedUrl, "Copied subscription URL");
});

dom.qrFeedBtn.addEventListener("click", () => {
  const { feedUrl } = store.getSnapshot();
  if (feedUrl) {
    store.dispatch({ type: "QR_SELECTED", target: { label: "Subscription QR", uri: feedUrl } });
  }
});

dom.copyVisibleBtn.addEventListener("click", () => {
  flushPendingTextInputs();
  const { visibleNodes, visiblePlainText } = store.getSnapshot();
  if (visibleNodes.length > 0) {
    copyText(
      visiblePlainText,
      `Copied ${visibleNodes.length} ${visibleNodes.length === 1 ? "link" : "links"}`
    );
  }
});

dom.qrCloseBtn.addEventListener("click", () => {
  store.dispatch({ type: "QR_SELECTED", target: null });
});
dom.qrModal.addEventListener("click", (e) => {
  if (e.target === dom.qrModal) {
    store.dispatch({ type: "QR_SELECTED", target: null });
  }
});
dom.endpointsToolBtn.addEventListener("click", () => {
  flushPendingTextInputs();
  store.dispatch({ type: "ENDPOINTS_MODAL_OPENED" });
});
dom.endpointsCloseBtn.addEventListener("click", () => {
  store.dispatch({ type: "ENDPOINTS_MODAL_CLOSED" });
});
dom.endpointsModal.addEventListener("click", (e) => {
  if (e.target === dom.endpointsModal) {
    store.dispatch({ type: "ENDPOINTS_MODAL_CLOSED" });
  }
});
dom.endpointsModal.addEventListener("dragover", (e) => {
  if (!e.dataTransfer?.types?.includes("Files")) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "copy";
});
dom.endpointsModal.addEventListener("drop", (e) => {
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  e.preventDefault();
  void importPreferredFile(file, dom.epModeAppend.checked ? "append" : "replace", true);
});
dom.issuePassBtn.addEventListener("click", () => {
  store.dispatch({ type: "PASS_MODAL_OPENED", grant: null });
});
dom.passCloseBtn.addEventListener("click", () => {
  store.dispatch({ type: "PASS_MODAL_CLOSED" });
});
dom.passModal.addEventListener("click", (e) => {
  if (e.target === dom.passModal) {
    store.dispatch({ type: "PASS_MODAL_CLOSED" });
  }
});
for (const [field, el, prop] of [
  ["label", dom.passLabel, "value"],
  ["durationPreset", dom.passDuration, "value"],
  ["customDays", dom.passCustomDays, "value"],
  ["useProtocolA", dom.passProtoA, "checked"],
  ["useProtocolB", dom.passProtoB, "checked"],
  ["transportMode", dom.passTransport, "value"],
  ["maxConcurrent", dom.passMaxConc, "value"],
  ["allowRelay", dom.passAllowRelay, "checked"],
  ["enabled", dom.passEnabled, "checked"]
]) {
  const ev = prop === "value" && (el.tagName === "INPUT") ? "input" : "change";
  el.addEventListener(ev, (e) => {
    store.dispatch({ type: "PASS_MODAL_FIELD_CHANGED", field, value: e.target[prop] });
  });
}
dom.passForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const snap = store.getSnapshot();
  if (!snap.passModal || snap.grants.saving) return;
  const built = buildGrantUpsertPayload(snap.passModal);
  if (!built.ok) {
    store.dispatch({ type: "GRANT_MUTATION_FAILED", error: built.error });
    return;
  }
  const msg = snap.passModal.mode === "edit" ? "Pass updated" : "Pass issued";
  void submitGrantMutation(built.body, msg, true);
});
dom.passDeleteBtn.addEventListener("click", () => {
  const snap = store.getSnapshot();
  const id = snap.passModal?.grantId;
  if (!id || snap.grants.saving) return;
  void submitGrantMutation({ action: "delete", id }, "Pass deleted", true);
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  const snap = store.getSnapshot();
  if (snap.qrTarget) store.dispatch({ type: "QR_SELECTED", target: null });
  if (snap.endpointsModalOpen) store.dispatch({ type: "ENDPOINTS_MODAL_CLOSED" });
  if (snap.passModal) store.dispatch({ type: "PASS_MODAL_CLOSED" });
});

bootstrap();
