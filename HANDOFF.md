# 当前阶段

第三阶段 · 主体提取与蒙版。仓库 G:\RIFT\RIFT，基准 v0.6.4。按 GOAL.md、TASK.md 顺序继续，仅本地提交和标签。

## 已经完成

钢笔、画笔、擦除、边缘扩缩和羽化、形状帧、提取透明主体或分离主体背景、跨层复用与本机交互图割均接入存档和输出。

## 修改的关键文件

mask、mask-ui、pen-ui、local-cut、composite、render、model、edit-model、tests/contour、tests/local-cut、tests/subject-card

## 测试结果

构建成功，90 项单元、Chrome 断网全套 39 项、Edge 相关 4 项全过。手动与本机点选的无损 RGB 均与预览一致。命令和验收见 TESTING.md。详细日志在本机 node_modules/verify。

## 未解决的问题

训练样本来自当前帧，分割分辨率长边至多 512。使用原创方块人和杯子测试图，未验证实际 Minecraft 游戏录像、发丝与复杂遮挡。手工修正笔触在形状帧间保持，等点数轮廓插值。

## 下一步操作

第四阶段图层自由排序、遮罩、黑框、可动画特效栈、调整层与混合。
