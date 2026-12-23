/**
 * The web dashboard: one self-contained HTML page (inline CSS/JS, no
 * external assets, no build step) served by src/server.ts.
 * Read-only: it only ever asks for public Stellar addresses (G...) and
 * rejects secret keys (S...) in the browser before any request is sent.
 */
export function dashboardHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>lumen-ledger-export — Stellar activity dashboard</title>
<style>
  :root { color-scheme: light dark; --accent:#5b4bdb; --border:#8884; --card:#8881; }
  * { box-sizing: border-box; }
  body { font-family: system-ui, sans-serif; margin: 0 auto; max-width: 1100px; padding: 1rem; line-height: 1.45; }
  h1 { font-size: 1.4rem; margin-bottom: .25rem; }
  .sub { opacity: .8; margin-top: 0; }
  form, .panel { border: 1px solid var(--border); border-radius: 12px; padding: 1rem; margin: 1rem 0; background: var(--card); }
  label { display: block; font-weight: 600; margin: .6rem 0 .2rem; }
  input, select, button { font: inherit; padding: .45rem .6rem; border-radius: 8px; border: 1px solid var(--border); width: 100%; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: .8rem; }
  .wide { grid-column: 1 / -1; }
  button { background: var(--accent); color: #fff; border: 0; cursor: pointer; width: auto; padding: .5rem 1rem; }
  button.secondary { background: transparent; color: inherit; border: 1px solid var(--border); }
  button:focus-visible, input:focus-visible, select:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
  .row { display: flex; flex-wrap: wrap; gap: .6rem; align-items: center; margin-top: .8rem; }
  #status { min-height: 1.4em; font-weight: 600; }
  #status.error { color: #c0392b; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: .8rem; margin: 1rem 0; }
  .card { border: 1px solid var(--border); border-radius: 12px; padding: .8rem; background: var(--card); }
  .card .big { font-size: 1.3rem; font-weight: 700; overflow-wrap: anywhere; }
  .bar-row { display: grid; grid-template-columns: 90px 1fr 110px; gap: .5rem; align-items: center; margin: .3rem 0; }
  .bar-track { background: var(--border); border-radius: 6px; height: 14px; overflow: hidden; }
  .bar-in { background: #1e9e6a; height: 100%; }
  .bar-out { background: #d35450; height: 100%; }
  table { width: 100%; border-collapse: collapse; font-size: .9rem; }
  th, td { text-align: left; padding: .4rem; border-bottom: 1px solid var(--border); overflow-wrap: anywhere; }
  .table-wrap { overflow-x: auto; }
  ul.plain { list-style: none; padding: 0; }
  ul.plain li { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; justify-content: space-between; padding: .4rem 0; border-bottom: 1px solid var(--border); }
  .muted { opacity: .75; font-size: .9rem; }
</style>
</head>
<body>
<h1>lumen-ledger-export</h1>
<p class="sub">Stellar account activity dashboard — read-only, public addresses only.
<strong>Never enter a secret key (S...).</strong></p>

<form id="query-form">
  <div class="grid">
    <div class="wide">
      <label for="accounts">Public Stellar address(es), comma-separated (G...)</label>
      <input id="accounts" name="accounts" required autocomplete="off" spellcheck="false"
             placeholder="GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H">
    </div>
    <div>
      <label for="network">Network</label>
      <select id="network"><option value="mainnet">Mainnet</option><option value="testnet">Testnet</option></select>
    </div>
    <div><label for="from">From (UTC date)</label><input id="from" type="date"></div>
    <div><label for="to">To (UTC date)</label><input id="to" type="date"></div>
    <div><label for="asset">Asset</label><input id="asset" placeholder="XLM or USDC"></div>
    <div>
      <label for="direction">Direction</label>
      <select id="direction"><option value="">Any</option><option value="in">Incoming</option>
      <option value="out">Outgoing</option><option value="self">Self</option></select>
    </div>
    <div><label for="type">Operation type</label><input id="type" placeholder="payment,create_account"></div>
    <div><label for="max">Max records per account</label><input id="max" type="number" min="1" max="10000" value="500"></div>
    <div><label for="search">Search loaded results</label><input id="search" placeholder="counterparty, hash, asset..."></div>
  </div>
  <div class="row">
    <button type="submit" id="fetch-btn">Fetch activity</button>
    <button type="button" class="secondary" id="refresh-btn">Refresh latest</button>
    <button type="button" class="secondary" id="download-csv" disabled>Download CSV</button>
    <button type="button" class="secondary" id="download-json" disabled>Download JSON</button>
  </div>
  <div class="row">
    <input id="preset-name" placeholder="Preset name" aria-label="Preset name" style="max-width:240px">
    <button type="button" class="secondary" id="save-preset">Save preset</button>
  </div>
</form>

<p id="status" role="status" aria-live="polite"></p>

<section id="summary" aria-label="Summary"></section>
<section id="chart" aria-label="In and out by asset"></section>
<section id="balances" aria-label="Balances"></section>

<div class="table-wrap">
<table id="results">
  <caption class="muted">Activity records</caption>
  <thead><tr><th>Time (UTC)</th><th>Account</th><th>Type</th><th>Direction</th>
  <th>Amount</th><th>Asset</th><th>Counterparty</th><th>Tx hash</th></tr></thead>
  <tbody></tbody>
</table>
</div>

<section class="panel" aria-label="Saved presets">
  <h2>Saved presets</h2>
  <ul class="plain" id="presets"></ul>
</section>

<section class="panel" aria-label="Export history">
  <h2>Export history</h2>
  <ul class="plain" id="history"></ul>
</section>

<script>
"use strict";
const $ = (id) => document.getElementById(id);
let currentRecords = [];
let currentSummary = null;

function setStatus(message, isError) {
  const el = $("status");
  el.textContent = message || "";
  el.className = isError ? "error" : "";
}
function accounts() {
  return $("accounts").value.split(",").map((s) => s.trim()).filter(Boolean);
}
function validateAccounts(list) {
  if (!list.length) throw new Error("Enter at least one public Stellar address (G...).");
  for (const a of list) {
    if (a.startsWith("S")) throw new Error("That looks like a secret key (S...). Never enter secret keys — public addresses (G...) only.");
    if (!/^G[A-Z2-7]{55}$/.test(a)) throw new Error("Invalid Stellar address: " + a);
  }
}
function queryParams() {
  const p = new URLSearchParams();
  p.set("accounts", accounts().join(","));
  p.set("network", $("network").value);
  if ($("from").value) p.set("from", $("from").value);
  if ($("to").value) p.set("to", $("to").value);
  if ($("asset").value.trim()) p.set("asset", $("asset").value.trim());
  if ($("direction").value) p.set("direction", $("direction").value);
  if ($("type").value.trim()) p.set("type", $("type").value.trim());
  p.set("max", $("max").value || "500");
  return p;
}
async function api(path, options) {
  const res = await fetch(path, options);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || ("Request failed: HTTP " + res.status));
  return body;
}
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function short(addr) { return addr ? addr.slice(0, 6) + "..." + addr.slice(-4) : ""; }

function renderSummary(summary, errors) {
  const cards = [
    ["Records", summary.recordCount],
    ["Transactions", summary.transactionCount],
    ["Assets", summary.byAsset.length],
    ["Fees", summary.totalFees === null ? "n/a (Horizon ops)" : summary.totalFees],
  ];
  for (const a of summary.byAsset.slice(0, 4)) {
    cards.push([a.asset + " net", a.net], [a.asset + " in / out", a.incoming + " / " + a.outgoing]);
  }
  $("summary").innerHTML = '<div class="cards">' + cards.map(([k, v]) =>
    '<div class="card"><div class="muted">' + esc(k) + '</div><div class="big">' + esc(v) + "</div></div>").join("") + "</div>" +
    (errors && errors.length ? '<p class="muted">Some accounts failed: ' +
      errors.map((e) => esc(short(e.account)) + " — " + esc(e.message)).join("; ") + "</p>" : "");

  const max = Math.max(1, ...summary.byAsset.flatMap((a) => [Math.abs(Number(a.incoming)), Math.abs(Number(a.outgoing))]));
  $("chart").innerHTML = summary.byAsset.length ? "<h2>In / out by asset</h2>" + summary.byAsset.map((a) =>
    '<div class="bar-row"><span>' + esc(a.asset) + ' in</span><div class="bar-track"><div class="bar-in" style="width:' +
    (Math.abs(Number(a.incoming)) / max * 100) + '%"></div></div><span>' + esc(a.incoming) + "</span></div>" +
    '<div class="bar-row"><span>' + esc(a.asset) + ' out</span><div class="bar-track"><div class="bar-out" style="width:' +
    (Math.abs(Number(a.outgoing)) / max * 100) + '%"></div></div><span>' + esc(a.outgoing) + "</span></div>").join("") : "";
}
function renderTable() {
  const q = $("search").value.trim().toLowerCase();
  const rows = currentRecords.filter((r) => !q || JSON.stringify(r).toLowerCase().includes(q));
  document.querySelector("#results tbody").innerHTML = rows.map((r) =>
    "<tr><td>" + esc(r.createdAt) + "</td><td title=\\"" + esc(r.account) + "\\">" + esc(short(r.account)) +
    "</td><td>" + esc(r.type) + "</td><td>" + esc(r.direction) + "</td><td>" + esc(r.amount ?? "") +
    "</td><td>" + esc(r.asset ?? "") + "</td><td title=\\"" + esc(r.counterparty ?? "") + "\\">" + esc(short(r.counterparty)) +
    "</td><td>" + esc(short(r.transactionHash)) + "</td></tr>").join("");
  $("download-csv").disabled = $("download-json").disabled = currentRecords.length === 0;
}
async function loadBalances() {
  try {
    const data = await api("/api/balances?" + queryParams().toString());
    $("balances").innerHTML = "<h2>Current balances</h2>" + Object.entries(data.balances).map(([account, list]) =>
      '<p><strong title="' + esc(account) + '">' + esc(short(account)) + "</strong>: " +
      (list.length ? list.map((b) => esc(b.balance) + " " + esc(b.asset)).join(", ") : "no balances") + "</p>").join("");
  } catch (e) { $("balances").innerHTML = ""; }
}
async function fetchActivity(recordHistory) {
  validateAccounts(accounts());
  setStatus("Loading activity from Horizon...");
  $("fetch-btn").disabled = true;
  try {
    const data = await api("/api/activity?" + queryParams().toString());
    currentRecords = data.records;
    currentSummary = data.summary;
    renderSummary(data.summary, data.errors);
    renderTable();
    setStatus("Loaded " + data.records.length + " record(s).");
    loadBalances();
    if (recordHistory) {
      await api("/api/history", { method: "POST", headers: {"content-type":"application/json"},
        body: JSON.stringify({ accounts: accounts(), network: $("network").value, format: "csv",
          recordCount: data.records.length, filter: {}, source: "dashboard" }) }).catch(() => {});
      loadHistory();
    }
  } finally { $("fetch-btn").disabled = false; }
}
function download(format) {
  const p = queryParams(); p.set("format", format);
  window.location.href = "/api/export?" + p.toString();
}
async function loadPresets() {
  const { presets } = await api("/api/presets");
  $("presets").innerHTML = presets.length ? "" : '<li class="muted">No presets saved yet.</li>';
  for (const preset of presets) {
    const li = document.createElement("li");
    li.innerHTML = "<span><strong>" + esc(preset.name) + "</strong> <span class=\\"muted\\">" +
      esc(preset.accounts.map(short).join(", ")) + " · " + esc(preset.network) + "</span></span>";
    const apply = document.createElement("button"); apply.className = "secondary"; apply.textContent = "Apply";
    apply.onclick = () => {
      $("accounts").value = preset.accounts.join(", ");
      $("network").value = preset.network;
      $("from").value = preset.filter.from || ""; $("to").value = preset.filter.to || "";
      $("asset").value = preset.filter.asset || ""; $("direction").value = preset.filter.direction || "";
      $("type").value = (preset.filter.types || []).join(",");
      $("max").value = preset.maxRecords;
      setStatus("Preset applied: " + preset.name);
    };
    const del = document.createElement("button"); del.className = "secondary"; del.textContent = "Delete";
    del.onclick = async () => { await api("/api/presets/" + encodeURIComponent(preset.id), { method: "DELETE" }); loadPresets(); };
    const actions = document.createElement("span"); actions.append(apply, " ", del);
    li.append(actions);
    $("presets").append(li);
  }
}
async function loadHistory() {
  const { history } = await api("/api/history");
  $("history").innerHTML = history.length ? "" : '<li class="muted">No exports recorded yet.</li>';
  for (const entry of history) {
    const li = document.createElement("li");
    li.innerHTML = "<span>" + esc(entry.createdAt) + " · " + esc(entry.recordCount) + " record(s) · " +
      esc(entry.accounts.map(short).join(", ")) + " · " + esc(entry.source) + "</span>";
    const del = document.createElement("button"); del.className = "secondary"; del.textContent = "Delete";
    del.onclick = async () => { await api("/api/history/" + encodeURIComponent(entry.id), { method: "DELETE" }); loadHistory(); };
    li.append(del);
    $("history").append(li);
  }
}
$("query-form").addEventListener("submit", (e) => {
  e.preventDefault();
  fetchActivity(true).catch((err) => setStatus(err.message, true));
});
$("refresh-btn").addEventListener("click", () => fetchActivity(false).catch((err) => setStatus(err.message, true)));
$("search").addEventListener("input", renderTable);
$("download-csv").addEventListener("click", () => download("csv"));
$("download-json").addEventListener("click", () => download("json"));
$("save-preset").addEventListener("click", async () => {
  try {
    validateAccounts(accounts());
    const name = $("preset-name").value.trim();
    if (!name) throw new Error("Enter a preset name first.");
    await api("/api/presets", { method: "POST", headers: {"content-type":"application/json"},
      body: JSON.stringify({ name, accounts: accounts(), network: $("network").value, format: "csv",
        maxRecords: Number($("max").value || 500),
        filter: { from: $("from").value || undefined, to: $("to").value || undefined,
          asset: $("asset").value.trim() || undefined, direction: $("direction").value || undefined,
          types: $("type").value.trim() ? $("type").value.split(",").map((s) => s.trim()) : undefined } }) });
    setStatus("Preset saved: " + name);
    loadPresets();
  } catch (err) { setStatus(err.message, true); }
});
loadPresets().catch(() => {});
loadHistory().catch(() => {});
</script>
</body>
</html>
`;
}
