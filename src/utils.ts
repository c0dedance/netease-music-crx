import * as cookieUtils from "@tinyhttp/cookie";

export const DOMAIN = "https://music.163.com";

export const IMAGE_CLIP = "?param=40y40";

export const LEN_PLAYLIST_REC = 3;

export const PLAYLIST_TYPE = {
  TOP: 1,
  RECOMMEND: 2,
  CRATE: 3,
  FAVORIATE: 4,
  CLOUD: 5,
} as const;

export const PLAYLIST_TOP = [
  {
    id: 19723756,
    name: "飙升榜",
    type: PLAYLIST_TYPE.TOP,
    picUrl:
      "https://p1.music.126.net/DrRIg6CrgDfVLEph9SNh7w==/18696095720518497.jpg" +
      IMAGE_CLIP,
  },
  {
    id: 3779629,
    name: "新歌榜",
    type: PLAYLIST_TYPE.TOP,
    picUrl:
      "https://p1.music.126.net/N2HO5xfYEqyQ8q6oxCw8IQ==/18713687906568048.jpg" +
      IMAGE_CLIP,
  },
  {
    id: 2884035,
    name: "原创榜",
    type: PLAYLIST_TYPE.TOP,
    picUrl:
      "http://p2.music.126.net/sBzD11nforcuh1jdLSgX7g==/18740076185638788.jpg" +
      IMAGE_CLIP,
  },
  {
    id: 3778678,
    name: "热歌榜",
    type: PLAYLIST_TYPE.TOP,
    picUrl:
      "https://p1.music.126.net/GhhuF6Ep5Tq9IEvLsyCN7w==/18708190348409091.jpg" +
      IMAGE_CLIP,
  },
];

export const PLAYLIST_NEW_SONGS = {
  id: 10,
  name: "新歌速递",
  type: PLAYLIST_TYPE.RECOMMEND,
  picUrl: "",
};

export const PLAYLIST_REC_SONGS = {
  id: 20,
  name: "每日推荐",
  type: PLAYLIST_TYPE.RECOMMEND,
  picUrl: "",
};

export const PLAYLIST_CLOUD_SONGS = {
  id: 30,
  name: "音乐云盘",
  type: PLAYLIST_TYPE.CLOUD,
  picUrl: "",
};

export const EMPTY_AUDIO_STATE = {
  duration: 0,
  currentTime: 0,
  loadPercentage: 0,
};

export const PLAY_MODE = {
  LOOP: "LOOP",
  SHUFFLE: "SHUFFLE",
  ONE: "ONE",
} as const;

export const COMMON_PROPS = {
  userId: null as number | null,
  vip: false,
  audioPlaying: false,
  volume: 1,
  playMode: PLAY_MODE.LOOP,
  playlists: [] as unknown[],
  selectedPlaylist: null as unknown,
  selectedSong: null as unknown,
};

const LOG_LEVEL = {
  verbose: 0,
  debug: 1,
  info: 2,
  error: 3,
} as const;

export const logger = {
  level: process.env.NODE_ENV === "development" ? "debug" : "info",
  log(level: keyof typeof LOG_LEVEL, ...args: unknown[]) {
    if (level === "error") {
      console.error(...args);
      return;
    }
    const levelValue = LOG_LEVEL[level];
    const configLevelValue = LOG_LEVEL[logger.level as keyof typeof LOG_LEVEL];
    if (levelValue >= configLevelValue) {
      console.log(...args);
    }
  },
  verbose(...args: unknown[]) {
    logger.log("verbose", ...args);
  },
  debug(...args: unknown[]) {
    logger.log("debug", ...args);
  },
  info(...args: unknown[]) {
    logger.log("info", ...args);
  },
  error(...args: unknown[]) {
    logger.log("error", ...args);
  },
};

(globalThis as unknown as { logger: typeof logger }).logger = logger;

export function formatScondTime(timeInSeconds: number) {
  const minutes = Math.floor(timeInSeconds / 60);
  const seconds = (timeInSeconds % 60).toFixed();
  return minutes + ":" + ("00" + seconds).slice(-2);
}

export async function sleep(ms: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function randChinaIp() {
  const rand = () => Math.floor(Math.random() * 256);
  return `113.88.${rand()}.${rand()}`;
}

export function race<T>(values: Promise<T>[]) {
  return new Promise<T>((resolve, reject) => {
    let rejected = 0;
    const errors: unknown[] = Array.from(Array(values.length));

    values.forEach((value, index) => {
      Promise.resolve(value)
        .then(resolve)
        .catch((error) => {
          rejected += 1;
          errors[index] = error;
          if (rejected === values.length) {
            reject(errors);
          }
        });
    });
  });
}

const OMIT_COOKIE_KEYS = [
  "Expires",
  "Max-Age",
  "Domain",
  "Path",
  "Secure",
  "HttpOnly",
  "SameSite",
  "SameSite",
  "Domain",
];

export function parseCookies(cookieValues: string[]) {
  return cookieValues.reduce<Record<string, string>>((acc, cur) => {
    const obj = cookieUtils.parse(cur) as Record<string, string>;
    OMIT_COOKIE_KEYS.forEach((k) => delete obj[k]);
    return Object.assign(acc, obj);
  }, {});
}

export function serializeCookies(
  cookieObj: Record<string, string>,
  withOptions = false
) {
  let result = Object.keys(cookieObj)
    .map((k) => cookieUtils.serialize(k, cookieObj[k]))
    .join("; ");
  if (!result) return result;
  if (withOptions) {
    const maxAge = 2147483647;
    const date = new Date();
    date.setTime(date.getTime() + maxAge * 1000);
    result += cookieUtils
      .serialize("k", "v", {
        expires: date,
        path: "/",
        domain: ".music.163.com",
      })
      .slice(3);
  }
  return result;
}

export function chunkArr<T>(arr: T[], len: number) {
  const chunks: T[][] = [];
  let i = 0;
  const n = arr.length;

  while (i < n) {
    chunks.push(arr.slice(i, (i += len)));
  }

  return chunks;
}

export function shuffleArr<T>(array: T[]) {
  const _array = array.slice();
  for (let i = _array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [_array[i], _array[j]] = [_array[j], _array[i]];
  }
  return _array;
}
