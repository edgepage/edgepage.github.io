import { generateSampleEndpoints, importPreferredText, mergePreferredTexts } from "../core/address.js";
import { buildFeedUrl } from "../core/compiler.js";
import { renderQrData } from "../core/qr.js";
import {
  buildGrantUpsertPayload,
  buildRelayDeleteList,
  buildRelayMoveList,
  buildRelaySavePayload,
  buildRelayUpsertList,
  buildSaveConfig,
  compileGrantDirectLinks,
  createInitialState,
  createStore,
  isValidRemoteSourceUrl,
  summarizeGrant,
  MAX_RELAYS
} from "../core/state.js";

const MAX_IMPORT_FILE_BYTES = 1024 * 1024;

const normalizedPath = `/${window.location.pathname.replace(/^\/+|\/+$/g, "")}`;
const apiBase =
  /^\/(?!\/)/.test(normalizedPath) && normalizedPath.endsWith("/admin")
    ? `${normalizedPath}/api`
    : "/admin/api";
const hostLower = window.location.hostname.toLowerCase();
const isStandalonePages = hostLower === "github.io" || hostLower.endsWith(".github.io");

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
  diagPanel: document.getElementById("diag-panel"),
  diagSummary: document.getElementById("diag-summary"),
  diagError: document.getElementById("diag-error"),
  diagList: document.getElementById("diag-list"),
  distributionForm: document.getElementById("distribution-form"),
  poolSourcesMeta: document.getElementById("pool-sources-meta"),
  syncAllSourcesBtn: document.getElementById("sync-all-sources-btn"),
  addSourceBtn: document.getElementById("add-source-btn"),
  sourcesList: document.getElementById("sources-list"),
  preferredErrors: document.getElementById("preferred-errors"),
  payloadError: document.getElementById("payload-error"),
  saveError: document.getElementById("save-error"),
  saveBtn: document.getElementById("save-btn"),
  previewPassSelect: document.getElementById("preview-pass-select"),
  filterProtocol: document.getElementById("filter-protocol"),
  filterTransport: document.getElementById("filter-transport"),
  poolPreviewBadge: document.getElementById("pool-preview-badge"),
  previewPassWarning: document.getElementById("preview-pass-warning"),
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
  sourceModal: document.getElementById("source-modal"),
  sourceModalTitle: document.getElementById("source-modal-title"),
  sourceCloseBtn: document.getElementById("source-close-btn"),
  sourceForm: document.getElementById("source-form"),
  sourceModalError: document.getElementById("source-modal-error"),
  sourceName: document.getElementById("source-name"),
  sourceKind: document.getElementById("source-kind"),
  sourcePrefix: document.getElementById("source-prefix"),
  sourceUrlField: document.getElementById("source-url-field"),
  sourceUrl: document.getElementById("source-url"),
  sourceFetchBtn: document.getElementById("source-fetch-btn"),
  sourceAppendMode: document.getElementById("source-append-mode"),
  sourceRawText: document.getElementById("source-raw-text"),
  sourceImportFile: document.getElementById("source-import-file"),
  sourceGenerateBtn: document.getElementById("source-generate-btn"),
  sourceEnabled: document.getElementById("source-enabled"),
  sourceDeleteBtn: document.getElementById("source-delete-btn"),
  sourceSaveBtn: document.getElementById("source-save-btn"),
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
  passValidityRow: document.getElementById("pass-validity-row"),
  passDuration: document.getElementById("pass-duration"),
  passCustomDaysField: document.getElementById("pass-custom-days-field"),
  passCustomDays: document.getElementById("pass-custom-days"),
  passProtoA: document.getElementById("pass-proto-a"),
  passProtoB: document.getElementById("pass-proto-b"),
  passAddrIpv4: document.getElementById("pass-addr-ipv4"),
  passAddrIpv6: document.getElementById("pass-addr-ipv6"),
  passAddrDomain: document.getElementById("pass-addr-domain"),
  passAllSources: document.getElementById("pass-all-sources"),
  passSourcesList: document.getElementById("pass-sources-list"),
  passSourcesHint: document.getElementById("pass-sources-hint"),
  passTransport: document.getElementById("pass-transport"),
  passConcRow: document.getElementById("pass-conc-row"),
  passPostConcField: document.getElementById("pass-post-conc-field"),
  passMaxPostConc: document.getElementById("pass-max-post-conc"),
  passWsConcField: document.getElementById("pass-ws-conc-field"),
  passMaxWsConc: document.getElementById("pass-max-ws-conc"),
  passAllowRelay: document.getElementById("pass-allow-relay"),
  passEnabled: document.getElementById("pass-enabled"),
  passCopyLinksBtn: document.getElementById("pass-copy-links-btn"),
  passRotateBtn: document.getElementById("pass-rotate-btn"),
  passDeleteBtn: document.getElementById("pass-delete-btn"),
  passSaveBtn: document.getElementById("pass-save-btn"),
  relaysPanel: document.getElementById("relays-panel"),
  relaysCount: document.getElementById("relays-count"),
  addRelayBtn: document.getElementById("add-relay-btn"),
  relaysError: document.getElementById("relays-error"),
  relaysNoKv: document.getElementById("relays-no-kv"),
  relaysList: document.getElementById("relays-list"),
  relayModal: document.getElementById("relay-modal"),
  relayModalTitle: document.getElementById("relay-modal-title"),
  relayCloseBtn: document.getElementById("relay-close-btn"),
  relayForm: document.getElementById("relay-form"),
  relayModalError: document.getElementById("relay-modal-error"),
  relayKind: document.getElementById("relay-kind"),
  relayPort: document.getElementById("relay-port"),
  relayHostname: document.getElementById("relay-hostname"),
  relayAuthFields: document.getElementById("relay-auth-fields"),
  relayUser: document.getElementById("relay-user"),
  relayPass: document.getElementById("relay-pass"),
  relayDeleteBtn: document.getElementById("relay-delete-btn"),
  relaySaveBtn: document.getElementById("relay-save-btn"),
  toast: document.getElementById("toast")
};

const FILTER_FIELDS = [
  ["protocol", dom.filterProtocol],
  ["transport", dom.filterTransport]
];

