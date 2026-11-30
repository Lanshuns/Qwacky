import { ListItem, ListConfig } from '../types';
import { useItemRows } from '../hooks/useItemRows';
import { Card, CardLabel, EmptyHint, LatestItem } from '../styles/HomeStats.styles';

interface LatestAddressProps {
  item: ListItem | null;
  config: ListConfig;
  copyToClipboard: (text: string, event?: MouseEvent) => void;
  formatTime: (timestamp: number) => string;
  onUpdateNotes: (key: string, notes: string) => Promise<void>;
  onDeleteItem: (key: string) => Promise<void>;
  onUpdateTags: (key: string, tags: string[]) => Promise<void>;
  allTags: string[];
  onSetActive: (key: string, active: boolean) => Promise<void>;
}

export const LatestAddress = ({ item, ...actions }: LatestAddressProps) => {
  const { renderRow, dialogs } = useItemRows({ items: item ? [item] : [], ...actions });

  return (
    <Card aria-label="Latest address">
      <CardLabel>Latest</CardLabel>
      {item ? (
        <LatestItem role="list">{renderRow(item)}</LatestItem>
      ) : (
        <EmptyHint>Your first address will show up here.</EmptyHint>
      )}
      {dialogs}
    </Card>
  );
};
