import { useApp } from './context/AppContext'
import styled, { createGlobalStyle, ThemeProvider } from 'styled-components'
import { Login } from './pages/Login'
import { OTP } from './pages/OTP'
import { Dashboard } from './pages/Dashboard'
import { Settings } from './pages/Settings'
import { Changelog } from './pages/Changelog'
import { About } from './pages/About'
import { MyAccount } from './pages/MyAccount'
import { Header } from './components/Header'
import { ConfirmDialog } from './components/ConfirmDialog'
import { theme } from './theme'
import { useState, useEffect, useRef } from 'react'

const APP_VERSION = __APP_VERSION__

type OpenPage = 'about' | 'myAccount' | 'changelog'

const GlobalStyle = createGlobalStyle`
  @keyframes fadeIn {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  @keyframes scaleIn {
    from { opacity: 0; transform: scale(0.95); }
    to { opacity: 1; transform: scale(1); }
  }

  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }

  *:focus:not(:focus-visible) {
    outline: none;
  }

  body {
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen,
      Ubuntu, Cantarell, 'Open Sans', 'Helvetica Neue', sans-serif;
    background: ${props => props.theme.background};
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
  }

  ::selection {
    background: ${props => props.theme.primary}30;
    color: ${props => props.theme.text};
  }

  ::-webkit-scrollbar {
    width: 6px;
    height: 6px;
  }

  ::-webkit-scrollbar-track {
    background: transparent;
  }

  ::-webkit-scrollbar-thumb {
    background: ${props => props.theme.border};
    border-radius: 3px;
    transition: background 0.2s;

    &:hover {
      background: ${props => `${props.theme.primary}80`};
    }
  }
`

const Container = styled.div<{ $compact: boolean }>`
  width: 400px;
  max-width: 100%;
  min-height: 480px;
  max-height: 600px;
  color: ${props => props.theme.text};
  position: relative;
  margin: auto;
  background: ${props => props.theme.background};
  overflow-x: hidden;
  overflow-y: auto;
  scrollbar-gutter: stable;

  @supports not selector(::-webkit-scrollbar) {
    scrollbar-width: thin;
  }

  @media (min-height: 601px) {
    max-height: none;
  }

  --qw-page-pad: ${props => props.$compact ? '10px 14px' : '16px 20px'};
  --qw-header-pad: ${props => props.$compact ? '8px 12px' : '14px 16px'};
  --qw-tabs-mb: ${props => props.$compact ? '12px' : '20px'};
  --qw-tab-pad: ${props => props.$compact ? '7px 12px' : '10px 16px'};
  --qw-btn-pad: ${props => props.$compact ? '10px' : '14px'};
  --qw-btn-mb: ${props => props.$compact ? '12px' : '24px'};
  --qw-card-pad: ${props => props.$compact ? '8px 10px' : '12px 14px'};
  --qw-card-mb: ${props => props.$compact ? '8px' : '12px'};
  --qw-section-pad: ${props => props.$compact ? '10px' : '16px'};
  --qw-section-mb: ${props => props.$compact ? '12px' : '24px'};
  --qw-bars-h: ${props => props.$compact ? '36px' : '48px'};
  --qw-headline-size: ${props => props.$compact ? '26px' : '34px'};
  --qw-list-pad: ${props => props.$compact ? '4px 8px' : '8px'};
  --qw-item-pad: ${props => props.$compact ? '4px 4px' : '10px 4px'};
  --qw-item-pad-top: ${props => props.$compact ? '2px' : '8px'};
  --qw-item-header-pad: ${props => props.$compact ? '3px 10px' : '8px 10px'};
  --qw-text-size: ${props => props.$compact ? '13px' : '14px'};
  --qw-time-mt: ${props => props.$compact ? '0' : '2px'};
  --qw-tags-pad: ${props => props.$compact ? '0' : '4px 8px'};
  --qw-meta-dir: ${props => props.$compact ? 'row' : 'column'};
  --qw-meta-align: ${props => props.$compact ? 'center' : 'stretch'};
  --qw-meta-gap: ${props => props.$compact ? '6px' : '0'};
  --qw-ctl-pad: ${props => props.$compact ? '7px 10px' : '10px 14px'};
  --qw-ctl-pad-input: ${props => props.$compact ? '7px 10px 7px 34px' : '10px 12px 10px 38px'};
  --qw-search-mb: ${props => props.$compact ? '10px' : '16px'};
  --qw-filters-mb: ${props => props.$compact ? '8px' : '12px'};
  --qw-grid-gap: ${props => props.$compact ? '6px' : '8px'};
  --qw-grid-pt: ${props => props.$compact ? '8px' : '12px'};
  --qw-cell-pad: ${props => props.$compact ? '6px 8px' : '8px 10px'};
  --qw-cell-value: ${props => props.$compact ? '15px' : '17px'};
  --qw-tagrow-mt: ${props => props.$compact ? '8px' : '12px'};
  --qw-barlabels-mb: ${props => props.$compact ? '6px' : '10px'};
  --qw-notes-pad: ${props => props.$compact ? '2px 8px 0' : '6px 8px 2px'};
  --qw-notes-size: ${props => props.$compact ? '12px' : '13px'};
`