let authEpoch = 0;
let toastSeq = 0;
let toastTimer = null;
let lastRenderedDiag = null;
let lastRenderedUsageKey = null;
let lastRenderedSourcesTuple = null;
let lastRenderedGrantsKey = null;
let lastRenderedGrantsSources = null;
let lastRenderedHasKv = null;
let lastRenderedPassSourcesSig = null;
let lastRenderedPreviewGrants = null;
let lastRenderedRawText = null;
let lastRenderedQrUri = null;
let lastRenderedRelaysKey = null;
let lastRenderedRelaysHasKv = null;
let lastRenderedRelaysBusy = null;

function resetRenderCaches() {
  lastRenderedDiag = null;
  lastRenderedUsageKey = null;
  lastRenderedSourcesTuple = null;
  lastRenderedGrantsKey = null;
  lastRenderedGrantsSources = null;
  lastRenderedHasKv = null;
  lastRenderedPassSourcesSig = null;
  lastRenderedPreviewGrants = null;
  lastRenderedRawText = null;
  lastRenderedQrUri = null;
  lastRenderedRelaysKey = null;
  lastRenderedRelaysHasKv = null;
  lastRenderedRelaysBusy = null;
}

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
    const targetUrl = new URL(`${apiBase}${path}`, window.location.origin);
    if (targetUrl.origin !== window.location.origin) {
      return { ok: false, status: 0, data: null, networkError: true };
    }
    const headers = { ...(init?.headers || {}), "x-edgepage-req": "1" };
    const res = await fetch(`${targetUrl.pathname}${targetUrl.search}`, { ...init, headers });
    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    if ((res.status === 401 || res.status === 403) && path !== "/login" && path !== "/status") {
      authEpoch++;
      store.dispatch({ type: "SESSION_EXPIRED", error: "Session expired. Please sign in again." });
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

function formatFetchError(res) {
  if (res.networkError) return "Network error fetching source";
  const code = res.data?.error;
  if (code === "invalid_source_url") return "Enter a valid http/https URL";
  if (code === "blocked_source_host") return "Blocked private or internal host";
  if (code === "source_too_large") return "Remote source exceeds 256 KiB limit";
  if (code === "too_many_redirects") return "Too many redirects from remote URL";
  if (code === "fetch_timeout") return "Remote source request timed out";
  if (code === "fetch_failed") return `Remote server returned HTTP ${res.status || "error"}`;
  return code || `Fetch failed (HTTP ${res.status})`;
}

async function fetchNormalizedRemoteSource(rawUrl) {
  const url = String(rawUrl || "").trim();
  if (!isValidRemoteSourceUrl(url)) {
    return { ok: false, error: "Enter a valid http/https URL" };
  }
  const res = await requestJson("/fetch-source", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url })
  });
  if (!res.ok || typeof res.data?.text !== "string") {
    return { ok: false, error: formatFetchError(res) };
  }
  if (res.data.text.includes("\0")) {
    return { ok: false, error: "Remote source contains invalid binary data" };
  }
  const imported = importPreferredText(res.data.text);
  if (imported.entries.length === 0) {
    return { ok: false, error: "No valid endpoints found at remote URL" };
  }
  return {
    ok: true,
    url: res.data.url || url,
    rawText: imported.text,
    count: imported.entries.length
  };
}

async function fetchIntoSourceModal() {
  const modal = store.getSnapshot().sourceModal;
  if (!modal || modal.fetching) return;
  const reqEpoch = authEpoch;
  const modalMode = modal.mode;
  const modalId = modal.id;
  const rawUrl = dom.sourceUrl.value.trim();
  store.dispatch({ type: "SOURCE_MODAL_FIELD_CHANGED", field: "url", value: dom.sourceUrl.value });
  if (!isValidRemoteSourceUrl(rawUrl)) {
    store.dispatch({ type: "SOURCE_MODAL_FETCH_FAILED", error: "Enter a valid http/https remote URL." });
    return;
  }
  store.dispatch({ type: "SOURCE_MODAL_FETCH_STARTED" });
  const result = await fetchNormalizedRemoteSource(rawUrl);
  if (reqEpoch !== authEpoch) return;
  const latest = store.getSnapshot().sourceModal;
  if (!latest || latest.mode !== modalMode || latest.id !== modalId) return;
  if (!result.ok) {
    store.dispatch({ type: "SOURCE_MODAL_FETCH_FAILED", error: result.error });
    return;
  }
  const mode = dom.sourceAppendMode.checked ? "append" : "replace";
  const merged = mergePreferredTexts(latest.rawText, result.rawText, mode);
  store.dispatch({
    type: "SOURCE_MODAL_FETCH_SUCCEEDED",
    text: merged.text,
    url: result.url,
    nowMs: Date.now()
  });
  const suffix = mode === "append" ? ` (+${merged.addedCount} new)` : "";
  notify(`Fetched ${result.count} ${result.count === 1 ? "endpoint" : "endpoints"}${suffix}`);
}

async function syncSource(source, silent = false) {
  const reqEpoch = authEpoch;
  store.dispatch({ type: "SOURCE_SYNC_STARTED", sourceId: source.id });
  const result = await fetchNormalizedRemoteSource(source.url);
  if (reqEpoch !== authEpoch) return false;
  if (!result.ok) {
    store.dispatch({ type: "SOURCE_SYNC_FAILED", sourceId: source.id, error: result.error });
    if (!silent) notify(`${source.name}: ${result.error}`);
    return false;
  }
  store.dispatch({
    type: "SOURCE_SYNC_SUCCEEDED",
    sourceId: source.id,
    rawText: result.rawText,
    url: result.url,
    nowMs: Date.now()
  });
  if (!silent) notify(`Synced ${result.count} ${result.count === 1 ? "endpoint" : "endpoints"} for ${source.name}`);
  return true;
}

async function syncAllRemoteSources() {
  const reqEpoch = authEpoch;
  const snap = store.getSnapshot();
  const remoteSources = snap.form.sources.filter(
    (s) => s.kind === "remote" && s.url && !snap.syncingSourceIds[s.id]
  );
  if (remoteSources.length === 0) return;
  const results = await Promise.all(remoteSources.map((s) => syncSource(s, true)));
  if (reqEpoch !== authEpoch) return;
  const okCount = results.filter(Boolean).length;
  notify(
    okCount === remoteSources.length
      ? `Synced ${okCount} remote ${okCount === 1 ? "source" : "sources"}`
      : `Synced ${okCount}/${remoteSources.length} remote sources`
  );
}

