import { test } from "node:test";
import assert from "node:assert/strict";
import { assertPublicHost, publicLookup, fetchPublic } from "../../server/claude/public-fetch.js";

const v4 = (address) => ({ address, family: 4 });

/** Run publicLookup against a resolver that answers with these addresses. */
const look = (addresses, options) => new Promise((resolve) => {
  publicLookup((host, opts, cb) => cb(null, addresses))("example.com", options, (...args) => resolve(args));
});

test("public fetch: private and local addresses are refused", async () => {
  for (const h of ["127.0.0.1", "10.1.2.3", "192.168.0.10", "169.254.169.254", "198.18.0.1", "203.0.113.5", "255.255.255.255", "[::1]", "[::ffff:127.0.0.1]", new URL("https://[::ffff:127.0.0.1]/").hostname, "[2001:db8::1]", "localhost"]) {
    await assert.rejects(assertPublicHost(h), /private address/, h);
  }
  await assertPublicHost("93.184.215.14");
});

test("public fetch: the socket lookup refuses any private address", async () => {
  for (const addrs of [
    [v4("10.0.0.5")],
    [v4("93.184.215.14"), v4("127.0.0.1")],
    [{ address: "::ffff:10.0.0.1", family: 6 }],
    [{ address: "64:ff9b::a00:1", family: 6 }],
    [{ address: "2002:a00:1::1", family: 6 }],
  ]) {
    for (const options of [{ all: true }, {}]) {
      const [err] = await look(addrs, options);
      assert.match(err?.message ?? "", /private address/, addrs.at(-1).address);
    }
  }
});

test("public fetch: the socket lookup answers in the shape asked for", async () => {
  const addrs = [v4("93.184.215.14"), v4("93.184.215.15")];
  assert.deepEqual(await look(addrs, { all: true }), [null, addrs]);
  assert.deepEqual(await look(addrs, {}), [null, "93.184.215.14", 4]);
});

test("public fetch: private literals and plain http are refused", async () => {
  await assert.rejects(fetchPublic("https://127.0.0.1/"), /private address/);
  await assert.rejects(fetchPublic("http://example.com/"), /Only https/);
});
