import store, * as storeUtils from "./store";
import { subscribeKey } from "valtio/utils";
import { COMMON_PROPS, logger } from "~utils";
import { sendToPopup } from "./persist";

const CHINA_IP_RULE_IDS = [1001, 1002, 1003] as const;
const STATIC_SESSION_RULE_IDS = [1, 2, 3, 4] as const;

async function initStaticSessionRules() {
  const addRules: chrome.declarativeNetRequest.Rule[] = [
    {
      id: STATIC_SESSION_RULE_IDS[0],
      priority: 2,
      action: {
        type: chrome.declarativeNetRequest.RuleActionType.MODIFY_HEADERS,
        requestHeaders: [
          {
            header: "Origin",
            operation: chrome.declarativeNetRequest.HeaderOperation.SET,
            value: "https://music.163.com",
          },
          {
            header: "Referer",
            operation: chrome.declarativeNetRequest.HeaderOperation.SET,
            value: "https://music.163.com/",
          },
        ],
      },
      condition: {
        urlFilter: "||music.163.com/weapi/",
        resourceTypes: [
          chrome.declarativeNetRequest.ResourceType.XMLHTTPREQUEST,
        ],
      },
    },
    {
      id: STATIC_SESSION_RULE_IDS[1],
      priority: 2,
      action: {
        type: chrome.declarativeNetRequest.RuleActionType.MODIFY_HEADERS,
        requestHeaders: [
          {
            header: "Origin",
            operation: chrome.declarativeNetRequest.HeaderOperation.SET,
            value: "https://www.kuwo.cn",
          },
          {
            header: "Referer",
            operation: chrome.declarativeNetRequest.HeaderOperation.SET,
            value: "https://www.kuwo.cn/",
          },
        ],
      },
      condition: {
        urlFilter: "||kuwo.cn",
        excludedRequestDomains: ["mobi.kuwo.cn"],
        resourceTypes: [
          chrome.declarativeNetRequest.ResourceType.XMLHTTPREQUEST,
        ],
      },
    },
    {
      id: STATIC_SESSION_RULE_IDS[2],
      priority: 2,
      action: {
        type: chrome.declarativeNetRequest.RuleActionType.MODIFY_HEADERS,
        requestHeaders: [
          {
            header: "Origin",
            operation: chrome.declarativeNetRequest.HeaderOperation.SET,
            value: "https://www.kuwo.cn",
          },
          {
            header: "Referer",
            operation: chrome.declarativeNetRequest.HeaderOperation.SET,
            value: "https://www.kuwo.cn/",
          },
          {
            header: "user-agent",
            operation: chrome.declarativeNetRequest.HeaderOperation.SET,
            value: "okhttp/3.10.0",
          },
        ],
      },
      condition: {
        urlFilter: "||mobi.kuwo.cn",
        resourceTypes: [
          chrome.declarativeNetRequest.ResourceType.XMLHTTPREQUEST,
        ],
      },
    },
    {
      id: STATIC_SESSION_RULE_IDS[3],
      priority: 2,
      action: {
        type: chrome.declarativeNetRequest.RuleActionType.MODIFY_HEADERS,
        requestHeaders: [
          {
            header: "Origin",
            operation: chrome.declarativeNetRequest.HeaderOperation.SET,
            value: "https://m.music.migu.cn",
          },
          {
            header: "Referer",
            operation: chrome.declarativeNetRequest.HeaderOperation.SET,
            value: "https://m.music.migu.cn/",
          },
        ],
        responseHeaders: [
          {
            header: "Access-Control-Allow-Origin",
            operation: chrome.declarativeNetRequest.HeaderOperation.SET,
            value: "*",
          },
        ],
      },
      condition: {
        urlFilter: "||migu.cn",
        resourceTypes: [
          chrome.declarativeNetRequest.ResourceType.XMLHTTPREQUEST,
        ],
      },
    },
  ];
  try {
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [...STATIC_SESSION_RULE_IDS],
      addRules,
    });
  } catch (e) {
    logger.error("initStaticSessionRules", e);
  }
}

export function init() {
  void initStaticSessionRules();
  initContextMenu();
  initOffscreenForwarding();
  initMessageHandler();
  void syncChinaIpRules(store.chinaIp);
  subscribeKey(store, "chinaIp", (ip) => {
    void syncChinaIpRules(ip);
  });
}

function initOffscreenForwarding() {
  chrome.runtime.onMessage.addListener((request) => {
    if (request?.topic === "audioState") {
      storeUtils.mergeAudioState(request.audioState);
      sendToPopup(request);
      return;
    }
    if (request?.topic === "offscreenAudioPlaying") {
      storeUtils.setAudioPlayingFromOffscreen(!!request.playing);
      return;
    }
    if (request?.topic === "audioEnded") {
      void storeUtils.handleAudioEnded();
    }
  });
}

