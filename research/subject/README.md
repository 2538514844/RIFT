# 主体分析与复测

edit.19 的桌面入口见 [desktop/README.md](../../desktop/README.md)。`engine.py` 是编辑器实际调用的分析器，`track_cli.py` 复用同一过程，允许从原视频或公开数据集原始序列复测。`score_alpha.py` 和 `score_refine.py` 对已完成的预测另读标注。模型和个人素材均不入库。

## 附属物与精修

- 新建视频主体的 A、B、AB 由 `edge_modes.TrackedContours` 按源帧读取融合结果，优先取含已分离物件的完整透明度。空帧不补。增强包可通过 `held_review.py` 在两个姿态分别确认细长持物，沿连续可见区间用独立轨迹复核物体和握持处。已有可见接触点时，运动检验使用原轮廓。新增部分与融合结果逐像素取较大值，生成两种边缘模式共用的初始轮廓。精修阶段保持 128 阈值两侧的分类，允许柔边锐化。独立分层走下述流程。
- `finish.py` 接收跟踪结果，选择姿态和可见性不同的画面。 `ownership.py` 在手部接触、相邻候选和细长端点附近找物体，沿原片双向检查。接触点的相对移动、外观一致性和遮挡共同决定归属。`object_motion.py` 复核相对滑过。物件在合成时与主体逐像素取较大透明度。属于物件的像素从独立主体层分出，误排的初始值可刷回。
- `matting.py` 基于前景、背景和不确定区，按局部结构与颜色证据区别处理硬边、混合边缘、孔洞、碎片、发丝、细线及颜色污染。`matte_motion.py` 检查前后帧的双向运动。两侧证据不一致时降低时间修正。原片精度表示输入与写回的空间网格，推理模型内部仍使用多尺度或分块。
- 增强包的 `object_appearance.py`、`matte_prior.py` 和 `whole_object.py` 分别提供外观线索、不确定区连续透明度和宽框静图整物检查。增强包缺失时仍可跟踪与局部精修。此轮整批数字使用增强包。
- `corrections.py` 提供仅针对既有蒙版的重算、局部重识别和笔迹传播。交互强度、局部覆盖、锁定、颜色保护、图层显隐和撤销由编辑器维护。切镜、外观突变、双向运动失配或局部严重遮挡时结束该方向。手工标记不参与自动验收。
- 每次 `track_cli.py` 输出 `tracker.ndjson`、`layers.ndjson` 和 `samples.ndjson`。第一份为当次归属处理之前的跟踪结果，第二份保存归属后各层初始和精修值，第三份为最终合成。edit.18 单独运行保存，和当次跟踪可能有差异。[固定提示、批量校验与统计方法](../../docs/REFINE-CHECKS.md)和[实测结果](../../docs/REFINE-RESULTS.md)见文档。

在根目录用已准备的嵌入解释器运行以下 PowerShell 命令。示例用环境变量指向本机数据。新结果需要一个尚不存在的目录。提示帧按选段起点为 0，框为原生像素左闭右开。不给 `--count` 会处理源序列余下全部帧。

```powershell
$python = './desktop/runtime/python/python.exe'
& $python -B -X utf8 research/subject/track_cli.py $env:RIFT_ORIGINAL node_modules/verify/wide-run --first 35610 --count 240 --origin 108 --box 935 385 1180 625
& $python -B -X utf8 research/subject/score_alpha.py node_modules/verify/wide-run $env:RIFT_REFERENCE --csv node_modules/verify/wide-scores.csv
& $python -B -X utf8 research/subject/track_cli.py $env:DAVIS_DOG node_modules/verify/dog-run --images .jpg --box 115 0 550 340
& $python -B -X utf8 research/subject/score_alpha.py node_modules/verify/dog-run $env:DAVIS_DOG --label 1
```

