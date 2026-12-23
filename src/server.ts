import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dashboardHtml } from "./dashboard.js";
import { toCsvWithAccount, toJson } from "./export.js";
import { fetchBalances, fetchMultiAccountActivity } from "./horizon.js";
import { LocalStore } from "./store.js";
import { summarizeActivity, summarizeByAccount } from "./summary.js";
import type { ActivityFilter, Direction, NetworkName, OutputFormat } from "./types.js";
import { assertValidAccountAddress } from "./validate.js";

export interface ServerOptions {
  /** Directory for the local preset/history store. Default `.lumen-ledger`. */
  storeDir?: string;
  /** Injectable fetch, mainly for tests. */
  fetchFn?: typeof fetch;
  /** Force a Horizon base URL (tests / private Horizon). */
  horizonUrl?: string;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(text);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 1_000_000) throw new Error("Request body too large.");
    chunks.push(chunk as Buffer);
  }
  if (chunks.length === 0) return {};
  const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  if (typeof parsed !== "object" || parsed === null) throw new Error("Request body must be a JSON object.");
  return parsed as Record<string, unknown>;
}

function parseAccounts(raw: string | null): string[] {
  const accounts = (raw ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (accounts.length === 0) throw new Error("Query parameter 'accounts' is required (comma-separated G... addresses).");
  if (accounts.length > 20) throw new Error("At most 20 accounts per request.");
  for (const account of accounts) assertValidAccountAddress(account); // rejects S... secret keys
  return accounts;
}

function parseNetwork(raw: string | null): NetworkName {
  if (raw === null || raw === "mainnet") return "mainnet";
  if (raw === "testnet") return "testnet";
  throw new Error(`network must be mainnet or testnet, got "${raw}".`);
}

function parseFilter(params: URLSearchParams): ActivityFilter {
  const filter: ActivityFilter = {};
  if (params.get("from")) filter.from = params.get("from")!;
  if (params.get("to")) filter.to = params.get("to")!;
  if (params.get("asset")) filter.asset = params.get("asset")!;
  if (params.get("type")) filter.types = params.get("type")!.split(",").map((t) => t.trim()).filter(Boolean);
  const direction = params.get("direction");
  if (direction) {
    if (direction !== "in" && direction !== "out" && direction !== "self") {
      throw new Error(`direction must be in, out, or self, got "${direction}".`);
    }
    filter.direction = direction as Direction;
  }
  return filter;
}

function parseMax(params: URLSearchParams): number {
  const raw = params.get("max");
  if (!raw) return 500;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 10_000) {
    throw new Error("max must be an integer between 1 and 10000.");
  }
  return value;
}

/**
 * Create the local dashboard/API server. Local-first and read-only:
 * it binds wherever the caller tells it to (CLI defaults to 127.0.0.1),
 * stores presets/history in a local JSON file, and only ever sends public
 * account addresses to Horizon. Secret keys are rejected on every route.
 */
