import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyHost,
  generateSampleEndpoints,
  importPreferredText,
  mergePreferredTexts,
  parsePreferredLines,
  parseEndpointSpec
} from "../src/core/address.js";
import {
  buildFeedUrl,
  compileFeedTemplate,
  compileNodes,
  filterNodes,
  resolveEffectiveWsPath
} from "../src/core/compiler.js";
import { encodeQrMatrix, renderQrData, renderQrSvg } from "../src/core/qr.js";
import {
  buildGrantUpsertPayload,
  buildRelayDeleteList,
  buildRelayMoveList,
  buildRelaySavePayload,
  buildRelayUpsertList,
  buildSaveConfig,
  compileGrantDirectLinks,
  createInitialState,
  createStore,
  MAX_FEED_PAYLOAD_BYTES,
  MAX_RELAYS,
  mergeSourcesPool,
  normalizeRelayItem,
  normalizeRelayList,
  normalizeSourceItem,
  summarizeGrant
} from "../src/core/state.js";
import { summarizeUsage } from "../src/core/usage.js";

test("parseEndpointSpec handles IPv4, domains, ports, bracketed and bare IPv6", () => {
  assert.deepEqual(parseEndpointSpec("104.16.1.1"), {
    ok: true,
    host: "104.16.1.1",
    port: 443,
    isIPv6: false
  });
  assert.deepEqual(parseEndpointSpec("cf.example.com:8443"), {
    ok: true,
    host: "cf.example.com",
    port: 8443,
    isIPv6: false
  });
  assert.deepEqual(parseEndpointSpec("[2606:4700::1]:2096"), {
    ok: true,
    host: "2606:4700::1",
    port: 2096,
    isIPv6: true
  });
  assert.deepEqual(parseEndpointSpec("2606:4700::1"), {
    ok: true,
    host: "2606:4700::1",
    port: 443,
    isIPv6: true
  });
  assert.equal(parseEndpointSpec("104.16.1.1:70000").ok, false);
  assert.equal(parseEndpointSpec("[2606:4700::1").ok, false);
  assert.equal(parseEndpointSpec("bad host").ok, false);

  for (const dead of ["0.0.0.0", "0.1.2.3:8443", "127.0.0.1", "127.0.1.1:443", "::", "[0:0:0:0:0:0:0:1]:443", "localhost", "sub.localhost"]) {
    assert.equal(parseEndpointSpec(dead).ok, false, `Expected unusable host rejected: ${dead}`);
  }
  assert.equal(parseEndpointSpec("192.168.1.10:8443").ok, true);
  assert.equal(importPreferredText("0.0.0.0#Zero\n127.0.0.1#Loop\n[::]#AnyV6\nlocalhost#Local").entries.length, 0);
});

test("parsePreferredLines extracts remarks and tracks line-level errors", () => {
  const parsed = parsePreferredLines(
    [
      "104.16.1.1:8443#香港 节点",
      "",
      "[2606:4700::1]#IPv6节点",
      "#missing-host",
      "bad:port"
    ].join("\n")
  );
  assert.equal(parsed.entries.length, 2);
  assert.equal(parsed.entries[0].host, "104.16.1.1");
  assert.equal(parsed.entries[0].port, 8443);
  assert.equal(parsed.entries[0].kind, "ipv4");
  assert.equal(parsed.entries[0].remark, "香港 节点");
  assert.equal(parsed.entries[1].isIPv6, true);
  assert.equal(parsed.entries[1].kind, "ipv6");
  assert.equal(classifyHost("cf.example.com"), "domain");
  assert.equal(classifyHost("1.1.1.1"), "ipv4");
  assert.equal(classifyHost("2606:4700::1"), "ipv6");
  assert.equal(parsed.errors.length, 2);
  assert.equal(parsed.errors[0].line, 4);
  assert.equal(parsed.errors[1].line, 5);
});

test("importPreferredText extracts CloudflareST CSV endpoints, numbers duplicate colos, skips headers and N/A", () => {
  const csv = [
    "\uFEFFIP 地址,已发送,已接收,丢包率,平均延迟,下载速度(MB/s),地区码",
    "104.17.92.35,4,4,0.00,152.10,12.40,SJC",
    "104.17.91.60,4,4,0.00,158.30,10.20,SJC",
    "104.18.57.143,4,4,0.00,141.00,15.80,LAX",
    "104.19.1.2,4,4,0.00,165.00,8.00,N/A",
    "104.17.92.35,4,4,0.00,152.10,12.40,SJC",
    "2606:4700:3035::ac43:c801,4,4,0.00,150.00,10.00,AMS"
  ].join("\r\n");

  const imported = importPreferredText(csv);
  assert.equal(imported.isCsv, true);
  assert.equal(imported.skippedRows, 1);
  assert.equal(imported.entries.length, 5);
  assert.equal(
    imported.text,
    [
      "104.17.92.35#SJC-1",
      "104.17.91.60#SJC-2",
      "104.18.57.143#LAX",
      "104.19.1.2",
      "[2606:4700:3035::ac43:c801]#AMS"
    ].join("\n")
  );
  assert.equal(parsePreferredLines(imported.text).errors.length, 0);
});

test("importPreferredText ignores numeric-only CSV columns and handles quoted, semicolon, and plain text lists", () => {
  const noColoCsv = [
    "IP Address,Sent,Received,Packet Loss,Average Latency,Download Speed (MB/s)",
    "104.17.92.35,4,4,0.00,1.05,0.00",
    "\"104.17.91.60\",4,4,0.00,1.25,0.00"
  ].join("\n");
  const resNoColo = importPreferredText(noColoCsv);
  assert.equal(resNoColo.isCsv, true);
  assert.equal(resNoColo.text, "104.17.92.35\n104.17.91.60");

  const semiCsv = [
    "No;IP;Latency;Colo",
    "1;104.16.1.1:8443;120ms;HKG",
    "2;[2606:4700::1]:2096;130ms;-"
  ].join("\n");
  const resSemi = importPreferredText(semiCsv);
  assert.equal(resSemi.isCsv, true);
  assert.equal(resSemi.text, "104.16.1.1:8443#HKG\n[2606:4700::1]:2096");

  const plainTxt = [
    "# comment line",
    "104.16.1.1#HK",
    "104.16.1.2#HK",
    "invalid line"
  ].join("\n");
  const resTxt = importPreferredText(plainTxt);
  assert.equal(resTxt.isCsv, false);
  assert.equal(resTxt.skippedRows, 2);
  assert.equal(resTxt.text, "104.16.1.1#HK-1\n104.16.1.2#HK-2");

  const emptyRes = importPreferredText("IP Address,Sent,Received\nnot-an-ip,1,2");
  assert.equal(emptyRes.entries.length, 0);
  assert.equal(emptyRes.text, "");
});

