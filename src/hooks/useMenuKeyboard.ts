import { useEffect, useCallback } from 'react'

const MENU_ITEM_SELECTOR = '[role="menuitem"]:not([disabled])'

const focusMenuItem = (menu: HTMLElement | null, index: number | 'first' | 'last') => {
  if (!menu) return
  const items = Array.from(menu.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR))
  if (items.length === 0) return
  const target = index === 'first' ? items[0] : index === 'last' ? items[items.length - 1] : items[(index + items.length) % items.length]
  target.focus()
}

export const useMenuKeyboard = (isOpen: boolean, close: () => void, menuRef: React.RefObject<HTMLElement>, triggerRef: React.RefObject<HTMLElement>) => {
  useEffect(() => {
    if (isOpen) focusMenuItem(menuRef.current, 'first')
  }, [isOpen, menuRef])

  return useCallback((event: React.KeyboardEvent<HTMLElement>) => {
    const menu = menuRef.current
    if (!menu) return
    const items = Array.from(menu.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR))
    const currentIndex = items.indexOf(document.activeElement as HTMLElement)
    switch (event.key) {
      case 'Escape':
        event.preventDefault()
        event.stopPropagation()
        close()
        triggerRef.current?.focus()
        break
      case 'ArrowDown':
        event.preventDefault()
        focusMenuItem(menu, currentIndex + 1)
        break
      case 'ArrowUp':
        event.preventDefault()
        focusMenuItem(menu, currentIndex - 1)
        break
      case 'Home':
        event.preventDefault()
        focusMenuItem(menu, 'first')
        break
      case 'End':
        event.preventDefault()
        focusMenuItem(menu, 'last')
        break
      case 'Tab':
        event.preventDefault()
        close()
        triggerRef.current?.focus()
        break
      default:
        break
    }
  }, [close, menuRef, triggerRef])
}
