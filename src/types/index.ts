export type TimeFormat = '12h' | '24h';

export type AddressSource = 'popup' | 'menu' | 'shortcut' | 'import';

export interface UserData {
  user: {
    email: string;
    username: string;
    access_token: string;
    cohort: string;
  };
  stats: {
    addresses_generated: number;
  };
  invites: string[];
  addresses: string[];
}

export interface LoginResponse {
  status: string;
  needs_otp?: boolean;
  message: string;
}

export interface VerifyResponse {
  status: string;
  dashboard?: UserData;
  access_token?: string;
  message: string;
}

export type AddressStatusResponse =
  | { status: 'success'; active: boolean }
  | { status: 'error'; message: string }

export interface GenerateResponse {
  status: string;
  address?: string;
  message?: string;
}

export interface Address {
  value: string;
  timestamp: number;
  lastModified?: number;
  notes?: string;
  tags?: string[];
  username?: string;
  source?: AddressSource;
  active?: boolean;
  deleted?: boolean;
  purged?: boolean;
}

export interface ReverseAlias {
  recipientEmail: string;
  alias: string;
  timestamp: number;
  lastModified?: number;
  notes?: string;
  tags?: string[];
  username: string;
  deleted?: boolean;
  purged?: boolean;
}

export interface BackupSummary {
  action: 'export' | 'import';
  accounts: Array<{ username: string; addresses: number; reverseAliases: number }>;
  totalAddresses: number;
  totalReverseAliases: number;
  includesSession: boolean;
  newAddresses?: number;
  newReverseAliases?: number;
  newAccounts?: number;
  skippedAddresses?: number;
  skippedReverseAliases?: number;
}

export interface QwackyBackup {
  version: string;
  type: 'qwacky_backup';
  timestamp: number;
  account: string;
  addresses: Array<{
    value: string;
    timestamp: number;
    notes?: string;
    tags?: string[];
    source?: AddressSource;
    active?: boolean;
  }>;
  reverseAliases: Array<{
    recipientEmail: string;
    alias: string;
    timestamp: number;
    notes?: string;
    tags?: string[];
  }>;
  session?: {
    currentAccount: string;
    accounts: Array<{
      userData: UserData;
      username: string;
      lastUsed: number;
    }>;
    perAccountData: {
      [username: string]: {
        addresses: any[];
        reverseAliases: ReverseAlias[];
      };
    };
    settings: {
      hideUserInfo: boolean;
      hideGeneratedAddresses: boolean;
      hideReverseAliases: boolean;
      contextMenuEnabled: boolean;
      syncEnabled: boolean;
      themeMode: string;
      timeFormat?: TimeFormat;
    };
  };
} 
export interface ListItem {
  key: string;
  primaryText: string;
  secondaryText?: string;
  copyText: string;
  copyLabel: string;
  timestamp: number;
  notes?: string;
  tags?: string[];
  active?: boolean;
  main?: boolean;
  deletedAt?: number;
}

export interface ListConfig {
  title: string;
  itemsLabel: string;
  emptyTitle: string;
  emptySubtitle: string;
  searchPlaceholder: string;
  deleteTitle: string;
  deleteLabel?: string;
  getDeleteMessage: (key: string) => string;
  clearTitle: string;
  clearMessage: string;
  hideStorageKey: string;
}