test("generateSampleEndpoints produces diverse high-yield endpoints respecting address toggles and RNG", () => {
  let seed = 0.25;
  const seqRand = () => {
    seed = (seed + 0.37) % 1;
    return seed;
  };

  const full = generateSampleEndpoints({
    useIpv4: true,
    useIpv6: true,
    useDomain: true,
    fallbackHost: "relay.example.com",
    rand: seqRand
  });
  assert.equal(full.entries.length, 12);
  assert.equal(parsePreferredLines(full.text).errors.length, 0);

  const v4Entries = full.entries.filter((e) => e.kind === "ipv4");
  const v6Entries = full.entries.filter((e) => e.kind === "ipv6");
  const domEntries = full.entries.filter((e) => e.kind === "domain");
  assert.equal(v4Entries.length, 8);
  assert.equal(v6Entries.length, 3);
  assert.equal(domEntries.length, 1);
  assert.equal(domEntries[0].host, "relay.example.com");
  assert.equal(domEntries[0].remark, "Fallback");

  // All IPv4 picks occupy distinct /16 prefixes, avoid .0/.255 host octets, and exclude blocked ranges
  const v4Prefixes = new Set(v4Entries.map((e) => e.host.split(".").slice(0, 2).join(".")));
  assert.equal(v4Prefixes.size, 8);
  for (const prefix of v4Prefixes) {
    assert.equal(["188.114", "162.158"].includes(prefix) || prefix.startsWith("172."), false);
  }
  for (const e of v4Entries) {
    const octets = e.host.split(".").map(Number);
    assert.ok(octets[3] >= 1 && octets[3] <= 254);
    if (octets[0] === 103 && octets[1] === 21) {
      assert.equal(octets[2], 244);
    }
  }

  const v4Only = generateSampleEndpoints({
    useIpv4: true,
    useIpv6: false,
    useDomain: false,
    fallbackHost: "relay.example.com",
    rand: () => 0.5
  });
  assert.equal(v4Only.entries.length, 8);
  assert.ok(v4Only.entries.every((e) => e.kind === "ipv4"));

  const none = generateSampleEndpoints({
    useIpv4: false,
    useIpv6: false,
    useDomain: false,
    fallbackHost: "relay.example.com"
  });
  assert.equal(none.entries.length, 0);
  assert.equal(none.text, "");
});

test("mergePreferredTexts handles replace and append deduplication", () => {
  const existing = "104.16.1.1#Custom\n[2606:4700::1]#MyV6";
  const incoming = "104.16.1.1#Duplicate\n104.24.2.2#CF-104.24\n[2606:4700::1]:443#DupV6";

  const replaced = mergePreferredTexts(existing, incoming, "replace");
  assert.equal(replaced.text, incoming);

  const appended = mergePreferredTexts(existing, incoming, "append");
  assert.equal(appended.addedCount, 1);
  assert.equal(appended.text, `${existing}\n104.24.2.2#CF-104.24`);
});

test("compileNodes formats IPv6 brackets, custom ports, UTF-8 remarks, and encoded Trojan tokens", () => {
  const server = {
    host: "relay.example.com",
    wsPath: null,
    uuid: "11111111-2222-4333-8444-555555555555",
    token: "p@ss#word?1",
    hasProtocolA: true,
    hasProtocolB: true
  };
  const parsed = parsePreferredLines("104.16.1.1:8443#香港 节点\n2606:4700::1#V6");
  const compiled = compileNodes(server, {
    entries: parsed.entries.map((entry) => ({ ...entry, sourcePrefix: "ER" })),
    useXhttp: true,
    useWs: true,
    enable0Rtt: true
  });

  assert.equal(compiled.effectiveWsPath, "/relay");
  assert.equal(compiled.nodes.length, 8);

  const vlessXhttp = compiled.nodes[0].uri;
  assert.match(vlessXhttp, /^vless:\/\/11111111-2222-4333-8444-555555555555@104\.16\.1\.1:8443\?/);
  assert.match(vlessXhttp, /type=xhttp&mode=stream-one/);
  assert.ok(vlessXhttp.endsWith("#" + encodeURIComponent("ER-香港 节点-VLESS-XHTTP")));

  const trojanWsV6 = compiled.nodes[7].uri;
  assert.match(trojanWsV6, /^trojan:\/\/p%40ss%23word%3F1@\[2606:4700::1\]:443\?/);
  assert.match(trojanWsV6, /path=%2Frelay%3Fed%3D2048/);

  const decodedFeed = Buffer.from(compiled.base64Feed, "base64").toString("utf8");
  assert.equal(decodedFeed, compiled.plainText);
});

test("filterNodes, resolveEffectiveWsPath, and buildFeedUrl behave deterministically", () => {
  assert.equal(resolveEffectiveWsPath(null), "/relay");
  assert.equal(resolveEffectiveWsPath("custom/"), "/custom");
  assert.equal(buildFeedUrl("https://relay.example/", "a+b"), "https://relay.example/feed?token=a%2Bb");
  assert.equal(buildFeedUrl("https://relay.example", ""), null);

  const sample = [
    { id: "1", protocol: "A", transport: "xhttp", label: "a", uri: "u1" },
    { id: "2", protocol: "B", transport: "ws", label: "b", uri: "u2" }
  ];
  assert.equal(filterNodes(sample, { protocol: "A", transport: "all" }).length, 1);
  assert.equal(filterNodes(sample, { protocol: "all", transport: "ws" }).length, 1);
});

test("encodeQrMatrix and renderQrSvg generate valid finder/timing patterns up to long URIs", () => {
  const longUri =
    "vless://11111111-2222-4333-8444-555555555555@104.16.1.1:443?encryption=none&security=tls&sni=relay.example.com&type=xhttp&mode=stream-one&host=relay.example.com&path=%2Frelay#EdgeRelay-VLESS-XHTTP";
  const qr = encodeQrMatrix(longUri);
  assert.ok(qr);
  assert.ok(qr.version >= 7);
  // Top-left finder pattern center (3,3) is dark, separator (7,0..7) is light
  assert.equal(qr.matrix[3][3], 1);
  assert.equal(qr.matrix[7][3], 0);
  // Dark module at (4 * version + 9, 8)
  assert.equal(qr.matrix[4 * qr.version + 9][8], 1);

  const svg = renderQrSvg(longUri);
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg, /<path d="M/);
});

test("store state transitions are pure, immutable, and derive dirty/canSave flags", () => {
  const store = createStore(createInitialState({ origin: "https://relay.example" }));
  assert.equal(store.getSnapshot().configLoaded, false);
  store.dispatch({ type: "AUTH_STATUS_LOADED", authenticated: true });
  assert.equal(store.getSnapshot().configLoaded, false);
  store.dispatch({
    type: "CONFIG_LOADED",
    server: {
      host: "relay.example",
      wsPath: "/edge",
      uuid: "11111111-2222-4333-8444-555555555555",
      token: "",
      hasProtocolA: true,
      hasProtocolB: false,
      configOk: true,
      relays: []
    },
    config: {
      sources: [{ id: "src_1", name: "HK", kind: "local", enabled: true, prefix: "ER", rawText: "104.16.1.1#HK" }]
    }
  });

  let snap = store.getSnapshot();
  assert.equal(snap.configLoaded, true);
  assert.equal(snap.dirty, false);
  assert.equal(snap.canSave, true);
  assert.equal(snap.form.sources.length, 1);
  assert.equal(snap.form.sources[0].id, "src_1");
  assert.equal(snap.compiled.nodes.length, 2);

  snap = store.dispatch({ type: "SOURCE_TOGGLED", sourceId: "src_1" });
  assert.equal(snap.dirty, true);
  assert.equal(snap.canSave, true);

  snap = store.dispatch({ type: "SOURCE_MODAL_OPENED", source: snap.form.sources[0] });
  assert.equal(snap.sourceModal.mode, "edit");
  store.dispatch({ type: "SOURCE_MODAL_FIELD_CHANGED", field: "rawText", value: "bad:port" });
  snap = store.dispatch({ type: "SOURCE_MODAL_SAVED", nowMs: 1_000 });
  assert.ok(snap.sourceModal?.error);
  assert.equal(snap.form.sources[0].rawText, "104.16.1.1#HK");

  snap = store.dispatch({ type: "LOGOUT_SUCCEEDED" });
  assert.equal(snap.sourceModal, null);
});

