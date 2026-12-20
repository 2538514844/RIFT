# 当前阶段

v0.6.4-edit.15。本轮七阶段和后续反馈已完成本地验收。仓库 G:\RIFT\RIFT，入口 RIFT.html，双击用桌面 Chrome 或 Edge 打开。

## 已经完成

edit.9 至 .15 依次改进全轮廓羽化和拖动、离线识别与框选、双向视频跟踪、图层调整、3D 环绕、运动候选和播放。选标题，点「3D 环绕 → 一键选主体 → 提取并绑定 → 自动跟踪主体」。俯视图八个点塑形。绑定的透明主体遮住远侧字。样片、工程和说明在 G:\RIFT\RIFT-3D-samples，原版样片保留。

## 修改的关键文件

ui/src 的 composite、mask-track、local-cut、motion-cut、layer-panel-ui、orbit-3d、orbit-render、orbit-ui、type-render、editor、video，ui/vendor/subject、build.mjs、RIFT.html。操作见 README.md，验收过程见 PROGRESS.md。

## 测试结果

node build.mjs 连续构建相同。单元 113 项，Chrome 和 Edge 各 62 项全通过。两段 60 fps 对战视频一键选择与手绘交并比 0.9401、0.9331。Follow 一键跟踪 96 帧、Impact 有声双段 192 帧，均重新打开并解码。抽查两份无损帧与画布、两份历史工程 5 帧与原版逐字节相同。

## 未解决的问题

复杂背景、肢体变形或遮挡仍需手修，跟踪记录整体位移、旋转、缩放。无真实 Minecraft 录像样本。复杂片段播放会用 360p 临时画布并可能跳帧，暂停、1:1、对比和导出恢复全尺寸。工程和导出保持 30 fps。

## 下一步操作

本轮到此停止，不推送、不发布。新任务开始时先读 GOAL.md、TASK.md 和此文件，核对实际源码、Git 与测试日志。通用模型和 AI 工具生成仍暂缓。
