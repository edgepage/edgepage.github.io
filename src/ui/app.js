import { renderQrSvg } from "../core/qr.js";
import { buildSaveConfig, createInitialState, createStore } from "../core/state.js";

const INPUT_DEBOUNCE_MS = 120;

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
  chkXhttp: document.getElementById("chk-xhttp"),
  chkWs: document.getElementById("chk-ws"),
  chk0Rtt: document.getElementById("chk-0rtt"),
  transportError: document.getElementById("transport-error"),
  payloadError: document.getElementById("payload-error"),
  saveError: document.getElementById("save-error"),
  saveBtn: document.getElementById("save-btn"),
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
  qrModal: document.getElementById("qr-modal"),
  qrTitle: document.getElementById("qr-title"),
  qrSvgHost: document.getElementById("qr-svg-host"),
  qrUriInput: document.getElementById("qr-uri-input"),
  qrCloseBtn: document.getElementById("qr-close-btn"),
  toast: document.getElementById("toast")
};

let toastSeq = 0;
let toastTimer = null;
let inputTimer = null;
let lastRenderedRawText = null;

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

async function readJsonSafe(res) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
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

function flushPendingTextInputs() {
  if (inputTimer !== null) {
    clearTimeout(inputTimer);
    inputTimer = null;
  }
  const snap = store.getSnapshot();
  if (dom.cfgPrefix.value !== snap.form.prefix) {
    store.dispatch({ type: "FORM_FIELD_CHANGED", field: "prefix", value: dom.cfgPrefix.value });
  }
  if (dom.cfgPreferred.value !== snap.form.preferredText) {
    store.dispatch({
      type: "FORM_FIELD_CHANGED",
      field: "preferredText",
      value: dom.cfgPreferred.value
    });
  }
}

function scheduleTextInputFlush() {
  if (inputTimer !== null) clearTimeout(inputTimer);
  inputTimer = setTimeout(() => {
    inputTimer = null;
    flushPendingTextInputs();
  }, INPUT_DEBOUNCE_MS);
}

function renderDiag(diag) {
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

  dom.diagList.replaceChildren();
  const relays = diag.result?.relays || [];
  if (relays.length === 0 && diag.result && !diag.loading) {
    const empty = document.createElement("li");
    empty.className = "muted";
    empty.textContent = "No upstream relays configured (direct mode)";
    dom.diagList.appendChild(empty);
    return;
  }

  for (const hop of relays) {
    const li = document.createElement("li");
    li.className = "diag-item";

    const left = document.createElement("span");
    left.className = "mono";
    left.textContent = `#${hop.index + 1} ${hop.kind}://${hop.hostname}:${hop.port}`;

    const right = document.createElement("span");
    right.className = hop.ok ? "badge badge-ok" : "badge badge-err";
    right.textContent = hop.ok
      ? `${hop.latencyMs} ms`
      : `Failed (${hop.error || "unreachable"})`;

    li.append(left, right);
    dom.diagList.appendChild(li);
  }
}

