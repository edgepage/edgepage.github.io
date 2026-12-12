import { parsePreferredLines } from "./address.js";
import { compileFeedTemplate, compileNodes, filterNodes } from "./compiler.js";
import { summarizeUsage } from "./usage.js";

export const MAX_CONFIG_JSON_BYTES = 131072;
export const MAX_FEED_PAYLOAD_BYTES = 524288;

export const PASS_DURATION_SECONDS = Object.freeze({
  "7d": 7 * 86400,
  "30d": 30 * 86400,
  "1y": 365 * 86400,
  permanent: 0
});

const TEXT_ENCODER = new TextEncoder();

const DEFAULT_FORM = Object.freeze({
  prefix: "",
  preferredText: ""
});

const FORM_KEYS = Object.keys(DEFAULT_FORM);

function formsEqual(a, b) {
  return FORM_KEYS.every((k) => a[k] === b[k]);
}

export function buildSaveConfig(form) {
  return {
    nodePrefix: form.prefix.trim(),
    preferredIps: form.preferredText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
  };
}

function buildGrantCompileOptions(grant, baseOpts) {
  const allowedTransports = Array.isArray(grant?.allowTransports) ? grant.allowTransports : null;
  const allowedAddrs = Array.isArray(grant?.allowAddresses) ? grant.allowAddresses : null;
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
    useDomain: !allowedAddrs || allowedAddrs.includes("domain")
  };
}

export function compileGrantDirectLinks(serverFacts, form, grant) {
  if (!grant) return Object.freeze({ nodes: Object.freeze([]), plainText: "" });
  const parsedPreferred = parsePreferredLines(form?.preferredText || "");
  const result = compileNodes(
    serverFacts,
    buildGrantCompileOptions(grant, {
      prefix: form?.prefix || "",
      entries: parsedPreferred.entries,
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
    transportMode,
    allowRelay: grant.allowRelay !== false,
    maxPostConcurrent: String(grant.maxPostConcurrent || 0),
    maxWsConcurrent: String(grant.maxWsConcurrent || 0),
    enabled: grant.enabled !== false,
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

  const grant = {
    ...(modal.mode === "edit" && modal.grantId ? { id: modal.grantId } : {}),
    label: String(modal.label || "").trim(),
    enabled: Boolean(modal.enabled),
    allowRelay: Boolean(modal.allowRelay),
    allowTransports,
    allowAddresses,
    maxPostConcurrent: postConc.value,
    maxWsConcurrent: wsConc.value,
    useProtocolA: Boolean(modal.useProtocolA),
    useProtocolB: Boolean(modal.useProtocolB),
    ...(ttlSeconds !== undefined ? { ttlSeconds } : {})
  };

  return { ok: true, body: { action: "upsert", grant } };
}

export function summarizeGrant(grant, nowMs) {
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

function deriveState(base) {
  const parsedPreferred = parsePreferredLines(base.form.preferredText);
  const poolOpts = {
    prefix: base.form.prefix,
    entries: parsedPreferred.entries,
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

  const dirty = !formsEqual(base.form, base.savedForm);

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
    parsedPreferred.errors.length === 0 &&
    compiledTemplate.length > 0 &&
    !payloadTooLarge;
  const usageSummary = summarizeUsage(base.usage.data, base.usage.updatedAt ?? 0);

  return Object.freeze({
    ...base,
    filters,
    parsedPreferred,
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
    server: Object.freeze({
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
    }),
    savedForm: DEFAULT_FORM,
    form: DEFAULT_FORM,
    filters: Object.freeze({ protocol: "all", transport: "all" }),
    saving: false,
    saveError: null,
    configLoaded: false,
    hasPublishedTemplate: false,
    configError: null,
    lastSavedAt: null,
    diag: Object.freeze({ loading: false, result: null, error: null }),
    usage: Object.freeze({ loading: false, data: null, error: null, updatedAt: null }),
    grants: Object.freeze({ loading: false, saving: false, items: Object.freeze([]), error: null }),
    previewGrantId: null,
    qrTarget: null,
    endpointsModalOpen: false,
    passModal: null,
    toast: null
  });
}

export function reduceState(state, command) {
  switch (command.type) {
    case "AUTH_STATUS_LOADED":
      return deriveState({
        ...state,
        auth: command.authenticated ? "authenticated" : "unauthenticated",
        loginError: null
      });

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

    case "LOGOUT_SUCCEEDED":
      return deriveState({
        ...state,
        auth: "unauthenticated",
        configLoaded: false,
        hasPublishedTemplate: false,
        configError: null,
        qrTarget: null,
        endpointsModalOpen: false,
        passModal: null,
        diag: Object.freeze({ loading: false, result: null, error: null }),
        usage: Object.freeze({ loading: false, data: null, error: null, updatedAt: null }),
        grants: Object.freeze({ loading: false, saving: false, items: Object.freeze([]), error: null }),
        previewGrantId: null
      });

    case "CONFIG_LOADED": {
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
        relays: Object.freeze(Array.isArray(command.server?.relays) ? command.server.relays : [])
      });

      const rawCfg = command.config;
      const loadedForm = rawCfg
        ? Object.freeze({
            prefix: typeof rawCfg.nodePrefix === "string" ? rawCfg.nodePrefix : "",
            preferredText: Array.isArray(rawCfg.preferredIps) ? rawCfg.preferredIps.join("\n") : ""
          })
        : state.savedForm;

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

    case "FORM_FIELD_CHANGED":
      return deriveState({
        ...state,
        form: Object.freeze({
          ...state.form,
          [command.field]: command.value
        }),
        saveError: null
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

    case "SAVE_SUCCEEDED":
      return deriveState({
        ...state,
        saving: false,
        saveError: null,
        hasPublishedTemplate: true,
        savedForm: state.form,
        lastSavedAt: command.timestamp || Date.now()
      });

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

    case "ENDPOINTS_MODAL_OPENED":
      return deriveState({
        ...state,
        endpointsModalOpen: true
      });

    case "ENDPOINTS_MODAL_CLOSED":
      return deriveState({
        ...state,
        endpointsModalOpen: false
      });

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
