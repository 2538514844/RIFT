# 当前阶段

v0.6.4-edit.14，复杂对战视频的一键主体选择。正在做整体验收。

## 已经完成

保留 .9 至 .13 的全边缘羽化、拖动草稿、单图识别、框选、跟踪、图层、3D 环绕。视频和定格一键选择加入相邻源帧分析。自动优先显示可靠的较大运动主体，另一候选可一键切换，切换支持撤销。

## 修改的关键文件

ui/src/motion-cut.js、pen-ui.js、subject-ui.js、mask-ui.js、ui/select-worker.mjs、build.mjs、ui/index.html、tests/action-workflow.cjs、motion-cut.test.cjs，RIFT.html。

## 测试结果

node build.mjs、113 项单元和 9 项专项通过。Dusk 与 Frost 第 36 帧一键识别与手绘区域交并比 0.9401、0.9331。切换、关闭模型、定格、离线重开、无损逐字节通过。旧工程抽查与两段成片实测见 PROGRESS.md。

## 未解决的问题

运动分割受相机剧烈运动、低对比和遮挡影响，可能需要框选或涂抹。跟踪只解算整体相似变换。无真实 Minecraft 录像样本。自制画面原片 60 fps，工程与输出 30 fps。

## 下一步操作

检查两浏览器完整回归、旧样例与新成片，完成说明和交接。保持纯本地。