function renderRawNodes(snapshot) {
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

  setVisible(dom.dirtyBadge, snapshot.dirty);

  const colo = snapshot.diag.result?.colo;
  setVisible(dom.popBadge, Boolean(colo));
  if (colo) dom.popBadge.textContent = `PoP: ${colo}`;

  dom.diagBtn.disabled = snapshot.diag.loading;
  dom.diagBtn.textContent = snapshot.diag.loading ? "Probing…" : "Diagnostics";

  const alertMsg = snapshot.configError
    ? snapshot.configError
    : !snapshot.server.configOk
      ? `Relay configuration error: ${snapshot.server.configError || "UNKNOWN"}`
      : !snapshot.hasAnyProtocol
        ? "Missing server credentials: configure UUID or TOKEN in Worker settings."
        : "";
  setVisible(dom.serverAlert, Boolean(alertMsg));
  dom.serverAlert.textContent = alertMsg;

  dom.factHost.textContent = snapshot.server.host || "-";
  dom.factWsPath.textContent = snapshot.server.wsPath || "Any (default /relay)";

  dom.factProtoA.textContent = snapshot.server.hasProtocolA ? "Enabled" : "Off";
  dom.factProtoA.className = snapshot.server.hasProtocolA ? "is-ok" : "is-muted";

  dom.factProtoB.textContent = snapshot.server.hasProtocolB ? "Enabled" : "Off";
  dom.factProtoB.className = snapshot.server.hasProtocolB ? "is-ok" : "is-muted";

  const relayCount = snapshot.server.relays.length;
  dom.factRelays.textContent =
    relayCount > 0 ? `${relayCount} ${relayCount === 1 ? "hop" : "hops"}` : "Direct";

  renderDiag(snapshot.diag);

  syncInput(dom.cfgPrefix, snapshot.form.prefix);
  syncInput(dom.cfgPreferred, snapshot.form.preferredText);
  dom.chkXhttp.checked = snapshot.form.useXhttp;
  dom.chkWs.checked = snapshot.form.useWs;
  dom.chk0Rtt.checked = snapshot.form.enable0Rtt;
  dom.chk0Rtt.disabled = !snapshot.form.useWs;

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

  setVisible(dom.transportError, !snapshot.hasTransport);

  const limits = snapshot.payloadLimits;
  dom.payloadMeter.textContent = `Feed ${formatKiB(limits.feedBytes)} / ${formatKiB(limits.maxFeedBytes)}`;

  setVisible(dom.payloadError, snapshot.payloadTooLarge);
  if (snapshot.payloadTooLarge) {
    dom.payloadError.textContent =
      `Payload exceeds server limit (Config ${formatKiB(limits.configBytes)} / ${formatKiB(limits.maxConfigBytes)}, ` +
      `Feed ${formatKiB(limits.feedBytes)} / ${formatKiB(limits.maxFeedBytes)}). Reduce endpoints or protocol combinations.`;
  } else {
    dom.payloadError.textContent = "";
  }

  setVisible(dom.saveError, Boolean(snapshot.saveError));
  dom.saveError.textContent = snapshot.saveError || "";

  dom.saveBtn.disabled = !snapshot.canSave;
  dom.saveBtn.textContent = snapshot.saving ? "Saving…" : "Save Changes";

  if (snapshot.feedUrl) {
    dom.feedUrlInput.value = snapshot.feedUrl;
    dom.copyFeedBtn.disabled = false;
    dom.qrFeedBtn.disabled = false;
  } else {
    dom.feedUrlInput.value = "FEED_TOKEN is not configured";
    dom.copyFeedBtn.disabled = true;
    dom.qrFeedBtn.disabled = true;
  }

  dom.filterProtocol.value = snapshot.filters.protocol;
  dom.filterTransport.value = snapshot.filters.transport;

  renderRawNodes(snapshot);

  const hasQr = Boolean(snapshot.qrTarget);
  setVisible(dom.qrModal, hasQr);
  if (hasQr) {
    dom.qrTitle.textContent = snapshot.qrTarget.label;
    dom.qrUriInput.value = snapshot.qrTarget.uri;
    const svg = renderQrSvg(snapshot.qrTarget.uri);
    dom.qrSvgHost.innerHTML = svg || "<p class='muted'>URL too long for QR code</p>";
  } else {
    dom.qrSvgHost.innerHTML = "";
  }
}

async function fetchConfig() {
  try {
    const res = await fetch(`${apiBase}/config`);
    const data = await readJsonSafe(res);
    if (!res.ok || !data?.ok) {
      store.dispatch({
        type: "CONFIG_LOAD_FAILED",
        error: `Failed to load config (HTTP ${res.status})`
      });
      return;
    }
    store.dispatch({
      type: "CONFIG_LOADED",
      server: data.server,
      config: data.config
    });
  } catch {
    store.dispatch({ type: "CONFIG_LOAD_FAILED", error: "Network error loading configuration" });
  }
}

async function runDiagnostics() {
  store.dispatch({ type: "DIAG_STARTED" });
  try {
    const res = await fetch(`${apiBase}/diag`, { method: "POST" });
    const data = await readJsonSafe(res);
    if (!res.ok || !data?.ok) {
      store.dispatch({ type: "DIAG_FAILED", error: `Diagnostics failed (HTTP ${res.status})` });
      return;
    }
    store.dispatch({ type: "DIAG_SUCCEEDED", result: data });
  } catch {
    store.dispatch({ type: "DIAG_FAILED", error: "Network error running diagnostics" });
  }
}