function applySourceRawText(nextText) {
  if (dom.sourceRawText.value !== nextText) {
    dom.sourceRawText.value = nextText;
  }
  store.dispatch({ type: "SOURCE_MODAL_FIELD_CHANGED", field: "rawText", value: nextText });
}

function applySourceImport(incomingText, count, verb, mode = "replace") {
  const modal = store.getSnapshot().sourceModal;
  if (!modal) return;
  const merged = mergePreferredTexts(modal.rawText, incomingText, mode);
  if (mode === "append" && merged.addedCount === 0) {
    notify("All endpoints already present");
    return;
  }
  applySourceRawText(merged.text);
  const appliedCount = mode === "append" ? merged.addedCount : count;
  const label = appliedCount === 1 ? "endpoint" : "endpoints";
  notify(`${mode === "append" ? "Appended" : verb} ${appliedCount} ${label}`);
}

async function importSourceFile(file, mode = "replace") {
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
  applySourceImport(imported.text, imported.entries.length, "Imported", mode);
}

function renderShellStatus(snapshot) {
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
  if (snapshot.configLoaded && !snapshot.hasAnyProtocol && !snapshot.server.hasKv) {
    alerts.push("Missing server credentials: configure UUID or TOKEN, or bind KV for Access Passes.");
  }
  const alertMsg = alerts.join(" ");
  setVisible(dom.serverAlert, Boolean(alertMsg));
  dom.serverAlert.textContent = alertMsg;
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

function formatSourceHost(rawUrl) {
  try {
    return new URL(rawUrl).host;
  } catch {
    return "";
  }
}

function renderSourcesList(snapshot) {
  const sources = snapshot.form.sources;
  const activeCount = snapshot.mergedPool.entries.length;
  dom.poolSourcesMeta.textContent = `${sources.length} ${sources.length === 1 ? "source" : "sources"} · ${activeCount} active`;

  const hasRemote = sources.some((s) => s.kind === "remote" && s.url);
  setVisible(dom.syncAllSourcesBtn, hasRemote);
  const anySyncing = sources.some((s) => Boolean(snapshot.syncingSourceIds[s.id]));
  dom.syncAllSourcesBtn.disabled = anySyncing;
  dom.syncAllSourcesBtn.textContent = anySyncing ? "Syncing…" : "Sync All";

  const prev = lastRenderedSourcesTuple;
  if (
    prev &&
    prev[0] === sources &&
    prev[1] === snapshot.mergedPool.statsById &&
    prev[2] === snapshot.syncingSourceIds &&
    prev[3] === snapshot.sourceSyncErrors
  ) {
    return;
  }
  lastRenderedSourcesTuple = [
    sources,
    snapshot.mergedPool.statsById,
    snapshot.syncingSourceIds,
    snapshot.sourceSyncErrors
  ];

  if (sources.length === 0) {
    const empty = document.createElement("li");
    empty.className = "kv-row muted";
    empty.textContent = "No endpoint sources configured (using Worker host)";
    dom.sourcesList.replaceChildren(empty);
    return;
  }

  dom.sourcesList.replaceChildren(
    ...sources.map((source, idx) => {
      const stats = snapshot.mergedPool.statsById[source.id] || {
        validCount: 0,
        activeCount: 0,
        duplicateCount: 0,
        errors: []
      };
      const isSyncing = Boolean(snapshot.syncingSourceIds[source.id]);
      const syncErr = snapshot.sourceSyncErrors[source.id];

      const li = document.createElement("li");
      li.className = "pass-row";

      const main = document.createElement("div");
      main.className = "pass-main";

      const titleLine = document.createElement("div");
      titleLine.className = "pass-title-line";
      const chip = document.createElement("span");
      chip.className = source.enabled ? "status-chip is-ok" : "status-chip";
      chip.textContent = source.enabled ? "On" : "Off";

      const nameEl = document.createElement("span");
      nameEl.className = "pass-label";
      nameEl.textContent = source.name || source.id;

      const kindEl = document.createElement("span");
      kindEl.className = "muted";
      const hostHint = source.kind === "remote" ? formatSourceHost(source.url) : "";
      kindEl.textContent = source.kind === "remote" ? (hostHint ? `Remote · ${hostHint}` : "Remote") : "Local";

      titleLine.append(chip, nameEl, kindEl);

      const metaLine = document.createElement("div");
      metaLine.className = "pass-meta-line";
      if (source.prefix) {
        const prefixBadge = document.createElement("span");
        prefixBadge.className = "badge";
        prefixBadge.textContent = `Prefix: ${source.prefix}`;
        metaLine.append(prefixBadge);
      }
      const countBadge = document.createElement("span");
      countBadge.className = "badge";
      if (!source.enabled) {
        countBadge.textContent = `${stats.validCount} paused`;
      } else if (stats.duplicateCount > 0) {
        countBadge.textContent = `${stats.activeCount} active · ${stats.duplicateCount} dup`;
      } else {
        countBadge.textContent = `${stats.activeCount} ${stats.activeCount === 1 ? "endpoint" : "endpoints"}`;
      }
      metaLine.append(countBadge);

      if (stats.errors.length > 0) {
        const errBadge = document.createElement("span");
        errBadge.className = "badge badge-warn";
        errBadge.textContent = `${stats.errors.length} ${stats.errors.length === 1 ? "error" : "errors"}`;
        metaLine.append(errBadge);
      }
      if (syncErr) {
        const syncBadge = document.createElement("span");
        syncBadge.className = "badge badge-warn";
        syncBadge.textContent = syncErr;
        metaLine.append(syncBadge);
      } else if (source.kind === "remote" && source.updatedAt) {
        const timeEl = document.createElement("span");
        timeEl.className = "muted";
        timeEl.textContent = `Synced ${new Date(source.updatedAt).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit"
        })}`;
        metaLine.append(timeEl);
      }

      main.append(titleLine, metaLine);

      const actions = document.createElement("div");
      actions.className = "pass-actions";

      const upBtn = document.createElement("button");
      upBtn.type = "button";
      upBtn.className = "btn btn-secondary btn-xs";
      upBtn.textContent = "↑";
      upBtn.title = "Move up (higher dedup priority)";
      upBtn.disabled = idx === 0;
      upBtn.addEventListener("click", () => {
        store.dispatch({ type: "SOURCE_MOVED", sourceId: source.id, delta: -1 });
      });

      const downBtn = document.createElement("button");
      downBtn.type = "button";
      downBtn.className = "btn btn-secondary btn-xs";
      downBtn.textContent = "↓";
      downBtn.title = "Move down (lower dedup priority)";
      downBtn.disabled = idx === sources.length - 1;
      downBtn.addEventListener("click", () => {
        store.dispatch({ type: "SOURCE_MOVED", sourceId: source.id, delta: 1 });
      });

      actions.append(upBtn, downBtn);

      if (source.kind === "remote") {
        const syncBtn = document.createElement("button");
        syncBtn.type = "button";
        syncBtn.className = "btn btn-secondary btn-xs";
        syncBtn.textContent = isSyncing ? "Syncing…" : "Sync";
        syncBtn.disabled = isSyncing || !source.url;
        syncBtn.addEventListener("click", () => {
          void syncSource(source);
        });
        actions.append(syncBtn);
      }

      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "btn btn-secondary btn-xs";
      toggleBtn.textContent = source.enabled ? "Disable" : "Enable";
      toggleBtn.addEventListener("click", () => {
        store.dispatch({ type: "SOURCE_TOGGLED", sourceId: source.id });
      });

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn-secondary btn-xs";
      editBtn.textContent = "Edit";
      editBtn.addEventListener("click", () => {
        store.dispatch({ type: "SOURCE_MODAL_OPENED", source });
      });

      actions.append(toggleBtn, editBtn);
      li.append(main, actions);
      return li;
    })
  );
}

function renderForm(snapshot) {
  renderSourcesList(snapshot);

  const lineErrors = snapshot.mergedPool.errors;
  setVisible(dom.preferredErrors, lineErrors.length > 0);
  if (lineErrors.length > 0) {
    const items = lineErrors.slice(0, 5).map((err) => {
      const li = document.createElement("li");
      li.textContent = `${err.sourceName || "Source"} L${err.line} (${err.raw}): ${err.reason}`;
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
  const grants = snapshot.grants.items;
  setVisible(dom.previewPassSelect, grants.length > 0);
  if (lastRenderedPreviewGrants !== grants) {
    lastRenderedPreviewGrants = grants;
    dom.previewPassSelect.replaceChildren(
      ...grants.map((g) => {
        const opt = document.createElement("option");
        opt.value = g.id;
        opt.textContent = g.enabled === false ? `${g.label || g.id} (Disabled)` : g.label || g.id;
        return opt;
      })
    );
  }
  if (snapshot.previewGrantId && dom.previewPassSelect.value !== snapshot.previewGrantId) {
    dom.previewPassSelect.value = snapshot.previewGrantId;
  }

  const pg = snapshot.previewGrant;
  dom.poolPreviewBadge.textContent = pg
    ? pg.enabled === false
      ? `${pg.label || pg.id} (Disabled)`
      : pg.label || pg.id
    : snapshot.hasAnyProtocol
      ? "Root (Env)"
      : "No Pass";

  const caps = snapshot.previewCapabilities;
  const protoMap = { A: caps.hasA, B: caps.hasB };
  for (const opt of dom.filterProtocol.options) {
    if (opt.value === "all") continue;
    const active = Boolean(protoMap[opt.value]);
    opt.disabled = !active;
    opt.hidden = !active;
  }
  const transportMap = { xhttp: caps.hasXhttp, ws: caps.hasWs };
  for (const opt of dom.filterTransport.options) {
    if (opt.value === "all") continue;
    const active = Boolean(transportMap[opt.value]);
    opt.disabled = !active;
    opt.hidden = !active;
  }
  dom.filterProtocol.value = snapshot.filters.protocol;
  dom.filterTransport.value = snapshot.filters.transport;

  const nowMs = Date.now();
  const isDisabled = Boolean(pg && pg.enabled === false);
  const isExpired = Boolean(pg && pg.expiresAt > 0 && nowMs >= pg.expiresAt);
  const previewBlocked = isDisabled || isExpired;
  setVisible(dom.previewPassWarning, previewBlocked);
  dom.previewPassWarning.textContent = isDisabled
    ? "Selected pass is disabled. Enable it or select another pass before testing."
    : isExpired
      ? "Selected pass is expired. Renew or select another pass before testing."
      : "";

  const visibleCount = snapshot.visibleNodes.length;
  const totalCount = snapshot.compiled.nodes.length;
  dom.visibleCount.textContent = String(visibleCount);
  dom.copyVisibleBtn.disabled = visibleCount === 0 || previewBlocked;
  dom.nodesMeta.textContent =
    visibleCount === totalCount
      ? `${totalCount} ${totalCount === 1 ? "link" : "links"}`
      : `${visibleCount} of ${totalCount}`;

  dom.rawNodesView.placeholder = snapshot.grants.loading
    ? "Loading passes…"
    : grants.length === 0 && !snapshot.hasAnyProtocol
      ? "No pass available"
      : "No matching links";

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
    dom.qrUriInput.value = "";
    dom.qrSvgHost.replaceChildren();
    return;
  }
  dom.qrTitle.textContent = qrTarget.label;
  dom.qrUriInput.value = nextUri;
  const qrData = renderQrData(nextUri);
  if (!qrData) {
    const msg = document.createElement("p");
    msg.className = "muted";
    msg.textContent = "URL too long for QR code";
    dom.qrSvgHost.replaceChildren(msg);
    return;
  }
  const svgNs = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNs, "svg");
  svg.setAttribute("viewBox", `0 0 ${qrData.total} ${qrData.total}`);
  svg.setAttribute("shape-rendering", "crispEdges");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "QR Code");
  const bg = document.createElementNS(svgNs, "rect");
  bg.setAttribute("width", String(qrData.total));
  bg.setAttribute("height", String(qrData.total));
  bg.setAttribute("fill", "#ffffff");
  const path = document.createElementNS(svgNs, "path");
  path.setAttribute("d", qrData.pathD);
  path.setAttribute("fill", "#000000");
  svg.append(bg, path);
  dom.qrSvgHost.replaceChildren(svg);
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
    lastRenderedGrantsSources === snapshot.form.sources
  ) {
    return;
  }
  lastRenderedGrantsKey = grants;
  lastRenderedHasKv = hasKv;
  lastRenderedGrantsSources = snapshot.form.sources;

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
      const summary = summarizeGrant(grant, nowMs, snapshot.form.sources);
      const li = document.createElement("li");
      li.className = "pass-row";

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

      actions.append(copyBtn, qrBtn, toggleBtn, editBtn);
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
  const showCustomDays = modal.durationPreset === "custom";
  dom.passValidityRow.classList.toggle("is-single", !showCustomDays);
  setVisible(dom.passCustomDaysField, showCustomDays);
  syncInput(dom.passCustomDays, modal.customDays);

  dom.passProtoA.checked = modal.useProtocolA;
  dom.passProtoB.checked = modal.useProtocolB;
  dom.passAddrIpv4.checked = modal.useIpv4;
  dom.passAddrIpv6.checked = modal.useIpv6;
  dom.passAddrDomain.checked = modal.useDomain;

  const sources = snapshot.form.sources;
  dom.passAllSources.checked = modal.allowAllSources;
  const showSourcesPicker = !modal.allowAllSources && sources.length > 0;
  setVisible(dom.passSourcesList, showSourcesPicker);
  setVisible(dom.passSourcesHint, !modal.allowAllSources && sources.length === 0);
  if (showSourcesPicker) {
    const sourcesSig = `${sources.map((s) => `${s.id}:${s.name}:${s.enabled}`).join("|")}::${modal.allowSources.join(",")}`;
    if (lastRenderedPassSourcesSig !== sourcesSig) {
      lastRenderedPassSourcesSig = sourcesSig;
      const selected = new Set(modal.allowSources);
      dom.passSourcesList.replaceChildren(
        ...sources.map((source) => {
          const label = document.createElement("label");
          label.className = "check";
          const cb = document.createElement("input");
          cb.type = "checkbox";
          cb.value = source.id;
          cb.checked = selected.has(source.id);
          label.append(cb, document.createTextNode(source.enabled ? ` ${source.name}` : ` ${source.name} (Disabled)`));
          return label;
        })
      );
    }
  } else {
    lastRenderedPassSourcesSig = null;
  }

  if (dom.passTransport.value !== modal.transportMode) {
    dom.passTransport.value = modal.transportMode;
  }
  const showPostConc = modal.transportMode !== "ws";
  const showWsConc = modal.transportMode !== "post";
  dom.passConcRow.classList.toggle("is-single", !(showPostConc && showWsConc));
  setVisible(dom.passPostConcField, showPostConc);
  setVisible(dom.passWsConcField, showWsConc);
  syncInput(dom.passMaxPostConc, modal.maxPostConcurrent);
  syncInput(dom.passMaxWsConc, modal.maxWsConcurrent);
  dom.passAllowRelay.checked = modal.allowRelay;
  dom.passEnabled.checked = modal.enabled;

  setVisible(dom.passModalError, Boolean(modal.error));
  dom.passModalError.textContent = modal.error || "";
  setVisible(dom.passCopyLinksBtn, isEdit);
  setVisible(dom.passRotateBtn, isEdit);
  setVisible(dom.passDeleteBtn, isEdit && !modal.isDefault);
  dom.passRotateBtn.disabled = snapshot.grants.saving;
  dom.passDeleteBtn.disabled = snapshot.grants.saving;
  dom.passSaveBtn.disabled = snapshot.grants.saving;
  dom.passSaveBtn.textContent = snapshot.grants.saving
    ? "Saving…"
    : isEdit
      ? "Save Pass"
      : "Issue Pass";
}

