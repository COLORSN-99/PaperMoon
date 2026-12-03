<p align="center">
  <img src="./assets/logo.png" width="160" alt="PaperMoon Lord Logres Logo" />
</p>

<h1 align="center">PaperMoon</h1>

<p align="center">
  简体中文 | <a href="./README.en.md">English</a> | <a href="./README.ja.md">日本語</a>
</p>

**PaperMoon** 是一款面向 macOS（Apple Silicon / Intel）原生构建的《Fate/Grand Order》（FGO）ADB 后台自动化控制台，基于 **Tauri v2 + React 19 + TypeScript + Rust** 开发。

应用通过纯 ADB 内存流式抓屏和触控注入驱动模拟器，后台挂机时不占用 Mac 鼠标，也不抢夺前台窗口焦点。界面采用电光钴蓝（浅色）与午夜钴蓝（深色）双主题设计，将高频操作留在主面板，低频参数统一收进二级抽屉。

---

## 具体功能

### 1. 自动刷本编排
- **编队与站位管理**：对应游戏内 1 至 6 号位与助战位，支持中文名、日文名及常用别称（如 `C呆`、`杀狐`、`奥伯龙`、`大英雄`、`陈宫`、`水伊吹`、`汇呆`）模糊检索。
- **三面行动轴（Wave 1 / 2 / 3）**：支持按顺序编排从者技能、单体指定目标、多选分支技能、御主技能、换人服（Order Change，自动追踪前排在场从者变更）及令咒充能/回血。
- **自爆与献祭退场追踪**：自动处理阿拉什、陈宫等献祭离场与战续状态判定，正确接管替补从者上场后的技能位。
- **宝具连携与补刀出牌**：支持读取 NP 充能状态、设定宝具释放顺序，以及按红/蓝/绿卡与职阶克制红标实时识图选牌补刀。
- **体力与循环控制**：支持指定周回次数、活动礼装掉落满指定张数停刷、金/银/铜/蓝苹果与圣晶石自动补体、清空最后一管自然体力及连续出击。
- **开箱模板与导入导出**：内置 3 套常见 3T 预设，支持 JSON 脚本导入、导出与副本保存。

### 2. 智能助战筛选
- 覆盖全部 10 个职阶页签（`ALL`、七骑、`Extra`、`Mix`），适配主线关卡推荐助战按钮右偏位置。
- 提供 4 种匹配策略：秒选首位、仅匹配从者、仅匹配礼装、从者与礼装双重匹配。
- 支持满破礼装绿星（MLB）检测、主动技能 `10/10/10` 校验、国服 5 个被动技能（Append 1-5）练度校验、仅限好友与刷新冷却重试。

### 3. 模拟器连接与识图工作台
- 自动探测本机 MuMu 模拟器 Pro 内置 `adb`、Homebrew `android-platform-tools` 及 Android SDK 路径，支持 `127.0.0.1:16384` 等常用端口快捷连接。
- 采用 `adb exec-out screencap -p` 纯内存抓屏，不向模拟器写入临时截图文件。
- 支持实时画面预览、90° 画面旋转校正、异形屏黑边自动裁剪与 16:9 坐标归一化。
- 内置交互式鼠标框选工具，可直接在抓屏画面上截取从者头像或活动礼装模板入库。
- 内置免模拟器演练沙盒（`mock://fgo-sim`），不启动模拟器也能体验完整编排与执行流程。

### 4. 摸兔兔（无限池）与搓丸子（友情池 / 礼装合成）
- **摸兔兔无限池**：支持自动高速十连/百连、识别空池后自动重置、礼物盒满仓自动停机。
- **搓丸子流水线**：支持友情池自动十连抽卡，以及概念礼装经验丸子（CE Bomb）的长按拖拽多行框选批量合成。

### 5. 素材掉率查询与从者图鉴
- 内置国服常用铜/银/金素材最优 Free 本掉率与 AP 效率速查。
- 支持一键从 Atlas Academy CN 接口在线同步全量最新国服从者数据。

### 6. 系统设置与免解压更新包
- 支持首次进本调速、操作间隔调节、伪断线重连、闪退重启与拟人化随机点击偏移。
- 支持直接导入或打包导出 `.zip` 格式的脚本预设与礼装模板补丁包，无需手动解压。

---

## 下载方式

