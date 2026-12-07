export type SecretStore = {
  get(id: string): Promise<unknown>;
  set(id: string, value: unknown): Promise<void>;
  delete(id: string): Promise<void>;
};

let sessionKey: string | null = null;

export function setSessionKey(value: string | null): void {
  const trimmed = value?.trim() ?? "";
  sessionKey = trimmed.length >= 8 ? trimmed : null;
}

export function getSessionKey(): string | null {
  return sessionKey;
}

export function memoryStore(): SecretStore {
  const map = new Map<string, unknown>();
  return {
    get: async (id) => map.get(id),
    set: async (id, value) => {
      map.set(id, value);
    },
    delete: async (id) => {
      map.delete(id);
    },
  };
}

export async function sealSecret(store: SecretStore, id: string, plaintext: string): Promise<void> {
  const key = await masterKey(store);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plaintext));
  await store.set(`secret:${id}`, {
    iv: Array.from(iv),
    ciphertext: Array.from(new Uint8Array(ciphertext)),
  });
}

export async function openSecret(store: SecretStore, id: string): Promise<string | null> {
  const record = await store.get(`secret:${id}`);
  if (!record || typeof record !== "object") return null;
  const iv = (record as { iv?: unknown }).iv;
  const ciphertext = (record as { ciphertext?: unknown }).ciphertext;
  if (!Array.isArray(iv) || !Array.isArray(ciphertext)) return null;
  const key = await masterKey(store);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: new Uint8Array(iv as number[]) },
    key,
    new Uint8Array(ciphertext as number[]),
  );
  return new TextDecoder().decode(plain);
}

export async function forgetSecret(store: SecretStore, id: string): Promise<void> {
  await store.delete(`secret:${id}`);
}

async function masterKey(store: SecretStore): Promise<CryptoKey> {
  const existing = await store.get("master");
  if (existing instanceof CryptoKey) return existing;
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  await store.set("master", key);
  return key;
}

export function browserStore(): Promise<SecretStore> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("This browser cannot store a key."));
      return;
    }
    const request = indexedDB.open("devkit-key-vault", 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("vault")) db.createObjectStore("vault");
    };
    request.onerror = () => reject(request.error ?? new Error("Key vault unavailable."));
    request.onsuccess = () => {
      const db = request.result;
      resolve({
        get: (id) => idb(db, "readonly", (store) => store.get(id)),
        set: async (id, value) => {
          await idb(db, "readwrite", (store) => store.put(value, id));
        },
        delete: async (id) => {
          await idb(db, "readwrite", (store) => store.delete(id));
        },
      });
    };
  });
}

function idb(db: IDBDatabase, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("vault", mode);
    const request = run(tx.objectStore("vault"));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Key vault request failed."));
  });
}
