import { proxy } from "valtio";
import { subscribeKey } from "valtio/utils";
import { COMMON_PROPS, EMPTY_AUDIO_STATE, logger } from "~utils";

const store = proxy({
  message: "",
  isErr: true,
  songsMapChanged: null as { songId: number; op: string } | null,
  audioState: { ...EMPTY_AUDIO_STATE },
  ...COMMON_PROPS,
});
(globalThis as unknown as { store: typeof store }).store = store;

export function updateAudioTime(currentTime: number) {
  return doAction("updateAudioTime", [currentTime]);
}

export function togglePlaying() {
  return doAction("togglePlaying");
}

export function updateVolume(volume: number) {
  return doAction("updateVolume", [volume]);
}

export function playPrev() {
  return doAction("playPrev");
}

export function playNext() {
  return doAction("playNext");
}

export function playSong(songId: number) {
  return doAction("playSong", [songId]);
}

export function updatePlayMode() {
  return doAction("updatePlayMode");
}

export function changePlaylist(playlistId?: number) {
  return doAction("changePlaylist", [playlistId]);
}

export function loadSongsMap() {
  store.songsMapChanged = null;
  return doAction("loadSongsMap");
}

export function likeSong(playlistId?: number) {
  return doAction("likeSong", [playlistId]);
}

export function unlikeSong() {
  return doAction("unlikeSong");
}

export function login(phone: string, captcha: string) {
  return doAction("login", [phone, captcha]);
}

export function captchaSent(phone: string) {
  return doAction("captchaSent", [phone]);
}

export function refreshPlaylists() {
  return doAction("refreshPlaylists");
}

export function popupInit() {
  return doAction("popupInit");
}

function doAction(action: string, params: unknown[] = []) {
  logger.debug(action + ".req", params);
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    chrome.runtime.sendMessage({ action, params }, (response) => {
      if (action !== "loadSongsMap") {
        logger.debug(action + ".res", response);
      }
      if (response && !response.isErr) {
        Object.assign(store, response);
        return resolve(response);
      } else {
        Object.assign(store, response);
        return reject(response?.message || "error");
      }
    });
  });
}

subscribeKey(store, "message", () => {
  let timer: ReturnType<typeof setTimeout>;
  if (store.message) {
    clearTimeout(timer);
    timer = setTimeout(
      () => {
        Object.assign(store, { message: "", isErr: false });
      },
      store.isErr ? 5000 : 3000
    );
  }
});

chrome.runtime.onMessage.addListener((request) => {
  switch (request?.topic) {
    case "sync":
      logger.debug("sync", request.change);
      Object.assign(store, request.change);
      break;
    case "error":
      Object.assign(store, { message: request.message, isErr: true });
      break;
    case "info":
      Object.assign(store, { message: request.message, isErr: false });
      break;
    case "audioState":
      Object.assign(store, { audioState: request.audioState });
      break;
    case "changeSongsMap":
      logger.debug("sync", request);
      Object.assign(store, {
        songsMapChanged: { songId: request.songId, op: request.op },
      });
      break;
    default:
      break;
  }
});

(globalThis as unknown as { store: typeof store }).store = store;

export default store;
