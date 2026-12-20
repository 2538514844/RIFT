# 当前阶段

v0.6.4-edit.8 后续反馈，主体选择。

## 已经完成

edit.9 改进羽化和拖动。edit.10 内置离线 U²-Netp，整图一键选主体、框选图割、连续划过前景或背景、画笔修正和取消均可用。

## 修改的关键文件

build.mjs、ui/vendor/subject、ui/subject-worker.mjs、ui/src 下的 subject-ui、local-cut、mask-ui、pen-ui，tests/subject.*。

## 测试结果

node build.mjs；Chrome 原有相关 7 项及新增 4 项通过，补缝后 Edge 新增 4 项通过。一键选方块人物和杯子的 IoU 为 0.9884、0.9030，关闭模型后一次框选方块人物 0.9865。保存重开及 FFmpeg 无损通过。

## 未解决的问题

复杂游戏场景可能选中发光武器，可改用框选再修正。单文件约 11.7 MB。自动跟踪、图层调整和 3D 环绕待做。

## 下一步操作

跟踪视频中的运动主体，保留原有手工形状帧与运镜跟随。仅本地提交。
