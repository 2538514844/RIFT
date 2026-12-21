# RIFT 本机精细跟踪

## 已有本机版

1. 在项目目录双击 `RIFT-Local.exe`。首次启动会创建本机 WebView2 配置。请将程序与 `RIFT.html`、`desktop/runtime` 及 `research/subject` 放在一起，保持项目目录结构。
2. 导入图片或恒定 30、60 fps 的视频并放到时间轴。视频先裁到实际需要的时段，停在主体清楚、头和手脚尽量分开的一帧。静图和定格用「框选并精修」。
3. 在右侧「蒙版 → 框选并跟踪」拖一次框，四周稍留背景，尽量避开另一人。也可以单击主体中心。松手开始分析当前片段，向前和向后都算。可在拖框前改成附近 2、4 或 10 秒。超出跟踪范围的帧透明。
4. 「收起」后可继续剪辑，点右下角回到结果。取消、关闭对话框或打开其他工程会丢弃草稿。不要在等待期间替换、裁剪或改速目标片段。锁定或隐藏时不会提交。
5. 点「播放」看连贯性，选「透明主体」查背景误选，选「黑白检查」及 2× / 4× 查细节。放大后逐帧跟随选区中心。「下一处复核」按连续异常区段跳转。默认包含通过归属检查的附属物，开关可随时切换。必要时用「补框纠正」和「撤回补框」。有多个指定帧时只重新分析相邻手工帧之间。
6. 点「创建主体层」一次写入。新层静音，原画面和音频保留。隐藏原层即可单看透明主体。给新层加描边、外发光，或把它用作空间文字的前景遮挡。进入该层「编辑蒙版」可以「纠正此帧」涂抹、擦除或「此帧隐藏」，再从手工帧继续跟踪。Ctrl+Z 撤销，Ctrl+S 保存含原素材和透明度的工程副本。

## 智能精修与附属物

- 视频精修窗口的「段内帧」以本次分析范围的第一帧为 0。输入帧号按回车可跳转，两边按钮逐源帧移动。焦点在画布或按钮时，左右方向键也能微调。右侧的「源帧」保留原素材编号。60 fps 原片的奇数帧也能检查。时间轴和导出仍按 30 fps 取样。
- 精修默认开启。「查看原始」可对比同一次识别在相同图层选择下的原始蒙版。强度滑块只混合保存的两份透明度和边缘颜色。黑、白、透明和自选底色用于检查，导出使用时间轴上实际的底层画面。
- 「高级调整」里选择主体或物件，可单独查看，取消「参与合成」可排除。识别到的物件与人体粘在一起时，点「＋ 物件」再用「划入物件」刷过已选中的部分。整块遗漏时在目标图层用「重新识别」刷过可见区域，再用保留和排除画笔修正。模型有时只会找回一部分，放大检查后可继续画。
- 当前帧没有选定物件时，可点「定位物件」转到最近的有记录帧。中键拖动放大后的画面。`[` 和 `]` 调整笔刷直径，圆圈表示当前画幅中的作用范围。吸管直接采原图，最多保留 16 个颜色。主体以外最多 8 个物件层。
- 「调整边缘」按两侧原色拟合透明度。「找回细节」只增加透明度。用吸管点选多种颜色，再用「颜色排除」或「颜色保护」涂抹目标区。点色块可移除。「颜色保护」和「恢复原始」让选中的像素保留原色，跳过自动去杂色。「擦除修正」可清除这项保护。局部羽化、平滑、扩张和收缩使用原图像素半径。
- 「确认保护」锁定当前透明度，手工绘制也会锁定。「显示保护区」显示琥珀色覆盖。「解锁区域」允许重算和传播写入。「擦除修正」恢复该处自动结果，「恢复原始」保留该处初始结果。「按原片重算智能精修」可直接处理旧 v3 蒙版，无须重跟踪。
- 「局部重算」只重估画笔内的边缘与孔洞。「重新识别」用局部正提示调用 SAM，允许找回画笔附近整片缺失的前景。对自动判定为经过的物件，可选主体层，用「恢复原始」刷回被排除的原有像素。「此帧隐藏」会同时隐藏所有图层，在高级面板点「恢复此帧」可取回原有手工编辑。
- 已确认区域可用「传播修正」向片头、片尾或双向复制，也可勾选「自动传播」让新笔画直接传播。默认每侧最多 15 个**源帧**，遇到其他指定帧、隐藏或丢失、切镜及不可靠运动时提前停止。自动传播的笔画和邻帧修正一起撤销。相似颜色或遮挡可能造成漂移，请播放检查。
- 高级面板内可撤销、重做或重置。应用后工程保留原始、自动、人工蒙版、保护区、色样和物件显隐，重新打开主体层的「编辑蒙版 → 智能精修与附属物」继续调整。每次应用只增加一条工程历史，未保存逐笔历史。