test("store derives visiblePlainText for filters and enforces backend template limits", () => {
  const store = createStore(createInitialState({ origin: "https://relay.example" }));
  store.dispatch({
    type: "CONFIG_LOADED",
    server: {
      host: "relay.example",
      wsPath: "/edge",
      uuid: "11111111-2222-4333-8444-555555555555",
      token: "tok",
      feedToken: "feed-tk",
      hasProtocolA: true,
      hasProtocolB: true,
      configOk: true,
      relays: []
    },
    config: {
      sources: [{ id: "src_1", name: "HK", kind: "local", enabled: true, prefix: "ER", rawText: "104.16.1.1#HK" }]
    }
  });

  let snap = store.dispatch({ type: "FILTER_CHANGED", field: "protocol", value: "B" });
  assert.equal(snap.visibleNodes.length, 2);
  assert.ok(snap.visiblePlainText.startsWith("trojan://"));
  assert.equal(snap.visiblePlainText.includes("vless://"), false);

  const manyLines = Array.from({ length: 1000 }, (_, i) => `104.16.${Math.floor(i / 250)}.${(i % 250) + 1}#Node${i}`).join("\n");
  store.dispatch({ type: "SOURCE_MODAL_OPENED", source: snap.form.sources[0] });
  store.dispatch({ type: "SOURCE_MODAL_FIELD_CHANGED", field: "rawText", value: manyLines });
  snap = store.dispatch({ type: "SOURCE_MODAL_SAVED", nowMs: 2_000 });
  assert.equal(snap.compiled.nodes.length, 4000);
  assert.ok(snap.payloadLimits.templateBytes > MAX_FEED_PAYLOAD_BYTES);
  assert.equal(snap.payloadTooLarge, true);
  assert.equal(snap.canSave, false);

  const cfg = buildSaveConfig(snap.form);
  assert.equal(cfg.sources.length, 1);
  assert.equal(cfg.sources[0].rawText.split("\n").length, 1000);
  assert.equal("nodePrefix" in cfg, false);
  assert.equal("preferredIps" in cfg, false);
});

test("compileGrantDirectLinks scopes nodes to grant rules and Pool Preview reflects root env", () => {
  const store = createStore(createInitialState({ origin: "https://relay.example" }));
  store.dispatch({
    type: "CONFIG_LOADED",
    server: {
      host: "relay.example",
      wsPath: "/edge",
      uuid: "11111111-2222-4333-8444-555555555555",
      token: "tok",
      hasProtocolA: true,
      hasProtocolB: true,
      hasKv: true,
      configOk: true,
      relays: []
    },
    config: {
      sources: [
        {
          id: "src_1",
          name: "Mix",
          kind: "local",
          enabled: true,
          prefix: "ER",
          rawText: "104.16.1.1#V4\n[2606:4700::1]#V6\ncf.example.com#DOM"
        }
      ]
    }
  });

  let snap = store.getSnapshot();
  assert.equal(snap.compiled.nodes.length, 12);

  const guestGrant = {
    id: "g-guest",
    label: "Guest",
    enabled: true,
    expiresAt: 0,
    allowRelay: false,
    allowTransports: ["post"],
    allowAddresses: ["ipv4"],
    hasProtocolA: true,
    hasProtocolB: false,
    uuid: "22222222-3333-4444-8555-666666666666",
    token: null,
    feedToken: "feed-guest"
  };

  const guestLinks = compileGrantDirectLinks(snap.server, snap.form, guestGrant);
  assert.equal(guestLinks.nodes.length, 1);
  assert.ok(guestLinks.plainText.includes("22222222-3333-4444-8555-666666666666"));
  assert.ok(guestLinks.plainText.includes("@104.16.1.1:443"));

  // Unbound KV blocks saving even when all pool fields are valid
  store.dispatch({
    type: "CONFIG_LOADED",
    server: {
      host: "relay.example",
      uuid: "11111111-2222-4333-8444-555555555555",
      hasProtocolA: true,
      hasKv: false
    },
    config: null
  });
  assert.equal(store.getSnapshot().server.hasKv, false);
  assert.equal(store.getSnapshot().compiled.nodes.length > 0, true);
  assert.equal(store.getSnapshot().canSave, false);
});

test("summarizeUsage and store usage transitions compute quota percentages, tiers, and reset window", () => {
  assert.equal(summarizeUsage(null, 0), null);
  assert.equal(summarizeUsage({ configured: false }, 0), null);

  const nowMs = Date.UTC(2026, 11, 9, 8, 0, 0);
  const summary = summarizeUsage(
    {
      configured: true,
      workers: 9670,
      pages: 10900,
      errors: 12,
      total: 20570,
      max: 100000,
      resetAt: "2026-12-10T00:00:00.000Z"
    },
    nowMs
  );
  assert.equal(summary.remaining, 79430);
  assert.equal(summary.tier, "ok");
  assert.equal(summary.statusLabel, "Healthy");
  assert.equal(summary.resetInMs, 16 * 3600 * 1000);
  assert.ok(Math.abs(summary.usedPct - 20.57) < 0.001);
  assert.ok(Math.abs(summary.errorRate - (12 / 9670) * 100) < 0.001);

  const warn = summarizeUsage({ configured: true, workers: 75000, pages: 0, max: 100000 }, nowMs);
  assert.equal(warn.tier, "warn");
  assert.equal(warn.statusLabel, "Elevated");

  const danger = summarizeUsage({ configured: true, workers: 95000, pages: 5000, max: 100000 }, nowMs);
  assert.equal(danger.tier, "danger");
  assert.equal(danger.statusLabel, "Near limit");
  assert.equal(danger.remaining, 0);

  const store = createStore(createInitialState({ origin: "https://relay.example" }));
  store.dispatch({
    type: "CONFIG_LOADED",
    server: { host: "relay.example", hasProtocolA: true, uuid: "u", hasUsage: true },
    config: null
  });
  assert.equal(store.getSnapshot().server.hasUsage, true);
  store.dispatch({ type: "USAGE_STARTED" });
  assert.equal(store.getSnapshot().usage.loading, true);
  const snap = store.dispatch({
    type: "USAGE_SUCCEEDED",
    data: { configured: true, workers: 1200, pages: 300, errors: 0, total: 1500, max: 100000 },
    nowMs
  });
  assert.equal(snap.usage.loading, false);
  assert.equal(snap.usageSummary.total, 1500);
  assert.equal(snap.usageSummary.remaining, 98500);
});

test("compileFeedTemplate compiles source-tagged neutral placeholders across protocols and transports", () => {
  const tpl = compileFeedTemplate(
    { host: "edge.example", wsPath: "/relay", hasProtocolA: true, hasProtocolB: false },
    {
      entries: [
        { host: "104.16.1.1", port: 443, isIPv6: false, kind: "ipv4", remark: "SJC", sourceId: "src_1", sourcePrefix: "VIP" },
        { host: "edge.example", port: 443, isIPv6: false, kind: "domain", remark: "DOM" }
      ]
    }
  );
  const lines = tpl.split("\n");
  assert.equal(lines.length, 8);
  assert.ok(lines[0].startsWith("A:post:v4:src_1|vless://__CRED_A__@104.16.1.1:443"));
  assert.ok(lines[0].includes("#VIP-SJC-VLESS-XHTTP"));
  assert.ok(lines[1].startsWith("A:ws:v4:src_1|vless://__CRED_A__@104.16.1.1:443"));
  assert.ok(lines[2].startsWith("B:post:v4:src_1|trojan://__CRED_B__@104.16.1.1:443"));
  assert.ok(lines[3].startsWith("B:ws:v4:src_1|trojan://__CRED_B__@104.16.1.1:443"));
  assert.ok(lines[4].startsWith("A:post:dom|vless://__CRED_A__@edge.example:443"));
});

