import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MdCheck, MdClose, MdDelete, MdEdit, MdLabel, MdMoreVert, MdPowerSettingsNew } from 'react-icons/md';
import { ListItem } from '../types';
import { useMenuKeyboard } from '../hooks/useMenuKeyboard';
import {
  AddressItem,
  AddressMain,
  AddressHeader,
  AddressText,
  OffBadge,
  ItemSubtext,
  ButtonsContainer,
  IconButton,
  RowMenu,
  RowMenuItem,
  MetaRow,
  AddressTime,
  TagChipContainer,
  TagChip,
  TagChipRemove,
  TagInputContainer,
  TagInput,
  TagSuggestions,
  TagSuggestionItem,
  NotesEditContainer,
  NotesInput,
  NotesActions,
  NotesContainer,
  Notes
} from '../styles/AddressListSection.styles';

interface ItemRowProps {
  item: ListItem;
  isEditing: boolean;
  editingNotes: string;
  editingAutoFocus: boolean;
  isEditingTags: boolean;
  tagInputValue: string;
  suggestions: string[];
  statusPending: boolean;
  canEditTags: boolean;
  canToggleActive: boolean;
  deleteLabel: string;
  notesInputRef: React.RefObject<HTMLInputElement>;
  copyToClipboard: (text: string, event?: MouseEvent) => void;
  formatTime: (timestamp: number) => string;
  onEditNotes: (item: ListItem) => void;
  onNotesChange: (notes: string) => void;
  onSaveNotes: (key: string, notes: string) => void;
  onCancelEdit: () => void;
  onRequestDelete: (key: string) => void;
  onToggleTagEditor: (key: string) => void;
  onTagInputChange: (value: string) => void;
  onCloseTagEditor: () => void;
  onAddTag: (item: ListItem, tag: string) => void;
  onRemoveTag: (item: ListItem, tag: string) => void;
  onToggleActive: (item: ListItem) => void;
}

