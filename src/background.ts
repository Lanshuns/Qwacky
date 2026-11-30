type BrowserType = typeof chrome;

declare let browser: BrowserType;
const api: BrowserType = typeof browser !== 'undefined' ? browser : chrome;

import { DuckService } from './services/DuckService'
import { syncService } from './services/SyncService'
import { errorMessage, safeSendTabMessage } from './utils/safeOps'
import { contextMenusUnsupportedOnPlatform } from './utils/platform'

const duckService = new DuckService()

const FEATURE_STATE_KEY = 'contextMenuEnabled'
const AUTOFILL_PENDING_KEY = 'autofillPending'
const AUTOFILL_PENDING_MS = 5 * 60 * 1000
const PARENT_MENU_ID = 'qwacky-menu'
const CONTEXT_MENU_ID = 'generate-duck-address'
const CONVERT_MENU_ID = 'convert-send-address'
const isFirefox = navigator.userAgent.toLowerCase().includes('firefox')
const isAndroid = navigator.userAgent.toLowerCase().includes('android')

const FeatureState = {
  async get(): Promise<boolean> {
    const result = await api.storage.local.get(FEATURE_STATE_KEY)
    return Boolean(result[FEATURE_STATE_KEY])
  },

  async set(enabled: boolean): Promise<void> {
    await api.storage.local.set({ [FEATURE_STATE_KEY]: enabled })
  }
}

const Permissions = {
  async check(): Promise<boolean> {
    const requiredPermissions = ['activeTab', 'clipboardWrite', 'scripting']

    try {
      const results = await Promise.all(
        requiredPermissions.map(p => api.permissions.contains({ permissions: [p] }))
      )

      if (!isFirefox) {
        const contextMenuResult = await api.permissions.contains({ permissions: ['contextMenus'] })
        return results.every(Boolean) && contextMenuResult
      }

      return results.every(Boolean)
    } catch (error) {
      console.error('Error checking permissions:', error)
      return false
    }
  }
}

const autofillAllowed = async (): Promise<boolean> => {
  const enabled = await FeatureState.get()
  if (!enabled) return false
  return Permissions.check()
}

const ContextMenu = {
  async removeAll(): Promise<void> {
    if (!api.contextMenus) return;

    return new Promise<void>((resolve) => {
      api.contextMenus.removeAll(() => {
        void chrome.runtime.lastError;
        resolve();
      });
    });
  },

  async create(): Promise<boolean> {
    if (!api.contextMenus) {
      console.error('Context menu API not available');
      return false;
    }

    try {
      await this.removeAll();

      return new Promise<boolean>((resolve) => {
        api.contextMenus.create({
          id: PARENT_MENU_ID,
          title: 'Qwacky',
          contexts: ['editable']
        }, () => {
          const error = chrome.runtime.lastError;
          if (error && !error.message?.includes('already exists')) {
            resolve(false);
            return;
          }
          api.contextMenus.create({
            id: CONTEXT_MENU_ID,
            parentId: PARENT_MENU_ID,
            title: 'Autofill duck address',
            contexts: ['editable']
          }, () => { void chrome.runtime.lastError; });
          api.contextMenus.create({
            id: CONVERT_MENU_ID,
            parentId: PARENT_MENU_ID,
            title: 'Convert to send address',
            contexts: ['editable']
          }, () => { void chrome.runtime.lastError; });
          resolve(true);
        });
      });
    } catch (error) {
      return false;
    }
  },

  async remove(): Promise<boolean> {
    try {
      await this.removeAll();
      return true;
    } catch (error) {
      console.error('Menu removal error:', error);
      return false;
    }
  }
}

type FeatureResult = { success: boolean; reason?: 'unsupported' | 'permissions' | 'error' }

const Feature = {
  async enable(): Promise<FeatureResult> {
    try {
      if (contextMenusUnsupportedOnPlatform) {
        return { success: false, reason: 'unsupported' }
      }

      const hasPermissions = await Permissions.check()

      if (!hasPermissions) {
        console.error('Missing required permissions')
        return { success: false, reason: 'permissions' }
      }

      registerContextMenuListener()
      const menuCreated = await ContextMenu.create()

      if (!menuCreated) {
        console.error('Failed to create context menu')
        return { success: false, reason: 'error' }
      }

      await FeatureState.set(true)
      return { success: true }
    } catch (error) {
      console.error('Error enabling feature:', error)
      await FeatureState.set(false)
      return { success: false, reason: 'error' }
    }
  },

  async disable(): Promise<FeatureResult> {
    try {
      const removed = await ContextMenu.remove()
      await FeatureState.set(false)
      return removed ? { success: true } : { success: false, reason: 'error' }
    } catch (error) {
      console.error('Error disabling feature:', error)
      return { success: false, reason: 'error' }
    }
  },

  async toggle(enabled: boolean): Promise<FeatureResult> {
    return enabled ? this.enable() : this.disable()
  }
}

