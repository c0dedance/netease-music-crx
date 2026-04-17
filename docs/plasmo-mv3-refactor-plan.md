# Plasmo + MV3 重构计划

## 背景

当前项目 `netease-music-crx` 是一个网易云音乐 Chrome 扩展，技术栈为：
- Manifest V2
- React 17 + MUI 5 + Valtio
- Webpack 5 手工配置构建
- 持久化 background page（`background.html`）
- `webRequest`/`webRequestBlocking` 修改请求头

目标：迁移到 **Plasmo 框架 + Manifest V3 + React**，UI 样式保持不变。

---

## 技术选型与关键差异

| 方面 | 现状（MV2 + Webpack） | 目标（Plasmo + MV3） |
|------|-----------------------|----------------------|
| 构建工具 | Webpack 5 手工配置 | Plasmo 内置构建（基于 Parcel） |
| manifest | `manifest.json` 手写，MV2 | Plasmo `package.json` 的 `manifest` 字段，MV3 |
| background | 持久化 HTML background page | Service Worker（`src/background.ts`） |
| popup 入口 | `src/popup.js` → `ReactDOM.render` | `src/popup.tsx` 默认导出 React 组件 |
| action | `browser_action` | `action`（MV3） |
| webRequest | `webRequestBlocking`（同步拦截） | `declarativeNetRequest` 静态规则 + `webRequest`（只读监听） |
| Audio API | `new Audio()` 在 background page（有 DOM） | Service Worker 无 DOM，Audio 移到 **Offscreen Document** |
| 内容安全策略 | `content_security_policy` 字符串 | MV3 对象格式 `{ "extension_pages": "..." }` |
| 热重载 | webpack-dev-server | Plasmo 内置 HMR |

---

## 目录结构（迁移后）

```
/workspace
├── package.json              # 依赖 + plasmo manifest 声明
├── tsconfig.json             # TypeScript 配置
├── src/
│   ├── popup.tsx             # Plasmo popup 入口（默认导出 React 组件）
│   ├── background.ts         # Plasmo service worker 入口
│   ├── offscreen.html        # Offscreen Document（承载 Audio 播放）
│   ├── offscreen.ts          # Offscreen Document 脚本
│   ├── utils.ts              # 公共工具函数（原 utils.js）
│   ├── background/
│   │   ├── store.ts          # 播放状态、API 调用（原 store.js，去掉 Audio 相关）
│   │   ├── chrome.ts         # contextMenu、消息路由、webRequest（原 chrome.js）
│   │   ├── api.ts            # 网易云 API（原 api.js）
│   │   ├── kuwo.ts           # 酷我音源（原 kuwo.js）
│   │   └── migu.ts           # 咪咕音源（原 migu.js）
│   └── popup/
│       ├── App.tsx           # 路由（原 App.js）
│       ├── Home.tsx          # 首页（原 Home.js）
│       ├── Login.tsx         # 登录（原 Login.js）
│       ├── Player.tsx        # 播放器（原 Player.js）
│       ├── PlayList.tsx      # 歌单列表（原 PlayList.js）
│       ├── SelectPlaylist.tsx# 收藏歌单弹窗（原 SelectPlaylist.js）
│       ├── store.ts          # Popup 状态（原 store.js）
│       └── theme.ts          # MUI 主题（原 theme.js）
├── assets/                   # 图标等静态资源（icon-128.png 等）
└── docs/
    └── plasmo-mv3-refactor-plan.md  # 本文件
```

---

## 各阶段详细说明

### 阶段 1：初始化 Plasmo 项目结构

**涉及改动：**
- 替换 `package.json`：
  - 移除 webpack 及相关 loader/plugin 依赖
  - 添加 `plasmo` 为 devDependency
  - 升级 React 到 18（Plasmo 默认支持）
  - 在 `manifest` 字段声明扩展元数据（MV3）
- 新增 `tsconfig.json`（Plasmo 要求 TypeScript 或支持 JSX）
- 删除 `webpack.config.js`、`scripts/build.js`、`scripts/webserver.js`、`.babelrc`

**Plasmo manifest 配置示例（在 package.json 中）：**
```json
"manifest": {
  "manifest_version": 3,
  "name": "网易云音乐",
  "permissions": ["storage", "contextMenus", "webRequest", "declarativeNetRequest"],
  "host_permissions": ["https://music.163.com/*", "*://*.kuwo.cn/*", "*://*.migu.cn/*"],
  "commands": { ... },
  "minimum_chrome_version": "109"
}
```

---

### 阶段 2：迁移 manifest 到 MV3

**关键变更点：**

| 旧字段 | 新字段 | 说明 |
|--------|--------|------|
| `manifest_version: 2` | `manifest_version: 3` | — |
| `browser_action` | `action` | MV3 统一为 `action` |
| `background.page` + `persistent: true` | `background.service_worker` | Service Worker 不持久 |
| `permissions: ["webRequestBlocking"]` | 移除，改用 `declarativeNetRequest` | MV3 不允许同步拦截 |
| `content_security_policy: "字符串"` | `content_security_policy: { "extension_pages": "..." }` | MV3 对象格式 |
| `permissions` 中的 URL | 移到 `host_permissions` | MV3 分离 |

---

### 阶段 3：处理 Audio API（最关键的架构变更）

MV3 Service Worker **没有 DOM**，无法使用 `new Audio()`。

**解决方案：Offscreen Document**

Chrome 109+ 支持 `chrome.offscreen.createDocument()`，可以创建一个不可见的 HTML 页面用于操作 DOM（包括 Audio）。

