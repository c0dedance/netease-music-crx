import crypto from "crypto";
import bigInt from "big-integer";
import { Buffer } from "buffer";
import { DOMAIN, logger } from "~utils";

const MODULUS =
  "00e0b509f6259df8642dbc35662901477df22677ec152b5ff68ace615bb7b725152b3ab17a876aea8a5aa76d2e417629ec4ee341f56135fccf695280104e0312ecbda92557c93870114af6c9d05c4f7f0c3685b7a46bee255932575cce10b424d813cfe4875d3e82047b97ddef52741d546b8e289dc6935b3ece0462db0a22b8e7";
const NONCE = "0CoJUm6Qyw8W8jud";
const PUBKEY = "010001";

type ApiRequestInfo = {
  method?: string;
  baseURL?: string;
  url: string;
  data: Record<string, unknown>;
};

function createRequester() {
  async function createRequest(reqInfo: ApiRequestInfo) {
    let { method = "post", baseURL = DOMAIN, url, data } = reqInfo;
    url = baseURL + url;
    logger.verbose("api.fetch", url, data);
    const res = await fetch(url, {
      method,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      credentials: "same-origin",
      body: createQueryParams(data),
    });
    const result = await res.json();
    if (result?.code === 301 && !/\/weapi\/login/.test(reqInfo.url)) {
      await api.code301();
    }
    return result;
  }
  return {
    code301(): Promise<void> | void {},
    cellphoneLogin(phone: string, captcha: string) {
      return createRequest({
        url: "/weapi/login/cellphone",
        data: {
          phone,
          captcha,
          countrycode: "86",
          rememberLogin: "true",
        },
      });
    },
    loginRefresh() {
      return createRequest({
        url: "/weapi/login/token/refresh",
        data: {},
      });
    },
    captchaSent(phone: string) {
      return createRequest({
        url: "/weapi/sms/captcha/sent",
        data: {
          cellphone: phone,
          ctcode: "86",
        },
      });
    },
    getUser() {
      return createRequest({
        url: "/api/nuser/account/get",
        data: {},
      });
    },
    logout() {
      return createRequest({
        url: "/weapi/logout",
        data: {},
      });
    },
    getUserPlaylist(uid: number) {
      return createRequest({
        url: "/weapi/user/playlist",
        data: {
          offset: 0,
          uid,
          limit: 50,
        },
      });
    },
    getPlaylistDetail(id: number) {
      return createRequest({
        url: "/weapi/v3/playlist/detail",
        data: {
          id,
          n: 1000,
          s: 8,
        },
      });
    },
    getRecommendSongs() {
      return createRequest({
        url: "/weapi/v2/discovery/recommend/songs",
        data: {
          offset: 0,
          total: true,
          limit: 50,
        },
      });
    },
    getRecommendResource() {
      return createRequest({
        url: "/weapi/discovery/recommend/resource",
        data: {},
      });
    },
    discoveryNeSongs(areaId = 0) {
      return createRequest({
        url: "/weapi/v1/discovery/new/songs",
        data: {
          areaId,
          total: true,
        },
      });
    },
    getSongDetail(ids: number[]) {
      const idsHash = ids.map((id) => ({ id }));
      const idsStringify = JSON.stringify(ids);
      return createRequest({
        url: "/weapi/v3/song/detail",
        data: {
          c: JSON.stringify(idsHash),
          ids: idsStringify,
        },
      });
    },
    getSongUrls(ids: number[], br = 999000) {
      return createRequest({
        url: "/weapi/song/enhance/player/url",
        data: {
          ids,
          br,
        },
      });
    },
    likeSong(playlistId: number, songId: number, isLike: boolean) {
      return createRequest({
        url: "/weapi/playlist/manipulate/tracks",
        data: {
          tracks: "[object Object]",
          pid: playlistId,
          trackIds: `[${songId}]`,
          op: isLike ? "add" : "del",
        },
      });
    },
    getCloudSongs(limit = 250, offset = 0) {
      return createRequest({
        url: "/api/v1/cloud/get",
        data: {
          limit,
          offset,
        },
      });
    },
  };
}

const api = createRequester();
export default api;

function createQueryParams(data: Record<string, unknown>) {
  const cryptoReq = encryptData(data);
  const body = new URLSearchParams();
  body.append("params", cryptoReq.params);
  body.append("encSecKey", cryptoReq.encSecKey);
  return body;
}

function encryptData(obj: Record<string, unknown>) {
  const text = JSON.stringify(obj);
  const secKey = createSecretKey(16);
  const encText = aesEncrypt(aesEncrypt(text, NONCE), secKey);
  const encSecKey = rsaEncrypt(secKey, PUBKEY, MODULUS);
  return {
    params: encText,
    encSecKey: encSecKey,
  };
}

function createSecretKey(size: number) {
  const keys = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let key = "";
  for (let i = 0; i < size; i++) {
    let pos = Math.random() * keys.length;
    pos = Math.floor(pos);
    key = key + keys.charAt(pos);
  }
  return key;
}

function aesEncrypt(text: string, secKey: string) {
  const _text = text;
  const lv = Buffer.from("0102030405060708", "binary");
  const _secKey = Buffer.from(secKey, "binary");
  const cipher = crypto.createCipheriv("AES-128-CBC", _secKey, lv);
  let encrypted = cipher.update(_text, "utf8", "base64");
  encrypted += cipher.final("base64");
  return encrypted;
}

function rsaEncrypt(text: string, pubKey: string, modulus: string) {
  const _text = text.split("").reverse().join("");
  const biText = bigInt(Buffer.from(_text).toString("hex"), 16);
  const biEx = bigInt(pubKey, 16);
  const biMod = bigInt(modulus, 16);
  const biRet = biText.modPow(biEx, biMod);
  return zfill(biRet.toString(16), 256);
}

function zfill(str: string, size: number) {
  while (str.length < size) str = "0" + str;
  return str;
}
