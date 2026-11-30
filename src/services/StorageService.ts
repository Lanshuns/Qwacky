import { UserData, ReverseAlias, TimeFormat, AddressSource, Address } from '../types';
import { SyncService, syncService, liveRecords, pruneTombstones, trashRecords } from './SyncService';

const tombstoneAddress = (addr: Address, now: number): Address => ({
  ...addr,
  lastModified: now,
  deleted: true
});

const tombstoneReverseAlias = (alias: ReverseAlias, now: number): ReverseAlias => ({
  ...alias,
  lastModified: now,
  deleted: true
});

const revive = <T extends { deleted?: boolean; purged?: boolean; lastModified?: number }>(record: T, now: number): T => {
  const revived = { ...record, lastModified: now };
  delete revived.deleted;
  delete revived.purged;
  return revived;
};

const purgeAddress = (addr: Address): Address => ({
  value: addr.value,
  timestamp: addr.timestamp,
  ...(addr.username ? { username: addr.username } : {}),
  lastModified: addr.lastModified || addr.timestamp,
  deleted: true,
  purged: true
});

const purgeReverseAlias = (alias: ReverseAlias): ReverseAlias => ({
  recipientEmail: alias.recipientEmail,
  alias: alias.alias,
  timestamp: alias.timestamp,
  username: alias.username,
  lastModified: alias.lastModified || alias.timestamp,
  deleted: true,
  purged: true
});

export class StorageService {
  private syncService: SyncService;

  constructor() {
    this.syncService = syncService;
  }

  async getUserData(): Promise<UserData | null> {
    const result = await chrome.storage.local.get('user_data');
    return result.user_data || null;
  }

  async saveUserData(data: any): Promise<void> {
    await chrome.storage.local.set({
      access_token: data.access_token,
      user_data: data.dashboard
    });
  }

  async getCurrentUsername(): Promise<string | null> {
    const userData = await this.getUserData();
    return userData?.user?.username || null;
  }

  async saveGeneratedAddress(address: string, notes?: string, source?: AddressSource): Promise<void> {
    try {
      const username = await this.getCurrentUsername();
      if (!username) {
        throw new Error('User data not found');
      }

      const newAddress: Address = {
        value: address,
        timestamp: Date.now(),
        lastModified: Date.now(),
        notes: notes || '',
        username: username,
        source: source || 'popup'
      };

      const accountKey = `addresses_${username}`;
      const accountResult = await chrome.storage.local.get(accountKey);
      const accountAddresses: Address[] = accountResult[accountKey] || [];

      const updatedAddresses = pruneTombstones([
        newAddress,
        ...accountAddresses.filter(addr => addr.value !== address)
      ]);

      await chrome.storage.local.set({
        [accountKey]: updatedAddresses
      });

      const globalResult = await chrome.storage.local.get('generated_addresses');
      const globalAddresses = globalResult.generated_addresses || [];

      const otherUserAddresses = globalAddresses.filter((addr: Address) => 
        !addr.username || addr.username !== username
      );
      
      await chrome.storage.local.set({
        generated_addresses: [newAddress, ...otherUserAddresses]
      });

      try {
        await this.syncService.saveAddressesToSync(username, updatedAddresses);
      } catch (syncError) {
        console.error('Sync error (non-fatal):', syncError);
      }
    } catch (error) {
      console.error('Error saving generated address:', error);
    }
  }

  async updateAddressCount(increment: number = 1): Promise<void> {
    try {
      const result = await chrome.storage.local.get(['user_data', 'accounts', 'currentAccount']);
      const userData = result.user_data;
      
      if (!userData) {
        return;
      }

      const currentLocalCount = userData.stats.addresses_generated || 0;
      const syncedCount = await this.syncService.syncTotalCount(currentLocalCount);
      const newCount = syncedCount + increment;
      
      userData.stats.addresses_generated = newCount;
      await chrome.storage.local.set({ user_data: userData });
      await this.syncService.syncTotalCount(newCount);

      const username = userData.user?.username;
      if (username && result.accounts && result.currentAccount === username) {
        const accounts = result.accounts;
        const updatedAccounts = accounts.map((acc: any) => {
          if (acc.username === username) {
            return {
              ...acc,
              userData: {
                ...acc.userData,
                stats: {
                  ...acc.userData.stats,
                  addresses_generated: newCount
                }
              }
            };
          }
          return acc;
        });

        await chrome.storage.local.set({ accounts: updatedAccounts });
      }
    } catch (error) {
      console.error('Error updating address count:', error);
    }
  }