test("buildGrantUpsertPayload, summarizeGrant, and pass modal state transitions behave cleanly", () => {
  const store = createStore(createInitialState({ origin: "https://edge.example" }));
  store.dispatch({
    type: "CONFIG_LOADED",
    server: { host: "edge.example", hasProtocolA: true, uuid: "u", hasKv: true },
    config: null
  });
  assert.equal(store.getSnapshot().hasPublishedTemplate, false);
  assert.ok(store.getSnapshot().compiledTemplate.includes("__CRED_A__"));

  // Open create modal, inspect 64/16 defaults, customize fields, and validate payload
  store.dispatch({ type: "PASS_MODAL_OPENED", grant: null });
  assert.equal(store.getSnapshot().passModal.maxPostConcurrent, "64");
  assert.equal(store.getSnapshot().passModal.maxWsConcurrent, "16");
  store.dispatch({ type: "PASS_MODAL_FIELD_CHANGED", field: "label", value: "Alice" });
  store.dispatch({ type: "PASS_MODAL_FIELD_CHANGED", field: "durationPreset", value: "custom" });
  store.dispatch({ type: "PASS_MODAL_FIELD_CHANGED", field: "customDays", value: "90" });
  store.dispatch({ type: "PASS_MODAL_FIELD_CHANGED", field: "useIpv6", value: false });
  store.dispatch({ type: "PASS_MODAL_FIELD_CHANGED", field: "allowRelay", value: false });
  store.dispatch({ type: "PASS_MODAL_FIELD_CHANGED", field: "maxPostConcurrent", value: "32" });
  store.dispatch({ type: "PASS_MODAL_FIELD_CHANGED", field: "maxWsConcurrent", value: "8" });

  const built = buildGrantUpsertPayload(store.getSnapshot().passModal);
  assert.equal(built.ok, true);
  assert.deepEqual(built.body, {
    action: "upsert",
    grant: {
      label: "Alice",
      enabled: true,
      allowRelay: false,
      allowTransports: ["post"],
      allowAddresses: ["ipv4", "domain"],
      allowSources: null,
      maxPostConcurrent: 32,
      maxWsConcurrent: 8,
      useProtocolA: true,
      useProtocolB: false,
      ttlSeconds: 90 * 86400
    }
  });

  // Invalid custom days fails cleanly
  store.dispatch({ type: "PASS_MODAL_FIELD_CHANGED", field: "customDays", value: "0" });
  assert.equal(buildGrantUpsertPayload(store.getSnapshot().passModal).ok, false);

  // Edit mode defaults to keep expiry and loads allowAddresses
  const existingGrant = {
    id: "g_123",
    label: "Alice",
    enabled: true,
    expiresAt: 1_800_000_000_000,
    allowRelay: false,
    allowTransports: ["post"],
    allowAddresses: ["ipv4", "domain"],
    maxPostConcurrent: 32,
    maxWsConcurrent: 8,
    hasProtocolA: true,
    hasProtocolB: false,
    feedToken: "feed_abc"
  };
  store.dispatch({ type: "PASS_MODAL_OPENED", grant: existingGrant });
  assert.equal(store.getSnapshot().passModal.useIpv6, false);
  const editBuilt = buildGrantUpsertPayload(store.getSnapshot().passModal);
  assert.equal(editBuilt.ok, true);
  assert.equal("ttlSeconds" in editBuilt.body.grant, false);
  assert.equal(editBuilt.body.grant.id, "g_123");
  assert.deepEqual(editBuilt.body.grant.allowAddresses, ["ipv4", "domain"]);

  // summarizeGrant derives status & badges
  const nowMs = 1_800_000_000_000 - 3 * 86400 * 1000;
  const activeSummary = summarizeGrant(existingGrant, nowMs);
  assert.equal(activeSummary.statusTier, "ok");
  assert.equal(activeSummary.statusLabel, "Active");
  assert.equal(activeSummary.expiryLabel, "3d left");
  assert.deepEqual(activeSummary.badges, ["VLESS", "XHTTP only", "IPv4 · Domain", "Direct only", "XHTTP ≤ 32"]);
  const bothTransportSummary = summarizeGrant({ ...existingGrant, allowTransports: null }, nowMs);
  assert.deepEqual(bothTransportSummary.badges, ["VLESS", "IPv4 · Domain", "Direct only", "XHTTP ≤ 32", "WS ≤ 8"]);

  const expiredSummary = summarizeGrant(existingGrant, 1_800_000_000_000);
  assert.equal(expiredSummary.statusTier, "err");
  assert.equal(expiredSummary.statusLabel, "Expired");

  const disabledSummary = summarizeGrant({ ...existingGrant, enabled: false }, nowMs);
  assert.equal(disabledSummary.statusTier, "warn");
  assert.equal(disabledSummary.statusLabel, "Disabled");
});

test("state compiles Pool Preview using real active passes without PASS_UUID and selects Admin by default", () => {
  const store = createStore(createInitialState({ origin: "https://edge.example.com" }));
  store.dispatch({
    type: "CONFIG_LOADED",
    server: {
      host: "edge.example.com",
      wsPath: "/relay",
      hasKv: true,
      configOk: true,
      hasProtocolA: false,
      hasProtocolB: false,
      uuid: "",
      token: "",
      relays: []
    },
    config: {
      sources: [{ id: "src_1", name: "HK", kind: "local", enabled: true, prefix: "ER", rawText: "1.1.1.1#HK" }]
    }
  });

  // No grants yet and no env credentials -> empty preview (no PASS_UUID fake links)
  let snap = store.getSnapshot();
  assert.equal(snap.visibleNodes.length, 0);
  assert.equal(snap.visiblePlainText, "");
  assert.equal(snap.canSave, true);
  assert.ok(snap.compiledTemplate.includes("vless://__CRED_A__@1.1.1.1:443"));

  // Load default Admin pass + a restricted guest pass -> defaults to Admin with real keys
  store.dispatch({
    type: "GRANTS_LOADED",
    grants: [
      {
        id: "g-guest",
        isDefault: false,
        label: "Phone",
        enabled: true,
        expiresAt: 0,
        allowRelay: true,
        allowTransports: ["post"],
        allowAddresses: ["ipv4"],
        hasProtocolA: true,
        hasProtocolB: false,
        uuid: "22222222-3333-4444-8555-666666666666",
        token: null,
        feedToken: "feed-phone"
      },
      {
        id: "g_admin",
        isDefault: true,
        label: "Admin",
        enabled: true,
        expiresAt: 0,
        allowRelay: true,
        allowTransports: null,
        allowAddresses: null,
        hasProtocolA: true,
        hasProtocolB: true,
        uuid: "11111111-2222-4333-8444-555555555555",
        token: "admin-secret",
        feedToken: "feed-admin"
      }
    ]
  });

  snap = store.getSnapshot();
  assert.equal(snap.previewGrantId, "g_admin");
  assert.equal(snap.visibleNodes.length, 4);
  assert.ok(snap.visiblePlainText.includes("vless://11111111-2222-4333-8444-555555555555@1.1.1.1:443"));
  assert.ok(snap.visiblePlainText.includes("trojan://admin-secret@1.1.1.1:443"));

  // Switch preview pass to Phone (XHTTP only, VLESS only) and clamp filters cleanly
  store.dispatch({ type: "FILTER_CHANGED", field: "protocol", value: "B" });
  assert.equal(store.getSnapshot().filters.protocol, "B");
  snap = store.dispatch({ type: "PREVIEW_GRANT_CHANGED", grantId: "g-guest" });
  assert.equal(snap.previewGrantId, "g-guest");
  assert.equal(snap.filters.protocol, "all");
  assert.equal(snap.visibleNodes.length, 1);
  assert.ok(snap.visiblePlainText.includes("vless://22222222-3333-4444-8555-666666666666@1.1.1.1:443"));

  // Default pass modal state exposes isDefault=true
  snap = store.dispatch({ type: "PASS_MODAL_OPENED", grant: snap.grants.items[1] });
  assert.equal(snap.passModal.isDefault, true);
  assert.deepEqual(summarizeGrant(snap.grants.items[1], 1_700_000_000_000).badges, [
    "Default",
    "VLESS",
    "Trojan"
  ]);
});

