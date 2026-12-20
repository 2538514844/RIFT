# RIFT 本机精细跟踪

## 已有本机版

1. 在项目目录双击 `RIFT-Local.exe`。首次启动会创建本机 WebView2 配置。请将程序与 `RIFT.html`、`desktop/runtime` 及 `research/subject` 放在一起，保持项目目录结构。
2. 导入恒定 30 或 60 fps 的视频并放到时间轴。先裁到实际需要的时段。停在主体清楚、头和手脚尽量分开的一帧。
3. 在右侧「蒙版 → 框选并跟踪」拖一次框，四周稍留背景，尽量避开另一人。也可以单击主体中心。松手开始分析当前片段，向前和向后都算。可在拖框前改成附近 2、4 或 10 秒。超出跟踪范围的帧透明。
4. 「收起」后可继续剪辑，点右下角回到结果。取消、关闭对话框或打开其他工程会丢弃草稿。不要在等待期间替换、裁剪或改速目标片段。锁定或隐藏时不会提交。
5. 点「播放」看连贯性，选「透明主体」查背景误选，选「黑白检查」及 2× / 4× 查细节。放大后逐帧跟随选区中心。「下一处复核」按连续异常区段跳转。识别出可分离的手持物时，可切换「包含手持物」比较，切换无需重算，工程只保存最终选中的版本。必要时在出错帧用「补框纠正」，可「撤回补框」。有多个指定帧时只重新分析相邻手工帧之间，保留其余指定帧。局部修正也可能误选，请复看。
6. 点「创建主体层」一次写入。新层静音，原画面和音频保留。隐藏原层即可单看透明主体。给新层加描边、外发光，或把它用作空间文字的前景遮挡。进入该层「编辑蒙版」可以「纠正此帧」涂抹、擦除或「此帧隐藏」，再从手工帧继续跟踪。Ctrl+Z 撤销，Ctrl+S 保存含原素材和透明度的工程副本。

双击 `RIFT.html` 可使用浏览器快速跟踪，起始选区和跟踪精度与本机版不同。新 HTML 能离线打开本机精细工程，直接回放、画笔修正和导出，不需要安装模型。带原片透明度的工程请用 edit.18 或更新版本。工程包含素材，请自行保管。

## 从源码准备 Windows x64 版

依赖 Windows .NET Framework 4.8、Edge WebView2 Runtime、Node.js 和 64 位 CPython 3.12（带 pip）、curl.exe。第一次在项目根目录执行以下 PowerShell 命令。已准备好的电脑只需核验或启动。

```powershell
node build.mjs
py -3.12 -X utf8 desktop/prepare.py
& ./desktop/build.ps1
& ./desktop/runtime/python/python.exe -B -X utf8 desktop/prepare.py --check
& ./RIFT-Local.exe
```

- 安装器将运行库放到 `desktop/runtime`，缓存保存在 `desktop/.build/packages`。下载及安装需要数 GB 空间，另留素材、解码和概率图临时空间。准备好完整缓存后，可在同样的环境下用 `py -3.12 -X utf8 desktop/prepare.py --offline` 全新组装。已有目录会受保护，重装需先退出并另行备份旧目录。
- `--check` 只检查本机，校验三个模型的 SHA-256、WebView 文件和 Python 模块加载，打印设备。测试过 NVIDIA GTX 1660 6 GiB。无可用 CUDA 时使用 CPU，耗时可能大幅增加。显存不足、模型缺失或视频解码失败时保留原工程。
- 已固定嵌入式 [CPython 3.12.10](https://www.python.org/downloads/release/python-31210/)、[WebView2 SDK 1.0.4402.50](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4402.50)、[PyTorch 2.7.1 + torchvision 0.22.1 CUDA 12.6](https://pytorch.org/get-started/previous-versions/)。其他 Python 版本见 [requirements.txt](requirements.txt)。
- [SAM 2.1 源码](https://github.com/facebookresearch/sam2/tree/2b90b9f5ceec907a1c18123530e92e794ad901a4) 使用 Apache-2.0，加载 Base+、Large。[Cutie 源码](https://github.com/hkchengrex/Cutie/tree/ec5cdd4cf16f75c73ad785a2f96fb97dbad4125a) 使用 MIT，加载 [base-mega](https://github.com/hkchengrex/Cutie/releases/tag/v1.0)。源码许可证分别保存在 `runtime/lib/sam2` 和 `runtime/lib/cutie`。下载地址和摘要见 [prepare.py](prepare.py)。本机开发验证不包含模型或依赖的再分发许可审查。
- 只有首次准备依赖需要访问软件源。编辑器和分析进程在本机通信，没有 HTTP 监听服务。真实文件可直接读，工程内媒体或不可获得文件路径时按原始字节传输，临时文件按任务放在 `desktop/.build/jobs`。正常完成或取消会清理，电脑断电或强制结束进程可能留下临时文件。
- 源视频沿用编辑器的格式、1 GiB 和 10 分钟限制。精细版按原生帧读取，支持至 4096×2160 像素总量，模型内部仍有缩放。跟踪按每个源帧存 8 位透明度。单轨编码限制约 96 MiB 二进制，复杂长片请先分段。切镜后保持透明，遮挡、重叠、相似背景和运动模糊会影响结果，仍需检查。

开发复测见 [TESTING.md](../TESTING.md)。实际成绩和失败例见 [PROGRESS.md](../PROGRESS.md)。