  async getAddresses(): Promise<Address[]> {
    try {
      const username = await this.getCurrentUsername();
      if (!username) {
        return [];
      }

      const accountKey = `addresses_${username}`;
      const accountResult = await chrome.storage.local.get(accountKey);
      const accountAddresses: Address[] = accountResult[accountKey] || [];

      const syncAddresses = await this.syncService.getAddressesFromSync(username);
      if (syncAddresses !== null && syncAddresses.length > 0) {
        const mergedAddresses = pruneTombstones(await this.syncService.mergeAddresses(accountAddresses, syncAddresses));
        if (JSON.stringify(mergedAddresses) !== JSON.stringify(accountAddresses)) {
          await chrome.storage.local.set({ [accountKey]: mergedAddresses });
        }

        const userData = await this.getUserData();
        if (userData?.stats?.addresses_generated !== undefined) {
          const syncedCount = await this.syncService.syncTotalCount(userData.stats.addresses_generated);
          if (syncedCount !== userData.stats.addresses_generated) {
            userData.stats.addresses_generated = syncedCount;
            await chrome.storage.local.set({ user_data: userData });
            
            const result = await chrome.storage.local.get(['accounts', 'currentAccount']);
            if (result.accounts && result.currentAccount === username) {
              const updatedAccounts = result.accounts.map((acc: any) => {
                if (acc.username === username) {
                  return {
                    ...acc,
                    userData: {
                      ...acc.userData,
                      stats: {
                        ...acc.userData.stats,
                        addresses_generated: syncedCount
                      }
                    }
                  };
                }
                return acc;
              });
              await chrome.storage.local.set({ accounts: updatedAccounts });
            }
          }
        }
        
        return liveRecords(mergedAddresses);
      }

      if (accountAddresses.length > 0) {
        const keptAddresses = pruneTombstones(accountAddresses);
        if (keptAddresses.length !== accountAddresses.length) {
          await chrome.storage.local.set({ [accountKey]: keptAddresses });
        }
        return liveRecords(keptAddresses);
      }

      const globalResult = await chrome.storage.local.get('generated_addresses');
      const globalAddresses = globalResult.generated_addresses || [];

      const filteredAddresses = globalAddresses.filter((addr: Address) => 
        !addr.username || addr.username === username
      );

      if (filteredAddresses.length > 0) {
        await chrome.storage.local.set({
          [accountKey]: filteredAddresses
        });
        
        const remainingAddresses = globalAddresses.filter((addr: Address) => 
          addr.username && addr.username !== username
        );

        await chrome.storage.local.set({ 
          generated_addresses: remainingAddresses 
        });
      }
      
      return liveRecords(filteredAddresses);
    } catch (error) {
      console.error('Error getting addresses:', error);
      return [];
    }
  }

