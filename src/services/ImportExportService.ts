import { StorageService } from './StorageService';
import { SyncService, syncService, liveRecords, pruneTombstones } from './SyncService';
import { QwackyBackup, BackupSummary, AddressSource, ReverseAlias, Address } from '../types';

type BackupAddressRecord = { value?: string; timestamp?: number; notes?: string; tags?: string[]; source?: AddressSource; active?: boolean };

const ALIAS_PATTERN = /^[a-z0-9._-]{1,64}$/;

export const normalizeAlias = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;

  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;

  let local = trimmed;
  if (trimmed.includes('@')) {
    const parts = trimmed.split('@');
    if (parts.length !== 2 || parts[1] !== 'duck.com') return null;
    local = parts[0];
  }

  return ALIAS_PATTERN.test(local) ? local : null;
};

export interface ImportAddressesResult {
  success: boolean;
  count: number;
  duplicates: number;
  invalid: number;
  error?: string;
}

const mergeImported = <T extends { deleted?: boolean; lastModified?: number; timestamp: number }>(
  existing: T[],
  incoming: T[],
  keyOf: (record: T) => string
): { merged: T[]; added: T[] } => {
  const liveKeys = new Set(liveRecords(existing).map(keyOf));
  const tombstonedKeys = new Set(existing.filter(record => record.deleted).map(keyOf));
  const now = Date.now();

  const added = incoming
    .filter(record => !liveKeys.has(keyOf(record)))
    .map(record => tombstonedKeys.has(keyOf(record)) ? { ...record, lastModified: now } : record);
  const addedKeys = new Set(added.map(keyOf));
  const kept = existing.filter(record => !(record.deleted && addedKeys.has(keyOf(record))));

  return { merged: pruneTombstones([...added, ...kept]), added };
};

const parseAddressList = (text: string): BackupAddressRecord[] => {
  const records: BackupAddressRecord[] = [];
  text.split(/\r?\n/).forEach(line => {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (/[|\t]/.test(trimmed)) {
      const [value = '', notes = '', tags = ''] = trimmed.split(/\s*[|\t]\s*/);
      records.push({
        value,
        notes: notes.trim(),
        tags: tags.split(/[,;]+/).map(tag => tag.trim()).filter(tag => tag !== ''),
        source: 'import'
      });
      return;
    }
    trimmed.split(/[\s,;]+/).filter(value => value !== '').forEach(value => records.push({ value, source: 'import' }));
  });
  return records;
};

const sanitizeBackupAddress = (record: BackupAddressRecord | null | undefined, username: string): Address | null => {
  const value = normalizeAlias(record?.value);
  if (!value || !record) return null;

  const timestamp = typeof record.timestamp === 'number' ? record.timestamp : Date.now();
  return {
    value,
    timestamp,
    lastModified: timestamp,
    notes: typeof record.notes === 'string' ? record.notes : '',
    tags: Array.isArray(record.tags) ? record.tags.filter((tag): tag is string => typeof tag === 'string') : [],
    username,
    ...(record.source || typeof record.timestamp !== 'number' ? { source: record.source || 'import' as const } : {}),
    ...(typeof record.active === 'boolean' ? { active: record.active } : {})
  };
};

const sanitizeBackupReverseAlias = (record: any, username: string): ReverseAlias | null => {
  if (!record || typeof record.recipientEmail !== 'string' || typeof record.alias !== 'string') return null;
  const recipientEmail = record.recipientEmail.trim();
  if (!recipientEmail) return null;

  const timestamp = typeof record.timestamp === 'number' ? record.timestamp : Date.now();
  return {
    recipientEmail,
    alias: record.alias,
    timestamp,
    lastModified: timestamp,
    notes: typeof record.notes === 'string' ? record.notes : '',
    tags: Array.isArray(record.tags) ? record.tags.filter((tag: unknown): tag is string => typeof tag === 'string') : [],
    username
  };
};

export class ImportExportService {
  private storage: StorageService;
  private sync: SyncService;

  constructor() {
    this.storage = new StorageService();
    this.sync = syncService;
  }

