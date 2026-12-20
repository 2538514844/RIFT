# 当前阶段
v0.6.4-edit.17，代码已直接推送公开 main 8bb0f94。后续跟踪、自动蒙版和空间锚点调研已记录，不开 PR。
## 已经完成
点击指定、右键排除、小目标、重选与手修。视频可双向分割、丢失透明、再识别、按帧纠正并续算。保留快速跟踪，文字、画布与导出共用轮廓。对照 AE、Mocha、Silhouette、Fusion、Blender 和视频分割公开实现。
## 修改的关键文件
video-matte、video-matte-ui、video-worker、subject-ui、pen-ui、mask-track、render、type-render、ui/vendor/subject、build.mjs、RIFT.html、docs/TRACKING-RESEARCH.md。
## 测试结果
单元 116/116，离线 Chrome 与 Edge 各 63/63，Edge 逐帧跟踪专项通过。BedFight 九帧自动 IoU 均值 0.723，纠正两帧后 0.730，向后续算后 0.725。另一片段第 38 帧重新找到。已实测保存重开和无损 RGB。
## 未解决的问题
挥剑、相似色块和遮挡仍会误选，离场前漏头盔，续算可能覆盖好帧。WebGPU 测试约 14 秒分析 60 个工程帧，CPU 更慢。离线文件约 64 MB。
## 下一步操作
本轮调研结束。若继续开发，建议先验证保护手修区间、近景遮挡排除和独立人物挂点。详见调研报告。原片、标注和临时工程仅在本机。