  async updateAddressNotes(addressValue: string, notes: string): Promise<boolean> {
    try {
      const username = await this.getCurrentUsername();
      if (!username) {
        return false;
      }

      const accountKey = `addresses_${username}`;
      const accountResult = await chrome.storage.local.get(accountKey);
      const accountAddresses: Address[] = accountResult[accountKey] || [];
      
      const updatedAccountAddresses = pruneTombstones(accountAddresses.map((addr: Address) => {
        if (addr.value === addressValue) {
          return { ...addr, notes, lastModified: Date.now() };
        }
        return addr;
      }));

      await chrome.storage.local.set({ [accountKey]: updatedAccountAddresses });

      const globalResult = await chrome.storage.local.get('generated_addresses');
      const globalAddresses = globalResult.generated_addresses || [];
      
      const updatedGlobalAddresses = globalAddresses.map((addr: Address) => {
        if (addr.value === addressValue && addr.username === username) {
          return { ...addr, notes, lastModified: Date.now() };
        }
        return addr;
      });
      
      await chrome.storage.local.set({ generated_addresses: updatedGlobalAddresses });

      try {
        await this.syncService.saveAddressesToSync(username, updatedAccountAddresses);
      } catch (syncError) {
        console.error('Sync error (non-fatal):', syncError);
      }
      
      return true;
    } catch (error) {
      console.error('Error updating address notes:', error);
      return false;
    }
  }

  async updateAddressTags(addressValue: string, tags: string[]): Promise<boolean> {
    try {
      const username = await this.getCurrentUsername();
      if (!username) {
        return false;
      }

      const accountKey = `addresses_${username}`;
      const accountResult = await chrome.storage.local.get(accountKey);
      const accountAddresses: Address[] = accountResult[accountKey] || [];

      const updatedAccountAddresses = pruneTombstones(accountAddresses.map((addr: Address) => {
        if (addr.value === addressValue) {
          return { ...addr, tags, lastModified: Date.now() };
        }
        return addr;
      }));

      await chrome.storage.local.set({ [accountKey]: updatedAccountAddresses });

      const globalResult = await chrome.storage.local.get('generated_addresses');
      const globalAddresses = globalResult.generated_addresses || [];

      const updatedGlobalAddresses = globalAddresses.map((addr: Address) => {
        if (addr.value === addressValue && addr.username === username) {
          return { ...addr, tags, lastModified: Date.now() };
        }
        return addr;
      });

      await chrome.storage.local.set({ generated_addresses: updatedGlobalAddresses });

      try {
        await this.syncService.saveAddressesToSync(username, updatedAccountAddresses);
      } catch (syncError) {
        console.error('Sync error (non-fatal):', syncError);
      }

      return true;
    } catch (error) {
      console.error('Error updating address tags:', error);
      return false;
    }
  }

  async updateAddressActive(addressValue: string, active: boolean, touch: boolean = true): Promise<boolean> {
    try {
      const username = await this.getCurrentUsername();
      if (!username) {
        return false;
      }

      const accountKey = `addresses_${username}`;
      const accountResult = await chrome.storage.local.get(accountKey);
      const accountAddresses: Address[] = accountResult[accountKey] || [];
      const existing = accountAddresses.find(addr => addr.value === addressValue);
      if (!existing) {
        return false;
      }
      if (existing.active === active) {
        return true;
      }

      const updatedAccountAddresses = pruneTombstones(accountAddresses.map(addr =>
        addr.value === addressValue
          ? (touch ? { ...addr, active, lastModified: Date.now() } : { ...addr, active })
          : addr
      ));

      await chrome.storage.local.set({ [accountKey]: updatedAccountAddresses });

      try {
        await this.syncService.saveAddressesToSync(username, updatedAccountAddresses);
      } catch (syncError) {
        console.error('Sync error (non-fatal):', syncError);
      }

      return true;
    } catch (error) {
      console.error('Error updating address status:', error);
      return false;
    }
  }

