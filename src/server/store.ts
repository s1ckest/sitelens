import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { summarize, type Audit, type AuditSummary } from '../shared/types.ts';

const ID = /^[a-z0-9]{6,12}-[a-f0-9]{8}$/;
export const isAuditId = (id: string) => ID.test(id);

/** Audits are stored as one JSON file each in a local directory. */
export function createStore(dir: string) {
  const ready = mkdir(dir, { recursive: true });
  const file = (id: string) => join(dir, `${id}.json`);

  return {
    dir,
    async save(audit: Audit) {
      await ready;
      const tmp = `${file(audit.id)}.tmp`;
      await writeFile(tmp, JSON.stringify(audit));
      await rename(tmp, file(audit.id)); // atomic: a crash never leaves a half-written audit
    },
    async get(id: string): Promise<Audit | null> {
      if (!isAuditId(id)) return null;
      try {
        return JSON.parse(await readFile(file(id), 'utf8')) as Audit;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw e;
      }
    },
    // shortcut: parses every audit file per call; fine for hundreds of audits, add an index file beyond that.
    async list(): Promise<AuditSummary[]> {
      await ready;
      const names = (await readdir(dir)).filter((n) => n.endsWith('.json') && isAuditId(n.slice(0, -5)));
      const out: AuditSummary[] = [];
      for (const n of names) {
        try {
          out.push(summarize(JSON.parse(await readFile(join(dir, n), 'utf8'))));
        } catch {
          console.warn(`Skipping unreadable audit file ${n}`);
        }
      }
      return out.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    },
    async remove(id: string): Promise<boolean> {
      if (!isAuditId(id)) return false;
      try {
        await rm(file(id));
        return true;
      } catch {
        return false;
      }
    },
  };
}

export type Store = ReturnType<typeof createStore>;