export const ItemRow = React.memo<ItemRowProps>(({
  item,
  isEditing,
  editingNotes,
  editingAutoFocus,
  isEditingTags,
  tagInputValue,
  suggestions,
  statusPending,
  canEditTags,
  canToggleActive,
  deleteLabel,
  notesInputRef,
  copyToClipboard,
  formatTime,
  onEditNotes,
  onNotesChange,
  onSaveNotes,
  onCancelEdit,
  onRequestDelete,
  onToggleTagEditor,
  onTagInputChange,
  onCloseTagEditor,
  onAddTag,
  onRemoveTag,
  onToggleActive
}) => {
  const itemTags = item.tags || [];
  const isOff = item.active === false;
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const handleMenuKeyDown = useMenuKeyboard(menuOpen, closeMenu, menuRef, triggerRef);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      closeMenu();
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [menuOpen, closeMenu]);

  const canTurn = canToggleActive && !(item.main && !isOff);

  const handleDoubleClick = (event: React.MouseEvent) => {
    if (isEditing || isEditingTags) return;
    if ((event.target as Element).closest('button, [role="button"], [role="menu"]')) return;
    onEditNotes(item);
  };

  return (
    <AddressItem role="listitem" onDoubleClick={handleDoubleClick}>
      <AddressMain>
        <AddressHeader
          onClick={(e) => copyToClipboard(item.copyText, e.nativeEvent)}
          role="button"
          aria-label={item.copyLabel}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              copyToClipboard(item.copyText, e.nativeEvent as unknown as MouseEvent);
            }
          }}
        >
          <AddressText $off={isOff}>
            {item.primaryText}
            {isOff && <OffBadge>Off</OffBadge>}
          </AddressText>
          {item.secondaryText && <ItemSubtext>{item.secondaryText}</ItemSubtext>}
        </AddressHeader>
        {!isEditing && (
          <ButtonsContainer className="action-buttons" data-open={menuOpen ? 'true' : undefined}>
            {canTurn && (
              <IconButton
                className={isOff ? 'turn-on' : undefined}
                onClick={() => onToggleActive(item)}
                disabled={statusPending}
                aria-label={isOff ? 'Turn on' : 'Turn off'}
                title={isOff ? 'Turn on, emails reach your inbox again' : 'Turn off, stop emails to this address'}
              >
                <MdPowerSettingsNew size={18} />
              </IconButton>
            )}
            <IconButton
              ref={triggerRef}
              onClick={() => setMenuOpen(open => !open)}
              aria-label={`Actions for ${item.primaryText}`}
              title="Actions"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
            >
              <MdMoreVert size={18} />
            </IconButton>
            {menuOpen && (
              <RowMenu ref={menuRef} role="menu" aria-label={`Actions for ${item.primaryText}`} onKeyDown={handleMenuKeyDown}>
                <RowMenuItem type="button" role="menuitem" onClick={() => { closeMenu(); onEditNotes(item); }}>
                  <MdEdit size={16} aria-hidden="true" />
                  Edit notes
                </RowMenuItem>
                {canEditTags && (
                  <RowMenuItem type="button" role="menuitem" onClick={() => { closeMenu(); if (!isEditingTags) onToggleTagEditor(item.key); }}>
                    <MdLabel size={16} aria-hidden="true" />
                    Edit tags
                  </RowMenuItem>
                )}
                <RowMenuItem type="button" role="menuitem" className="danger" onClick={() => { closeMenu(); triggerRef.current?.focus(); onRequestDelete(item.key); }}>
                  <MdDelete size={16} aria-hidden="true" />
                  {deleteLabel}
                </RowMenuItem>
              </RowMenu>
            )}
          </ButtonsContainer>
        )}
      </AddressMain>
      <MetaRow>
        <AddressTime>{formatTime(item.timestamp)}</AddressTime>
        {itemTags.length > 0 && (
          <TagChipContainer>
            {itemTags.map(tag => (
              <TagChip key={tag}>
                {tag}
                {canEditTags && (
                  <TagChipRemove onClick={() => onRemoveTag(item, tag)} aria-label={`Remove tag ${tag}`}>
                    &times;
                  </TagChipRemove>
                )}
              </TagChip>
            ))}
          </TagChipContainer>
        )}
      </MetaRow>

      {isEditingTags && canEditTags && (
        <TagInputContainer>
          <TagInput
            value={tagInputValue}
            onChange={(e) => onTagInputChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault();
                onAddTag(item, tagInputValue);
              } else if (e.key === 'Escape') {
                onCloseTagEditor();
              }
            }}
            placeholder="Add tag..."
            aria-label="Add tag"
            autoFocus
          />
          <IconButton onClick={() => onAddTag(item, tagInputValue)} aria-label="Add tag" title="Add tag">
            <MdCheck size={16} />
          </IconButton>
          <IconButton onClick={onCloseTagEditor} aria-label="Close tag input" title="Close">
            <MdClose size={16} />
          </IconButton>
          {suggestions.length > 0 && (
            <TagSuggestions>
              {suggestions.map(s => (
                <TagSuggestionItem key={s} onClick={() => onAddTag(item, s)}>
                  {s}
                </TagSuggestionItem>
              ))}
            </TagSuggestions>
          )}
        </TagInputContainer>
      )}

      {isEditing ? (
        <NotesEditContainer>
          <NotesInput
            ref={editingAutoFocus ? notesInputRef : null}
            value={editingNotes}
            onChange={(e) => onNotesChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); onSaveNotes(item.key, editingNotes); }
              else if (e.key === 'Escape') { e.preventDefault(); onCancelEdit(); }
            }}
            placeholder="Add notes..."
            aria-label="Edit notes"
            autoFocus={editingAutoFocus}
          />
          <NotesActions>
            <IconButton onClick={() => onSaveNotes(item.key, editingNotes)} aria-label="Save notes" title="Save">
              <MdCheck size={18} />
            </IconButton>
            <IconButton onClick={onCancelEdit} aria-label="Cancel editing" title="Cancel">
              <MdClose size={18} />
            </IconButton>
          </NotesActions>
        </NotesEditContainer>
      ) : (
        item.notes && (
          <NotesContainer>
            <Notes>{item.notes}</Notes>
          </NotesContainer>
        )
      )}
    </AddressItem>
  );
});

ItemRow.displayName = 'ItemRow';