  private async persistAddresses(username: string, addresses: Address[]): Promise<void> {
    const key = `addresses_${username}`;
    await chrome.storage.local.set({ [key]: addresses });
    try {
      await this.sync.saveAddressesToSync(username, addresses);
    } catch (error) {
      console.error('Sync error (non-fatal):', error);
    }
  }

  private async persistReverseAliases(username: string, aliases: ReverseAlias[]): Promise<void> {
    const key = `reverse_aliases_${username}`;
    await chrome.storage.local.set({ [key]: aliases });
    try {
      await this.sync.saveReverseAliasesToSync(username, aliases);
    } catch (error) {
      console.error('Sync error (non-fatal):', error);
    }
  }

  async importAddresses(data: string): Promise<ImportAddressesResult> {
    if (!data || typeof data !== 'string' || data.trim() === '') {
      return { success: false, count: 0, duplicates: 0, invalid: 0, error: 'Import data is empty or invalid' };
    }

    let records: BackupAddressRecord[];
    try {
      const importData = JSON.parse(data);
      if (!importData.addresses || !Array.isArray(importData.addresses)) {
        return { success: false, count: 0, duplicates: 0, invalid: 0, error: 'Invalid format: missing addresses array' };
      }
      records = importData.addresses;
    } catch {
      return { success: false, count: 0, duplicates: 0, invalid: 0, error: 'Invalid JSON format' };
    }

    return this.importAddressRecords(records);
  }

  async importAddressList(text: string): Promise<ImportAddressesResult> {
    if (!text || typeof text !== 'string' || text.trim() === '') {
      return { success: false, count: 0, duplicates: 0, invalid: 0, error: 'Import data is empty or invalid' };
    }

    const records = parseAddressList(text);

    if (records.length === 0) {
      return { success: false, count: 0, duplicates: 0, invalid: 0, error: 'No addresses found in file' };
    }

    return this.importAddressRecords(records);
  }

  private async importAddressRecords(records: BackupAddressRecord[]): Promise<ImportAddressesResult> {
    try {
      const userData = await this.storage.getUserData();
      if (!userData || !userData.user || !userData.user.username) {
        return { success: false, count: 0, duplicates: 0, invalid: 0, error: 'User data not found. Please log in again.' };
      }
      const username = userData.user.username;

      let invalid = 0;
      let inFileDuplicates = 0;
      const seen = new Set<string>();
      const importedAddresses: Address[] = [];

      for (const record of records) {
        const sanitized = sanitizeBackupAddress(record, username);
        if (!sanitized) {
          invalid++;
          continue;
        }
        if (seen.has(sanitized.value)) {
          inFileDuplicates++;
          continue;
        }
        seen.add(sanitized.value);
        importedAddresses.push(sanitized);
      }

      try {
        await this.storage.getAddresses();
        const accountKey = `addresses_${username}`;
        const accountResult = await chrome.storage.local.get(accountKey);
        const currentAddresses: Address[] = accountResult[accountKey] || [];

        const { merged: mergedAddresses, added: newAddresses } = mergeImported(currentAddresses, importedAddresses, addr => addr.value);
        const duplicates = inFileDuplicates + (importedAddresses.length - newAddresses.length);

        if (newAddresses.length === 0) {
          return {
            success: true,
            count: 0,
            duplicates,
            invalid,
            error: invalid > 0 && duplicates === 0
              ? 'No valid duck.com addresses found.'
              : 'No new addresses to import. All addresses already exist.'
          };
        }

        await this.persistAddresses(username, mergedAddresses);

        const globalResult = await chrome.storage.local.get('generated_addresses');
        const globalAddresses = globalResult.generated_addresses || [];

        const updatedGlobalAddresses = [...newAddresses, ...globalAddresses];
        await chrome.storage.local.set({ generated_addresses: updatedGlobalAddresses });
        
        return {
          success: true,
          count: newAddresses.length,
          duplicates,
          invalid
        };
      } catch (storageError: unknown) {
        return {
          success: false,
          count: 0,
          duplicates: inFileDuplicates,
          invalid,
          error: `Storage error: ${storageError instanceof Error ? storageError.message : 'Failed to save imported addresses'}`
        };
      }
    } catch (error) {
      console.error('Error importing addresses:', error);
      return {
        success: false,
        count: 0,
        duplicates: 0,
        invalid: 0,
        error: `Import failed: ${error instanceof Error ? error.message : 'Unknown error'}`
      };
    }
  }

