import { canonicalizeEndpointHost, isValidHostname, parsePreferredLines } from "./address.js";
import { compileFeedTemplate, compileNodes, filterNodes } from "./compiler.js";
import { summarizeUsage } from "./usage.js";

export const MAX_CONFIG_JSON_BYTES = 131072;
export const MAX_FEED_PAYLOAD_BYTES = 524288;
const MAX_SOURCES = 32;
export const MAX_RELAYS = 8;
const SOURCE_ID_RE = /^[A-Za-z0-9_-]{1,32}$/;
const RESERVED_SOURCE_IDS = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "toString",
  "valueOf",
  "hasOwnProperty"
]);

function isSafeSourceId(id) {
  return SOURCE_ID_RE.test(id) && !RESERVED_SOURCE_IDS.has(id);
}

export const PASS_DURATION_SECONDS = Object.freeze({
  "7d": 7 * 86400,
  "30d": 30 * 86400,
  "1y": 365 * 86400,
  permanent: 0
});

const TEXT_ENCODER = new TextEncoder();

const DEFAULT_FORM = Object.freeze({
  sources: Object.freeze([]),
  relays: Object.freeze([])
});

export function isValidRemoteSourceUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return false;
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

export function normalizeSourceItem(raw, fallbackIdx = 0) {
  if (!raw || typeof raw !== "object") return null;
  const rawId = typeof raw.id === "string" ? raw.id.trim() : "";
  const id = isSafeSourceId(rawId) ? rawId : `src_${fallbackIdx + 1}`;
  const kind = raw.kind === "remote" ? "remote" : "local";
  const rawName = typeof raw.name === "string" ? raw.name.trim().slice(0, 48) : "";
  const name = rawName || (kind === "remote" ? `Remote ${fallbackIdx + 1}` : `Local ${fallbackIdx + 1}`);
  const url = kind === "remote" && typeof raw.url === "string" ? raw.url.trim() : "";
  const prefix = typeof raw.prefix === "string" ? raw.prefix.trim().slice(0, 24) : "";
  const rawText = typeof raw.rawText === "string" ? raw.rawText : "";
  const updatedAtRaw = Number(raw.updatedAt || 0);
  const updatedAt = Number.isFinite(updatedAtRaw) && updatedAtRaw > 0 ? Math.floor(updatedAtRaw) : 0;

  return Object.freeze({
    id,
    name,
    kind,
    url,
    enabled: raw.enabled !== false,
    prefix,
    rawText,
    updatedAt
  });
}

