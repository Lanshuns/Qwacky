import React from 'react';
import { MdHome, MdFormatListBulleted, MdSend } from 'react-icons/md';
import { TabsContainer, Tab } from '../styles/DashboardTabs.styles';

export type DashboardTab = 'home' | 'addresses' | 'send';

interface DashboardTabsProps {
  activeTab: DashboardTab;
  onTabChange: (tab: DashboardTab) => void;
}

const TABS: Array<{ id: DashboardTab; label: string; icon: React.ReactNode }> = [
  { id: 'home', label: 'Home', icon: <MdHome aria-hidden="true" /> },
  { id: 'addresses', label: 'Addresses', icon: <MdFormatListBulleted aria-hidden="true" /> },
  { id: 'send', label: 'Send', icon: <MdSend aria-hidden="true" /> }
];

export const tabId = (tab: DashboardTab) => `dashboard-tab-${tab}`;
export const tabPanelId = (tab: DashboardTab) => `dashboard-tabpanel-${tab}`;

export const DashboardTabs: React.FC<DashboardTabsProps> = ({ activeTab, onTabChange }) => {
  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next: number | null = null;
    if (event.key === 'ArrowRight') next = (index + 1) % TABS.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = TABS.length - 1;
    if (next === null) return;
    event.preventDefault();
    const target = TABS[next].id;
    onTabChange(target);
    const container = event.currentTarget.parentElement;
    container?.querySelector<HTMLElement>(`#${tabId(target)}`)?.focus();
  };

  return (
    <TabsContainer role="tablist" aria-label="Dashboard sections">
      {TABS.map((tab, index) => {
        const selected = activeTab === tab.id;
        return (
          <Tab
            key={tab.id}
            id={tabId(tab.id)}
            type="button"
            active={selected}
            onClick={() => onTabChange(tab.id)}
            onKeyDown={(e) => handleKeyDown(e, index)}
            aria-selected={selected}
            aria-controls={tabPanelId(tab.id)}
            tabIndex={selected ? 0 : -1}
            role="tab"
          >
            {tab.icon} {tab.label}
          </Tab>
        );
      })}
    </TabsContainer>
  );
};