async function bootstrap() {
  store.subscribe(render);
  render(store.getSnapshot());

  if (isStandalonePages) return;

  try {
    const res = await fetch(`${apiBase}/status`);
    const data = await readJsonSafe(res);
    const authenticated = Boolean(res.ok && data?.authenticated);
    store.dispatch({ type: "AUTH_STATUS_LOADED", authenticated });
    if (authenticated) {
      await fetchConfig();
    }
  } catch {
    store.dispatch({ type: "AUTH_STATUS_LOADED", authenticated: false });
  }
}

dom.loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  store.dispatch({ type: "LOGIN_STARTED" });
  try {
    const res = await fetch(`${apiBase}/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: dom.loginPassword.value })
    });
    const data = await readJsonSafe(res);
    if (res.ok && data?.ok) {
      dom.loginPassword.value = "";
      store.dispatch({ type: "LOGIN_SUCCEEDED" });
      await fetchConfig();
      notify("Signed in");
    } else if (res.status === 429) {
      const waitSec = data?.retryAfterSec || 60;
      store.dispatch({ type: "LOGIN_FAILED", error: `Too many attempts. Retry in ${waitSec}s.` });
    } else {
      store.dispatch({ type: "LOGIN_FAILED", error: "Invalid admin token" });
    }
  } catch {
    store.dispatch({ type: "LOGIN_FAILED", error: "Connection failed" });
  }
});

dom.logoutBtn.addEventListener("click", async () => {
  if (inputTimer !== null) {
    clearTimeout(inputTimer);
    inputTimer = null;
  }
  try {
    await fetch(`${apiBase}/logout`, { method: "POST" });
  } catch { }
  store.dispatch({ type: "LOGOUT_SUCCEEDED" });
  notify("Signed out");
});

dom.diagBtn.addEventListener("click", () => {
  runDiagnostics();
});

dom.cfgPrefix.addEventListener("input", scheduleTextInputFlush);
dom.cfgPrefix.addEventListener("blur", flushPendingTextInputs);
dom.cfgPreferred.addEventListener("input", scheduleTextInputFlush);
dom.cfgPreferred.addEventListener("blur", flushPendingTextInputs);

dom.chkXhttp.addEventListener("change", (e) => {
  flushPendingTextInputs();
  store.dispatch({ type: "FORM_FIELD_CHANGED", field: "useXhttp", value: e.target.checked });
});
dom.chkWs.addEventListener("change", (e) => {
  flushPendingTextInputs();
  store.dispatch({ type: "FORM_FIELD_CHANGED", field: "useWs", value: e.target.checked });
});
dom.chk0Rtt.addEventListener("change", (e) => {
  flushPendingTextInputs();
  store.dispatch({ type: "FORM_FIELD_CHANGED", field: "enable0Rtt", value: e.target.checked });
});

dom.filterProtocol.addEventListener("change", (e) => {
  store.dispatch({ type: "FILTER_CHANGED", field: "protocol", value: e.target.value });
});
dom.filterTransport.addEventListener("change", (e) => {
  store.dispatch({ type: "FILTER_CHANGED", field: "transport", value: e.target.value });
});

dom.distributionForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  flushPendingTextInputs();
  const snap = store.getSnapshot();
  if (!snap.canSave) return;

  store.dispatch({ type: "SAVE_STARTED" });
  const payload = {
    config: buildSaveConfig(snap.form),
    feeds: {
      default: snap.compiled.base64Feed
    }
  };

  try {
    const res = await fetch(`${apiBase}/save`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await readJsonSafe(res);
    if (res.ok && data?.ok) {
      store.dispatch({ type: "SAVE_SUCCEEDED", timestamp: data.timestamp });
      notify("Saved");
    } else {
      store.dispatch({
        type: "SAVE_FAILED",
        error: `Save failed: ${data?.error || `HTTP ${res.status}`}`
      });
    }
  } catch {
    store.dispatch({ type: "SAVE_FAILED", error: "Network error saving configuration" });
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
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && store.getSnapshot().qrTarget) {
    store.dispatch({ type: "QR_SELECTED", target: null });
  }
});

bootstrap();