function normalizeSourceList(rawList) {
  if (!Array.isArray(rawList)) return Object.freeze([]);
  const out = [];
  const seenIds = new Set();
  for (let i = 0; i < rawList.length && out.length < MAX_SOURCES; i++) {
    const item = normalizeSourceItem(rawList[i], i);
    if (!item || seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    out.push(item);
  }
  return Object.freeze(out);
}

function nextUniqueSourceId(sources) {
  const used = new Set((sources || []).map((s) => s.id));
  let idx = 1;
  while (used.has(`src_${idx}`)) idx++;
  return `src_${idx}`;
}

function sourcesEqual(listA, listB) {
  if (listA === listB) return true;
  if (listA.length !== listB.length) return false;
  for (let i = 0; i < listA.length; i++) {
    const x = listA[i];
    const y = listB[i];
    if (
      x.id !== y.id ||
      x.name !== y.name ||
      x.kind !== y.kind ||
      x.url !== y.url ||
      x.enabled !== y.enabled ||
      x.prefix !== y.prefix ||
      x.rawText !== y.rawText
    ) {
      return false;
    }
  }
  return true;
}

export function normalizeRelayItem(raw, fallbackIdx = 0) {
  if (!raw || typeof raw !== "object") return null;
  const rawId = typeof raw.id === "string" ? raw.id.trim() : "";
  const id = isSafeSourceId(rawId) ? rawId : `relay_${fallbackIdx + 1}`;
  const rawKind = typeof raw.kind === "string" ? raw.kind.trim().toLowerCase() : "";
  const kind = rawKind === "proxy" ? "proxy" : "socks5";
  const rawHostname = typeof raw.hostname === "string" ? raw.hostname.trim() : "";
  const hostname = rawHostname.startsWith("[") && rawHostname.endsWith("]")
    ? rawHostname.slice(1, -1)
    : rawHostname;
  const defaultPort = kind === "proxy" ? 443 : 1080;
  const portNum = Number(raw.port);
  const port = Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535 ? portNum : (portNum || defaultPort);
  const isProxy = kind === "proxy";
  const user = isProxy ? null : (typeof raw.user === "string" ? raw.user.trim() : "");
  const pass = isProxy ? "" : (typeof raw.pass === "string" ? raw.pass : "");
  const hasAuth = isProxy ? false : Boolean(raw.hasAuth || pass);

  return Object.freeze({
    id,
    kind,
    hostname,
    port,
    user,
    pass,
    hasAuth
  });
}

export function normalizeRelayList(rawList) {
  if (!Array.isArray(rawList)) return Object.freeze([]);
  const out = [];
  const seenIds = new Set();
  for (let i = 0; i < rawList.length && out.length < MAX_RELAYS; i++) {
    const item = normalizeRelayItem(rawList[i], i);
    if (!item || seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    out.push(item);
  }
  return Object.freeze(out);
}

function nextUniqueRelayId(relays) {
  const used = new Set((relays || []).map((r) => r.id));
  let idx = 1;
  while (used.has(`relay_${idx}`)) idx++;
  return `relay_${idx}`;
}

function relaysEqual(listA, listB) {
  if (listA === listB) return true;
  if (!Array.isArray(listA) || !Array.isArray(listB)) return false;
  if (listA.length !== listB.length) return false;
  for (let i = 0; i < listA.length; i++) {
    const x = listA[i];
    const y = listB[i];
    if (
      x.id !== y.id ||
      x.kind !== y.kind ||
      x.hostname !== y.hostname ||
      x.port !== y.port ||
      x.user !== y.user ||
      x.pass !== y.pass ||
      x.hasAuth !== y.hasAuth
    ) {
      return false;
    }
  }
  return true;
}

function relayHostKey(hostname, port, kind) {
  const h = typeof hostname === "string" ? hostname.trim().replace(/^\[|\]$/g, "").toLowerCase() : "";
  const defaultPort = kind === "proxy" ? 443 : 1080;
  const p = Number(port) || defaultPort;
  return `${h}:${p}`;
}

export function mergeSourcesPool(sources) {
  const list = Array.isArray(sources) ? sources : [];
  const seenEndpoints = new Set();
  const entries = [];
  const enabledErrors = [];
  const statsById = Object.create(null);
  let duplicateCount = 0;

  for (const src of list) {
    const parsed = parsePreferredLines(src.rawText);
    let activeCount = 0;
    let srcDuplicates = 0;

    if (src.enabled) {
      for (const err of parsed.errors) {
        enabledErrors.push(Object.freeze({ sourceId: src.id, sourceName: src.name, ...err }));
      }
      for (const entry of parsed.entries) {
        const key = `${canonicalizeEndpointHost(entry.host, entry.isIPv6)}:${entry.port}`;
        if (seenEndpoints.has(key)) {
          srcDuplicates++;
          duplicateCount++;
          continue;
        }
        seenEndpoints.add(key);
        activeCount++;
        entries.push(
          Object.freeze({
            ...entry,
            sourceId: src.id,
            sourcePrefix: src.prefix
          })
        );
      }
    }

    statsById[src.id] = Object.freeze({
      id: src.id,
      validCount: parsed.entries.length,
      activeCount,
      duplicateCount: srcDuplicates,
      errors: parsed.errors
    });
  }

  return Object.freeze({
    entries: Object.freeze(entries),
    errors: Object.freeze(enabledErrors),
    duplicateCount,
    statsById: Object.freeze(statsById)
  });
}

export function buildSaveConfig(form) {
  return {
    sources: (form?.sources || []).map((s) => ({
      id: s.id,
      name: s.name,
      kind: s.kind,
      ...(s.kind === "remote" && s.url ? { url: s.url } : {}),
      enabled: s.enabled,
      ...(s.prefix ? { prefix: s.prefix } : {}),
      rawText: s.rawText,
      ...(s.updatedAt > 0 ? { updatedAt: s.updatedAt } : {})
    })),
    relays: (form?.relays || []).map((r) => {
      if (r.kind === "proxy") {
        return {
          kind: "proxy",
          hostname: (r.hostname || "").trim(),
          port: Number(r.port)
        };
      }
      return {
        kind: r.kind || "socks5",
        hostname: r.hostname,
        port: r.port,
        ...(r.user ? { user: r.user } : {}),
        ...(r.pass ? { pass: r.pass } : {})
      };
    })
  };
}

function buildGrantCompileOptions(grant, baseOpts) {
  const allowedTransports = Array.isArray(grant?.allowTransports) ? grant.allowTransports : null;
  const allowedAddrs = Array.isArray(grant?.allowAddresses) ? grant.allowAddresses : null;
  const allowedSources = Array.isArray(grant?.allowSources) ? grant.allowSources : null;
  return {
    ...baseOpts,
    useProtocolA: Boolean(grant?.hasProtocolA && grant?.uuid),
    useProtocolB: Boolean(grant?.hasProtocolB && grant?.token),
    uuid: grant?.uuid || "",
    token: grant?.token || "",
    useXhttp: !allowedTransports || allowedTransports.includes("post"),
    useWs: !allowedTransports || allowedTransports.includes("ws"),
    useIpv4: !allowedAddrs || allowedAddrs.includes("ipv4"),
    useIpv6: !allowedAddrs || allowedAddrs.includes("ipv6"),
    useDomain: !allowedAddrs || allowedAddrs.includes("domain"),
    allowedSources
  };
}

export function compileGrantDirectLinks(serverFacts, form, grant) {
  if (!grant) return Object.freeze({ nodes: Object.freeze([]), plainText: "" });
  const mergedPool = mergeSourcesPool(form?.sources || []);
  const result = compileNodes(
    serverFacts,
    buildGrantCompileOptions(grant, {
      entries: mergedPool.entries,
      enable0Rtt: true
    })
  );
  return Object.freeze({ nodes: result.nodes, plainText: result.plainText });
}

function selectPreviewGrant(items, requestedId) {
  if (!Array.isArray(items) || items.length === 0) return null;
  if (requestedId) {
    const found = items.find((g) => g.id === requestedId);
    if (found) return found;
  }
  return (
    items.find((g) => g.enabled !== false && g.isDefault) ||
    items.find((g) => g.enabled !== false) ||
    items[0]
  );
}

function createPassModalState(grant = null) {
  if (!grant) {
    return Object.freeze({
      mode: "create",
      isDefault: false,
      grantId: null,
      label: "",
      durationPreset: "30d",
      customDays: "30",
      useProtocolA: true,
      useProtocolB: false,
      useIpv4: true,
      useIpv6: true,
      useDomain: true,
      allowAllSources: true,
      allowSources: Object.freeze([]),
      transportMode: "post",
      allowRelay: true,
      maxPostConcurrent: "64",
      maxWsConcurrent: "16",
      enabled: true,
      error: null
    });
  }
  const transportMode =
    Array.isArray(grant.allowTransports) && grant.allowTransports.length === 1
      ? grant.allowTransports[0]
      : "all";
  const addrList = Array.isArray(grant.allowAddresses) ? grant.allowAddresses : null;
  const sourceList = Array.isArray(grant.allowSources) ? grant.allowSources : null;
  return Object.freeze({
    mode: "edit",
    isDefault: Boolean(grant.isDefault),
    grantId: grant.id,
    label: grant.label || "",
    durationPreset: "keep",
    customDays: "30",
    useProtocolA: Boolean(grant.hasProtocolA),
    useProtocolB: Boolean(grant.hasProtocolB),
    useIpv4: !addrList || addrList.includes("ipv4"),
    useIpv6: !addrList || addrList.includes("ipv6"),
    useDomain: !addrList || addrList.includes("domain"),
    allowAllSources: !sourceList,
    allowSources: Object.freeze(sourceList ? [...sourceList] : []),
    transportMode,
    allowRelay: grant.allowRelay !== false,
    maxPostConcurrent: String(grant.maxPostConcurrent || 0),
    maxWsConcurrent: String(grant.maxWsConcurrent || 0),
    enabled: grant.enabled !== false,
    error: null
  });
}

function createSourceModalState(source = null) {
  if (!source) {
    return Object.freeze({
      mode: "create",
      id: null,
      kind: "local",
      name: "",
      url: "",
      prefix: "",
      rawText: "",
      enabled: true,
      updatedAt: 0,
      fetching: false,
      error: null
    });
  }
  return Object.freeze({
    mode: "edit",
    id: source.id,
    kind: source.kind,
    name: source.name || "",
    url: source.url || "",
    prefix: source.prefix || "",
    rawText: source.rawText || "",
    enabled: source.enabled !== false,
    updatedAt: source.updatedAt || 0,
    fetching: false,
    error: null
  });
}

function createRelayModalState(relay = null) {
  if (!relay) {
    return Object.freeze({
      mode: "create",
      id: null,
      kind: "socks5",
      hostname: "",
      port: "1080",
      user: "",
      pass: "",
      hasAuth: false,
      error: null
    });
  }
  const isProxy = relay.kind === "proxy";
  return Object.freeze({
    mode: "edit",
    id: relay.id,
    kind: isProxy ? "proxy" : "socks5",
    hostname: relay.hostname || "",
    port: String(relay.port || (isProxy ? 443 : 1080)),
    user: isProxy ? "" : (relay.user || ""),
    pass: isProxy ? "" : (relay.pass || ""),
    hasAuth: isProxy ? false : Boolean(relay.hasAuth),
    error: null
  });
}

function parseMaxConcInput(rawValue, label) {
  const n = Number(rawValue);
  if (!Number.isFinite(n) || n < 0 || n > 1000) {
    return { ok: false, error: `${label} max concurrent must be 0–1000.` };
  }
  return { ok: true, value: Math.floor(n) };
}

export function buildGrantUpsertPayload(modal) {
  if (!modal) return { ok: false, error: "Invalid pass state" };
  if (!modal.useProtocolA && !modal.useProtocolB) {
    return { ok: false, error: "Select at least one protocol." };
  }
  if (!modal.useIpv4 && !modal.useIpv6 && !modal.useDomain) {
    return { ok: false, error: "Select at least one address type." };
  }
  if (!modal.allowAllSources && (!Array.isArray(modal.allowSources) || modal.allowSources.length === 0)) {
    return { ok: false, error: "Select at least one endpoint source." };
  }

  const postConc = parseMaxConcInput(modal.maxPostConcurrent, "XHTTP");
  if (!postConc.ok) return postConc;
  const wsConc = parseMaxConcInput(modal.maxWsConcurrent, "WS");
  if (!wsConc.ok) return wsConc;

  let ttlSeconds;
  if (modal.durationPreset !== "keep") {
    if (modal.durationPreset === "custom") {
      const days = Number(modal.customDays);
      if (!Number.isFinite(days) || days <= 0 || days > 3650) {
        return { ok: false, error: "Custom days must be 1–3650." };
      }
      ttlSeconds = Math.round(days * 86400);
    } else if (Object.prototype.hasOwnProperty.call(PASS_DURATION_SECONDS, modal.durationPreset)) {
      ttlSeconds = PASS_DURATION_SECONDS[modal.durationPreset];
    } else {
      return { ok: false, error: "Invalid duration preset." };
    }
  }

  const allowTransports =
    modal.transportMode === "post"
      ? ["post"]
      : modal.transportMode === "ws"
        ? ["ws"]
        : null;

  const selectedAddrs = [];
  if (modal.useIpv4) selectedAddrs.push("ipv4");
  if (modal.useIpv6) selectedAddrs.push("ipv6");
  if (modal.useDomain) selectedAddrs.push("domain");
  const allowAddresses = selectedAddrs.length === 3 ? null : selectedAddrs;
  const allowSources = modal.allowAllSources ? null : [...modal.allowSources];

  const grant = {
    ...(modal.mode === "edit" && modal.grantId ? { id: modal.grantId } : {}),
    label: String(modal.label || "").trim(),
    enabled: Boolean(modal.enabled),
    allowRelay: Boolean(modal.allowRelay),
    allowTransports,
    allowAddresses,
    allowSources,
    maxPostConcurrent: postConc.value,
    maxWsConcurrent: wsConc.value,
    useProtocolA: Boolean(modal.useProtocolA),
    useProtocolB: Boolean(modal.useProtocolB),
    ...(ttlSeconds !== undefined ? { ttlSeconds } : {})
  };

  return { ok: true, body: { action: "upsert", grant } };
}

export function summarizeGrant(grant, nowMs, sources = []) {
  const expiresAt = Number(grant?.expiresAt || 0);
  const enabled = grant?.enabled !== false;
  const expired = expiresAt > 0 && nowMs >= expiresAt;

  let statusTier = "ok";
  let statusLabel = "Active";
  if (!enabled) {
    statusTier = "warn";
    statusLabel = "Disabled";
  } else if (expired) {
    statusTier = "err";
    statusLabel = "Expired";
  }

  let expiryLabel = "Permanent";
  if (expiresAt > 0) {
    const diffMs = expiresAt - nowMs;
    if (diffMs <= 0) {
      expiryLabel = "Expired";
    } else {
      const hours = Math.ceil(diffMs / 3_600_000);
      expiryLabel = hours < 48 ? `${hours}h left` : `${Math.ceil(diffMs / 86_400_000)}d left`;
    }
  }

  const badges = [];
  if (grant?.isDefault) badges.push("Default");
  if (grant?.hasProtocolA) badges.push("VLESS");
  if (grant?.hasProtocolB) badges.push("Trojan");
  if (Array.isArray(grant?.allowTransports) && grant.allowTransports.length === 1) {
    badges.push(grant.allowTransports[0] === "post" ? "XHTTP only" : "WS only");
  }
  if (Array.isArray(grant?.allowAddresses) && grant.allowAddresses.length > 0 && grant.allowAddresses.length < 3) {
    const names = { ipv4: "IPv4", ipv6: "IPv6", domain: "Domain" };
    badges.push(grant.allowAddresses.map((k) => names[k] || k).join(" · "));
  }
  if (Array.isArray(grant?.allowSources) && grant.allowSources.length > 0) {
    const nameMap = new Map((Array.isArray(sources) ? sources : []).map((s) => [s.id, s.name]));
    const labels = grant.allowSources.map((id) => nameMap.get(id) || id);
    badges.push(labels.length <= 2 ? `Src: ${labels.join(", ")}` : `${labels.length} sources`);
  }
  if (grant?.allowRelay === false) badges.push("Direct only");
  const transports = Array.isArray(grant?.allowTransports) ? grant.allowTransports : null;
  if ((!transports || transports.includes("post")) && grant?.maxPostConcurrent > 0) {
    badges.push(`XHTTP ≤ ${grant.maxPostConcurrent}`);
  }
  if ((!transports || transports.includes("ws")) && grant?.maxWsConcurrent > 0) {
    badges.push(`WS ≤ ${grant.maxWsConcurrent}`);
  }

  return Object.freeze({
    statusTier,
    statusLabel,
    expiryLabel,
    badges: Object.freeze(badges)
  });
}

const EMPTY_SERVER = Object.freeze({
  host: "",
  wsPath: null,
  uuid: "",
  token: "",
  hasProtocolA: false,
  hasProtocolB: false,
  hasKv: true,
  hasUsage: false,
  configOk: true,
  configError: null,
  relays: Object.freeze([])
});

const EMPTY_DIAG = Object.freeze({ loading: false, result: null, error: null });
const EMPTY_USAGE = Object.freeze({ loading: false, data: null, error: null, updatedAt: null });
const EMPTY_GRANTS = Object.freeze({
  loading: false,
  saving: false,
  items: Object.freeze([]),
  error: null
});
const EMPTY_DICT = Object.freeze(Object.create(null));

function clearSessionFields(state, { auth = "unauthenticated", loginError = null } = {}) {
  return {
    ...state,
    auth,
    loginPending: false,
    loginError,
    server: EMPTY_SERVER,
    savedForm: DEFAULT_FORM,
    form: DEFAULT_FORM,
    saving: false,
    saveError: null,
    configLoaded: false,
    hasPublishedTemplate: false,
    configError: null,
    lastSavedAt: null,
    diag: EMPTY_DIAG,
    usage: EMPTY_USAGE,
    grants: EMPTY_GRANTS,
    previewGrantId: null,
    qrTarget: null,
    sourceModal: null,
    relayModal: null,
    syncingSourceIds: EMPTY_DICT,
    sourceSyncErrors: EMPTY_DICT,
    passModal: null
  };
}

function deriveState(base) {
  if (base.auth === "unauthenticated" || base.auth === "standalone") {
    return Object.freeze({
      ...base,
      mergedPool: Object.freeze({
        entries: Object.freeze([]),
        errors: Object.freeze([]),
        duplicateCount: 0,
        statsById: EMPTY_DICT
      }),
      compiled: Object.freeze({ nodes: Object.freeze([]), plainText: "" }),
      compiledTemplate: "",
      visibleNodes: Object.freeze([]),
      visiblePlainText: "",
      dirty: false,
      hasAnyProtocol: false,
      previewGrantId: null,
      previewGrant: null,
      previewCapabilities: Object.freeze({
        hasA: false,
        hasB: false,
        hasXhttp: false,
        hasWs: false
      }),
      payloadLimits: Object.freeze({
        configBytes: 0,
        maxConfigBytes: MAX_CONFIG_JSON_BYTES,
        templateBytes: 0,
        maxFeedBytes: MAX_FEED_PAYLOAD_BYTES,
        configTooLarge: false,
        feedTooLarge: false
      }),
      payloadTooLarge: false,
      canSave: false,
      usageSummary: null
    });
  }

  const mergedPool = mergeSourcesPool(base.form.sources);
  const poolOpts = {
    entries: mergedPool.entries,
    enable0Rtt: true
  };

  const compiledTemplate = compileFeedTemplate(base.server, poolOpts);

  const serverHasA = Boolean(base.server.hasProtocolA && base.server.uuid);
  const serverHasB = Boolean(base.server.hasProtocolB && base.server.token);
  const hasAnyProtocol = serverHasA || serverHasB;

  const previewGrant = selectPreviewGrant(base.grants.items, base.previewGrantId);
  let previewHasA = false;
  let previewHasB = false;
  let previewHasXhttp = true;
  let previewHasWs = true;
  let compiled;

  if (previewGrant) {
    const opts = buildGrantCompileOptions(previewGrant, poolOpts);
    previewHasA = opts.useProtocolA;
    previewHasB = opts.useProtocolB;
    previewHasXhttp = opts.useXhttp;
    previewHasWs = opts.useWs;
    compiled = compileNodes(base.server, opts);
  } else if (hasAnyProtocol) {
    previewHasA = serverHasA;
    previewHasB = serverHasB;
    compiled = compileNodes(base.server, {
      ...poolOpts,
      useProtocolA: serverHasA,
      useProtocolB: serverHasB,
      useXhttp: true,
      useWs: true,
      useIpv4: true,
      useIpv6: true,
      useDomain: true
    });
  } else {
    compiled = Object.freeze({ nodes: Object.freeze([]), plainText: "" });
  }

  const protoFilter =
    (base.filters.protocol === "A" && !previewHasA) ||
    (base.filters.protocol === "B" && !previewHasB)
      ? "all"
      : base.filters.protocol;
  const transportFilter =
    (base.filters.transport === "xhttp" && !previewHasXhttp) ||
    (base.filters.transport === "ws" && !previewHasWs)
      ? "all"
      : base.filters.transport;
  const filters =
    protoFilter === base.filters.protocol && transportFilter === base.filters.transport
      ? base.filters
      : Object.freeze({ protocol: protoFilter, transport: transportFilter });

  const allFilters = filters.protocol === "all" && filters.transport === "all";
  const visibleNodes = allFilters ? compiled.nodes : filterNodes(compiled.nodes, filters);
  const visiblePlainText = allFilters
    ? compiled.plainText
    : visibleNodes.map((n) => n.uri).join("\n");

  const dirty =
    !sourcesEqual(base.form.sources, base.savedForm.sources) ||
    !relaysEqual(base.form.relays, base.savedForm.relays);

  const configBytes = TEXT_ENCODER.encode(JSON.stringify(buildSaveConfig(base.form), null, 2)).length;
  const templateBytes = TEXT_ENCODER.encode(compiledTemplate).length;
  const payloadLimits = Object.freeze({
    configBytes,
    maxConfigBytes: MAX_CONFIG_JSON_BYTES,
    templateBytes,
    maxFeedBytes: MAX_FEED_PAYLOAD_BYTES,
    configTooLarge: configBytes > MAX_CONFIG_JSON_BYTES,
    feedTooLarge: templateBytes > MAX_FEED_PAYLOAD_BYTES
  });
  const payloadTooLarge = payloadLimits.configTooLarge || payloadLimits.feedTooLarge;

  const canSave =
    !base.saving &&
    base.server.hasKv !== false &&
    mergedPool.errors.length === 0 &&
    compiledTemplate.length > 0 &&
    !payloadTooLarge;
  const usageSummary = summarizeUsage(base.usage.data, base.usage.updatedAt ?? 0);

  return Object.freeze({
    ...base,
    filters,
    mergedPool,
    compiled,
    compiledTemplate,
    visibleNodes,
    visiblePlainText,
    dirty,
    hasAnyProtocol,
    previewGrantId: previewGrant ? previewGrant.id : null,
    previewGrant,
    previewCapabilities: Object.freeze({
      hasA: previewHasA,
      hasB: previewHasB,
      hasXhttp: previewHasXhttp,
      hasWs: previewHasWs
    }),
    payloadLimits,
    payloadTooLarge,
    canSave,
    usageSummary
  });
}

export function createInitialState({ isStandalonePages = false, origin = "" } = {}) {
  return deriveState({
    auth: isStandalonePages ? "standalone" : "checking",
    origin,
    loginPending: false,
    loginError: null,
    server: EMPTY_SERVER,
    savedForm: DEFAULT_FORM,
    form: DEFAULT_FORM,
    filters: Object.freeze({ protocol: "all", transport: "all" }),
    saving: false,
    saveError: null,
    configLoaded: false,
    hasPublishedTemplate: false,
    configError: null,
    lastSavedAt: null,
    diag: EMPTY_DIAG,
    usage: EMPTY_USAGE,
    grants: EMPTY_GRANTS,
    previewGrantId: null,
    qrTarget: null,
    sourceModal: null,
    relayModal: null,
    syncingSourceIds: EMPTY_DICT,
    sourceSyncErrors: EMPTY_DICT,
    passModal: null,
    toast: null
  });
}

export function reduceState(state, command) {
  switch (command.type) {
    case "AUTH_STATUS_LOADED":
      return command.authenticated
        ? deriveState({
            ...state,
            auth: "authenticated",
            loginError: null
          })
        : deriveState(clearSessionFields(state, { auth: "unauthenticated", loginError: null }));

    case "LOGIN_STARTED":
      return deriveState({
        ...state,
        loginPending: true,
        loginError: null
      });

    case "LOGIN_SUCCEEDED":
      return deriveState({
        ...state,
        auth: "authenticated",
        loginPending: false,
        loginError: null
      });

    case "LOGIN_FAILED":
      return deriveState({
        ...state,
        loginPending: false,
        loginError: command.error || "Sign in failed"
      });

    case "SESSION_EXPIRED":
      return deriveState(
        clearSessionFields(state, {
          auth: "unauthenticated",
          loginError: command.error || "Session expired. Please sign in again."
        })
      );

    case "LOGOUT_SUCCEEDED":
      return deriveState(clearSessionFields(state, { auth: "unauthenticated", loginError: null }));

    case "CONFIG_LOADED": {
      const serverRelays = Object.freeze(Array.isArray(command.server?.relays) ? command.server.relays : []);
      const server = Object.freeze({
        host: command.server?.host || "",
        wsPath: command.server?.wsPath ?? null,
        uuid: command.server?.uuid || "",
        token: command.server?.token || "",
        hasProtocolA: Boolean(command.server?.hasProtocolA),
        hasProtocolB: Boolean(command.server?.hasProtocolB),
        hasKv: command.server?.hasKv !== false,
        hasUsage: Boolean(command.server?.hasUsage),
        configOk: command.server?.configOk !== false,
        configError: command.server?.configError || null,
        relays: serverRelays
      });

      const rawCfg = command.config;
      const loadedSources = rawCfg
        ? normalizeSourceList(rawCfg.sources)
        : state.savedForm.sources;

      const serverRelayMap = new Map();
      for (const s of serverRelays) {
        if (s && s.hostname) {
          serverRelayMap.set(relayHostKey(s.hostname, s.port, s.kind), s);
        }
      }

      let incomingRelays;
      if (Array.isArray(rawCfg?.relays) && rawCfg.relays.length > 0) {
        incomingRelays = rawCfg.relays.map((r) => {
          const match = serverRelayMap.get(relayHostKey(r?.hostname, r?.port, r?.kind));
          const isProxy = (r?.kind || match?.kind) === "proxy";
          const user = isProxy
            ? null
            : (typeof r?.user === "string" && r.user.trim()) || (typeof match?.user === "string" && match.user.trim()) || "";
          return {
            ...(match || {}),
            ...r,
            user,
            hasAuth: isProxy ? false : Boolean(r?.hasAuth || r?.pass || match?.hasAuth || match?.pass)
          };
        });
      } else if (serverRelays.length > 0) {
        incomingRelays = serverRelays.map((s) => {
          const key = relayHostKey(s?.hostname, s?.port, s?.kind);
          const match = Array.isArray(rawCfg?.relays)
            ? rawCfg.relays.find((r) => relayHostKey(r?.hostname, r?.port, r?.kind) === key)
            : null;
          const isProxy = (s?.kind || match?.kind) === "proxy";
          const user = isProxy
            ? null
            : (typeof match?.user === "string" && match.user.trim()) || (typeof s?.user === "string" && s.user.trim()) || "";
          return {
            ...s,
            user,
            hasAuth: isProxy ? false : Boolean(s?.hasAuth || s?.pass || match?.hasAuth || match?.pass)
          };
        });
      } else if (Array.isArray(rawCfg?.relays)) {
        incomingRelays = rawCfg.relays;
      } else {
        incomingRelays = [];
      }
      const loadedRelays = normalizeRelayList(incomingRelays);

      const loadedForm = Object.freeze({
        sources: loadedSources,
        relays: loadedRelays
      });

      return deriveState({
        ...state,
        server,
        savedForm: loadedForm,
        form: loadedForm,
        configLoaded: true,
        hasPublishedTemplate: Boolean(rawCfg),
        configError: null
      });
    }

    case "CONFIG_LOAD_FAILED":
      return deriveState({
        ...state,
        configError: command.error || "Failed to load configuration"
      });

    case "FILTER_CHANGED":
      return deriveState({
        ...state,
        filters: Object.freeze({
          ...state.filters,
          [command.field]: command.value
        })
      });

    case "SAVE_STARTED":
      return deriveState({
        ...state,
        saving: true,
        saveError: null
      });

    case "SAVE_SUCCEEDED": {
      const submitted = command.savedForm?.relays || state.form.relays || [];
      const savedRelays = submitted.map((r) =>
        Object.freeze({
          ...r,
          hasAuth: r.kind === "proxy" ? false : Boolean(r.hasAuth || r.pass),
          pass: ""
        })
      );
      const savedForm = Object.freeze({
        ...(command.savedForm || state.form),
        relays: Object.freeze(savedRelays)
      });
      const currentRelays = state.form.relays.map((r) => {
        const matchingSubmitted = submitted.find((s) => s.id === r.id);
        if (matchingSubmitted && matchingSubmitted.pass === r.pass) {
          return Object.freeze({
            ...r,
            hasAuth: r.kind === "proxy" ? false : Boolean(r.hasAuth || r.pass),
            pass: ""
          });
        }
        return r;
      });
      return deriveState({
        ...state,
        saving: false,
        saveError: null,
        hasPublishedTemplate: true,
        savedForm,
        form: Object.freeze({
          ...state.form,
          relays: Object.freeze(currentRelays)
        }),
        lastSavedAt: command.timestamp || Date.now()
      });
    }

    case "SAVE_FAILED":
      return deriveState({
        ...state,
        saving: false,
        saveError: command.error || "Failed to save"
      });

    case "DIAG_STARTED":
      return deriveState({
        ...state,
        diag: Object.freeze({ loading: true, result: state.diag.result, error: null })
      });

    case "DIAG_SUCCEEDED":
      return deriveState({
        ...state,
        diag: Object.freeze({ loading: false, result: command.result, error: null })
      });

    case "DIAG_FAILED":
      return deriveState({
        ...state,
        diag: Object.freeze({ loading: false, result: state.diag.result, error: command.error || "Diagnostics failed" })
      });

    case "USAGE_STARTED":
      return deriveState({
        ...state,
        usage: Object.freeze({
          loading: true,
          data: state.usage.data,
          error: null,
          updatedAt: state.usage.updatedAt
        })
      });

    case "USAGE_SUCCEEDED":
      return deriveState({
        ...state,
        usage: Object.freeze({
          loading: false,
          data: command.data || null,
          error: null,
          updatedAt: typeof command.nowMs === "number" ? command.nowMs : state.usage.updatedAt
        })
      });

    case "USAGE_FAILED":
      return deriveState({
        ...state,
        usage: Object.freeze({
          loading: false,
          data: state.usage.data,
          error: command.error || "Failed to load usage",
          updatedAt: state.usage.updatedAt
        })
      });

    case "QR_SELECTED":
      return deriveState({
        ...state,
        qrTarget: command.target ? Object.freeze({ label: command.target.label, uri: command.target.uri }) : null
      });

    case "SOURCE_MODAL_OPENED":
      return deriveState({
        ...state,
        sourceModal: createSourceModalState(command.source || null)
      });

    case "SOURCE_MODAL_FIELD_CHANGED":
      if (!state.sourceModal) return state;
      return deriveState({
        ...state,
        sourceModal: Object.freeze({
          ...state.sourceModal,
          [command.field]: command.value,
          error: null
        })
      });

    case "SOURCE_MODAL_FETCH_STARTED":
      if (!state.sourceModal) return state;
      return deriveState({
        ...state,
        sourceModal: Object.freeze({
          ...state.sourceModal,
          fetching: true,
          error: null
        })
      });

    case "SOURCE_MODAL_FETCH_SUCCEEDED":
      if (!state.sourceModal) return state;
      return deriveState({
        ...state,
        sourceModal: Object.freeze({
          ...state.sourceModal,
          fetching: false,
          url: command.url || state.sourceModal.url,
          rawText: command.text,
          updatedAt: command.nowMs || Date.now(),
          error: null
        })
      });

    case "SOURCE_MODAL_FETCH_FAILED":
      if (!state.sourceModal) return state;
      return deriveState({
        ...state,
        sourceModal: Object.freeze({
          ...state.sourceModal,
          fetching: false,
          error: command.error || "Failed to fetch remote source"
        })
      });

    case "SOURCE_MODAL_SAVED": {
      const m = state.sourceModal;
      if (!m) return state;
      const name = String(m.name || "").trim().slice(0, 48);
      if (!name) {
        return deriveState({
          ...state,
          sourceModal: Object.freeze({ ...m, error: "Source name is required." })
        });
      }
      if (m.kind === "remote" && !isValidRemoteSourceUrl(m.url)) {
        return deriveState({
          ...state,
          sourceModal: Object.freeze({ ...m, error: "Enter a valid http/https remote URL." })
        });
      }
      const parsed = parsePreferredLines(m.rawText);
      if (parsed.errors.length > 0) {
        const firstErr = parsed.errors[0];
        return deriveState({
          ...state,
          sourceModal: Object.freeze({
            ...m,
            error: `Line ${firstErr.line} (${firstErr.raw}): ${firstErr.reason}`
          })
        });
      }
      const id = m.mode === "edit" && m.id ? m.id : nextUniqueSourceId(state.form.sources);
      if (m.mode === "create" && state.form.sources.length >= MAX_SOURCES) {
        return deriveState({
          ...state,
          sourceModal: Object.freeze({ ...m, error: `Maximum ${MAX_SOURCES} sources supported.` })
        });
      }
      const nextItem = normalizeSourceItem({
        id,
        name,
        kind: m.kind,
        url: m.kind === "remote" ? m.url : "",
        enabled: m.enabled,
        prefix: m.prefix,
        rawText: m.rawText,
        updatedAt: m.updatedAt || command.nowMs || 0
      });
      const nextSources =
        m.mode === "edit"
          ? state.form.sources.map((s) => (s.id === id ? nextItem : s))
          : [...state.form.sources, nextItem];
      const nextErrors = Object.assign(Object.create(null), state.sourceSyncErrors);
      delete nextErrors[id];
      return deriveState({
        ...state,
        form: Object.freeze({
          ...state.form,
          sources: Object.freeze(nextSources)
        }),
        sourceSyncErrors: Object.freeze(nextErrors),
        sourceModal: null,
        saveError: null
      });
    }

    case "SOURCE_MODAL_CLOSED":
      return deriveState({
        ...state,
        sourceModal: null
      });

    case "SOURCE_TOGGLED":
      return deriveState({
        ...state,
        form: Object.freeze({
          ...state.form,
          sources: Object.freeze(
            state.form.sources.map((s) => (s.id === command.sourceId ? Object.freeze({ ...s, enabled: !s.enabled }) : s))
          )
        }),
        saveError: null
      });

    case "SOURCE_MOVED": {
      const idx = state.form.sources.findIndex((s) => s.id === command.sourceId);
      const nextIdx = idx + (command.delta < 0 ? -1 : 1);
      if (idx < 0 || nextIdx < 0 || nextIdx >= state.form.sources.length) return state;
      const copy = [...state.form.sources];
      [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
      return deriveState({
        ...state,
        form: Object.freeze({
          ...state.form,
          sources: Object.freeze(copy)
        }),
        saveError: null
      });
    }

    case "SOURCE_DELETED": {
      const nextSources = state.form.sources.filter((s) => s.id !== command.sourceId);
      const nextErrors = Object.assign(Object.create(null), state.sourceSyncErrors);
      delete nextErrors[command.sourceId];
      return deriveState({
        ...state,
        form: Object.freeze({
          ...state.form,
          sources: Object.freeze(nextSources)
        }),
        sourceSyncErrors: Object.freeze(nextErrors),
        sourceModal: state.sourceModal?.id === command.sourceId ? null : state.sourceModal,
        saveError: null
      });
    }

    case "SOURCE_SYNC_STARTED":
      return deriveState({
        ...state,
        syncingSourceIds: Object.freeze(
          Object.assign(Object.create(null), state.syncingSourceIds, { [command.sourceId]: true })
        ),
        sourceSyncErrors: Object.freeze(
          Object.assign(Object.create(null), state.sourceSyncErrors, { [command.sourceId]: null })
        )
      });

    case "SOURCE_SYNC_SUCCEEDED": {
      const nextSyncing = Object.assign(Object.create(null), state.syncingSourceIds);
      delete nextSyncing[command.sourceId];
      const nextErrors = Object.assign(Object.create(null), state.sourceSyncErrors);
      delete nextErrors[command.sourceId];
      return deriveState({
        ...state,
        syncingSourceIds: Object.freeze(nextSyncing),
        sourceSyncErrors: Object.freeze(nextErrors),
        form: Object.freeze({
          ...state.form,
          sources: Object.freeze(
            state.form.sources.map((s) =>
              s.id === command.sourceId
                ? Object.freeze({
                    ...s,
                    url: command.url || s.url,
                    rawText: command.rawText,
                    updatedAt: command.nowMs || Date.now()
                  })
                : s
            )
          )
        }),
        saveError: null
      });
    }

    case "SOURCE_SYNC_FAILED": {
      const nextSyncing = Object.assign(Object.create(null), state.syncingSourceIds);
      delete nextSyncing[command.sourceId];
      return deriveState({
        ...state,
        syncingSourceIds: Object.freeze(nextSyncing),
        sourceSyncErrors: Object.freeze(
          Object.assign(Object.create(null), state.sourceSyncErrors, {
            [command.sourceId]: command.error || "Sync failed"
          })
        )
      });
    }

    case "RELAY_MODAL_OPENED":
      return deriveState({
        ...state,
        relayModal: createRelayModalState(command.relay || null)
      });

    case "RELAY_MODAL_FIELD_CHANGED": {
      if (!state.relayModal) return state;
      const nextModal = {
        ...state.relayModal,
        [command.field]: command.value,
        error: null
      };
      if (command.field === "kind") {
        const nextKind = command.value === "proxy" ? "proxy" : "socks5";
        const currentPort = String(state.relayModal.port ?? "").trim();
        let nextPort = currentPort;
        if (nextKind === "proxy" && (!currentPort || currentPort === "1080")) {
          nextPort = "443";
        } else if (nextKind === "socks5" && (!currentPort || currentPort === "443")) {
          nextPort = "1080";
        }
        nextModal.kind = nextKind;
        nextModal.port = nextPort;
      }
      return deriveState({
        ...state,
        relayModal: Object.freeze(nextModal)
      });
    }

    case "RELAY_MODAL_SAVED": {
      const m = state.relayModal;
      if (!m) return state;
      const rawHostname = String(m.hostname || "").trim();
      const cleanHost = rawHostname.startsWith("[") && rawHostname.endsWith("]")
        ? rawHostname.slice(1, -1)
        : rawHostname;
      if (!cleanHost) {
        return deriveState({
          ...state,
          relayModal: Object.freeze({ ...m, error: "Server hostname or IP is required." })
        });
      }
      if (!isValidHostname(cleanHost)) {
        return deriveState({
          ...state,
          relayModal: Object.freeze({ ...m, error: "Invalid server hostname or IP address." })
        });
      }
      const portNum = Number(m.port);
      if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
        return deriveState({
          ...state,
          relayModal: Object.freeze({ ...m, error: "Port must be an integer between 1 and 65535." })
        });
      }
      if (m.mode === "create" && state.form.relays.length >= MAX_RELAYS) {
        return deriveState({
          ...state,
          relayModal: Object.freeze({ ...m, error: `Maximum ${MAX_RELAYS} relays supported.` })
        });
      }
      const id = m.mode === "edit" && m.id ? m.id : nextUniqueRelayId(state.form.relays);
      const isProxy = m.kind === "proxy";
      const nextItem = normalizeRelayItem({
        id,
        kind: isProxy ? "proxy" : "socks5",
        hostname: cleanHost,
        port: portNum,
        user: isProxy ? null : m.user,
        pass: isProxy ? "" : m.pass,
        hasAuth: isProxy ? false : Boolean(m.hasAuth || m.pass)
      });
      const nextRelays =
        m.mode === "edit"
          ? state.form.relays.map((r) => (r.id === id ? nextItem : r))
          : [...state.form.relays, nextItem];

      return deriveState({
        ...state,
        form: Object.freeze({
          ...state.form,
          relays: Object.freeze(nextRelays)
        }),
        relayModal: null,
        saveError: null
      });
    }

    case "RELAY_MODAL_CLOSED":
      return deriveState({
        ...state,
        relayModal: null
      });

    case "RELAY_MOVED": {
      const idx = state.form.relays.findIndex((r) => r.id === command.relayId);
      const nextIdx = idx + (command.delta < 0 ? -1 : 1);
      if (idx < 0 || nextIdx < 0 || nextIdx >= state.form.relays.length) return state;
      const copy = [...state.form.relays];
      [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
      return deriveState({
        ...state,
        form: Object.freeze({
          ...state.form,
          relays: Object.freeze(copy)
        }),
        saveError: null
      });
    }

    case "RELAY_DELETED": {
      const nextRelays = state.form.relays.filter((r) => r.id !== command.relayId);
      return deriveState({
        ...state,
        form: Object.freeze({
          ...state.form,
          relays: Object.freeze(nextRelays)
        }),
        relayModal: state.relayModal?.id === command.relayId ? null : state.relayModal,
        saveError: null
      });
    }

    case "GRANTS_LOAD_STARTED":
      return deriveState({
        ...state,
        grants: Object.freeze({ ...state.grants, loading: true, error: null })
      });

    case "GRANTS_LOADED":
      return deriveState({
        ...state,
        grants: Object.freeze({
          loading: false,
          saving: false,
          items: Object.freeze(Array.isArray(command.grants) ? command.grants : []),
          error: null
        })
      });

    case "GRANTS_LOAD_FAILED":
      return deriveState({
        ...state,
        grants: Object.freeze({
          ...state.grants,
          loading: false,
          error: command.error || "Failed to load access passes"
        })
      });

    case "PREVIEW_GRANT_CHANGED":
      return deriveState({
        ...state,
        previewGrantId: command.grantId || null
      });

    case "PASS_MODAL_OPENED":
      return deriveState({
        ...state,
        passModal: createPassModalState(command.grant || null)
      });

    case "PASS_MODAL_FIELD_CHANGED":
      if (!state.passModal) return state;
      return deriveState({
        ...state,
        passModal: Object.freeze({
          ...state.passModal,
          [command.field]: command.value,
          error: null
        })
      });

    case "PASS_MODAL_CLOSED":
      return deriveState({
        ...state,
        passModal: null
      });

    case "GRANT_MUTATION_STARTED":
      return deriveState({
        ...state,
        grants: Object.freeze({ ...state.grants, saving: true, error: null }),
        passModal: state.passModal ? Object.freeze({ ...state.passModal, error: null }) : null
      });

    case "GRANT_MUTATION_SUCCEEDED":
      return deriveState({
        ...state,
        grants: Object.freeze({
          loading: false,
          saving: false,
          items: Object.freeze(Array.isArray(command.grants) ? command.grants : state.grants.items),
          error: null
        }),
        passModal: command.closeModal ? null : state.passModal
      });

    case "GRANT_MUTATION_FAILED":
      return deriveState({
        ...state,
        grants: Object.freeze({
          ...state.grants,
          saving: false,
          error: state.passModal ? state.grants.error : command.error || "Failed to update pass"
        }),
        passModal: state.passModal
          ? Object.freeze({ ...state.passModal, error: command.error || "Failed to save pass" })
          : null
      });

    case "TOAST_SHOWN":
      return deriveState({
        ...state,
        toast: Object.freeze({ id: command.id, message: command.message })
      });

    case "TOAST_CLEARED":
      if (state.toast && command.id !== undefined && state.toast.id !== command.id) {
        return state;
      }
      return deriveState({
        ...state,
        toast: null
      });

    default:
      return state;
  }
}

export function createStore(initialState) {
  let current = initialState;
  const listeners = new Set();

  return {
    getSnapshot() {
      return current;
    },
    dispatch(command) {
      const next = reduceState(current, command);
      if (next !== current) {
        current = next;
        for (const listener of listeners) {
          listener(current);
        }
      }
      return current;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}
