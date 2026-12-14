# AI 侧边栏切换助手 (AI Sidebar Switcher)

一个轻量、无广告、基于 Manifest V3 的 Chrome 浏览器扩展，支持在 **Chrome 原生侧边栏** 与 **右贴边独立不重载小窗**（配合网页右侧 `AI` 快捷把手）中，一键来回切换主流 AI 网页版，保留登录态且对话状态不刷新。

## 核心特性

- **中美 AI 分组一键切换**：
  - **中国 AI**：Qwen、通义千问、豆包、DeepSeek、Kimi
  - **美国 AI**：ChatGPT (GPT)、Gemini1、Gemini2（两个独立 Gemini 网页版会话，可同时问不同问题）、Grok
- **LRU（容量 = 2）智能缓存秒切**：只预加载与常驻最近使用的 **2 个 AI**（界面亮绿点 `●`），两者间 0 延迟秒切；打开第 3 个 AI 时自动淘汰最久未用的那个，兼顾秒开与低内存占用。
- **双形态 + 原生多标签自动分屏（100% 共享登录态）**：
  - **Chrome 原生侧边栏**：点击工具栏图标或按 `Alt + Q` 打开（同样采用 LRU=2 缓存）。
  - **原生多标签自动分屏小窗 + 悬浮切换胶囊**：点击顶部 `⧉`、点击网页右侧蓝紫 `AI` 把手或按 `Alt + W` / `Alt + S`，会在屏幕右侧自动分屏打开原生 Chrome AI 窗口（不遮挡主屏文字、拖动边界自动磁吸联动缩放）。窗口内只保持最近 2 个原生标签页，**100% 共享 Chrome 登录态绝不掉登录**，右上角悬浮 `AI 切换 ▾` 胶囊可随时一键切换 8 个 AI 或点 `»` 收起挂后台（0 重载）。
- **安全最小化规则**：通过 `declarativeNetRequest` 仅对内置 AI 域名的 `sub_frame` 移除 `X-Frame-Options` 与 `Content-Security-Policy`，不影响正常网页浏览。
- **深色 / 浅色自适应**：自动跟随系统与浏览器主题。

## 快捷键一览

| 快捷键 | 功能 |
| --- | --- |
| `Alt + Q` | 打开 Chrome 原生侧边栏 |
| `Alt + W` | 全局呼出 / 收起右贴边独立 AI 小窗（不重载） |
| `Alt + S` | 在网页内呼出 / 收起右贴边独立 AI 小窗（不重载） |

## 安装方式（开发者模式加载）

1. 克隆或下载本仓库到本地：
   ```bash
   git clone https://github.com/jefferyjfy/ai-sidebar-extension.git
   ```
2. 在 Chrome 地址栏输入 `chrome://extensions/` 并回车。
3. 打开右上角的 **「开发者模式」** 开关。
4. 点击左上角 **「加载已解压的扩展程序」**，选择本仓库文件夹。
5. 点击 Chrome 右上角拼图图标，将 **「AI 侧边栏切换助手」** 固定到工具栏即可使用。

> 提示：若某个 AI 首次在侧边栏内需要登录，可点击顶部栏右侧的 `↗`（在新标签页打开）完成登录后，回到侧边栏点击 `↻` 刷新即可。

## 自定义增删 AI 网址

如需增删内置 AI 网站，只需修改以下 3 处：
1. `sidepanel.js` 中的 `AI_PROVIDERS` 数组
2. `manifest.json` 中的 `host_permissions`
3. `rules.json` 中的 `requestDomains`

修改后在 `chrome://extensions/` 点击扩展卡片右下角的刷新按钮即可生效。

## License

[MIT](./LICENSE)

