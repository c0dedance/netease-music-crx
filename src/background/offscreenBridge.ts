import OFFSCREEN_DOCUMENT_PATH from "url:~src/offscreen.html";

export async function ensureOffscreenDocument() {
  const existingContexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
  });
  if (existingContexts.length > 0) return;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_DOCUMENT_PATH as string,
    reasons: [chrome.offscreen.Reason.AUDIO_PLAYBACK],
    justification: "播放音乐",
  });
}

export function sendAudioMessage(
  msg: Record<string, unknown>
): Promise<{ ok?: boolean; error?: string } | undefined> {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (res) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      resolve(res as { ok?: boolean; error?: string });
    });
  });
}
