# RIFT 会话交接 · 2026-12-19

**当前检查点为 v0.6.4，已完成本轮范围。** 下一个计划项是 0.6.5 AI 工具生成与验证，等待用户单独安排。现有 AI 助手仍为本地规则。0.6.6 管理调试、0.6.7 扩展专项验收也未在本轮开发。

## 换会话怎么接

> 先读 AGENTS.md、RIFT-Next.md 第四节、PROGRESS.md 和 HANDOFF.md。核对 git status、最新提交和标签。保留现有离线界面及已验收剪辑能力。按用户本次指定的版本开发，先写复现步骤再实现，实际测试并记录失败、修复、限制。每版提交、打标签、仅向原私有仓库同步源码，核对本地和远端。最后用中文说明打开哪里、怎么用、如何回退。

实际仓库在工作区内的 RIFT 子目录，以能看到 build.mjs、ui、tests、RIFT.html 的目录为准。根目录 RIFT.html 是生成物，修改 ui/ 后执行 node build.mjs。不要覆盖用户工程，素材和本地样片不入库。历史进度看 [PROGRESS.md](./PROGRESS.md)，验收条件看 [TESTING.md](./TESTING.md)。

## 可回退的版本

| 标签 | 已完成 | 当版实测 |
| --- | --- | --- |
| v0.5.8 · 38f389d | 整段变换、原尺寸取帧、1080p 预览、1:1、PNG + PCM 无损 MOV | 48 项单元，两浏览器各 17 项离线 |
| v0.5.9 · 9f29f72 | 矩形、椭圆和灰度图蒙版，独立调整，黄点连接指定运镜 | 51 项单元，两浏览器各 8 项相关离线 |
| v0.5.10 · 03cc996 | 多轨、复制、独立分割文字、逐帧放大与时间轴高度 | 55 项单元，两浏览器各 22 项离线 |
| v0.6.0 · be3ddbc | 宿主契约、工具草稿与提交隔离 | 60 项单元，两浏览器各 6 项相关离线 |
| v0.6.1 · e77dbf5 | 工具开发规范、离线检查器与示例 | 62 项单元，两浏览器各 1 项样例实测 |
| v0.6.2 · 9408109 | 共用能力、参数、单位、控件和预设校验 | 65 项单元，两浏览器各 5 项相关离线 |
| v0.6.3 · dc91cd0 | 工具组合、嵌套复用、逐步预览、整组应用和撤销 | 70 项单元，两浏览器各 10 项相关离线 |
| v0.6.4 | 工具权限、异常隔离、新旧预设兼容、曲线手势、锁和画质修复 | 80 项单元，Chrome、Edge 各 35 项断网全套，另各完成十分钟导出及 1080p 三格式复核 |

查看前一版可用 `git worktree add --detach ../RIFT-v0.6.3 v0.6.3`，从新目录打开离线版。不要在当前目录强制回退。旧版无法识别新版预设，升级前保留原工具、预设和工程副本。

## 可直接试剪的交付物

1. 双击 RIFT.html，点右侧「工具 → ＋组合 → 试用示例 · 柔和卡点 → 预览」。默认内置工程有一段「路灯下」，片内 27～60 帧，依次减半横移与推近，再提前两帧。可看每步，完整预览后应用，一次 Ctrl+Z 撤销。
2. 仓库上一级的 RIFT-0.6.4-samples 有《追光而行-多轨剪辑示例.rift》、24 秒成片、连线和组合界面截图、185 帧预览与无损对照、使用说明。点左上角工程名「夏夜漫游」→「打开工程文件」选择 .rift，重开停在 185 帧。点「三联画 · 同步运镜」可看三条黄线。第 285～288 帧背景闪黑，405～494 帧圆形画中画。旧的 RIFT-0.5-samples 及原工程不变。
3. 成片为 1920 × 1080、30 fps、720 帧，48 kHz 双声道。FFmpeg 还原第 185 帧无损 MOV 与预览 PNG 的 6,220,800 个 RGB 字节完全相同。Edge 重开样例、应用和撤销整组也得到同一帧。普通 MP4 抽查 10 帧，各帧 RGB 每通道平均绝对误差为 0.103～1.370（满量程 255）。

## 代码入口与下一次开发边界

- [架构](./ARCHITECTURE.md)、[工具接口](./TOOL-API.md)、[开发规范](./TOOL-DEVELOPMENT.md) 分别记录依赖、契约、验收与交付规则。ui/index.html 固定装配。工程最新为 rift-ui/0.5.10，单工具 rift-tool/1，组合 rift-group/1，宿主 rift-host/1，预设新写 rift-preset/2 并兼容读取 /1。
- tool-spec.js 定义能力、范围、步长和单位。tool-group.js 展开自包含的关键帧组合。允许最多 3 层、8 个单工具、24 个参数、64 KiB。背景闪色依赖标记与蒙版，保留独立入口。tool-engine.js 负责计算、生成与校验预设。tool-catalog.js 逐项恢复本机工具。toolbox.js 管理存储与文件。
- 编辑器通过 ToolRuntime.create({singlePreview:true}) 的 stage、commit、discard 使用草稿。计算只接收所需副本，提交重新计算并复核目标和锁。tools.js、group-ui.js、layers-ui.js 管面板，editor.js 只在确认时记一次历史。复用这些入口，不把素材、动态脚本或文件权限给工具。
- curve-ui.js 处理运镜点和滑杆的临时状态。tracks.js 和 edit-model.js 负责关联编辑检查。video.js 在解码和清理同时报错后可继续定位。render.js 将每个场景最近一组文字与阴影绘制到同尺寸独立画布，避免不同跳帧顺序造成无损像素波动。
- 回归时保留 tests/tool-guard、tool-catalog、edit-guard、curves、quality 等用例。0.6.5 的设计只在 [路线图](./RIFT-Next.md) 中，待用户单独提出再开始。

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
node tests/check-tool.cjs examples/smooth-sync.rift-tool.json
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

- 需要额外复验 1080p 三格式时，为每次运行单独指定一个新的临时目录 `$env:RIFT_SAMPLES`，运行 `node --test tests/real-export.e2e.cjs`，结束后 `Remove-Item Env:RIFT_SAMPLES`。默认测试输出为 720p。十分钟用 384 × 216 编号片交替拼接 120 段，导出 720p MOV，两浏览器各核对 18000 帧及 2400 处音频脉冲或静音。
- 用户关心斜边锯齿。此前旧检查图先缩 YUV 再转 RGB 会放大色度台阶，复核时先还原 RGB 再用相同滤镜缩放，比较原尺寸边缘。普通 MP4、MOV、WebM 会压缩颜色，不能宣称完全相同。无损 RGB MOV 要选 1080p，单份暂存 1 GiB，播放器支持有限。工程固定 30 fps。多轨实测不等于满载 4K 能实时播放。
- 版本备份只同步 2538514844/RIFT 私有仓库。核对提交文件列表，提交时同时包含离线入口与文档。常规 Git 网络不可用时，本机已有 node_modules/verify/sync-private.cjs，可先审阅后按单版本标签同步。该助手要求提交时间为 UTC 且远端等于父提交，先核验私有状态和远端，不强推。最后检查远端 main、标签和本地 SHA 一致。
