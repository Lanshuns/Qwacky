import { useState, useRef, useEffect, useLayoutEffect, useId, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { MdInfoOutline } from 'react-icons/md'
import { InfoHintButton, InfoHintBubble } from '../styles/ui.styles'

interface InfoHintProps {
  children: ReactNode
  label?: string
}

const GAP = 6
const EDGE = 8
const HOVER_DELAY = 400

const placeBubble = (anchor: DOMRect, bubble: HTMLElement, align: 'center' | 'start') => {
  const width = bubble.offsetWidth
  const height = bubble.offsetHeight
  const preferred = align === 'center' ? anchor.left + anchor.width / 2 - width / 2 : anchor.left
  const left = Math.min(Math.max(preferred, EDGE), window.innerWidth - width - EDGE)
  const below = anchor.bottom + GAP
  const top = below + height > window.innerHeight - EDGE && anchor.top - GAP - height >= EDGE
    ? anchor.top - GAP - height
    : below
  return { top, left }
}

export const InfoHint = ({ children, label = 'More info' }: InfoHintProps) => {
  const [open, setOpen] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const bubbleRef = useRef<HTMLDivElement>(null)
  const closeTimer = useRef<number | null>(null)
  const id = useId()

  const cancelClose = () => {
    if (closeTimer.current) {
      window.clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
  }

  const show = () => {
    cancelClose()
    setOpen(true)
  }

  const close = () => {
    cancelClose()
    setOpen(false)
    setPinned(false)
  }

  const scheduleClose = () => {
    if (pinned) return
    cancelClose()
    closeTimer.current = window.setTimeout(() => setOpen(false), 150)
  }

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null)
      return
    }
    const button = buttonRef.current
    const bubble = bubbleRef.current
    if (!button || !bubble) return
    setPosition(placeBubble(button.getBoundingClientRect(), bubble, 'center'))
  }, [open])

  useEffect(() => {
    if (!open) return
    const { innerWidth, innerHeight } = window
    const handleResize = () => {
      if (window.innerWidth !== innerWidth || window.innerHeight !== innerHeight) close()
    }
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (buttonRef.current?.contains(target) || bubbleRef.current?.contains(target)) return
      close()
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKey)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', handleResize)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKey)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', handleResize)
    }
  }, [open])

  useEffect(() => cancelClose, [])

  return (
    <>
      <InfoHintButton
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onPointerEnter={(e) => { if (e.pointerType === 'mouse') show() }}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') scheduleClose() }}
        onFocus={show}
        onBlur={(e) => {
          if (bubbleRef.current?.contains(e.relatedTarget as Node)) return
          if (pinned) close()
          else scheduleClose()
        }}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          if (pinned) {
            close()
          } else {
            setPinned(true)
            show()
          }
        }}
      >
        <MdInfoOutline size={16} />
      </InfoHintButton>
      {open && createPortal(
        <InfoHintBubble
          ref={bubbleRef}
          id={id}
          role="tooltip"
          tabIndex={-1}
          style={position ? { top: position.top, left: position.left } : { top: 0, left: 0, visibility: 'hidden' }}
          onPointerEnter={(e) => { if (e.pointerType === 'mouse') cancelClose() }}
          onPointerLeave={(e) => { if (e.pointerType === 'mouse') scheduleClose() }}
          onBlur={(e) => {
            const next = e.relatedTarget as Node | null
            if (bubbleRef.current?.contains(next) || next === buttonRef.current) return
            close()
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {children}
        </InfoHintBubble>,
        document.body
      )}
    </>
  )
}

interface HoverHintProps {
  text: ReactNode
  children: ReactNode
}

export const HoverHint = ({ text, children }: HoverHintProps) => {
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)
  const anchorRef = useRef<HTMLDivElement>(null)
  const bubbleRef = useRef<HTMLDivElement>(null)
  const openTimer = useRef<number | null>(null)
  const id = useId()

  const cancelOpen = () => {
    if (openTimer.current) {
      window.clearTimeout(openTimer.current)
      openTimer.current = null
    }
  }

  const scheduleOpen = () => {
    cancelOpen()
    openTimer.current = window.setTimeout(() => setOpen(true), HOVER_DELAY)
  }

  const hide = () => {
    cancelOpen()
    setOpen(false)
  }

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null)
      return
    }
    if (anchorRef.current && bubbleRef.current) {
      setPosition(placeBubble(anchorRef.current.getBoundingClientRect(), bubbleRef.current, 'start'))
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    window.addEventListener('scroll', hide, true)
    return () => window.removeEventListener('scroll', hide, true)
  }, [open])

  useEffect(() => cancelOpen, [])

  return (
    <div
      ref={anchorRef}
      aria-describedby={open ? id : undefined}
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') scheduleOpen() }}
      onPointerLeave={hide}
      onPointerDown={hide}
      onFocus={(e) => { if (e.target.matches(':focus-visible')) scheduleOpen() }}
      onBlur={hide}
    >
      {children}
      {open && createPortal(
        <InfoHintBubble
          ref={bubbleRef}
          id={id}
          role="tooltip"
          style={position ? { top: position.top, left: position.left, pointerEvents: 'none' } : { top: 0, left: 0, visibility: 'hidden' }}
        >
          {text}
        </InfoHintBubble>,
        document.body
      )}
    </div>
  )
}