切换首帧提示只需将 `--box` 和四坐标换成 `--point X Y`。视频直接读取原文件。DAVIS 的 JPG 是数据集发布的原始帧，可与同文件夹 PNG 标注分开读取。动画原序列默认读 PNG，请将参考放在另一目录。二值参考按相对帧号命名，如 `0094.png`。调色板图使用 `--label` 指定目标索引。缺帧、重复或没有报告会拒绝评分。输出 `mean` 依次为平均 IoU、精确率、召回率，`held` 排除提示帧。两个选区均为空记一，仅一边为空记零。参考网格不同会按面积缩放原片透明度，再以大于 0.5 为前景。真实边缘质量需另看原图。

## 原图单框与局部覆盖复测

静图清单 [stills.csv](./stills.csv) 收录 52 张 [Anime Segmentation](https://huggingface.co/datasets/skytnt/anime-segmentation) 插画、6 张实拍照片及 6 张 [DAVIS](https://davischallenge.org/) 原帧。每张固定文件哈希、选框和参考类型。只使用已在本机准备的素材。插画目录下分别有 imgs 与 masks，实拍目录直接放照片，DAVIS 目录按序列名放 JPG 及调色板 PNG。

```powershell
$python = './desktop/runtime/python/python.exe'
& $python -B -X utf8 research/subject/stills.py node_modules/verify/fixed-stills --anime $env:RIFT_ANIME --photos $env:RIFT_PHOTOS --davis $env:RIFT_DAVIS
& $python -B -X utf8 research/subject/score_regions.py node_modules/verify/wide-run tests/subject-regions.json
```

用 `--ids A34 A41 A46` 可单独复测。每张在独立目录读入原文件，分析器不接收标签或文件名提示。在所有预测结束后计算对应分数。P01～06 不带真值，留空。A01～36 已用于早期试验。A37～44、A45～52 分两次先固定后评分，之后用于排错。清单中的所有样本以后均作回归集。

第二条命令使用上一节的 240 帧原片预测。此处按原片网格单独圈出可见身体、露出的手臂、武器、遮挡面和背景，结果按区域给出命中数、覆盖率和平均不透明度。区域名称 body、hand、visible 是目标，item 是其持有物，fore 是第一视角干扰物，bg 是背景。后两类越低越好。标注来自观察过预测后的手绘诊断，点位有误差，区域不涵盖全部画面；不作独立真值、整图 IoU 或调参输入。

## 第一批单击选整人和局部精修实验

**当时结论**　单击手臂时三款模型的最高分结果都只有一小块。多尺度和自动补点能在这个例子中找回整个人。遮挡时连最好的候选也可能没有选全，单靠修边无法解决。下方保留首轮离线研究对照。

## 用户给的论文能解决哪一步

[Real-Time High-Resolution Background Matting](https://arxiv.org/abs/2012.07810)（CVPR 2021）研究如何保留发丝等细节、减少换背景时的残色。核对了论文第 4、6 节和作者的[网络实现](https://github.com/PeterL1n/BackgroundMattingV2/blob/master/model/model.py)、[精修模块](https://github.com/PeterL1n/BackgroundMattingV2/blob/master/model/refiner.py)。

1. 输进去的是当前图和同机位预拍的空背景。低分辨率卷积网络预测粗透明度 α、前景 RGB 相对输入的颜色残差、误差图和隐藏特征。训练时对误差图的监督来自预测 α 与真值的绝对差。
2. 把误差图重采样到原图宽高各 1/4，每个位置代表原图 4×4 小块。按预计误差选前 K 个或按阈值选。先在半分辨率、再在原分辨率读周围 8×8 的上下文，写回精修后的 4×4 透明度和前景颜色。
3. 论文中精修 5%～10% 的区域就能获得大部分收益。作者使用 RTX 2080 Ti 报告 HD 60 fps、4K 30 fps，[说明](https://github.com/PeterL1n/BackgroundMattingV2#real-time-high-resolution-background-matting)限定为网络吞吐，解码、编码与完整剪辑流程另计。

快速转镜的 PVP 缺少对齐的空背景。挥剑、近景手臂和目标人物都在运动，拿相邻帧作底板会混入这些物体。论文也把单应对齐的适用范围限定在小幅运动。即使拿到了底板，算法也缺少“用户指定的是哪一个人”的提示与跨帧身份记忆。本次没有运行该论文的原模型。

RIFT 可借用的是**先找到完整主体，再把原片分辨率的计算集中在易错区域**。用点击与前后帧辨认主体，优先把成片误选交回分割模块。再对不确定的边缘估算 α，必要时去掉背景色污染。确定的硬边和人物内部保留原始颜色。将同一份透明主体交给现有描边、发光和文字遮挡。

## 实测一 · 单击能否选全

同一段 BedFight 原片 595 秒起 2 秒，1920×1080，60 fps。工程帧 n 对应原生帧 2n，取 9 张原图。第 9 帧分别点胸、头、手臂和腿，另 8 帧各点一次。每次恰好一个用户正点，没有框、负点、手调或前后帧。复用同帧图像特征，不复用其他点击结果。

IoU 为预测与手绘可见轮廓交集占并集的比例。先回贴原图，再在 640×360 手绘网格比较。下表对 12 次点击等权平均，第 9 帧占 4 次。这是开发诊断样本，缺少独立镜头和逐像素透明度真值。

| 模型 | 全图最高分 | 全图最大面积 | 全图事后最佳 | 裁切与自动补点后选中 | 扩展后事后最佳 |
|---|---:|---:|---:|---:|---:|
| SAM 2.1 Base+ | 0.470 | 0.642 | 0.665 | 0.676 | 0.802 |
| SAM 2.1 Large | 0.475 | **0.713** | 0.731 | 0.679 | 0.762 |
| Semantic-SAM Swin-T | **0.597** | 0.355 | 0.759 | 未测 | 未测 |

事后最佳使用手绘标注挑选，仅用于判断候选是否足够。正式推理和排序都不读标注。三款模型最高分及两款 SAM 自动选择均无空结果。Semantic-SAM 固定取官方示例中的第 3 层实例候选平均 0.348。旧 RITM 的[三处单击结果](../../docs/SUBJECT-PLAN.md)单列，历史上加入负点后的跟踪均值不参与此次比较。

| 工程帧和单击位置 | Base+ 最高分 | Large 最高分 | Semantic 最高分 | Large 最大面积 | Base+ 自动复核 | Large 自动复核 |
|---|---:|---:|---:|---:|---:|---:|
| 9 胸 | 0.857 | 0.861 | 0.857 | 0.861 | 0.871 | 0.864 |
| 9 头 | 0.189 | 0.175 | 0.854 | 0.852 | 0.871 | 0.844 |
| 9 手臂 | 0.064 | 0.066 | 0.069 | 0.871 | **0.915** | 0.868 |
| 9 腿 | 0.878 | 0.843 | 0.849 | 0.843 | **0.595** | 0.866 |
| 20 挥剑 | 0.147 | 0.145 | 0.440 | 0.436 | 0.421 | 0.415 |
| 25 重叠 | 0.159 | 0.175 | 0.165 | 0.197 | **0.109** | **0.061** |

- 点手臂时 Large 的全图候选中已有 IoU 0.871 的人物，模型自评分只有 0.087。Base+ 的全图候选最高也只有 0.094，裁切后最高 0.766，自动补点后选中 0.915。两款模型分别遇到排序错误和候选缺失。
- 点腿时 Base+ 出现明显退步。Large 按最大面积选择在这批样本中平均更高。Semantic-SAM 用同一规则却降到 0.355。保留面积对照，暂不固定产品策略。
- 最难的第 25 帧，三款模型的全图候选事后最佳分别为 0.206、0.197、0.187。遮挡把人物分成几块，第一视角手和剑也被选入。两款 SAM 扩展后的最佳仍只有 0.223 和 0.202。九帧均为独立单击，本轮没有测量新模型的视频跟踪。

### 自动复核如何工作

[run_sam.py](./run_sam.py) 对全图和以点击为中心、边长分别为原片短边 60%、32% 的两个正方形各取三个候选。SAM 内部输入为 1024×1024。窗口触及画幅时平移回画内。

[probe.py](./probe.py) 对包含原点且有区别的候选做距离变换，从内部自动找最多四个远离用户点击的点。对每一点分别做一次独立预测和一次与用户点击的联合预测。每次返回三个候选。全部在同一帧内完成。

[rank.py](./rank.py) 要求结果包含用户点击。参考跨尺度一致性、独立补点与联合提示的支持、模型分数、裁切截断和包含关系。不同来源按各自最强支持计分。权重为探索性规则，尚未通过跨题材验证。

## 实测二 · 同样多的块能找到多少错误

[measure.py](./measure.py) 单独测试论文中“选择易错区域”的思路。用原图二值轮廓内外各约 9 px 的边带作为基础选区，再加入自动复核结果与全图最高分结果的异或区域，按 4×4 小块对齐。另做相同块数的对照，按每块离轮廓最近的距离排序，只沿边缘扩展。三种方法都先选块，再对照手绘标注。这里使用候选分歧作为代理信号，论文中用的是训练得到的误差图。

| 输入轮廓 | 基础边带占全图 | 基础边带覆盖错误 | 后两种方法占全图 | 等块数沿轮廓扩展覆盖错误 | 边带加分歧覆盖错误 |
|---|---:|---:|---:|---:|---:|
| Base+ 自动复核 | 1.033% | 72.1% | 1.512% | 81.7% | **91.7%** |
| Large 自动复核 | 0.872% | 70.1% | 1.468% | 81.5% | **91.8%** |

覆盖率指每次点击的错分像素中落入选区的比例，再对 12 次点击求平均。选区面积按原图计算，错分在手绘网格比较。块数相同只控制待处理的面积，没有测精修耗时。**这些数字只反映定位错误的能力。** 未运行 α 精修网络，不能推算实际修复比例、分割精度或加速倍数。

- 第 20 帧 Base+ 在等块数下从 60.8% 升到 95.2%，能定位远离轮廓的大片错误。第 9 帧点头时反而从 70.2% 降到 58.7%。
- 第 25 帧即使假设把分歧与边带选区内全部像素都修正，Base+ 的 IoU 也只能到 0.601。第 9 帧点手臂的默认结果只修基础边带，理想上限仅 0.103。优先从前后清晰帧补回缺失的主体。

## 本机成本

Windows，i5-9400F，16 GiB 内存，GTX 1660 6 GiB。Python 3.12.10、PyTorch 2.7.1、torchvision 0.22.1、CUDA 12.6、FP32。原有 CPU 依赖与 CUDA 环境隔离。按模型分别运行，每次只加载一款。

| 全图、局部裁切、补点和选择 | 建模加载 | 9 张新图首次点击耗时中位数 | 12 次推理合计 | PyTorch 峰值已分配显存 |
|---|---:|---:|---:|---:|
| Base+ | 1.732 秒 | 2.073 秒 | 23.616 秒 | 822.6 MiB |
| Large | 3.384 秒 | 3.620 秒 | 40.884 秒 | 1471.0 MiB |

加载单列，不含 Python 导入。点击耗时含读图、候选写盘和排序，未写最终透明 PNG。同帧的后三次点击复用图像特征。显存列为 PyTorch 张量分配量，驱动和整个进程的占用会更高。两款模型在 CPU、CUDA 上的 24 次最终选择 IoU 在标注网格完全一致。调换点选顺序再次运行 Base+，手臂与胸口的原图二值透明 PNG 也与 CPU 逐像素一致。

仅全图的 CPU 批次 Base+ 42.3 秒、Large 126.9 秒、Semantic-SAM 85.8 秒。线程数和计时范围不同，前两种含库导入，第三种不含。Semantic-SAM 在 Windows 用上游 PyTorch 可变形注意力参考实现和本地兼容层，严格加载 648 项推理参数。短边 640，缩放至 1137×640 并补齐到 1152×640。六组输出回贴 1920×1080，logit 以 0 为阈值。未与官方 CUDA 逐像素比对。

## 复现步骤

使用本机独立实验目录。准备下列源码、对应权重和输入，不上传录像。依赖包括 NumPy、OpenCV、PyTorch、torchvision 及 SAM 2 依赖。按 [Meta 安装说明](https://github.com/facebookresearch/sam2/blob/main/INSTALL.md) 配置环境。本次 CUDA 没有使用可选的 SAM 2 自定义扩展。

| 官方源码版本 | 权重 | SHA-256 |
|---|---|---|
| [SAM 2](https://github.com/facebookresearch/sam2/tree/2b90b9f5ceec907a1c18123530e92e794ad901a4) | sam2.1_hiera_base_plus.pt | `a2345aede8715ab1d5d31b4a509fb160c5a4af1970f199d9054ccfb746c004c5` |
| 同上 | sam2.1_hiera_large.pt | `2647878d5dfa5098f2f8649825738a9345572bae2d4350a2468587ece47dd318` |
| [Semantic-SAM](https://github.com/UX-Decoder/Semantic-SAM/tree/e11f8b518539faea731e2744cc3e44c24572e30d) | swint_only_sam_many2many.pth | `cc2abda0fd77b56ea65a37fde6180fcf545c8e6b8ca644bcb19cf2cafacf1281` |

从仓库根目录保存脚本目录路径，再进入实验目录。以下命令使用本机已准备的目录结构。其他机器可改用已安装相同依赖的环境。

```powershell
$src = (Resolve-Path research/subject).Path
Set-Location node_modules/verify/vos/batch1
$b = (Get-Location).Path
$env:PYTHONPATH = "$b/cuda;$b/shared;$b/../python;$b/base/src"
python -m unittest discover -s $src -p 'test_*.py'
python "$src/run_sam.py" base base/sam2.1_hiera_base_plus.pt --device cuda --out rerun --cutouts
python "$src/run_sam.py" large large/sam2.1_hiera_large.pt --device cuda --out rerun --cutouts
python "$src/measure.py" base large --out rerun --labels labels --csv scores-rerun.csv
```

- `inputs.json` 是数组，每项如 `{"id":"f09_arm","image":"frames/f09.png","x":1002,"y":501}`，坐标用原图像素。ID 唯一，只用字母、数字、下划线和短横线。每个条件的手绘参考为 `labels/{id}.png`，白色代表可见人物。只在测量时读取。
- 在 640×360 网格，第 9 帧四点依次为 (356,167)、(355,147)、(334,167)、(349,189)。帧 2、15、20、25、30、35、43、50 依次为 (292,157)、(331,211)、(326,205)、(343,165)、(326,183)、(325,130)、(325,123)、(312,150)。本次映射到原图均乘 3。
- 输出目录中的 `{模型}/{id}.json` 含 id、x、y、scores，候选为从 0 开始的 `{id}_{i}.png`。可选 `--cutouts` 输出保留原始颜色的 `{id}_cutout.png`。用 `--device cpu` 可做 CPU 对照。每次用独立输出目录，避免混入旧候选。
- Semantic-SAM 本机适配、第三方源码、依赖、权重、原片、标注和临时输出均未纳入仓库。复测时可将外部六候选按上述格式写入 `{输出目录}/semantic`，元数据加 `"instance_index":2`，在测量命令的模型列表中加 `semantic`。当前仓库只提供该模型结果的评测入口。
- CSV 的 `default`、`largest`、`selected` 是三种自动结果的 IoU，`*_oracle` 是各候选集事后最佳，`*_ceiling` 是假设区内全部修好的上限。使用 `selected`、`matched`、`disagreement` 三组 `*_area` 与 `*_errors_covered` 复查选区实验。

下一步在相同提示下比较前后清晰帧对遮挡帧的帮助，检查重返时是否换人。另用未参与调参的真人、动漫、物体和其他游戏镜头交叉验证。细边阶段用原片级标注与黑、白、彩色底合成检查透明度和边缘污染。
