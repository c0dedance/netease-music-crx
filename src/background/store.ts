import { proxy } from "valtio";

import { loadData, saveData, sendToPopup } from "./persist";
import { ensureOffscreenDocument, sendAudioMessage } from "./offscreenBridge";
import api from "./api";
import { getKuWoSong } from "./kuwo";
import { getMiGuSong } from "./migu";

import {
  PLAY_MODE,
  IMAGE_CLIP,
  PLAYLIST_REC_SONGS,
  PLAYLIST_NEW_SONGS,
  PLAYLIST_CLOUD_SONGS,
  PLAYLIST_TOP,
  PLAYLIST_TYPE,
  EMPTY_AUDIO_STATE,
  COMMON_PROPS,
  LEN_PLAYLIST_REC,
  logger,
  chunkArr,
  shuffleArr,
  race,
  randChinaIp,
} from "~utils";

type SongMapEntry = {
  id: number;
  name: string;
  valid: boolean;
  st: number;
  vip: boolean;
  picUrl: string;
  artists: string;
  duration: number;
};

type PlaylistDetail = {
  id: number;
  name: string;
  type: number;
  normalIndexes: number[];
  invalidIndexes: number[];
  shuffleIndexes: number[];
};

type PlaylistItem = {
  id: number;
  name: string;
  type: number;
  picUrl?: string;
  primary?: boolean;
};

let playlistDetailStore: Record<number, PlaylistDetail> = {};
let songsMapStore: Record<number, Record<number, SongMapEntry>> = {};
let audioState: Record<string, unknown> = {
  ...EMPTY_AUDIO_STATE,
  volumeMute: null,
};
let songAt = 0;

const store = proxy({
  ...COMMON_PROPS,
  playing: false,
  dir: 1,
  chinaIp: null as string | null,
});

export function mergeAudioState(state: Record<string, unknown>) {
  audioState = { ...audioState, ...state };
}

export function setAudioPlayingFromOffscreen(playing: boolean) {
  store.audioPlaying = playing;
}

export async function handleAudioEnded() {
  const change = await playNextSong();
  sendToPopup({ topic: "sync", change });
}

export async function bootstrap() {
  api.code301 = reset;

  await persistLoad();
  await refreshStore();

  await ensureOffscreenDocument();
  await sendAudioMessage({
    topic: "audio",
    action: "setVolume",
    volume: store.volume,
  });

  listenCommand();

  await detectOversea();
}

export async function updateAudioTime(currentTime: number) {
  await ensureOffscreenDocument();
  await sendAudioMessage({
    topic: "audio",
    action: "seek",
    currentTime,
  });
}

export async function togglePlaying() {
  let { audioPlaying, playing } = store;
  if (audioPlaying) {
    await ensureOffscreenDocument();
    await sendAudioMessage({ topic: "audio", action: "pause" });
    playing = false;
  } else {
    if (Date.now() - songAt > 10 * 60 * 1000) {
      const ct = (audioState.currentTime as number) || 0;
      await loadAndPlaySong(
        store.selectedPlaylist as PlaylistDetail,
        (store.selectedSong as SongMapEntry).id,
        false
      );
      await updateAudioTime(ct);
    }
    await ensureOffscreenDocument();
    await sendAudioMessage({ topic: "audio", action: "resume" });
    playing = true;
  }
  store.playing = playing;
  persistSave();
  return { audioPlaying: !audioPlaying };
}

export function toggleMute() {
  if (store.volume === 0) {
    void updateVolume((store.volumeMute as number) || COMMON_PROPS.volume);
    store.volumeMute = null;
  } else {
    store.volumeMute = store.volume;
    void updateVolume(0);
  }
}

export async function updateVolume(volume: number) {
  await ensureOffscreenDocument();
  await sendAudioMessage({ topic: "audio", action: "setVolume", volume });
  store.volume = volume;
  persistSave();
  return { volume };
}

export async function playPrev() {
  store.dir = -1;
  return playNextSong();
}

export async function playNext() {
  store.dir = 1;
  return playNextSong();
}