function renderSourceModal(snapshot) {
  const modal = snapshot.sourceModal;
  setVisible(dom.sourceModal, Boolean(modal));
  if (!modal) {
    dom.sourceRawText.classList.remove("is-dragover");
    return;
  }

  const isEdit = modal.mode === "edit";
  dom.sourceModalTitle.textContent = isEdit ? "Edit Endpoint Source" : "Add Endpoint Source";
  syncInput(dom.sourceName, modal.name);
  if (dom.sourceKind.value !== modal.kind) {
    dom.sourceKind.value = modal.kind;
  }
  syncInput(dom.sourcePrefix, modal.prefix);
  setVisible(dom.sourceUrlField, modal.kind === "remote");
  syncInput(dom.sourceUrl, modal.url);
  syncInput(dom.sourceRawText, modal.rawText);
  dom.sourceEnabled.checked = modal.enabled;

  dom.sourceFetchBtn.disabled = modal.fetching;
  dom.sourceFetchBtn.textContent = modal.fetching ? "Fetching…" : "Fetch";

  setVisible(dom.sourceModalError, Boolean(modal.error));
  dom.sourceModalError.textContent = modal.error || "";
  setVisible(dom.sourceDeleteBtn, isEdit);
  dom.sourceDeleteBtn.disabled = modal.fetching;
  dom.sourceSaveBtn.disabled = modal.fetching;
  dom.sourceSaveBtn.textContent = isEdit ? "Save Source" : "Add Source";
}

