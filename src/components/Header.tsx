import { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import { MdLogout, MdSettings, MdMenu, MdPersonAdd, MdNewReleases, MdEdit, MdCheck, MdFavorite, MdInfoOutline, MdManageAccounts, MdOpenInNew } from 'react-icons/md'
import { useApp } from '../context/AppContext'
import { ConfirmDialog } from './ConfirmDialog'
import { useDialog } from '../hooks/useDialog'
import { useMenuKeyboard } from '../hooks/useMenuKeyboard'
import {
  HeaderContainer,
  TitleSection,
  Title,
  Logo,
  IconsSection,
  IconButton,
  MenuDropdown,
  DropdownContent,
  DropdownItem,
  DropdownDivider,
  AccountItem,
  CurrentAccountItem,
  NicknameEditDialog,
  NicknameDialogContent,
  NicknameDialogTitle,
  NicknameInput,
  NicknameDialogActions,
  NicknameButton,
  Avatar,
  AvatarButton,
  ColorRow,
  ColorSwatch,
  SectionLabel,
  DialogFieldLabel,
  DialogAccountRow
} from '../styles/Header.styles'

const ACCOUNT_COLORS: Record<string, string> = {
  orange: '#ff9f19',
  blue: '#3b82f6',
  green: '#22a06b',
  purple: '#8b5cf6',
  pink: '#ec4899',
  teal: '#14b8a6',
  red: '#ef4444',
  slate: '#8a94a6'
}
const DEFAULT_COLOR = 'orange'

interface HeaderProps {
  onSettingsClick?: () => void;
  onAddAccountClick?: () => void;
  onChangelogClick?: () => void;
  onAboutClick?: () => void;
  onMyAccountClick?: () => void;
}

export const Header = ({ onSettingsClick, onAddAccountClick, onChangelogClick, onAboutClick, onMyAccountClick }: HeaderProps) => {
  const { userData, logout, accounts, currentAccount, switchAccount } = useApp()
  const [menuDropdownOpen, setMenuDropdownOpen] = useState(false)
  const [accountDropdownOpen, setAccountDropdownOpen] = useState(false)
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false)
  const [showNicknameDialog, setShowNicknameDialog] = useState(false)
  const [savingAccountEdit, setSavingAccountEdit] = useState(false)
  const [nickname, setNickname] = useState('')
  const [pendingColor, setPendingColor] = useState(DEFAULT_COLOR)
  const [accountNicknames, setAccountNicknames] = useState<Record<string, string>>({})
  const [accountColors, setAccountColors] = useState<Record<string, string>>({})
  const menuDropdownRef = useRef<HTMLDivElement>(null)
  const accountDropdownRef = useRef<HTMLDivElement>(null)
  const menuContentRef = useRef<HTMLDivElement>(null)
  const accountContentRef = useRef<HTMLDivElement>(null)
  const menuTriggerRef = useRef<HTMLButtonElement>(null)
  const accountTriggerRef = useRef<HTMLButtonElement>(null)

  const isPopout = window.location.search.includes('popout=1')

  const closeNicknameDialog = useCallback(() => {
    if (!savingAccountEdit) setShowNicknameDialog(false)
  }, [savingAccountEdit])

  const { containerRef: nicknameDialogRef, titleId: nicknameTitleId } = useDialog({ isOpen: showNicknameDialog, onClose: closeNicknameDialog })

  const closeMenuDropdown = useCallback(() => setMenuDropdownOpen(false), [])
  const closeAccountDropdown = useCallback(() => setAccountDropdownOpen(false), [])
  const handleMenuKeyDown = useMenuKeyboard(menuDropdownOpen, closeMenuDropdown, menuContentRef, menuTriggerRef)
  const handleAccountMenuKeyDown = useMenuKeyboard(accountDropdownOpen, closeAccountDropdown, accountContentRef, accountTriggerRef)

  const openSupport = () => window.open('https://github.com/Lanshuns/Qwacky#support-the-project', '_blank')
  const openRepo = () => window.open('https://github.com/Lanshuns/Qwacky', '_blank')

  const handlePopout = () => {
    chrome.runtime.sendMessage({ action: 'popoutExtension' })
    window.close()
  }

  const handleLogoutClick = () => {
    setShowLogoutConfirm(true)
    setAccountDropdownOpen(false)
  }

  const handleLogoutConfirm = async () => {
    await logout()
    setShowLogoutConfirm(false)
  }

  const handleSwitchAccount = (username: string) => {
    switchAccount(username)
    setAccountDropdownOpen(false)
  }

  const handleAccountItemClick = (handler?: () => void) => {
    if (handler) {
      handler()
      setAccountDropdownOpen(false)
    }
  }

  const colorOf = (username: string) => ACCOUNT_COLORS[accountColors[username]] || ACCOUNT_COLORS[DEFAULT_COLOR]

  const handleMenuItemClick = (handler?: () => void) => {
    if (handler) {
      handler()
      setMenuDropdownOpen(false)
    }
  }

  const handleEditNickname = () => {
    if (currentAccount) {
      setNickname(accountNicknames[currentAccount] || '')
      setPendingColor(accountColors[currentAccount] || DEFAULT_COLOR)
      setShowNicknameDialog(true)
      setAccountDropdownOpen(false)
    }
  }

  const handleSaveAccountEdit = async () => {
    if (!currentAccount || savingAccountEdit) return
    const updatedNicknames = { ...accountNicknames }
    if (nickname.trim()) {
      updatedNicknames[currentAccount] = nickname.trim()
    } else {
      delete updatedNicknames[currentAccount]
    }
    const updatedColors = { ...accountColors, [currentAccount]: pendingColor }
    setSavingAccountEdit(true)
    try {
      setAccountNicknames(updatedNicknames)
      setAccountColors(updatedColors)
      await chrome.storage.local.set({ accountNicknames: updatedNicknames, accountColors: updatedColors })
    } finally {
      setSavingAccountEdit(false)
    }
    setShowNicknameDialog(false)
  }

  const getDisplayName = (username: string) => {
    return accountNicknames[username] || username
  }

  const otherAccounts = useMemo(
    () => accounts
      .filter(account => account.username !== currentAccount)
      .sort((a, b) => b.lastUsed - a.lastUsed),
    [accounts, currentAccount]
  )

  useEffect(() => {
    const loadAccountMeta = async () => {
      const result = await chrome.storage.local.get(['accountNicknames', 'accountColors'])
      if (result.accountNicknames) {
        setAccountNicknames(result.accountNicknames)
      }
      if (result.accountColors) {
        setAccountColors(result.accountColors)
      }
    }
    loadAccountMeta()
  }, [])

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuDropdownRef.current && !menuDropdownRef.current.contains(event.target as Node)) {
        setMenuDropdownOpen(false)
      }
      if (accountDropdownRef.current && !accountDropdownRef.current.contains(event.target as Node)) {
        setAccountDropdownOpen(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [])

  const handleTriggerKeyDown = (open: () => void) => (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      open()
    }
  }

  return (
    <>
      <HeaderContainer>
        <TitleSection onClick={openRepo} title="Open the Qwacky repository">
          <Logo src="/assets/icons/qwacky-logo-256.png" alt="Qwacky" />
          <Title>Qwacky</Title>
        </TitleSection>
        <IconsSection>
          {!isPopout && (
            <IconButton onClick={handlePopout} aria-label="Open in a window" title="Open in a window">
              <MdOpenInNew size={24} />
            </IconButton>
          )}
          {userData && currentAccount && (
            <MenuDropdown ref={accountDropdownRef}>
              <AvatarButton
                ref={accountTriggerRef}
                onClick={() => { setAccountDropdownOpen(!accountDropdownOpen); setMenuDropdownOpen(false) }}
                onKeyDown={handleTriggerKeyDown(() => { setAccountDropdownOpen(true); setMenuDropdownOpen(false) })}
                aria-label="Account menu"
                title="Account"
                aria-haspopup="menu"
                aria-expanded={accountDropdownOpen}
                aria-controls="account-menu"
              >
                <Avatar $color={colorOf(currentAccount)} aria-hidden="true">{getDisplayName(currentAccount).charAt(0)}</Avatar>
              </AvatarButton>
              <DropdownContent
                ref={accountContentRef}
                id="account-menu"
                role="menu"
                aria-label="Account"
                isOpen={accountDropdownOpen}
                onKeyDown={handleAccountMenuKeyDown}
              >
                <CurrentAccountItem>
                  <Avatar $color={colorOf(currentAccount)} $size={24} aria-hidden="true">{getDisplayName(currentAccount).charAt(0)}</Avatar>
                  <span className="username">{getDisplayName(currentAccount)}</span>
                  <button
                    type="button"
                    className="edit-icon"
                    role="menuitem"
                    onClick={handleEditNickname}
                    aria-label="Edit nickname and colour"
                    title="Edit nickname and colour"
                  >
                    <MdEdit size={22} aria-hidden="true" />
                  </button>
                </CurrentAccountItem>
                <DropdownItem type="button" role="menuitem" onClick={() => handleAccountItemClick(onMyAccountClick)}>
                  <MdManageAccounts size={20} aria-hidden="true" />
                  My account
                </DropdownItem>
                <DropdownDivider role="separator" />
                {otherAccounts.length > 0 && (
                  <>
                    <SectionLabel aria-hidden="true">Switch to</SectionLabel>
                    {otherAccounts.map(account => (
                      <AccountItem
                        key={account.username}
                        type="button"
                        role="menuitem"
                        aria-label={`Switch to ${getDisplayName(account.username)}`}
                        onClick={() => handleSwitchAccount(account.username)}
                      >
                        <Avatar $color={colorOf(account.username)} $size={20} aria-hidden="true">{getDisplayName(account.username).charAt(0)}</Avatar>
                        <span className="username">{getDisplayName(account.username)}</span>
                      </AccountItem>
                    ))}
                  </>
                )}
                <DropdownItem type="button" role="menuitem" onClick={() => handleAccountItemClick(onAddAccountClick)}>
                  <MdPersonAdd size={20} aria-hidden="true" />
                  Add account
                </DropdownItem>
                <DropdownDivider role="separator" />
                <DropdownItem type="button" role="menuitem" onClick={handleLogoutClick} logout>
                  <MdLogout size={20} aria-hidden="true" />
                  Log out
                </DropdownItem>
              </DropdownContent>
            </MenuDropdown>
          )}
          <MenuDropdown ref={menuDropdownRef}>
            <IconButton
              ref={menuTriggerRef}
              onClick={() => { setMenuDropdownOpen(!menuDropdownOpen); setAccountDropdownOpen(false) }}
              onKeyDown={handleTriggerKeyDown(() => { setMenuDropdownOpen(true); setAccountDropdownOpen(false) })}
              aria-label="Menu"
              title="Menu"
              aria-haspopup="menu"
              aria-expanded={menuDropdownOpen}
              aria-controls="main-menu"
            >
              <MdMenu size={24} />
            </IconButton>
            <DropdownContent
              ref={menuContentRef}
              id="main-menu"
              role="menu"
              aria-label="Menu"
              isOpen={menuDropdownOpen}
              onKeyDown={handleMenuKeyDown}
            >
              <DropdownItem type="button" role="menuitem" onClick={() => handleMenuItemClick(onSettingsClick)}>
                <MdSettings size={20} aria-hidden="true" />
                Settings
              </DropdownItem>
              <DropdownItem type="button" role="menuitem" onClick={() => handleMenuItemClick(onChangelogClick)}>
                <MdNewReleases size={20} aria-hidden="true" />
                What's new?
              </DropdownItem>
              <DropdownItem type="button" role="menuitem" onClick={() => handleMenuItemClick(openSupport)}>
                <MdFavorite size={20} aria-hidden="true" />
                Support the project
              </DropdownItem>
              <DropdownItem type="button" role="menuitem" onClick={() => handleMenuItemClick(onAboutClick)}>
                <MdInfoOutline size={20} aria-hidden="true" />
                About
              </DropdownItem>
            </DropdownContent>
          </MenuDropdown>
        </IconsSection>
      </HeaderContainer>

      <ConfirmDialog
        isOpen={showLogoutConfirm}
        title="Confirm logout"
        message="Are you sure you want to log out?"
        confirmLabel="Log out"
        cancelLabel="Cancel"
        onConfirm={handleLogoutConfirm}
        onCancel={() => setShowLogoutConfirm(false)}
      />

      {showNicknameDialog && (
        <NicknameEditDialog onClick={closeNicknameDialog}>
          <NicknameDialogContent
            ref={nicknameDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={nicknameTitleId}
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
          >
            <NicknameDialogTitle id={nicknameTitleId}>Edit account</NicknameDialogTitle>
            <DialogAccountRow>
              <Avatar $color={ACCOUNT_COLORS[pendingColor] || ACCOUNT_COLORS[DEFAULT_COLOR]} $size={28} aria-hidden="true">
                {(nickname.trim() || currentAccount || '').charAt(0)}
              </Avatar>
              <span><strong>{currentAccount}</strong>@duck.com</span>
            </DialogAccountRow>
            <DialogFieldLabel id="nickname-label">Nickname</DialogFieldLabel>
            <NicknameInput
              type="text"
              placeholder="Enter nickname (optional)"
              aria-labelledby="nickname-label"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSaveAccountEdit()
              }}
              data-autofocus
            />
            <DialogFieldLabel>Colour</DialogFieldLabel>
            <ColorRow role="radiogroup" aria-label="Account colour">
              {Object.entries(ACCOUNT_COLORS).map(([key, value]) => (
                <ColorSwatch
                  key={key}
                  type="button"
                  $color={value}
                  $selected={pendingColor === key}
                  role="radio"
                  aria-checked={pendingColor === key}
                  aria-label={key}
                  title={key}
                  onClick={() => setPendingColor(key)}
                />
              ))}
            </ColorRow>
            <NicknameDialogActions>
              <NicknameButton type="button" onClick={closeNicknameDialog} disabled={savingAccountEdit}>
                Cancel
              </NicknameButton>
              <NicknameButton type="button" primary onClick={handleSaveAccountEdit} disabled={savingAccountEdit} aria-busy={savingAccountEdit}>
                <MdCheck size={18} aria-hidden="true" />
                Save
              </NicknameButton>
            </NicknameDialogActions>
          </NicknameDialogContent>
        </NicknameEditDialog>
      )}
    </>
  )
}
