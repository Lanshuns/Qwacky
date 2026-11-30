import { useState, useEffect, useCallback, useMemo } from "react";
import { MdInfo, MdOpenInNew, MdKeyboardArrowDown, MdClose, MdCheck } from "react-icons/md";
import { useApp } from "../context/AppContext";
import { DuckService } from "../services/DuckService";
import { StorageService } from "../services/StorageService";
import { liveRecords, pruneTombstones, trashRecords } from "../services/SyncService";
import { ReverseAlias, TimeFormat, Address, ListItem, ListConfig } from "../types";
import { useNotification } from "../components/Notification";

import { ItemListSection } from "../components/AddressListSection";
import { LatestAddress } from "../components/LatestAddress";
import { DashboardTabs, DashboardTab, tabId, tabPanelId } from "../components/DashboardTabs";
import { HomeStats } from "../components/HomeStats";
import { InfoHint } from "../components/InfoHint";
import { useDialog } from "../hooks/useDialog";
import { compareTags } from "../utils/tags";
import { DialogOverlay } from "../styles/ui.styles";
import {
  DashboardContainer,
  GenerateButton,
  HistoryNotice,
  ReverseAliasSection,
  ReverseAliasSteps,
  ReverseAliasInputRow,
  ReverseAliasInput,
  ReverseAliasConvertButton,
  InstructionsToggle,
  LearnMoreLink,
  SenderSelector,
  PickerContainer,
  PickerHeader,
  PickerSearchInput,
  PickerList,
  PickerItem,
  PickerItemText,
  PickerItemLabel,
  AddExistingPanel,
  AddExistingTitle,
  AddExistingTextarea,
  AddExistingActions,
  AddExistingResult,
  GhostButton,
} from "../styles/pages.styles";

const GENERATE_LIST_CONFIG: ListConfig = {
  title: "Address history",
  itemsLabel: "addresses",
  emptyTitle: "No addresses yet",
  emptySubtitle: "Generate your first address from the Home tab",
  searchPlaceholder: "Search addresses or notes...",
  deleteTitle: "Remove from Qwacky",
  deleteLabel: "Remove from list",
  getDeleteMessage: (key) => `Move ${key}@duck.com to the trash?\n\nYou can restore it for 30 days. The address keeps working and forwarding; to stop emails to it, turn it off instead.`,
  clearTitle: "Clear all addresses",
  clearMessage: "Move all addresses to the trash?\n\nYou can restore them for 30 days. The addresses keep working and forwarding.",
  hideStorageKey: "hide_generated_addresses",
};

const SEND_LIST_CONFIG: ListConfig = {
  title: "Send history",
  itemsLabel: "send addresses",
  emptyTitle: "No history yet",
  emptySubtitle: "Convert a recipient email above to get started",
  searchPlaceholder: "Search emails or notes...",
  deleteTitle: "Delete send address",
  getDeleteMessage: (key) => `Move the send address for ${key} to the trash?\n\nYou can restore it for 30 days.`,
  clearTitle: "Clear all history",
  clearMessage: "Move all send history to the trash?\n\nYou can restore it for 30 days.",
  hideStorageKey: "hide_reverse_aliases",
};