export async function playSong(songId: number) {
  store.playing = true;
  const { selectedSong, playing } = await loadAndPlaySong(
    store.selectedPlaylist as PlaylistDetail,
    songId,
    false
  );
  return { selectedSong, playing };
}

export async function updatePlayMode() {
  const modeKeys = Object.keys(PLAY_MODE);
  const modeKeyIndex = modeKeys.findIndex(
    (key) => PLAY_MODE[key as keyof typeof PLAY_MODE] === store.playMode
  );
  const nextModeKeyIndex =
    (modeKeyIndex + 1 + modeKeys.length) % modeKeys.length;
  const playMode =
    PLAY_MODE[modeKeys[nextModeKeyIndex] as keyof typeof PLAY_MODE];
  store.playMode = playMode;
  persistSave();
  return { playMode };
}

export async function changePlaylist(playlistId?: number | null) {
  let songId: number | undefined;
  if (!playlistId) {
    const persistData = await loadData();
    if (persistData?.playlistId) {
      playlistId = persistData.playlistId as number;
      songId = persistData.songId as number;
    }
  }
  let playlist = store.playlists.find(
    (p: PlaylistItem) => p.id === playlistId
  ) as PlaylistItem | undefined;
  if (!playlist) {
    playlist = store.playlists[0] as PlaylistItem;
    songId = undefined;
  }
  const selectedPlaylist = await loadPlaylistDetails(playlist);
  if (!songId || !selectedPlaylist.normalIndexes.find((v) => v === songId)) {
    const songsIndex =
      store.playMode === PLAY_MODE.SHUFFLE
        ? selectedPlaylist.shuffleIndexes
        : selectedPlaylist.normalIndexes;
    songId = songsIndex[0];
  }
  if (!songId) {
    throw new Error("播放列表为空");
  }
  loadAndPlaySong(selectedPlaylist, songId)
    .then(({ selectedSong }) => {
      sendToPopup({ topic: "sync", change: { selectedSong } });
    })
    .catch((err: Error) => {
      sendToPopup({ topic: "error", message: err.message });
    });
  store.selectedPlaylist = selectedPlaylist;
  return { selectedPlaylist, selectedSong: null };
}

export async function loadSongsMap() {
  const { selectedPlaylist } = store;
  if (!selectedPlaylist || !(selectedPlaylist as PlaylistDetail).id) return {};
  const pl = selectedPlaylist as PlaylistDetail;
  let songsMap = songsMapStore[pl.id];
  if (songsMap) {
    return songsMap;
  }
  const tracks = await loadTracks(pl.normalIndexes);
  songsMap = tracksToSongsMap(tracks);
  songsMapStore[pl.id] = songsMap;
  return songsMap;
}

export async function likeSong(playlistId?: number) {
  const { selectedSong, playlists } = store;
  if (!selectedSong) throw new Error("无选中歌曲");
  let pid = playlistId;
  if (!pid) {
    pid = (playlists as PlaylistItem[]).find((v) => v.primary)?.id;
  } else {
    pid = (playlists as PlaylistItem[]).find((v) => v.id === pid)?.id;
  }
  if (!pid) throw new Error("无法定位当前歌单");
  const res = await api.likeSong(pid, (selectedSong as SongMapEntry).id, true);
  if (res.code === 200) {
    await refreshPlaylistDetails(pid);
    return { message: "收藏成功" };
  } else {
    throw new Error(res.message);
  }
}

export async function unlikeSong() {
  const { selectedSong, selectedPlaylist } = store;
  if (!selectedSong) throw new Error("无选中歌曲");
  const deleteSongId = (selectedSong as SongMapEntry).id;
  const selectedPlaylistId = (selectedPlaylist as PlaylistDetail).id;
  const nextSongId = getNextSongId(
    selectedPlaylist as PlaylistDetail,
    deleteSongId
  );
  if (nextSongId === (selectedSong as SongMapEntry).id)
    throw new Error("无法取消收藏歌单中的唯一一首歌曲");
  const res = await api.likeSong(selectedPlaylistId, deleteSongId, false);
  if (res.code === 200) {
    const playlist = (store.playlists as PlaylistItem[]).find(
      (v) => v.id === selectedPlaylistId
    );
    const sp = await loadPlaylistDetails(playlist!);
    const out = await loadAndPlaySong(sp, nextSongId);
    sendToPopup({
      topic: "changeSongsMap",
      songId: deleteSongId,
      op: "remove",
    });
    return {
      selectedSong: out.selectedSong,
      selectedPlaylist: out.selectedPlaylist,
      message: "取消收藏成功",
    };
  } else {
    throw new Error(res.message);
  }
}

