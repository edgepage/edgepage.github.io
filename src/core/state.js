import { parsePreferredLines } from "./address.js";
import { buildFeedUrl, compileNodes, filterNodes } from "./compiler.js";
import { summarizeUsage } from "./usage.js";

export const MAX_CONFIG_JSON_BYTES = 131072;
export const MAX_FEED_PAYLOAD_BYTES = 524288;

const TEXT_ENCODER = new TextEncoder();

const DEFAULT_FORM = Object.freeze({
  prefix: "",
  preferredText: "",
  useProtocolA: true,
  useProtocolB: true,
  useXhttp: true,
  useWs: true,
  enable0Rtt: true,
  useIpv4: true,
  useIpv6: true,
  useDomain: true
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
      .filter(Boolean),
    useProtocolA: form.useProtocolA,
    useProtocolB: form.useProtocolB,
    useXhttp: form.useXhttp,
    useWs: form.useWs,
    enable0Rtt: form.enable0Rtt,
    useIpv4: form.useIpv4,
    useIpv6: form.useIpv6,
    useDomain: form.useDomain
  };
}

function deriveState(base) {
  const parsedPreferred = parsePreferredLines(base.form.preferredText);
  const compiled = compileNodes(base.server, {
    prefix: base.form.prefix,
    entries: parsedPreferred.entries,
    useProtocolA: base.form.useProtocolA,
    useProtocolB: base.form.useProtocolB,
    useXhttp: base.form.useXhttp,
    useWs: base.form.useWs,
    enable0Rtt: base.form.enable0Rtt,
    useIpv4: base.form.useIpv4,
    useIpv6: base.form.useIpv6,
    useDomain: base.form.useDomain
  });

  const serverHasA = Boolean(base.server.hasProtocolA && base.server.uuid);
  const serverHasB = Boolean(base.server.hasProtocolB && base.server.token);
  const hasAnyProtocol = serverHasA || serverHasB;
  const activeProtocolA = serverHasA && base.form.useProtocolA;
  const activeProtocolB = serverHasB && base.form.useProtocolB;
  const hasProtocolSelection = activeProtocolA || activeProtocolB;
  const hasTransport = base.form.useXhttp || base.form.useWs;
  const hasAddressSelection = base.form.useIpv4 || base.form.useIpv6 || base.form.useDomain;

  const protoFilter =
    (base.filters.protocol === "A" && !activeProtocolA) ||
    (base.filters.protocol === "B" && !activeProtocolB)
      ? "all"
      : base.filters.protocol;
  const transFilter =
    (base.filters.transport === "xhttp" && !base.form.useXhttp) ||
    (base.filters.transport === "ws" && !base.form.useWs)
      ? "all"
      : base.filters.transport;
  const filters =
    protoFilter === base.filters.protocol && transFilter === base.filters.transport
      ? base.filters
      : Object.freeze({ protocol: protoFilter, transport: transFilter });

  const allFilters = filters.protocol === "all" && filters.transport === "all";
  const visibleNodes = allFilters ? compiled.nodes : filterNodes(compiled.nodes, filters);
  const visiblePlainText = allFilters
    ? compiled.plainText
    : visibleNodes.map((n) => n.uri).join("\n");

  const dirty = !formsEqual(base.form, base.savedForm);

  const configBytes = TEXT_ENCODER.encode(JSON.stringify(buildSaveConfig(base.form), null, 2)).length;
  const feedBytes = compiled.base64Feed.length;
  const payloadLimits = Object.freeze({
    configBytes,
    maxConfigBytes: MAX_CONFIG_JSON_BYTES,
    feedBytes,
    maxFeedBytes: MAX_FEED_PAYLOAD_BYTES,
    configTooLarge: configBytes > MAX_CONFIG_JSON_BYTES,
    feedTooLarge: feedBytes > MAX_FEED_PAYLOAD_BYTES
  });
  const payloadTooLarge = payloadLimits.configTooLarge || payloadLimits.feedTooLarge;

  const canSave =
    !base.saving &&
    base.server.hasKv !== false &&
    parsedPreferred.errors.length === 0 &&
    hasProtocolSelection &&
    hasTransport &&
    hasAddressSelection &&
    compiled.nodes.length > 0 &&
    !payloadTooLarge;
  const feedUrl = buildFeedUrl(base.origin, base.server.feedToken);
  const usageSummary = summarizeUsage(base.usage.data, base.usage.updatedAt ?? 0);

  return Object.freeze({
    ...base,
    filters,
    parsedPreferred,
    compiled,
    visibleNodes,
    visiblePlainText,
    dirty,
    activeProtocolA,
    activeProtocolB,
    hasProtocolSelection,
    hasTransport,
    hasAddressSelection,
    hasAnyProtocol,
    payloadLimits,
    payloadTooLarge,
    canSave,
    feedUrl,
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
      feedToken: "",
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
    configError: null,
    lastSavedAt: null,
    diag: Object.freeze({ loading: false, result: null, error: null }),
    usage: Object.freeze({ loading: false, data: null, error: null, updatedAt: null }),
    qrTarget: null,
    endpointsModalOpen: false,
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
        configError: null,
        qrTarget: null,
        endpointsModalOpen: false,
        diag: Object.freeze({ loading: false, result: null, error: null }),
        usage: Object.freeze({ loading: false, data: null, error: null, updatedAt: null })
      });

    case "CONFIG_LOADED": {
      const server = Object.freeze({
        host: command.server?.host || "",
        wsPath: command.server?.wsPath ?? null,
        uuid: command.server?.uuid || "",
        token: command.server?.token || "",
        feedToken: command.server?.feedToken || "",
        hasProtocolA: Boolean(command.server?.hasProtocolA),
        hasProtocolB: Boolean(command.server?.hasProtocolB),
        hasKv: command.server?.hasKv !== false,
        hasUsage: Boolean(command.server?.hasUsage),
        configOk: command.server?.configOk !== false,
        configError: command.server?.configError || null,
        relays: Object.freeze(Array.isArray(command.server?.relays) ? command.server.relays : [])
      });

      const rawCfg = command.config;
      const boolOrTrue = (key) => (typeof rawCfg[key] === "boolean" ? rawCfg[key] : true);
      const loadedForm = rawCfg
        ? Object.freeze({
            prefix: typeof rawCfg.nodePrefix === "string" ? rawCfg.nodePrefix : "",
            preferredText: Array.isArray(rawCfg.preferredIps) ? rawCfg.preferredIps.join("\n") : "",
            useProtocolA: boolOrTrue("useProtocolA"),
            useProtocolB: boolOrTrue("useProtocolB"),
            useXhttp: boolOrTrue("useXhttp"),
            useWs: boolOrTrue("useWs"),
            enable0Rtt: boolOrTrue("enable0Rtt"),
            useIpv4: boolOrTrue("useIpv4"),
            useIpv6: boolOrTrue("useIpv6"),
            useDomain: boolOrTrue("useDomain")
          })
        : state.savedForm;

      return deriveState({
        ...state,
        server,
        savedForm: loadedForm,
        form: loadedForm,
        configLoaded: true,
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