  async deleteAddress(addressValue: string): Promise<boolean> {
    try {
      const username = await this.getCurrentUsername();
      if (!username) {
        return false;
      }

      const accountKey = `addresses_${username}`;
      const accountResult = await chrome.storage.local.get(accountKey);
      const accountAddresses: Address[] = accountResult[accountKey] || [];
      const now = Date.now();

      const filteredAccountAddresses = pruneTombstones(accountAddresses.map(addr =>
        addr.value === addressValue && !addr.deleted ? tombstoneAddress(addr, now) : addr
      ));

      await chrome.storage.local.set({ [accountKey]: filteredAccountAddresses });

      const globalResult = await chrome.storage.local.get('generated_addresses');
      const globalAddresses = globalResult.generated_addresses || [];
      
      const filteredGlobalAddresses = globalAddresses.filter((addr: Address) => 
        !(addr.value === addressValue && addr.username === username)
      );
      
      await chrome.storage.local.set({ generated_addresses: filteredGlobalAddresses });

      try {
        await this.syncService.saveAddressesToSync(username, filteredAccountAddresses);
      } catch (syncError) {
        console.error('Sync error (non-fatal):', syncError);
      }
      
      return true;
    } catch (error) {
      console.error('Error deleting address:', error);
      return false;
    }
  }

  async getDeletedAddresses(): Promise<Address[]> {
    try {
      const username = await this.getCurrentUsername();
      if (!username) return [];
      const accountKey = `addresses_${username}`;
      const result = await chrome.storage.local.get(accountKey);
      const accountAddresses: Address[] = result[accountKey] || [];
      return trashRecords(pruneTombstones(accountAddresses));
    } catch (error) {
      console.error('Error getting deleted addresses:', error);
      return [];
    }
  }

  async purgeAddresses(addressValue: string | null): Promise<boolean> {
    try {
      const username = await this.getCurrentUsername();
      if (!username) return false;

      const accountKey = `addresses_${username}`;
      const accountResult = await chrome.storage.local.get(accountKey);
      const accountAddresses: Address[] = accountResult[accountKey] || [];

      const purged = pruneTombstones(accountAddresses.map(addr =>
        addr.deleted && !addr.purged && (addressValue === null || addr.value === addressValue) ? purgeAddress(addr) : addr
      ));

      await chrome.storage.local.set({ [accountKey]: purged });

      try {
        await this.syncService.saveAddressesToSync(username, purged);
      } catch (syncError) {
        console.error('Sync error (non-fatal):', syncError);
      }

      return true;
    } catch (error) {
      console.error('Error purging addresses:', error);
      return false;
    }
  }

  async restoreAddress(addressValue: string): Promise<boolean> {
    try {
      const username = await this.getCurrentUsername();
      if (!username) {
        return false;
      }

      const accountKey = `addresses_${username}`;
      const accountResult = await chrome.storage.local.get(accountKey);
      const accountAddresses: Address[] = accountResult[accountKey] || [];
      const now = Date.now();
      const target = accountAddresses.find(addr => addr.value === addressValue && addr.deleted);
      if (!target) return false;

      const restoredAddresses = pruneTombstones(accountAddresses.map(addr =>
        addr.value === addressValue ? revive(addr, now) : addr
      ));

      await chrome.storage.local.set({ [accountKey]: restoredAddresses });

      const globalResult = await chrome.storage.local.get('generated_addresses');
      const globalAddresses: Address[] = globalResult.generated_addresses || [];
      if (!globalAddresses.some(addr => addr.value === addressValue && addr.username === username)) {
        await chrome.storage.local.set({ generated_addresses: [revive(target, now), ...globalAddresses] });
      }

      try {
        await this.syncService.saveAddressesToSync(username, restoredAddresses);
      } catch (syncError) {
        console.error('Sync error (non-fatal):', syncError);
      }

      return true;
    } catch (error) {
      console.error('Error restoring address:', error);
      return false;
    }
  }

  async clearAllAddresses(): Promise<boolean> {
    try {
      const username = await this.getCurrentUsername();
      if (!username) {
        return false;
      }

      const accountKey = `addresses_${username}`;
      const accountResult = await chrome.storage.local.get(accountKey);
      const accountAddresses: Address[] = accountResult[accountKey] || [];
      const now = Date.now();

      const tombstones = pruneTombstones(accountAddresses.map(addr =>
        addr.deleted ? addr : tombstoneAddress(addr, now)
      ));

      await chrome.storage.local.set({ [accountKey]: tombstones });

      const globalResult = await chrome.storage.local.get('generated_addresses');
      const globalAddresses = globalResult.generated_addresses || [];
      
      const filteredGlobalAddresses = globalAddresses.filter((addr: Address) => 
        addr.username !== username
      );
      
      await chrome.storage.local.set({ generated_addresses: filteredGlobalAddresses });

      await this.updateAddressCount(0);

      try {
        await this.syncService.saveAddressesToSync(username, tombstones);
      } catch (syncError) {
        console.error('Sync error (non-fatal):', syncError);
      }
      
      return true;
    } catch (error) {
      console.error('Error clearing all addresses:', error);
      return false;
    }
  }

