# 离线主体识别依赖

- [RITM HRNet18 IT-M](https://arxiv.org/abs/2102.06583)，Samsung Electronics，MIT，见 RITM-LICENSE。来自 [Cutie v1.0 的原始权重](https://github.com/hkchengrex/Cutie/releases/download/v1.0/coco_lvis_h18_itermask.pth)，原文件 SHA-256 为 5f69cfce354d1507e3850bfc39ee7057c8dd27b6a4910d1d2dc724916b9ee32b。以 Cutie 的 gui/ritm 导出固定 320×320 单对象前向网络，保留前次蒙版和双通道点击圆盘。ONNX opset 17，按通道量化大权重到 int8，推理为浮点。ritm.onnx SHA-256 为 09804a34bbedca301cc9adb8f2b15bd7a22fab0870052e48cf2e466d0d5d0933。仅在首次点选时解压。

- [U²-Net](https://github.com/xuebinqin/U-2-Net) 的 U²-Netp 小型显著目标模型，Xuebin Qin 等，Apache 2.0，见 U2NET-LICENSE。[ONNX 文件](https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx) 取自 npm 包 @rmbg/model-u2netp 0.0.1，仅取权重。与 [rembg 下载器](https://github.com/danielgatis/rembg/blob/main/rembg/sessions/u2netp.py) 的校验值 8e83ca70e441ab06c318d82300c84806 一致。SHA-256 为 309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8。
- [Cutie](https://github.com/hkchengrex/Cutie/tree/ec5cdd4cf16f75c73ad785a2f96fb97dbad4125a)，Ho Kei Cheng，MIT，见 CUTIE-LICENSE。使用 [v1.0 cutie-small-mega.pth](https://github.com/hkchengrex/Cutie/releases/download/v1.0/cutie-small-mega.pth)，SHA-256 为 f8b52a9c68e7d84f26d52eb771613ad36f7c6ac46a193e093e12ca39f27dd48f。单对象 448×256、三帧记忆，分为图像编码、记忆写入和解码三部分，ONNX opset 17，按通道 int8 储存大权重，浮点计算。
  - cutie-encode.onnx SHA-256 为 92796a4b44b5c56d2faa57fddf09d916cc81bd57d69d1a769486064702095056。
  - cutie-store.onnx SHA-256 为 c55436de1173eaf041bc1a38f2859cd765681acddd8e68cfae6e04f2dfe8ed49。
  - cutie-segment.onnx SHA-256 为 62335fe1b99a329d9fb869444bf68823913ac441dda27535709645af31c342f1。
- [ONNX Runtime Web 1.31.1](https://www.npmjs.com/package/onnxruntime-web/v/1.31.1) 取 dist 下的 ort.webgpu.bundle.min.mjs 和 ort-wasm-simd-threaded.asyncify.wasm。Microsoft，MIT，见 ORT-LICENSE 和 ORT-ThirdPartyNotices.txt。两个文件的 SHA-256 分别为 c90275ffcd0e74e8929f527840ce9339399bfd45f11a74887e4b81a893907b70、ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec。
- 构建时给已打包的运行库去掉 ES 模块导出、将 import.meta.url 换为 self.location.href，适应双击文件时的普通 Worker，WASM 和权重字节不变。运行时只在本机按需解压，视频分割可用 WebGPU 或单线程 WASM，无需网络或安装 Node。关闭编辑窗释放识别工作线程。
