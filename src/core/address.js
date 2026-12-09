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

export function formatEndpointHost(host, isIPv6) {
  return isIPv6 ? `[${host}]` : host;
}

export function parseEndpointSpec(rawSpec) {
  const s = rawSpec.trim();
  if (!s) return { ok: false, reason: "地址为空" };

  let host;
  let port = 443;
  let isIPv6 = false;

  if (s.startsWith("[")) {
    const closeIdx = s.indexOf("]");
    if (closeIdx === -1) return { ok: false, reason: "缺少 IPv6 右括号 ]" };
    host = s.slice(1, closeIdx);
    if (!isValidIPv6(host)) return { ok: false, reason: "无效的 IPv6 地址" };
    isIPv6 = true;

    const rest = s.slice(closeIdx + 1);
    if (rest) {
      if (!rest.startsWith(":") || !/^\d+$/.test(rest.slice(1))) {
        return { ok: false, reason: "端口格式无效" };
      }
      port = Number(rest.slice(1));
    }
  } else {
    const colonCount = (s.match(/:/g) || []).length;
    if (colonCount > 1) {
      if (!isValidIPv6(s)) return { ok: false, reason: "无效的 IPv6 地址" };
      host = s;
      isIPv6 = true;
    } else if (colonCount === 1) {
      const idx = s.lastIndexOf(":");
      host = s.slice(0, idx);
      const portStr = s.slice(idx + 1);
      if (!/^\d+$/.test(portStr)) return { ok: false, reason: "端口必须为数字" };
      port = Number(portStr);
    } else {
      host = s;
    }
  }

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false, reason: "端口范围须为 1-65535" };
  }

  if (!isIPv6 && !isValidHostname(host)) {
    return { ok: false, reason: "无效的 IP 或域名" };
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
      errors.push({ line: i + 1, raw, reason: "缺少地址部分" });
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
        remark
      })
    );
  }

  return Object.freeze({
    entries: Object.freeze(entries),
    errors: Object.freeze(errors)
  });
}
