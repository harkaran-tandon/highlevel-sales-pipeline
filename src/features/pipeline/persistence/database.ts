import type {
  PersistedClientState,
  PersistedOperationRecord,
  PersistedSession,
  PersistenceMetadata,
} from './persistenceTypes';
import type { Deal } from '../types';

const DATABASE_NAME = 'highlevel-sales-pipeline';
const DATABASE_VERSION = 1;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable.'));
      return;
    }
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains('metadata')) {
        database.createObjectStore('metadata');
      }
      if (!database.objectStoreNames.contains('deals')) {
        database.createObjectStore('deals', { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains('operations')) {
        database.createObjectStore('operations', { keyPath: 'operationId' });
      }
      if (!database.objectStoreNames.contains('clientState')) {
        database.createObjectStore('clientState');
      }
      if (!database.objectStoreNames.contains('simulatorSettings')) {
        database.createObjectStore('simulatorSettings');
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Unable to open IndexedDB.'));
    request.onblocked = () =>
      reject(
        new Error(
          'Persistent storage is blocked by another browser context. Close other tabs and retry.',
        ),
      );
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('IndexedDB transaction aborted.'));
    transaction.onerror = () =>
      reject(transaction.error ?? new Error('IndexedDB transaction failed.'));
  });
}

function getValue<T>(
  store: IDBObjectStore,
  key: IDBValidKey,
): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const request = store.get(key);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () =>
      reject(request.error ?? new Error('Unable to read persistent storage.'));
  });
}

function getAll<T>(store: IDBObjectStore): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const request = store.getAll();
    request.onsuccess = () => resolve(request.result as T[]);
    request.onerror = () =>
      reject(request.error ?? new Error('Unable to read persistent storage.'));
  });
}

export class IndexedDbPipelinePersistence {
  private databasePromise: Promise<IDBDatabase> | null = null;

  private database(): Promise<IDBDatabase> {
    this.databasePromise ??= openDatabase();
    return this.databasePromise;
  }

  async load(): Promise<PersistedSession | null> {
    const metadata = await this.runReadonly<PersistenceMetadata | undefined>(
      'metadata',
      (store) => getValue(store, 'current'),
    );
    if (!metadata) return null;
    const changedDeals = await this.runReadonly<Deal[]>('deals', (store) =>
      getAll<Deal>(store),
    );
    const operations = await this.runReadonly<PersistedOperationRecord[]>(
      'operations',
      (store) => getAll<PersistedOperationRecord>(store),
    );
    const clientState = await this.runReadonly<
      PersistedClientState | undefined
    >('clientState', (store) => getValue(store, 'current'));
    const simulatorSettings = await this.runReadonly<
      NonNullable<PersistedSession['simulatorSettings']> | undefined
    >('simulatorSettings', (store) => getValue(store, 'current'));
    return {
      metadata,
      changedDeals,
      operations,
      clientState: clientState ?? null,
      simulatorSettings: simulatorSettings ?? null,
    };
  }

  async initialize(metadata: PersistenceMetadata): Promise<void> {
    await this.persistMetadata(metadata);
  }

  async persistMetadata(metadata: PersistenceMetadata): Promise<void> {
    const database = await this.database();
    const transaction = database.transaction(['metadata'], 'readwrite');
    transaction.objectStore('metadata').put(metadata, 'current');
    await transactionDone(transaction);
  }

  async persistDeals(
    deals: readonly Deal[],
    operations: readonly PersistedOperationRecord[],
  ): Promise<void> {
    const database = await this.database();
    const transaction = database.transaction(
      ['deals', 'operations'],
      'readwrite',
    );
    const dealStore = transaction.objectStore('deals');
    for (const deal of deals) dealStore.put(deal);
    const operationStore = transaction.objectStore('operations');
    for (const operation of operations) operationStore.put(operation);
    await transactionDone(transaction);
  }

  async persistOperation(operation: PersistedOperationRecord): Promise<void> {
    const database = await this.database();
    const transaction = database.transaction(['operations'], 'readwrite');
    transaction.objectStore('operations').put(operation);
    await transactionDone(transaction);
  }

  async persistClientState(state: PersistedClientState): Promise<void> {
    const database = await this.database();
    const transaction = database.transaction(['clientState'], 'readwrite');
    transaction.objectStore('clientState').put(state, 'current');
    await transactionDone(transaction);
  }

  async persistSimulatorSettings(
    settings: PersistedSession['simulatorSettings'],
  ): Promise<void> {
    if (!settings) return;
    const database = await this.database();
    const transaction = database.transaction(
      ['simulatorSettings'],
      'readwrite',
    );
    transaction.objectStore('simulatorSettings').put(settings, 'current');
    await transactionDone(transaction);
  }

  async clear(): Promise<void> {
    const database = await this.database();
    const transaction = database.transaction(
      ['metadata', 'deals', 'operations', 'clientState', 'simulatorSettings'],
      'readwrite',
    );
    for (const name of [
      'metadata',
      'deals',
      'operations',
      'clientState',
      'simulatorSettings',
    ] as const) {
      transaction.objectStore(name).clear();
    }
    await transactionDone(transaction);
  }

  private async runReadonly<T>(
    storeName: string,
    operation: (store: IDBObjectStore) => Promise<T>,
  ): Promise<T> {
    const database = await this.database();
    const transaction = database.transaction([storeName], 'readonly');
    const value = await operation(transaction.objectStore(storeName));
    await transactionDone(transaction);
    return value;
  }
}
