import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { MdVisibility, MdVisibilityOff, MdDelete, MdDeleteSweep, MdSearch, MdSort, MdClear, MdLabel, MdExpandMore, MdExpandLess, MdPlaylistAdd, MdRestore, MdDeleteForever, MdArrowBack } from "react-icons/md";
import { ConfirmDialog } from './ConfirmDialog';
import { SectionHeader } from '../styles/SharedStyles';
import { compareTags } from '../utils/tags';
import { useItemRows } from '../hooks/useItemRows';
import { ListItem, ListConfig } from '../types';
import { TOMBSTONE_TTL_MS } from '../services/SyncService';
import {
  Section,
  HeaderActions,
  SearchContainer,
  SearchInputWrapper,
  SearchInput,
  SearchIcon,
  ClearSearchButton,
  SortButton,
  SearchInfo,
  ResultCount,
  EmptyState,
  AddressList,
  IconButton,
  AddressItem,
  AddressMain,
  AddressText,
  NotesContainer,
  Notes,
  ItemSubtext,
  TagFilterRow,
  TagFilterChip,
  GroupByButton,
  GroupHeader,
  GroupName,
  GroupCount,
  TagChipContainer,
  TagChip,
  MetaRow,
  TrashCount,
  TrashTitle,
  DeletedHeader,
  DeletedMeta,
  RestoreButton
} from '../styles/AddressListSection.styles';

interface ItemListSectionProps {
  items: ListItem[];
  config: ListConfig;
  copyToClipboard: (text: string, event?: MouseEvent) => void;
  formatTime: (timestamp: number) => string;
  onUpdateNotes: (key: string, notes: string) => Promise<void>;
  onDeleteItem: (key: string) => Promise<void>;
  onClearAll: () => Promise<void>;
  autoEditKey?: string | null;
  onAutoEditComplete?: () => void;
  onUpdateTags?: (key: string, tags: string[]) => Promise<void>;
  allTags?: string[];
  onSetActive?: (key: string, active: boolean) => Promise<void>;
  onAddExisting?: () => void;
  deletedItems?: ListItem[];
  onRestoreItem?: (key: string) => Promise<void>;
  onPurgeItem?: (key: string) => Promise<void>;
  onEmptyTrash?: () => Promise<void>;
}

type SortOrder = 'newest' | 'oldest';

const EMPTY_ITEMS: ListItem[] = [];
const OFF_FILTER = '__off__';
const UNTAGGED_FILTER = '__untagged__';

interface DeletedRowProps {
  item: ListItem;
  formatTime: (timestamp: number) => string;
  restoring: boolean;
  onRestore: (key: string) => void;
  onPurge: (key: string) => void;
}

const keptUntil = (deletedAt: number) =>
  new Date(deletedAt + TOMBSTONE_TTL_MS).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

const DeletedRow = React.memo<DeletedRowProps>(({ item, formatTime, restoring, onRestore, onPurge }) => {
  const deletedAt = item.deletedAt ?? item.timestamp;
  const itemTags = item.tags || [];
  return (
    <AddressItem role="listitem">
      <AddressMain>
        <DeletedHeader>
          <AddressText $off>{item.primaryText}</AddressText>
          {item.secondaryText && <ItemSubtext>{item.secondaryText}</ItemSubtext>}
        </DeletedHeader>
        <RestoreButton type="button" onClick={() => onRestore(item.key)} disabled={restoring}>
          <MdRestore size={16} aria-hidden="true" />
          {restoring ? 'Restoring...' : 'Restore'}
        </RestoreButton>
        <IconButton className="delete" onClick={() => onPurge(item.key)} disabled={restoring} aria-label={`Delete ${item.primaryText} forever`} title="Delete forever">
          <MdDeleteForever size={18} />
        </IconButton>
      </AddressMain>
      <MetaRow>
        <DeletedMeta>Deleted {formatTime(deletedAt)}, kept until {keptUntil(deletedAt)}</DeletedMeta>
        {itemTags.length > 0 && (
          <TagChipContainer>
            {itemTags.map(tag => <TagChip key={tag}>{tag}</TagChip>)}
          </TagChipContainer>
        )}
      </MetaRow>
      {item.notes && (
        <NotesContainer>
          <Notes>{item.notes}</Notes>
        </NotesContainer>
      )}
    </AddressItem>
  );
});

DeletedRow.displayName = 'DeletedRow';

