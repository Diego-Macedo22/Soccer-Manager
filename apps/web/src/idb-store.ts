/** SaveStore em IndexedDB (funciona na página e no Worker). Mesmo contrato do MemoryStore. */
import type { SaveStore } from '@sm/core';

const DB = 'soccer-manager';
const STORE = 'saves';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => {
          db.close();
          resolve(req.result);
        };
        tx.onerror = tx.onabort = () => {
          db.close();
          reject(tx.error ?? req.error);
        };
      }),
  );
}

export class IdbStore implements SaveStore {
  /**
   * Sem IndexedDB (navegação privada, página embutida em sandbox), o jogo segue
   * com o save em memória: vale enquanto a página estiver aberta.
   */
  private memory: Map<string, string> | null = null;

  private async safe<T>(idb: () => Promise<T>, mem: (m: Map<string, string>) => T): Promise<T> {
    if (!this.memory) {
      try {
        if (typeof indexedDB === 'undefined') throw new Error('sem IndexedDB');
        return await idb();
      } catch {
        this.memory = new Map();
      }
    }
    return mem(this.memory);
  }

  /** O save só dura enquanto a página estiver aberta. */
  get volatile(): boolean {
    return this.memory !== null;
  }

  get(key: string): Promise<string | null> {
    return this.safe(async () => (await run<string | undefined>('readonly', (s) => s.get(key) as IDBRequest<string | undefined>)) ?? null, (m) => m.get(key) ?? null);
  }
  set(key: string, value: string): Promise<void> {
    return this.safe(async () => void (await run('readwrite', (s) => s.put(value, key))), (m) => void m.set(key, value));
  }
  delete(key: string): Promise<void> {
    return this.safe(async () => void (await run('readwrite', (s) => s.delete(key))), (m) => void m.delete(key));
  }
}