function renderRelays(snapshot) {
  const hasKv = snapshot.server.hasKv !== false;
  const relaysState = snapshot.relays;
  const relays = relaysState.items || [];
  const count = relays.length;
  const busy = relaysState.saving || snapshot.saving;

  setVisible(dom.relaysNoKv, snapshot.configLoaded && !hasKv);
  setVisible(dom.relaysError, Boolean(relaysState.error));
  dom.relaysError.textContent = relaysState.error || "";
  dom.relaysCount.textContent = `${count} ${count === 1 ? "relay" : "relays"}`;
  dom.addRelayBtn.disabled = !hasKv || busy || count >= MAX_RELAYS;

  if (
    lastRenderedRelaysKey === relaysState &&
    lastRenderedRelaysHasKv === hasKv &&
    lastRenderedRelaysBusy === busy
  ) {
    return;
  }
  lastRenderedRelaysKey = relaysState;
  lastRenderedRelaysHasKv = hasKv;
  lastRenderedRelaysBusy = busy;

  if (!hasKv) {
    dom.relaysList.replaceChildren();
    return;
  }

  if (count === 0) {
    const empty = document.createElement("li");
    empty.className = "kv-row muted";
    empty.textContent = "No upstream relays configured (direct mode)";
    dom.relaysList.replaceChildren(empty);
    return;
  }

  dom.relaysList.replaceChildren(
    ...relays.map((relay, idx) => {
      const li = document.createElement("li");
      li.className = "pass-row";

      const main = document.createElement("div");
      main.className = "pass-main";

      const titleLine = document.createElement("div");
      titleLine.className = "pass-title-line";

      const isProxy = relay.kind === "proxy";
      const chip = document.createElement("span");
      chip.className = "status-chip is-ok mono";
      chip.textContent = isProxy ? "PROXY" : "SOCKS5";

      const hostEl = document.createElement("span");
      hostEl.className = "pass-label mono";
      hostEl.textContent = `${relay.hostname}:${relay.port}`;

      titleLine.append(chip, hostEl);

      const metaLine = document.createElement("div");
      metaLine.className = "pass-meta-line";

      const hopBadge = document.createElement("span");
      hopBadge.className = "badge";
      hopBadge.textContent = `Hop #${idx + 1}`;
      metaLine.append(hopBadge);

      if (isProxy) {
        const pfBadge = document.createElement("span");
        pfBadge.className = "badge";
        pfBadge.textContent = "Port Forward";
        metaLine.append(pfBadge);
      } else if (relay.user || relay.hasAuth) {
        const authBadge = document.createElement("span");
        authBadge.className = "badge";
        authBadge.textContent = relay.user ? `Auth: ${relay.user}` : "Auth: Yes";
        metaLine.append(authBadge);
      } else {
        const noAuthBadge = document.createElement("span");
        noAuthBadge.className = "badge";
        noAuthBadge.textContent = "No Auth";
        metaLine.append(noAuthBadge);
      }

      main.append(titleLine, metaLine);

      const actions = document.createElement("div");
      actions.className = "pass-actions";

      const upBtn = document.createElement("button");
      upBtn.type = "button";
      upBtn.className = "btn btn-secondary btn-xs";
      upBtn.textContent = "↑";
      upBtn.title = "Move hop up";
      upBtn.disabled = busy || idx === 0;
      upBtn.addEventListener("click", () => {
        const moved = buildRelayMoveList(store.getSnapshot().relays.items, relay.id, -1);
        if (moved.ok) void submitRelayMutation(moved.relays, "Relay order updated", false);
      });

      const downBtn = document.createElement("button");
      downBtn.type = "button";
      downBtn.className = "btn btn-secondary btn-xs";
      downBtn.textContent = "↓";
      downBtn.title = "Move hop down";
      downBtn.disabled = busy || idx === count - 1;
      downBtn.addEventListener("click", () => {
        const moved = buildRelayMoveList(store.getSnapshot().relays.items, relay.id, 1);
        if (moved.ok) void submitRelayMutation(moved.relays, "Relay order updated", false);
      });

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn-secondary btn-xs";
      editBtn.textContent = "Edit";
      editBtn.disabled = busy;
      editBtn.addEventListener("click", () => {
        store.dispatch({ type: "RELAY_MODAL_OPENED", relay });
      });

      actions.append(upBtn, downBtn, editBtn);
      li.append(main, actions);
      return li;
    })
  );
}