### 方式一：直接下载安装包（推荐）
1. 前往本仓库的 [Releases](https://github.com/COLORSN-99/PaperMoon/releases) 页面，下载最新版 `PaperMoon_<版本号>_aarch64.dmg`（Apple Silicon）或 `x64.dmg`（Intel）。
2. 双击 `.dmg` 并将 `PaperMoon.app` 拖入「应用程序」目录。
3. 如首次打开提示「已损坏」或「无法验证开发者」（因个人构建未经过 Apple 公证），在终端执行以下命令清除隔离属性后重新打开：
   ```bash
   xattr -cr /Applications/PaperMoon.app
   ```

### 方式二：从源码本地构建
```bash
git clone https://github.com/COLORSN-99/PaperMoon.git
cd PaperMoon
pnpm install
pnpm release
```
构建完成后，正式版安装包位于 `src-tauri/target/release/bundle/macos/PaperMoon.app` 与 `src-tauri/target/release/bundle/dmg/`。

---

## 快速上手指南

1. **准备 ADB 环境**
   - 如果使用 **MuMu 模拟器 Pro**，程序会自动识别其内置 `adb`，无需额外安装。
   - 若使用其他 Android 模拟器，建议先通过 Homebrew 安装官方工具：
     ```bash
     brew install --cask android-platform-tools
     ```
2. **连接设备或开启沙盒**
   - 打开应用后进入左侧「模拟器与识图」，在模拟器设置中开启 ADB 调试，填入端口（MuMu Pro 默认常见为 `127.0.0.1:16384`）并点击连接。
   - 如果只想先试跑流程，可直接切换到内置沙盒设备 `mock://fgo-sim`。
3. **测试抓屏与截取礼装模板**
   - 点击「测试抓屏」确认画面方向正常（如画面倒置或竖屏，点击「旋转」调整至 90° 正确横屏）。
   - 需要刷特定活动礼装或助战从者时，在实时画面上直接框选头像或礼装区域保存为模板，再前往「智能助战筛选」选用。
4. **编排剧本并启动**
   - 进入「自动刷本编排」，选择内置 3T 模板或按 1-6 号位编排自己的队伍和 Wave 1/2/3 技能轴，点击「保存预设」。
   - 确认 FGO 游戏内战斗菜单已关闭「战斗中语音字幕显示」（避免底部字幕遮挡 NP 条）。
   - 点击顶部右上角「启动刷本」，可在底部终端栏实时查看状态机日志。

---

## 二次开发指南

### 环境要求
- macOS（建议 13 及以上）
- Node.js >= 20 与 `pnpm`
- Rust 工具链（`rustup` / `cargo`）

### 常用开发命令

| 命令 | 说明 |
| --- | --- |
| `pnpm dev:app` | 启动独立开发版 `PaperMoon Dev.app`（`com.papermoon.app.dev`，数据目录与正式版隔离）。修改 `src/` 仅触发 Vite 热更新，不重打开发包；修改 `src-tauri/` 时自动增量编译并重启开发包。 |
| `pnpm dev:app:ui` | 启动开发版桌面应用并仅保留前端热更新，不监听 Rust 源码变动。 |
| `pnpm dev:web` | 仅启动前端 Vite 服务（`http://127.0.0.1:1421`，在浏览器中使用内置 Mock 数据调试界面）。 |
| `pnpm release` | 构建正式发行版 `.app` 与 `.dmg` 安装包。 |
| `pnpm build` | 执行 TypeScript 类型检查与前端生产构建。 |
| `pnpm test` | 运行前端 Vitest 单元测试。 |
| `cargo test --manifest-path src-tauri/Cargo.toml` | 运行 Rust 后端单元测试。 |

### 项目目录结构

```text
PaperMoon/
├── src/                        # React 19 + TypeScript 前端界面
│   ├── App.tsx                 # 应用主外壳、侧栏导航与全局状态
│   ├── bridge.ts               # Tauri IPC 调用封装与浏览器 Mock 回退
│   ├── types.ts                # 前后端共享领域类型定义
│   ├── theme.ts                # 浅色 / 深色主题状态管理
│   ├── themes/hermes-theme.css # Astryx 自定义双主题变量与材质 Token
│   ├── index.css               # 纹理图层、硬件切换条与全局样式
│   └── components/             # 7 大业务面板、顶部控制栏、线刻舞台板与终端日志栏
├── src-tauri/                  # Rust + Tauri v2 后端引擎
│   ├── tauri.conf.json         # 正式版应用配置
│   ├── tauri.dev.conf.json     # 开发版隔离配置（直连本地 Vite 热更新）
│   └── src/
│       ├── lib.rs              # Tauri 应用入口与 28 个前后端命令注册
│       ├── adb.rs              # ADB 设备发现、内存抓屏、触控注入与沙盒实现
│       ├── vision.rs           # 16:9 坐标归一化、HSV 色卡/绿星/NP 检测与模板匹配
│       ├── engine.rs           # 刷本、助战、无限池、友情池与搓丸子状态机
│       ├── storage.rs          # 预设、模板与配置的本地持久化（开发/正式版目录隔离）
│       ├── data.rs             # 内置从者、魔术礼装与素材掉率静态数据
│       └── models.rs           # 后端数据结构定义
└── scripts/
    └── dev-desktop.mjs         # 前后端分流热更新与自动增量重打守护脚本
```

### 常见扩展入口
- **新增或调整界面样式**：所有主题色、圆角与表面材质变量集中在 `src/themes/hermes-theme.css`，纹理类集中在 `src/index.css`，基础控件优先使用 `@astryxdesign/core`。
- **新增前后端能力**：在 `src-tauri/src/lib.rs` 注册新的 `#[tauri::command]` 函数并在 `src/bridge.ts` 补齐对应的前端调用与非 Tauri 环境降级返回。
- **扩展识图或自动化逻辑**：图像识别规则在 `src-tauri/src/vision.rs`，主循环状态机与容错策略在 `src-tauri/src/engine.rs`。

---

## 说明与协议

- 本项目仅面向个人学习与 macOS 桌面自动化技术研究，请合理使用并自行遵守相关游戏的服务条款。
- 开源协议：[MIT](./LICENSE)。
