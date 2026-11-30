import { errorMessage } from '../utils/safeOps';
import { UserData, TimeFormat, Address, ReverseAlias } from '../types';

type ReverseAliasSync = ReverseAlias;

export const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const QUOTA_ERROR_PATTERN = /QUOTA_BYTES|QuotaExceeded/;

const isQuotaError = (error: unknown): boolean => QUOTA_ERROR_PATTERN.test(errorMessage(error));

const modifiedAt = (record: { lastModified?: number; timestamp: number }): number =>
  record.lastModified || record.timestamp;

const mergeSameTimestamp = <T extends { notes?: string; tags?: string[] }>(existing: T, incoming: T): T => {
  const mergedNotes = (incoming.notes && !(existing.notes || '').includes(incoming.notes))
    ? `${existing.notes || ''} | ${incoming.notes}`.trim().replace(/^\| /, '')
    : existing.notes;
  const mergedTags = [...new Set([...(existing.tags || []), ...(incoming.tags || [])])];
  return { ...existing, notes: mergedNotes, tags: mergedTags.length > 0 ? mergedTags : existing.tags };
};

export const liveRecords = <T extends { deleted?: boolean }>(records: T[]): T[] =>
  records.filter(record => !record.deleted);

const slimTombstones = <T extends { deleted?: boolean; notes?: string; tags?: string[] }>(records: T[]): T[] => records.map(record => {
  if (!record.deleted) return record;
  const slim = { ...record };
  delete slim.notes;
  delete slim.tags;
  return slim;
});

export const trashRecords = <T extends { deleted?: boolean; purged?: boolean }>(records: T[]): T[] =>
  records.filter(record => record.deleted && !record.purged);

const withPurged = <T extends { deleted?: boolean; purged?: boolean; notes?: string; tags?: string[]; lastModified?: number; timestamp: number }>(base: T, a: T, b: T): T => {
  if (!a.deleted || !b.deleted || !(a.purged || b.purged) || modifiedAt(a) !== modifiedAt(b)) return base;
  const purged = { ...base, purged: true };
  delete purged.notes;
  delete purged.tags;
  return purged;
};

const hasUnsyncedChanges = <T extends { deleted?: boolean; purged?: boolean; lastModified?: number; timestamp: number }>(
  merged: T[],
  incoming: T[],
  keyOf: (record: T) => string
): boolean => {
  const byKey = new Map(incoming.map(record => [keyOf(record), record]));
  return merged.some(record => {
    const other = byKey.get(keyOf(record));
    if (!other) return !!record.deleted;
    return modifiedAt(record) > modifiedAt(other) || (!!record.purged && !other.purged);
  });
};

export const pruneTombstones = <T extends { deleted?: boolean; lastModified?: number; timestamp: number }>(
  records: T[],
  now: number = Date.now()
): T[] => records.filter(record => !record.deleted || modifiedAt(record) > now - TOMBSTONE_TTL_MS);

const mergeAddressRecords = (localAddresses: Address[], syncAddresses: Address[]): Address[] => {
  const merged = new Map<string, Address>();

  [...localAddresses, ...syncAddresses].forEach(addr => {
    const existing = merged.get(addr.value);

    if (!existing) {
      merged.set(addr.value, {
        ...addr,
        lastModified: modifiedAt(addr)
      });
      return;
    }

    const existingMod = modifiedAt(existing);
    const incomingMod = modifiedAt(addr);

    if (incomingMod > existingMod) {
      merged.set(addr.value, withPurged({
        ...addr,
        active: addr.active ?? existing.active,
        source: addr.source ?? existing.source
      }, addr, existing));
    } else {
      merged.set(addr.value, withPurged({
        ...(incomingMod === existingMod ? mergeSameTimestamp(existing, addr) : existing),
        active: existing.active ?? addr.active,
        source: existing.source ?? addr.source
      }, addr, existing));
    }
  });

  return Array.from(merged.values()).sort((a, b) => b.timestamp - a.timestamp);
};

const mergeReverseAliasRecords = (local: ReverseAliasSync[], sync: ReverseAliasSync[]): ReverseAliasSync[] => {
  const merged = new Map<string, ReverseAliasSync>();

  [...local, ...sync].forEach(alias => {
    const existing = merged.get(alias.recipientEmail);

    if (!existing) {
      merged.set(alias.recipientEmail, {
        ...alias,
        lastModified: modifiedAt(alias),
      });
      return;
    }

    const existingMod = modifiedAt(existing);
    const incomingMod = modifiedAt(alias);

    if (incomingMod > existingMod) {
      merged.set(alias.recipientEmail, withPurged(alias, alias, existing));
    } else if (incomingMod === existingMod) {
      merged.set(alias.recipientEmail, withPurged(mergeSameTimestamp(existing, alias), alias, existing));
    } else {
      merged.set(alias.recipientEmail, withPurged(existing, alias, existing));
    }
  });

  return Array.from(merged.values()).sort((a, b) => b.timestamp - a.timestamp);
};

