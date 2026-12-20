# 离线主体识别依赖

- [U²-Net](https://github.com/xuebinqin/U-2-Net) 的 U²-Netp 小型显著目标模型，Xuebin Qin 等，Apache 2.0，见 U2NET-LICENSE。[ONNX 文件](https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx) 取自 npm 包 @rmbg/model-u2netp 0.0.1，仅取权重。与 [rembg 下载器](https://github.com/danielgatis/rembg/blob/main/rembg/sessions/u2netp.py) 的校验值 8e83ca70e441ab06c318d82300c84806 一致。SHA-256 为 309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8。
- [ONNX Runtime Web 1.24.3](https://www.npmjs.com/package/onnxruntime-web/v/1.24.3) 仅取 dist 下的 ort.wasm.bundle.min.mjs 和 ort-wasm-simd-threaded.wasm。Microsoft，MIT，见 ORT-LICENSE 和 ORT-ThirdPartyNotices.txt，来自 v1.24.3 标签。两个文件的 SHA-256 分别为 9f716d6e3c4280dcced6f0fcb9814c1d7630de83d8177880a2ef445fe48ca913、be0e129949062ad50290ef94683fac8be5bb6156f709e030b7a5f1661a2f6c17。
- 构建时给已打包的运行库去掉 ES 模块导出、将 import.meta.url 换为 self.location.href，适应双击文件时的普通 Worker，WASM 和权重字节不变。运行时只在本机按需解压这些内置文件和启动单线程 WASM，无需网络或安装 Node。关闭编辑窗释放识别工作线程。
