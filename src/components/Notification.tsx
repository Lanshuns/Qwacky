import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { NotificationContainer } from '../styles/ui.styles';

interface NotificationItem {
  id: string;
  message: string;
  position?: { x: number; y: number };
}

interface NotificationProps extends NotificationItem {
  duration?: number;
  onClose: (id: string) => void;
}

const Notification: React.FC<NotificationProps> = ({ id, message, position, duration = 1500, onClose }) => {
  useEffect(() => {
    const timer = setTimeout(() => onClose(id), duration);
    return () => clearTimeout(timer);
  }, [id, duration, onClose]);

  return createPortal(
    <NotificationContainer position={position} role="status" aria-live="polite">
      {message}
    </NotificationContainer>,
    document.body
  );
};

export const useNotification = () => {
  const [items, setItems] = useState<NotificationItem[]>([]);

  const showNotification = useCallback((message: string, event?: MouseEvent) => {
    const id = Math.random().toString(36).substring(2, 9);
    const position = event ? { x: event.clientX + 10, y: event.clientY + 10 } : undefined;
    setItems(prev => [...prev, { id, message, position }]);
  }, []);

  const close = useCallback((id: string) => {
    setItems(prev => prev.filter(item => item.id !== id));
  }, []);

  const notifications = items.map(item => <Notification key={item.id} {...item} onClose={close} />);

  return { showNotification, notifications };
};