export interface SyncOptions {
  enabled: boolean;
  addresses: boolean;
  reverseAliases: boolean;
  session: boolean;
  syncAccounts: string[];
}

interface SessionSyncData {
  accounts: Array<{ userData: UserData; username: string; lastUsed: number }>;
  currentAccount: string;
  settings: {
    hideUserInfo: boolean;
    hideGeneratedAddresses: boolean;
    hideReverseAliases: boolean;
    contextMenuEnabled: boolean;
    themeMode: string;
    timeFormat?: TimeFormat;
  };
}

const DEFAULT_SYNC_OPTIONS: SyncOptions = {
  enabled: false,
  addresses: true,
  reverseAliases: true,
  session: false,
  syncAccounts: [],
};

export class SyncService {
  private static SYNC_OPTIONS_KEY = 'syncOptions';
  private static SYNC_ENABLED_KEY = 'syncEnabled';
  private static SYNC_LAST_SYNC_KEY = 'lastSyncTime';
  private static COMPRESSION_THRESHOLD = 4096;

  private syncLock: Promise<void> = Promise.resolve();
  private queuedWrites = new Map<string, {
    data: any[];
    waiters: Array<{ resolve: () => void; reject: (error: unknown) => void }>;
  }>();

  private acquireLock(): Promise<() => void> {
    let release: () => void;
    const newLock = new Promise<void>(resolve => { release = resolve; });
    const waitForPrev = this.syncLock;
    this.syncLock = newLock;
    return waitForPrev.then(() => release!);
  }

  async flushPendingWrites(): Promise<void> {
    const release = await this.acquireLock();
    release();
  }

  private queueSyncWrite(accountKey: string, data: any[]): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const queued = this.queuedWrites.get(accountKey);
      if (queued) {
        queued.data = data;
        queued.waiters.push({ resolve, reject });
        return;
      }

      const entry = { data, waiters: [{ resolve, reject }] };
      this.queuedWrites.set(accountKey, entry);