function renderRelayModal(snapshot) {
  const modal = snapshot.relayModal;
  setVisible(dom.relayModal, Boolean(modal));
  if (!modal) return;

  const isEdit = modal.mode === "edit";
  const isProxy = modal.kind === "proxy";
  const busy = snapshot.relays.saving || snapshot.saving;
  dom.relayModalTitle.textContent = isEdit ? "Edit Upstream Relay" : "Add Upstream Relay";

  if (dom.relayKind.value !== modal.kind) {
    dom.relayKind.value = modal.kind || "socks5";
  }
  dom.relayPort.placeholder = isProxy ? "443" : "1080";
  syncInput(dom.relayHostname, modal.hostname);
  syncInput(dom.relayPort, modal.port);
  syncInput(dom.relayUser, modal.user);
  syncInput(dom.relayPass, modal.pass);

  setVisible(dom.relayAuthFields, !isProxy);

  dom.relayPass.placeholder = modal.hasAuth ? "••••••••" : "Optional";

  setVisible(dom.relayModalError, Boolean(modal.error));
  dom.relayModalError.textContent = modal.error || "";

  setVisible(dom.relayDeleteBtn, isEdit);
  dom.relayDeleteBtn.disabled = busy;
  dom.relaySaveBtn.disabled = busy;
  dom.relaySaveBtn.textContent = busy ? "Saving…" : isEdit ? "Save Relay" : "Add Relay";
}

function clearSensitiveDom() {
  resetRenderCaches();
  dom.rawNodesView.value = "";
  dom.qrUriInput.value = "";
  dom.qrSvgHost.replaceChildren();
  dom.passesList.replaceChildren();
  dom.sourcesList.replaceChildren();
  dom.relaysList.replaceChildren();
  dom.diagList.replaceChildren();
  dom.addRelayBtn.disabled = false;
  setVisible(dom.qrModal, false);
  setVisible(dom.sourceModal, false);
  setVisible(dom.passModal, false);
  setVisible(dom.relayModal, false);
}

function render(snapshot) {
  setVisible(dom.checkingView, snapshot.auth === "checking");
  setVisible(dom.standaloneView, snapshot.auth === "standalone");
  setVisible(dom.loginView, snapshot.auth === "unauthenticated");
  setVisible(dom.dashboardView, snapshot.auth === "authenticated");

  dom.toast.textContent = snapshot.toast ? snapshot.toast.message : "";
  dom.toast.classList.toggle("show", Boolean(snapshot.toast));

  if (snapshot.auth === "unauthenticated") {
    clearSensitiveDom();
    setVisible(dom.loginError, Boolean(snapshot.loginError));
    dom.loginError.textContent = snapshot.loginError || "";
    dom.loginBtn.disabled = snapshot.loginPending;
    dom.loginBtn.textContent = snapshot.loginPending ? "Signing in…" : "Sign In";
    return;
  }

  if (snapshot.auth !== "authenticated") {
    clearSensitiveDom();
    return;
  }

  renderUsage(snapshot);
  renderShellStatus(snapshot);
  renderDiag(snapshot.diag);
  renderForm(snapshot);
  renderDistribution(snapshot);
  renderPasses(snapshot);
  renderRelays(snapshot);
  renderSourceModal(snapshot);
  renderPassModal(snapshot);
  renderRelayModal(snapshot);
  renderQrModal(snapshot.qrTarget);
}

async function fetchGrants() {
  const reqEpoch = authEpoch;
  store.dispatch({ type: "GRANTS_LOAD_STARTED" });
  const res = await requestJson("/grants");
  if (reqEpoch !== authEpoch) return;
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
  const reqEpoch = authEpoch;
  store.dispatch({ type: "GRANT_MUTATION_STARTED" });
  const res = await requestJson("/grants", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  if (reqEpoch !== authEpoch) return;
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
    closeModal
  });
  notify(successMsg);
}