export const ItemListSection: React.FC<ItemListSectionProps> = ({
  items,
  config,
  copyToClipboard,
  formatTime,
  onUpdateNotes,
  onDeleteItem,
  onClearAll,
  autoEditKey,
  onAutoEditComplete,
  onUpdateTags,
  allTags,
  onSetActive,
  onAddExisting,
  deletedItems,
  onRestoreItem,
  onPurgeItem,
  onEmptyTrash
}) => {
  const { renderRow: renderItemRow, dialogs } = useItemRows({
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
  });
  const [hidden, setHidden] = useState(false);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [binMode, setBinMode] = useState(false);
  const [purgeConfirm, setPurgeConfirm] = useState<string | null>(null);
  const [showEmptyConfirm, setShowEmptyConfirm] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest');
  const [activeTagFilter, setActiveTagFilter] = useState<string | null>(null);
  const [groupByTag, setGroupByTag] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());

  useEffect(() => {
    chrome.storage.local.get(config.hideStorageKey, (result) => {
      setHidden(result[config.hideStorageKey] || false);
    });
  }, [config.hideStorageKey]);

  const toggleHidden = useCallback(() => {
    setHidden(prev => {
      const newState = !prev;
      chrome.storage.local.set({ [config.hideStorageKey]: newState });
      return newState;
    });
  }, [config.hideStorageKey]);

  const handleClearConfirm = useCallback(async () => {
    await onClearAll();
    setShowClearConfirm(false);
  }, [onClearAll]);

  const uniqueTags = useMemo(() => {
    const tagSet = new Set<string>();
    items.forEach(item => {
      (item.tags || []).forEach(t => tagSet.add(t));
    });
    return Array.from(tagSet).sort(compareTags);
  }, [items]);

  const deletedList = deletedItems || EMPTY_ITEMS;
  const offCount = useMemo(() => items.filter(item => item.active === false).length, [items]);

  useEffect(() => {
    if (activeTagFilter === OFF_FILTER && offCount === 0) setActiveTagFilter(null);
  }, [activeTagFilter, offCount]);

  const handlePurgeConfirm = useCallback(async () => {
    const key = purgeConfirm;
    setPurgeConfirm(null);
    if (key && onPurgeItem) await onPurgeItem(key);
  }, [purgeConfirm, onPurgeItem]);

  const handleEmptyConfirm = useCallback(async () => {
    setShowEmptyConfirm(false);
    if (onEmptyTrash) await onEmptyTrash();
  }, [onEmptyTrash]);

  const handleRestore = useCallback(async (key: string) => {
    if (!onRestoreItem) return;
    setRestoring(key);
    try {
      await onRestoreItem(key);
    } finally {
      setRestoring(null);
    }
  }, [onRestoreItem]);

  const filteredAndSorted = useMemo(() => {
    let filtered = binMode ? deletedList : items;

    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(item =>
        item.primaryText.toLowerCase().includes(query) ||
        (item.secondaryText && item.secondaryText.toLowerCase().includes(query)) ||
        (item.notes && item.notes.toLowerCase().includes(query)) ||
        (item.tags && item.tags.some(t => t.toLowerCase().includes(query)))
      );
    }

    if (!binMode) {
      if (activeTagFilter === UNTAGGED_FILTER) {
        filtered = filtered.filter(item => !item.tags || item.tags.length === 0);
      } else if (activeTagFilter === OFF_FILTER) {
        filtered = filtered.filter(item => item.active === false);
      } else if (activeTagFilter) {
        filtered = filtered.filter(item => item.tags?.includes(activeTagFilter));
      }
    }

    const sorted = [...filtered];
    if (sortOrder === 'newest') {
      sorted.sort((a, b) => b.timestamp - a.timestamp);
    } else {
      sorted.sort((a, b) => a.timestamp - b.timestamp);
    }
    return sorted;
  }, [items, deletedList, binMode, searchQuery, sortOrder, activeTagFilter]);

  const groupedItems = useMemo(() => {
    if (!groupByTag || binMode) return null;

    const groups = new Map<string, ListItem[]>();
    const untagged: ListItem[] = [];

    filteredAndSorted.forEach(item => {
      const tags = item.tags || [];
      if (tags.length === 0) {
        untagged.push(item);
      } else {
        tags.forEach(tag => {
          if (!groups.has(tag)) groups.set(tag, []);
          groups.get(tag)!.push(item);
        });
      }
    });

    const result: Array<{ name: string; items: ListItem[] }> = [];
    Array.from(groups.keys()).sort(compareTags).forEach(tag => {
      result.push({ name: tag, items: groups.get(tag)! });
    });
    if (untagged.length > 0) {
      result.push({ name: 'Untagged', items: untagged });
    }
    return result;
  }, [filteredAndSorted, groupByTag, binMode]);

  const cycleSortOrder = useCallback(() => {
    setSortOrder(current => current === 'newest' ? 'oldest' : 'newest');
  }, []);

  const toggleGroup = useCallback((groupName: string) => {
    setCollapsedGroups(prev => {
      const next = new Set(prev);
      if (next.has(groupName)) {
        next.delete(groupName);
      } else {
        next.add(groupName);
      }
      return next;
    });
  }, []);

  const toggleGroupByTag = useCallback(() => {
    if (!groupByTag) {
      setCollapsedGroups(new Set([...uniqueTags, 'Untagged']));
    }
    setGroupByTag(prev => !prev);
  }, [groupByTag, uniqueTags]);

  const sortLabel = sortOrder === 'newest' ? 'Newest' : 'Oldest';

  const renderRow = (item: ListItem) => {
    if (binMode) {
      return (
        <DeletedRow
          key={item.key}
          item={item}
          formatTime={formatTime}
          restoring={restoring === item.key}
          onRestore={handleRestore}
          onPurge={setPurgeConfirm}
        />
      );
    }
    return renderItemRow(item);
  };

  const renderList = () => {
    if (items.length === 0 && !binMode) {
      return (
        <EmptyState>
          <MdSearch />
          <h3>{config.emptyTitle}</h3>
          <p>{config.emptySubtitle}</p>
        </EmptyState>
      );
    }

    if (binMode && deletedList.length === 0) {
      return (
        <EmptyState>
          <MdDelete />
          <h3>Trash is empty</h3>
          <p>Removed {config.itemsLabel} stay here for 30 days, then they are cleared</p>
        </EmptyState>
      );
    }

    if (filteredAndSorted.length === 0) {
      return (
        <EmptyState>
          <MdSearch />
          <h3>No results found</h3>
          <p>Try adjusting your search or filter</p>
        </EmptyState>
      );
    }

    if (groupByTag && groupedItems) {
      return (
        <AddressList hidden={hidden && !binMode} role="list" aria-label={config.title}>
          {groupedItems.map(group => {
            const collapsed = collapsedGroups.has(group.name);
            return (
              <React.Fragment key={group.name}>
                <GroupHeader type="button" onClick={() => toggleGroup(group.name)} aria-expanded={!collapsed}>
                  {collapsed ? <MdExpandMore size={18} aria-hidden="true" /> : <MdExpandLess size={18} aria-hidden="true" />}
                  <GroupName>{group.name}</GroupName>
                  <GroupCount>({group.items.length})</GroupCount>
                </GroupHeader>
                {!collapsed && group.items.map(renderRow)}
              </React.Fragment>
            );
          })}
        </AddressList>
      );
    }

    return (
      <AddressList hidden={hidden && !binMode} role="list" aria-label={binMode ? 'Trash' : config.title}>
        {filteredAndSorted.map(renderRow)}
      </AddressList>
    );
  };

  return (
    <>
      <Section>
        <SectionHeader>
          {binMode ? (
            <>
              <TrashTitle>
                <IconButton onClick={() => setBinMode(false)} aria-label={`Back to ${config.itemsLabel}`} title="Back">
                  <MdArrowBack size={22} />
                </IconButton>
                <h2>Trash</h2>
              </TrashTitle>
              <HeaderActions>
                {deletedList.length > 0 && onEmptyTrash && (
                  <IconButton className="clear" onClick={() => setShowEmptyConfirm(true)} aria-label="Empty trash" title="Empty trash">
                    <MdDeleteForever size={24} />
                  </IconButton>
                )}
              </HeaderActions>
            </>
          ) : (
            <>
              <h2>{config.title}</h2>
              <HeaderActions>
                {onAddExisting && (
                  <IconButton onClick={onAddExisting} aria-label="Add existing addresses" title="Add existing addresses">
                    <MdPlaylistAdd size={24} />
                  </IconButton>
                )}
                {items.length > 0 && (
                  <IconButton className="clear" onClick={() => setShowClearConfirm(true)} aria-label={`Clear all ${config.itemsLabel}`} title={`Clear all ${config.itemsLabel}`}>
                    <MdDeleteSweep size={24} />
                  </IconButton>
                )}
                {onRestoreItem && (
                  <IconButton className="trash" onClick={() => setBinMode(true)} aria-label={`Trash, ${deletedList.length} deleted`} title="Trash">
                    <MdDelete size={22} />
                    {deletedList.length > 0 && <TrashCount aria-hidden="true">{deletedList.length}</TrashCount>}
                  </IconButton>
                )}
                <IconButton onClick={toggleHidden} aria-label={hidden ? `Show ${config.itemsLabel}` : `Hide ${config.itemsLabel}`} title={hidden ? `Show ${config.itemsLabel}` : `Hide ${config.itemsLabel}`} aria-expanded={!hidden}>
                  {hidden ? <MdVisibility /> : <MdVisibilityOff />}
                </IconButton>
              </HeaderActions>
            </>
          )}
        </SectionHeader>

        {(binMode ? deletedList.length > 0 : items.length > 0) && (
          <>
            <SearchContainer>
              <SearchInputWrapper>
                <SearchIcon><MdSearch size={20} /></SearchIcon>
                <SearchInput
                  type="text"
                  placeholder={config.searchPlaceholder}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label={`Search ${config.itemsLabel}`}
                />
                {searchQuery && (
                  <ClearSearchButton onClick={() => setSearchQuery('')} aria-label="Clear search" title="Clear search">
                    <MdClear size={20} />
                  </ClearSearchButton>
                )}
              </SearchInputWrapper>
              <SortButton onClick={cycleSortOrder} active={sortOrder !== 'newest'} aria-label={`Sort by ${sortLabel}`} title="Change sort order">
                <MdSort />
                {sortLabel}
              </SortButton>
              {uniqueTags.length > 0 && !binMode && (
                <GroupByButton onClick={toggleGroupByTag} active={groupByTag} aria-pressed={groupByTag} aria-label="Group by tag" title="Group by tag">
                  <MdLabel />
                  Group
                </GroupByButton>
              )}
            </SearchContainer>

            {!binMode && (uniqueTags.length > 0 || offCount > 0) && (
              <TagFilterRow>
                <TagFilterChip active={activeTagFilter === null} aria-pressed={activeTagFilter === null} onClick={() => setActiveTagFilter(null)}>
                  All
                </TagFilterChip>
                {uniqueTags.map(tag => (
                  <TagFilterChip key={tag} active={activeTagFilter === tag} aria-pressed={activeTagFilter === tag} onClick={() => setActiveTagFilter(activeTagFilter === tag ? null : tag)}>
                    {tag}
                  </TagFilterChip>
                ))}
                {uniqueTags.length > 0 && (
                  <TagFilterChip active={activeTagFilter === UNTAGGED_FILTER} aria-pressed={activeTagFilter === UNTAGGED_FILTER} onClick={() => setActiveTagFilter(activeTagFilter === UNTAGGED_FILTER ? null : UNTAGGED_FILTER)}>
                    Untagged
                  </TagFilterChip>
                )}
                {offCount > 0 && (
                  <TagFilterChip active={activeTagFilter === OFF_FILTER} aria-pressed={activeTagFilter === OFF_FILTER} onClick={() => setActiveTagFilter(activeTagFilter === OFF_FILTER ? null : OFF_FILTER)}>
                    Off ({offCount})
                  </TagFilterChip>
                )}
              </TagFilterRow>
            )}

            {(searchQuery || (activeTagFilter && !binMode)) && (
              <SearchInfo>
                <span>
                  Showing <ResultCount>{filteredAndSorted.length}</ResultCount> of {binMode ? deletedList.length : items.length} {binMode ? 'deleted' : config.itemsLabel}
                </span>
              </SearchInfo>
            )}
          </>
        )}

        {renderList()}
      </Section>

      {dialogs}

      <ConfirmDialog
        isOpen={purgeConfirm !== null}
        title="Delete forever"
        message={purgeConfirm ? `${purgeConfirm} will be removed from Qwacky for good. This cannot be undone.` : ''}
        confirmLabel="Delete forever"
        cancelLabel="Cancel"
        onConfirm={handlePurgeConfirm}
        onCancel={() => setPurgeConfirm(null)}
      />

      <ConfirmDialog
        isOpen={showEmptyConfirm}
        title="Empty trash"
        message={`All ${deletedList.length} deleted ${config.itemsLabel} will be removed from Qwacky for good. This cannot be undone.`}
        confirmLabel="Empty trash"
        cancelLabel="Cancel"
        onConfirm={handleEmptyConfirm}
        onCancel={() => setShowEmptyConfirm(false)}
      />

      <ConfirmDialog
        isOpen={showClearConfirm}
        title={config.clearTitle}
        message={config.clearMessage}
        confirmLabel="Clear all"
        cancelLabel="Cancel"
        onConfirm={handleClearConfirm}
        onCancel={() => setShowClearConfirm(false)}
      />
    </>
  );
};
