import assert from "node:assert/strict";
import { test } from "node:test";
import { filterActivity, normalizeOperation } from "../src/activity.js";
import { escapeCsvField, toCsv } from "../src/export.js";
import { fetchActivity } from "../src/horizon.js";
import { isValidAccountAddress } from "../src/validate.js";
import { parseArgs } from "../src/cli.js";

const ACCOUNT = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
const OTHER = "GAIH3ULLFQ4DGSECF2AR555KZ4KNDGEKN4AFI4SU2M7B43MGK3QJZNSR";

function payment(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    paging_token: id,
    created_at: "2026-01-15T12:00:00Z",
    type: "payment",
    transaction_hash: `hash-${id}`,
    source_account: OTHER,
    transaction_successful: true,
    from: OTHER,
    to: ACCOUNT,
    amount: "10.0000000",
    asset_type: "native",
    ...overrides,
  };
}

function page(records: unknown[], next?: string) {
  return {
    _embedded: { records },
    _links: next ? { next: { href: next } } : {},
  };
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

test("address validation accepts valid G addresses and rejects typos and secret keys", () => {
  assert.equal(isValidAccountAddress(ACCOUNT), true);
  assert.equal(isValidAccountAddress(OTHER), true);
  // Single-character typo breaks the checksum.
  assert.equal(isValidAccountAddress(ACCOUNT.slice(0, -1) + "A"), false);
  assert.equal(isValidAccountAddress("S" + ACCOUNT.slice(1)), false);
  assert.equal(isValidAccountAddress("GABC"), false);
  assert.equal(isValidAccountAddress(""), false);
});

test("normalizeOperation derives direction, counterparty and native asset", () => {
  const incoming = normalizeOperation(payment("1") as never, ACCOUNT);
  assert.equal(incoming.direction, "in");
  assert.equal(incoming.counterparty, OTHER);
  assert.equal(incoming.asset, "XLM");

  const outgoing = normalizeOperation(
    payment("2", { from: ACCOUNT, to: OTHER, asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: OTHER }) as never,
    ACCOUNT,
  );
  assert.equal(outgoing.direction, "out");
  assert.equal(outgoing.asset, "USDC");
  assert.equal(outgoing.assetIssuer, OTHER);
});

test("filterActivity filters by date, asset, type and direction", () => {
  const records = [
    normalizeOperation(payment("1") as never, ACCOUNT),
    normalizeOperation(
      payment("2", { created_at: "2026-02-01T00:00:00Z", from: ACCOUNT, to: OTHER }) as never,
      ACCOUNT,
    ),
    normalizeOperation(
      payment("3", { type: "create_account", funder: OTHER, account: ACCOUNT, starting_balance: "5", from: undefined, to: undefined, amount: undefined, asset_type: undefined }) as never,
      ACCOUNT,
    ),
  ];
  assert.equal(filterActivity(records, { from: "2026-01-01", to: "2026-01-31" }).length, 2);
  assert.equal(filterActivity(records, { direction: "out" }).length, 1);
  assert.equal(filterActivity(records, { asset: "xlm" }).length, 3);
  assert.equal(filterActivity(records, { asset: "USDC" }).length, 0);
  assert.equal(filterActivity(records, { types: ["create_account"] }).length, 1);
  assert.throws(() => filterActivity(records, { from: "not-a-date" }), /Invalid date/);
});

test("CSV escaping follows RFC 4180", () => {
  assert.equal(escapeCsvField("plain"), "plain");
  assert.equal(escapeCsvField('a,"b"'), '"a,""b"""');
  assert.equal(escapeCsvField("line1\nline2"), '"line1\nline2"');
  assert.equal(escapeCsvField(null), "");
  const csv = toCsv([normalizeOperation(payment("1") as never, ACCOUNT)]);
  assert.ok(csv.startsWith("createdAt,type,direction,amount,asset,"));
  assert.ok(csv.includes("2026-01-15T12:00:00Z,payment,in,10.0000000,XLM,"));
});

test("fetchActivity follows _links.next pagination and respects maxRecords", async () => {
  const urls: string[] = [];
  const fetchFn = (async (url: string) => {
    urls.push(url);
    if (urls.length === 1) return jsonResponse(page([payment("1"), payment("2")], "https://horizon.example/next?cursor=2"));
    return jsonResponse(page([payment("3"), payment("4")]));
  }) as typeof fetch;

  const all = await fetchActivity({ account: ACCOUNT, horizonUrl: "https://horizon.example", fetchFn });
  assert.equal(all.length, 4);
  assert.equal(urls.length, 2);
  assert.ok(urls[0].includes(`/accounts/${ACCOUNT}/operations`));

  urls.length = 0;
  const capped = await fetchActivity({ account: ACCOUNT, horizonUrl: "https://horizon.example", fetchFn, maxRecords: 3 });
  assert.equal(capped.length, 3);
});

test("fetchActivity applies filters while paginating", async () => {
  const fetchFn = (async () =>
    jsonResponse(
      page([
        payment("1"),
        payment("2", { from: ACCOUNT, to: OTHER }),
        payment("3", { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: OTHER }),
      ]),
    )) as typeof fetch;
  const incomingUsdc = await fetchActivity({
    account: ACCOUNT,
    horizonUrl: "https://horizon.example",
    fetchFn,
    filter: { asset: "USDC", direction: "in" },
  });
  assert.equal(incomingUsdc.length, 1);
  assert.equal(incomingUsdc[0].id, "3");
});

test("fetchActivity retries on 429 with backoff, then succeeds", async () => {
  let calls = 0;
  const delays: number[] = [];
  const fetchFn = (async () => {
    calls++;
    if (calls === 1) return jsonResponse({ title: "Rate Limit Exceeded" }, 429, { "retry-after": "2" });
    return jsonResponse(page([payment("1")]));
  }) as typeof fetch;
  const records = await fetchActivity({
    account: ACCOUNT,
    horizonUrl: "https://horizon.example",
    fetchFn,
    sleepFn: async (ms) => { delays.push(ms); },
  });
  assert.equal(records.length, 1);
  assert.deepEqual(delays, [2000]);
});

test("fetchActivity gives a clear error for unknown accounts and bad input", async () => {
  const fetchFn = (async () => jsonResponse({ title: "Resource Missing" }, 404)) as typeof fetch;
  await assert.rejects(
    fetchActivity({ account: ACCOUNT, horizonUrl: "https://horizon.example", fetchFn }),
    /Account not found/,
  );
  await assert.rejects(fetchActivity({ account: "not-an-address", fetchFn }), /Invalid Stellar account address/);
  await assert.rejects(
    fetchActivity({ account: "S" + ACCOUNT.slice(1), fetchFn }),
    /secret key/,
  );
});

test("CLI argument parsing", () => {
  const parsed = parseArgs([ACCOUNT, "--network", "testnet", "--asset", "USDC", "--type", "payment,create_account", "--max", "50"]);
  assert.notEqual(parsed, "help");
  if (parsed !== "help") {
    assert.equal(parsed.account, ACCOUNT);
    assert.equal(parsed.network, "testnet");
    assert.equal(parsed.filter.asset, "USDC");
    assert.deepEqual(parsed.filter.types, ["payment", "create_account"]);
    assert.equal(parsed.maxRecords, 50);
  }
  assert.equal(parseArgs(["--help"]), "help");
  assert.throws(() => parseArgs([]), /exactly one/);
  assert.throws(() => parseArgs([ACCOUNT, "--network", "futurenet"]), /mainnet or testnet/);
  assert.throws(() => parseArgs([ACCOUNT, "--bogus"]), /Unknown option/);
});