async function submitRelayMutation(nextRelays, successMsg, closeModal) {
  const snap = store.getSnapshot();
  if (snap.saving || snap.relays.saving || snap.server.hasKv === false) return;
  const built = buildRelaySavePayload(snap, nextRelays);
  if (!built.ok) {
    store.dispatch({ type: "RELAY_MUTATION_FAILED", error: built.error });
    return;
  }

  const reqEpoch = authEpoch;
  store.dispatch({ type: "RELAY_MUTATION_STARTED" });
  const res = await requestJson("/save", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(built.body)
  });
  if (reqEpoch !== authEpoch) return;
  if (!res.ok) {
    store.dispatch({
      type: "RELAY_MUTATION_FAILED",
      error: res.networkError
        ? "Network error saving relays"
        : `Relay update failed: ${res.data?.error || `HTTP ${res.status}`}`
    });
    return;
  }
  store.dispatch({
    type: "RELAY_MUTATION_SUCCEEDED",
    relays: built.relays,
    closeModal,
    timestamp: res.data.timestamp
  });
  notify(successMsg);
}

async function fetchUsage(refresh = false) {
  const reqEpoch = authEpoch;
  store.dispatch({ type: "USAGE_STARTED" });
  const res = await requestJson(refresh ? "/usage?refresh=1" : "/usage");
  if (reqEpoch !== authEpoch) return;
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
  const reqEpoch = authEpoch;
  const res = await requestJson("/config");
  if (reqEpoch !== authEpoch) return;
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

  const reqEpoch = authEpoch;
  const res = await requestJson("/status");
  if (reqEpoch !== authEpoch) return;
  const authenticated = Boolean(res.status === 200 && res.data?.authenticated);
  if (authenticated) {
    await fetchConfig();
    if (reqEpoch !== authEpoch) return;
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
    authEpoch++;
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
  authEpoch++;
  const res = await requestJson("/logout", { method: "POST" });
  store.dispatch({ type: "LOGOUT_SUCCEEDED" });
  notify(res.ok ? "Signed out" : "Signed out locally (server unreachable)");
});

dom.diagBtn.addEventListener("click", async () => {
  const reqEpoch = authEpoch;
  store.dispatch({ type: "DIAG_STARTED" });
  const res = await requestJson("/diag", { method: "POST" });
  if (reqEpoch !== authEpoch) return;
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

dom.syncAllSourcesBtn.addEventListener("click", () => {
  void syncAllRemoteSources();
});
dom.addSourceBtn.addEventListener("click", () => {
  store.dispatch({ type: "SOURCE_MODAL_OPENED", source: null });
});

dom.sourceCloseBtn.addEventListener("click", () => {
  store.dispatch({ type: "SOURCE_MODAL_CLOSED" });
});
dom.sourceModal.addEventListener("click", (e) => {
  if (e.target === dom.sourceModal) {
    store.dispatch({ type: "SOURCE_MODAL_CLOSED" });
  }
});
dom.sourceModal.addEventListener("dragover", (e) => {
  if (!e.dataTransfer?.types?.includes("Files")) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "copy";
});
dom.sourceModal.addEventListener("drop", (e) => {
  if (e.target === dom.sourceRawText) return;
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  e.preventDefault();
  void importSourceFile(file, dom.sourceAppendMode.checked ? "append" : "replace");
});

for (const [field, el, prop] of [
  ["name", dom.sourceName, "value"],
  ["kind", dom.sourceKind, "value"],
  ["prefix", dom.sourcePrefix, "value"],
  ["url", dom.sourceUrl, "value"],
  ["rawText", dom.sourceRawText, "value"],
  ["enabled", dom.sourceEnabled, "checked"]
]) {
  const ev = prop === "value" && el.tagName !== "SELECT" ? "input" : "change";
  el.addEventListener(ev, (e) => {
    store.dispatch({ type: "SOURCE_MODAL_FIELD_CHANGED", field, value: e.target[prop] });
  });
}

dom.sourceFetchBtn.addEventListener("click", () => {
  void fetchIntoSourceModal();
});

dom.sourceRawText.addEventListener("paste", (e) => {
  const file = e.clipboardData?.files?.[0];
  if (file) {
    e.preventDefault();
    void importSourceFile(file, dom.sourceAppendMode.checked ? "append" : "replace");
    return;
  }
  const pasted = e.clipboardData?.getData("text/plain") || "";
  if (!pasted) return;
  if (pasted.length > MAX_IMPORT_FILE_BYTES || pasted.includes("\0")) {
    e.preventDefault();
    notify("Pasted text exceeds 1 MiB or contains invalid binary data");
    return;
  }
  const imported = importPreferredText(pasted);
  if (!imported.isCsv || imported.entries.length === 0) return;

  e.preventDefault();
  const el = dom.sourceRawText;
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? el.value.length;
  const before = el.value.slice(0, start);
  const after = el.value.slice(end);
  const prefix = before && !before.endsWith("\n") ? "\n" : "";
  const suffix = after && !after.startsWith("\n") ? "\n" : "";
  applySourceRawText(`${before}${prefix}${imported.text}${suffix}${after}`);
  notify(`Imported ${imported.entries.length} ${imported.entries.length === 1 ? "endpoint" : "endpoints"}`);
});

dom.sourceRawText.addEventListener("dragenter", (e) => {
  if (!e.dataTransfer?.types?.includes("Files")) return;
  e.preventDefault();
  dom.sourceRawText.classList.add("is-dragover");
});

dom.sourceRawText.addEventListener("dragover", (e) => {
  if (!e.dataTransfer?.types?.includes("Files")) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "copy";
  dom.sourceRawText.classList.add("is-dragover");
});

dom.sourceRawText.addEventListener("dragleave", () => {
  dom.sourceRawText.classList.remove("is-dragover");
});

dom.sourceRawText.addEventListener("drop", (e) => {
  dom.sourceRawText.classList.remove("is-dragover");
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  e.preventDefault();
  e.stopPropagation();
  void importSourceFile(file, dom.sourceAppendMode.checked ? "append" : "replace");
});

dom.sourceImportFile.addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (file) {
    void importSourceFile(file, dom.sourceAppendMode.checked ? "append" : "replace");
  }
});

