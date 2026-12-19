# 当前阶段

第一阶段 · 专业关键帧与曲线。仓库 G:\RIFT\RIFT，基准 v0.6.4。按 GOAL.md、TASK.md 顺序继续，仅本地提交和标签。

## 已经完成

逐段插值、贝塞尔自由手柄、联动与断开、过冲与回弹、多选同移、单段和整条复制、预设、锚点已接入预览和输出。旧工程保留原公式，裁剪与分割用精确细分。

## 修改的关键文件

curves、model、edit-model、curve-ui、curve-presets-ui、geometry、placement-ui、canvas-ui、inspector-ui、keyframes、tool-runtime、tests/segments

## 测试结果

node build.mjs 成功。83 项单元、Chrome 断网全套 36 项通过。末次画布把手按锚点计算后 Edge 相关 5 项通过。FFmpeg 核对 269 帧 1080p 无损 MOV 全部 RGB 与预览一致。命令和验收见 TESTING.md。详细日志在本机 node_modules/verify。

## 未解决的问题

自定义控制点受属性范围限制。整条粘贴限定同一属性，预设在浏览器本地。固定 30 fps。

## 下一步操作

第二阶段，定格、源时间映射、音频、60 fps 输入。
