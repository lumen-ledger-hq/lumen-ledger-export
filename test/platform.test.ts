import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { normalizeOperation } from "../src/activity.js";
import { parseArgs } from "../src/cli.js";
import { toCsvWithAccount } from "../src/export.js";
import { fetchBalances, fetchMultiAccountActivity } from "../src/horizon.js";
import { createDashboardServer } from "../src/server.js";
import { LocalStore } from "../src/store.js";
import { formatDecimal, parseDecimal, summarizeActivity, summarizeByAccount } from "../src/summary.js";
import { watchAccount } from "../src/watch.js";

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
function page(records: unknown[]) {
  return { _embedded: { records }, _links: {} };
}
function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

test("decimal parsing/formatting is exact at 7 places", () => {
  assert.equal(formatDecimal(parseDecimal("0.0000001")!), "0.0000001");
  assert.equal(formatDecimal(parseDecimal("10.5000000")!), "10.5");
  assert.equal(formatDecimal(parseDecimal("-2.25")!), "-2.25");
  assert.equal(parseDecimal("not-a-number"), null);
  // The classic float trap: 0.1 + 0.2 must be exactly 0.3.
  assert.equal(formatDecimal(parseDecimal("0.1")! + parseDecimal("0.2")!), "0.3");
});

test("summarizeActivity aggregates per asset with decimal-safe totals", () => {
  const records = [
    normalizeOperation(payment("1", { amount: "0.1000000" }) as never, ACCOUNT),
    normalizeOperation(payment("2", { amount: "0.2000000" }) as never, ACCOUNT),
    normalizeOperation(payment("3", { from: ACCOUNT, to: OTHER, amount: "5.0000000" }) as never, ACCOUNT),
    normalizeOperation(
      payment("4", { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: OTHER, amount: "7.5000000" }) as never,
      ACCOUNT,
    ),
    normalizeOperation(payment("5", { from: ACCOUNT, to: ACCOUNT, amount: "1.0000000" }) as never, ACCOUNT),
  ];
  const summary = summarizeActivity(records);
  assert.equal(summary.recordCount, 5);
  assert.equal(summary.transactionCount, 5);
  assert.equal(summary.totalFees, null);
  const xlm = summary.byAsset.find((a) => a.asset === "XLM")!;
  assert.equal(xlm.incoming, "0.3");
  assert.equal(xlm.outgoing, "5");
  assert.equal(xlm.self, "1");
  assert.equal(xlm.net, "-4.7");
  const usdc = summary.byAsset.find((a) => a.asset === "USDC")!;
  assert.equal(usdc.net, "7.5");
  assert.equal(summary.byDirection.in, 3);
});

