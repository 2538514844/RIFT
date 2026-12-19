# RIFT 本地验证

在包含 build.mjs 的目录中用 Node 24 运行。浏览器测试依赖 Playwright 及已安装的 Chrome 或 Edge。可用 `npm install --no-save --no-package-lock playwright@1.62.1` 安装本地测试依赖。生产入口使用仓库自带的脚本。

```powershell
node --test tests/model.test.cjs
node build.mjs
node --test tests/*.test.cjs
# 将 RIFT_FFMPEG 设置为本机 ffmpeg.exe 的绝对路径，或把 ffmpeg 放入 PATH
node tests/fixtures.cjs  # 在 node_modules/verify/cards 生成本地编号片与脉冲音
node --test --test-concurrency=3 tests/*.e2e.cjs
node --test tests/long-export.cjs  # 单独进行完整的十分钟导出与逐帧复核
$env:RIFT_BROWSER='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
node --test --test-concurrency=3 tests/*.e2e.cjs
```

断网测试以根目录 RIFT.html 为准。浏览器可在 file 地址限制开发页图片导出。不得靠删除断言使测试通过。用 git status 和 git diff --check 检查交付文件，只有实际运行的验证写入结果。

真实导出回归要求 FFmpeg 可用。运行 node --test tests/real-export.e2e.cjs 使用 720p，若设置 RIFT_SAMPLES 为本地样片输出目录，则使用 1080p 并保留三份成片和一份工程。请为保留不同轮次的样片使用独立目录。测试片由 tests/fixtures.cjs 生成，带十位二进制帧号、画面中的十进制帧号及左右不同频率的脉冲音。

## 不同比例与长工程复测

- 由编号片生成 12 帧的 3840 × 2160 横片和 1080 × 1920 竖片，检查预览读取尺寸、原始取帧尺寸、连续拼接导出与画面比例。
- `tests/stability.e2e.cjs` 从两个有声视频生成 120 个片段、600 个标记和 120 段配乐的 18000 帧工程。快速定位 200 次后停到 17999，导出最后 12 帧核对编号，再与旧照片工程反复切换。用 1920 × 1080、1366 × 768、1040 × 680、390 × 844 的浏览器窗口检查轨道对齐与导出窗口。窗口尺寸测试不能替代真机触控验证。
- `tests/long-export.cjs` 使用两个 384 × 216 的编号测试片交替拼出 120 段，每段 150 帧。导出整段 720p MOV，FFmpeg 在浏览器之外逐帧读取编号，检查 2400 处脉冲或静音，并核对 48 kHz 双声道采样总量。需要预留临时磁盘空间，成片约 244 MB。此项验证时长、连续编码和音画对齐，不代表大码率 4K 能在所有设备顺畅运行。
- 手动复查时，把视频从文件夹拖到已有片段上，确认只新增素材。点视频开始剪辑，在预览区帧号框输入 124，直接按 Ctrl+S。重开下载的工程后应停在 124，素材可播放。拖入工程文件应提示从工程菜单打开，不能替换当前工程。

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
