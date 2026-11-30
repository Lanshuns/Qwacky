import React, { useState, useEffect, useCallback } from 'react'
import { usePermissions, PERMISSIONS } from '../context/PermissionContext'
import Markdown from 'react-markdown'
import { InfoHint } from './InfoHint'
import {
  ToggleContainer,
  ToggleHeader,
  ToggleTitle,
  ToggleSwitch,
  ToggleInput,
  ToggleSlider,
  ToggleDescription,
  BrowserSpecificInfo,
  StatusMessage,
  LinkText
} from '../styles/ui.styles'

declare const browser: typeof chrome
const api = typeof browser !== 'undefined' ? browser : chrome

const isFirefox = navigator.userAgent.toLowerCase().includes('firefox')

interface PermissionToggleProps {
  name: string
  description: string
  isEnabled: boolean
  onChange: (enabled: boolean) => void
  disabled?: boolean
}

export const PermissionToggle: React.FC<PermissionToggleProps> = ({
  name,
  description,
  isEnabled,
  onChange,
  disabled = false
}) => {
  const [status, setStatus] = useState<{ message: string; type: 'info' | 'error' | 'success' } | null>(null)
  const { requestPermissions, removePermissions } = usePermissions()

  const permissionType = Object.entries(PERMISSIONS).find(
    ([_, permission]) => permission.name === name
  )?.[0] as keyof typeof PERMISSIONS | undefined;

  const isRequired = permissionType ? PERMISSIONS[permissionType]?.isRequired : false;

  const browserSpecificInfo = permissionType && PERMISSIONS[permissionType]?.browserSpecificInfo
    ? isFirefox
      ? PERMISSIONS[permissionType].browserSpecificInfo?.firefox
      : PERMISSIONS[permissionType].browserSpecificInfo?.chrome
    : undefined;

  useEffect(() => {
    if (status) {
      const timer = setTimeout(() => setStatus(null), 3000)
      return () => clearTimeout(timer)
    }
  }, [status])

  const handleToggle = useCallback(async (newState: boolean) => {
    if (disabled || isRequired) return

    try {
      if (newState) {
        api.storage.local.set({ autofillPending: Date.now() })
        const granted = await requestPermissions('contextMenuFeatures')
        if (!granted) {
          api.storage.local.remove('autofillPending')
          setStatus({ message: 'Permission request was denied', type: 'error' })
          onChange(false)
          return
        }
        const response = await api.runtime.sendMessage({
          action: 'toggleFeature',
          enabled: true
        })
        if (response?.success) {
          setStatus({ message: `${name} enabled`, type: 'success' })
          onChange(true)
        } else {
          setStatus({
            message: response?.reason === 'unsupported'
              ? 'Autofill is not supported in this browser'
              : 'Failed to enable feature',
            type: 'error'
          })
          onChange(false)
        }
      } else {
        setStatus({ message: `Disabling ${name}...`, type: 'info' })
        const response = await api.runtime.sendMessage({
          action: 'toggleFeature',
          enabled: false
        })
        if (response?.success) {
          await removePermissions('contextMenuFeatures')
          setStatus({ message: `${name} disabled`, type: 'success' })
          onChange(false)
        } else {
          setStatus({ message: 'Failed to disable feature', type: 'error' })
          onChange(true)
        }
      }
    } catch (error) {
      console.error('Toggle error:', error)
      setStatus({ message: 'An error occurred', type: 'error' })
      onChange(!newState)
    }
  }, [name, disabled, onChange, removePermissions, requestPermissions, isRequired])

  return (
    <ToggleContainer disabled={disabled && !isRequired}>
      <ToggleHeader>
        <ToggleSwitch>
          <ToggleInput
            type="checkbox"
            checked={isEnabled}
            onChange={e => handleToggle(e.target.checked)}
            disabled={disabled || isRequired}
          />
          <ToggleSlider />
        </ToggleSwitch>
        <ToggleTitle>
          {name}
          {!isFirefox && name === "Autofill" && (
            <InfoHint label="About Autofill permissions">
              Your browser asks for these permissions only once.{' '}
              <LinkText
                href="https://github.com/Lanshuns/Qwacky/blob/main/PRIVACY.md#permissions"
                target="_blank"
                rel="noopener noreferrer"
              >
                Read more
              </LinkText>
            </InfoHint>
          )}
        </ToggleTitle>
      </ToggleHeader>
      <ToggleDescription>
        <Markdown>{description}</Markdown>
      </ToggleDescription>

      {browserSpecificInfo && (
        <BrowserSpecificInfo>
          <Markdown>{browserSpecificInfo}</Markdown>
        </BrowserSpecificInfo>
      )}

      {status && (
        <StatusMessage type={status.type}>
          {status.message}
        </StatusMessage>
      )}
    </ToggleContainer>
  )
}