  async exportBackup(selectedAccounts: string[], includeSession: boolean): Promise<{ data: string; summary: BackupSummary }> {
    try {
      const allAddresses: QwackyBackup['addresses'] = [];
      const allReverseAliases: QwackyBackup['reverseAliases'] = [];
      const accountStats: BackupSummary['accounts'] = [];

      for (const username of selectedAccounts) {
        const addrKey = `addresses_${username}`;
        const aliasKey = `reverse_aliases_${username}`;
        const result = await chrome.storage.local.get([addrKey, aliasKey]);

        const addresses: Address[] = liveRecords(result[addrKey] || []);
        const reverseAliases: ReverseAlias[] = liveRecords(result[aliasKey] || []);

        accountStats.push({
          username,
          addresses: addresses.length,
          reverseAliases: reverseAliases.length
        });

        allAddresses.push(...addresses.map((addr: Address) => ({
          value: `${addr.value}@duck.com`,
          timestamp: addr.timestamp,
          notes: addr.notes || '',
          tags: addr.tags || [],
          ...(addr.source ? { source: addr.source } : {}),
          ...(typeof addr.active === 'boolean' ? { active: addr.active } : {})
        })));

        allReverseAliases.push(...reverseAliases.map((alias: ReverseAlias) => ({
          recipientEmail: alias.recipientEmail,
          alias: alias.alias,
          timestamp: alias.timestamp,
          notes: alias.notes || '',
          tags: alias.tags || []
        })));
      }

      const exportData: QwackyBackup = {
        version: '2.0',
        type: 'qwacky_backup',
        timestamp: Date.now(),
        account: selectedAccounts.map(u => `${u}@duck.com`).join(', '),
        addresses: allAddresses,
        reverseAliases: allReverseAliases
      };

      if (includeSession) {
        const storageResult = await chrome.storage.local.get([
          'accounts', 'currentAccount',
          'hide_user_info', 'hide_generated_addresses', 'hide_reverse_aliases',
          'contextMenuEnabled', 'syncEnabled', 'time_format'
        ]);

        const allStoredAccounts: Array<{ userData: any; username: string; lastUsed: number }> = storageResult.accounts || [];
        const filteredAccounts = allStoredAccounts.filter(a => selectedAccounts.includes(a.username));
        const perAccountData: Record<string, { addresses: any[]; reverseAliases: any[] }> = {};

        for (const username of selectedAccounts) {
          const addrKey = `addresses_${username}`;
          const aliasKey = `reverse_aliases_${username}`;
          const accountResult = await chrome.storage.local.get([addrKey, aliasKey]);

          perAccountData[username] = {
            addresses: liveRecords(accountResult[addrKey] || []),
            reverseAliases: liveRecords(accountResult[aliasKey] || [])
          };
        }

        const themeMode = localStorage.getItem('themeMode');

        exportData.session = {
          currentAccount: storageResult.currentAccount || '',
          accounts: filteredAccounts,
          perAccountData,
          settings: {
            hideUserInfo: storageResult.hide_user_info || false,
            hideGeneratedAddresses: storageResult.hide_generated_addresses || false,
            hideReverseAliases: storageResult.hide_reverse_aliases || false,
            contextMenuEnabled: storageResult.contextMenuEnabled || false,
            syncEnabled: storageResult.syncEnabled || false,
            themeMode: themeMode ? JSON.parse(themeMode) : 'system',
            timeFormat: storageResult.time_format === '24h' ? '24h' : '12h'
          }
        };
      }

      const summary: BackupSummary = {
        action: 'export',
        accounts: accountStats,
        totalAddresses: allAddresses.length,
        totalReverseAliases: allReverseAliases.length,
        includesSession: includeSession
      };

      return { data: JSON.stringify(exportData, null, 2), summary };
    } catch (error) {
      console.error('Error exporting backup:', error);
      throw new Error('Failed to export backup');
    }
  }

