import React, { createContext, useContext, useState, useEffect, useRef } from 'react'
import { DuckService } from '../services/DuckService'
import { syncService } from '../services/SyncService'
import { UserData } from '../types'
import { ConfirmDialog } from '../components/ConfirmDialog'

export type ThemeMode = 'light' | 'dark' | 'system';

interface Account {
  userData: UserData;
  username: string;
  lastUsed: number;
}

interface AppContextType {
  themeMode: ThemeMode;
  darkMode: boolean;
  setThemeMode: (mode: ThemeMode) => void;
  toggleDarkMode: () => void;
  compactMode: boolean;
  setCompactMode: (enabled: boolean) => void;
  userData: UserData | null;
  setUserData: (data: UserData | null) => void;
  ready: boolean;
  logout: () => Promise<void>;
  accounts: Account[];
  currentAccount: string | null;
  switchAccount: (username: string) => Promise<void>;
  deleteCurrentAccount: () => Promise<{ status: 'success' | 'error'; loggedOut?: boolean; message?: string }>;
}

const AppContext = createContext<AppContextType | undefined>(undefined)
const duckService = new DuckService()

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }: { children: React.ReactNode }) => {
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('themeMode')
      if (saved) {
        const parsed = JSON.parse(saved)
        if (parsed === 'light' || parsed === 'dark' || parsed === 'system') {
          return parsed
        }
      }
    } catch {}
    return 'system'
  })
  
  const [systemIsDark, setSystemIsDark] = useState(() => 
    window.matchMedia('(prefers-color-scheme: dark)').matches
  )
  
  const [userData, setUserData] = useState<UserData | null>(null)
  const [accounts, setAccounts] = useState<Account[]>([])
  const [currentAccount, setCurrentAccount] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const knownAccountsRef = useRef<Set<string> | null>(null)

  const darkMode = themeMode === 'dark' || (themeMode === 'system' && systemIsDark)

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    
    const handleChange = (e: MediaQueryListEvent) => {
      setSystemIsDark(e.matches)
    }
    
    mediaQuery.addEventListener('change', handleChange)
    return () => mediaQuery.removeEventListener('change', handleChange)
  }, [])

  useEffect(() => {
    localStorage.setItem('themeMode', JSON.stringify(themeMode))
    chrome.storage.local.set({ themeMode })
  }, [themeMode])

  const [compactMode, setCompactModeState] = useState<boolean>(() => {
    try {
      return localStorage.getItem('compactMode') === 'true'
    } catch {
      return false
    }
  })

  useEffect(() => {
    chrome.storage.local.get('compact_mode', (result) => {
      if (chrome.runtime.lastError) return
      setCompactModeState(result.compact_mode === true)
    })
    const onChange = (changes: { [key: string]: chrome.storage.StorageChange }, area: string) => {
      if (area === 'local' && changes.compact_mode) setCompactModeState(changes.compact_mode.newValue === true)
    }
    chrome.storage.onChanged.addListener(onChange)
    return () => chrome.storage.onChanged.removeListener(onChange)
  }, [])

  const setCompactMode = (enabled: boolean) => {
    setCompactModeState(enabled)
    try { localStorage.setItem('compactMode', String(enabled)) } catch {}
    chrome.storage.local.set({ compact_mode: enabled })
  }

  useEffect(() => {
    const loadAccounts = async () => {
      const result = await chrome.storage.local.get(['accounts', 'currentAccount'])
      if (Array.isArray(result.accounts)) {
        setAccounts(result.accounts)
      }
      if (result.currentAccount) {
        setCurrentAccount(result.currentAccount)
        const account = Array.isArray(result.accounts) ? result.accounts.find((acc: Account) => acc.username === result.currentAccount) : undefined
        if (account) {
          setUserData(account.userData)
        }
      } else {
        const data = await duckService.getUserData()
        if (data) {
          setUserData(data)
        }
      }
      setReady(true)
    }

    loadAccounts()
  }, [])

  useEffect(() => {
    if (!ready || currentAccount || !userData?.user?.username) return
    const username = userData.user.username
    const newAccount: Account = { userData, username, lastUsed: Date.now() }
    const updatedAccounts = [...accounts.filter(acc => acc.username !== username), newAccount]
    setAccounts(updatedAccounts)
    setCurrentAccount(username)
    chrome.storage.local.set({ accounts: updatedAccounts, currentAccount: username })
  }, [ready, userData, currentAccount, accounts])

  useEffect(() => {
    if (!ready) return
    const usernames = accounts.map(acc => acc.username)
    const known = knownAccountsRef.current
    knownAccountsRef.current = new Set(usernames)
    if (known && usernames.some(username => !known.has(username))) {
      syncService.syncSessionIfEnabled()
    }
  }, [ready, accounts])

  useEffect(() => {
    const handleStorageChange = (changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => {
      if (areaName === 'local' && changes.user_data) {
        const newUserData = changes.user_data.newValue;
        if (newUserData && currentAccount === newUserData.user?.username) {
          setUserData(newUserData);
        }
      }
      
      if (areaName === 'local' && changes.accounts) {
        const newAccounts = changes.accounts.newValue;
        if (Array.isArray(newAccounts)) {
          setAccounts(newAccounts);
          if (currentAccount) {
            const account = newAccounts.find((acc: Account) => acc.username === currentAccount);
            if (account) {
              setUserData(account.userData);
            }
          }
        }
      }
    };

    chrome.storage.onChanged.addListener(handleStorageChange);
    
    return () => {
      chrome.storage.onChanged.removeListener(handleStorageChange);
    };
  }, [currentAccount]);

  const [syncSessionPrompt, setSyncSessionPrompt] = useState<{ newAccounts: string[]; sessionData: any } | null>(null);

  useEffect(() => {
    const handleSyncMessage = (message: any) => {
      if (message.action === 'syncSessionAvailable' && message.newAccounts?.length > 0) {
        setSyncSessionPrompt({ newAccounts: message.newAccounts, sessionData: message.sessionData });
      }
    };

    chrome.runtime.onMessage.addListener(handleSyncMessage);
    return () => chrome.runtime.onMessage.removeListener(handleSyncMessage);
  }, []);

  const handleRestoreSyncSession = async () => {
    if (!syncSessionPrompt) return;
    try {
      await syncService.restoreSessionFromSync(syncSessionPrompt.sessionData);
      const result = await chrome.storage.local.get(['accounts', 'currentAccount']);
      if (Array.isArray(result.accounts)) {
        setAccounts(result.accounts);
      }
      if (result.currentAccount && !currentAccount) {
        setCurrentAccount(result.currentAccount);
        const account = result.accounts?.find((acc: Account) => acc.username === result.currentAccount);
        if (account) setUserData(account.userData);
      }
    } catch (error) {
      console.error('Error restoring sync session:', error);
    }
    setSyncSessionPrompt(null);
  };

  const toggleDarkMode = () => {
    if (themeMode === 'system') {
      setThemeMode(systemIsDark ? 'light' : 'dark')
    } else {
      setThemeMode(themeMode === 'dark' ? 'light' : 'dark')
    }
  }

  const logout = async () => {
    if (currentAccount) {
      const updatedAccounts = accounts.filter(acc => acc.username !== currentAccount)
      await chrome.storage.local.set({ accounts: updatedAccounts })
      
      if (updatedAccounts.length > 0) {
        updatedAccounts.sort((a, b) => b.lastUsed - a.lastUsed)
        const newCurrentAccount = updatedAccounts[0]
        await chrome.storage.local.set({ 
          currentAccount: newCurrentAccount.username,
          user_data: newCurrentAccount.userData,
          access_token: newCurrentAccount.userData.user.access_token,
          loginState: 'login'
        })
        setCurrentAccount(newCurrentAccount.username)
        setUserData(newCurrentAccount.userData)
        setAccounts(updatedAccounts)
      } else {
        await chrome.storage.local.remove([
          'currentAccount', 
          'user_data', 
          'access_token',
          'otp_verification_in_progress',
          'addingAccount',
          'tempUsername',
          'openPage'
        ])
        await chrome.storage.local.set({ loginState: 'login' })
        setCurrentAccount(null)
        setUserData(null)
        setAccounts([])
      }
    } else {
      await duckService.logout()
      await chrome.storage.local.remove([
        'currentAccount', 
        'user_data', 
        'access_token',
        'otp_verification_in_progress',
        'addingAccount',
        'tempUsername',
        'openPage'
      ])
      await chrome.storage.local.set({ loginState: 'login' })
      setUserData(null)
    }
  }

  const switchAccount = async (username: string) => {
    const account = accounts.find(acc => acc.username === username)
    if (account) {
      const result = await chrome.storage.local.get(['user_data'])
      const latestUserData = result.user_data
      
      const updatedUserData = latestUserData && latestUserData.user && 
                             latestUserData.user.username === username ? 
                             latestUserData : account.userData
      
      const updatedAccount = { 
        ...account, 
        lastUsed: Date.now(),
        userData: updatedUserData
      }
      const updatedAccounts = accounts.map(acc => 
        acc.username === username ? updatedAccount : acc
      )

      setCurrentAccount(username)
      setUserData(updatedAccount.userData)
      setAccounts(updatedAccounts)

      await chrome.storage.local.set({
        currentAccount: username,
        accounts: updatedAccounts,
        user_data: updatedAccount.userData,
        access_token: updatedAccount.userData.user.access_token
      })
    } else {
      const result = await chrome.storage.local.get(['accounts', 'user_data', 'access_token'])
      if (result.accounts) {
        const freshAccount = result.accounts.find((acc: Account) => acc.username === username)
        if (freshAccount) {
          setAccounts(result.accounts)
          setCurrentAccount(username)
          setUserData(freshAccount.userData)
          await chrome.storage.local.set({
            currentAccount: username,
            user_data: freshAccount.userData,
            access_token: freshAccount.userData.user.access_token
          })
        } else if (result.user_data && result.access_token) {
          const newAccount: Account = {
            userData: result.user_data,
            username: username,
            lastUsed: Date.now()
          }
          
          const updatedAccounts = [...accounts, newAccount]
          setAccounts(updatedAccounts)
          setCurrentAccount(username)
          setUserData(newAccount.userData)
          
          await chrome.storage.local.set({
            currentAccount: username,
            accounts: updatedAccounts,
          })
        }
      }
    }
  }

  const deleteCurrentAccount = async () => {
    if (!currentAccount) {
      return { status: 'error' as const, message: 'No account is currently selected' }
    }

    const result = await duckService.deleteAccount(currentAccount)
    if (result.status !== 'success') {
      return result
    }

    const stored = await chrome.storage.local.get(['accounts', 'currentAccount', 'user_data'])
    const remaining = Array.isArray(stored.accounts) ? stored.accounts : []
    setAccounts(remaining)

    if (stored.currentAccount) {
      setCurrentAccount(stored.currentAccount)
      setUserData(stored.user_data || null)
    } else {
      setCurrentAccount(null)
      setUserData(null)
    }

    return result
  }

  return (
    <AppContext.Provider value={{ 
      themeMode, 
      darkMode, 
      setThemeMode, 
      toggleDarkMode, 
      compactMode,
      setCompactMode,
      userData,
      setUserData,
      ready,
      logout,
      accounts,
      currentAccount,
      switchAccount,
      deleteCurrentAccount
    }}>
      {children}
      <ConfirmDialog
        isOpen={syncSessionPrompt !== null}
        variant="info"
        title="Synced accounts found"
        message={syncSessionPrompt ? `Found ${syncSessionPrompt.newAccounts.length} synced account(s): ${syncSessionPrompt.newAccounts.map(u => u + '@duck.com').join(', ')}. Would you like to restore them?` : ''}
        confirmLabel="Restore"
        cancelLabel="Cancel"
        onConfirm={handleRestoreSyncSession}
        onCancel={() => setSyncSessionPrompt(null)}
      />
    </AppContext.Provider>
  )
}

export const useApp = () => {
  const context = useContext(AppContext)
  if (context === undefined) {
    throw new Error('useApp must be used within an AppProvider')
  }
  return context
}