export async function login(phone: string, password: string) {
  const res = await api.cellphoneLogin(phone, password);
  if (res.code === 200) {
    const { userId, vipType } = res.profile;
    Object.assign(store, { userId, vip: vipType > 0 });
    return { userId, message: "登录成功" };
  } else {
    throw new Error(res.message);
  }
}

export async function captchaSent(phone: string) {
  const res = await api.captchaSent(phone);
  if (res.code === 200) {
    return { message: "短信发送成功" };
  } else {
    throw new Error(res.message);
  }
}

export async function logout() {
  await api.logout();
  await reset();
}

export async function refreshPlaylists() {
  playlistDetailStore = {};
  (
    globalThis as unknown as { playlistDetailStore: typeof playlistDetailStore }
  ).playlistDetailStore = playlistDetailStore;

  songsMapStore = {};
  (
    globalThis as unknown as { songsMapStore: typeof songsMapStore }
  ).songsMapStore = songsMapStore;

  if (store.userId) {
    store.playlists = await loadPlaylists();
    await changePlaylist();
  } else {
    store.playlists = [...PLAYLIST_TOP, PLAYLIST_NEW_SONGS];
    await changePlaylist();
  }
  return getPopupData();
}

export async function refreshStore() {
  logger.debug("refreshStore");
  await refreshLogin();
  await refreshPlaylists();
}

export function popupInit() {
  return getPopupData();
}

function listenCommand() {
  chrome.commands.onCommand.addListener((command) => {
    console.log(`Command: ${command}`);
    switch (command) {
      case "playNext":
        void playNext();
        break;
      case "playPrev":
        void playPrev();
        break;
      case "togglePlaying":
        void togglePlaying();
        break;
      default:
        break;
    }
  });
}

function persistSave() {
  const { volume, playMode, selectedPlaylist, selectedSong, chinaIp } = store;
  const data = {
    volume,
    playMode,
    chinaIp,
    playlistId: (selectedPlaylist as PlaylistDetail | null)?.id || null,
    songId: (selectedSong as SongMapEntry | null)?.id || null,
  };
  return saveData(data);
}

async function persistLoad() {
  const data = await loadData();
  if (data) {
    const {
      volume = COMMON_PROPS.volume,
      playMode = COMMON_PROPS.playMode,
      chinaIp = null,
    } = data as {
      volume?: number;
      playMode?: string;
      chinaIp?: string | null;
    };
    logger.debug("persist.load", data);
    Object.assign(store, { volume, playMode, chinaIp });
  }
}

function getPopupData() {
  const {
    userId,
    playing,
    audioPlaying,
    volume,
    playMode,
    playlists,
    selectedPlaylist,
    selectedSong,
  } = store;
  return {
    userId,
    playing,
    audioPlaying,
    volume,
    playMode,
    playlists,
    selectedPlaylist,
    selectedSong,
    audioState,
  };
}

async function refreshLogin() {
  const res = await api.loginRefresh();
  if (res.code !== 200) {
    if (store.userId) {
      await reset();
    }
    return;
  }
  if (store.userId === null) {
    const u = await api.getUser();
    if (u.code === 200 && u?.profile) {
      const { userId, vipType } = u.profile;
      Object.assign(store, { userId, vip: vipType > 0 });
    } else {
      await reset();
    }
  }
}

async function reset() {
  logger.debug("reset", store);
  Object.assign(store, { ...COMMON_PROPS });
  await persistSave();
  await refreshPlaylists();
}

