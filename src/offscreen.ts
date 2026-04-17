import { Buffer } from "buffer";

type AudioMessage =
  | { topic: "audio"; action: "play"; src: string; autoplay?: boolean }
  | { topic: "audio"; action: "pause" }
  | { topic: "audio"; action: "resume" }
  | { topic: "audio"; action: "setVolume"; volume: number }
  | { topic: "audio"; action: "seek"; currentTime: number };

const audio = new Audio();

function postAudioState(partial: Record<string, unknown>) {
  chrome.runtime.sendMessage({
    topic: "audioState",
    audioState: partial,
  });
}

audio.onprogress = () => {
  if (audio.buffered.length) {
    const loadPercentage =
      (audio.buffered.end(audio.buffered.length - 1) / audio.duration) * 100;
    postAudioState({ loadPercentage });
  }
};

audio.onplay = () => {
  chrome.runtime.sendMessage({ topic: "offscreenAudioPlaying", playing: true });
};

audio.onpause = () => {
  chrome.runtime.sendMessage({
    topic: "offscreenAudioPlaying",
    playing: false,
  });
};

audio.oncanplay = () => {
  postAudioState({ duration: audio.duration });
};

audio.onabort = () => {
  postAudioState({ duration: 0, currentTime: 0, loadPercentage: 0 });
};

audio.onended = () => {
  postAudioState({ duration: 0, currentTime: 0, loadPercentage: 0 });
  chrome.runtime.sendMessage({ topic: "audioEnded" });
};

audio.ontimeupdate = () => {
  postAudioState({ currentTime: audio.currentTime });
};

chrome.runtime.onMessage.addListener((msg: AudioMessage, _s, sendResponse) => {
  if (msg?.topic !== "audio") return;

  (async () => {
    try {
      switch (msg.action) {
        case "play": {
          audio.src = msg.src;
          audio.autoplay = !!msg.autoplay;
          await new Promise<void>((resolve, reject) => {
            const onErr = () => reject(audio.error || new Error("audio error"));
            const onMeta = () => {
              audio.removeEventListener("error", onErr);
              audio.removeEventListener("loadedmetadata", onMeta);
              resolve();
            };
            audio.addEventListener("error", onErr, { once: true });
            audio.addEventListener("loadedmetadata", onMeta, { once: true });
          });
          await audio.play();
          sendResponse({ ok: true });
          break;
        }
        case "pause":
          audio.pause();
          sendResponse({ ok: true });
          break;
        case "resume":
          await audio.play();
          sendResponse({ ok: true });
          break;
        case "setVolume":
          audio.volume = msg.volume;
          sendResponse({ ok: true });
          break;
        case "seek":
          audio.currentTime = msg.currentTime;
          audio.play();
          sendResponse({ ok: true });
          break;
        default:
          sendResponse({ ok: false, error: "unknown action" });
      }
    } catch (e) {
      sendResponse({ ok: false, error: (e as Error).message });
    }
  })();

  return true;
});

void Buffer;
chrome.runtime.sendMessage({ topic: "offscreenReady" });