export const Dashboard = () => {
  const { userData, currentAccount } = useApp();
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [loading, setLoading] = useState(false);
  const [autoEditAlias, setAutoEditAlias] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DashboardTab>('home');
  const [recipientEmail, setRecipientEmail] = useState("");
  const [showAddExisting, setShowAddExisting] = useState(false);
  const [existingText, setExistingText] = useState("");
  const [existingResult, setExistingResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [addingExisting, setAddingExisting] = useState(false);
  const [reverseAliases, setReverseAliases] = useState<ReverseAlias[]>([]);
  const [deletedAddresses, setDeletedAddresses] = useState<Address[]>([]);
  const [deletedAliases, setDeletedAliases] = useState<ReverseAlias[]>([]);
  const [showInstructions, setShowInstructions] = useState(false);
  const [selectedSender, setSelectedSender] = useState<string | null>(null);
  const [showAliasPicker, setShowAliasPicker] = useState(false);
  const [pickerSearch, setPickerSearch] = useState("");
  const [neverSaveAddresses, setNeverSaveAddresses] = useState(false);
  const [showLatest, setShowLatest] = useState(true);
  const duckService = useMemo(() => new DuckService(), []);
  const storageService = useMemo(() => new StorageService(), []);
  const [timeFormat, setTimeFormat] = useState<TimeFormat>('12h');
  const { showNotification, notifications } = useNotification();

  const closeAliasPicker = useCallback(() => {
    setShowAliasPicker(false);
    setPickerSearch('');
  }, []);
  const { containerRef: pickerRef, titleId: pickerTitleId } = useDialog({ isOpen: showAliasPicker, onClose: closeAliasPicker });

  useEffect(() => {
    chrome.storage.local.get('dashboardActiveTab', (result) => {
      if (chrome.runtime.lastError) return;
      const saved = result.dashboardActiveTab === 'generate' ? 'home' : result.dashboardActiveTab;
      if (saved === 'home' || saved === 'addresses' || saved === 'send') {
        setActiveTab(saved);
      }
    });
  }, []);

  useEffect(() => {
    chrome.storage.local.set({ dashboardActiveTab: activeTab });
  }, [activeTab]);

  useEffect(() => {
    storageService.getTimeFormat().then(setTimeFormat);
    storageService.getNeverSaveAddresses().then(setNeverSaveAddresses);
    storageService.getShowLatest().then(setShowLatest);
  }, [storageService]);

  useEffect(() => {
    const handleStorageChange = (changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => {
      if (areaName !== 'local') return;
      if (changes.never_save_addresses) setNeverSaveAddresses(!!changes.never_save_addresses.newValue);
      if (changes.show_latest) setShowLatest(changes.show_latest.newValue !== false);
      if (changes.time_format) setTimeFormat(changes.time_format.newValue === '24h' ? '24h' : '12h');
    };
    chrome.storage.onChanged.addListener(handleStorageChange);
    return () => chrome.storage.onChanged.removeListener(handleStorageChange);
  }, []);

  useEffect(() => {
    if (!userData) {
      setAddresses([]);
      setReverseAliases([]);
      setDeletedAddresses([]);
      setDeletedAliases([]);
      return;
    }

    let cancelled = false;

    const loadData = async () => {
      try {
        const [loadedAddresses, loadedAliases, loadedDeletedAddresses, loadedDeletedAliases] = await Promise.all([
          duckService.getAddresses(),
          duckService.getReverseAliases(),
          duckService.getDeletedAddresses(),
          duckService.getDeletedReverseAliases()
        ]);
        if (cancelled) return;
        setAddresses(loadedAddresses);
        setReverseAliases(loadedAliases);
        setDeletedAddresses(loadedDeletedAddresses);
        setDeletedAliases(loadedDeletedAliases);
      } catch (error) {
        if (cancelled) return;
        console.error('Error loading data:', error);
        showNotification("Failed to load data");
        setAddresses([]);
        setReverseAliases([]);
      }
    };

    loadData();

    const addressesKey = currentAccount ? `addresses_${currentAccount}` : null;
    const aliasesKey = currentAccount ? `reverse_aliases_${currentAccount}` : null;

    const handleStorageChange = (changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => {
      if (areaName !== 'local' || cancelled) return;
      if (addressesKey && changes[addressesKey]) {
        const next = changes[addressesKey].newValue;
        setAddresses(Array.isArray(next) ? liveRecords(next) : []);
        setDeletedAddresses(Array.isArray(next) ? trashRecords(pruneTombstones(next as Address[])) : []);
      }
      if (aliasesKey && changes[aliasesKey]) {
        const next = changes[aliasesKey].newValue;
        setReverseAliases(Array.isArray(next) ? liveRecords(next) : []);
        setDeletedAliases(Array.isArray(next) ? trashRecords(pruneTombstones(next as ReverseAlias[])) : []);
      }
    };

    chrome.storage.onChanged.addListener(handleStorageChange);

    return () => {
      cancelled = true;
      chrome.storage.onChanged.removeListener(handleStorageChange);
    };
  }, [userData, currentAccount, duckService, showNotification]);

  const copyToClipboard = useCallback(async (text: string, event?: MouseEvent) => {
    try {
      await navigator.clipboard.writeText(text);
      showNotification("Copied!", event);
    } catch {
      showNotification("Failed to copy", event);
    }
  }, [showNotification]);

  const formatTime = useCallback((timestamp: number) => {
    const date = new Date(timestamp);
    return date.toLocaleString("en-US", {
      hour: "numeric",
      minute: "numeric",
      hour12: timeFormat === '12h',
      month: "short",
      day: "numeric",
    });
  }, [timeFormat]);

  const generateNewAddress = async () => {
    setLoading(true);
    try {
      const response = await duckService.generateAddress(undefined, 'popup');

      if (response.status === "success" && response.address) {
        if (!neverSaveAddresses) {
          const newAddress = {
            value: response.address,
            timestamp: Date.now(),
            notes: ''
          };
          setAddresses(prev => (prev.some(addr => addr.value === newAddress.value) ? prev : [newAddress, ...prev]));
        }
        copyToClipboard(response.address + "@duck.com");
      } else {
        showNotification(response.message || "Failed to generate address");
      }
    } catch (error) {
      console.error("Error generating address:", error);
      showNotification("Failed to generate address");
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateAddressNotes = useCallback(async (key: string, notes: string) => {
    const success = await duckService.updateAddressNotes(key, notes);
    if (success) {
      setAddresses(prev => prev.map(addr =>
        addr.value === key ? { ...addr, notes } : addr
      ));
    }
  }, [duckService]);

  const handleDeleteAddress = useCallback(async (key: string) => {
    const success = await duckService.deleteAddress(key);
    if (success) {
      setAddresses(prev => prev.filter(addr => addr.value !== key));
    } else {
      showNotification("Failed to remove address");
    }
  }, [duckService, showNotification]);

  const handleRestoreAddress = useCallback(async (key: string) => {
    const success = await duckService.restoreAddress(key);
    if (!success) showNotification("Failed to restore address");
  }, [duckService, showNotification]);

  const handleRestoreReverseAlias = useCallback(async (key: string) => {
    const success = await duckService.restoreReverseAlias(key);
    if (!success) showNotification("Failed to restore send address");
  }, [duckService, showNotification]);

  const handlePurgeAddress = useCallback(async (key: string) => {
    const success = await duckService.purgeAddresses(key);
    if (!success) showNotification("Failed to delete address");
  }, [duckService, showNotification]);

  const handleEmptyAddressTrash = useCallback(async () => {
    const success = await duckService.purgeAddresses(null);
    if (!success) showNotification("Failed to empty the trash");
  }, [duckService, showNotification]);

  const handlePurgeReverseAlias = useCallback(async (key: string) => {
    const success = await duckService.purgeReverseAliases(key);
    if (!success) showNotification("Failed to delete send address");
  }, [duckService, showNotification]);

  const handleEmptyAliasTrash = useCallback(async () => {
    const success = await duckService.purgeReverseAliases(null);
    if (!success) showNotification("Failed to empty the trash");
  }, [duckService, showNotification]);

  const handleUpdateAddressTags = useCallback(async (key: string, tags: string[]) => {
    const success = await duckService.updateAddressTags(key, tags);
    if (success) {
      setAddresses(prev => prev.map(addr =>
        addr.value === key ? { ...addr, tags } : addr
      ));
    }
  }, [duckService]);

  const handleAddExisting = async () => {
    setAddingExisting(true);
    const result = await duckService.importAddressList(existingText);
    setAddingExisting(false);
    const added = result.success && result.count > 0;
    if (added) {
      setAddresses(await duckService.getAddresses());
      setExistingText("");
    }
    const notes = [
      result.duplicates > 0 ? `${result.duplicates} duplicate${result.duplicates === 1 ? "" : "s"} skipped` : "",
      result.invalid > 0 ? `${result.invalid} not a @duck.com address` : "",
    ].filter(Boolean).join(", ");
    const headline = added
      ? `Added ${result.count} address${result.count === 1 ? "" : "es"}.`
      : result.duplicates > 0 && result.invalid === 0
        ? "Already in your list."
        : result.error || "Nothing to add.";
    setExistingResult({ ok: added, text: notes && added ? `${headline} ${notes[0].toUpperCase()}${notes.slice(1)}.` : headline });
  };

  const closeAddExisting = useCallback(() => {
    setShowAddExisting(false);
    setExistingText("");
    setExistingResult(null);
  }, []);

  const toggleAddExisting = useCallback(() => {
    setShowAddExisting(prev => {
      if (prev) {
        setExistingText("");
        setExistingResult(null);
      }
      return !prev;
    });
  }, []);

  const handleSetAddressActive = useCallback(async (key: string, active: boolean) => {
    const response = await duckService.setAddressStatus(key, active);
    if (response.status === 'success') {
      setAddresses(prev => prev.map(addr =>
        addr.value === key ? { ...addr, active: response.active } : addr
      ));
      showNotification(response.active ? "Address turned on" : "Address turned off");
    } else {
      showNotification(response.message);
    }
  }, [duckService, showNotification]);

  const handleClearAllAddresses = useCallback(async () => {
    const success = await duckService.clearAllAddresses();
    if (success) {
      setAddresses([]);
    }
  }, [duckService]);

  const effectiveSender = useMemo(() => {
    if (selectedSender && addresses.some(a => a.value === selectedSender)) {
      return selectedSender;
    }
    return null;
  }, [selectedSender, addresses]);

  const filteredPickerAddresses = useMemo(() => {
    if (!pickerSearch.trim()) return addresses;
    const q = pickerSearch.toLowerCase();
    return addresses.filter(a =>
      a.value.toLowerCase().includes(q) ||
      (a.notes && a.notes.toLowerCase().includes(q))
    );
  }, [addresses, pickerSearch]);

  const handleConvertReverseAlias = async (event?: React.MouseEvent | React.KeyboardEvent) => {
    const email = recipientEmail.trim();
    if (!email || !email.includes("@") || !email.includes(".")) return;
    if (!userData) return;
    const senderLocal = effectiveSender || userData.user.username;
    const alias = email.replace("@", "_at_") + "_" + senderLocal + "@duck.com";

    await duckService.saveReverseAlias(email, alias);

    if (!neverSaveAddresses) {
      setReverseAliases(prev => {
        const existingIndex = prev.findIndex(a => a.recipientEmail === email);
        if (existingIndex !== -1) {
          const item = { ...prev[existingIndex], alias, timestamp: Date.now() };
          return [item, ...prev.filter((_, i) => i !== existingIndex)];
        }
        return [{
          recipientEmail: email,
          alias,
          timestamp: Date.now(),
          notes: '',
          username: senderLocal
        }, ...prev];
      });
    }

    try { await navigator.clipboard.writeText(alias); } catch {}
    const nativeEvent = event && 'clientX' in event.nativeEvent ? event.nativeEvent as MouseEvent : undefined;
    showNotification("Copied!", nativeEvent);
    setRecipientEmail("");
    if (!neverSaveAddresses) setAutoEditAlias(email);
  };

  const handleUpdateReverseAliasNotes = useCallback(async (key: string, notes: string) => {
    const success = await duckService.updateReverseAliasNotes(key, notes);
    if (success) {
      setReverseAliases(prev => prev.map(a =>
        a.recipientEmail === key ? { ...a, notes } : a
      ));
    }
  }, [duckService]);

  const handleDeleteReverseAlias = useCallback(async (key: string) => {
    const success = await duckService.deleteReverseAlias(key);
    if (success) {
      setReverseAliases(prev => prev.filter(a => a.recipientEmail !== key));
    } else {
      showNotification("Failed to delete send address");
    }
  }, [duckService, showNotification]);

  const handleUpdateReverseAliasTags = useCallback(async (key: string, tags: string[]) => {
    const success = await duckService.updateReverseAliasTags(key, tags);
    if (success) {
      setReverseAliases(prev => prev.map(a =>
        a.recipientEmail === key ? { ...a, tags } : a
      ));
    }
  }, [duckService]);

  const handleClearAllReverseAliases = useCallback(async () => {
    const success = await duckService.clearAllReverseAliases();
    if (success) {
      setReverseAliases([]);
    }
  }, [duckService]);

  const handleAutoEditComplete = useCallback(() => setAutoEditAlias(null), []);

  const allTags = useMemo(() => {
    const tagSet = new Set<string>();
    addresses.forEach(addr => (addr.tags || []).forEach(t => tagSet.add(t)));
    reverseAliases.forEach(a => (a.tags || []).forEach(t => tagSet.add(t)));
    return Array.from(tagSet).sort(compareTags);
  }, [addresses, reverseAliases]);

  const addressItems: ListItem[] = useMemo(() =>
    addresses.map(addr => ({
      key: addr.value,
      primaryText: addr.value + "@duck.com",
      copyText: addr.value + "@duck.com",
      copyLabel: `Copy ${addr.value}@duck.com`,
      timestamp: addr.timestamp,
      notes: addr.notes,
      tags: addr.tags || [],
      active: addr.active,
      main: addr.value === currentAccount,
    })),
    [addresses, currentAccount]
  );

  const latestItem = useMemo(() => {
    const newest = (list: Address[]) =>
      list.reduce<Address | null>((best, addr) => (!best || addr.timestamp > best.timestamp ? addr : best), null);
    const latest = newest(addresses.filter(addr => addr.source !== 'import')) || newest(addresses);
    return addressItems.find(item => item.key === latest?.value) || null;
  }, [addresses, addressItems]);

  const deletedAddressItems: ListItem[] = useMemo(() =>
    deletedAddresses.map(addr => ({
      key: addr.value,
      primaryText: addr.value + "@duck.com",
      copyText: addr.value + "@duck.com",
      copyLabel: `Copy ${addr.value}@duck.com`,
      timestamp: addr.timestamp,
      notes: addr.notes,
      tags: addr.tags || [],
      active: addr.active,
      deletedAt: addr.lastModified || addr.timestamp,
    })),
    [deletedAddresses]
  );

  const deletedAliasItems: ListItem[] = useMemo(() =>
    deletedAliases.map(a => ({
      key: a.recipientEmail,
      primaryText: a.recipientEmail,
      secondaryText: a.alias,
      copyText: a.alias,
      copyLabel: `Copy send address for ${a.recipientEmail}`,
      timestamp: a.timestamp,
      notes: a.notes,
      tags: a.tags || [],
      deletedAt: a.lastModified || a.timestamp,
    })),
    [deletedAliases]
  );

  const reverseAliasItems: ListItem[] = useMemo(() =>
    reverseAliases.map(a => ({
      key: a.recipientEmail,
      primaryText: a.recipientEmail,
      secondaryText: a.alias,
      copyText: a.alias,
      copyLabel: `Copy send address for ${a.recipientEmail}`,
      timestamp: a.timestamp,
      notes: a.notes,
      tags: a.tags || [],
    })),
    [reverseAliases]
  );

  if (!userData) return null;

  return (
    <DashboardContainer>
      <DashboardTabs activeTab={activeTab} onTabChange={setActiveTab} />

      {activeTab === 'home' && (
        <div role="tabpanel" id={tabPanelId('home')} aria-labelledby={tabId('home')}>
          <GenerateButton onClick={generateNewAddress} disabled={loading}>
            {loading ? "Generating..." : "Generate new address"}
          </GenerateButton>
          {neverSaveAddresses && (
            <HistoryNotice>
              <MdInfo size={14} />
              New addresses are copied but not saved
            </HistoryNotice>
          )}
          {showLatest && (
            <LatestAddress
              item={latestItem}
              config={GENERATE_LIST_CONFIG}
              copyToClipboard={copyToClipboard}
              formatTime={formatTime}
              onUpdateNotes={handleUpdateAddressNotes}
              onDeleteItem={handleDeleteAddress}
              onUpdateTags={handleUpdateAddressTags}
              allTags={allTags}
              onSetActive={handleSetAddressActive}
            />
          )}
          <HomeStats
            addresses={addresses}
            aliases={reverseAliases}
            accountTotal={userData.stats?.addresses_generated}
          />
        </div>
      )}

      {activeTab === 'addresses' && (
        <div role="tabpanel" id={tabPanelId('addresses')} aria-labelledby={tabId('addresses')}>
          {showAddExisting && (
            <AddExistingPanel>
              <AddExistingTitle>
                Add existing addresses
                <InfoHint label="About adding existing addresses">
                  <p>Paste one address or many, one per line or separated by commas or spaces.</p>
                  <p>To add a note and tags too, write one per line as <code>address | note | tag1, tag2</code>. The note and tags are optional.</p>
                  <p>Duplicates and anything that isn't a @duck.com address are skipped.</p>
                </InfoHint>
              </AddExistingTitle>
              <AddExistingTextarea
                value={existingText}
                onChange={(e) => { setExistingText(e.target.value); setExistingResult(null); }}
                placeholder={"old-address-12@duck.com\nanother-one-34@duck.com | Amazon | shop"}
                aria-label="Addresses to add"
                spellCheck={false}
                autoFocus
              />
              {existingResult && <AddExistingResult $ok={existingResult.ok}>{existingResult.text}</AddExistingResult>}
              <AddExistingActions>
                <GhostButton onClick={closeAddExisting}>Close</GhostButton>
                <ReverseAliasConvertButton onClick={handleAddExisting} disabled={!existingText.trim() || addingExisting}>
                  {addingExisting ? "Adding..." : "Add"}
                </ReverseAliasConvertButton>
              </AddExistingActions>
            </AddExistingPanel>
          )}
          <ItemListSection
            items={addressItems}
            config={GENERATE_LIST_CONFIG}
            copyToClipboard={copyToClipboard}
            formatTime={formatTime}
            onUpdateNotes={handleUpdateAddressNotes}
            onDeleteItem={handleDeleteAddress}
            onClearAll={handleClearAllAddresses}
            onUpdateTags={handleUpdateAddressTags}
            allTags={allTags}
            onSetActive={handleSetAddressActive}
            onAddExisting={toggleAddExisting}
            deletedItems={deletedAddressItems}
            onRestoreItem={handleRestoreAddress}
            onPurgeItem={handlePurgeAddress}
            onEmptyTrash={handleEmptyAddressTrash}
          />
        </div>
      )}

      {activeTab === 'send' && (
        <div role="tabpanel" id={tabPanelId('send')} aria-labelledby={tabId('send')}>
          <ReverseAliasSection>
            <InstructionsToggle onClick={() => setShowInstructions(prev => !prev)}>
              <MdInfo size={14} />
              {showInstructions ? 'Hide' : 'How to use'}
            </InstructionsToggle>

            {showInstructions && (
              <>
                <ReverseAliasSteps>
                  <li>Enter recipient's email & click <strong>Convert</strong></li>
                  <li>Paste the result as <strong>To</strong> in your email client</li>
                  <li>Send from the email linked to your DDG account</li>
                </ReverseAliasSteps>
                <LearnMoreLink
                  href="https://duckduckgo.com/duckduckgo-help-pages/email-protection/duck-addresses/how-do-i-compose-a-new-email"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Learn more <MdOpenInNew size={12} />
                </LearnMoreLink>
              </>
            )}

            {addresses.length > 0 && (
              <SenderSelector onClick={() => { setShowAliasPicker(true); setPickerSearch(''); }} aria-haspopup="dialog" aria-expanded={showAliasPicker}>
                <span>From:</span>
                <span>{(effectiveSender || userData?.user.username) + '@duck.com'}</span>
                <MdKeyboardArrowDown size={18} />
              </SenderSelector>
            )}

            <ReverseAliasInputRow>
              <ReverseAliasInput
                type="email"
                placeholder="someone@email.com"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleConvertReverseAlias(e);
                }}
              />
              <ReverseAliasConvertButton
                onClick={handleConvertReverseAlias}
                disabled={!recipientEmail.trim().includes("@")}
              >
                Convert
              </ReverseAliasConvertButton>
            </ReverseAliasInputRow>
          </ReverseAliasSection>

          {neverSaveAddresses && (
            <HistoryNotice>
              <MdInfo size={14} />
              Send addresses are copied but not saved
            </HistoryNotice>
          )}

          {showAliasPicker && (
            <DialogOverlay onClick={(e) => { if (e.target === e.currentTarget) closeAliasPicker(); }}>
              <PickerContainer ref={pickerRef} role="dialog" aria-modal="true" aria-labelledby={pickerTitleId} tabIndex={-1}>
                <PickerHeader>
                  <h3 id={pickerTitleId}>Send from</h3>
                  <button type="button" aria-label="Close picker" title="Close" onClick={closeAliasPicker}>
                    <MdClose size={20} aria-hidden="true" />
                  </button>
                </PickerHeader>
                <PickerSearchInput
                  placeholder="Search addresses..."
                  aria-label="Search addresses"
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  data-autofocus
                />
                <PickerList>
                  <PickerItem
                    type="button"
                    active={!effectiveSender}
                    aria-pressed={!effectiveSender}
                    onClick={() => { setSelectedSender(null); closeAliasPicker(); }}
                  >
                    <PickerItemText>
                      {userData?.user.username}@duck.com
                      {!effectiveSender && <MdCheck size={14} style={{ marginLeft: 6, verticalAlign: 'middle' }} />}
                    </PickerItemText>
                    <PickerItemLabel>Personal address</PickerItemLabel>
                  </PickerItem>
                  {filteredPickerAddresses.map(addr => (
                    <PickerItem
                      key={addr.value}
                      type="button"
                      active={effectiveSender === addr.value}
                      aria-pressed={effectiveSender === addr.value}
                      onClick={() => { setSelectedSender(addr.value); closeAliasPicker(); }}
                    >
                      <PickerItemText>
                        {addr.value}@duck.com
                        {effectiveSender === addr.value && <MdCheck size={14} style={{ marginLeft: 6, verticalAlign: 'middle' }} />}
                      </PickerItemText>
                      {addr.notes && <PickerItemLabel>{addr.notes}</PickerItemLabel>}
                    </PickerItem>
                  ))}
                </PickerList>
              </PickerContainer>
            </DialogOverlay>
          )}
          <ItemListSection
            items={reverseAliasItems}
            config={SEND_LIST_CONFIG}
            copyToClipboard={copyToClipboard}
            formatTime={formatTime}
            onUpdateNotes={handleUpdateReverseAliasNotes}
            onDeleteItem={handleDeleteReverseAlias}
            onClearAll={handleClearAllReverseAliases}
            autoEditKey={autoEditAlias}
            onAutoEditComplete={handleAutoEditComplete}
            onUpdateTags={handleUpdateReverseAliasTags}
            allTags={allTags}
            deletedItems={deletedAliasItems}
            onRestoreItem={handleRestoreReverseAlias}
            onPurgeItem={handlePurgeReverseAlias}
            onEmptyTrash={handleEmptyAliasTrash}
          />
        </div>
      )}

      {notifications}
    </DashboardContainer>
  );
};
