import { parsePreferredLines } from "./address.js";
import { buildFeedUrl, compileNodes, filterNodes } from "./compiler.js";

const DEFAULT_FORM = Object.freeze({
  prefix: "",
  preferredText: "",
  useXhttp: true,
  useWs: true,
  enable0Rtt: true
});

function formsEqual(a, b) {
  return (
    a.prefix === b.prefix &&
    a.preferredText === b.preferredText &&
    a.useXhttp === b.useXhttp &&
    a.useWs === b.useWs &&
    a.enable0Rtt === b.enable0Rtt
  );
}

function deriveState(base) {
  const parsedPreferred = parsePreferredLines(base.form.preferredText);
  const compiled = compileNodes(base.server, {
    prefix: base.form.prefix,
    entries: parsedPreferred.entries,
    useXhttp: base.form.useXhttp,
    useWs: base.form.useWs,
    enable0Rtt: base.form.enable0Rtt
  });
  const visibleNodes = filterNodes(compiled.nodes, base.filters);
  const dirty = !formsEqual(base.form, base.savedForm);
  const hasTransport = base.form.useXhttp || base.form.useWs;
  const hasAnyProtocol = Boolean(
    (base.server.hasProtocolA && base.server.uuid) ||
      (base.server.hasProtocolB && base.server.token)
  );
  const canSave =
    !base.saving &&
    parsedPreferred.errors.length === 0 &&
    hasTransport &&
    hasAnyProtocol &&
    compiled.nodes.length > 0;
  const feedUrl = buildFeedUrl(base.origin, base.server.feedToken);

  return Object.freeze({
    ...base,
    parsedPreferred,
    compiled,
    visibleNodes,
    dirty,
    hasTransport,
    hasAnyProtocol,
    canSave,
    feedUrl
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
      configOk: true,
      configError: null,
      relays: Object.freeze([])
    }),
    savedForm: DEFAULT_FORM,
    form: DEFAULT_FORM,
    filters: Object.freeze({ protocol: "all", transport: "all" }),
    saving: false,
    saveError: null,
    configError: null,
    lastSavedAt: null,
    diag: Object.freeze({ loading: false, result: null, error: null }),
    qrTarget: null,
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
        loginError: command.error || "登录失败"
      });

    case "LOGOUT_SUCCEEDED":
      return deriveState({
        ...state,
        auth: "unauthenticated",
        qrTarget: null,
        diag: Object.freeze({ loading: false, result: null, error: null })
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
        configOk: command.server?.configOk !== false,
        configError: command.server?.configError || null,
        relays: Object.freeze(Array.isArray(command.server?.relays) ? command.server.relays : [])
      });

      const rawCfg = command.config;
      const loadedForm = rawCfg
        ? Object.freeze({
            prefix: typeof rawCfg.nodePrefix === "string" ? rawCfg.nodePrefix : "",
            preferredText: Array.isArray(rawCfg.preferredIps) ? rawCfg.preferredIps.join("\n") : "",
            useXhttp: typeof rawCfg.useXhttp === "boolean" ? rawCfg.useXhttp : true,
            useWs: typeof rawCfg.useWs === "boolean" ? rawCfg.useWs : true,
            enable0Rtt: typeof rawCfg.enable0Rtt === "boolean" ? rawCfg.enable0Rtt : true
          })
        : state.savedForm;

      return deriveState({
        ...state,
        server,
        savedForm: loadedForm,
        form: loadedForm,
        configError: null
      });
    }

    case "CONFIG_LOAD_FAILED":
      return deriveState({
        ...state,
        configError: command.error || "加载服务端配置失败"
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
        saveError: command.error || "保存失败"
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
        diag: Object.freeze({ loading: false, result: state.diag.result, error: command.error || "诊断失败" })
      });

    case "QR_SELECTED":
      return deriveState({
        ...state,
        qrTarget: command.target ? Object.freeze({ label: command.target.label, uri: command.target.uri }) : null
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
