# 当前阶段

本地版 `v0.6.4-edit.27` 已完成轻量 2.5D 锚点 V1 第一步。打开工作区 `../RIFT-Anchor-V1/RIFT-wall.mp4` 或 `index.html`。后端、独立预览、[协议与复现](docs/ANCHOR-V1.md)已验证，尚未接主编辑器。当前状态见 [STATUS.md](STATUS.md)。

## 历史交接 · edit.26

本地版 `v0.6.4-edit.26` 已封板抠图 V1。新建视频主体默认用 B，遇到遮挡缺口走手动精修和双向传播。后续以 [STATUS.md](STATUS.md) 为准，保留下方历史记录供查阅。

## 历史交接 · edit.25

2026-12-22 · 本地版 `v0.6.4-edit.25`。视频新建主体时可以在框选前选「边缘 A/B 对比」，完成后点 A 或 B 切换，只保存选择的单层结果。默认精修、跟踪和检测保持原样。工作区打开 `../RIFT-Edge-25/index.html` 比较同一段 3 秒近战。操作和限制见[本机说明](desktop/README.md)，验证见[进度](PROGRESS.md)。仅本地提交和标签。

## 历史交接 · edit.24

2026-12-22 · 本地版 `v0.6.4-edit.24`。抠像算法停在 edit.23，剪辑界面已接入主体曲线。回退点 `3c49fcf`。未推送或发布。编辑器、面板和数据说明见 [README](README.md)、[架构](ARCHITECTURE.md) 和 [测试清单](TESTING.md)。

用 `RIFT-Local.exe` 或桌面 Chrome、Edge 打开 `RIFT.html`，点击左上角工程名打开工作区 `../RIFT-Curves-24/主体曲线-卡点示例.rift`。停在第 54 帧，点「编辑主体曲线」，选择发光或描边。曲线拖动和试播用已有蒙版，连续帧跟踪与局部重算仍走原来的分析入口。示例含本机原片，不随代码入库。

## 历史交接 · edit.23

2026-12-22 · 视频抠像专项进入收尾。验收版本 `v0.6.4-edit.23`（2fa25a0），冻结对照为 `v0.6.4-edit.19`（de302ef）和 `v0.6.4-edit.22`（ce945dd），功能回退点 `v0.6.4-edit.23-rc1`（591fde7）。用户本次授权同步 GitHub 主分支与当前版本标签。原片、工程、演示视频及本机依赖仍留在本地。禁止以测试片名、颜色、帧号、坐标做识别规则。

## 查看本轮结果

- 工作区打开 `../RIFT-Matte-23/index.html`。先看 `movies/overview.mp4`，点击「PVP 第 140 帧」拖动分界检查原图和蒙版，再看第 112 帧、手持方块第 46 帧、骑车、柔道和喷罐。页面支持直接播放 `mp4/` 下的棋盘格、黑白蒙版、黑底与特效预览，透明原件保留在 `exports/`。
- 双击 `RIFT-Local.exe`，点击工程名，打开 `projects/pvp.rift`、`rider.rift` 或 `held-block.rift`。选主体层，编辑蒙版，在高级调整中切换附属物。用「取前景色」「取背景色」和「相连找回」修正漏选。修改前确认当前编辑层和传播范围。手工示例另见 `held-block-sampled.rift` 与 `held-block-propagated.rift`，后者含独立第五层。离线页可播放、手工编辑与导出。模型分析、重新识别及传播使用本机版。
- [结果和限制](docs/VIDEO-MATTE-RESULTS.md)、[调研](docs/FOREGROUND-RESEARCH.md)、[复测](docs/VIDEO-MATTE-CHECKS.md)、[任务](TASK.md)及[测试记录](TESTING.md)。手工辅助与单框结果分列。当前恢复只用局部的颜色、纹理、运动与位置。头盔测试区仍为 69.69%，手持方块有腿部缺失，镜像和换纹理的经过物、动画背景、马术与多人场景仍会误判。若继续，优先检查可见对象归属、重分割误删与时间稳定性。

## 本机状态