test("multi-source pool enforces priority dedup, remote sync transitions, and per-pass allowSources", () => {
  const merged = mergeSourcesPool([
    {
      id: "src_1",
      name: "Primary",
      kind: "local",
      enabled: true,
      prefix: "VIP",
      rawText: "104.16.1.1#HK-1\n104.16.2.2#SG"
    },
    {
      id: "src_2",
      name: "Backup",
      kind: "remote",
      url: "https://example.com/ips.txt",
      enabled: true,
      prefix: "BAK",
      rawText: "104.16.1.1#Dup-HK\n172.64.1.1#US"
    },
    {
      id: "src_3",
      name: "Disabled",
      kind: "local",
      enabled: false,
      prefix: "OFF",
      rawText: "1.1.1.1#OFF"
    }
  ]);

  assert.equal(merged.duplicateCount, 1);
  assert.equal(merged.entries.length, 3);
  assert.equal(merged.entries[0].sourceId, "src_1");
  assert.equal(merged.entries[0].remark, "HK-1");
  assert.equal(merged.entries[2].sourceId, "src_2");
  assert.equal(merged.statsById.src_2.activeCount, 1);
  assert.equal(merged.statsById.src_2.duplicateCount, 1);
  assert.equal(merged.statsById.src_3.activeCount, 0);
  assert.equal(merged.statsById.src_3.validCount, 1);

  const store = createStore(createInitialState({ origin: "https://edge.example" }));
  store.dispatch({
    type: "CONFIG_LOADED",
    server: { host: "edge.example", hasProtocolA: true, uuid: "11111111-2222-4333-8444-555555555555", hasKv: true },
    config: {
      sources: [
        { id: "src_vip", name: "VIP", kind: "local", enabled: true, prefix: "VIP", rawText: "104.16.1.1#HK" },
        {
          id: "src_pub",
          name: "Public",
          kind: "remote",
          url: "https://example.com/list.txt",
          enabled: true,
          prefix: "",
          rawText: "172.64.1.1#US"
        }
      ]
    }
  });

  // Open single Add Source modal, switch type to remote, fetch + sync transitions
  let snap = store.dispatch({ type: "SOURCE_MODAL_OPENED", source: null });
  assert.equal(snap.sourceModal.kind, "local");
  store.dispatch({ type: "SOURCE_MODAL_FIELD_CHANGED", field: "kind", value: "remote" });
  store.dispatch({ type: "SOURCE_MODAL_FIELD_CHANGED", field: "name", value: "CDN" });
  store.dispatch({ type: "SOURCE_MODAL_FIELD_CHANGED", field: "url", value: "https://cdn.example/ips.csv" });
  store.dispatch({ type: "SOURCE_MODAL_FETCH_STARTED" });
  assert.equal(store.getSnapshot().sourceModal.fetching, true);
  store.dispatch({
    type: "SOURCE_MODAL_FETCH_SUCCEEDED",
    text: "104.20.5.1#JP",
    url: "https://cdn.example/ips.csv",
    nowMs: 12_345
  });
  snap = store.dispatch({ type: "SOURCE_MODAL_SAVED", nowMs: 12_345 });
  assert.equal(snap.form.sources.length, 3);
  const cdnId = snap.form.sources[2].id;

  // Move CDN up, sync it, toggle it, delete it
  snap = store.dispatch({ type: "SOURCE_MOVED", sourceId: cdnId, delta: -1 });
  assert.equal(snap.form.sources[1].id, cdnId);
  store.dispatch({ type: "SOURCE_SYNC_STARTED", sourceId: cdnId });
  assert.equal(store.getSnapshot().syncingSourceIds[cdnId], true);
  snap = store.dispatch({
    type: "SOURCE_SYNC_SUCCEEDED",
    sourceId: cdnId,
    rawText: "104.20.5.2#JP-2",
    url: "https://cdn.example/ips.csv",
    nowMs: 20_000
  });
  assert.equal(snap.syncingSourceIds[cdnId], undefined);
  snap = store.dispatch({ type: "SOURCE_TOGGLED", sourceId: cdnId });
  assert.equal(snap.form.sources[1].enabled, false);
  snap = store.dispatch({ type: "SOURCE_DELETED", sourceId: cdnId });
  assert.equal(snap.form.sources.length, 2);

  // Per-pass allowSources payload, summary badges, and compiled direct links scoping
  store.dispatch({ type: "PASS_MODAL_OPENED", grant: null });
  store.dispatch({ type: "PASS_MODAL_FIELD_CHANGED", field: "label", value: "VIP User" });
  store.dispatch({ type: "PASS_MODAL_FIELD_CHANGED", field: "allowAllSources", value: false });
  assert.equal(buildGrantUpsertPayload(store.getSnapshot().passModal).ok, false);
  store.dispatch({ type: "PASS_MODAL_FIELD_CHANGED", field: "allowSources", value: ["src_vip"] });
  const built = buildGrantUpsertPayload(store.getSnapshot().passModal);
  assert.equal(built.ok, true);
  assert.deepEqual(built.body.grant.allowSources, ["src_vip"]);

  const vipGrant = {
    id: "g_vip",
    label: "VIP User",
    enabled: true,
    expiresAt: 0,
    allowRelay: false,
    allowTransports: ["post"],
    allowAddresses: null,
    allowSources: ["src_vip"],
    hasProtocolA: true,
    hasProtocolB: false,
    uuid: "33333333-4444-4555-8666-777777777777",
    feedToken: "feed-vip"
  };

  const summary = summarizeGrant(vipGrant, 1_700_000_000_000, snap.form.sources);
  assert.ok(summary.badges.includes("Src: VIP"));

  const vipLinks = compileGrantDirectLinks(snap.server, snap.form, vipGrant);
  assert.equal(vipLinks.nodes.length, 1);
  assert.ok(vipLinks.plainText.includes("@104.16.1.1:443"));
  assert.ok(vipLinks.plainText.includes("#VIP-HK"));
  assert.equal(vipLinks.plainText.includes("172.64.1.1"), false);
});

