import { classifyHost, formatEndpointHost, isValidHostname, isValidIPv6 } from "./address.js";

const TEXT_ENCODER = new TextEncoder();

export function encodeUtf8Base64(str) {
  if (!str) return "";
  const bytes = TEXT_ENCODER.encode(str);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function resolveEffectiveWsPath(serverWsPath) {
  if (typeof serverWsPath !== "string") return "/relay";
  const trimmed = serverWsPath.trim();
  if (!trimmed) return "/relay";
  const withSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  if (withSlash.length > 1 && withSlash.endsWith("/")) {
    return withSlash.replace(/\/+$/, "") || "/";
  }
  return withSlash;
}

function makeNodeTag(prefix, customName, protoLabel, transportLabel, index, totalCount) {
  const protoTag = `${protoLabel}-${transportLabel}`;
  if (customName) {
    const base = prefix ? `${prefix}-${customName}` : customName;
    return `${base}-${protoTag}`;
  }
  const suffix = totalCount > 1 ? `-${index + 1}` : "";
  return prefix ? `${prefix}-${protoTag}${suffix}` : `${protoTag}${suffix}`;
}

export function compileNodes(serverFacts, options) {
  const host = (serverFacts?.host || "").trim();
  const effectiveWsPath = resolveEffectiveWsPath(serverFacts?.wsPath);

  if (!host) {
    return Object.freeze({
      nodes: Object.freeze([]),
      plainText: "",
      base64Feed: "",
      effectiveWsPath
    });
  }

  const rawEntries =
    Array.isArray(options?.entries) && options.entries.length > 0
      ? options.entries
      : isValidHostname(host)
        ? [
            {
              line: 0,
              host,
              port: 443,
              isIPv6: isValidIPv6(host),
              remark: "",
              sourceId: "default",
              sourcePrefix: ""
            }
          ]
        : [];

  const useProtocolA = options?.useProtocolA !== false;
  const useProtocolB = options?.useProtocolB !== false;
  const useXhttp = Boolean(options?.useXhttp);
  const useWs = Boolean(options?.useWs);
  const enable0Rtt = options?.enable0Rtt !== false;
  const allowKind = {
    ipv4: options?.useIpv4 !== false,
    ipv6: options?.useIpv6 !== false,
    domain: options?.useDomain !== false
  };
  const allowedSources = Array.isArray(options?.allowedSources) ? options.allowedSources : null;

  const entries = rawEntries.filter(
    (entry) =>
      allowKind[entry.kind || classifyHost(entry.host)] !== false &&
      (!allowedSources || (entry.sourceId && allowedSources.includes(entry.sourceId)))
  );

  const encodedHost = encodeURIComponent(host);
  const encodedXhttpPath = encodeURIComponent(effectiveWsPath);
  const encodedWsPath = encodeURIComponent(enable0Rtt ? `${effectiveWsPath}?ed=2048` : effectiveWsPath);

  const includeA = options?.placeholderMode
    ? useProtocolA
    : Boolean(useProtocolA && (options?.uuid || (serverFacts.hasProtocolA && serverFacts.uuid)));
  const includeB = options?.placeholderMode
    ? useProtocolB
    : Boolean(useProtocolB && (options?.token || (serverFacts.hasProtocolB && serverFacts.token)));
  const credA = options?.placeholderMode
    ? "__CRED_A__"
    : encodeURIComponent(options?.uuid || serverFacts.uuid || "");
  const credB = options?.placeholderMode
    ? "__CRED_B__"
    : encodeURIComponent(options?.token || serverFacts.token || "");

  const nodes = [];

  for (let idx = 0; idx < entries.length; idx++) {
    const entry = entries[idx];
    const connectHost = formatEndpointHost(entry.host, entry.isIPv6);
    const port = entry.port || 443;
    const remark = entry.remark || "";
    const addrKind = entry.kind || classifyHost(entry.host);
    const sourceId = entry.sourceId || "";
    const entryPrefix = typeof entry.sourcePrefix === "string" ? entry.sourcePrefix.trim() : "";

    if (includeA) {
      if (useXhttp) {
        const label = makeNodeTag(entryPrefix, remark, "VLESS", "XHTTP", idx, entries.length);
        const uri =
          `vless://${credA}@${connectHost}:${port}` +
          `?encryption=none&security=tls&sni=${encodedHost}&type=xhttp&mode=stream-one` +
          `&host=${encodedHost}&path=${encodedXhttpPath}#${encodeURIComponent(label)}`;
        nodes.push(
          Object.freeze({ id: `A-xhttp-${idx}`, protocol: "A", transport: "xhttp", addrKind, sourceId, label, uri })
        );
      }
      if (useWs) {
        const label = makeNodeTag(entryPrefix, remark, "VLESS", "WS", idx, entries.length);
        const uri =
          `vless://${credA}@${connectHost}:${port}` +
          `?encryption=none&security=tls&sni=${encodedHost}&type=ws` +
          `&host=${encodedHost}&path=${encodedWsPath}#${encodeURIComponent(label)}`;
        nodes.push(
          Object.freeze({ id: `A-ws-${idx}`, protocol: "A", transport: "ws", addrKind, sourceId, label, uri })
        );
      }
    }

    if (includeB) {
      if (useXhttp) {
        const label = makeNodeTag(entryPrefix, remark, "Trojan", "XHTTP", idx, entries.length);
        const uri =
          `trojan://${credB}@${connectHost}:${port}` +
          `?security=tls&sni=${encodedHost}&type=xhttp&mode=stream-one` +
          `&host=${encodedHost}&path=${encodedXhttpPath}#${encodeURIComponent(label)}`;
        nodes.push(
          Object.freeze({ id: `B-xhttp-${idx}`, protocol: "B", transport: "xhttp", addrKind, sourceId, label, uri })
        );
      }
      if (useWs) {
        const label = makeNodeTag(entryPrefix, remark, "Trojan", "WS", idx, entries.length);
        const uri =
          `trojan://${credB}@${connectHost}:${port}` +
          `?security=tls&sni=${encodedHost}&type=ws` +
          `&host=${encodedHost}&path=${encodedWsPath}#${encodeURIComponent(label)}`;
        nodes.push(
          Object.freeze({ id: `B-ws-${idx}`, protocol: "B", transport: "ws", addrKind, sourceId, label, uri })
        );
      }
    }
  }

  const plainText = nodes.map((n) => n.uri).join("\n");
  return Object.freeze({
    nodes: Object.freeze(nodes),
    plainText,
    base64Feed: options?.placeholderMode ? "" : encodeUtf8Base64(plainText),
    effectiveWsPath
  });
}

const TEMPLATE_ADDR_TAG = Object.freeze({
  ipv4: "v4",
  ipv6: "v6",
  domain: "dom"
});

export function compileFeedTemplate(serverFacts, options) {
  const result = compileNodes(serverFacts, {
    ...options,
    useProtocolA: true,
    useProtocolB: true,
    useXhttp: true,
    useWs: true,
    useIpv4: true,
    useIpv6: true,
    useDomain: true,
    enable0Rtt: true,
    placeholderMode: true
  });
  return result.nodes
    .map(
      (n) =>
        `${n.protocol}:${n.transport === "xhttp" ? "post" : "ws"}:${TEMPLATE_ADDR_TAG[n.addrKind]}${
          n.sourceId && /^[A-Za-z0-9_-]{1,32}$/.test(n.sourceId) ? `:${n.sourceId}` : ""
        }|${n.uri}`
    )
    .join("\n");
}

export function filterNodes(nodes, filters) {
  const protocol = filters?.protocol || "all";
  const transport = filters?.transport || "all";
  return Object.freeze(
    nodes.filter(
      (n) =>
        (protocol === "all" || n.protocol === protocol) &&
        (transport === "all" || n.transport === transport)
    )
  );
}

export function buildFeedUrl(origin, feedToken) {
  if (!origin || !feedToken) return null;
  const normalizedOrigin = origin.replace(/\/+$/, "");
  return `${normalizedOrigin}/feed?token=${encodeURIComponent(feedToken)}`;
}