const isPopupOpen = async (): Promise<boolean> => {
  try {
    await api.runtime.sendMessage({ action: 'autofillEnabled' })
    return true
  } catch {
    return false
  }
}

const openPopup = async (): Promise<boolean> => {
  try {
    await api.action.openPopup()
    return true
  } catch {
    return false
  }
}

const finishAutofillSetup = async (): Promise<void> => {
  const { [AUTOFILL_PENDING_KEY]: pendingSince } = await api.storage.local.get(AUTOFILL_PENDING_KEY)
  if (!pendingSince || Date.now() - pendingSince > AUTOFILL_PENDING_MS) return
  if (!await Permissions.check()) return

  const result = await Feature.enable()
  await api.storage.local.remove(AUTOFILL_PENDING_KEY)
  if (!result.success || await isPopupOpen() || await openPopup()) return

  await api.action?.setBadgeText({ text: 'ON' })
  setTimeout(() => api.action?.setBadgeText({ text: '' }), BADGE_RESET_MS)
}

api.permissions.onAdded.addListener(finishAutofillSetup)

const initialize = async () => {
  try {
    const [hasState, hasPermissions] = await Promise.all([
      api.storage.local.get(FEATURE_STATE_KEY),
      Permissions.check()
    ])

    if (hasState[FEATURE_STATE_KEY] === undefined) {
      await FeatureState.set(false)
    }

    const shouldBeEnabled = hasState[FEATURE_STATE_KEY] && hasPermissions && !contextMenusUnsupportedOnPlatform
    if (shouldBeEnabled) {
      await ContextMenu.create()
    } else {
      await ContextMenu.remove()
      if (hasState[FEATURE_STATE_KEY] && !hasPermissions) {
        await FeatureState.set(false)
      }
    }
  } catch (error) {
    console.error('Error during initialization:', error)
    await Feature.disable()
  }
}

api.runtime.onInstalled.addListener(() => {
  setTimeout(initialize, 1000)
})

setTimeout(initialize, 1000)