test("security regressions: non-canonical IPs, IPv6 dedup, reserved source IDs, logout/session teardown, and save snapshots", () => {
  for (const bad of [
    "0177.0.0.1",
    "0x7f.0.0.1",
    "127.1",
    "2130706433",
    "0x7f000001",
    "00.0.0.0",
    "0",
    "::ffff:7f00:1",
    "::7f00:1",
    "::ffff:0:1"
  ]) {
    assert.equal(parseEndpointSpec(bad).ok, false, `Expected rejected host: ${bad}`);
  }

  assert.equal(
    importPreferredText("0x7f.0.0.1,4,4,0,10,10,BAD\n::ffff:7f00:1#Mapped\n2606:4700::1#A\n2606:4700:0:0:0:0:0:1#B").entries.length,
    1
  );

  for (const reserved of ["__proto__", "constructor", "prototype", "toString", "valueOf", "hasOwnProperty"]) {
    assert.equal(normalizeSourceItem({ id: reserved, name: "X", rawText: "1.1.1.1" }, 0).id, "src_1");
  }

  const qrData = renderQrData("https://relay.example/feed?token=abc");
  assert.ok(qrData && qrData.total > 0 && qrData.pathD.startsWith("M"));

  const store = createStore(createInitialState({ origin: "https://relay.example" }));
  store.dispatch({ type: "AUTH_STATUS_LOADED", authenticated: true });
  store.dispatch({
    type: "CONFIG_LOADED",
    server: { host: "relay.example", hasProtocolA: true, uuid: "11111111-2222-4333-8444-555555555555", hasKv: true },
    config: { sources: [{ id: "src_1", name: "HK", kind: "local", enabled: true, rawText: "104.16.1.1#HK" }] }
  });
  let snap = store.getSnapshot();
  assert.ok(snap.visiblePlainText.includes("11111111-2222-4333-8444-555555555555"));

  // SAVE_SUCCEEDED records submittedForm so subsequent local edits stay dirty
  const submittedForm = snap.form;
  store.dispatch({ type: "SOURCE_TOGGLED", sourceId: "src_1" });
  snap = store.dispatch({ type: "SAVE_SUCCEEDED", savedForm: submittedForm, timestamp: 1234 });
  assert.equal(snap.dirty, true);

  // LOGOUT_SUCCEEDED and SESSION_EXPIRED purge server credentials, sources, and compiled URIs
  snap = store.dispatch({ type: "LOGOUT_SUCCEEDED" });
  assert.equal(snap.auth, "unauthenticated");
  assert.equal(snap.server.uuid, "");
  assert.equal(snap.server.token, "");
  assert.equal(snap.form.sources.length, 0);
  assert.equal(snap.savedForm.sources.length, 0);
  assert.equal(snap.compiled.nodes.length, 0);
  assert.equal(snap.compiledTemplate, "");
  assert.equal(snap.visiblePlainText, "");

  store.dispatch({ type: "LOGIN_SUCCEEDED" });
  store.dispatch({
    type: "CONFIG_LOADED",
    server: { host: "relay.example", hasProtocolB: true, token: "sec", hasKv: true },
    config: { sources: [{ id: "src_1", name: "HK", kind: "local", enabled: true, rawText: "104.16.1.1#HK" }] }
  });
  snap = store.dispatch({ type: "SESSION_EXPIRED", error: "Session expired" });
  assert.equal(snap.auth, "unauthenticated");
  assert.equal(snap.loginError, "Session expired");
  assert.equal(snap.server.token, "");
  assert.equal(snap.visiblePlainText, "");
});

test("upstream relays: pure KV SSOT, instant mutation builders, password retention, and Endpoint Pool isolation", () => {
  // 1. Normalization
  assert.equal(normalizeRelayItem(null), null);
  const r1 = normalizeRelayItem({ hostname: "1.2.3.4", port: 1080 });
  assert.equal(r1.id, "relay_1");
  assert.equal(r1.kind, "socks5");
  assert.equal(r1.hostname, "1.2.3.4");
  assert.equal(r1.port, 1080);
  assert.equal(r1.hasAuth, false);
  assert.equal(r1.user, "");
  assert.equal(r1.pass, "");

  // Bracketed IPv6 and custom kind/auth
  const r2 = normalizeRelayItem({
    id: "custom_id",
    kind: "SOCKS5",
    hostname: "[2606:4700::1]",
    port: 8080,
    hasAuth: true,
    user: "alice",
    pass: "p1"
  });
  assert.equal(r2.id, "custom_id");
  assert.equal(r2.kind, "socks5");
  assert.equal(r2.hostname, "2606:4700::1");
  assert.equal(r2.port, 8080);
  assert.equal(r2.hasAuth, true);
  assert.equal(r2.user, "alice");
  assert.equal(r2.pass, "p1");

  // normalizeRelayList limits to MAX_RELAYS
  const many = Array.from({ length: 30 }, (_, i) => ({ hostname: `10.0.0.${i + 1}`, port: 1080 }));
  assert.equal(normalizeRelayList(many).length, MAX_RELAYS);

  // 2. CONFIG_LOADED pure KV SSOT: ignores server.relays when config.relays is absent/empty
  const store = createStore(createInitialState({ origin: "https://relay.example" }));
  store.dispatch({ type: "AUTH_STATUS_LOADED", authenticated: true });
  store.dispatch({
    type: "CONFIG_LOADED",
    server: {
      host: "relay.example",
      uuid: "11111111-2222-4333-8444-555555555555",
      hasKv: true,
      relays: [
        { kind: "socks5", hostname: "env-only.corp", port: 1080, hasAuth: true }
      ]
    },
    config: { sources: [{ id: "src_1", name: "HK", kind: "local", enabled: true, rawText: "104.16.1.1#HK" }] }
  });
  assert.equal(store.getSnapshot().relays.items.length, 0);
  assert.equal(store.getSnapshot().dirty, false);

  // Load KV-backed relays
  store.dispatch({
    type: "CONFIG_LOADED",
    server: {
      host: "relay.example",
      uuid: "11111111-2222-4333-8444-555555555555",
      hasKv: true,
      relays: [
        { kind: "socks5", hostname: "relay1.corp", port: 1080, hasAuth: true, user: "" }
      ]
    },
    config: {
      sources: [{ id: "src_1", name: "HK", kind: "local", enabled: true, rawText: "104.16.1.1#HK" }],
      relays: [
        { kind: "socks5", hostname: "relay1.corp", port: 1080, user: "operator" }
      ]
    }
  });

  let snap = store.getSnapshot();
  assert.equal(snap.relays.items.length, 1);
  assert.equal(snap.relays.items[0].hostname, "relay1.corp");
  assert.equal(snap.relays.items[0].hasAuth, true);
  assert.equal(snap.relays.items[0].user, "operator");
  assert.equal(snap.relays.items[0].pass, "");
  assert.equal(snap.dirty, false);

  // Password retention contract when saving unmodified relay
  const savedCfgUnchanged = buildSaveConfig(snap.form, snap.relays.items);
  assert.deepEqual(savedCfgUnchanged.relays, [
    { kind: "socks5", hostname: "relay1.corp", port: 1080, user: "operator" }
  ]);
  assert.equal("pass" in savedCfgUnchanged.relays[0], false);

  // 3. Relay Modal Validation on Add via buildRelayUpsertList
  store.dispatch({ type: "RELAY_MODAL_OPENED", relay: null });
  snap = store.getSnapshot();
  assert.equal(snap.relayModal.mode, "create");
  assert.equal(snap.relayModal.hasAuth, false);

  // Empty hostname error
  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "hostname", value: "" });
  assert.match(buildRelayUpsertList(snap.relays.items, store.getSnapshot().relayModal).error, /hostname or IP is required/i);

  // Invalid hostname error
  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "hostname", value: "invalid..host" });
  assert.match(buildRelayUpsertList(snap.relays.items, store.getSnapshot().relayModal).error, /invalid server hostname/i);

  // Invalid port error
  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "hostname", value: "1.2.3.4" });
  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "port", value: "99999" });
  assert.match(buildRelayUpsertList(snap.relays.items, store.getSnapshot().relayModal).error, /port must be an integer between 1 and 65535/i);

  // Dirty Endpoint Pool edit must NOT leak into relay instant-save payload
  store.dispatch({ type: "SOURCE_TOGGLED", sourceId: "src_1" });
  assert.equal(store.getSnapshot().dirty, true);

  // Valid relay add with new credentials
  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "port", value: "1081" });
  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "user", value: "bob" });
  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "pass", value: "secret123" });
  const upserted = buildRelayUpsertList(store.getSnapshot().relays.items, store.getSnapshot().relayModal);
  assert.equal(upserted.ok, true);
  assert.equal(upserted.relays.length, 2);

  const savePayload = buildRelaySavePayload(store.getSnapshot(), upserted.relays);
  assert.equal(savePayload.ok, true);
  // Persisted source stays enabled=true (unsaved toggle in form.sources is NOT leaked)
  assert.equal(savePayload.body.config.sources[0].enabled, true);
  assert.deepEqual(savePayload.body.config.relays, [
    { kind: "socks5", hostname: "relay1.corp", port: 1080, user: "operator" },
    { kind: "socks5", hostname: "1.2.3.4", port: 1081, user: "bob", pass: "secret123" }
  ]);
  assert.ok(savePayload.body.templates.default.includes("104.16.1.1:443"));

  // Mutual exclusion during relay mutation
  snap = store.dispatch({ type: "RELAY_MUTATION_STARTED" });
  assert.equal(snap.relays.saving, true);
  assert.equal(snap.canSave, false);

  // Failed mutation keeps modal open and surfaces error inside modal
  snap = store.dispatch({ type: "RELAY_MUTATION_FAILED", error: "HTTP 500" });
  assert.equal(snap.relays.saving, false);
  assert.equal(snap.relayModal.error, "HTTP 500");
  assert.equal(snap.relays.items.length, 1);

  // Successful mutation commits relays, clears plaintext pass, retains hasAuth, closes modal, preserves pool dirty state
  store.dispatch({ type: "RELAY_MUTATION_STARTED" });
  snap = store.dispatch({
    type: "RELAY_MUTATION_SUCCEEDED",
    relays: savePayload.relays,
    closeModal: true,
    timestamp: 5_000
  });
  assert.equal(snap.relays.saving, false);
  assert.equal(snap.relayModal, null);
  assert.equal(snap.relays.items.length, 2);
  assert.equal(snap.relays.items[1].hasAuth, true);
  assert.equal(snap.relays.items[1].pass, "");
  assert.equal(snap.dirty, true);

  // 4. Reordering with buildRelayMoveList
  const relay2Id = snap.relays.items[1].id;
  const movedUp = buildRelayMoveList(snap.relays.items, relay2Id, -1);
  assert.equal(movedUp.ok, true);
  assert.equal(movedUp.relays[0].id, relay2Id);
  assert.equal(movedUp.relays[1].hostname, "relay1.corp");
  assert.equal(buildRelayMoveList(movedUp.relays, relay2Id, -1).ok, false);

  snap = store.dispatch({ type: "RELAY_MUTATION_SUCCEEDED", relays: movedUp.relays, closeModal: false });
  assert.equal(snap.relays.items[0].id, relay2Id);

  // 5. Subsequent edit of saved relay retains hasAuth and empty pass (password omitted from payload)
  store.dispatch({ type: "RELAY_MODAL_OPENED", relay: snap.relays.items[0] });
  snap = store.getSnapshot();
  assert.equal(snap.relayModal.mode, "edit");
  assert.equal(snap.relayModal.hasAuth, true);
  assert.equal(snap.relayModal.pass, "");

  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "port", value: "1082" });
  const edited = buildRelayUpsertList(snap.relays.items, store.getSnapshot().relayModal);
  assert.equal(edited.ok, true);
  const editedCfg = buildSaveConfig(snap.savedForm, edited.relays);
  assert.deepEqual(editedCfg.relays[0], {
    kind: "socks5",
    hostname: "1.2.3.4",
    port: 1082,
    user: "bob"
  });
  assert.equal("pass" in editedCfg.relays[0], false);

  // 6. Delete relay
  const deleted = buildRelayDeleteList(snap.relays.items, relay2Id);
  assert.equal(deleted.ok, true);
  assert.equal(deleted.relays.length, 1);
  assert.equal(deleted.relays[0].hostname, "relay1.corp");
  snap = store.dispatch({ type: "RELAY_MUTATION_SUCCEEDED", relays: deleted.relays, closeModal: true });
  assert.equal(snap.relays.items.length, 1);

  // Panel-level error when modal is closed
  snap = store.dispatch({ type: "RELAY_MUTATION_FAILED", error: "Network error" });
  assert.equal(snap.relays.error, "Network error");

  // 7. Session teardown
  store.dispatch({ type: "RELAY_MODAL_OPENED", relay: snap.relays.items[0] });
  snap = store.dispatch({ type: "LOGOUT_SUCCEEDED" });
  assert.equal(snap.relayModal, null);
  assert.equal(snap.relays.items.length, 0);
  assert.equal(snap.relays.error, null);
});