export function createDashboardServer(options: ServerOptions = {}): Server {
  const store = new LocalStore(options.storeDir ?? ".lumen-ledger");

  const activityFor = async (params: URLSearchParams) => {
    const accounts = parseAccounts(params.get("accounts"));
    const network = parseNetwork(params.get("network"));
    const filter = parseFilter(params);
    const { records, errors } = await fetchMultiAccountActivity(accounts, {
      network,
      horizonUrl: options.horizonUrl,
      maxRecords: parseMax(params),
      filter,
      fetchFn: options.fetchFn,
      sleepFn: async () => {},
    });
    return { accounts, network, filter, records, errors };
  };

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const path = url.pathname;
      const method = req.method ?? "GET";

      if (method === "GET" && path === "/") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(dashboardHtml());
        return;
      }
      if (method === "GET" && path === "/api/health") {
        sendJson(res, 200, { ok: true, service: "lumen-ledger-export" });
        return;
      }
      if (method === "GET" && path === "/api/activity") {
        const { records, errors } = await activityFor(url.searchParams);
        sendJson(res, 200, {
          records,
          errors,
          summary: summarizeActivity(records),
          summaryByAccount: summarizeByAccount(records),
        });
        return;
      }
      if (method === "GET" && path === "/api/summary") {
        const { records, errors } = await activityFor(url.searchParams);
        sendJson(res, 200, { summary: summarizeActivity(records), summaryByAccount: summarizeByAccount(records), errors });
        return;
      }
      if (method === "GET" && path === "/api/balances") {
        const accounts = parseAccounts(url.searchParams.get("accounts"));
        const network = parseNetwork(url.searchParams.get("network"));
        const balances: Record<string, unknown> = {};
        const errors: Array<{ account: string; message: string }> = [];
        await Promise.all(
          accounts.map(async (account) => {
            try {
              balances[account] = await fetchBalances({
                account,
                network,
                horizonUrl: options.horizonUrl,
                fetchFn: options.fetchFn,
                sleepFn: async () => {},
              });
            } catch (error) {
              errors.push({ account, message: (error as Error).message });
              balances[account] = [];
            }
          }),
        );
        sendJson(res, 200, { balances, errors });
        return;
      }
      if (method === "GET" && path === "/api/export") {
        const format = (url.searchParams.get("format") ?? "csv") as OutputFormat;
        if (format !== "csv" && format !== "json") throw new Error("format must be csv or json.");
        const { records } = await activityFor(url.searchParams);
        const body = format === "json" ? toJson(records) : toCsvWithAccount(records);
        res.writeHead(200, {
          "content-type": format === "json" ? "application/json" : "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="stellar-activity.${format}"`,
        });
        res.end(body);
        return;
      }
      if (path === "/api/presets" && method === "GET") {
        sendJson(res, 200, { presets: await store.listPresets() });
        return;
      }
      if (path === "/api/presets" && method === "POST") {
        const body = await readJsonBody(req);
        const preset = await store.savePreset({
          name: String(body.name ?? ""),
          accounts: Array.isArray(body.accounts) ? body.accounts.map(String) : [],
          network: parseNetwork(typeof body.network === "string" ? body.network : null),
          format: body.format === "json" ? "json" : "csv",
          maxRecords: typeof body.maxRecords === "number" ? body.maxRecords : 500,
          filter: (body.filter as ActivityFilter) ?? {},
        });
        sendJson(res, 201, { preset });
        return;
      }
      const presetMatch = /^\/api\/presets\/(.+)$/.exec(path);
      if (presetMatch && method === "GET") {
        const preset = await store.getPreset(decodeURIComponent(presetMatch[1]));
        if (!preset) return sendJson(res, 404, { error: "Preset not found." });
        sendJson(res, 200, { preset });
        return;
      }
      if (presetMatch && method === "DELETE") {
        const deleted = await store.deletePreset(decodeURIComponent(presetMatch[1]));
        sendJson(res, deleted ? 200 : 404, deleted ? { ok: true } : { error: "Preset not found." });
        return;
      }
      if (path === "/api/history" && method === "GET") {
        sendJson(res, 200, { history: await store.listHistory() });
        return;
      }
      if (path === "/api/history" && method === "POST") {
        const body = await readJsonBody(req);
        const entry = await store.addHistory({
          accounts: Array.isArray(body.accounts) ? body.accounts.map(String) : [],
          network: parseNetwork(typeof body.network === "string" ? body.network : null),
          format: body.format === "json" ? "json" : "csv",
          recordCount: typeof body.recordCount === "number" ? body.recordCount : 0,
          filter: (body.filter as ActivityFilter) ?? {},
          source: body.source === "cli" ? "cli" : "dashboard",
          presetName: typeof body.presetName === "string" ? body.presetName : undefined,
        });
        sendJson(res, 201, { entry });
        return;
      }
      const historyMatch = /^\/api\/history\/(.+)$/.exec(path);
      if (historyMatch && method === "GET") {
        const entry = await store.getHistory(decodeURIComponent(historyMatch[1]));
        if (!entry) return sendJson(res, 404, { error: "History entry not found." });
        sendJson(res, 200, { entry });
        return;
      }
      if (historyMatch && method === "DELETE") {
        const deleted = await store.deleteHistory(decodeURIComponent(historyMatch[1]));
        sendJson(res, deleted ? 200 : 404, deleted ? { ok: true } : { error: "History entry not found." });
        return;
      }
      sendJson(res, 404, { error: `Not found: ${method} ${path}` });
    } catch (error) {
      const message = (error as Error).message;
      const status = /Invalid|secret key|required|must be|too large|JSON/.test(message) ? 400 : 502;
      sendJson(res, status, { error: message });
    }
  });
}

export interface ServeOptions extends ServerOptions {
  port?: number;
  host?: string;
}

/** Start the dashboard server; resolves once listening. */
export function serveDashboard(options: ServeOptions = {}): Promise<{ server: Server; url: string }> {
  const server = createDashboardServer(options);
  const port = options.port ?? 4173;
  const host = options.host ?? "127.0.0.1";
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const address = server.address();
      const actualPort = typeof address === "object" && address ? address.port : port;
      resolve({ server, url: `http://${host}:${actualPort}` });
    });
  });
}