  async importBackup(data: string): Promise<{ success: boolean; hasSession: boolean; summary?: BackupSummary; error?: string }> {
    try {
      if (!data || typeof data !== 'string' || data.trim() === '') {
        return { success: false, hasSession: false, error: 'Import data is empty or invalid' };
      }

      let backupData: QwackyBackup;
      try {
        backupData = JSON.parse(data);
      } catch {
        return { success: false, hasSession: false, error: 'Invalid JSON format' };
      }

      if (!backupData || typeof backupData !== 'object' || !backupData.version || !backupData.timestamp) {
        return { success: false, hasSession: false, error: 'Invalid backup file format' };
      }

      if (backupData.type !== 'qwacky_backup') {
        return { success: false, hasSession: false, error: 'Not a valid Qwacky backup file' };
      }

      if (backupData.session) {
        const session = backupData.session;

        const existingStorage = await chrome.storage.local.get(['accounts', 'currentAccount', 'user_data', 'access_token']);
        const existingAccounts: any[] = existingStorage.accounts || [];

        const mergedAccounts = [...existingAccounts];
        for (const importedAccount of session.accounts) {
          const exists = mergedAccounts.find(a => a.username === importedAccount.username);
          if (!exists) {
            mergedAccounts.push(importedAccount);
          }
        }

        const accountStats: BackupSummary['accounts'] = [];
        let totalNewAddresses = 0;
        let totalNewAliases = 0;
        let totalSkippedAddresses = 0;
        let totalSkippedAliases = 0;

        for (const [username, accountData] of Object.entries(session.perAccountData || {})) {
          const importAddresses = (Array.isArray(accountData?.addresses) ? accountData.addresses : [])
            .map((a: any) => sanitizeBackupAddress(a, username))
            .filter((a): a is Address => a !== null);
          const importAliases = (Array.isArray(accountData?.reverseAliases) ? accountData.reverseAliases : [])
            .map((a: any) => sanitizeBackupReverseAlias(a, username))
            .filter((a): a is ReverseAlias => a !== null);

          const existingAddrResult = await chrome.storage.local.get(`addresses_${username}`);
          const existingAddresses: Address[] = existingAddrResult[`addresses_${username}`] || [];
          const addressMerge = mergeImported(existingAddresses, importAddresses, a => a.value);
          const newAddresses = addressMerge.added;
          await this.persistAddresses(username, addressMerge.merged);

          const existingAliasResult = await chrome.storage.local.get(`reverse_aliases_${username}`);
          const existingAliases: ReverseAlias[] = existingAliasResult[`reverse_aliases_${username}`] || [];
          const aliasMerge = mergeImported(existingAliases, importAliases, a => a.recipientEmail);
          const newAliases = aliasMerge.added;
          await this.persistReverseAliases(username, aliasMerge.merged);

          accountStats.push({
            username,
            addresses: newAddresses.length,
            reverseAliases: newAliases.length
          });
          totalNewAddresses += newAddresses.length;
          totalNewAliases += newAliases.length;
          totalSkippedAddresses += importAddresses.length - newAddresses.length;
          totalSkippedAliases += importAliases.length - newAliases.length;
        }

        const alreadyLoggedIn = existingStorage.user_data && existingStorage.access_token;

        if (session.settings && !alreadyLoggedIn) {
          await chrome.storage.local.set({
            hide_user_info: session.settings.hideUserInfo || false,
            hide_generated_addresses: session.settings.hideGeneratedAddresses || false,
            hide_reverse_aliases: session.settings.hideReverseAliases || false,
            contextMenuEnabled: session.settings.contextMenuEnabled || false,
            syncEnabled: session.settings.syncEnabled || false,
            time_format: session.settings.timeFormat === '24h' ? '24h' : '12h'
          });
        }

        const allAddresses: Address[] = [];
        for (const account of mergedAccounts) {
          const addrResult = await chrome.storage.local.get(`addresses_${account.username}`);
          allAddresses.push(...liveRecords<Address>(addrResult[`addresses_${account.username}`] || []));
        }

        if (alreadyLoggedIn) {
          await chrome.storage.local.set({
            accounts: mergedAccounts,
            generated_addresses: allAddresses
          });
        } else {
          const currentAcct = session.accounts.find(a => a.username === session.currentAccount);
          if (!currentAcct) {
            return { success: false, hasSession: false, error: 'Current account not found in session data' };
          }
          await chrome.storage.local.set({
            user_data: currentAcct.userData,
            access_token: currentAcct.userData.user.access_token,
            accounts: mergedAccounts,
            currentAccount: session.currentAccount,
            generated_addresses: allAddresses,
            loginState: 'dashboard'
          });
        }

        if (session.settings?.themeMode) {
          localStorage.setItem('themeMode', JSON.stringify(session.settings.themeMode));
        }

        const newAccountCount = session.accounts.filter(
          a => !existingAccounts.find(e => e.username === a.username)
        ).length;

        return {
          success: true,
          hasSession: true,
          summary: {
            action: 'import',
            accounts: accountStats,
            totalAddresses: totalNewAddresses,
            totalReverseAliases: totalNewAliases,
            includesSession: true,
            newAddresses: totalNewAddresses,
            newReverseAliases: totalNewAliases,
            newAccounts: newAccountCount,
            skippedAddresses: totalSkippedAddresses,
            skippedReverseAliases: totalSkippedAliases
          }
        };
      }

      const userData = await this.storage.getUserData();
      if (!userData || !userData.user || !userData.user.username) {
        return { success: false, hasSession: false, error: 'User data not found. Please log in first.' };
      }
      const username = userData.user.username;

      let newAddressCount = 0;
      const backupAddresses = Array.isArray(backupData.addresses) ? backupData.addresses : [];
      if (backupAddresses.length > 0) {
        const result = await this.importAddressRecords(backupAddresses);
        if (!result.success) {
          return { success: false, hasSession: false, error: result.error };
        }
        newAddressCount = result.count;
      }

      let newAliasCount = 0;
      const backupAliases = Array.isArray(backupData.reverseAliases) ? backupData.reverseAliases : [];
      if (backupAliases.length > 0) {
        await this.storage.getReverseAliases();
        const aliasKey = `reverse_aliases_${username}`;
        const aliasResult = await chrome.storage.local.get(aliasKey);
        const currentAliases: ReverseAlias[] = aliasResult[aliasKey] || [];

        const importAliases = backupAliases
          .map(a => sanitizeBackupReverseAlias(a, username))
          .filter((a): a is ReverseAlias => a !== null);
        const seen = new Set<string>();
        const uniqueAliases = importAliases.filter(a => {
          if (seen.has(a.recipientEmail)) return false;
          seen.add(a.recipientEmail);
          return true;
        });

        const { merged, added } = mergeImported(currentAliases, uniqueAliases, a => a.recipientEmail);
        if (added.length > 0) {
          await this.persistReverseAliases(username, merged);
          newAliasCount = added.length;
        }
      }

      const totalInAddresses = backupAddresses.length;
      const totalInAliases = backupAliases.length;

      return {
        success: true,
        hasSession: false,
        summary: {
          action: 'import',
          accounts: [{ username, addresses: newAddressCount, reverseAliases: newAliasCount }],
          totalAddresses: newAddressCount,
          totalReverseAliases: newAliasCount,
          includesSession: false,
          newAddresses: newAddressCount,
          newReverseAliases: newAliasCount,
          newAccounts: 0,
          skippedAddresses: totalInAddresses - newAddressCount,
          skippedReverseAliases: totalInAliases - newAliasCount
        }
      };
    } catch (error) {
      console.error('Error importing backup:', error);
      return {
        success: false,
        hasSession: false,
        error: `Import failed: ${error instanceof Error ? error.message : 'Unknown error'}`
      };
    }
  }
} 