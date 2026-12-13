const DOMAIN_LABEL_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;
const NUMERIC_OR_HEX_LABEL_RE = /^(?:0x[0-9a-f]+|\d+)$/i;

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
  // Reject non-canonical numeric/hex/octal IPv4 forms (e.g., 0177.0.0.1, 0x7f.0.0.1, 127.1, 2130706433).
  if (NUMERIC_OR_HEX_LABEL_RE.test(labels[labels.length - 1])) return false;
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

function expandIPv6Words(input) {
  const parts = input.split("::");
  const left = parts[0] ? parts[0].split(":") : [];
  const right = parts.length === 2 && parts[1] ? parts[1].split(":") : [];
  const groups =
    parts.length === 2
      ? [...left, ...Array(8 - (left.length + right.length)).fill("0"), ...right]
      : left;
  if (groups.length !== 8) return null;
  return groups.map((g) => parseInt(g, 16));
}

export function canonicalizeEndpointHost(host, isIPv6) {
  if (!isIPv6) return String(host || "").toLowerCase();
  const words = expandIPv6Words(host);
  return words ? words.map((w) => w.toString(16)).join(":") : String(host || "").toLowerCase();
}

function isUnusableIPv6(input) {
  const words = expandIPv6Words(input);
  if (!words) return false;
  const prefixZero5 = words[0] === 0 && words[1] === 0 && words[2] === 0 && words[3] === 0 && words[4] === 0;
  if (!prefixZero5) return false;
  // Unspecified (::) and loopback (::1)
  if (words[5] === 0 && words[6] === 0 && (words[7] === 0 || words[7] === 1)) {
    return true;
  }
  // IPv4-compatible (::/96) and IPv4-mapped (::ffff:0:0/96) carrying 0.0.0.0/8 or 127.0.0.0/8
  if (words[5] === 0 || words[5] === 0xffff) {
    const hiOctet = (words[6] >> 8) & 0xff;
    return hiOctet === 0 || hiOctet === 127;
  }
  return false;
}

function isUnusableEndpointHost(host, isIPv6) {
  if (isIPv6) {
    return isUnusableIPv6(host);
  }
  if (isValidIPv4(host)) {
    const firstOctet = Number(host.slice(0, host.indexOf(".")));
    return firstOctet === 0 || firstOctet === 127;
  }
  const lower = host.toLowerCase();
  return lower === "localhost" || lower.endsWith(".localhost");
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

  if (isUnusableEndpointHost(host, isIPv6)) {
    return { ok: false, reason: "Unspecified or loopback address" };
  }

  return { ok: true, host, port, isIPv6 };
}