export const App = () => {
  const { darkMode, userData, compactMode, currentAccount } = useApp()
  const hadUserRef = useRef(false)
  const [currentPage, setCurrentPage] = useState('login')
  const [tempUsername, setTempUsername] = useState('')
  const [showSettings, setShowSettings] = useState(false)
  const [showChangelog, setShowChangelog] = useState(false)
  const [showAbout, setShowAbout] = useState(false)
  const [showMyAccount, setShowMyAccount] = useState(false)
  const [addingAccount, setAddingAccount] = useState(false)
  const [autoLoginAccount, setAutoLoginAccount] = useState<string | null>(null)
  const [autoLoginError, setAutoLoginError] = useState<string | null>(null)

  useEffect(() => {
    chrome.storage.local.get([
      'loginState',
      'tempUsername',
      'addingAccount',
      'lastVersion',
      'showSettings',
      'openPage',
      'auto_login_account',
      'auto_login_error'
    ], (result) => {
      if (result.loginState) {
        setCurrentPage(result.loginState)
      }
      if (result.tempUsername) {
        setTempUsername(result.tempUsername)
      }
      if (result.addingAccount) {
        setAddingAccount(true)
      }
      if (userData) {
        setShowSettings(!!result.showSettings)
        setShowAbout(!result.showSettings && result.openPage === 'about')
        setShowMyAccount(!result.showSettings && result.openPage === 'myAccount')
        setShowChangelog(!result.showSettings && result.openPage === 'changelog')
      }
      if (result.auto_login_account) {
        setAutoLoginAccount(result.auto_login_account)
        setAddingAccount(false)
        chrome.storage.local.remove(['auto_login_account', 'addingAccount', 'loginState', 'tempUsername'])
      }
      if (result.auto_login_error) {
        setAutoLoginError(result.auto_login_error)
        chrome.storage.local.remove('auto_login_error')
      }
      if (userData && result.lastVersion !== APP_VERSION) {
        setShowChangelog(true)
        setShowSettings(false)
        setShowAbout(false)
        setShowMyAccount(false)
        chrome.storage.local.set({ lastVersion: APP_VERSION, showSettings: false, openPage: 'changelog' })
      }
    })
  }, [userData])

  useEffect(() => {
    chrome.storage.local.remove('show_stats')
  }, [])

  useEffect(() => {
    const handleAutoLogin = (changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => {
      if (areaName === 'local' && changes.auto_login_account?.newValue) {
        setAutoLoginAccount(changes.auto_login_account.newValue)
        setAddingAccount(false)
        chrome.storage.local.remove(['auto_login_account', 'addingAccount', 'loginState', 'tempUsername'])
      }
      if (areaName === 'local' && changes.auto_login_error?.newValue) {
        setAutoLoginError(changes.auto_login_error.newValue)
        chrome.storage.local.remove('auto_login_error')
      }
    }
    chrome.storage.onChanged.addListener(handleAutoLogin)
    return () => chrome.storage.onChanged.removeListener(handleAutoLogin)
  }, [])

  useEffect(() => {
    if (userData) {
      hadUserRef.current = true
      return
    }
    if (hadUserRef.current) {
      hadUserRef.current = false
      setCurrentPage('login')
      setTempUsername('')
      setShowSettings(false)
      setShowChangelog(false)
      setShowAbout(false)
      setShowMyAccount(false)
      setAddingAccount(false)
      chrome.storage.local.remove([
        'loginState',
        'tempUsername',
        'addingAccount',
        'otp_verification_in_progress',
        'showSettings',
        'openPage'
      ])
    }
  }, [userData])

  const updateLoginState = (page: string, username?: string) => {
    const storageData: { loginState: string; tempUsername?: string } = { loginState: page }
    setCurrentPage(page)
    
    if (username) {
      setTempUsername(username)
      storageData.tempUsername = username
    }
    
    chrome.storage.local.set(storageData)
  }

  const resetLoginState = () => {
    setCurrentPage('login')
    setTempUsername('')
    chrome.storage.local.remove(['loginState', 'tempUsername'])
  }

  const rememberPage = (page: OpenPage | null) => {
    if (page) {
      chrome.storage.local.set({ openPage: page })
    } else {
      chrome.storage.local.remove('openPage')
    }
  }

  const toggleSettings = () => {
    const newShowSettings = !showSettings
    setShowSettings(newShowSettings)
    chrome.storage.local.set({ showSettings: newShowSettings })
    rememberPage(null)
    if (newShowSettings) {
      setShowChangelog(false)
      setShowAbout(false)
      setShowMyAccount(false)
    }
  }

  const toggleChangelog = () => {
    const newShowChangelog = !showChangelog
    setShowChangelog(newShowChangelog)
    rememberPage(newShowChangelog ? 'changelog' : null)
    if (newShowChangelog) {
      setShowSettings(false)
      setShowAbout(false)
      setShowMyAccount(false)
      chrome.storage.local.set({ showSettings: false })
    }
  }

  const toggleAbout = () => {
    const newShowAbout = !showAbout
    setShowAbout(newShowAbout)
    rememberPage(newShowAbout ? 'about' : null)
    if (newShowAbout) {
      setShowSettings(false)
      setShowChangelog(false)
      setShowMyAccount(false)
      chrome.storage.local.set({ showSettings: false })
    }
  }

  const toggleMyAccount = () => {
    const newShowMyAccount = !showMyAccount
    setShowMyAccount(newShowMyAccount)
    rememberPage(newShowMyAccount ? 'myAccount' : null)
    if (newShowMyAccount) {
      setShowSettings(false)
      setShowChangelog(false)
      setShowAbout(false)
      chrome.storage.local.set({ showSettings: false })
    }
  }
  
  const handleAddAccount = () => {
    setAddingAccount(true)
    setCurrentPage('login')
    setShowSettings(false)
    setShowChangelog(false)
    setShowMyAccount(false)
    setShowAbout(false)
    rememberPage(null)
    chrome.storage.local.set({ showSettings: false, addingAccount: true, loginState: 'login' })
  }
  
  const handleCancelAddAccount = () => {
    setAddingAccount(false)
    setCurrentPage('login')
    setTempUsername('')
    chrome.storage.local.remove([
      'addingAccount', 
      'loginState', 
      'tempUsername', 
      'otp_verification_in_progress',
      'showSettings'
    ])
  }
  
  const renderCurrentPage = () => {
    if (showSettings) return <Settings onBack={toggleSettings} />
    if (showAbout) return <About onBack={toggleAbout} />
    if (showMyAccount) return <MyAccount onBack={toggleMyAccount} />
    if (showChangelog) return <Changelog onBack={toggleChangelog} />

    if (!userData || addingAccount) {
      if (currentPage === 'login') {
        return (
          <Login
            onSubmit={(username) => {
              updateLoginState('otp', username)
              setShowSettings(false)
              setShowChangelog(false)
              setShowAbout(false)
              chrome.storage.local.set({ showSettings: false })
            }}
            isAddingAccount={addingAccount}
            onBack={addingAccount ? handleCancelAddAccount : undefined}
          />
        )
      }
      if (currentPage === 'otp') {
        return (
          <OTP
            username={tempUsername}
            onBack={() => {
              resetLoginState()
              if (addingAccount && userData) {
                handleCancelAddAccount()
              }
              setShowSettings(false)
              setShowChangelog(false)
              setShowAbout(false)
              chrome.storage.local.set({ showSettings: false })
            }}
            isAddingAccount={addingAccount}
            onSuccess={() => {
              if (addingAccount) {
                handleCancelAddAccount()
              } else {
                resetLoginState()
              }
              setShowSettings(false)
              setShowChangelog(false)
              setShowAbout(false)
              chrome.storage.local.set({ showSettings: false })
            }}
          />
        )
      }
    }

    if (userData && !addingAccount) {
      return <Dashboard key={currentAccount || ''} />
    }

    return null
  }

  return (
    <ThemeProvider theme={darkMode ? theme.dark : theme.light}>
      <GlobalStyle />
      <Container $compact={compactMode}>
        <Header
          onSettingsClick={toggleSettings}
          onAddAccountClick={handleAddAccount}
          onChangelogClick={toggleChangelog}
          onAboutClick={toggleAbout}
          onMyAccountClick={toggleMyAccount}
        />
        {renderCurrentPage()}
        <ConfirmDialog
          isOpen={autoLoginAccount !== null}
          variant="info"
          title="Logged in successfully"
          message={`Automatically logged in as ${autoLoginAccount}@duck.com`}
          confirmLabel="Got it"
          singleButton
          onConfirm={() => setAutoLoginAccount(null)}
        />
        <ConfirmDialog
          isOpen={autoLoginError !== null}
          variant="warning"
          title="Auto-login failed"
          message={autoLoginError || ''}
          confirmLabel="OK"
          singleButton
          onConfirm={() => setAutoLoginError(null)}
        />
      </Container>
    </ThemeProvider>
  )
}