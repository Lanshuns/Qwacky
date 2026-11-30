import { useCallback, useState, useEffect, useMemo } from 'react'
import { MdArrowBack, MdOpenInNew, MdDeleteOutline } from 'react-icons/md'
import { useApp } from '../context/AppContext'
import { DuckService } from '../services/DuckService'
import { useNotification } from '../components/Notification'
import { UserInfoSection } from '../components/UserInfoSection'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { InfoHint, HoverHint } from '../components/InfoHint'
import { normalizeAlias } from '../services/ImportExportService'
import { BackButton } from '../styles/SharedStyles'
import {
  MyAccountContainer, ManageAccountButton, DeleteAccountButton,
  AddressStatusSection, AddressStatusTitle, AddressStatusResult, AddressStatusNote, AddressStatusError,
  ReverseAliasInputRow, ReverseAliasInput, ReverseAliasConvertButton, GhostButton
} from '../styles/pages.styles'

interface MyAccountProps {
  onBack: () => void
}

export const MyAccount = ({ onBack }: MyAccountProps) => {
  const { userData, currentAccount, deleteCurrentAccount } = useApp()
  const { showNotification, notifications } = useNotification()
  const duckService = useMemo(() => new DuckService(), [])
  const [showRemoveConfirm, setShowRemoveConfirm] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [counts, setCounts] = useState({ addresses: 0, aliases: 0 })
  const [knownAddresses, setKnownAddresses] = useState<Set<string>>(new Set())
  const [statusInput, setStatusInput] = useState('')
  const [statusLookup, setStatusLookup] = useState<{ address: string; active: boolean } | null>(null)
  const [statusError, setStatusError] = useState('')
  const [statusBusy, setStatusBusy] = useState(false)
  const [showTurnOffConfirm, setShowTurnOffConfirm] = useState(false)

  useEffect(() => {
    Promise.all([duckService.getAddresses(), duckService.getReverseAliases()])
      .then(([addresses, aliases]) => {
        setCounts({ addresses: addresses.length, aliases: aliases.length })
        setKnownAddresses(new Set(addresses.map(a => a.value)))
      })
      .catch(() => setCounts({ addresses: 0, aliases: 0 }))
  }, [duckService, currentAccount])

  const copyToClipboard = useCallback(async (text: string, event?: MouseEvent) => {
    try {
      await navigator.clipboard.writeText(text)
      showNotification('Copied!', event)
    } catch {
      showNotification('Failed to copy', event)
    }
  }, [showNotification])

  const handleOpenDuckDuckGoEmail = () => {
    chrome.runtime.sendMessage({ action: 'openDdgEmail' })
  }

  const handleCheckStatus = async () => {
    const address = normalizeAlias(statusInput)
    setStatusLookup(null)
    setStatusError('')
    if (!address) {
      setStatusError('Enter a @duck.com address')
      return
    }
    setStatusBusy(true)
    const response = await duckService.getAddressStatus(address)
    setStatusBusy(false)
    if (response.status === 'success') {
      setStatusLookup({ address, active: response.active })
    } else {
      setStatusError(response.message)
    }
  }

  const handleSetStatus = async (active: boolean) => {
    if (!statusLookup) return
    setShowTurnOffConfirm(false)
    setStatusError('')
    setStatusBusy(true)
    const response = await duckService.setAddressStatus(statusLookup.address, active)
    setStatusBusy(false)
    if (response.status === 'success') {
      setStatusLookup({ address: statusLookup.address, active: response.active })
      showNotification(response.active ? 'Address turned on' : 'Address turned off')
    } else {
      setStatusError(response.message)
    }
  }

  const handleAddToList = async () => {
    if (!statusLookup) return
    setStatusBusy(true)
    const result = await duckService.addExistingAddress(statusLookup.address, statusLookup.active)
    setStatusBusy(false)
    if (result.success && result.count > 0) {
      setKnownAddresses(prev => new Set(prev).add(statusLookup.address))
      setCounts(prev => ({ ...prev, addresses: prev.addresses + 1 }))
      showNotification('Added to your list')
    } else {
      setStatusError(result.error || 'Could not add this address')
    }
  }

  const handleRemoveAccount = async () => {
    setShowRemoveConfirm(false)
    setRemoving(true)
    const result = await deleteCurrentAccount()
    setRemoving(false)
    if (result.status === 'success') {
      onBack()
    } else {
      showNotification(result.message || 'Failed to remove account')
    }
  }

  if (!userData) return null

  const isMainLookup = statusLookup?.address === currentAccount

  const accountLabel = currentAccount ? `${currentAccount}@duck.com` : 'this account'
  const addressText = `${counts.addresses} saved address${counts.addresses === 1 ? '' : 'es'}`
  const removedParts = counts.aliases > 0
    ? `${addressText} and ${counts.aliases} send address${counts.aliases === 1 ? '' : 'es'}`
    : addressText

  return (
    <MyAccountContainer>
      <BackButton onClick={onBack}>
        <MdArrowBack size={20} />
        Back
      </BackButton>

      <UserInfoSection
        userData={userData}
        addressesCount={userData.stats.addresses_generated}
        copyToClipboard={copyToClipboard}
      />

      <AddressStatusSection>
        <AddressStatusTitle>
          Turn an address on or off
          <InfoHint label="About turning addresses on or off">
            Works for any address in this account, including ones made outside Qwacky. When an address is off, emails sent to it don't reach your inbox.
          </InfoHint>
        </AddressStatusTitle>
        <ReverseAliasInputRow>
          <ReverseAliasInput
            type="text"
            placeholder="address@duck.com"
            value={statusInput}
            onChange={(e) => { setStatusInput(e.target.value); setStatusLookup(null); setStatusError('') }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !statusBusy) handleCheckStatus() }}
            aria-label="Address to check"
            autoComplete="off"
            spellCheck={false}
          />
          <ReverseAliasConvertButton onClick={handleCheckStatus} disabled={!statusInput.trim() || statusBusy}>
            {statusBusy && !statusLookup ? 'Checking...' : 'Check'}
          </ReverseAliasConvertButton>
        </ReverseAliasInputRow>
        {statusLookup && (
          <AddressStatusResult>
            <span>{statusLookup.address}@duck.com is <strong>{statusLookup.active ? 'On' : 'Off'}</strong></span>
            {!isMainLookup && !knownAddresses.has(statusLookup.address) && (
              <GhostButton onClick={handleAddToList} disabled={statusBusy}>Add to list</GhostButton>
            )}
            {!(isMainLookup && statusLookup.active) && (
              <ReverseAliasConvertButton
                onClick={() => statusLookup.active ? setShowTurnOffConfirm(true) : handleSetStatus(true)}
                disabled={statusBusy}
              >
                {statusLookup.active ? 'Turn off' : 'Turn on'}
              </ReverseAliasConvertButton>
            )}
          </AddressStatusResult>
        )}
        {isMainLookup && statusLookup?.active && (
          <AddressStatusNote>This is your main duck address, so Qwacky won't turn it off.</AddressStatusNote>
        )}
        {statusError && <AddressStatusError>{statusError}</AddressStatusError>}
      </AddressStatusSection>

      <HoverHint text="Opens your DuckDuckGo Email settings, signed in as this account.">
        <ManageAccountButton onClick={handleOpenDuckDuckGoEmail}>
          <MdOpenInNew size={20} />
          Manage your duck account
          <MdOpenInNew size={16} />
        </ManageAccountButton>
      </HoverHint>

      <HoverHint text="Removes this account and its saved list from Qwacky, on this device and in sync. Your DuckDuckGo account and addresses keep working.">
        <DeleteAccountButton onClick={() => setShowRemoveConfirm(true)} disabled={removing}>
          <MdDeleteOutline size={20} />
          {removing ? 'Removing...' : 'Remove account local data'}
        </DeleteAccountButton>
      </HoverHint>

      <ConfirmDialog
        isOpen={showRemoveConfirm}
        variant="warning"
        title="Remove account local data"
        message={`You're about to remove ${accountLabel} along with its ${removedParts} from this device and from sync. Your DuckDuckGo account itself is not affected. This cannot be undone.`}
        confirmLabel="Remove"
        cancelLabel="Cancel"
        onConfirm={handleRemoveAccount}
        onCancel={() => setShowRemoveConfirm(false)}
      />

      <ConfirmDialog
        isOpen={showTurnOffConfirm}
        variant="warning"
        title="Turn off address"
        message={statusLookup ? `Emails sent to ${statusLookup.address}@duck.com will stop reaching your inbox until you turn it back on.` : ''}
        confirmLabel="Turn off"
        cancelLabel="Cancel"
        onConfirm={() => handleSetStatus(false)}
        onCancel={() => setShowTurnOffConfirm(false)}
      />

      {notifications}
    </MyAccountContainer>
  )
}
