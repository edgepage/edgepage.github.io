const DOMAIN_LABEL_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;

export function isValidIPv4(input) {
  const parts = input.split(".");
  if (parts.length !== 4) return false;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return false;
    if (part.length > 1 && part.startsWith("0")) return false;
    const n = Number(part);
    if (n < 0 || n > 255) return false;
  }
  return true;
}

export function isValidIPv6(input) {
  if (!input || input.includes(".") || input.includes("%")) return false;
  const doubleColonParts = input.split("::");
  if (doubleColonParts.length > 2) return false;

  const parseSide = (side) => {
    if (!side) return [];
    const groups = side.split(":");
    for (const g of groups) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
    }
    return groups;
  };

  if (doubleColonParts.length === 1) {
    const groups = parseSide(doubleColonParts[0]);
    return Boolean(groups && groups.length === 8);
  }

  const left = parseSide(doubleColonParts[0]);
  const right = parseSide(doubleColonParts[1]);
  if (!left || !right) return false;
  return left.length + right.length < 8;
}

export function isValidHostname(input) {
  if (!input || input.length > 253) return false;
  if (isValidIPv4(input) || isValidIPv6(input)) return true;
  const labels = input.split(".");
  for (const label of labels) {
    if (!DOMAIN_LABEL_RE.test(label)) return false;
  }
  return true;
}

export function classifyHost(input) {
  if (isValidIPv6(input)) return "ipv6";
  if (isValidIPv4(input)) return "ipv4";
  return "domain";
}

export function formatEndpointHost(host, isIPv6) {
  return isIPv6 ? `[${host}]` : host;
}

export function parseEndpointSpec(rawSpec) {
  const s = rawSpec.trim();
  if (!s) return { ok: false, reason: "Empty address" };

  let host;
  let port = 443;
  let isIPv6 = false;

  if (s.startsWith("[")) {
    const closeIdx = s.indexOf("]");
    if (closeIdx === -1) return { ok: false, reason: "Missing closing ]" };
    host = s.slice(1, closeIdx);
    if (!isValidIPv6(host)) return { ok: false, reason: "Invalid IPv6 address" };
    isIPv6 = true;

    const rest = s.slice(closeIdx + 1);
    if (rest) {
      if (!rest.startsWith(":") || !/^\d+$/.test(rest.slice(1))) {
        return { ok: false, reason: "Invalid port" };
      }
      port = Number(rest.slice(1));
    }
  } else {
    const colonCount = (s.match(/:/g) || []).length;
    if (colonCount > 1) {
      if (!isValidIPv6(s)) return { ok: false, reason: "Invalid IPv6 address" };
      host = s;
      isIPv6 = true;
    } else if (colonCount === 1) {
      const idx = s.lastIndexOf(":");
      host = s.slice(0, idx);
      const portStr = s.slice(idx + 1);
      if (!/^\d+$/.test(portStr)) return { ok: false, reason: "Port must be numeric" };
      port = Number(portStr);
    } else {
      host = s;
    }
  }

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false, reason: "Port must be 1–65535" };
  }

  if (!isIPv6 && !isValidHostname(host)) {
    return { ok: false, reason: "Invalid IP or hostname" };
  }

  return { ok: true, host, port, isIPv6 };
}

export function parsePreferredLines(rawText) {
  const text = typeof rawText === "string" ? rawText : "";
  const lines = text.split(/\r?\n/);
  const entries = [];
  const errors = [];

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw) continue;

    const hashIdx = raw.indexOf("#");
    const addrPart = (hashIdx === -1 ? raw : raw.slice(0, hashIdx)).trim();
    const remark = hashIdx === -1 ? "" : raw.slice(hashIdx + 1).trim();

    if (!addrPart) {
      errors.push({ line: i + 1, raw, reason: "Missing host" });
      continue;
    }

    const parsed = parseEndpointSpec(addrPart);
    if (!parsed.ok) {
      errors.push({ line: i + 1, raw, reason: parsed.reason });
      continue;
    }

    entries.push(
      Object.freeze({
        line: i + 1,
        host: parsed.host,
        port: parsed.port,
        isIPv6: parsed.isIPv6,
        kind: parsed.isIPv6 ? "ipv6" : isValidIPv4(parsed.host) ? "ipv4" : "domain",
        remark
      })
    );
  }

  return Object.freeze({
    entries: Object.freeze(entries),
    errors: Object.freeze(errors)
  });
}