function initContextMenu() {
  const contexts: chrome.contextMenus.ContextType[] = ["action"];

  const contextMenus: Record<
    string,
    (...args: unknown[]) => chrome.contextMenus.CreateProperties
  > = {
    togglePlaying: (playing = COMMON_PROPS.playing) => ({
      title: playing ? "暂停" : "播放",
      contexts,
    }),
    playPrev: () => ({
      title: "上一首",
      contexts,
    }),
    playNext: () => ({
      title: "下一首",
      contexts,
    }),
    toggleMute: (volumeMute: unknown) => ({
      title: volumeMute ? "取消静音" : "静音",
      contexts,
    }),
    refreshStore: () => ({
      title: "每日刷新",
      contexts,
    }),
    logout: (userId: unknown) => ({
      title: "退出登录",
      contexts,
      visible: !!userId,
    }),
  };

  chrome.contextMenus.removeAll();

  Object.keys(contextMenus).forEach((id) => {
    chrome.contextMenus.create({
      id,
      ...contextMenus[id](),
    });
  });

  chrome.contextMenus.onClicked.addListener((item) => {
    logger.debug(`contextMenu.${item.menuItemId}`);
    switch (item.menuItemId) {
      case "togglePlaying":
      case "playPrev":
      case "playNext":
      case "toggleMute":
      case "refreshStore":
      case "logout":
        (storeUtils as Record<string, () => void>)[item.menuItemId]();
        break;
      default:
    }
  });

  subscribeKey(store, "audioPlaying", (audioPlaying) => {
    const id = "togglePlaying";
    chrome.contextMenus.update(id, contextMenus[id](audioPlaying));
  });

  subscribeKey(store, "userId", (userId) => {
    const id = "logout";
    chrome.contextMenus.update(id, contextMenus[id](userId));
  });

  subscribeKey(store, "volumeMute", (volumeMute) => {
    const id = "toggleMute";
    chrome.contextMenus.update(id, contextMenus[id](volumeMute));
  });
}

function initMessageHandler() {
  chrome.runtime.onMessage.addListener((request, _, sendResponse) => {
    const { action, params, topic } = request as {
      action?: string;
      params?: unknown[];
      topic?: string;
    };
    if (topic && !action) {
      return;
    }
    const fn = action
      ? (storeUtils as Record<string, (...a: unknown[]) => unknown>)[action]
      : null;
    if (fn) {
      void (async () => {
        try {
          logger.debug(`${action}.params`, params);
          const change = (await fn.apply(storeUtils, params || [])) || {};
          if (action !== "loadSongsMap") {
            logger.debug(`${action}.result`, change);
          }
          sendResponse({ isErr: false, message: "", ...change });
        } catch (err) {
          logger.debug(`${action}.error`, err);
          sendResponse({ isErr: true, message: (err as Error).message });
        }
      })();
    } else {
      sendResponse({ isErr: true, message: "未知操作" });
    }
    return true;
  });
}

async function syncChinaIpRules(chinaIp: string | null) {
  const removeRuleIds = [...CHINA_IP_RULE_IDS];
  const addRules: chrome.declarativeNetRequest.Rule[] = [];
  if (chinaIp) {
    addRules.push(
      {
        id: CHINA_IP_RULE_IDS[0],
        priority: 1,
        action: {
          type: chrome.declarativeNetRequest.RuleActionType.MODIFY_HEADERS,
          requestHeaders: [
            {
              header: "X-Real-Ip",
              operation: chrome.declarativeNetRequest.HeaderOperation.SET,
              value: chinaIp,
            },
          ],
        },
        condition: {
          urlFilter: "||music.163.com",
          resourceTypes: [
            chrome.declarativeNetRequest.ResourceType.XMLHTTPREQUEST,
          ],
        },
      },
      {
        id: CHINA_IP_RULE_IDS[1],
        priority: 1,
        action: {
          type: chrome.declarativeNetRequest.RuleActionType.MODIFY_HEADERS,
          requestHeaders: [
            {
              header: "X-Real-Ip",
              operation: chrome.declarativeNetRequest.HeaderOperation.SET,
              value: chinaIp,
            },
          ],
        },
        condition: {
          urlFilter: "||kuwo.cn",
          resourceTypes: [
            chrome.declarativeNetRequest.ResourceType.XMLHTTPREQUEST,
          ],
        },
      },
      {
        id: CHINA_IP_RULE_IDS[2],
        priority: 1,
        action: {
          type: chrome.declarativeNetRequest.RuleActionType.MODIFY_HEADERS,
          requestHeaders: [
            {
              header: "X-Real-Ip",
              operation: chrome.declarativeNetRequest.HeaderOperation.SET,
              value: chinaIp,
            },
          ],
        },
        condition: {
          urlFilter: "||migu.cn",
          resourceTypes: [
            chrome.declarativeNetRequest.ResourceType.XMLHTTPREQUEST,
          ],
        },
      }
    );
  }
  try {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds,
      addRules,
    });
  } catch (e) {
    logger.error("syncChinaIpRules", e);
  }
}