async function loadPlaylists() {
  const result = await Promise.all([
    loadRecommendResourcePlaylist(),
    loadUserPlaylist(),
  ]);
  const [recommendResourcePlaylist, userPlaylists] = result;
  return [
    ...PLAYLIST_TOP,
    PLAYLIST_NEW_SONGS,
    PLAYLIST_REC_SONGS,
    PLAYLIST_CLOUD_SONGS,
    ...recommendResourcePlaylist,
    ...userPlaylists,
  ];
}

async function loadRecommendResourcePlaylist() {
  try {
    const res = await api.getRecommendResource();
    if (res.code !== 200) {
      logger.error("loadRecommendResourcePlaylist.error", res.message);
      throw new Error(res.message);
    }
    return res.recommend
      .slice(0, LEN_PLAYLIST_REC)
      .map(
        ({
          id,
          picUrl,
          name,
        }: {
          id: number;
          picUrl: string;
          name: string;
        }) => ({
          id,
          picUrl: picUrl + IMAGE_CLIP,
          name,
          type: PLAYLIST_TYPE.RECOMMEND,
        })
      );
  } catch (err) {
    logger.error("loadRecommendResourcePlaylist.err", err);
    throw new Error("获取推荐歌单失败");
  }
}

async function loadUserPlaylist() {
  try {
    const res = await api.getUserPlaylist(store.userId as number);
    if (res.code !== 200) {
      logger.error("loadUserPlaylist.error", res.message);
      throw new Error(res.message);
    }
    return res.playlist.map(
      ({
        id,
        coverImgUrl,
        name,
        userId,
        specialType,
      }: {
        id: number;
        coverImgUrl: string;
        name: string;
        userId: number;
        specialType: number;
      }) => {
        let type = PLAYLIST_TYPE.FAVORIATE;
        if (userId === store.userId) {
          type = PLAYLIST_TYPE.CRATE;
        }
        return {
          id,
          picUrl: coverImgUrl + IMAGE_CLIP,
          name,
          type,
          primary: specialType === 5,
        };
      }
    );
  } catch (err) {
    logger.error("loadUserPlaylist.err", err);
    throw new Error("获取我的歌单失败");
  }
}

async function loadPlaylistDetails(
  playlist: PlaylistItem
): Promise<PlaylistDetail> {
  try {
    let cachedPlaylistDetail = playlistDetailStore[playlist.id];
    if (cachedPlaylistDetail) return cachedPlaylistDetail;
    let normalIndexes: number[] = [];
    const mapSong1 = (song: Record<string, unknown>) => {
      const {
        id,
        name,
        album: al,
        artists: ar,
        duration,
        fee,
      } = song as {
        id: number;
        name: string;
        album: unknown;
        artists: unknown;
        duration: number;
        fee: number;
      };
      return { id, name, al, ar, dt: duration, st: 0, fee };
    };
    const dealTracks = (tracks: Record<string, unknown>[]) => {
      const songsMap = tracksToSongsMap(tracks);
      normalIndexes = tracks.map((v) => v.id as number);
      songsMapStore[playlist.id] = songsMap;
    };
    if (playlist.id === PLAYLIST_REC_SONGS.id) {
      const res = await api.getRecommendSongs();
      if (res.code === 200) {
        dealTracks(res.recommend.map(mapSong1));
      } else {
        logger.error("getRecommendSongs.error", res.message);
        throw new Error(res.message);
      }
    } else if (playlist.id === PLAYLIST_NEW_SONGS.id) {
      const res = await api.discoveryNeSongs();
      if (res.code === 200) {
        dealTracks(res.data.map(mapSong1));
      } else {
        logger.error("discoveryNeSongs.error", res.message);
        throw new Error(res.message);
      }
    } else if (playlist.id === PLAYLIST_CLOUD_SONGS.id) {
      try {
        const songs = await loadCloudSongs();
        dealTracks(
          songs.map((song: Record<string, unknown>) => {
            const {
              songName: name,
              songId: id,
              simpleSong,
              artist,
            } = song as {
              songName: string;
              songId: number;
              simpleSong?: {
                al?: { picUrl?: string };
                ar?: { name: string }[];
                dt?: number;
              };
              artist: string;
            };
            const picUrl = simpleSong?.al?.picUrl || "";
            const ar = Array.isArray(simpleSong?.ar)
              ? simpleSong?.ar
              : [{ name: artist }];
            return {
              id,
              name,
              al: { picUrl },
              ar,
              dt: simpleSong?.dt || 0,
              st: 0,
              fee: 0,
            };
          })
        );
      } catch (err) {
        logger.error("loadCloudSongs.error", (err as Error).message);
        throw new Error((err as Error).message);
      }
    } else {
      const res = await api.getPlaylistDetail(playlist.id);
      if (res.code === 200) {
        delete songsMapStore[playlist.id];
        normalIndexes = res.playlist.trackIds.map((v: { id: number }) => v.id);
      } else {
        logger.error("getPlaylistDetail.error", playlist.id, res.message);
        throw new Error(res.message);
      }
    }
    const { id, name, type } = playlist;
    const shuffleIndexes = shuffleArr(normalIndexes);
    cachedPlaylistDetail = {
      id,
      name,
      type,
      normalIndexes,
      invalidIndexes: [],
      shuffleIndexes,
    };
    playlistDetailStore[playlist.id] = cachedPlaylistDetail;
    return cachedPlaylistDetail;
  } catch (err) {
    logger.error("loadPlaylistDetails.err", err);
    throw new Error(`获取${playlist.name}歌单失败`);
  }
}