- `node_modules/verify/vos/batch2/phase22/fullbatch.log` 已到 END。原 `locked22`、`final22`、`new` 保留。新目录 `phase23` 内 `unseen.log`、`finalqueue.log`、`fxdecode.log`、`hands.log`、`hostfix2.log`、`reopen.log`、`videoaudit.log` 均已结束。初次宿主日志和 OpenCV 不支持 PNG MOV 的错误为历史记录。使用最终宿主 JSON 的 pass、FFmpeg 回读和画面作结论。不要重启已完成的队列或覆盖冻结产物。
- 36 组中 7 组完整运行，29 组只回放末阶段。当前四段留出已查看，后续研发要另封存未观察组。补充 MP4 后校验清单共 692 项，重放代码和脱敏 CSV 在仓库。保留硬件约束，串行运行重负荷任务，详细日志写本地文件。其他依赖抠像的功能暂缓。

# 历史交接 · edit.19

2026-12-21 · 本地版 `v0.6.4-edit.19` 完成附属物与智能精修工作流，并按最新要求统一实测、记录后暂停。保留 `v0.6.4-edit.18`（`d1c876c`）的算法与测试结果。不要针对某一帧、图像或标记坐标调参。仅本地提交和标签，不推送、不发布、不上传素材。

## 使用

- 双击项目根目录的 `RIFT-Local.exe`，导入静图或 30/60 fps 视频，在蒙版页框选。默认自动精修并合成物件。用「查看原始」比较同一次识别的初始值和自动值。用「高级调整」检查物件，调整画笔、取色、保护，局部重算或重新识别，再向前后传播。
- 本机实测入口为工作区内的 `../RIFT-Subject-Batch5/index.html`。点击编辑器左上角工程名 → 打开工程文件，打开同目录下的 `RIFT-Auto.rift`。选主体层 → 编辑蒙版 → 智能精修与附属物。用「段内帧」定位 94、99、108 和 140。真实手持另见 `RIFT-Block.rift` 和 `RIFT-Block-Manual.rift` 的第 36 帧。全部文件在本机，清单见交付目录 `SHA256SUMS.txt`。
- [本机说明](desktop/README.md)含基础环境和可选增强包。宿主按原片解码，模型分析在独立进程完成。离线 [RIFT.html](RIFT.html) 支持重开、播放、手工编辑与导出。模型重算、重识别和传播需本机版。工程保存原素材和分层精修记录，调强度无需重新推理。

## 已验证的边界

- 一次框选、独立附属物、局部修正、保护、双向传播、撤销、旧工程重算、连续播放和真实无损输出已贯通。标准片段单框在 GTX 1660 6 GiB 用时 707.820 秒，1080p60 共 240 帧。交付的 21 份工程均在 Chrome 和 Edge 验证离线重开。
- 标准片段第 94、108 帧敌方木剑标记覆盖 94.38%、96.21%。第 99 帧旁置方块 0%。第 140 帧第一视角武器误选 2.94%，上方可见区域只保留 60.62%。遮挡起框另有第 154 帧同色背景误选。
- 同一方块三种合成外观的旁置与手持可以区分，镜像缩放、替换纹理的滑过误选 81.35%、60.08%。独立真实方块段 8 帧局部标记自动保留 61.40%，独立层 0%，重识别一笔传播后合成 94.19%。工具段蓝柱、动画喷罐和插画 B01 仍有重大误差。不能将编辑流程通过视为全场景画质达标。

## 复核与资料

- [当前任务](TASK.md)、[进度](PROGRESS.md)、[验收报告](docs/REFINE-RESULTS.md)、[复测步骤](docs/REFINE-CHECKS.md)和[编辑器实测命令](TESTING.md#edit19-智能精修和附属物)。
- 71 项自动结果见 [refine19.csv](research/subject/refine19.csv)，187 行明细见 [refine19-regions.csv](research/subject/refine19-regions.csv)。手工修正单列。输入和自动分析文件摘要在 [subject-refine-cases.json](tests/subject-refine-cases.json)。本轮独立组预测已经完成并查看，今后针对结果开发时另用未见样本。
- 原始资料在本机 `node_modules/verify/vos/batch2` 下，edit.18 在 `phase20`，edit.19 在 `phase21`。开发与独立的封存目录分别为 `phase21/accept3`、`phase21/accept4`。本机测试宿主记录在 `desktop/.build`。不要覆盖已封存的预测和标记。