test("upstream relays: CONFIG_LOADED KV username preservation and MAX_RELAYS = 8 contract", () => {
  assert.equal(MAX_RELAYS, 8);

  // 1. normalizeRelayList caps to MAX_RELAYS = 8
  const tenRelays = Array.from({ length: 10 }, (_, i) => ({ hostname: `relay${i + 1}.corp`, port: 1080 }));
  const normalized = normalizeRelayList(tenRelays);
  assert.equal(normalized.length, 8);
  assert.equal(normalized[7].hostname, "relay8.corp");

  // 2. CONFIG_LOADED: rawCfg.relays preserves username and matches hasAuth from server.relays
  const store = createStore(createInitialState({ origin: "https://relay.example" }));
  store.dispatch({ type: "AUTH_STATUS_LOADED", authenticated: true });
  store.dispatch({
    type: "CONFIG_LOADED",
    server: {
      host: "relay.example",
      uuid: "11111111-2222-4333-8444-555555555555",
      hasKv: true,
      relays: [
        { kind: "socks5", hostname: "proxy1.corp", port: 1080, hasAuth: true, user: "" },
        { kind: "socks5", hostname: "proxy2.corp", port: 1080, hasAuth: true }
      ]
    },
    config: {
      sources: [],
      relays: [
        { kind: "socks5", hostname: "proxy1.corp", port: 1080, user: "alice" },
        { kind: "socks5", hostname: "proxy2.corp", port: 1080, user: "bob" }
      ]
    }
  });

  let snap = store.getSnapshot();
  assert.equal(snap.relays.items.length, 2);
  assert.equal(snap.relays.items[0].user, "alice");
  assert.equal(snap.relays.items[0].hasAuth, true);
  assert.equal(snap.relays.items[1].user, "bob");
  assert.equal(snap.relays.items[1].hasAuth, true);
  assert.equal(snap.dirty, false);

  const saved = buildSaveConfig(snap.form, snap.relays.items);
  assert.deepEqual(saved.relays, [
    { kind: "socks5", hostname: "proxy1.corp", port: 1080, user: "alice" },
    { kind: "socks5", hostname: "proxy2.corp", port: 1080, user: "bob" }
  ]);

  // IPv6 bracket matching in CONFIG_LOADED
  store.dispatch({
    type: "CONFIG_LOADED",
    server: {
      host: "relay.example",
      hasKv: true,
      relays: [
        { kind: "socks5", hostname: "2001:db8::1", port: 1080, hasAuth: true, user: "" }
      ]
    },
    config: {
      sources: [],
      relays: [
        { kind: "socks5", hostname: "[2001:db8::1]", port: 1080, user: "v6user" }
      ]
    }
  });
  snap = store.getSnapshot();
  assert.equal(snap.relays.items.length, 1);
  assert.equal(snap.relays.items[0].hostname, "2001:db8::1");
  assert.equal(snap.relays.items[0].user, "v6user");
  assert.equal(snap.relays.items[0].hasAuth, true);

  // Unbound KV blocks relay save payload
  store.dispatch({
    type: "CONFIG_LOADED",
    server: { host: "relay.example", hasKv: false },
    config: null
  });
  assert.equal(buildRelaySavePayload(store.getSnapshot(), []).ok, false);

  // 3. MAX_RELAYS = 8 limit enforcement when adding relays
  const eightRelays = Array.from({ length: 8 }, (_, i) => ({
    kind: "socks5",
    hostname: `10.0.1.${i + 1}`,
    port: 1080
  }));
  store.dispatch({
    type: "CONFIG_LOADED",
    server: { host: "relay.example", hasKv: true },
    config: { sources: [], relays: eightRelays }
  });
  snap = store.getSnapshot();
  assert.equal(snap.relays.items.length, 8);

  // Attempting to add 9th relay is blocked with error
  store.dispatch({ type: "RELAY_MODAL_OPENED", relay: null });
  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "hostname", value: "10.0.1.9" });
  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "port", value: "1080" });
  const overCap = buildRelayUpsertList(snap.relays.items, store.getSnapshot().relayModal);
  assert.equal(overCap.ok, false);
  assert.match(overCap.error, /maximum 8 relays supported/i);

  // Editing existing 8th relay is still permitted
  store.dispatch({ type: "RELAY_MODAL_CLOSED" });
  store.dispatch({ type: "RELAY_MODAL_OPENED", relay: snap.relays.items[7] });
  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "port", value: "1081" });
  const editedEighth = buildRelayUpsertList(snap.relays.items, store.getSnapshot().relayModal);
  assert.equal(editedEighth.ok, true);
  assert.equal(editedEighth.relays.length, 8);
  assert.equal(editedEighth.relays[7].port, 1081);
});