双击 `RIFT.html` 可使用浏览器快速跟踪，也可离线打开本机精细工程，直接回放、调整强度、画笔修正和导出。原片模型、局部重算与传播需要本机版。新精修工程请用 edit.19 或更新版本。工程包含素材，请自行保管。

## 从源码准备 Windows x64 版

依赖 Windows .NET Framework 4.8、Edge WebView2 Runtime、Node.js 和 64 位 CPython 3.12（带 pip）、curl.exe。第一次在项目根目录执行以下 PowerShell 命令。已准备好的电脑只需核验或启动。

```powershell
node build.mjs
py -3.12 -X utf8 desktop/prepare.py
py -3.12 -B -X utf8 desktop/precision_pack.py
& ./desktop/build.ps1
& ./desktop/runtime/python/python.exe -B -X utf8 desktop/prepare.py --check
py -3.12 -B -X utf8 desktop/precision_pack.py --check
& ./RIFT-Local.exe
```

- 安装器将运行库放到 `desktop/runtime`，缓存保存在 `desktop/.build/packages`。下载及安装需要数 GB 空间，另留素材、解码和概率图临时空间。准备好完整缓存后，可在同样的环境下用 `py -3.12 -X utf8 desktop/prepare.py --offline` 全新组装。已有目录会受保护，重装需先退出并另行备份旧目录。
- `--check` 只检查本机，校验三个模型的 SHA-256、WebView 文件和 Python 模块加载，打印设备。测试过 NVIDIA GTX 1660 6 GiB。无可用 CUDA 时使用 CPU，耗时可能大幅增加。显存不足、模型缺失或视频解码失败时保留原工程。
- 已有 edit.18 基础运行库的电脑可直接运行 `desktop/precision_pack.py` 和编译命令。增强包安装在 `desktop/runtime/precision`，本机约 766 MiB。它使用 [SigLIP 2](https://huggingface.co/google/siglip2-base-patch16-224) 辅助判断物件外观、[ViTMatte Small](https://huggingface.co/hustvl/vitmatte-small-composition-1k) 重估局部透明度、[BiRefNet lite ONNX](https://huggingface.co/onnx-community/BiRefNet_lite-ONNX) 复查大框内异常的静图主体。网络只用于准备依赖。安装时从固定提交下载，验证哈希并在本机生成外观查询向量，运行时无需文本模型。权重地址与哈希见 [precision_pack.py](precision_pack.py)，依赖见 [precision-requirements.txt](precision-requirements.txt)。
- 增强包的 `--check` 校验本机文件及图像模型模块，`--offline` 从 `desktop/.build/packages/precision` 及其中的 `wheels` 组装新包。已有安装不会被覆盖。未安装增强包仍可用 SAM、Cutie 和局部几何、颜色、运动分析，缺少增强包的结果可能不同。已保存工程在重开、播放和导出时不再请求模型。
- 已固定嵌入式 [CPython 3.12.10](https://www.python.org/downloads/release/python-31210/)、[WebView2 SDK 1.0.4402.50](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4402.50)、[PyTorch 2.7.1 + torchvision 0.22.1 CUDA 12.6](https://pytorch.org/get-started/previous-versions/)。其他 Python 版本见 [requirements.txt](requirements.txt)。
- [SAM 2.1 源码](https://github.com/facebookresearch/sam2/tree/2b90b9f5ceec907a1c18123530e92e794ad901a4) 使用 Apache-2.0，加载 Base+、Large。[Cutie 源码](https://github.com/hkchengrex/Cutie/tree/ec5cdd4cf16f75c73ad785a2f96fb97dbad4125a) 使用 MIT，加载 [base-mega](https://github.com/hkchengrex/Cutie/releases/tag/v1.0)。源码许可证分别保存在 `runtime/lib/sam2` 和 `runtime/lib/cutie`。下载地址和摘要见 [prepare.py](prepare.py)。本机开发验证不包含模型或依赖的再分发许可审查。
- 只有首次准备依赖需要访问软件源。编辑器和分析进程在本机通信，没有 HTTP 监听服务。真实文件可直接读，工程内媒体或不可获得文件路径时按原始字节传输，临时文件放在 `desktop/.build/jobs`。同一精修窗口最多复用一份原片，退出窗口后清理。断电或强制结束进程可能留下临时文件。
- 源视频沿用编辑器的格式、1 GiB 和 10 分钟限制。精细版按原生帧读取，支持至 4096×2160 像素总量，模型内部仍有缩放。跟踪按每个源帧存 8 位透明度。单轨编码限制约 96 MiB 二进制，复杂长片请先分段。切镜后保持透明，遮挡、重叠、相似背景和运动模糊会影响结果，仍需检查。

开发复测见 [TESTING.md](../TESTING.md)。实际成绩和失败例见 [PROGRESS.md](../PROGRESS.md)。
