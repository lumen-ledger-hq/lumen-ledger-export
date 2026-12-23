import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ActivityFilter, NetworkName, OutputFormat } from "./types.js";
import { assertValidAccountAddress } from "./validate.js";

export interface ExportPreset {
  id: string;
  name: string;
  accounts: string[];
  network: NetworkName;
  horizonUrl?: string;
  format: OutputFormat;
  maxRecords: number;
  filter: ActivityFilter;
  createdAt: string;
  updatedAt: string;
}

export interface ExportHistoryEntry {
  id: string;
  createdAt: string;
  accounts: string[];
  network: NetworkName;
  format: OutputFormat;
  recordCount: number;
  filter: ActivityFilter;
  source: "cli" | "dashboard";
  presetName?: string;
}

export interface StoreData {
  version: 1;
  presets: ExportPreset[];
  history: ExportHistoryEntry[];
}

export type PresetInput = Omit<ExportPreset, "id" | "createdAt" | "updatedAt">;
export type HistoryInput = Omit<ExportHistoryEntry, "id" | "createdAt">;

const EMPTY: StoreData = { version: 1, presets: [], history: [] };

function validateAccounts(accounts: string[]): void {
  if (!Array.isArray(accounts) || accounts.length === 0) {
    throw new Error("At least one Stellar account address is required.");
  }
  for (const account of accounts) assertValidAccountAddress(account);
}

/**
 * Local-first JSON store for export presets and history.
 * No accounts, no auth, no network: one file under a user-chosen directory
 * (default `.lumen-ledger/` in the current working directory).
 */
export class LocalStore {
  readonly dir: string;
  readonly file: string;
  private now: () => Date;

  constructor(dir = ".lumen-ledger", now: () => Date = () => new Date()) {
    this.dir = dir;
    this.file = join(dir, "store.json");
    this.now = now;
  }

  async load(): Promise<StoreData> {
    try {
      const raw = await readFile(this.file, "utf8");
      const parsed = JSON.parse(raw) as Partial<StoreData>;
      return {
        version: 1,
        presets: Array.isArray(parsed.presets) ? parsed.presets : [],
        history: Array.isArray(parsed.history) ? parsed.history : [],
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return structuredClone(EMPTY);
      if (error instanceof SyntaxError) {
        throw new Error(`Store file ${this.file} is corrupt JSON. Fix or delete it and retry.`);
      }
      throw error;
    }
  }

  private async save(data: StoreData): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const tmp = `${this.file}.tmp-${process.pid}`;
    await writeFile(tmp, JSON.stringify(data, null, 2) + "\n", "utf8");
    await rename(tmp, this.file); // atomic on the same filesystem
  }

  async listPresets(): Promise<ExportPreset[]> {
    return (await this.load()).presets;
  }

  async getPreset(idOrName: string): Promise<ExportPreset | null> {
    const presets = await this.listPresets();
    return presets.find((p) => p.id === idOrName || p.name === idOrName) ?? null;
  }

  async savePreset(input: PresetInput): Promise<ExportPreset> {
    const name = input.name?.trim();
    if (!name) throw new Error("Preset name is required.");
    validateAccounts(input.accounts);
    const data = await this.load();
    const timestamp = this.now().toISOString();
    const existing = data.presets.find((p) => p.name === name);
    if (existing) {
      Object.assign(existing, { ...input, name, updatedAt: timestamp });
      await this.save(data);
      return existing;
    }
    const preset: ExportPreset = {
      ...input,
      name,
      id: randomUUID(),
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    data.presets.push(preset);
    await this.save(data);
    return preset;
  }

  async deletePreset(idOrName: string): Promise<boolean> {
    const data = await this.load();
    const before = data.presets.length;
    data.presets = data.presets.filter((p) => p.id !== idOrName && p.name !== idOrName);
    if (data.presets.length === before) return false;
    await this.save(data);
    return true;
  }

  async listHistory(limit = 100): Promise<ExportHistoryEntry[]> {
    const history = (await this.load()).history;
    return history.slice(-Math.max(0, limit)).reverse();
  }

  async getHistory(id: string): Promise<ExportHistoryEntry | null> {
    return (await this.load()).history.find((h) => h.id === id) ?? null;
  }

  async addHistory(input: HistoryInput): Promise<ExportHistoryEntry> {
    validateAccounts(input.accounts);
    const data = await this.load();
    const entry: ExportHistoryEntry = { ...input, id: randomUUID(), createdAt: this.now().toISOString() };
    data.history.push(entry);
    // Keep the local history bounded.
    if (data.history.length > 500) data.history = data.history.slice(-500);
    await this.save(data);
    return entry;
  }

  async deleteHistory(id: string): Promise<boolean> {
    const data = await this.load();
    const before = data.history.length;
    data.history = data.history.filter((h) => h.id !== id);
    if (data.history.length === before) return false;
    await this.save(data);
    return true;
  }
}