test("LocalStore preset/history CRUD round-trips and rejects secret keys", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lle-store-"));
  try {
    const store = new LocalStore(join(dir, "store"), () => new Date("2026-12-23T00:00:00Z"));
    assert.deepEqual(await store.listPresets(), []);
    const preset = await store.savePreset({
      name: "usdc-in",
      accounts: [ACCOUNT],
      network: "testnet",
      format: "csv",
      maxRecords: 100,
      filter: { asset: "USDC", direction: "in" },
    });
    assert.equal((await store.getPreset("usdc-in"))?.id, preset.id);
    const updated = await store.savePreset({ ...preset, maxRecords: 200 });
    assert.equal(updated.id, preset.id);
    assert.equal((await store.listPresets()).length, 1);
    assert.equal((await store.getPreset(preset.id))?.maxRecords, 200);

    const entry = await store.addHistory({
      accounts: [ACCOUNT], network: "mainnet", format: "json",
      recordCount: 42, filter: {}, source: "cli",
    });
    assert.equal((await store.listHistory()).length, 1);
    assert.equal((await store.getHistory(entry.id))?.recordCount, 42);
    assert.equal(await store.deleteHistory(entry.id), true);
    assert.equal(await store.deleteHistory(entry.id), false);
    assert.equal(await store.deletePreset("usdc-in"), true);
    assert.deepEqual(await store.listPresets(), []);

    await assert.rejects(
      store.savePreset({
        name: "bad", accounts: ["S" + ACCOUNT.slice(1)], network: "mainnet",
        format: "csv", maxRecords: 1, filter: {},
      }),
      /secret key/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("fetchMultiAccountActivity merges, tags, dedupes and reports per-account errors", async () => {
  const fetchFn = (async (url: string) => {
    if (url.includes(ACCOUNT)) return jsonResponse(page([payment("1"), payment("1"), payment("2")]));
    return jsonResponse({ title: "Resource Missing" }, 404);
  }) as typeof fetch;
  const { records, errors } = await fetchMultiAccountActivity([ACCOUNT, OTHER], {
    horizonUrl: "https://horizon.example",
    fetchFn,
    sleepFn: async () => {},
  });
  assert.equal(records.length, 2); // duplicate id "1" deduped
  assert.ok(records.every((r) => r.account === ACCOUNT));
  assert.equal(errors.length, 1);
  assert.equal(errors[0].account, OTHER);
  const csv = toCsvWithAccount(records);
  assert.ok(csv.startsWith("account,createdAt,type,"));
  const byAccount = summarizeByAccount(records);
  assert.equal(byAccount[ACCOUNT].recordCount, 2);
});

test("fetchBalances maps native and issued assets", async () => {
  const fetchFn = (async () =>
    jsonResponse({
      balances: [
        { asset_type: "native", balance: "100.5000000", buying_liabilities: "0", selling_liabilities: "0" },
        { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: OTHER, balance: "25", limit: "1000", is_authorized: true },
      ],
    })) as typeof fetch;
  const balances = await fetchBalances({ account: ACCOUNT, horizonUrl: "https://horizon.example", fetchFn });
  assert.equal(balances[0].asset, "XLM");
  assert.equal(balances[0].balance, "100.5000000");
  assert.equal(balances[1].asset, "USDC");
  assert.equal(balances[1].assetIssuer, OTHER);
});

test("watchAccount baselines first poll, emits only new records, dedupes", async () => {
  const batches = [
    [payment("1"), payment("2")],
    [payment("3"), payment("2"), payment("1")],
    [payment("3"), payment("2")],
  ];
  let call = 0;
  const emitted: string[] = [];
  const result = await watchAccount({
    account: ACCOUNT,
    intervalMs: 1000,
    maxPolls: 3,
    sleepFn: async () => {},
    fetchActivityFn: async () =>
      (batches[Math.min(call++, batches.length - 1)]).map((op) => normalizeOperation(op as never, ACCOUNT)),
    onRecord: (r) => { emitted.push(r.id); },
  });
  assert.deepEqual(emitted, ["3"]);
  assert.equal(result.polls, 3);
  assert.equal(result.emitted, 1);

  const emittedExisting: string[] = [];
  await watchAccount({
    account: ACCOUNT,
    intervalMs: 1000,
    maxPolls: 1,
    emitExisting: true,
    sleepFn: async () => {},
    fetchActivityFn: async () => [normalizeOperation(payment("9") as never, ACCOUNT)],
    onRecord: (r) => { emittedExisting.push(r.id); },
  });
  assert.deepEqual(emittedExisting, ["9"]);
});

test("watchAccount backs off on errors and keeps going", async () => {
  let call = 0;
  const delays: number[] = [];
  const result = await watchAccount({
    account: ACCOUNT,
    intervalMs: 1000,
    maxPolls: 3,
    sleepFn: async (ms) => { delays.push(ms); },
    fetchActivityFn: async () => {
      call++;
      if (call < 3) throw new Error("Horizon down");
      return [normalizeOperation(payment("1") as never, ACCOUNT)];
    },
    onRecord: () => {},
  });
  assert.equal(result.errors, 2);
  assert.equal(result.polls, 3);
  assert.ok(delays[0] >= 2000 && delays[1] > delays[0]);
});

test("server API: health, activity, summary, balances, presets, history, secret rejection", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lle-server-"));
  const fetchFn = (async (url: string) => {
    if (url.includes("/operations")) return jsonResponse(page([payment("1"), payment("2", { amount: "5" })]));
    return jsonResponse({ balances: [{ asset_type: "native", balance: "42" }] });
  }) as typeof fetch;
  const server = createDashboardServer({ storeDir: join(dir, "store"), fetchFn, horizonUrl: "https://horizon.example" });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  try {
    const health = await (await fetch(`${base}/api/health`)).json() as { ok: boolean };
    assert.equal(health.ok, true);

    const dashboard = await (await fetch(`${base}/`)).text();
    assert.ok(dashboard.includes("Never enter a secret key"));
    assert.ok(dashboard.includes('id="query-form"'));

    const activity = await (await fetch(`${base}/api/activity?accounts=${ACCOUNT}`)).json() as {
      records: unknown[]; summary: { byAsset: Array<{ asset: string; incoming: string }> };
    };
    assert.equal(activity.records.length, 2);
    assert.equal(activity.summary.byAsset[0].incoming, "15");

    const balances = await (await fetch(`${base}/api/balances?accounts=${ACCOUNT}`)).json() as {
      balances: Record<string, Array<{ asset: string; balance: string }>>;
    };
    assert.equal(balances.balances[ACCOUNT][0].balance, "42");

    const secret = await fetch(`${base}/api/activity?accounts=${"S" + ACCOUNT.slice(1)}`);
    assert.equal(secret.status, 400);
    assert.match(((await secret.json()) as { error: string }).error, /secret key/);

    const created = await fetch(`${base}/api/presets`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "mine", accounts: [ACCOUNT], network: "mainnet", format: "csv", maxRecords: 10, filter: {} }),
    });
    assert.equal(created.status, 201);
    const presets = await (await fetch(`${base}/api/presets`)).json() as { presets: Array<{ id: string; name: string }> };
    assert.equal(presets.presets.length, 1);
    const deleted = await fetch(`${base}/api/presets/${presets.presets[0].id}`, { method: "DELETE" });
    assert.equal(deleted.status, 200);

    const historyPost = await fetch(`${base}/api/history`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accounts: [ACCOUNT], network: "mainnet", format: "csv", recordCount: 2, filter: {}, source: "dashboard" }),
    });
    assert.equal(historyPost.status, 201);
    const history = await (await fetch(`${base}/api/history`)).json() as { history: unknown[] };
    assert.equal(history.history.length, 1);

    const csv = await (await fetch(`${base}/api/export?accounts=${ACCOUNT}&format=csv`)).text();
    assert.ok(csv.startsWith("account,createdAt,"));
  } finally {
    server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("CLI parsing for platform subcommands and multi-account export", () => {
  const multi = parseArgs([ACCOUNT, OTHER, "--summary"]);
  assert.notEqual(multi, "help");
  if (multi !== "help") {
    assert.deepEqual(multi.accounts, [ACCOUNT, OTHER]);
    assert.equal(multi.account, ACCOUNT);
    assert.equal(multi.summary, true);
    assert.equal(multi.command, "export");
  }
  const serve = parseArgs(["serve", "--port", "8080"]);
  if (serve !== "help") {
    assert.equal(serve.command, "serve");
    assert.equal(serve.port, 8080);
    assert.equal(serve.host, "127.0.0.1");
  }
  const watch = parseArgs(["watch", ACCOUNT, "--interval", "5", "--emit-existing"]);
  if (watch !== "help") {
    assert.equal(watch.command, "watch");
    assert.equal(watch.intervalSeconds, 5);
    assert.equal(watch.emitExisting, true);
  }
  const presets = parseArgs(["presets", "show", "usdc-in"]);
  if (presets !== "help") {
    assert.equal(presets.command, "presets");
    assert.equal(presets.action, "show");
    assert.equal(presets.target, "usdc-in");
  }
  assert.throws(() => parseArgs(["watch", ACCOUNT, OTHER]), /exactly one/);
  assert.throws(() => parseArgs(["presets", "bogus"]), /list, show, or delete/);
});
