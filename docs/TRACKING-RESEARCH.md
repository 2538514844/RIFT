# RIFT 跟踪、自动蒙版与空间锚点调研

本报告对应 [edit.17](https://github.com/2538514844/RIFT/commit/8bb0f942dc3c7c7d9fc42d010debaacb02ec03ae)。依据是厂商文档、论文、公开源码和本地 BedFight 对照实验。未使用 AE、Mocha、Silhouette 或 Fusion 实机对比，以下建议尚未接入 RIFT。

**最先解决挥剑遮挡和修正后漂移。** 让用户分别指定要保留的玩家、需要排除的前景、文字要跟随的位置。三者可以共享一次分析，各自保留可修改的结果。现有 Cutie 继续生成可见轮廓，近景手和剑可以作为独立遮挡层。文字优先跟随用户指定的胸甲或头盔位置，避免挥剑时整圈文字被带跑。

## 真实镜头给出的证据

在同一段 2 秒、60 fps 输入、30 fps 工程的九个手绘帧上，自动轮廓平均交并比（IoU）为 0.723。下表的中心偏差是 **640×360 图上预测和手绘可见轮廓的外接框中心距离**，用于检查当前中心估算，不能代表胸口的真实运动。原片、截图、标注和工程仅留本机。

| 工程帧 | 自动 IoU | 中心偏差 | 观察 |
|---|---:|---:|---|
| 9 | 0.798 | 7.07 px | 起点。手动点选后仍会漏手臂 |
| 20 | 0.469 | 34.79 px | 剑扫过身体，选区向下延伸，带偏文字 |
| 25 | 0.482 | 1.80 px | 只剩几块可见轮廓，中心碰巧仍然接近 |
| 35 | 0.735 | 13.09 px | 手修后 IoU 上升到 0.780 |
| 43 | 0.834 | 3.50 px | 从第 35 帧续算后 IoU 反降至 0.768 |

- 第 20 帧内部得分为 89，表示被选像素的平均前景概率约为 0.89。它没有衡量选中的人是否正确。按掩膜像素坐标两端各去掉 10% 再求中心，九帧平均偏差从 8.55 降到 7.08 px，第 20 帧仍偏 30.10 px。单改中心公式帮助有限。
- 另一段离场镜头第 23～37 帧留空，第 38 帧重新找到。第 23～24 帧还有部分头盔可见。第 38～41 帧得分依次为 92、75、85、94。重返时只看第一帧很容易过早下结论。
- 修正第 25、35 帧后九帧均值 0.730，向后续算后 0.725。原始记录和测试步骤见 [PROGRESS](../PROGRESS.md) 与 [TESTING](../TESTING.md#视频分割与旧识别入口)。

### 用现成光流做一次对照

参照 [OpenCV 的稀疏光流示例](https://github.com/opencv/opencv/blob/4.x/samples/python/lk_track.py#L52-L80)，仅在本地分析导出的原始像素。使用 OpenCV 5.1.0 单线程。第 9 帧点选区向内腐蚀 2 px，Shi–Tomasi 最多 48 个角点，质量阈值 0.01，最小间距 3 px。灰度金字塔 LK 窗口 15×15，最大层级 3，按工程帧向后追踪。下面的分数为落在手绘人物内的点数 / 所有存活点数。仍在人物内也可能已经滑到另一个部位。

| 方式 | 第 9 帧 | 第 15 帧 | 第 20 帧 | 第 25 帧 | 第 43 帧 | 第 50 帧 |
|---|---:|---:|---:|---:|---:|---:|
| 单向，只剔除无效和出界点 | 18/18 | 13/17 | 7/16 | 1/14 | 2/11 | 2/9 |
| 增加往返误差 ≤ 1.5 px，不补点 | 18/18 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 |
| 同上，存活少于 8 个时从 auto 帧重新取点 | 18/18 | 27/27 | 0/0 | 2/2 | 2/6 | 10/10 |

补点在每帧统计后执行。这个小样本说明简单光流只能提供短期线索。人物快速接近、低纹理和遮挡都可能破坏对应。不要用点数、前景概率或跟踪总帧数判断成功。未测其他算法在这段素材上的优劣。

## 成熟工具如何处理这些问题

| 官方做法 | 对 RIFT 的启发 |
|---|---|
| [AE Object Matte](https://helpx.adobe.com/after-effects/desktop/roto-brush-and-refine-matte/roto-brush/object-matte.html) 支持悬停预览、点选、框选、套索、实时增减、传播和冻结。选择有关键帧，传播可缓存到磁盘。 | 保留已有点击与画笔。对一次挥剑只提示最需要修的帧，给出与旧结果的差异。时间条分别显示已计算、需检查、人工确认和冻结区间。 |
| [AE Roto Brush](https://helpx.adobe.com/after-effects/desktop/roto-brush-and-refine-matte/roto-brush/roto-brush-refine-matte.html) 有基帧、传播段和方向，修正沿段内箭头传播。冻结锁定分割，羽化、移边和 Reduce Chatter 仍可调。 | 只重算受影响的帧，接受前保留旧结果。把空间羽化、时间去抖、运动模糊分别处理。Minecraft 优先守住方块拐角，运动对齐后在可信边界内去抖。 |
| [Mocha 遮挡排除](https://borisfx.com/documentation/mocha/12.0.0/#_dealing_with_obstructions_or_reflective_surfaces) 可用上层遮罩排除下层跟踪区。[人物转描](https://borisfx.com/documentation/mocha/12.0.0/#_mocha_tracking_and_roto) 先估粗运动，再让细轮廓跟随，躯干和手臂可分开。 | 将第一人称手、剑或近景方块分层。排除区同时影响取跟踪点、写记忆和合成。用户可决定敌人手里的武器是否属于主体。 |
| [Silhouette 形状跟踪](https://borisfx.com/documentation/silhouette-2027.0/Silhouette-2027/Tutorials-Tracker.html#1007416) 将编辑过的自动帧提升为人工引导帧，两个人工帧之间由两端跟踪并融合。此说明针对形状跟踪。[Matte Assist ML](https://borisfx.com/documentation/silhouette-2027.0/Silhouette-2027/Tutorials-Matte%20Assist%20ML.html#1001358) 另外提供后续精修流程。 | 例如锁定第 35 和 43 帧，只处理 36～42。两端预测冲突时显示差异，保留原结果待确认。直接平均两张轮廓会产生重影。 |
| [AE 刚性蒙版跟踪](https://helpx.adobe.com/after-effects/desktop/animate-in-after-effects/track-mask/rigid-mask-tracking.html) 适合形状保持的对象。[Fusion](https://www.blackmagicdesign.com/products/davinciresolve/fusion) 的平面跟踪给出位置、旋转、缩放与透视，可贴四角或驱动蒙版。 | 继续保留快速跟踪。墙面、地砖和标牌用平面约束，动作中的玩家仍需逐帧分割。 |

## 视频分割如何少跟错人

1. **把修正作为可以再次使用的参考。** [Cutie](https://github.com/hkchengrex/Cutie/blob/main/gui/main_controller.py#L351-L366) 和 [XMem++](https://github.com/max810/XMem2#methodology) 可保留多个人工参考。[SAM 2 预测器](https://github.com/facebookresearch/sam2/blob/main/sam2/sam2_video_predictor.py#L24-L39) 中，修正升为条件帧、局部清除旧的自动记忆都是可选项。RIFT 目前每次续算只固定当前起点，其他人工帧主要用来截断范围。可试用现有三个记忆槽，放两端人工参考和一帧近期高质量结果。不同镜头或明确隐藏区间不共享。
2. **记录容易混淆的负例。** [Distractor-Aware Memory](https://arxiv.org/abs/2411.17576) 研究干扰物造成的目标漂移。[SAMURAI](https://yangchris11.github.io/samurai/) 结合运动线索选择记忆。建议在用户右键排除另一位玩家或剑时保留同屏的正负外观及相对位置，随后跟踪这些区域，避免固定屏幕坐标。当前 [video-worker](../ui/video-worker.mjs) 跳过 review 的长期写入，但仍更新循环状态和上一帧掩膜。应保留最后可信状态，分歧时从该状态复核，避免错帧持续影响后续。
3. **重新出现时延迟确认。** [SAM 3 视频推理](https://github.com/facebookresearch/sam3/blob/main/sam3/model/sam3_video_inference.py#L286-L291) 有根据后续连续检测再确认先前候选的机制。[SAM2Long](https://arxiv.org/abs/2410.16268) 保留有限候选路径。RIFT 可以只在重返区间多检查两三帧，比较外观、负例、位置和尺度，认准后回填第一帧。记录重捕延迟和认错持续时间。长遮挡缺少证据时留空，允许手动重新指定。
4. **控制本机开销。** 当前离线文件约 61 MiB，WebGPU 测试处理 60 工程帧约 14 秒。先保留现有模型和单次顺序传播，只对冲突区做第二遍。预览复核复用读取器并丢弃过时请求。缓存应可清除，工程保留已提交结果。[EfficientTAM](https://github.com/yformer/EfficientTAM) 可列入轻量对照，作者的手机数据不能外推本机 WebGPU。[SAM 3](https://github.com/facebookresearch/sam3#installation) 官方安装路径需要申请权重和 CUDA 环境，另有[专用许可](https://github.com/facebookresearch/sam3/blob/main/LICENSE)。尚未验证它能满足双击离线要求。

## 空间锚点和遮挡如何拆开

**人体挂点。** [AE 点跟踪](https://helpx.adobe.com/after-effects/desktop/animate-in-after-effects/track-motion/tracking-stabilizing-motion-cs5.html) 分特征区、搜索区和附着点。可让用户点胸甲的图案，在头顶拖出文字中心，记录相对偏移。多个文字、发光和冲击特效共用一条位置轨迹，各自有偏移。第一步只随位置；两个可靠点再考虑缩放和旋转。缺少跟踪点时保持最后可信值并明确提示，遮挡消失后重定位。长期点跟踪可单独评估 [TAPNext++](https://github.com/google-deepmind/tapnet) 和 [CoTracker](https://co-tracker.github.io/)，尚无本机延迟或精度数据。

**旋转中心。** [AE 图层锚点](https://helpx.adobe.com/after-effects/desktop/work-with-layers/layer-properties/layer-properties.html) 可以拖动并同时补偿位置，画面原地不跳。[空间变换](https://helpx.adobe.com/after-effects/desktop/work-with-expressions/expression-language-reference/expression-language-reference.html) 区分图层、世界和相机投影，[操纵器](https://helpx.adobe.com/after-effects/desktop/work-with-3d-composition/work-in-3d-design-space/3d-transform-gizmo.html) 区分局部、世界和视图轴。RIFT 已有 XYZ 旋转和透视。建议独立保存图层转轴和人体挂点。拖转轴时在父坐标内补偿平移，再经过相机投影，避免跟随与组运镜被叠加两次。

**空间文字。** 现有 [TypeRender](../ui/src/type-render.js) 根据选区外接框定位，并把远侧文字、主体、近侧文字依次合成。[OrbitRender](../ui/src/orbit-render.js) 已处理文字自身的深度，视频人物只有二维透明度。后半圈漏字先检查绑定、人物轮廓和反选；近景手需要挡住整圈时，把手放在近侧文字之后合成。若手臂要穿过字环，可单独指定手臂与躯干的前后顺序。[AE 轨道遮罩](https://helpx.adobe.com/after-effects/desktop/work-with-transparency-and-compositing/work-with-track-mattes-and-traveling-mattes/track-mattes-and-traveling-mattes.html) 允许多个图层共用一个遮罩。仅靠整个人物的一张 alpha 无法判断肢体各自的深度。

**墙面和场景。** [Blender 平面跟踪源码](https://github.com/blender/blender/blob/ebe40534b2222cb99c8f802753f13d01726d5d79/source/blender/blenkernel/intern/tracking_plane_tracker.cc#L99-L152) 用同一平面的点对应估算四角运动，少于四对停止，自动关键帧模式对两端的几何估计用平滑权重融合。[蒙版父级](https://github.com/blender/blender/blob/ebe40534b2222cb99c8f802753f13d01726d5d79/source/blender/blenkernel/intern/mask.cc#L1265-L1334) 可驱动局部控制点。RIFT 可先做同一方块面的四角贴字，多取分布良好的背景点并剔除异常对应，保留一些点验证，避免把墙和地面拟合成一个平面。

**相机解算。** [AE 3D Camera Tracker](https://helpx.adobe.com/after-effects/desktop/work-with-3d-composition/3d-camera-tracker-effect/tracking-3d-camera-movement.html) 区分常规、近似平面和纯旋转，能移除运动点、设置地面与原点并查看重投影误差。游戏里先排除 HUD、剑、玩家和粒子，单独处理视角缩放和切镜。纯转身缺少视差，单目录像无尺度先验时无法唯一还原物理尺寸。跟随玩家或墙面贴字都不必先做完整三维解算。

## 建议验收顺序

1. 固定原片与现有九帧标注，增加同色双人交错和未参与调参的片段。分别记录每帧 IoU、精确率、召回、边界误差、选错对象持续时间和手动点击次数。特别检查第 20、25 帧的武器误选和手臂缺失。
2. 锁住两端再修中间。对照 35～43 帧重算前后逐帧结果，人工帧、冻结区和区间外数据必须不变。检查 23～38 帧头盔与剑尖，记录首次正确重返帧及错误重捕。
3. 在另行标注的可见胸口或头盔点上测位置误差和抖动。分开统计远侧漏字、近侧被误遮和前景越层。平面贴字用未参与拟合的角点量误差，失效要能停止和纠正。
4. 同一设备记录首次加载、每帧耗时中位数与高分位、内存、重算范围和人工操作时间。检查断网、取消、撤销、旧工程、倒放变速、重开与无损导出。单独报告 CPU 和 WebGPU。