api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== 'object' || typeof message.action !== 'string') {
    return false
  }

  if (message.action === 'getFeatureState') {
    FeatureState.get()
      .then(enabled => sendResponse({ enabled }))
      .catch(() => sendResponse({ enabled: false }))
    return true
  }

  if (message.action === 'toggleFeature') {
    api.storage.local.remove(AUTOFILL_PENDING_KEY)
      .then(() => Feature.toggle(message.enabled))
      .then(result => sendResponse(result))
      .catch(() => sendResponse({ success: false, reason: 'error' }))
    return true
  }

  if (message.action === 'openDdgEmail') {
    const ddgUrl = 'https://duckduckgo.com/email/settings/account'

    const onTabReady = (tabId: number) => {
      const cleanup = () => {
        api.tabs.onUpdated.removeListener(updatedListener);
        api.tabs.onRemoved.removeListener(removedListener);
        clearTimeout(timeoutId);
      };
      const updatedListener = (tid: number, changeInfo: chrome.tabs.TabChangeInfo) => {
        if (tid === tabId && changeInfo.status === 'complete') {
          cleanup();
          setTimeout(() => {
            void safeSendTabMessage(api, tabId, { action: 'ddg-auth' });
          }, 500);
        }
      };
      const removedListener = (tid: number) => {
        if (tid === tabId) cleanup();
      };
      const timeoutId = setTimeout(cleanup, 30000);
      api.tabs.onUpdated.addListener(updatedListener);
      api.tabs.onRemoved.addListener(removedListener);
    }

    if (isAndroid) {
      api.tabs.create({ url: ddgUrl }, (tab) => {
        if (tab?.id) onTabReady(tab.id);
      });
    } else {
      api.windows.create({
        url: ddgUrl,
        type: 'popup',
        width: 900,
        height: 700
      }, (win) => {
        const tabId = win?.tabs?.[0]?.id;
        if (tabId) onTabReady(tabId);
      });
    }
    return false;
  }

  if (message.action === 'popoutExtension') {
    const popoutUrl = api.runtime.getURL('index.html') + '?popout=1'
    if (isAndroid) {
      api.tabs.create({ url: popoutUrl })
    } else {
      api.windows.create({
        url: popoutUrl,
        type: 'popup',
        width: 420,
        height: 600,
      })
    }
    return false
  }

  if (message.action === 'auto-login') {
    if (typeof message.token !== 'string') {
      sendResponse({ status: 'error', message: 'Invalid token' })
      return true
    }

    const token = message.token
    const username = typeof message.username === 'string' ? message.username : ''

    ;(async () => {
      try {
        const headers: Record<string, string> = {
          'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36',
          'authorization': `Bearer ${token}`
        }

        const dashboardResponse = await fetch('https://quack.duckduckgo.com/api/email/dashboard', { headers })
        if (!dashboardResponse.ok) {
          await api.storage.local.set({ auto_login_error: 'Failed to load dashboard data. Please log in manually.' })
          sendResponse({ status: 'error', message: 'Failed to load dashboard data.' })
          return
        }

        const dashboardData = await dashboardResponse.json()
        if (!dashboardData?.user) {
          await api.storage.local.set({ auto_login_error: 'Invalid response from server. Please log in manually.' })
          sendResponse({ status: 'error', message: 'Invalid dashboard data.' })
          return
        }

        if (username && !dashboardData.user.username) {
          dashboardData.user.username = username
        }

        const resolvedUsername = dashboardData.user.username || username
        if (!resolvedUsername) {
          await api.storage.local.set({ auto_login_error: 'Could not determine username. Please log in manually.' })
          sendResponse({ status: 'error', message: 'Could not determine username.' })
          return
        }

        const result = await api.storage.local.get(['accounts', 'currentAccount'])
        const accounts: Array<{ username: string; userData: any; lastUsed: number }> = Array.isArray(result.accounts) ? result.accounts : []

        const existing = accounts.find(acc => acc.username === resolvedUsername)
        if (existing && result.currentAccount === resolvedUsername) {
          sendResponse({ status: 'success', message: 'Already logged in.' })
          return
        }

        await api.storage.local.set({
          access_token: token,
          user_data: dashboardData
        })

        const newAccount = {
          username: resolvedUsername,
          userData: dashboardData,
          lastUsed: Date.now()
        }

        const updatedAccounts = existing
          ? accounts.map(acc => acc.username === resolvedUsername ? newAccount : acc)
          : [...accounts, newAccount]

        await api.storage.local.set({
          accounts: updatedAccounts,
          currentAccount: resolvedUsername,
          loginState: 'login',
          auto_login_account: resolvedUsername
        })
        await syncService.syncSessionIfEnabled()

        sendResponse({ status: 'success' })
      } catch (err) {
        await api.storage.local.set({ auto_login_error: 'Auto-login failed. Please log in manually.' })
        sendResponse({ status: 'error', message: errorMessage(err) })
      }
    })()
    return true
  }

  return false
})

const GENERATING_MESSAGE = 'Generating duck address...'
const INJECT_FAILED_TITLE = "Qwacky can't fill in on this page"
const BADGE_RESET_MS = 4000

let badgeResetTimer: ReturnType<typeof setTimeout> | null = null

const showBadgeFeedback = (tabId: number, title: string) => {
  if (!api.action) return

  if (badgeResetTimer) clearTimeout(badgeResetTimer)
  api.action.setBadgeText({ tabId, text: '!' }).catch(() => {})
  api.action.setTitle({ tabId, title }).catch(() => {})

  badgeResetTimer = setTimeout(() => {
    badgeResetTimer = null
    const manifest = api.runtime.getManifest()
    api.action.setBadgeText({ tabId, text: '' }).catch(() => {})
    api.action.setTitle({ tabId, title: manifest.action?.default_title || manifest.name }).catch(() => {})
  }, BADGE_RESET_MS)
}

const injectContentScript = async (tabId: number): Promise<boolean> => {
  try {
    await api.scripting.executeScript({
      target: { tabId },
      files: ['contentScript.js']
    })
    return true
  } catch {
    return false
  }
}

const showPending = async (tabId: number, message: string): Promise<boolean> => {
  const injected = await injectContentScript(tabId)
  if (!injected) return false
  await safeSendTabMessage(api, tabId, { type: 'show-pending', message })
  return true
}

const hostnameOf = (url?: string): string | undefined => {
  if (!url) return undefined
  try {
    return new URL(url).hostname || undefined
  } catch {
    return undefined
  }
}