**架构：**
```
Service Worker (background.ts)
    │  chrome.runtime.sendMessage({ topic: "audio", action: "play", src })
    ▼
Offscreen Document (offscreen.ts)  ← new Audio() 在这里
    │  chrome.runtime.sendMessage({ topic: "audioState", ... })
    ▼
Service Worker → chrome.runtime.sendMessage → Popup
```

**Offscreen Document 生命周期管理（background.ts）：**
```typescript
async function ensureOffscreenDocument() {
  const existingContexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
  });
  if (existingContexts.length > 0) return;
  await chrome.offscreen.createDocument({
    url: chrome.runtime.getURL("offscreen.html"),
    reasons: [chrome.offscreen.Reason.AUDIO_PLAYBACK],
    justification: "播放音乐",
  });
}
```

---

### 阶段 4：处理 webRequest 限制

MV3 移除了 `webRequestBlocking`（同步修改请求头），现有 `chrome.js` 中的拦截逻辑需要重写。

**现有拦截逻辑摘要：**
1. 对 `music.163.com` 的请求：修改 `Origin`、`Cookie`（登录时加 `os=pc`）、添加 `X-Real-Ip`、`Referer`
2. 对 `kuwo.cn` 的请求：修改 `Origin`、提取 `kw_token` 添加 `csrf` header、添加 `Referer`
3. 对 `kuwo.cn/mobi` 的请求：修改 `Origin`、添加 `user-agent`、`Referer`
4. 对 `migu.cn` 的请求：修改 `Origin`、添加 `Referer`；响应时添加 `Access-Control-Allow-Origin: *`

**MV3 方案：**
- `declarativeNetRequest`：处理静态可知的规则（如添加固定 `Referer`、`Origin`）
- `chrome.webRequest.onBeforeSendHeaders`（只读）：MV3 中仍可用于监听，但不能修改
- **`chrome.declarativeNetRequest.updateDynamicRules`**：运行时动态更新规则，可处理需要动态值的场景（如 `X-Real-Ip`、`csrf` token）

**注意事项：** `Cookie` header 在 MV3 中无法通过 `declarativeNetRequest` 修改（安全限制）。`Referer`/`Origin` 可以通过 `declarativeNetRequest` 添加。动态 header（如 `X-Real-Ip`、`csrf`）使用 `updateDynamicRules`。

---

### 阶段 5：Popup 迁移

Plasmo popup 只需在 `src/popup.tsx` 默认导出一个 React 组件，无需手动调用 `ReactDOM.render`。

**变更：**
- `src/popup.js` 的 `popupInit().then(() => ReactDOM.render(...))` → 在 `src/popup.tsx` 组件的 `useEffect` 中调用 `popupInit()`
- 文件扩展名 `.js` → `.tsx`（或保持 `.jsx`）
- React 17 的 `ReactDOM.render` → React 18 的 `createRoot`（Plasmo 默认 React 18）

---

### 阶段 6：依赖变更

**移除：**
```
webpack webpack-cli webpack-dev-server
html-webpack-plugin copy-webpack-plugin zip-webpack-plugin
babel-loader babel-preset-react-app @babel/core @babel/preset-*
css-loader style-loader file-loader source-map-loader
react-hot-loader @hot-loader/react-dom
terser-webpack-plugin shelljs
```

**新增：**
```
plasmo           # 框架本体（devDependency）
@types/chrome    # Chrome 扩展类型（devDependency）
react@18         # 升级 React
react-dom@18     # 升级 React DOM
```

**保留：**
```
@mui/material @mui/icons-material @emotion/react @emotion/styled
valtio react-router-dom @fontsource/roboto
@tinyhttp/cookie big-integer buffer crypto-browserify stream-browserify
```

---

### 阶段 7：CI 适配

`.github/workflows/build.yaml` 和 `release.yaml` 中的构建命令需从 `yarn build` 改为 `pnpm build`（Plasmo 默认使用 pnpm），构建产物路径从 `build/` 改为 `build/chrome-mv3-prod/`。

---

## 风险与注意事项

1. **webRequestBlocking 缺失**：部分请求头修改（尤其是 Cookie）在 MV3 中有安全限制，可能导致某些 API 请求失败，需要充分测试登录流程。
2. **Offscreen Document 最低版本**：`chrome.offscreen` API 需要 Chrome 109+，需更新 `minimum_chrome_version`。
3. **Service Worker 不持久**：Service Worker 可能在 30 秒无活动后被终止，需要确保播放状态通过 `chrome.storage` 持久化，Offscreen Document 的音频播放本身可以保持 SW 活跃。
4. **crypto/buffer polyfill**：`api.js` 使用 Node.js 的 `crypto` 和 `Buffer`，Plasmo/Parcel 环境下需确认 polyfill 配置（Plasmo 支持 `browser` field，可在 `package.json` 中配置）。
5. **`input` permission**：原 manifest 中有 `"input"` 权限，MV3 中该权限已废弃，直接移除。

---

## 实施顺序

```
1. 创建分支
2. 初始化 Plasmo 结构（package.json、tsconfig.json）
3. 迁移 utils.js → src/utils.ts
4. 迁移 background/api.js → src/background/api.ts
5. 迁移 background/kuwo.js + migu.js
6. 创建 offscreen.html + offscreen.ts（Audio 播放）
7. 迁移 background/store.js → src/background/store.ts（移除 Audio 逻辑，改为消息到 offscreen）
8. 迁移 background/chrome.js → src/background/chrome.ts（declarativeNetRequest 方案）
9. 创建 src/background.ts 入口
10. 迁移所有 popup 组件（保持 UI 不变）
11. 创建 src/popup.tsx 入口
12. 配置 package.json manifest 字段
13. 构建测试、修复问题
14. 更新 CI 配置
15. 提交 PR
```
