// HTTPS GETs that only reach public addresses, checked again at connect time (no DNS
// rebinding): for pictures, image search, scene import and libraries. At most 8 MB.
import dns from "node:dns";
import https from "node:https";
import { BlockList, isIP } from "node:net";

export const MAX_IMAGE_BYTES = 8 << 20;

// Addresses a fetch must never reach: this host, the LAN, link-local, metadata services,
// reserved and documentation ranges, and IPv6 forms that carry an IPv4 address.
const PRIVATE = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3], ["240.0.0.0", 4], ["255.255.255.255", 32]]) PRIVATE.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 127], ["64:ff9b::", 96], ["64:ff9b:1::", 48], ["100::", 64], ["2001::", 32], ["2001:db8::", 32], ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]]) PRIVATE.addSubnet(net, bits, "ipv6");

/** The IPv4 address inside an IPv4-mapped IPv6 address (::ffff:1.2.3.4 or ::ffff:102:304). */
function mappedV4(addr) {
  const dotted = addr.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (dotted) return dotted[1];
  const hex = addr.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (!hex) return null;
  const [hi, lo] = [parseInt(hex[1], 16), parseInt(hex[2], 16)];
  return [hi >> 8, hi & 255, lo >> 8, lo & 255].join(".");
}

/** Throws if any of the addresses hostname stands for is not public. */
function checkAddresses(hostname, addrs) {
  for (const a of addrs) {
    const v4 = mappedV4(a.address);
    const [addr, type] = v4 ? [v4, "ipv4"] : [a.address, a.family === 6 ? "ipv6" : "ipv4"];
    if (PRIVATE.check(addr, type)) throw new Error(`${hostname} is a private address; only public https sites are allowed.`);
  }
}

export async function assertPublicHost(hostname) {
  const host = hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [{ address: host, family: isIP(host) }] : await dns.promises.lookup(host, { all: true });
  checkAddresses(hostname, addrs);
}

/** A `lookup` for sockets that fails if any resolved address is not public. */
export function publicLookup(resolve = dns.lookup) {
  return (hostname, options, cb) => {
    resolve(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return cb(err);
      try { checkAddresses(hostname, addresses); } catch (e) { return cb(e); }
      if (options.all) return cb(null, addresses);
      cb(null, addresses[0].address, addresses[0].family);
    });
  };
}

/** One GET: { location } for a redirect, otherwise { buf, type }. */
function get(target, accept) {
  return new Promise((resolve, reject) => {
    let timer;
    const headers = { accept, "user-agent": "excalidraw-claude/1.1 (self-hosted whiteboard)" };
    // agent: false, so no pooled socket skips the lookup.
    const req = https.request(target, { agent: false, lookup: publicLookup(), headers });
    const done = (err, value) => {
      clearTimeout(timer);
      if (err) reject(err); else resolve(value);
      if (err || value.location) req.destroy();
    };
    timer = setTimeout(() => done(new Error("The operation was aborted due to timeout")), 15_000);
    req.on("error", done);
    req.on("response", (res) => {
      res.on("error", done);
      const status = res.statusCode;
      if (status >= 300 && status < 400 && res.headers.location) return done(null, { location: res.headers.location });
      if (status < 200 || status >= 300) return done(new Error(`${target.host} answered HTTP ${status}.`));
      if (Number(res.headers["content-length"]) > MAX_IMAGE_BYTES) return done(new Error("It is larger than 8 MB."));
      const chunks = [];
      let size = 0;
      res.on("data", (chunk) => {
        size += chunk.length;
        if (size > MAX_IMAGE_BYTES) return done(new Error("It is larger than 8 MB."));
        chunks.push(chunk);
      });
      res.on("end", () => done(null, { buf: Buffer.concat(chunks), type: res.headers["content-type"] || "" }));
    });
    req.end();
  });
}

/** GET an https URL on a public address, following and re-checking redirects; at most 8 MB. */
export async function fetchPublic(url, accept = "image/png,image/jpeg,image/gif,image/webp,text/html;q=0.8") {
  let target = new URL(url);
  for (let hop = 0; hop < 4; hop++) {
    if (target.protocol !== "https:") throw new Error("Only https:// URLs are allowed.");
    // Sockets don't call `lookup` for an IP literal, so check those here.
    if (isIP(target.hostname.replace(/^\[|\]$/g, ""))) await assertPublicHost(target.hostname);
    const res = await get(target, accept);
    if (res.location) { target = new URL(res.location, target); continue; }
    return { buf: res.buf, type: res.type, url: target.href };
  }
  throw new Error("Too many redirects.");
}
