import { renderQrSvg } from "../core/qr.js";
import { createInitialState, createStore } from "../core/state.js";

const MAX_RENDERED_NODES = 50;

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
  saveError: document.getElementById("save-error"),
  saveBtn: document.getElementById("save-btn"),
  feedUrlInput: document.getElementById("feed-url-input"),
  copyFeedBtn: document.getElementById("copy-feed-btn"),
  qrFeedBtn: document.getElementById("qr-feed-btn"),
  filterProtocol: document.getElementById("filter-protocol"),
  filterTransport: document.getElementById("filter-transport"),
  copyVisibleBtn: document.getElementById("copy-visible-btn"),
  visibleCount: document.getElementById("visible-count"),
  nodeList: document.getElementById("node-list"),
  nodeCapHint: document.getElementById("node-cap-hint"),
  totalCount: document.getElementById("total-count"),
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

function renderNodes(snapshot) {
  const visible = snapshot.visibleNodes;
  dom.visibleCount.textContent = String(visible.length);
  dom.totalCount.textContent = String(snapshot.compiled.nodes.length);
  dom.copyVisibleBtn.disabled = visible.length === 0;
  dom.rawNodesView.value = visible.map((n) => n.uri).join("\n");

  const limit = Math.min(visible.length, MAX_RENDERED_NODES);
  const items = [];
  for (let i = 0; i < limit; i++) {
    const node = visible[i];
    const li = document.createElement("li");
    li.className = "node-item";

    const meta = document.createElement("div");
    meta.className = "node-meta";

    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = `${node.protocol === "A" ? "VLESS" : "Trojan"} · ${node.transport.toUpperCase()}`;

    const label = document.createElement("span");
    label.className = "mono truncate";
    label.textContent = node.label;

    meta.append(badge, label);

    const actions = document.createElement("div");
    actions.className = "bar-actions";

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-secondary btn-sm";
    copyBtn.textContent = "复制";
    copyBtn.dataset.action = "copy-node";
    copyBtn.dataset.nodeIdx = String(i);

    const qrBtn = document.createElement("button");
    qrBtn.type = "button";
    qrBtn.className = "btn btn-secondary btn-sm";
    qrBtn.textContent = "二维码";
    qrBtn.dataset.action = "qr-node";
    qrBtn.dataset.nodeIdx = String(i);

    actions.append(copyBtn, qrBtn);
    li.append(meta, actions);
    items.push(li);
  }

  dom.nodeList.replaceChildren(...items);
  if (visible.length > MAX_RENDERED_NODES) {
    setVisible(dom.nodeCapHint, true);
    dom.nodeCapHint.textContent = `列表仅展示前 ${MAX_RENDERED_NODES} 条，完整 ${visible.length} 条请点击上方复制或展开明文查看。`;
  } else {
    setVisible(dom.nodeCapHint, false);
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
        ? "服务端未配置有效的 Protocol A (UUID) 或 Protocol B (TOKEN) 凭据"
        : "";
  setVisible(dom.serverAlert, Boolean(alertMsg));
  dom.serverAlert.textContent = alertMsg;

  dom.factHost.textContent = snapshot.server.host || "-";
  dom.factWsPath.textContent = snapshot.server.wsPath || "任意路径 (默认 /relay)";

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
    dom.preferredErrors.replaceChildren(
      ...lineErrors.slice(0, 5).map((err) => {
        const li = document.createElement("li");
        li.textContent = `第 ${err.line} 行「${err.raw}」：${err.reason}`;
        return li;
      })
    );
  } else {
    dom.preferredErrors.replaceChildren();
  }

  setVisible(dom.transportError, !snapshot.hasTransport);
  setVisible(dom.saveError, Boolean(snapshot.saveError));
  dom.saveError.textContent = snapshot.saveError || "";

  dom.saveBtn.disabled = !snapshot.canSave;
  dom.saveBtn.textContent = snapshot.saving ? "保存中…" : "保存并生成分发 (/feed)";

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

  renderNodes(snapshot);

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
  try {
    await fetch(`${apiBase}/logout`, { method: "POST" });
  } catch {}
  store.dispatch({ type: "LOGOUT_SUCCEEDED" });
  notify("已退出");
});

dom.diagBtn.addEventListener("click", () => {
  runDiagnostics();
});

dom.cfgPrefix.addEventListener("input", (e) => {
  store.dispatch({ type: "FORM_FIELD_CHANGED", field: "prefix", value: e.target.value });
});
dom.cfgPreferred.addEventListener("input", (e) => {
  store.dispatch({ type: "FORM_FIELD_CHANGED", field: "preferredText", value: e.target.value });
});
dom.chkXhttp.addEventListener("change", (e) => {
  store.dispatch({ type: "FORM_FIELD_CHANGED", field: "useXhttp", value: e.target.checked });
});
dom.chkWs.addEventListener("change", (e) => {
  store.dispatch({ type: "FORM_FIELD_CHANGED", field: "useWs", value: e.target.checked });
});
dom.chk0Rtt.addEventListener("change", (e) => {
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
  const snap = store.getSnapshot();
  if (!snap.canSave) return;

  store.dispatch({ type: "SAVE_STARTED" });
  const payload = {
    config: {
      nodePrefix: snap.form.prefix.trim(),
      preferredIps: snap.form.preferredText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean),
      useXhttp: snap.form.useXhttp,
      useWs: snap.form.useWs,
      enable0Rtt: snap.form.enable0Rtt
    },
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
      notify("分发已更新");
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
  if (feedUrl) copyText(feedUrl, "已复制 /feed 链接");
});

dom.qrFeedBtn.addEventListener("click", () => {
  const { feedUrl } = store.getSnapshot();
  if (feedUrl) {
    store.dispatch({ type: "QR_SELECTED", target: { label: "订阅分发 (/feed)", uri: feedUrl } });
  }
});

dom.copyVisibleBtn.addEventListener("click", () => {
  const { visibleNodes } = store.getSnapshot();
  if (visibleNodes.length > 0) {
    copyText(visibleNodes.map((n) => n.uri).join("\n"), `已复制 ${visibleNodes.length} 条节点`);
  }
});

dom.nodeList.addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  const idx = Number(btn.dataset.nodeIdx);
  const node = store.getSnapshot().visibleNodes[idx];
  if (!node) return;

  if (btn.dataset.action === "copy-node") {
    copyText(node.uri, `已复制 ${node.label}`);
  } else if (btn.dataset.action === "qr-node") {
    store.dispatch({ type: "QR_SELECTED", target: { label: node.label, uri: node.uri } });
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
