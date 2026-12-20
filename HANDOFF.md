# 当前阶段
v0.6.4-edit.17 之后的通用主体提取。第一批单帧实验与论文调研已完成。目标仍是一次单击提取完整可见人物，允许本机后台分析 5～10 分钟。
## 已经完成
真实 BedFight 测试片上运行 SAM 2.1 Base+、Large 和 Semantic-SAM。实验多尺度裁切、自动补点、候选复核和二值透明 PNG。阅读 Background Matting V2，验证候选分歧可帮助定位错误。编辑器仍为 edit.17，原有发光、描边和遮挡继续复用主体层。
## 修改的关键文件
research/subject/README.md、run_sam.py、probe.py、rank.py、measure.py、test_subject.py、docs/SUBJECT-PLAN.md、TESTING.md、TASK.md、PROGRESS.md。
## 测试结果
9 帧 12 次独立单击，三款最高分均值 0.470、0.475、0.597。Base+、Large 自动复核后 0.676、0.679，Large 按最大面积 0.713。GTX 1660 新图首点中位 2.073、3.620 秒。实验 6/6，CPU 与 CUDA 的 24 个选择 IoU 一致，PNG 原色核对通过。node build.mjs 通过，RIFT.html 未变。样例和 CSV 在仓库同级 RIFT-Subject-Batch1。
## 未解决的问题
Base+ 点手臂从 0.064 提至 0.915，点腿退步。第 25 帧遮挡时误选剑和手。Base+ 选区覆盖 91.7% 错分像素只反映定位能力。论文需要空背景，未运行原模型。新算法尚未验证视频传播、真实透明度和跨题材泛化，未接编辑器。
## 下一步操作
按 TASK.md 和 docs/SUBJECT-PLAN.md 保留单击验收标准。先用邻近清晰帧和双向传播纠正遮挡，再测无空背景的局部精修。测试数据和独立 CUDA 依赖留在 node_modules/verify/vos/batch1。
