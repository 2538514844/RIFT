# RIFT 本地验证

在包含 build.mjs 的目录中用 Node 24 运行。浏览器测试依赖 Playwright 及已安装的 Chrome 或 Edge。可用 npm install --no-save --no-package-lock playwright 安装本地测试依赖。生产入口使用仓库自带的脚本。

```powershell
node --test tests/model.test.cjs
node build.mjs
node --test tests/*.test.cjs
# 将 RIFT_FFMPEG 设置为本机 ffmpeg.exe 的绝对路径，启用独立解码比对
node tests/fixtures.cjs  # 在 node_modules/verify/cards 生成本地编号片与脉冲音
node --test --test-concurrency=3 tests/*.e2e.cjs
$env:RIFT_BROWSER='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
node --test --test-concurrency=3 tests/*.e2e.cjs
```

断网测试以根目录 RIFT.html 为准。浏览器可在 file 地址限制开发页图片导出。不得靠删除断言使测试通过。用 git status 和 git diff --check 检查交付文件，只有实际运行的验证写入结果。

真实导出回归要求 FFmpeg 可用。运行 node --test tests/real-export.e2e.cjs 使用 720p，若设置 RIFT_SAMPLES 为本地样片输出目录，则使用 1080p 并保留三份成片和一份工程。请为保留不同轮次的样片使用独立目录。测试片由 tests/fixtures.cjs 生成，带十位二进制帧号、画面中的十进制帧号及左右不同频率的脉冲音。

## 0.5 分阶段验收

| 版本 | 操作与通过条件 |
| --- | --- |
| 0.5.0 | 对照旧版分离控制器，校验依赖、历史容量、撤销分支、构建和旧功能 |
| 0.5.1 | 导入真实音视频与图片，核对探测结果，拒绝非 30 fps、可变帧率和损坏文件，保存重开核对内容 |
| 0.5.2 | 帧号片随机定位、连续播放、快速跳转和缩略图，慢请求不得覆盖新帧 |
| 0.5.3 | 多轨拖动、绑定、吸附、裁剪、拼接、重排，核对切点两侧帧号、锁轨和撤销 |
| 0.5.4 | 剪辑真实音频，核对波形与脉冲、音量、原声、D 标记、连续播放、移动与取消吸附 |
| 0.5.5 | 叠画与灰度蒙版。标记 285 起闪黑 4 帧，只改变 285 到 288 帧背景，人物和声音不变。修改时长与颜色复用遮罩 |
| 0.5.6 | MP4、MOV、WebM 真实下载再独立解码，核对帧号与起音，取消、错误恢复和重复导出 |
| 0.5.7 | 全套双浏览器回归，长序列、频繁寻帧、切换工程和多尺寸布局，记录实测限制 |
