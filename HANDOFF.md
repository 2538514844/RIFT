# RIFT 会话交接 · 2026-12-19

**当前检查点为 v0.6.1。下一步从 0.6.2 开始，完成到 0.6.4 并整体验收。** 这是会话压缩前的快照。若 Git 已有更新，以最新的 [PROGRESS.md](./PROGRESS.md) 和实际代码为准。

## 续接任务

> 读 AGENTS.md、RIFT-Next.md、PROGRESS.md 和本交接。核对 git status 和标签。从最早未完成的版本继续，先写复现用例，完成 0.6.2、0.6.3、0.6.4 和全项目回归。保留现有单页离线界面与已验收的剪辑能力。每版实测、更新文档、提交打标签并同步原私有 GitHub。0.6.5 的 AI 工具生成单独作为下一项，不在本轮实现。最后用简体中文简要告诉用户如何操作、验证结果和已知限制。

实际仓库为工作区内的 RIFT 子目录，以能看到 build.mjs、ui、tests、RIFT.html 的目录为准。根目录 RIFT.html 是生成物，修改 ui/ 后执行 node build.mjs。旧版历史在 Git 标签。不要覆盖用户工程、样片或上传素材。

## 已完成与证据

| 回退点 | 已实现 | 实测 |
| --- | --- | --- |
| v0.5.8 · 38f389d | 画面、文字、叠画变换，原尺寸取帧，预览 1080p 和 1:1，PNG + PCM 无损 MOV | 48 项单元，Chrome、Edge 各 17 项离线。旋转编号片第 90、120、125 帧无损解码和预览逐字节一致 |
| v0.5.9 · 9f29f72 | 矩形、椭圆和灰度图蒙版，可独立变换、反选、羽化，拖黄点连接指定运镜 | 51 项单元，两个浏览器各 8 项相关测试，独立解码合成结果 |
| v0.5.10 · 03cc996 | 增减、改名、重排画面、音乐和文字轨道。复制、独立分割文字、逐帧缩放与时间轴高度 | 55 项单元，两个浏览器各 22 项完整离线回归。三路视频、三条配乐加原声、双文字轨，九轨布局和 17991 帧定位 |
| v0.6.0 · be3ddbc | 模块审查，rift-host/1，草稿与提交隔离，独立运镜按 ID 定位 | 60 项单元，两个浏览器各 6 项相关回归 |
| v0.6.1 | 工具开发规范、工作规则、本地定义检查器和柔和推近样例 | 62 项单元，Chrome 和 Edge 各通过一项新样例离线导入、预览、取消、应用、撤销、重开 |

上表中各版的测试范围不同。**0.6.4 全量回归和新版十分钟完整导出尚未执行**。逐版命令、故障与限制记在 [开发进度](./PROGRESS.md)。旧版十分钟长测的结果不能替代新版验收。

## 剩余工作和代码入口

原八段计划已按用户截图完整写入 [RIFT-Next.md](./RIFT-Next.md) 第四节。验收条件写在 [TESTING.md](./TESTING.md)。以下为建议实现顺序。

1. **0.6.2 统一基础能力与参数系统。** 从 ui/src/tool-engine.js 的 check、checkValues、axesOf、defaults、动作参数范围开始。核对 model.js 的 PARAMS、tools.js 的单位和控件、layers-ui.js 的背景参数、toolbox.js 的预设校验。抽取一份可在 Node 和离线版共用的能力与参数规则。保留旧定义，边界、错误类型、步长、未知字段和默认值逐项测试。
2. **0.6.3 工具组合、嵌套与复用。** 先规定可携带、可校验的声明格式与嵌套上限。实现顺序预览、复用、整组提交和一次撤销。先测结果等于单步执行，再测中途失败、取消、循环和深度上限。保留旧工具校验，特别是 tests/tools.test.cjs 对旧格式未知版本和越权的拒绝。示例需能从工具面板导入、另存和复用。
3. **0.6.4 工具权限、异常隔离与版本兼容。** 复核组合内每步和整体权限，隔离损坏的本地工具、异常与无效预设。检查旧草稿、切换工程、锁、越权与失败后继续编辑。做全项目调试、完整断网回归、旧工程重开和导出独立解码。最后保留可编辑演示工程、短片及界面截图，素材只留在仓库外。
4. 保留用户已确认的范围。0.6.5 AI 工具生成与验证流程、0.6.6 管理调试、0.6.7 扩展性专项验收都在后续。现有本地 AI 演示规则继续保留。

**稳定边界**见 [ARCHITECTURE.md](./ARCHITECTURE.md)、[TOOL-API.md](./TOOL-API.md)、[TOOL-DEVELOPMENT.md](./TOOL-DEVELOPMENT.md)。工具通过 ToolRuntime.create() 的 stage、commit、discard 运行。面板 tools.js 与 layers-ui.js 管临时态，editor.js 负责一次确认和历史。先复用现有模块，避免并行维护第二套规则。工程 schema、工具 schema、预设 schema 和软件版本各自独立。目前最新工程格式为 rift-ui/0.5.10。

## 本机复测

在仓库内用 PowerShell 和 Node 24。以下命令使用本机已存在的 Playwright 和 FFmpeg。干净机器的准备方式见 TESTING.md。开发中可只跑相关文件，交付前再跑完整套件。

```powershell
git status --short --branch
git log -6 --oneline --decorate
$env:NODE_PATH="$env:USERPROFILE\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\node_modules"
$env:RIFT_FFMPEG=(Resolve-Path node_modules/verify/node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe).Path
$env:RIFT_FFPROBE=(Resolve-Path node_modules/verify/node_modules/@ffprobe-installer/win32-x64/ffprobe.exe).Path
node build.mjs
node tests/check-tool.cjs examples/soft-zoom.rift-tool.json
node --test tests/*.test.cjs
if (!(Test-Path node_modules/verify/cards/ready)) { node tests/fixtures.cjs }
Remove-Item Env:RIFT_BROWSER -ErrorAction SilentlyContinue
node --test --test-concurrency=3 tests/*.e2e.cjs
node --test tests/long-export.cjs
$env:RIFT_BROWSER='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
node --test --test-concurrency=3 tests/*.e2e.cjs
node --test tests/long-export.cjs
git diff --check
```

- 本机仓库上一级的 RIFT-0.5-samples 内有旧的《夏夜漫游-剪辑示例.rift》。另一个目录 RIFT-0.6.4-samples 目前只放画质对比图、原帧和 36 帧样片，目录名不代表 0.6.4 已完成。新演示另存，保留原文件。
- 用户关心斜边锯齿。此前旧检查图先缩 YUV 再转 RGB 会放大色度台阶，复核时先还原 RGB 再用相同滤镜缩放，比较原尺寸边缘。普通 MP4、MOV、WebM 会压缩颜色，不能宣称完全相同。无损 RGB MOV 要选 1080p，单份暂存 1 GiB，播放器支持有限。工程固定 30 fps。多轨实测不等于满载 4K 能实时播放。
- 版本备份只同步 2538514844/RIFT 私有仓库。核对提交文件列表，提交时同时包含离线入口与文档。常规 Git 网络不可用时，本机已有 node_modules/verify/sync-private.cjs，可先审阅后按单版本标签同步。该助手要求提交时间为 UTC 且远端等于父提交，先核验私有状态和远端，不强推。最后检查远端 main、标签和本地 SHA 一致。