  async clearStorage(): Promise<void> {
    await chrome.storage.local.clear();
  }

  async deleteAccount(username: string): Promise<{ status: 'success' | 'error'; loggedOut?: boolean; message?: string }> {
    try {
      if (!username) {
        return { status: 'error', message: 'Username is required' };
      }

      const result = await chrome.storage.local.get(['accounts', 'currentAccount', 'generated_addresses']);
      const accounts: Array<{ userData: UserData; username: string; lastUsed: number }> =
        Array.isArray(result.accounts) ? result.accounts : [];
      const remaining = accounts.filter(acc => acc.username !== username);

      await chrome.storage.local.remove([`addresses_${username}`, `reverse_aliases_${username}`]);

      const globalAddresses: Address[] = Array.isArray(result.generated_addresses) ? result.generated_addresses : [];
      const prunedGlobal = globalAddresses.filter(addr => addr.username !== username);

      const updates: Record<string, unknown> = {
        accounts: remaining,
        generated_addresses: prunedGlobal,
      };

      let loggedOut = false;
      if (result.currentAccount === username) {
        if (remaining.length > 0) {
          const next = [...remaining].sort((a, b) => b.lastUsed - a.lastUsed)[0];
          updates.currentAccount = next.username;
          updates.user_data = next.userData;
          updates.access_token = next.userData.user.access_token;
        } else {
          loggedOut = true;
        }
      }

      await chrome.storage.local.set(updates);

      if (loggedOut) {
        await chrome.storage.local.remove(['currentAccount', 'user_data', 'access_token']);
        await chrome.storage.local.set({ loginState: 'login' });
      }

      await this.syncService.removeAccountFromSync(username);

      return { status: 'success', loggedOut };
    } catch (error) {
      return { status: 'error', message: error instanceof Error ? error.message : 'Failed to delete account' };
    }
  }

  async getHideUserInfo(): Promise<boolean> {
    const result = await chrome.storage.local.get('hide_user_info');
    return result.hide_user_info || false;
  }

  async setHideUserInfo(hide: boolean): Promise<void> {
    await chrome.storage.local.set({ hide_user_info: hide });
  }

  async getShowLatest(): Promise<boolean> {
    const result = await chrome.storage.local.get('show_latest');
    return result.show_latest !== false;
  }

  async setShowLatest(enabled: boolean): Promise<void> {
    await chrome.storage.local.set({ show_latest: enabled });
  }

  async getNeverSaveAddresses(): Promise<boolean> {
    const result = await chrome.storage.local.get('never_save_addresses');
    return result.never_save_addresses || false;
  }

  async setNeverSaveAddresses(neverSave: boolean): Promise<void> {
    await chrome.storage.local.set({ never_save_addresses: neverSave });
  }

  async getTimeFormat(): Promise<TimeFormat> {
    const result = await chrome.storage.local.get('time_format');
    return result.time_format === '24h' ? '24h' : '12h';
  }

  async setTimeFormat(format: TimeFormat): Promise<void> {
    await chrome.storage.local.set({ time_format: format });
  }