const performGenerate = async (tabId: number, url: string | undefined, source: 'menu' | 'shortcut') => {
  try {
    if (!(await autofillAllowed())) return

    const injected = await showPending(tabId, GENERATING_MESSAGE)
    if (!injected) {
      showBadgeFeedback(tabId, INJECT_FAILED_TITLE)
      return
    }

    const response = await duckService.generateAddress(hostnameOf(url), source)

    if (response.status === 'error') {
      await safeSendTabMessage(api, tabId, {
        type: 'show-notification',
        message: response.message || 'Failed to generate address. Login required?'
      })
      return
    }

    await safeSendTabMessage(api, tabId, {
      type: 'fill-address',
      address: response.address
    })
  } catch (error) {
    console.error('Error generating address:', error)
  }
}

const performConvert = async (tabId: number, selectionText: string) => {
  try {
    if (!(await autofillAllowed())) return

    const injected = await injectContentScript(tabId)
    if (!injected) {
      showBadgeFeedback(tabId, INJECT_FAILED_TITLE)
      return
    }

    const selection = (selectionText || '').trim()
    const match = selection.match(/[^\s@]+@[^\s@]+\.[^\s@]+/)
    const email = match?.[0]
    if (!email) {
      await safeSendTabMessage(api, tabId, {
        type: 'show-notification',
        message: 'Select a recipient email to convert'
      })
      return
    }

    const userData = await duckService.getUserData()
    if (!userData?.user?.username) {
      await safeSendTabMessage(api, tabId, {
        type: 'show-notification',
        message: 'You need to login first'
      })
      return
    }

    const alias = email.replace('@', '_at_') + '_' + userData.user.username + '@duck.com'
    await duckService.saveReverseAlias(email, alias)

    await safeSendTabMessage(api, tabId, {
      type: 'replace-selection',
      text: alias,
      find: email
    })
  } catch (error) {
    console.error('Error converting selection:', error)
  }
}

const handleContextMenuClick = async (info: chrome.contextMenus.OnClickData, tab?: chrome.tabs.Tab) => {
  if (!tab?.id || tab.id < 0) return

  if (info.menuItemId === CONTEXT_MENU_ID) {
    await performGenerate(tab.id, tab.url, 'menu')
    return
  }

  if (info.menuItemId === CONVERT_MENU_ID) {
    await performConvert(tab.id, info.selectionText || '')
    return
  }
}

let contextMenuListenerRegistered = false

const registerContextMenuListener = () => {
  if (contextMenuListenerRegistered || !api.contextMenus) return
  contextMenuListenerRegistered = true
  api.contextMenus.onClicked.addListener(handleContextMenuClick)
}

registerContextMenuListener()

if (api.commands) {
  api.commands.onCommand.addListener(async (command) => {
    if (command !== 'generate-duck-address' && command !== 'convert-send-address') return

    try {
      const [activeTab] = await api.tabs.query({ active: true, currentWindow: true })
      if (!activeTab?.id || activeTab.id < 0) return

      if (command === 'convert-send-address') {
        if (!(await autofillAllowed())) return

        let selection = ''
        try {
          const results = await api.scripting.executeScript({
            target: { tabId: activeTab.id },
            func: () => {
              const el = document.activeElement
              if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
                const start = el.selectionStart
                const end = el.selectionEnd
                if (start !== null && end !== null && start !== end) return el.value.substring(start, end)
                return ''
              }
              return (window.getSelection && window.getSelection()?.toString()) || ''
            }
          })
          selection = String(results?.[0]?.result || '')
        } catch {}

        await performConvert(activeTab.id, selection)
        return
      }

      await performGenerate(activeTab.id, activeTab.url, 'shortcut')
    } catch (error) {
      console.error('Error in command handler:', error)
    }
  })
}

api.runtime.onSuspend?.addListener(() => {
  syncService.flushPendingWrites();
});

api.storage.onChanged.addListener(async (changes, namespace) => {
  if (namespace === 'sync') {
    for (const key in changes) {
      try {
        if (key.startsWith('addresses_')) {
          await syncService.handleSyncChange(key, changes[key].newValue || []);
        } else if (key.startsWith('reverse_aliases_')) {
          await syncService.handleReverseAliasSyncChange(key, changes[key].newValue || []);
        } else if (key === 'session_data') {
          await syncService.handleSessionSyncChange(changes[key].newValue);
        }
      } catch (error) {
        console.error('Error handling sync change:', error);
      }
    }
  }
});
