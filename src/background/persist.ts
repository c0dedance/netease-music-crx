export function sendToPopup(data: Record<string, unknown>) {
  chrome.runtime.sendMessage(data);
}

export function saveData(data: Record<string, unknown>) {
  return new Promise<void>((resolve) => {
    chrome.storage.local.set(data, resolve);
  });
}

export function loadData(): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    chrome.storage.local.get(resolve);
  });
}
