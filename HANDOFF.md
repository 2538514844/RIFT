# 当前阶段

本轮七阶段和综合验收已完成。仓库 G:\RIFT\RIFT，基准 v0.6.4。按 GOAL.md、TASK.md 顺序继续，仅本地提交和标签。

## 已经完成

本地标签 v0.6.4-edit.1 至 .7 分别覆盖曲线、定格与时间控制、主体蒙版、合成、运动、空间文字和组合复用。综合验收回退点 v0.6.4-edit.8。双击 RIFT.html 离线运行。仓库外 G:\RIFT\RIFT-Mix-samples 中有 Impact.rift、Impact.mp4、Impact.rift-tool.json、拼图和使用说明。

## 修改的关键文件

ui/src 下的 curves、time-map、mask、local-cut、scene-fx、stack-render、motion-render、typography、type-render、layer-group、tool-runtime 及各对应界面。实剪见 tests/mix-media.cjs、tests/mix-workflow.cjs，逐项结果见 PROGRESS.md。

## 测试结果

node build.mjs 两次一致，103 项单元、Chrome 与 Edge 各 52 项断网全套通过，零跳过。原 44 个测试文件未动。旧示例第 185 帧和历史 PNG 完全一致。Edge 单独从头实剪、保存重开、无损逐字节及 1080p MP4 导出验证通过，192 帧、每声道 307200 个采样。

## 未解决的问题

工程和输出保持 30 fps。点选分割使用本机图割，实测原创方块人物与杯子，未测真实游戏录像。重特效不保证实时。两款浏览器同时进行高负载任务时出现过两次采样异常，单独复验通过，原因未定。组合最多 12 层、24 参数、64 KiB，应用需空余轨道。

## 下一步操作

本轮到此停止。AI 工具生成、通用模型、完整 60 fps 工程与输出均未启动。仓库已公开，未推送或发布。
