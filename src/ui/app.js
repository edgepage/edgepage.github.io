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
  draftHint: document.getElementById("draft-hint"),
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
    notify("剪贴板复制失败，请手动复制");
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
    dom.diagSummary.textContent = "探测中…";
  } else if (diag.result) {
    const kvText = diag.result.kvOk ? "KV 正常" : "KV 异常";
    dom.diagSummary.textContent = `${kvText} · ${diag.result.relays.length} 个上游`;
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
    empty.textContent = "未配置 RELAY 上游（仅直连模式）";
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
      ? `连通 ${hop.latencyMs}ms`
      : `失败 (${hop.error || "unreachable"})`;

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
    visibleCount === totalCount ? `共 ${totalCount} 条` : `${visibleCount} / ${totalCount} 条`;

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
    dom.loginBtn.textContent = snapshot.loginPending ? "登录中…" : "登录";
    return;
  }

  if (snapshot.auth !== "authenticated") return;

  setVisible(dom.dirtyBadge, snapshot.dirty);
  setVisible(dom.draftHint, snapshot.dirty);

  const colo = snapshot.diag.result?.colo;
  setVisible(dom.popBadge, Boolean(colo));
  if (colo) dom.popBadge.textContent = `PoP: ${colo}`;

  dom.diagBtn.disabled = snapshot.diag.loading;
  dom.diagBtn.textContent = snapshot.diag.loading ? "诊断中…" : "诊断";

  const alertMsg = snapshot.configError
    ? snapshot.configError
    : !snapshot.server.configOk
      ? `服务端中继配置异常：${snapshot.server.configError || "UNKNOWN"}`
      : !snapshot.hasAnyProtocol
        ? "服务端未配置有效的 VLESS (UUID) 或 Trojan (TOKEN) 凭据"
        : "";
  setVisible(dom.serverAlert, Boolean(alertMsg));
  dom.serverAlert.textContent = alertMsg;

  dom.factHost.textContent = snapshot.server.host || "-";
  dom.factWsPath.textContent = snapshot.server.wsPath || "任意 (默认 /relay)";

  dom.factProtoA.textContent = snapshot.server.hasProtocolA ? "已开启" : "未配置";
  dom.factProtoA.className = snapshot.server.hasProtocolA ? "is-ok" : "is-muted";

  dom.factProtoB.textContent = snapshot.server.hasProtocolB ? "已开启" : "未配置";
  dom.factProtoB.className = snapshot.server.hasProtocolB ? "is-ok" : "is-muted";

  dom.factRelays.textContent =
    snapshot.server.relays.length > 0 ? `${snapshot.server.relays.length} 跳` : "仅直连";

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
      li.textContent = `第 ${err.line} 行「${err.raw}」：${err.reason}`;
      return li;
    });
    if (lineErrors.length > 5) {
      const more = document.createElement("li");
      more.textContent = `…另有 ${lineErrors.length - 5} 行格式错误（共 ${lineErrors.length} 行）`;
      items.push(more);
    }
    dom.preferredErrors.replaceChildren(...items);
  } else {
    dom.preferredErrors.replaceChildren();
  }

  setVisible(dom.transportError, !snapshot.hasTransport);

  setVisible(dom.payloadError, snapshot.payloadTooLarge);
  if (snapshot.payloadTooLarge) {
    const limits = snapshot.payloadLimits;
    dom.payloadError.textContent =
      `体积超出服务端存储上限（配置 ${formatKiB(limits.configBytes)} / ${formatKiB(limits.maxConfigBytes)}，` +
      `订阅 ${formatKiB(limits.feedBytes)} / ${formatKiB(limits.maxFeedBytes)}），请精简优选列表或减少启用的协议组合。`;
  } else {
    dom.payloadError.textContent = "";
  }

  setVisible(dom.saveError, Boolean(snapshot.saveError));
  dom.saveError.textContent = snapshot.saveError || "";

  dom.saveBtn.disabled = !snapshot.canSave;
  dom.saveBtn.textContent = snapshot.saving ? "保存中…" : "保存并更新订阅";

  if (snapshot.feedUrl) {
    dom.feedUrlInput.value = snapshot.feedUrl;
    dom.copyFeedBtn.disabled = false;
    dom.qrFeedBtn.disabled = false;
  } else {
    dom.feedUrlInput.value = "未在 Worker 中配置 FEED_TOKEN 环境变量";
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
    dom.qrSvgHost.innerHTML = svg || "<p class='muted'>内容过长，无法生成二维码</p>";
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
        error: `加载配置失败 (HTTP ${res.status})`
      });
      return;
    }
    store.dispatch({
      type: "CONFIG_LOADED",
      server: data.server,
      config: data.config
    });
  } catch {
    store.dispatch({ type: "CONFIG_LOAD_FAILED", error: "网络异常，无法读取服务端配置" });
  }
}

async function runDiagnostics() {
  store.dispatch({ type: "DIAG_STARTED" });
  try {
    const res = await fetch(`${apiBase}/diag`, { method: "POST" });
    const data = await readJsonSafe(res);
    if (!res.ok || !data?.ok) {
      store.dispatch({ type: "DIAG_FAILED", error: `诊断失败 (HTTP ${res.status})` });
      return;
    }
    store.dispatch({ type: "DIAG_SUCCEEDED", result: data });
  } catch {
    store.dispatch({ type: "DIAG_FAILED", error: "网络异常，无法完成诊断" });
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
      notify("已登录");
    } else if (res.status === 429) {
      const waitSec = data?.retryAfterSec || 60;
      store.dispatch({ type: "LOGIN_FAILED", error: `尝试过多，请 ${waitSec} 秒后再试` });
    } else {
      store.dispatch({ type: "LOGIN_FAILED", error: "密码错误" });
    }
  } catch {
    store.dispatch({ type: "LOGIN_FAILED", error: "连接失败" });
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
  notify("已退出");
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
      notify("订阅已更新");
    } else {
      store.dispatch({
        type: "SAVE_FAILED",
        error: `保存失败: ${data?.error || `HTTP ${res.status}`}`
      });
    }
  } catch {
    store.dispatch({ type: "SAVE_FAILED", error: "网络错误，保存未完成" });
  }
});

dom.copyFeedBtn.addEventListener("click", () => {
  const { feedUrl } = store.getSnapshot();
  if (feedUrl) copyText(feedUrl, "已复制订阅链接");
});

dom.qrFeedBtn.addEventListener("click", () => {
  const { feedUrl } = store.getSnapshot();
  if (feedUrl) {
    store.dispatch({ type: "QR_SELECTED", target: { label: "订阅二维码", uri: feedUrl } });
  }
});

dom.copyVisibleBtn.addEventListener("click", () => {
  flushPendingTextInputs();
  const { visibleNodes, visiblePlainText } = store.getSnapshot();
  if (visibleNodes.length > 0) {
    copyText(visiblePlainText, `已复制 ${visibleNodes.length} 条链接`);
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
