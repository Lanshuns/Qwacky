const isContextValid = () => {
  try { return !!chrome.runtime?.id; } catch { return false; }
};

interface DeviceUserData {
  userName: string;
  token: string;
  cohort: string;
  nextAlias?: string;
}

const ANNOUNCE_DELAYS_MS = [0, 300, 1000];

const postDeviceSignedIn = (userData: DeviceUserData) => {
  window.postMessage({
    deviceSignedIn: {
      value: true,
      userData,
      capabilities: { removeUserData: true }
    }
  }, window.location.origin);
};

const latestAlias = (userName: string, cb: (alias: string | undefined) => void) => {
  const key = `addresses_${userName}`;
  chrome.storage.local.get(key, (result) => {
    if (chrome.runtime.lastError) { cb(undefined); return; }
    const value = result[key]?.find((a: { deleted?: boolean }) => !a.deleted)?.value;
    cb(typeof value === 'string' && value ? value : undefined);
  });
};

const signDeviceIn = (userData: DeviceUserData, delays: number[]) => {
  latestAlias(userData.userName, (nextAlias) => {
    const payload: DeviceUserData = nextAlias ? { ...userData, nextAlias } : userData;
    delays.forEach(delay => {
      setTimeout(() => postDeviceSignedIn(payload), delay);
    });
  });
};

const announceStoredCredentials = () => {
  if (!isContextValid()) return;

  chrome.storage.local.get('user_data', (result) => {
    if (chrome.runtime.lastError) return;

    const userData = result.user_data;
    if (!userData?.user?.access_token || !userData?.user?.username) return;

    signDeviceIn({
      userName: userData.user.username,
      token: userData.user.access_token,
      cohort: userData.user.cohort || ''
    }, ANNOUNCE_DELAYS_MS);
  });
};

chrome.runtime.onMessage.addListener((message) => {
  if (message.action !== 'ddg-auth') return;
  announceStoredCredentials();
});

window.addEventListener('message', (event) => {
  if (event.origin !== window.location.origin) return;

  const addUserData = event.data?.addUserData;
  if (addUserData) {
    if (!addUserData.userName || !addUserData.token) return;

    signDeviceIn({
      userName: addUserData.userName,
      token: addUserData.token,
      cohort: addUserData.cohort || ''
    }, [0]);
    return;
  }

  if (event.data?.type !== 'qwacky-auth-token') return;
  if (!isContextValid()) return;

  const { token, username } = event.data;
  if (!token) return;

  chrome.storage.local.get('awaiting_signup_auto_login', (result) => {
    if (chrome.runtime.lastError || !result.awaiting_signup_auto_login) return;
    chrome.storage.local.remove('awaiting_signup_auto_login');
    chrome.runtime.sendMessage({
      action: 'auto-login',
      token,
      username
    });
  });
});

announceStoredCredentials();

export {};