dom.sourceGenerateBtn.addEventListener("click", () => {
  const snap = store.getSnapshot();
  const generated = generateSampleEndpoints({
    useIpv4: true,
    useIpv6: true,
    useDomain: true,
    fallbackHost: snap.server.host
  });
  if (generated.entries.length === 0) {
    notify("No endpoints generated");
    return;
  }
  applySourceImport(
    generated.text,
    generated.entries.length,
    "Generated",
    dom.sourceAppendMode.checked ? "append" : "replace"
  );
});

dom.sourceForm.addEventListener("submit", (e) => {
  e.preventDefault();
  store.dispatch({ type: "SOURCE_MODAL_SAVED", nowMs: Date.now() });
});

dom.sourceDeleteBtn.addEventListener("click", () => {
  const modal = store.getSnapshot().sourceModal;
  if (!modal || modal.mode !== "edit" || !modal.id) return;
  store.dispatch({ type: "SOURCE_DELETED", sourceId: modal.id });
});

for (const [field, el] of FILTER_FIELDS) {
  el.addEventListener("change", (e) => {
    store.dispatch({ type: "FILTER_CHANGED", field, value: e.target.value });
  });
}

dom.previewPassSelect.addEventListener("change", (e) => {
  store.dispatch({ type: "PREVIEW_GRANT_CHANGED", grantId: e.target.value });
});

dom.distributionForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const snap = store.getSnapshot();
  if (!snap.canSave) return;

  const reqEpoch = authEpoch;
  const submittedForm = snap.form;
  store.dispatch({ type: "SAVE_STARTED" });
  const res = await requestJson("/save", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      config: buildSaveConfig(submittedForm, snap.relays.items),
      templates: { default: snap.compiledTemplate }
    })
  });
  if (reqEpoch !== authEpoch) return;
  if (res.ok) {
    store.dispatch({ type: "SAVE_SUCCEEDED", savedForm: submittedForm, timestamp: res.data.timestamp });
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

dom.copyVisibleBtn.addEventListener("click", () => {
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
  ["useIpv4", dom.passAddrIpv4, "checked"],
  ["useIpv6", dom.passAddrIpv6, "checked"],
  ["useDomain", dom.passAddrDomain, "checked"],
  ["allowAllSources", dom.passAllSources, "checked"],
  ["transportMode", dom.passTransport, "value"],
  ["maxPostConcurrent", dom.passMaxPostConc, "value"],
  ["maxWsConcurrent", dom.passMaxWsConc, "value"],
  ["allowRelay", dom.passAllowRelay, "checked"],
  ["enabled", dom.passEnabled, "checked"]
]) {
  const ev = prop === "value" && (el.tagName === "INPUT") ? "input" : "change";
  el.addEventListener(ev, (e) => {
    store.dispatch({ type: "PASS_MODAL_FIELD_CHANGED", field, value: e.target[prop] });
  });
}
dom.passSourcesList.addEventListener("change", () => {
  const selected = Array.from(
    dom.passSourcesList.querySelectorAll('input[type="checkbox"]:checked'),
    (cb) => cb.value
  );
  store.dispatch({ type: "PASS_MODAL_FIELD_CHANGED", field: "allowSources", value: selected });
});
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
dom.passCopyLinksBtn.addEventListener("click", () => {
  const snap = store.getSnapshot();
  const grant = snap.grants.items.find((g) => g.id === snap.passModal?.grantId);
  if (!grant) return;
  const compiled = compileGrantDirectLinks(snap.server, snap.form, grant);
  if (compiled.nodes.length === 0) {
    notify("No matching links for this pass");
    return;
  }
  void copyText(
    compiled.plainText,
    `Copied ${compiled.nodes.length} ${compiled.nodes.length === 1 ? "link" : "links"}`
  );
});
dom.passRotateBtn.addEventListener("click", () => {
  const snap = store.getSnapshot();
  const id = snap.passModal?.grantId;
  if (!id || snap.grants.saving) return;
  void submitGrantMutation(
    { action: "upsert", grant: { id, rotateCredentials: true, rotateFeedToken: true } },
    "Pass keys rotated",
    false
  );
});

dom.passDeleteBtn.addEventListener("click", () => {
  const snap = store.getSnapshot();
  const id = snap.passModal?.grantId;
  if (!id || snap.grants.saving) return;
  void submitGrantMutation({ action: "delete", id }, "Pass deleted", true);
});

dom.addRelayBtn.addEventListener("click", () => {
  store.dispatch({ type: "RELAY_MODAL_OPENED", relay: null });
});

dom.relayCloseBtn.addEventListener("click", () => {
  store.dispatch({ type: "RELAY_MODAL_CLOSED" });
});

dom.relayModal.addEventListener("click", (e) => {
  if (e.target === dom.relayModal) {
    store.dispatch({ type: "RELAY_MODAL_CLOSED" });
  }
});

for (const [field, el] of [
  ["kind", dom.relayKind],
  ["hostname", dom.relayHostname],
  ["port", dom.relayPort],
  ["user", dom.relayUser],
  ["pass", dom.relayPass]
]) {
  const ev = el.tagName === "SELECT" ? "change" : "input";
  el.addEventListener(ev, (e) => {
    store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field, value: e.target.value });
  });
}

dom.relayForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const snap = store.getSnapshot();
  if (!snap.relayModal || snap.relays.saving || snap.saving) return;
  const built = buildRelayUpsertList(snap.relays.items, snap.relayModal);
  if (!built.ok) {
    store.dispatch({ type: "RELAY_MUTATION_FAILED", error: built.error });
    return;
  }
  const msg = snap.relayModal.mode === "edit" ? "Relay updated" : "Relay added";
  void submitRelayMutation(built.relays, msg, true);
});

dom.relayDeleteBtn.addEventListener("click", () => {
  const snap = store.getSnapshot();
  const modal = snap.relayModal;
  if (!modal || modal.mode !== "edit" || !modal.id || snap.relays.saving || snap.saving) return;
  const next = buildRelayDeleteList(snap.relays.items, modal.id);
  void submitRelayMutation(next.relays, "Relay deleted", true);
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  const snap = store.getSnapshot();
  if (snap.qrTarget) store.dispatch({ type: "QR_SELECTED", target: null });
  if (snap.sourceModal) store.dispatch({ type: "SOURCE_MODAL_CLOSED" });
  if (snap.passModal) store.dispatch({ type: "PASS_MODAL_CLOSED" });
  if (snap.relayModal) store.dispatch({ type: "RELAY_MODAL_CLOSED" });
});

bootstrap();