  async saveReverseAlias(recipientEmail: string, alias: string, notes?: string): Promise<void> {
    try {
      const username = await this.getCurrentUsername();
      if (!username) throw new Error('User data not found');

      const key = `reverse_aliases_${username}`;
      const result = await chrome.storage.local.get(key);
      const existing: ReverseAlias[] = result[key] || [];

      const duplicateIndex = existing.findIndex(a => a.recipientEmail === recipientEmail);
      if (duplicateIndex !== -1) {
        const now = Date.now();
        const updated: ReverseAlias = { ...revive(existing[duplicateIndex], now), alias, timestamp: now };
        const filtered = existing.filter((_, i) => i !== duplicateIndex);
        const updatedList = pruneTombstones([updated, ...filtered]);
        await chrome.storage.local.set({ [key]: updatedList });

        try {
          await this.syncService.saveReverseAliasesToSync(username, updatedList);
        } catch (syncError) {
          console.error('Sync error (non-fatal):', syncError);
        }
        return;
      }

      const newAlias: ReverseAlias = {
        recipientEmail,
        alias,
        timestamp: Date.now(),
        lastModified: Date.now(),
        notes: notes || '',
        username
      };

      const updated = pruneTombstones([newAlias, ...existing]);
      await chrome.storage.local.set({ [key]: updated });

      try {
        await this.syncService.saveReverseAliasesToSync(username, updated);
      } catch (syncError) {
        console.error('Sync error (non-fatal):', syncError);
      }
    } catch (error) {
      console.error('Error saving reverse alias:', error);
    }
  }

  async getReverseAliases(): Promise<ReverseAlias[]> {
    try {
      const username = await this.getCurrentUsername();
      if (!username) return [];

      const key = `reverse_aliases_${username}`;
      const result = await chrome.storage.local.get(key);
      const localAliases: ReverseAlias[] = result[key] || [];

      const syncAliases = await this.syncService.getReverseAliasesFromSync(username);
      if (syncAliases !== null && syncAliases.length > 0) {
        const mergedAliases = pruneTombstones(await this.syncService.mergeReverseAliases(localAliases, syncAliases));
        if (JSON.stringify(mergedAliases) !== JSON.stringify(localAliases)) {
          await chrome.storage.local.set({ [key]: mergedAliases });
        }
        return liveRecords(mergedAliases);
      }

      const keptAliases = pruneTombstones(localAliases);
      if (keptAliases.length !== localAliases.length) {
        await chrome.storage.local.set({ [key]: keptAliases });
      }
      return liveRecords(keptAliases);
    } catch (error) {
      console.error('Error getting reverse aliases:', error);
      return [];
    }
  }

  async updateReverseAliasNotes(recipientEmail: string, notes: string): Promise<boolean> {
    try {
      const username = await this.getCurrentUsername();
      if (!username) return false;

      const key = `reverse_aliases_${username}`;
      const result = await chrome.storage.local.get(key);
      const aliases: ReverseAlias[] = result[key] || [];

      const updated = pruneTombstones(aliases.map(a =>
        a.recipientEmail === recipientEmail
          ? { ...a, notes, lastModified: Date.now() }
          : a
      ));

      await chrome.storage.local.set({ [key]: updated });

      try {
        await this.syncService.saveReverseAliasesToSync(username, updated);
      } catch (syncError) {
        console.error('Sync error (non-fatal):', syncError);
      }

      return true;
    } catch (error) {
      console.error('Error updating reverse alias notes:', error);
      return false;
    }
  }

  async updateReverseAliasTags(recipientEmail: string, tags: string[]): Promise<boolean> {
    try {
      const username = await this.getCurrentUsername();
      if (!username) return false;

      const key = `reverse_aliases_${username}`;
      const result = await chrome.storage.local.get(key);
      const aliases: ReverseAlias[] = result[key] || [];

      const updated = pruneTombstones(aliases.map(a =>
        a.recipientEmail === recipientEmail
          ? { ...a, tags, lastModified: Date.now() }
          : a
      ));

      await chrome.storage.local.set({ [key]: updated });

      try {
        await this.syncService.saveReverseAliasesToSync(username, updated);
      } catch (syncError) {
        console.error('Sync error (non-fatal):', syncError);
      }

      return true;
    } catch (error) {
      console.error('Error updating reverse alias tags:', error);
      return false;
    }
  }