      this.acquireLock().then(async release => {
        this.queuedWrites.delete(accountKey);
        try {
          await this.executeSyncWrite(accountKey, entry.data);
          entry.waiters.forEach(waiter => waiter.resolve());
        } catch (error) {
          entry.waiters.forEach(waiter => waiter.reject(error));
        } finally {
          release();
        }
      });
    });
  }

  private validateAddresses(data: any[]): Address[] {
    if (!Array.isArray(data)) return [];
    return data.filter(item =>
      item &&
      typeof item.value === 'string' &&
      typeof item.timestamp === 'number'
    );
  }

  private validateReverseAliases(data: any[]): ReverseAliasSync[] {
    if (!Array.isArray(data)) return [];
    return data.filter(item =>
      item &&
      typeof item.recipientEmail === 'string' &&
      typeof item.alias === 'string' &&
      typeof item.timestamp === 'number'
    );
  }

  async getSyncOptions(): Promise<SyncOptions> {
    const result = await chrome.storage.local.get([SyncService.SYNC_OPTIONS_KEY, SyncService.SYNC_ENABLED_KEY]);

    if (result[SyncService.SYNC_OPTIONS_KEY]) {
      return { ...DEFAULT_SYNC_OPTIONS, ...result[SyncService.SYNC_OPTIONS_KEY] };
    }

    if (result[SyncService.SYNC_ENABLED_KEY] !== undefined) {
      const migrated: SyncOptions = {
        ...DEFAULT_SYNC_OPTIONS,
        enabled: result[SyncService.SYNC_ENABLED_KEY],
      };
      await chrome.storage.local.set({ [SyncService.SYNC_OPTIONS_KEY]: migrated });
      await chrome.storage.local.remove(SyncService.SYNC_ENABLED_KEY);
      return migrated;
    }

    return { ...DEFAULT_SYNC_OPTIONS };
  }

  async setSyncOptions(options: Partial<SyncOptions>): Promise<void> {
    const current = await this.getSyncOptions();
    const updated = { ...current, ...options };
    await chrome.storage.local.set({ [SyncService.SYNC_OPTIONS_KEY]: updated });
  }

  private async isAccountSyncEnabled(username: string): Promise<boolean> {
    const options = await this.getSyncOptions();
    if (!options.enabled) return false;
    if (options.syncAccounts.length === 0) return true;
    return options.syncAccounts.includes(username);
  }

  private async compressData(data: string): Promise<string> {
    try {
      if (typeof CompressionStream === 'undefined') {
        console.warn('CompressionStream not available, storing uncompressed');
        return data;
      }

      const stream = new Blob([data]).stream();
      const compressedStream = stream.pipeThrough(
        new CompressionStream('gzip')
      );
      
      const reader = compressedStream.getReader();
      const chunks: Uint8Array[] = [];
      
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
      }
      
      const totalLength = chunks.reduce((acc, chunk) => acc + chunk.length, 0);
      const compressed = new Uint8Array(totalLength);
      let offset = 0;
      for (const chunk of chunks) {
        compressed.set(chunk, offset);
        offset += chunk.length;
      }
      
      const base64 = btoa(String.fromCharCode(...compressed));
      return `__COMPRESSED__${base64}`;
    } catch (error) {
      console.error('Compression error:', error);
      return data;
    }
  }

  private async decompressData(data: any): Promise<string> {
    if (!data) {
      return '[]';
    }

    if (typeof data !== 'string') {
      return JSON.stringify(data);
    }

    if (!data.startsWith('__COMPRESSED__')) {
      return data;
    }

    try {
      if (typeof DecompressionStream === 'undefined') {
        console.error('DecompressionStream not available');
        return data;
      }

      const base64 = data.replace('__COMPRESSED__', '');
      const compressedData = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
      
      const stream = new Blob([compressedData]).stream();
      const decompressedStream = stream.pipeThrough(
        new DecompressionStream('gzip')
      );
      
      const reader = decompressedStream.getReader();
      const chunks: Uint8Array[] = [];
      
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
      }
      
      const totalLength = chunks.reduce((acc, chunk) => acc + chunk.length, 0);
      const decompressed = new Uint8Array(totalLength);
      let offset = 0;
      for (const chunk of chunks) {
        decompressed.set(chunk, offset);
        offset += chunk.length;
      }
      
      const decoder = new TextDecoder();
      return decoder.decode(decompressed);
    } catch (error) {
      console.error('Decompression error:', error);
      return typeof data === 'string' ? data : JSON.stringify(data);
    }
  }

  private async getCurrentUsername(): Promise<string | null> {
    const result = await chrome.storage.local.get('user_data');
    const userData = result.user_data;
    return userData?.user?.username || null;
  }

  async isSyncEnabled(): Promise<boolean> {
    const options = await this.getSyncOptions();
    return options.enabled;
  }

  async setSyncEnabled(enabled: boolean): Promise<{ success: boolean; message: string }> {
    await this.setSyncOptions({ enabled });

    if (enabled) {
      return await this.migrateToSync();
    }

    return { success: true, message: 'Sync disabled' };
  }

  private async migrateDataToSync(localData: any[], syncKey: string, mergeFn: (local: any[], sync: any[]) => Promise<any[]>, validateFn: (data: any[]) => any[]): Promise<{ count: number; error?: string }> {
    const dataWithTimestamp = localData.map((item: any) => ({
      ...item,
      lastModified: item.lastModified || item.timestamp,
    }));

    const syncResult = await chrome.storage.sync.get(syncKey);
    let syncData: any[] = [];

    if (syncResult[syncKey]) {
      const decompressed = await this.decompressData(syncResult[syncKey]);
      try {
        syncData = validateFn(JSON.parse(decompressed));
      } catch {
        syncData = [];
      }
    }

    const merged = pruneTombstones(await mergeFn(dataWithTimestamp, syncData));

    const mergedJson = JSON.stringify(merged);
    const finalData = mergedJson.length > SyncService.COMPRESSION_THRESHOLD
      ? await this.compressData(mergedJson)
      : mergedJson;

    const dataSize = new Blob([finalData]).size;
    if (dataSize > 8000) {
      return { count: 0, error: `Data too large (${Math.round(dataSize / 1024)}KB). Maximum is 8KB per account.` };
    }

    await chrome.storage.sync.set({
      [syncKey]: finalData,
      [SyncService.SYNC_LAST_SYNC_KEY]: Date.now(),
    });

    return { count: merged.length };
  }

  async migrateToSync(): Promise<{ success: boolean; message: string }> {
    try {
      const username = await this.getCurrentUsername();
      if (!username) {
        return { success: false, message: 'No user logged in' };
      }

      const options = await this.getSyncOptions();
      const parts: string[] = [];

      if (options.addresses) {
        const accountKey = `addresses_${username}`;
        const localResult = await chrome.storage.local.get(accountKey);
        const localAddresses = localResult[accountKey] || [];

        if (localAddresses.length > 0) {
          const result = await this.migrateDataToSync(
            localAddresses, accountKey,
            (l: any[], s: any[]) => this.mergeAddresses(l, s),
            (d: any[]) => this.validateAddresses(d)
          );
          if (result.error) return { success: false, message: result.error };
          parts.push(`${result.count} addresses`);
        }

        const localData = await chrome.storage.local.get('user_data');
        if (localData.user_data?.stats?.addresses_generated) {
          await this.syncTotalCount(localData.user_data.stats.addresses_generated);
        }
      }

      if (options.reverseAliases) {
        const aliasKey = `reverse_aliases_${username}`;
        const localResult = await chrome.storage.local.get(aliasKey);
        const localAliases = localResult[aliasKey] || [];

        if (localAliases.length > 0) {
          const result = await this.migrateDataToSync(
            localAliases, aliasKey,
            (l: any[], s: any[]) => this.mergeReverseAliases(l, s),
            (d: any[]) => this.validateReverseAliases(d)
          );
          if (result.error) return { success: false, message: result.error };
          parts.push(`${result.count} send addresses`);
        }
      }

      if (options.session) {
        await this.saveSessionToSync();
        parts.push('session data');
      }

      if (parts.length === 0) {
        await chrome.storage.sync.set({ [SyncService.SYNC_LAST_SYNC_KEY]: Date.now() });
        return { success: true, message: 'No data to migrate' };
      }

      return {
        success: true,
        message: `Successfully synced ${parts.join(', ')}`,
      };
    } catch (error: unknown) {
      console.error('Migration error:', error);

      if (isQuotaError(error)) {
        return {
          success: false,
          message: 'Storage quota exceeded. Try reducing the amount of synced data.',
        };
      }

      return {
        success: false,
        message: errorMessage(error) || 'Migration failed',
      };
    }
  }

  async mergeAddresses(localAddresses: Address[], syncAddresses: Address[]): Promise<Address[]> {
    return mergeAddressRecords(localAddresses, syncAddresses);
  }

  async saveAddressesToSync(username: string, addresses: Address[]): Promise<void> {
    const options = await this.getSyncOptions();
    if (!options.enabled || !options.addresses || !await this.isAccountSyncEnabled(username)) {
      return;
    }

    const accountKey = `addresses_${username}`;

    const addressesWithTimestamp = pruneTombstones(addresses).map(addr => ({
      ...addr,
      lastModified: addr.lastModified || addr.timestamp
    }));

    return this.queueSyncWrite(accountKey, addressesWithTimestamp);
  }

  private async writeSyncList(accountKey: string, data: any[]): Promise<void> {
    const jsonData = JSON.stringify(data);
    const dataToStore = jsonData.length > SyncService.COMPRESSION_THRESHOLD
      ? await this.compressData(jsonData)
      : jsonData;

    await chrome.storage.sync.set({
      [accountKey]: dataToStore,
      [SyncService.SYNC_LAST_SYNC_KEY]: Date.now()
    });
  }

  private async executeSyncWrite(accountKey: string, data: any[]): Promise<void> {
    try {
      try {
        await this.writeSyncList(accountKey, data);
      } catch (error: unknown) {
        if (!isQuotaError(error) || !data.some(record => record.deleted)) throw error;
        await this.writeSyncList(accountKey, slimTombstones(data));
      }
    } catch (error: unknown) {
      console.error('Sync save error:', error);

      if (isQuotaError(error)) {
        await this.setSyncEnabled(false);
        chrome.runtime.sendMessage({ action: 'syncAutoDisabled', reason: 'quota_exceeded' }).catch(() => {});
        throw new Error('Sync quota exceeded. Sync has been disabled.');
      }

      throw error;
    }
  }

  async getAddressesFromSync(username: string): Promise<Address[] | null> {
    const options = await this.getSyncOptions();
    if (!options.enabled || !options.addresses || !await this.isAccountSyncEnabled(username)) {
      return null;
    }

    const accountKey = `addresses_${username}`;

    try {
      const result = await chrome.storage.sync.get(accountKey);
      
      if (!result[accountKey]) {
        return [];
      }

      const data = result[accountKey];
      const jsonData = await this.decompressData(data);
      let addresses: Address[];
      try {
        addresses = this.validateAddresses(JSON.parse(jsonData));
      } catch {
        addresses = [];
      }

      return addresses;
    } catch (error) {
      console.error('Sync get error:', error);
      return null;
    }
  }

  async handleSyncChange(accountKey: string, newValue: any): Promise<void> {
    const options = await this.getSyncOptions();
    if (!options.enabled || !options.addresses) {
      return;
    }

    const username = accountKey.replace('addresses_', '');
    const currentUsername = await this.getCurrentUsername();

    if (username !== currentUsername) {
      return;
    }

    let pushBack: Address[] | null = null;
    const release = await this.acquireLock();
    try {
      const jsonData = await this.decompressData(newValue);
      let syncAddresses: Address[];
      try {
        syncAddresses = this.validateAddresses(JSON.parse(jsonData));
      } catch {
        syncAddresses = [];
      }

      const localResult = await chrome.storage.local.get(accountKey);
      const localAddresses = localResult[accountKey] || [];

      const mergedAddresses = pruneTombstones(await this.mergeAddresses(localAddresses, syncAddresses));

      await chrome.storage.local.set({ [accountKey]: mergedAddresses });

      if (syncAddresses.length > 0 && hasUnsyncedChanges(mergedAddresses, syncAddresses, addr => addr.value)) {
        pushBack = mergedAddresses;
      }
    } finally {
      release();
    }

    if (pushBack) {
      try {
        await this.saveAddressesToSync(username, pushBack);
      } catch (error) {
        console.error('Sync error (non-fatal):', error);
      }
    }
  }

  async mergeReverseAliases(local: ReverseAliasSync[], sync: ReverseAliasSync[]): Promise<ReverseAliasSync[]> {
    return mergeReverseAliasRecords(local, sync);
  }

  async saveReverseAliasesToSync(username: string, aliases: ReverseAliasSync[]): Promise<void> {
    const options = await this.getSyncOptions();
    if (!options.enabled || !options.reverseAliases || !await this.isAccountSyncEnabled(username)) {
      return;
    }

    const accountKey = `reverse_aliases_${username}`;

    const aliasesWithTimestamp = pruneTombstones(aliases).map(alias => ({
      ...alias,
      lastModified: alias.lastModified || alias.timestamp,
    }));

    return this.queueSyncWrite(accountKey, aliasesWithTimestamp);
  }

  async getReverseAliasesFromSync(username: string): Promise<ReverseAliasSync[] | null> {
    const options = await this.getSyncOptions();
    if (!options.enabled || !options.reverseAliases || !await this.isAccountSyncEnabled(username)) {
      return null;
    }

    const accountKey = `reverse_aliases_${username}`;

    try {
      const result = await chrome.storage.sync.get(accountKey);
      if (!result[accountKey]) {
        return [];
      }

      const jsonData = await this.decompressData(result[accountKey]);
      let aliases: ReverseAliasSync[];
      try {
        aliases = this.validateReverseAliases(JSON.parse(jsonData));
      } catch {
        aliases = [];
      }

      return aliases;
    } catch (error) {
      console.error('Sync get reverse aliases error:', error);
      return null;
    }
  }

  async handleReverseAliasSyncChange(accountKey: string, newValue: any): Promise<void> {
    const options = await this.getSyncOptions();
    if (!options.enabled || !options.reverseAliases) {
      return;
    }

    const username = accountKey.replace('reverse_aliases_', '');
    const currentUsername = await this.getCurrentUsername();

    if (username !== currentUsername) {
      return;
    }

    let pushBack: ReverseAliasSync[] | null = null;
    const release = await this.acquireLock();
    try {
      const jsonData = await this.decompressData(newValue);
      let syncAliases: ReverseAliasSync[];
      try {
        syncAliases = this.validateReverseAliases(JSON.parse(jsonData));
      } catch {
        syncAliases = [];
      }

      const localResult = await chrome.storage.local.get(accountKey);
      const localAliases = localResult[accountKey] || [];

      const mergedAliases = pruneTombstones(await this.mergeReverseAliases(localAliases, syncAliases));

      await chrome.storage.local.set({ [accountKey]: mergedAliases });

      if (syncAliases.length > 0 && hasUnsyncedChanges(mergedAliases, syncAliases, alias => alias.recipientEmail)) {
        pushBack = mergedAliases;
      }
    } finally {
      release();
    }

    if (pushBack) {
      try {
        await this.saveReverseAliasesToSync(username, pushBack);
      } catch (error) {
        console.error('Sync error (non-fatal):', error);
      }
    }
  }

  async syncSessionIfEnabled(): Promise<void> {
    try {
      const options = await this.getSyncOptions();
      if (!options.enabled || !options.session) {
        return;
      }
      await this.saveSessionToSync(true);
    } catch (error) {
      console.error('Session sync error (non-fatal):', error);
    }
  }

  private async getSyncedSessionAccounts(): Promise<SessionSyncData['accounts']> {
    const result = await chrome.storage.sync.get('session_data');
    if (!result.session_data) return [];
    const sessionData = JSON.parse(await this.decompressData(result.session_data));
    return Array.isArray(sessionData?.accounts) ? sessionData.accounts : [];
  }

  async saveSessionToSync(keepOtherAccounts: boolean = false): Promise<void> {
    const options = await this.getSyncOptions();
    if (!options.enabled || !options.session) {
      return;
    }

    try {
      const result = await chrome.storage.local.get(['accounts', 'currentAccount', 'hide_user_info', 'hide_generated_addresses', 'hide_reverse_aliases', 'contextMenuEnabled', 'time_format']);
      const accounts: Array<{ userData: UserData; username: string; lastUsed: number }> = result.accounts || [];

      const filteredAccounts = options.syncAccounts.length > 0
        ? accounts.filter(acc => options.syncAccounts.includes(acc.username))
        : accounts;

      if (filteredAccounts.length === 0) return;

      const otherAccounts = keepOtherAccounts
        ? (await this.getSyncedSessionAccounts()).filter(acc => !filteredAccounts.some(own => own.username === acc.username))
        : [];

      const sessionData: SessionSyncData = {
        accounts: [...filteredAccounts, ...otherAccounts],
        currentAccount: result.currentAccount || '',
        settings: {
          hideUserInfo: result.hide_user_info || false,
          hideGeneratedAddresses: result.hide_generated_addresses || false,
          hideReverseAliases: result.hide_reverse_aliases || false,
          contextMenuEnabled: result.contextMenuEnabled || false,
          themeMode: (await chrome.storage.local.get('themeMode')).themeMode || 'system',
          timeFormat: result.time_format === '24h' ? '24h' : '12h',
        },
      };

      const jsonData = JSON.stringify(sessionData);
      const dataToStore = jsonData.length > SyncService.COMPRESSION_THRESHOLD
        ? await this.compressData(jsonData)
        : jsonData;

      await chrome.storage.sync.set({
        session_data: dataToStore,
        [SyncService.SYNC_LAST_SYNC_KEY]: Date.now(),
      });
    } catch (error) {
      console.error('Session sync save error:', error);
    }
  }

  async removeAccountFromSync(username: string): Promise<void> {
    try {
      await chrome.storage.sync.remove([
        `addresses_${username}`,
        `reverse_aliases_${username}`,
        `total_count_${username}`,
      ]);

      const result = await chrome.storage.sync.get('session_data');
      if (!result.session_data) return;

      let sessionData: SessionSyncData;
      try {
        sessionData = JSON.parse(await this.decompressData(result.session_data));
      } catch {
        return;
      }
      if (!Array.isArray(sessionData.accounts)) return;

      const remaining = sessionData.accounts.filter(acc => acc.username !== username);
      if (remaining.length === sessionData.accounts.length) return;

      if (remaining.length === 0) {
        await chrome.storage.sync.remove('session_data');
        return;
      }

      const updated: SessionSyncData = {
        ...sessionData,
        accounts: remaining,
        currentAccount: sessionData.currentAccount === username
          ? remaining[0].username
          : sessionData.currentAccount,
      };
      const jsonData = JSON.stringify(updated);
      const dataToStore = jsonData.length > SyncService.COMPRESSION_THRESHOLD
        ? await this.compressData(jsonData)
        : jsonData;

      await chrome.storage.sync.set({
        session_data: dataToStore,
        [SyncService.SYNC_LAST_SYNC_KEY]: Date.now(),
      });
    } catch (error) {
      console.error('Error removing account from sync:', error);
    }
  }

  async getSessionFromSync(): Promise<SessionSyncData | null> {
    const options = await this.getSyncOptions();
    if (!options.enabled || !options.session) {
      return null;
    }

    try {
      const result = await chrome.storage.sync.get('session_data');
      if (!result.session_data) return null;

      const jsonData = await this.decompressData(result.session_data);
      try {
        const parsed = JSON.parse(jsonData);
        if (parsed && Array.isArray(parsed.accounts)) {
          return parsed as SessionSyncData;
        }
      } catch {}
      return null;
    } catch (error) {
      console.error('Session sync get error:', error);
      return null;
    }
  }

  async handleSessionSyncChange(newValue: any): Promise<void> {
    const options = await this.getSyncOptions();
    if (!options.enabled || !options.session) {
      return;
    }

    try {
      const jsonData = await this.decompressData(newValue);
      let sessionData: SessionSyncData;
      try {
        sessionData = JSON.parse(jsonData);
        if (!sessionData || !Array.isArray(sessionData.accounts)) return;
      } catch {
        return;
      }

      const localResult = await chrome.storage.local.get('accounts');
      const localAccounts: Array<{ username: string }> = localResult.accounts || [];
      const localUsernames = new Set(localAccounts.map(a => a.username));

      const newAccounts = sessionData.accounts.filter(a => !localUsernames.has(a.username));

      if (newAccounts.length > 0) {
        chrome.runtime.sendMessage({
          action: 'syncSessionAvailable',
          newAccounts: newAccounts.map(a => a.username),
          sessionData,
        }).catch(() => {});
      }
    } catch (error) {
      console.error('Session sync change error:', error);
    }
  }

  async restoreSessionFromSync(sessionData: SessionSyncData): Promise<{ restored: number }> {
    const localResult = await chrome.storage.local.get(['accounts', 'currentAccount']);
    const localAccounts: Array<{ userData: UserData; username: string; lastUsed: number }> = localResult.accounts || [];
    const localMap = new Map(localAccounts.map(a => [a.username, a]));

    let restored = 0;
    for (const syncAccount of sessionData.accounts) {
      const existing = localMap.get(syncAccount.username);
      if (!existing) {
        localMap.set(syncAccount.username, syncAccount);
        restored++;
      } else if (syncAccount.lastUsed > existing.lastUsed) {
        localMap.set(syncAccount.username, syncAccount);
      }
    }

    const mergedAccounts = Array.from(localMap.values());
    const updates: Record<string, any> = { accounts: mergedAccounts };

    if (!localResult.currentAccount && sessionData.currentAccount) {
      updates.currentAccount = sessionData.currentAccount;
      const currentAcc = localMap.get(sessionData.currentAccount);
      if (currentAcc) {
        updates.user_data = currentAcc.userData;
        updates.access_token = currentAcc.userData.user.access_token;
        updates.loginState = 'dashboard';
      }
    }

    await chrome.storage.local.set(updates);

    if (sessionData.settings) {
      await chrome.storage.local.set({
        hide_user_info: sessionData.settings.hideUserInfo,
        hide_generated_addresses: sessionData.settings.hideGeneratedAddresses,
        hide_reverse_aliases: sessionData.settings.hideReverseAliases,
        contextMenuEnabled: sessionData.settings.contextMenuEnabled,
        time_format: sessionData.settings.timeFormat === '24h' ? '24h' : '12h',
      });
      if (sessionData.settings.themeMode) {
        await chrome.storage.local.set({ themeMode: sessionData.settings.themeMode });
      }
    }

    return { restored };
  }

  async pullFromSync(): Promise<{ success: boolean; message: string }> {
    const options = await this.getSyncOptions();
    if (!options.enabled) {
      return { success: false, message: 'Sync is not enabled' };
    }

    try {
      const username = await this.getCurrentUsername();
      if (!username) {
        return { success: false, message: 'No user logged in' };
      }

      const parts: string[] = [];

      if (options.addresses && await this.isAccountSyncEnabled(username)) {
        const accountKey = `addresses_${username}`;
        const syncResult = await chrome.storage.sync.get(accountKey);

        if (syncResult[accountKey]) {
          const jsonData = await this.decompressData(syncResult[accountKey]);
          let syncAddresses: Address[];
          try {
            syncAddresses = this.validateAddresses(JSON.parse(jsonData));
          } catch {
            syncAddresses = [];
          }

          const localResult = await chrome.storage.local.get(accountKey);
          const localAddresses = localResult[accountKey] || [];
          const mergedAddresses = pruneTombstones(await this.mergeAddresses(localAddresses, syncAddresses));

          await chrome.storage.local.set({ [accountKey]: mergedAddresses });

          const localData = await chrome.storage.local.get('user_data');
          if (localData.user_data?.stats?.addresses_generated) {
            const syncedCount = await this.syncTotalCount(localData.user_data.stats.addresses_generated);
            if (syncedCount !== localData.user_data.stats.addresses_generated) {
              localData.user_data.stats.addresses_generated = syncedCount;
              await chrome.storage.local.set({ user_data: localData.user_data });

              const result = await chrome.storage.local.get(['accounts', 'currentAccount']);
              if (result.accounts && result.currentAccount === username) {
                const updatedAccounts = result.accounts.map((acc: any) => {
                  if (acc.username === username) {
                    return { ...acc, userData: { ...acc.userData, stats: { ...acc.userData.stats, addresses_generated: syncedCount } } };
                  }
                  return acc;
                });
                await chrome.storage.local.set({ accounts: updatedAccounts });
              }
            }
          }

          parts.push(`${mergedAddresses.length} addresses`);
        }
      }

      if (options.reverseAliases && await this.isAccountSyncEnabled(username)) {
        const aliasKey = `reverse_aliases_${username}`;
        const syncResult = await chrome.storage.sync.get(aliasKey);

        if (syncResult[aliasKey]) {
          const jsonData = await this.decompressData(syncResult[aliasKey]);
          let syncAliases: ReverseAliasSync[];
          try {
            syncAliases = this.validateReverseAliases(JSON.parse(jsonData));
          } catch {
            syncAliases = [];
          }

          const localResult = await chrome.storage.local.get(aliasKey);
          const localAliases = localResult[aliasKey] || [];
          const mergedAliases = pruneTombstones(await this.mergeReverseAliases(localAliases, syncAliases));

          await chrome.storage.local.set({ [aliasKey]: mergedAliases });

          parts.push(`${mergedAliases.length} send addresses`);
        }
      }

      if (options.session) {
        const sessionData = await this.getSessionFromSync();
        if (sessionData && sessionData.accounts.length > 0) {
          const localResult = await chrome.storage.local.get('accounts');
          const localAccounts: Array<{ username: string }> = localResult.accounts || [];
          const localUsernames = new Set(localAccounts.map(a => a.username));
          const newAccounts = sessionData.accounts.filter(a => !localUsernames.has(a.username));

          if (newAccounts.length > 0) {
            chrome.runtime.sendMessage({
              action: 'syncSessionAvailable',
              newAccounts: newAccounts.map(a => a.username),
              sessionData,
            }).catch(() => {});
          }
          parts.push('session data');
        }
      }

      return {
        success: true,
        message: parts.length > 0 ? `Successfully synced ${parts.join(', ')}` : 'No synced data found',
      };
    } catch (error: unknown) {
      console.error('Pull from sync error:', error);
      return {
        success: false,
        message: errorMessage(error) || 'Failed to pull from sync',
      };
    }
  }

  async syncTotalCount(localCount: number): Promise<number> {
    const syncEnabled = await this.isSyncEnabled();
    if (!syncEnabled) {
      return localCount;
    }

    try {
      const username = await this.getCurrentUsername();
      if (!username) {
        return localCount;
      }

      const countKey = `total_count_${username}`;
      const syncResult = await chrome.storage.sync.get(countKey);
      const syncCount = syncResult[countKey] || 0;
      const maxCount = Math.max(localCount, syncCount);

      if (maxCount !== syncCount) {
        await chrome.storage.sync.set({ [countKey]: maxCount });
      }

      return maxCount;
    } catch (error) {
      console.error('Error syncing total count:', error);
      return localCount;
    }
  }

  async getSyncStats(): Promise<{
    enabled: boolean;
    lastSync: number | null;
    bytesInUse: number;
    quotaBytes: number;
    percentUsed: number;
  }> {
    const enabled = await this.isSyncEnabled();
    const lastSyncResult = await chrome.storage.sync.get(SyncService.SYNC_LAST_SYNC_KEY);
    const lastSync = lastSyncResult[SyncService.SYNC_LAST_SYNC_KEY] || null;

    try {
      const bytesInUse = await chrome.storage.sync.getBytesInUse();
      const quotaBytes = chrome.storage.sync.QUOTA_BYTES || 102400;
      const percentUsed = (bytesInUse / quotaBytes) * 100;

      return {
        enabled,
        lastSync,
        bytesInUse,
        quotaBytes,
        percentUsed
      };
    } catch (error) {
      return {
        enabled,
        lastSync,
        bytesInUse: 0,
        quotaBytes: 102400,
        percentUsed: 0
      };
    }
  }
}

export const syncService = new SyncService();
