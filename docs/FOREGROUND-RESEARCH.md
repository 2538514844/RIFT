# 可见前景恢复实验

## 公开资料与设计取舍

- [Photoshop 色彩范围](https://helpx.adobe.com/photoshop/using/selecting-color-range-image.html) 支持多点采样、颜色容差和局部范围。RIFT 在原片取色，容差控制 RGB 距离，笔刷直径控制空间范围。把背景和前景都交给笔刷，冲突时不自动填色。相近色可以分布在多个位置，因此还需要指定连通起点。
- [After Effects Roto Brush 与 Refine Matte](https://helpx.adobe.com/after-effects/using/roto-brush-refine-matte.html) 区分基准帧、传播区间、首次出错处的纠正、冻结、减少边缘抖动和去污染。静止边缘和移动物体需要不同的时间权重。RIFT 保存每帧原始与自动蒙版和人工覆盖，只有相邻观测都可信才调整软边。精修结果不写回跟踪器。
- [Resolve 调色](https://www.blackmagicdesign.com/products/davinciresolve/color) 介绍吸管和色相、饱和度、亮度限定器。[Magic Mask](https://www.blackmagicdesign.com/products/davinciresolve/whatsnew) 将选择、跟踪和缓存遮罩分开。RIFT 继续使用同一份可编辑分层结果做合成和特效。这些是公开工作流。没有假设任何商用产品使用下述算法。
- [Bayesian Matting](https://grail.cs.washington.edu/projects/digital-matting/image-matting/) 用随位置变化的前景、背景分布估计颜色与透明度。[Video Matting of Complex Scenes](https://grail.cs.washington.edu/projects/digital-matting/video-matting/) 用前后光流传递三分图，评估多种解释的可靠性。[FBA Matting](https://arxiv.org/abs/2003.07711) 联合估计前景、背景和透明度。[ViTMatte](https://arxiv.org/abs/2305.15272) 适合精修已指定的不确定区。RIFT 先解决哪里可见，单独处理颜色修正。若高置信背景中有完全遗漏的部件，仅重算已知边缘无法修复。
- [XMem](https://github.com/hkchengrex/XMem) 将记忆按用途分开。[Cutie](https://arxiv.org/abs/2310.12982) 用对象级读取抵抗逐像素匹配的干扰。[代码](https://github.com/hkchengrex/Cutie/blob/main/cutie/inference/memory_manager.py) 按对象维护感觉记忆，管理工作和长期记忆。[SAM 2](https://arxiv.org/abs/2408.00714) 支持视频提示和流式记忆。沿用本机已部署的两套跟踪器，保留没有受新恢复污染的样本，单独保护物件。相对位置、局部颜色和纹理区分部件，未训练头、手、脚的语义分类器。
- [MatAnyone](https://arxiv.org/html/2501.14677v1) 按区域变化决定保留上次记忆和读取当前特征的权重。[开源推理入口](https://github.com/pq-yang/MatAnyone) 以首帧蒙版和视频为输入，面向人像。另查阅 [RVM](https://arxiv.org/abs/2108.11515)、[RITM](https://arxiv.org/abs/2102.06583) 及 [RAFT](https://arxiv.org/abs/2003.12039)。本轮采用参考帧和当前帧的局部证据，不额外载入人像网络。没有测过这些候选网络在本机的速度或画质，不能据此排列优劣。

## 原片诊断

1. 查看交战片段连续画面、原始跟踪、物件、重分割、自动精修和差分。第 139 和 141 帧的盔甲可见，第 140 帧武器横穿。把两侧清晰帧对齐到中间时，两侧同时认为 9,072 个原先未选的武器标记像素属于主体。仅以位置和邻帧多数投票会恢复被挡部分。固定准星同样能通过短时匹配。
2. 头部测试区是旧多边形，包含边沿混色和部分棕色遮挡物。保留原分母 1,620 像素，单独列武器与背景，不把覆盖率解释为真实头盔召回。原片、原标和叠图见本机验收包。
3. 拿方块时，45 到 46 帧腿部蒙版快速收缩，方块本身仍保留。在此段 120 帧中有 110 帧初始分层改变。复查又新增约 3.1 万像素。切换物件可见性时会露出肩甲也在物件层的问题。只有颜色变化很小的区域无法区分蓝色方块、腿和蓝柱。用完全相同的初始分层重算边缘、真实单框整段重跑要分开报告。
4. 实验中仅靠前后两帧颜色支持，动画里会恢复喷罐旁的绿色灌木，稳定性误差却下降。对近邻试验增加当前帧背景和已确认主体内部的连接条件后，新增过半透明度的前景像素从 1,575 降到 23。两值仅指中间原型的主动补回计数。远帧试验另计。保留失败例，不把相对稳定的误选算成修复。
