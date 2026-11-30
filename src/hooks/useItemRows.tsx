import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { ListItem, ListConfig } from '../types';
import { ItemRow } from '../components/ItemRow';
import { ConfirmDialog } from '../components/ConfirmDialog';

interface ItemRowsOptions {
  items: ListItem[];
  config: Pick<ListConfig, 'deleteTitle' | 'deleteLabel' | 'getDeleteMessage'>;
  copyToClipboard: (text: string, event?: MouseEvent) => void;
  formatTime: (timestamp: number) => string;
  onUpdateNotes: (key: string, notes: string) => Promise<void>;
  onDeleteItem: (key: string) => Promise<void>;
  onUpdateTags?: (key: string, tags: string[]) => Promise<void>;
  allTags?: string[];
  onSetActive?: (key: string, active: boolean) => Promise<void>;
  autoEditKey?: string | null;
  onAutoEditComplete?: () => void;
}

interface EditingState {
  key: string;
  notes: string;
  autoFocus?: boolean;
}

const EMPTY_SUGGESTIONS: string[] = [];

export const useItemRows = ({
  items,
  config,
  copyToClipboard,
  formatTime,
  onUpdateNotes,
  onDeleteItem,
  onUpdateTags,
  allTags,
  onSetActive,
  autoEditKey,
  onAutoEditComplete
}: ItemRowsOptions) => {
  const [editing, setEditing] = useState<EditingState | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [turnOffConfirm, setTurnOffConfirm] = useState<string | null>(null);
  const [statusPending, setStatusPending] = useState<string | null>(null);
  const [editingTags, setEditingTags] = useState<string | null>(null);
  const [tagInputValue, setTagInputValue] = useState('');
  const notesInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoEditKey) {
      const item = items.find(i => i.key === autoEditKey);
      if (item) {
        setEditing({ key: item.key, notes: item.notes || '', autoFocus: true });
        onAutoEditComplete?.();
        setTimeout(() => {
          notesInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          notesInputRef.current?.focus();
        }, 100);
      }
    }
  }, [autoEditKey, items, onAutoEditComplete]);

  const handleEditNotes = useCallback((item: ListItem) => {
    setEditing({ key: item.key, notes: item.notes || '', autoFocus: true });
    setTimeout(() => notesInputRef.current?.focus(), 50);
  }, []);

  const handleNotesChange = useCallback((notes: string) => {
    setEditing(prev => (prev ? { ...prev, notes } : prev));
  }, []);

  const handleSaveNotes = useCallback(async (key: string, notes: string) => {
    await onUpdateNotes(key, notes);
    setEditing(prev => (prev && prev.key === key ? null : prev));
  }, [onUpdateNotes]);

  const handleCancelEdit = useCallback(() => setEditing(null), []);

  const handleDeleteConfirm = useCallback(async () => {
    if (deleteConfirm) {
      await onDeleteItem(deleteConfirm);
      setDeleteConfirm(null);
    }
  }, [deleteConfirm, onDeleteItem]);

  const handleToggleTagEditor = useCallback((key: string) => {
    setEditingTags(prev => (prev === key ? null : key));
    setTagInputValue('');
  }, []);

  const handleCloseTagEditor = useCallback(() => {
    setEditingTags(null);
    setTagInputValue('');
  }, []);

  const handleAddTag = useCallback((item: ListItem, tag: string) => {
    const itemTags = item.tags || [];
    const trimmed = tag.trim();
    const lower = trimmed.toLowerCase();
    if (!trimmed || itemTags.some(t => t.toLowerCase() === lower) || !onUpdateTags) return;
    const existing = allTags?.find(t => t.toLowerCase() === lower);
    onUpdateTags(item.key, [...itemTags, existing || trimmed]);
    setTagInputValue('');
  }, [onUpdateTags, allTags]);

  const handleRemoveTag = useCallback((item: ListItem, tag: string) => {
    if (!onUpdateTags) return;
    onUpdateTags(item.key, (item.tags || []).filter(t => t !== tag));
  }, [onUpdateTags]);

  const suggestions = useMemo(() => {
    const query = tagInputValue.trim().toLowerCase();
    if (!editingTags || !query || !allTags) return EMPTY_SUGGESTIONS;
    const item = items.find(i => i.key === editingTags);
    const itemTags = item?.tags || [];
    const matches = allTags.filter(t => t.toLowerCase().includes(query) && !itemTags.includes(t));
    return matches.length > 0 ? matches : EMPTY_SUGGESTIONS;
  }, [editingTags, tagInputValue, allTags, items]);

  const setActive = useCallback(async (key: string, active: boolean) => {
    if (!onSetActive) return;
    setStatusPending(key);
    try {
      await onSetActive(key, active);
    } finally {
      setStatusPending(null);
    }
  }, [onSetActive]);

  const handleToggleActive = useCallback((item: ListItem) => {
    if (item.active === false) {
      setActive(item.key, true);
    } else {
      setTurnOffConfirm(item.key);
    }
  }, [setActive]);

  const handleTurnOffConfirm = useCallback(() => {
    const key = turnOffConfirm;
    setTurnOffConfirm(null);
    if (key) setActive(key, false);
  }, [turnOffConfirm, setActive]);

  const deleteLabel = config.deleteLabel || 'Delete';
  const canEditTags = !!onUpdateTags;
  const canToggleActive = !!onSetActive;

  const renderRow = (item: ListItem) => {
    const isEditing = editing !== null && editing.key === item.key;
    const isEditingTags = editingTags === item.key;
    return (
      <ItemRow
        key={item.key}
        item={item}
        isEditing={isEditing}
        editingNotes={isEditing ? editing.notes : ''}
        editingAutoFocus={isEditing ? !!editing.autoFocus : false}
        isEditingTags={isEditingTags}
        tagInputValue={isEditingTags ? tagInputValue : ''}
        suggestions={isEditingTags ? suggestions : EMPTY_SUGGESTIONS}
        statusPending={statusPending === item.key}
        canEditTags={canEditTags}
        canToggleActive={canToggleActive}
        deleteLabel={deleteLabel}
        notesInputRef={notesInputRef}
        copyToClipboard={copyToClipboard}
        formatTime={formatTime}
        onEditNotes={handleEditNotes}
        onNotesChange={handleNotesChange}
        onSaveNotes={handleSaveNotes}
        onCancelEdit={handleCancelEdit}
        onRequestDelete={setDeleteConfirm}
        onToggleTagEditor={handleToggleTagEditor}
        onTagInputChange={setTagInputValue}
        onCloseTagEditor={handleCloseTagEditor}
        onAddTag={handleAddTag}
        onRemoveTag={handleRemoveTag}
        onToggleActive={handleToggleActive}
      />
    );
  };

  const dialogs = (
    <>
      <ConfirmDialog
        isOpen={deleteConfirm !== null}
        title={config.deleteTitle}
        message={deleteConfirm ? config.getDeleteMessage(deleteConfirm) : ''}
        confirmLabel={deleteLabel}
        cancelLabel="Cancel"
        onConfirm={handleDeleteConfirm}
        onCancel={() => setDeleteConfirm(null)}
      />

      <ConfirmDialog
        isOpen={turnOffConfirm !== null}
        title="Turn off address"
        message={turnOffConfirm ? `Emails sent to ${turnOffConfirm}@duck.com will stop reaching your inbox until you turn it back on.` : ''}
        confirmLabel="Turn off"
        cancelLabel="Cancel"
        onConfirm={handleTurnOffConfirm}
        onCancel={() => setTurnOffConfirm(null)}
      />
    </>
  );

  return { renderRow, dialogs };
};