async function refreshPlaylistDetails(playlistId: number) {
  const playlist = (store.playlists as PlaylistItem[]).find(
    (v) => v.id === playlistId
  );
  delete playlistDetailStore[playlistId];
  await loadPlaylistDetails(playlist!);
  logger.debug("refreshPlaylistDetails", playlist!.name);
}

async function loadAndPlaySong(
  playlistDetail: PlaylistDetail,
  songId: number,
  failable = true
) {
  const { normalIndexes, invalidIndexes } = playlistDetail;
  let songsMap = songsMapStore[playlistDetail.id];
  if (!songsMap || !songsMap[songId]) {
    const tracks = await loadTracks([songId]);
    songsMap = tracksToSongsMap(tracks);
  }
  const song = songsMap[songId];
  let url: string;
  try {
    if (!song || !song.valid) {
      throw new Error("歌曲无法播放");
    } else if (song.st < 0 || (song.vip && !store.vip)) {
      try {
        url = await race([
          getKuWoSong(song.name, song.artists),
          getMiGuSong(song.name, song.artists),
        ]);
      } catch {
        throw new Error("尝试第三方获取歌曲失败");
      }
    } else {
      const res = await api.getSongUrls([songId]);
      if (res.code !== 200) {
        throw new Error(res.message);
      }
      url = res.data.map((v: { url: string }) => v.url)[0];
      if (!url) {
        throw new Error("获取资源失败");
      }
      if (store.chinaIp) {
        url = url.replace(/(m\d+?)(?!c)\.music\.126\.net/, "$1c.music.126.net");
      }
    }
    const playing = store.playing;
    await updateAudioSrc(url, playing);
    const change = {
      selectedPlaylist: playlistDetail,
      selectedSong: song,
      playing,
    };
    Object.assign(store, change);
    persistSave();
    return change;
  } catch (err) {
    logger.error(
      "loadSongDetail.error",
      song.id,
      song.name,
      (err as Error).message
    );
    if (song) {
      song.valid = false;
      sendToPopup({ topic: "changeSongsMap", songId, op: "invalid" });
    }
    invalidIndexes.push(songId);
    if (!failable || normalIndexes.length - invalidIndexes.length < 1) {
      throw new Error("歌曲无法播放");
    }
    const newSongId = getNextSongId(playlistDetail, songId);
    return loadAndPlaySong(playlistDetail, newSongId, failable);
  }
}

async function loadTracks(ids: number[]) {
  const chunkIds = chunkArr(ids, 250);
  const chunkTracks = await Promise.all(
    chunkIds.map(async (idsChunk) => {
      const res = await api.getSongDetail(idsChunk);
      if (res.code === 200) {
        const { songs, privileges } = res;
        return songs.map((song: Record<string, unknown>, index: number) => {
          (song as { st: number }).st = privileges[index].st;
          return song;
        });
      } else {
        logger.error("getSongDetail.error", res.message);
        throw new Error(res.message);
      }
    })
  );
  return chunkTracks.flatMap((v) => v);
}