test("upstream relays: TCP proxy (Port Forward) normalization, default port switching, and payload sanitization", () => {
  // 1. Data normalization
  assert.equal(normalizeRelayItem(null), null);
  const p1 = normalizeRelayItem({ hostname: "proxy1.corp", kind: "proxy" });
  assert.equal(p1.id, "relay_1");
  assert.equal(p1.kind, "proxy");
  assert.equal(p1.hostname, "proxy1.corp");
  assert.equal(p1.port, 443);
  assert.equal(p1.user, null);
  assert.equal(p1.pass, "");
  assert.equal(p1.hasAuth, false);

  // Raw input with port, auth fields, and uppercase kind
  const p2 = normalizeRelayItem({
    id: "custom_proxy",
    kind: "PROXY",
    hostname: "[2001:db8::2]",
    port: 8443,
    user: "operator",
    pass: "pass123",
    hasAuth: true
  });
  assert.equal(p2.id, "custom_proxy");
  assert.equal(p2.kind, "proxy");
  assert.equal(p2.hostname, "2001:db8::2");
  assert.equal(p2.port, 8443);
  assert.equal(p2.user, null);
  assert.equal(p2.pass, "");
  assert.equal(p2.hasAuth, false);

  // SOCKS5 default port fallback when port omitted
  const s1 = normalizeRelayItem({ hostname: "socks1.corp", kind: "socks5" });
  assert.equal(s1.port, 1080);
  assert.equal(s1.user, "");

  // 2. Modal state & intelligent default port switching
  const store = createStore(createInitialState({ origin: "https://relay.example" }));
  store.dispatch({ type: "AUTH_STATUS_LOADED", authenticated: true });
  store.dispatch({
    type: "CONFIG_LOADED",
    server: { host: "relay.example", hasKv: true },
    config: { sources: [] }
  });

  // Open modal for new relay: default is socks5 / 1080
  store.dispatch({ type: "RELAY_MODAL_OPENED", relay: null });
  let snap = store.getSnapshot();
  assert.equal(snap.relayModal.mode, "create");
  assert.equal(snap.relayModal.kind, "socks5");
  assert.equal(snap.relayModal.port, "1080");

  // Switch to proxy: port 1080 intelligently switches to 443
  snap = store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "kind", value: "proxy" });
  assert.equal(snap.relayModal.kind, "proxy");
  assert.equal(snap.relayModal.port, "443");

  // Switch back to socks5: port 443 intelligently switches to 1080
  snap = store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "kind", value: "socks5" });
  assert.equal(snap.relayModal.kind, "socks5");
  assert.equal(snap.relayModal.port, "1080");

  // Empty port switches intelligently
  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "port", value: "" });
  snap = store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "kind", value: "proxy" });
  assert.equal(snap.relayModal.port, "443");

  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "port", value: "" });
  snap = store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "kind", value: "socks5" });
  assert.equal(snap.relayModal.port, "1080");

  // Custom port is preserved across switches
  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "port", value: "8443" });
  snap = store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "kind", value: "proxy" });
  assert.equal(snap.relayModal.kind, "proxy");
  assert.equal(snap.relayModal.port, "8443");

  snap = store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "kind", value: "socks5" });
  assert.equal(snap.relayModal.kind, "socks5");
  assert.equal(snap.relayModal.port, "8443");

  // 3. Instant upsert and buildSaveConfig payload sanitization
  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "kind", value: "proxy" });
  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "hostname", value: " edge-proxy.corp " });
  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "port", value: "443" });
  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "user", value: "ignored_user" });
  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "pass", value: "ignored_pass" });
  const proxyBuilt = buildRelayUpsertList(store.getSnapshot().relays.items, store.getSnapshot().relayModal);
  assert.equal(proxyBuilt.ok, true);
  snap = store.dispatch({ type: "RELAY_MUTATION_SUCCEEDED", relays: proxyBuilt.relays, closeModal: true, timestamp: 9998 });

  assert.equal(snap.relayModal, null);
  assert.equal(snap.relays.items.length, 1);
  assert.equal(snap.relays.items[0].kind, "proxy");
  assert.equal(snap.relays.items[0].hostname, "edge-proxy.corp");
  assert.equal(snap.relays.items[0].port, 443);
  assert.equal(snap.relays.items[0].user, null);
  assert.equal(snap.relays.items[0].pass, "");
  assert.equal(snap.relays.items[0].hasAuth, false);
  assert.equal(snap.dirty, false);

  // Add a SOCKS5 relay with auth for mixed payload testing
  store.dispatch({ type: "RELAY_MODAL_OPENED", relay: null });
  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "hostname", value: "socks.corp" });
  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "port", value: "1080" });
  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "user", value: "alice" });
  store.dispatch({ type: "RELAY_MODAL_FIELD_CHANGED", field: "pass", value: "secret123" });
  const mixedBuilt = buildRelayUpsertList(store.getSnapshot().relays.items, store.getSnapshot().relayModal);
  assert.equal(mixedBuilt.ok, true);

  // Verify buildSaveConfig payload: proxy must not contain user or pass
  const savedCfg = buildSaveConfig(snap.form, mixedBuilt.relays);
  assert.deepEqual(savedCfg.relays, [
    { kind: "proxy", hostname: "edge-proxy.corp", port: 443 },
    { kind: "socks5", hostname: "socks.corp", port: 1080, user: "alice", pass: "secret123" }
  ]);
  assert.equal("user" in savedCfg.relays[0], false);
  assert.equal("pass" in savedCfg.relays[0], false);
  assert.equal("user" in savedCfg.relays[1], true);
  assert.equal("pass" in savedCfg.relays[1], true);

  // 4. RELAY_MUTATION_SUCCEEDED retains immutability and resets plaintext pass
  snap = store.dispatch({ type: "RELAY_MUTATION_SUCCEEDED", relays: mixedBuilt.relays, closeModal: true, timestamp: 9999 });
  assert.equal(snap.dirty, false);
  assert.equal(snap.relays.items[0].hasAuth, false);
  assert.equal(snap.relays.items[0].pass, "");
  assert.equal(snap.relays.items[1].hasAuth, true);
  assert.equal(snap.relays.items[1].pass, "");

  // 5. Open edit modal on proxy relay reflects proxy attributes
  store.dispatch({ type: "RELAY_MODAL_OPENED", relay: snap.relays.items[0] });
  snap = store.getSnapshot();
  assert.equal(snap.relayModal.mode, "edit");
  assert.equal(snap.relayModal.kind, "proxy");
  assert.equal(snap.relayModal.port, "443");
  assert.equal(snap.relayModal.user, "");
  assert.equal(snap.relayModal.pass, "");
  assert.equal(snap.relayModal.hasAuth, false);
});