export function parsePreferredLines(rawText) {
  const text = typeof rawText === "string" ? rawText : "";
  const lines = text.split(/\r\n|\r|\n/);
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

const PLACEHOLDER_LABEL_RE = /^(?:n\/a|na|-|--|null|none|unknown)$/i;
const METRIC_CELL_RE = /^\d+(?:\.\d+)?\s*(?:%|ms|s|kb\/s|mb\/s|gb\/s|b\/s)?$/i;

function splitDelimitedRow(line, delimiter) {
  const cells = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function isCsvEndpointCandidate(parsed) {
  return (
    parsed.ok &&
    (parsed.isIPv6 || isValidIPv4(parsed.host) || (parsed.host.includes(".") && /[a-zA-Z]/.test(parsed.host)))
  );
}

function extractCsvLabel(cells, afterIndex) {
  for (let i = cells.length - 1; i > afterIndex; i--) {
    const label = cells[i].replace(/#/g, "").trim();
    if (!label || PLACEHOLDER_LABEL_RE.test(label) || METRIC_CELL_RE.test(label)) {
      continue;
    }
    return label;
  }
  return "";
}

export function importPreferredText(rawText) {
  const text = (typeof rawText === "string" ? rawText : "").replace(/^\uFEFF/, "");
  const lines = text.split(/\r\n|\r|\n/);
  const deduped = [];
  const seenEndpoints = new Set();
  let skippedRows = 0;
  let isCsv = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      skippedRows++;
      continue;
    }

    const hashIdx = line.indexOf("#");
    const addrPart = (hashIdx === -1 ? line : line.slice(0, hashIdx)).trim();
    const explicitRemark = hashIdx === -1 ? "" : line.slice(hashIdx + 1).trim();

    let item = null;
    const direct = addrPart ? parseEndpointSpec(addrPart) : { ok: false };
    if (direct.ok) {
      item = { ...direct, remark: explicitRemark };
    } else {
      const delimiter = line.includes(",") ? "," : line.includes("\t") ? "\t" : line.includes(";") ? ";" : null;
      if (!delimiter) {
        skippedRows++;
        continue;
      }
      isCsv = true;
      const cells = splitDelimitedRow(line, delimiter);
      let epIdx = -1;
      let ep = null;
      for (let i = 0; i < cells.length; i++) {
        if (!cells[i]) continue;
        const parsed = parseEndpointSpec(cells[i]);
        if (isCsvEndpointCandidate(parsed)) {
          epIdx = i;
          ep = parsed;
          break;
        }
      }
      if (!ep) {
        skippedRows++;
        continue;
      }
      item = { ...ep, remark: extractCsvLabel(cells, epIdx) };
    }

    const dedupKey = `${canonicalizeEndpointHost(item.host, item.isIPv6)}:${item.port}`;
    if (seenEndpoints.has(dedupKey)) continue;
    seenEndpoints.add(dedupKey);
    deduped.push(item);
  }

  const remarkCounts = new Map();
  for (const item of deduped) {
    if (item.remark) {
      remarkCounts.set(item.remark, (remarkCounts.get(item.remark) || 0) + 1);
    }
  }

  const remarkSeen = new Map();
  const formattedLines = [];
  const entries = [];

  for (let i = 0; i < deduped.length; i++) {
    const item = deduped[i];
    const baseHost = formatEndpointHost(item.host, item.isIPv6);
    const addr = item.port === 443 ? baseHost : `${baseHost}:${item.port}`;
    let remark = item.remark;
    if (remark && remarkCounts.get(remark) > 1) {
      const seq = (remarkSeen.get(remark) || 0) + 1;
      remarkSeen.set(remark, seq);
      remark = `${remark}-${seq}`;
    }

    formattedLines.push(remark ? `${addr}#${remark}` : addr);
    entries.push(
      Object.freeze({
        line: i + 1,
        host: item.host,
        port: item.port,
        isIPv6: item.isIPv6,
        kind: item.isIPv6 ? "ipv6" : isValidIPv4(item.host) ? "ipv4" : "domain",
        remark
      })
    );
  }

  return Object.freeze({
    text: formattedLines.join("\n"),
    entries: Object.freeze(entries),
    skippedRows,
    isCsv
  });
}

const SAMPLE_IPV4_BUCKETS = [
  { prefixes: ["104.24", "104.25", "104.26", "104.27"], count: 3, minThird: 0, maxThird: 255 },
  {
    prefixes: ["104.16", "104.17", "104.18", "104.19", "104.20", "104.21", "104.22", "104.23"],
    count: 4,
    minThird: 0,
    maxThird: 255
  },
  { prefixes: ["103.21"], count: 1, minThird: 244, maxThird: 244 }
];

const SAMPLE_IPV6_GROUPS = [
  [
    ["2606:4700:0", "V6-SJC"],
    ["2606:4700:1", "V6-SJC"]
  ],
  [["2a06:98c1:3100", "V6-SIN"]],
  [
    ["2606:4700:3035", "V6-AMS"],
    ["2606:4700:3030", "V6-AMS"],
    ["2606:4700:10", "V6-FRA"],
    ["2606:4700:20", "V6-FRA"]
  ]
];

function randInt(min, max, rand) {
  return Math.min(max, min + Math.floor(rand() * (max - min + 1)));
}

function pickDistinct(items, count, rand) {
  const pool = [...items];
  const limit = Math.min(count, pool.length);
  for (let i = 0; i < limit; i++) {
    const j = randInt(i, pool.length - 1, rand);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, limit);
}

export function generateSampleEndpoints({
  useIpv4 = true,
  useIpv6 = true,
  useDomain = true,
  fallbackHost = "",
  rand = Math.random
} = {}) {
  const entries = [];
  const lines = [];

  const pushEntry = (host, isIPv6, remark) => {
    const addr = formatEndpointHost(host, isIPv6);
    lines.push(remark ? `${addr}#${remark}` : addr);
    entries.push(
      Object.freeze({
        line: entries.length + 1,
        host,
        port: 443,
        isIPv6,
        kind: isIPv6 ? "ipv6" : isValidIPv4(host) ? "ipv4" : "domain",
        remark
      })
    );
  };

  if (useIpv4) {
    for (const bucket of SAMPLE_IPV4_BUCKETS) {
      for (const prefix of pickDistinct(bucket.prefixes, bucket.count, rand)) {
        const third = randInt(bucket.minThird, bucket.maxThird, rand);
        const fourth = randInt(1, 254, rand);
        pushEntry(`${prefix}.${third}.${fourth}`, false, `CF-${prefix}`);
      }
    }
  }

  if (useIpv6) {
    for (const group of SAMPLE_IPV6_GROUPS) {
      const [[prefix48, remark]] = pickDistinct(group, 1, rand);
      const subnet = randInt(0, 0xffff, rand).toString(16);
      const iid = randInt(1, 0xffff, rand).toString(16);
      pushEntry(`${prefix48}:${subnet}::${iid}`, true, remark);
    }
  }

  const cleanHost = typeof fallbackHost === "string" ? fallbackHost.trim() : "";
  if (useDomain && cleanHost && isValidHostname(cleanHost)) {
    pushEntry(cleanHost, isValidIPv6(cleanHost), "Fallback");
  }

  return Object.freeze({
    text: lines.join("\n"),
    entries: Object.freeze(entries)
  });
}

export function mergePreferredTexts(existingText, incomingText, mode = "replace") {
  const incomingLines = (typeof incomingText === "string" ? incomingText : "")
    .split(/\r\n|\r|\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (mode !== "append") {
    return Object.freeze({
      text: incomingLines.join("\n"),
      addedCount: incomingLines.length
    });
  }

  const existingLines = (typeof existingText === "string" ? existingText : "")
    .split(/\r\n|\r|\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (existingLines.length === 0) {
    return Object.freeze({
      text: incomingLines.join("\n"),
      addedCount: incomingLines.length
    });
  }

  const seen = new Set(
    parsePreferredLines(existingText).entries.map(
      (entry) => `${canonicalizeEndpointHost(entry.host, entry.isIPv6)}:${entry.port}`
    )
  );
  const appended = [];

  for (const line of incomingLines) {
    const parsed = parsePreferredLines(line).entries[0];
    if (!parsed) continue;
    const key = `${canonicalizeEndpointHost(parsed.host, parsed.isIPv6)}:${parsed.port}`;
    if (seen.has(key)) continue;
    seen.add(key);
    appended.push(line);
  }

  return Object.freeze({
    text: [...existingLines, ...appended].join("\n"),
    addedCount: appended.length
  });
}