  async deleteReverseAlias(recipientEmail: string): Promise<boolean> {
    try {
      const username = await this.getCurrentUsername();
      if (!username) return false;

      const key = `reverse_aliases_${username}`;
      const result = await chrome.storage.local.get(key);
      const aliases: ReverseAlias[] = result[key] || [];

      const now = Date.now();
      const filtered = pruneTombstones(aliases.map(a =>
        a.recipientEmail === recipientEmail && !a.deleted ? tombstoneReverseAlias(a, now) : a
      ));
      await chrome.storage.local.set({ [key]: filtered });

      try {
        await this.syncService.saveReverseAliasesToSync(username, filtered);
      } catch (syncError) {
        console.error('Sync error (non-fatal):', syncError);
      }

      return true;
    } catch (error) {
      console.error('Error deleting reverse alias:', error);
      return false;
    }
  }

  async getDeletedReverseAliases(): Promise<ReverseAlias[]> {
    try {
      const username = await this.getCurrentUsername();
      if (!username) return [];
      const key = `reverse_aliases_${username}`;
      const result = await chrome.storage.local.get(key);
      const aliases: ReverseAlias[] = result[key] || [];
      return trashRecords(pruneTombstones(aliases));
    } catch (error) {
      console.error('Error getting deleted reverse aliases:', error);
      return [];
    }
  }

  async purgeReverseAliases(recipientEmail: string | null): Promise<boolean> {
    try {
      const username = await this.getCurrentUsername();
      if (!username) return false;

      const key = `reverse_aliases_${username}`;
      const result = await chrome.storage.local.get(key);
      const aliases: ReverseAlias[] = result[key] || [];

      const purged = pruneTombstones(aliases.map(a =>
        a.deleted && !a.purged && (recipientEmail === null || a.recipientEmail === recipientEmail) ? purgeReverseAlias(a) : a
      ));
      await chrome.storage.local.set({ [key]: purged });

      try {
        await this.syncService.saveReverseAliasesToSync(username, purged);
      } catch (syncError) {
        console.error('Sync error (non-fatal):', syncError);
      }

      return true;
    } catch (error) {
      console.error('Error purging reverse aliases:', error);
      return false;
    }
  }

  async restoreReverseAlias(recipientEmail: string): Promise<boolean> {
    try {
      const username = await this.getCurrentUsername();
      if (!username) return false;

      const key = `reverse_aliases_${username}`;
      const result = await chrome.storage.local.get(key);
      const aliases: ReverseAlias[] = result[key] || [];
      const now = Date.now();
      if (!aliases.some(a => a.recipientEmail === recipientEmail && a.deleted)) return false;

      const restored = pruneTombstones(aliases.map(a =>
        a.recipientEmail === recipientEmail ? revive(a, now) : a
      ));
      await chrome.storage.local.set({ [key]: restored });

      try {
        await this.syncService.saveReverseAliasesToSync(username, restored);
      } catch (syncError) {
        console.error('Sync error (non-fatal):', syncError);
      }

      return true;
    } catch (error) {
      console.error('Error restoring reverse alias:', error);
      return false;
    }
  }

  async clearAllReverseAliases(): Promise<boolean> {
    try {
      const username = await this.getCurrentUsername();
      if (!username) return false;

      const key = `reverse_aliases_${username}`;
      const result = await chrome.storage.local.get(key);
      const aliases: ReverseAlias[] = result[key] || [];
      const now = Date.now();

      const tombstones = pruneTombstones(aliases.map(a => a.deleted ? a : tombstoneReverseAlias(a, now)));
      await chrome.storage.local.set({ [key]: tombstones });

      try {
        await this.syncService.saveReverseAliasesToSync(username, tombstones);
      } catch (syncError) {
        console.error('Sync error (non-fatal):', syncError);
      }

      return true;
    } catch (error) {
      console.error('Error clearing reverse aliases:', error);
      return false;
    }
  }

}