async function loadCloudSongs() {
  let songs: unknown[] = [];
  let hasMore = true;
  while (hasMore) {
    const res = await api.getCloudSongs();
    if (res.code === 200) {
      songs = [...songs, ...res.data];
      hasMore = !!res.hasMore;
    } else {
      throw new Error(res.message);
    }
  }
  return songs;
}

async function playNextSong() {
  const selectedPlaylist = store.selectedPlaylist as PlaylistDetail;
  let songId = (store.selectedSong as SongMapEntry).id;
  if (store.playMode !== PLAY_MODE.ONE) {
    songId = getNextSongId(selectedPlaylist, songId);
  }
  const { selectedSong, playing } = await loadAndPlaySong(
    selectedPlaylist,
    songId
  );
  return { selectedSong, playing };
}

function getNextSongId(playlistDetail: PlaylistDetail, songId: number) {
  const { playMode, dir } = store;
  const songsIndex =
    playMode === PLAY_MODE.SHUFFLE
      ? playlistDetail.shuffleIndexes
      : playlistDetail.normalIndexes;
  const len = songsIndex.length;
  const currentIndex = songsIndex.findIndex((v) => v === songId);
  let nextIndex = currentIndex;
  if (dir === 1) {
    if (currentIndex === -1) {
      nextIndex = 0;
    } else if (currentIndex === len - 1) {
      nextIndex = 0;
    } else {
      nextIndex = currentIndex + 1;
    }
  } else {
    if (currentIndex === -1) {
      nextIndex = len - 1;
    } else if (currentIndex === 0) {
      nextIndex = len - 1;
    } else {
      nextIndex = currentIndex - 1;
    }
  }
  return songsIndex[nextIndex];
}

async function detectOversea() {
  const selectedPlaylistId = (store.selectedPlaylist as PlaylistDetail).id;
  if (PLAYLIST_TOP[0].id !== selectedPlaylistId) {
    return;
  }
  const songsMap = await loadSongsMap();
  const ids = Object.keys(songsMap);
  const ids2 = ids.filter((id) => songsMap[Number(id)].st === -100);
  if (ids2.length / ids.length < 0.25) {
    if (!store.chinaIp) return;
    logger.info("Oversea removed");
    store.chinaIp = null;
  } else {
    logger.info("Oversea detected");
    store.chinaIp = randChinaIp();
  }
  delete songsMapStore[selectedPlaylistId];
  await persistSave();
  await refreshStore();
}

async function updateAudioSrc(src: string, playing: boolean) {
  songAt = Date.now();
  await ensureOffscreenDocument();
  const r = await sendAudioMessage({
    topic: "audio",
    action: "play",
    src,
    autoplay: playing,
  });
  if (!r?.ok) {
    throw new Error(r?.error || "音频加载失败");
  }
}

function tracksToSongsMap(tracks: Record<string, unknown>[]) {
  const songs = tracks.map((track) => {
    const {
      id,
      name,
      al: { picUrl = "" },
      ar = [],
      dt = 0,
      st = 0,
      fee = 0,
    } = track as {
      id: number;
      name: string;
      al: { picUrl?: string };
      ar: { name: string }[];
      dt: number;
      st: number;
      fee: number;
    };
    return {
      id,
      name,
      valid: true,
      st,
      vip: !(fee === 0 || fee === 8),
      picUrl: picUrl + IMAGE_CLIP,
      artists: ar.map((v) => v.name).join(" & "),
      duration: dt,
    };
  });
  return songs.reduce<Record<number, SongMapEntry>>((acc, song) => {
    acc[song.id] = song;
    return acc;
  }, {});
}

(globalThis as unknown as { store: typeof store }).store = store;
(globalThis as unknown as { refreshStore: typeof refreshStore }).refreshStore =
  refreshStore;
(globalThis as unknown as { api: typeof api }).api = api;

export default store;
