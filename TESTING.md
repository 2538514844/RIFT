# RIFT 本地验证

## edit.32 · 主体精修和手持物保留

1. 复用 edit.31 的离线环境、桌面运行库和增强包。使用原录像直接解码 54445–54624 帧，起点 54530 框选一次。依次跑 B 和 AB，保存每次 `engine.process` 的 `observe` 跟踪记录、逐帧 `emit` 结果及报告。旧版基线为 edit.31 的同一请求。两次跟踪记录都应与基线相同。用 `alpha_codec.unpack_alpha` 解到 1080 × 1920，逐像素检查丢失帧、主体及遮挡孔洞，检查 AB 的两份初始图相同、自动结果相对初始图不翻转 128 阈值、复跑的 B 与单独 B 相同。
2. 对旧 B、V2 工程、融合跟踪、仅修复精修输入、新自动 B 和 V3 工程分别测同一组手臂、武器及背景样区。原始样区共 61 帧、406 组，不作为模型输入。工程素材帧加 54381 得到录像帧。用实际启用蒙版的工程 71–141 帧去重，取素材 180–203、205、207、208。另查连续 180–208 帧及工程保留的 105–242 帧。灰底只合成同帧原片和保存的透明度，禁用特效与颜色净化。
3. 在工程副本替换人物轨和区域透明度，保留自动层。重开对照全部 138 帧，核对局部修正重置、嵌入媒体、时间映射、遮挡和音频。用本机离线入口导出完整时间轴，解码比对成片和预览。用 Chrome、Edge 断网分别检查主体、曲线、特效、保存和导出。

本机实跑调用 `engine.process(src, request, models, work, emit, observe=observe)`。其中 `src` 为 `source_frames.Source` 读取原录像，`models` 指向 `desktop/runtime/models`，每次使用独立空工作目录。请求如下，第二次将 `edgeMode` 改为 `AB`。

```json
{"w":1920,"h":1080,"fps":60,"nativeFrames":120057,"first":54445,"last":54624,"origin":54530,"box":[922,485,1021,650],"edgeMode":"B"}
```

按 edit.31 设置本机测试工程、FFmpeg 和 Node 环境。执行以下回归。

```powershell
$python = (Resolve-Path './desktop/runtime/python/python.exe').Path
foreach ($suite in 'subject','anchor') {
  & $python -B -X utf8 -m unittest discover -s "research/$suite" -p 'test_*.py'
}
node --test --test-concurrency=1 tests/*.test.cjs
foreach ($exe in 'C:\Program Files\Google\Chrome\Application\chrome.exe','C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe') {
  $env:RIFT_BROWSER = $exe
  node --test --test-concurrency=1 tests/precision.e2e.cjs tests/precision-quick.cjs tests/subject-curves.e2e.cjs tests/scene-fx.e2e.cjs
}
```

**问题与修复。** 旧精修绕过融合，新的单层模式改读最终跟踪记录。仅接回融合就能保留大部分肩臂，剑身样区仍只有 18.22%。第一轮持物复核用补回的手腕重算接触点，素材 189 的运动判断因此拒绝了整段。改为优先按原轮廓测接触，缺少接触时才取另一条手部轨迹。运动拒绝不填该帧，两侧各自需要独立的连续证据，真实观测断档则放弃配对。补测发现小块分离物件可借主件的接触点进入，已要求各副分量分别靠近主体或主件。测试覆盖分离竞争物、经手分开的握柄、反向估计、细线、空帧、孔洞与人工提示。

**实测。** GTX 1660，3 秒原片，1 个起始框，0 个追加提示。B 共 336.572 秒，跟踪 254.457 秒。AB 共 388.061 秒，跟踪 289.396 秒。各处理 156 个 ViTMatte 图块。两次 180 帧跟踪记录与旧版相同，空 33 帧，复核持物 26 帧，进度单调。A、B 有 759,667 个透明度值不同，初始前景分类翻转均为 0，复跑 B 与制作时 B 的逐帧细节一致。主体 Python 144/144、锚点 Python 34/34、Node 180/180、两个浏览器专项各 22/22 通过。未改 UI，未重建 HTML，未跑浏览器全量套件。

**相同素材的对照。** 在慢动作的 27 个不同素材帧上按样区像素加权，透明度 ≥128 计为前景。按 V2 工程、仅接回融合、新自动 B、V3 工程的顺序，肩甲和前臂为 19.15%、96.75%、99.91%、99.97%，剑身为 34.15%、18.22%、99.94%、99.94%。17 个无遮挡帧的肩臂为 18.19% → 99.98%，剑身为 40.53% → 99.90%。V3 未叠加旧手补，另用工程局部修正处理 20 个素材帧，其中慢动作使用 17 帧。43 处擦除、12 处保留，主要处理轮廓外粒子、自剑接缝和可见手腕、肩臂。补测肩臂难点自动保留 47.09%，工程修正后 100%。轮廓外粒子补测区从 V2 的 1,088 个到自动的 1,697 个，手修后 0 个。补测仅用于查错，样区比例不能当作整图精度。

**误选与闪烁。** 原自剑样区在素材 203 的蓝色腿甲交界从 121 个变为 128 个，持物复核在该区没有新增。另一组自剑及护手样区由 185 个降到 98 个，没有新增位置。两组各内缩 6 像素，V3 内部均为 0。以原片窗口 x=[570,1250)、y=[75,1065) 计算 `matte_motion.correspondence(precise=True)`，置信度 >0.70、双向误差 <1.3 像素、色差均方根 <12，两端透明度 ≥192 而中间 <64 或相反，计一次三帧反跳。慢动作 6,383,510 个可信点上，V2、仅接回融合、自动 B、V3 分别为 6,619、359、462、245。最大一处 141 个像素位于素材 202 快速摆动的剑尖。连续素材 180–208 帧为 7,667 → 343。仍有小范围新变化，指标也受快速位移和光流误差影响。

**工程复核。** 本机 `../RIFT-PVP-Funk-V3/` 下保存独立工程、成片和对照，参数、样区、逐帧阈值和时序记录见其 `数据/`。三项嵌入媒体、178 帧时间映射和混音不变，两个 MP4 音频解码后逐字节相同。重开 138 张蒙版逐像素相同，重置局部修正可恢复自动层。两个浏览器各抽查 11 张预览，像素一致。成片与对应预览的 RGB 平均绝对差 0.0002–1.3063，满量程 255。六部视频均通过帧数、时间戳及 FFmpeg 全长解码检查。快速遮挡的缺口、接缝、贴身粒子和原片 HUD 仍可见。未据单一素材推断其他镜头的精度。

## edit.31 · 音乐剪辑

1. 在离线入口打开示例，进入音乐剪辑。分别以三档速度播放两秒，记录声音和预览前进的工程帧，预期约 60、30、6 帧。播放中切换，暂停、选段循环并退出。对比切换前后的工程、音量和导出时间。
2. 在有标题的镜头用空格振动，随后按 J 逐渐变黑再恢复。长按、同帧重按、切点前后连续敲击，检查不停止播放、不重复写入、不改运镜或音轨。改键后刷新并试一次冲突键，在帧号框、弹窗和普通剪辑中检查快捷键隔离。
3. 单击时间轴的拍点，横拖调时间，上下调强度，调紫色手柄。检查 Esc、失焦、指针取消、增删键、锁定、隐藏、复用预设和一次撤销。重开有声工程，比较原片、振动、渐黑、全黑及恢复帧的预览与无损导出。

复用 edit.29 的 Node、Playwright、FFmpeg、测试卡和旧工程环境。音乐专项使用内置练习音乐和本地测试卡 `clock.mov`。完整浏览器回归还需设置 edit.29 列出的主体与锚点工程变量，本次 `RIFT_ANCHOR_PROJECT` 使用 `node_modules/verify/anchor28/native.rift`。两个浏览器分别在断网环境执行。

```powershell
node build.mjs
node --test --test-concurrency=1 tests/*.test.cjs
foreach ($exe in 'C:\Program Files\Google\Chrome\Application\chrome.exe','C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe') {
  $env:RIFT_BROWSER = $exe
  node --test --test-concurrency=1 tests/*.e2e.cjs tests/precision-quick.cjs
}
```

选择本机至少 90 帧、未添加卡点的 .rift 工程。使用 `desktop/build.ps1 -Test` 生成的测试宿主，核对本次新产生的结果。宿主切换三档速度并录入，检查撤销、重做、旧图层引用、全黑帧及振动帧保存重开。

```powershell
$env:RIFT_HOST_TEST_MEDIA = (Resolve-Path ../RIFT-Perspective-P5/01-四字手动修正.rift).Path
$env:RIFT_HOST_TEST_CONFIG = '{"rhythm":true}'
$previous = (Get-Content desktop/.build/latest-test.txt -Raw).Trim()
Start-Process ./RIFT-HostCheck.exe -WindowStyle Hidden -Wait
$run = (Get-Content desktop/.build/latest-test.txt -Raw).Trim()
if ($previous -eq $run) { throw '宿主未启动测试' }
Get-Content "desktop/.build/host-$run.json"
```

### 音乐剪辑实测与修复

- Node 180/180。Chrome 118/118，Edge 118/118，无跳过或取消。Chrome 在运行到音乐剪辑专项前更新了补拍排序，新增的倒序点选测试随全套执行。Edge 使用最终构建完整重跑。
- Chrome 连续三档播放内置示例，每档约 2 秒，播放头依次前进 60、30、6 帧。20 次交替触发全部写入，按键回调耗时最长 18 ms。原速有两次按键按声音时钟写入显示帧的下一帧，半速和十分之一速的记录均与显示帧一致。此记录不含人工反应和外接设备延迟。检查窗口宽度 320、375、412、881、940、1040、1440 像素，小屏在「属性」打开曲线。
- 初次三档音源检查发现 Web Audio 以单精度回读 `0.10000000149011612`。新测试按 `Math.fround` 比较参数，独立核对播放头实际前进帧数。首轮本机四字工程在 0.1× 显示第 13 帧、写入第 12 帧。关闭音乐模式的半帧预读提前显示后，138 帧工程的三次显示帧和写入帧分别为 4/4、9/9、13/13。增加受控时钟下的锚点预读回归。
- 倒序在 294、289、286 帧补录渐黑，原先最后添加的色块遮住后两拍的起点，点 294 会选到 286。现在按工程时间插入色块，放大后逐个点击三拍均能选到对应起点。
- `clock.mov` 在 0.1× 预览下导出第 30–46 帧的无损 MOV。FFmpeg 解码得到 17 帧，第 30、36、38、46 帧分别与振动、渐黑、全黑、恢复的预览 RGB 逐字节相同。48 kHz 双声道原声的每个样本与原片对照相差不超过 1 个 16 位 PCM 单位。
- 最终构建的本机四字工程再次录入，三档分别为 5/5、10/10、14/14。用 Chrome 重开宿主输出的 `test-$run.rift`，核对前景和四个空间字。关闭音乐卡点轨，第 5 帧不再附加振动，第 15 帧恢复可见，第 25 帧保持原样。重新显示该轨，0.1× 下无损导出第 5–25 帧。解码得到 21 帧，第 5、9、10、12、14、15、16、19、23、24、25 帧与预览逐像素相同。
- 使用内置「夏夜漫游」制作 25 拍练习工程，重开后在 0.1× 预览设置下导出 1920×1080 MP4。独立读取 720 帧时间戳，间隔 1/30 秒。FFmpeg 完整解码 24 秒视频与 1,152,000 个单声道 AAC 采样，5 个全黑帧位于 3、7.5、10、13.5、19.5 秒。抽查 10 帧，压缩后 RGB 平均绝对差最大为 1.3261/255。工程和成片仅存放于本机 `../RIFT-Music-31/`。
- Windows 上浏览器读取离线入口期间，第二次覆盖构建遇到一次 `EPERM`，原入口保持完整。改在独立目录只从 Git 暂存区检出 `build.mjs` 与 `ui/`，连续构建两次。二者和待提交的 `RIFT.html` 都是 64,290,551 字节，SHA-256 均为 `d8672629e0db2f24aac3f5111f9c05dd73e46462f08d089c4a263ccc37af41c6`。

## edit.30 · 固定朝向与手动修正

使用下节的 Node、FFmpeg、浏览器和本机 Python 环境。空间字端到端测试使用小视频和合成的相机数据，无需 PVP 录屏。

```powershell
node build.mjs
node --test --test-concurrency=1 tests/*.test.cjs
& $py -B -X utf8 -m unittest discover -s research/anchor -p 'test_*.py'
foreach ($exe in 'C:\Program Files\Google\Chrome\Application\chrome.exe','C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe') {
  $env:RIFT_BROWSER = $exe
  node --test --test-concurrency=1 tests/spatial-editor.e2e.cjs
}
```

在原四字工程第 125 帧先只调一层并取消，再应用一次。检查其余三层、前后帧、撤销、重做和删除。再用同机位四层加前后各一源帧的过渡，保存重开，比较所有工程帧。分别在贴墙、悬空检查无损导出 RGB。详见[工程复核](docs/ANCHOR-PERSPECTIVE.md)。

## edit.29 · 主编辑器锚点与抖动回归

[验收步骤、阈值与结果](docs/ANCHOR-CHECKS.md) · [原片和独立页复现](docs/ANCHOR-V1.md#本机复现)。保留 edit.27 宽框双标记断言，按选区重新定位后另量同一平面的格心。独立贴图、主编辑器成片和实时预览分别检查。原片、模型、测试工程均仅在本机。

在仓库根目录执行。下述 `base.rift` 含前景，工程 138 帧，参考帧 44。测试宿主先取消一次，按顺序跑光流和 CoTracker3、模式切换、预览与保存重开。浏览器用例使用它生成的双轨工程。另将 `RIFT_ANCHOR_PROJECT` 指向 `node_modules/verify/anchor28/native.rift` 复测旧格式。

```powershell
node build.mjs
& ./desktop/build.ps1
& ./desktop/build.ps1 -Test
$py = './desktop/runtime/python/python.exe'
$w = 'node_modules/verify/anchor29'
$env:RIFT_HOST_TEST_MEDIA = (Resolve-Path node_modules/verify/anchor28/base.rift).Path
$env:RIFT_HOST_TEST_CONFIG = '{"anchor":true,"engines":["lk","cotracker3"],"region":[[744,464],[871,581]],"review":true}'
Start-Process ./RIFT-HostCheck.exe -WindowStyle Hidden -Wait
$run = (Get-Content desktop/.build/latest-test.txt -Raw).Trim()
Get-Content "desktop/.build/host-$run.json"
$env:RIFT_ANCHOR_PROJECT = (Resolve-Path "desktop/.build/test-$run.rift").Path
$env:RIFT_ANCHOR_PACKAGE = (Resolve-Path "$w/strict").Path
$env:RIFT_SUBJECT_PROJECT = (Resolve-Path ../RIFT-Matte-23/projects/pvp.rift).Path
$env:RIFT_SUBJECT_TARGET = (Resolve-Path ../RIFT-Matte-23/projects/held-block.rift).Path
$env:NODE_PATH = (Resolve-Path node_modules/verify/vos/node_modules).Path
$env:RIFT_FFMPEG = (Resolve-Path node_modules/verify/node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe).Path
node --test --test-concurrency=1 tests/*.test.cjs
& $py -B -X utf8 -m unittest discover -s research/anchor -p 'test_*.py'
& $py -B -X utf8 -m unittest discover -s research/subject -p 'test_*.py'
foreach ($exe in 'C:\Program Files\Google\Chrome\Application\chrome.exe','C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe') {
  $env:RIFT_BROWSER = $exe
  node --test --test-concurrency=1 tests/*.e2e.cjs tests/precision-quick.cjs
}
```

用下列参数重建七份样片。近战使用上面的 `base.rift`，天空使用无前景的 `sky-base.rift`（工程 100 帧、参考帧 49）。测试宿主走编辑器真实的添加、切换、摆放、试播、保存重开及导出按钮。每次核对宿主结果，避免把上一次生成的文件当作本次输出。

```powershell
function Invoke-RiftAnchorMovie([string]$Prefix, [string]$Project, [string]$Config) {
  $env:RIFT_HOST_TEST_MEDIA = (Resolve-Path $Project).Path
  $env:RIFT_HOST_TEST_CONFIG = $Config
  $previous = (Get-Content desktop/.build/latest-test.txt -Raw).Trim()
  Start-Process ./RIFT-HostCheck.exe -WorkingDirectory (Get-Location).Path -WindowStyle Hidden -Wait
  $run = (Get-Content desktop/.build/latest-test.txt -Raw).Trim()
  $report = Get-Content "desktop/.build/host-$run.json" -Raw -Encoding utf8 | ConvertFrom-Json
  if ($previous -eq $run -or !$report.pass) { throw '宿主验证失败' }
  foreach ($ext in 'rift','mp4') {
    Copy-Item -LiteralPath "desktop/.build/test-$run.$ext" -Destination "$w/$Prefix.$ext"
  }
  $report
}
$base = 'node_modules/verify/anchor28/base.rift'
Invoke-RiftAnchorMovie 'wall5' $base '{"anchor":true,"engines":["cotracker3"],"mode":"plane","region":[[744,464],[871,581]],"corners":[[520,447],[884,450],[891,599],[529,607]],"order":[0,3,1,2],"title":"RIFT","movie":true,"review":true}'
Invoke-RiftAnchorMovie 'air6' $base '{"anchor":true,"engines":["cotracker3"],"spot":[765,405],"mode":"pin","fixed":true,"title":"RIFT","movie":true,"review":true}'
Invoke-RiftAnchorMovie 'sky4' "$w/sky-base.rift" '{"anchor":true,"engines":["cotracker3"],"spot":[728,315],"fixed":true,"mode":"pin","title":"RIFT","movie":true,"noMatte":true,"review":true}'
Invoke-RiftAnchorMovie 'zoom6' $base '{"anchor":true,"engines":["cotracker3"],"spot":[765,405],"mode":"pin","fixed":false,"title":"RIFT","movie":true,"review":true}'
Invoke-RiftAnchorMovie 'air6-lk' $base '{"anchor":true,"engines":["lk"],"spot":[765,405],"mode":"pin","fixed":true,"title":"RIFT","movie":true,"review":true}'
Invoke-RiftAnchorMovie 'zoom6-lk' $base '{"anchor":true,"engines":["lk"],"spot":[765,405],"mode":"pin","fixed":false,"title":"RIFT","movie":true,"review":true}'
Invoke-RiftAnchorMovie 'wall5-lk' $base '{"anchor":true,"engines":["lk"],"mode":"plane","region":[[744,464],[871,581]],"corners":[[520,447],[884,450],[891,599],[529,607]],"order":[0,3,1,2],"title":"RIFT","movie":true,"review":true}'
```

每份成片用同名工程复核。采集器检查 H.264/AAC、时间戳、采样率、声道、独立无损导出、帧序与定位。`RIFT_ANCHOR_CAPTURE_REVIEW` 在试播计时结束后从画布逐帧读取 RGBA，七份共约 816 MiB。加 `--review` 后先验收完整 MP4，再用同一套运动阈值核对 360p 试播。后者按双线性放大到 1080p 度量，保存独立的 `-draft-stability.csv`。下列 `$env:RIFT_PVP_SOURCE` 指向原片，旧基准和 B 前景见[原片复现](docs/ANCHOR-V1.md#本机复现)。

```powershell
$names = @('wall5','air6','sky4','wall5-lk','zoom6','air6-lk','zoom6-lk')
$paths = $names | ForEach-Object { "$w/$_" }
$env:RIFT_BROWSER = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
$env:RIFT_ANCHOR_CAPTURE_REVIEW = '1'
node tests/anchor-samples.cjs @paths
Remove-Item -LiteralPath Env:RIFT_ANCHOR_CAPTURE_REVIEW
$check = @('--source',$env:RIFT_PVP_SOURCE,'--matte','node_modules/verify/anchor27/house.jsonl','--baseline','../RIFT-Anchor-V1','--review')
& $py -B -X utf8 research/anchor/verify_editor.py @check "$w/wall5" "$w/air6" "$w/wall5-lk" "$w/air6-lk"
& $py -B -X utf8 research/anchor/verify_editor.py @check --follow-zoom "$w/zoom6" "$w/zoom6-lk"
& $py -B -X utf8 research/anchor/verify_sky.py --source $env:RIFT_PVP_SOURCE --review "$w/sky4"
& $py -B -X utf8 research/anchor/verify_holdout.py --source $env:RIFT_PVP_SOURCE --out "$w/new-sky"
& $py -B -X utf8 research/anchor/verify_holdout.py --source $env:RIFT_PVP_SOURCE --out "$w/new-column" --column
```

单独跑实时播放，避免和其他编码任务争抢资源。每轮保存画布写入和独立刷新读取的帧号及时间。检查 `missing` 与 `missedRefresh`，时间分析将首帧、第一到第二帧、末尾高清恢复单列。浏览器回调无法证明显示面板的实际呈现时间。另用 60、90、120、144 Hz 的模拟刷新和 128、384、480、512 个采样的音频块检验匀速播放、跳转、时钟回退和停顿。先在独立的受控播放中固定音频时钟，逐次前进一帧，检查每个预读画面与试播 RGBA 逐字节相同。另对六个含前景工程逐帧比较全幅与局部合成，必须命中快速解码且像素差为零。

```powershell
$env:RIFT_ANCHOR_COMPARE_LIVE = '1'
node tests/anchor-samples.cjs @paths
Remove-Item -LiteralPath Env:RIFT_ANCHOR_COMPARE_LIVE
$env:RIFT_ANCHOR_COMPARE_FOREGROUND = '1'
node tests/anchor-samples.cjs "$w/wall5" "$w/air6" "$w/wall5-lk" "$w/zoom6" "$w/air6-lk" "$w/zoom6-lk"
Remove-Item -LiteralPath Env:RIFT_ANCHOR_COMPARE_FOREGROUND
$env:RIFT_ANCHOR_REPLAYS = '3'
foreach ($exe in 'C:\Program Files\Google\Chrome\Application\chrome.exe','C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe') {
  $env:RIFT_BROWSER = $exe
  node tests/anchor-samples.cjs @paths
}
Remove-Item -LiteralPath Env:RIFT_ANCHOR_REPLAYS
node tests/anchor-cadence.cjs @paths
$env:RIFT_HOST_TEST_CONFIG = '{"anchor":true,"replay":true}'
foreach ($path in $paths) {
  $env:RIFT_HOST_TEST_MEDIA = (Resolve-Path "$path.rift").Path
  $previous = (Get-Content desktop/.build/latest-test.txt -Raw).Trim()
  Start-Process ./RIFT-HostCheck.exe -WorkingDirectory (Get-Location).Path -WindowStyle Hidden -Wait
  $run = (Get-Content desktop/.build/latest-test.txt -Raw).Trim()
  $result = Get-Content "desktop/.build/host-$run.json" -Raw -Encoding utf8 | ConvertFrom-Json
  if ($previous -eq $run -or !$result.pass) { throw '重开播放失败' }
  $result.summary
}
```

## 轻量 2.5D 锚点 V1 · edit.27 独立原型

1. 读取原片和同帧的 V1 B 前景。检查源帧范围、尺寸、帧率、遮罩偏移和软边。少一帧或尺寸不符应报错。主编辑器和抠图引擎不参与改动。
2. 用合成平面验证钉点、四角投影、手动关键帧优先、低置信度与完全遮挡。用同一参考四角分别跑本机 CoTracker3 和 LK 光流，检查两份 JSON 的帧号、矩阵、置信度和遮挡，拒绝无效版本和退化几何。缺权重时必须明确失败。
3. 在 Minecraft PVP 原片中挑一面墙，以独立可见的墙纹检查文字有无滑动。检查镜头运动、人物穿过、运动模糊和画面边界。导出无操作界面的发光文字成片，重新解码核对长度、帧率、尺寸和遮挡。
4. 断网打开独立页面，播放、暂停、定位、切换引擎和网格。核对跳转前后同帧，检查前景遮住字和光晕。回归旧工程与现有模型测试，记录 GPU、耗时、权重来源和问题。

实际运行命令见[锚点说明](docs/ANCHOR-V1.md#本机复现)。[抽查坐标](tests/anchor-wall-points.json)只供 `verify_pvp.py` 使用。按参考帧门格和石阶的角点投影到另外 11 帧，在 1080p 原片上量欧氏距离。该样片回归阈值为中位数小于 6 像素、最大值小于 12 像素。不得把这些阈值当作通用精度承诺。逐帧检查前景 PNG 的 RGB 和透明度、实心遮挡、成片中的文字与两种播放速度。另用浏览器核对两条轨迹全部四角投影、首尾帧、循环、跳转、切换和窄屏。

## edit.26 · 抠图 V1 封板

1. 本机新建视频主体，直接拖框或点选。确认界面预选 B，请求只传 B。改选 A、A/B 或原有分层精修，关闭后新建仍是 B。浏览器快速跟踪、静图和旧工程沿用原入口。
2. 在 B 的结果中打开高级调整，手工补一笔，再点「传播修正」。检查默认方向为双向、修改覆盖前后帧、保存重开结果相同。保留旧分层模式的回归测试。
3. 运行下方构建和 Node 测试，浏览器用例运行 `tests/precision.e2e.cjs`、`tests/precision-quick.cjs` 和 `tests/subject-curves.e2e.cjs`。核对 STATUS.md 不超过 30 行。

## edit.25 · Minecraft 边缘 A/B

1. 固定一次起框和同一份 Cutie 浮点输出，检查从小图恢复到原图尺寸的插值方法。记录指定帧、软边像素和零覆盖帧。禁止把硬选区放大后再充作软概率。
2. A 跳过 ViTMatte。B 只让 ViTMatte 处理内外各 3 个原片像素的窄带。比较引导滤波前后、去溢色和细线。保持跟踪和检测不变。
3. 在同一段 1080p60 原片上取 180 帧，核对 A/B 的时间、取景与图像尺寸。保留可暂停、切换、逐帧和放大查看的无损边缘。检查关闭、切换、应用和重开，默认路径回归。

本机版导入原片，选「蒙版 → 框选并跟踪 → 边缘 A/B 对比」。复测样片使用源帧 35685 至 35864，起框帧 35718，框为 [935,385,1180,625]。查看第 49、65、119 个段内帧，切换时帧号、缩放、用作初始值的软图应一致。对比页的「旧边缘重建」只对相同的 Cutie 输入执行 `resolve.edge_alpha`。统计口径为原图 50% 等值线的 7×7 形态梯度范围，选择输入透明度 21～234，统计输出 0 或 255 的数量。

运行下方 edit.24 的构建、Node 和浏览器命令。新增用例在 `tests/precision.e2e.cjs`，使用模拟宿主检查 A/B 草稿、取消、缺帧、同帧切换与保存。运行 `./desktop/runtime/python/python.exe -B -X utf8 -m unittest discover -s research/subject -p 'test_*.py'`。真机重放采用 `inference.Maps` 缓存、`edge_modes.source_crop` 和 `process_edges`，独立跑完整 `engine.process` 时将 `edgeMode` 设为 `AB`。对比两版 auto 透明度和解码后原片的坐标。

## edit.24 主体曲线

1. 离线打开 edit.23 的 `pvp.rift`，在工程第 54 帧进入主体曲线。另测「框选并跟踪 → 创建主体层」和手工「提取主体」。打开面板不改工程，不触发识别。选中主体后常用曲线在属性区顶部。
2. 在 54 帧点发光，检查峰值位于当前帧，前后回到零。添加描边和闪色，分别改时机、强度、颜色和贝塞尔手柄。拖动中有临时预览，松开一次撤销。Esc、失焦、取消和锁轨不能写入工程。验证切换参数、增删点、片头片尾、裁剪偏移及短片段。
3. 把组合存为本机预设，换一个主体在不同播放头处套用。检查锚点、颜色和曲线，原素材、蒙版、音频及其他特效保持不变。一次撤销还原。保存重开并对照无损 MOV 与预览。回归原有运镜曲线、特效栈和精修入口。

在仓库目录按顺序运行。最后一个用例使用本机素材，未设置 `RIFT_SUBJECT_PROJECT` 时跳过。设置 `RIFT_SUBJECT_TARGET` 可追加换工程复用验证。试播前打开循环，确认自动回到原帧且循环开关保留。两个真实样片分别在第 54 和第 30 帧按同一个预设峰值检查无损 RGB。

```powershell
node build.mjs
node --test --test-concurrency=1 tests/*.test.cjs
$env:NODE_PATH = (Resolve-Path node_modules/verify/vos/node_modules).Path
$env:RIFT_FFMPEG = (Resolve-Path node_modules/verify/node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe).Path
$env:RIFT_SUBJECT_PROJECT = (Resolve-Path ../RIFT-Matte-23/projects/pvp.rift).Path
$env:RIFT_SUBJECT_TARGET = (Resolve-Path ../RIFT-Matte-23/projects/held-block.rift).Path
foreach ($browser in 'C:\Program Files\Google\Chrome\Application\chrome.exe','C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe') {
    $env:RIFT_BROWSER = $browser
    node --test --test-concurrency=1 tests/subject-curves.e2e.cjs tests/curves.e2e.cjs tests/precision.e2e.cjs tests/scene-fx.e2e.cjs
}
```

视频抠像专项从 [edit.19 基准](docs/VIDEO-MATTE-CHECKS.md)开始，独立检查渲染、自动及手动处理、真实素材和未见片段。

本机版在同一 PowerShell 会话使用已准备好的测试宿主，读取现有主体，不运行推理。检查返回的 pass、峰值、帧数和已保存工程。原片、模型和测试宿主运行库均不入库。

```powershell
& ./desktop/build.ps1 -Test
$env:RIFT_HOST_TEST_MEDIA = $env:RIFT_SUBJECT_PROJECT
$env:RIFT_HOST_TEST_CONFIG = '{"curves":true}'
Start-Process -FilePath (Resolve-Path ./RIFT-HostCheck.exe) -WorkingDirectory (Get-Location).Path -WindowStyle Hidden -Wait
$run = (Get-Content 'desktop/.build/latest-test.txt' -Raw).Trim()
$check = Get-Content -LiteralPath "desktop/.build/host-$run.json" -Raw | ConvertFrom-Json
if (!$check.pass) { throw ($check | ConvertTo-Json -Depth 8) }
Get-Item -LiteralPath "desktop/.build/test-$run.rift"
```

## edit.23 前景恢复与编辑器验证

先按[专项方法](docs/VIDEO-MATTE-CHECKS.md)冻结数据，正式验收只读已有结果。参见[实测报告](docs/VIDEO-MATTE-RESULTS.md)。在仓库根目录依次执行，不同时跑模型和浏览器重负荷测试。若本机测试依赖不在默认目录，替换为实际路径。

```powershell
node build.mjs
node --test --test-concurrency=1 tests/*.test.cjs
& ./desktop/runtime/python/python.exe -B -X utf8 -m unittest discover -s research/subject -p 'test_*.py'
$env:NODE_PATH = (Resolve-Path node_modules/verify/vos/node_modules).Path
$env:RIFT_FFMPEG = (Resolve-Path node_modules/verify/node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe).Path
foreach ($browser in 'C:\Program Files\Google\Chrome\Application\chrome.exe','C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe') {
    $env:RIFT_BROWSER = $browser
    node --test --test-concurrency=1 tests/precision.e2e.cjs
    node --test --test-concurrency=1 tests/alpha-rgb.e2e.cjs tests/mask-track.e2e.cjs tests/feather.e2e.cjs tests/quality.e2e.cjs
}
```

使用已构建的测试版宿主 `RIFT-HostCheck.exe`。两项分别验证真实补框与真实工程双吸管，测试坐标不得进入推理代码。检查实际 JSON 和新工程，进程退出码不能代替 pass。

```powershell
function Invoke-RiftMatteHostCheck {
    $old = Get-Content desktop/.build/latest-test.txt -ErrorAction SilentlyContinue
    Start-Process -FilePath (Resolve-Path ./RIFT-HostCheck.exe) -WorkingDirectory (Get-Location).Path -WindowStyle Hidden -Wait
    $run = Get-Content desktop/.build/latest-test.txt
    if ($run -eq $old) { throw '测试宿主没有创建新记录' }
    $result = Get-Content "desktop/.build/host-$run.json" -Raw -Encoding utf8 | ConvertFrom-Json
    if (!$result.pass) { throw "宿主测试失败 $run $($result.message)" }
    $result
}
$env:RIFT_HOST_TEST_MEDIA = (Resolve-Path node_modules/verify/cards/motion-subject.mp4).Path
$env:RIFT_HOST_TEST_CONFIG = '{"d":7,"sourceIn":15,"frame":3,"cancel":true,"extra":{"n":38,"box":[130,9,253,208]}}'
Invoke-RiftMatteHostCheck
$env:RIFT_HOST_TEST_MEDIA = (Resolve-Path ../RIFT-Matte-23/projects/held-block.rift).Path
$env:RIFT_HOST_TEST_CONFIG = '{"project":true,"samples":[["sample",994,510],["sampleFg",950,518]],"diameter":20,"points":[[950,518]],"span":6,"tolerance":10,"offset":46}'
Invoke-RiftMatteHostCheck
$env:RIFT_REFINED_PROJECT = $env:RIFT_HOST_TEST_MEDIA
$env:RIFT_REFINED_STROKES = '{"offset":46,"strokes":[{"layer":0,"tool":"sample","points":[[994,510]]},{"layer":0,"tool":"sampleFg","points":[[950,518]]},{"layer":0,"tool":"recover","diameter":20,"points":[[950,518]],"tolerance":10}]}'
$env:RIFT_REFINED_RESULTS = Join-Path (Get-Location).Path ("node_modules/verify/manual-" + [guid]::NewGuid().ToString('N'))
$env:RIFT_BROWSER = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
node --test tests/refine-correction.cjs
```

本次补框测试曾错误等待自动返回第 36 帧。应核对画布停在补框帧 38，再显式跳到 36，检查有附属物的帧显隐并复原。冷启动首次事件最多等待 120 秒。传播示例应在 40 至 52 帧内改变新层，原层不变。浏览器示例只改变第 46 帧，另查笔刷外改动、提交、重开与 MOV。精抠宿主的短片为工作流夹具，画质使用完整原片单独验收。

## 交互式视频分割

1. 在真实 Minecraft PVP 原片中选一段有移动、挥剑、变色和尺度改变的交手。先在多个时间点按可见的头、身体、手脚独立标注，排除头顶文字、第一人称武器和其他物体。单列遮挡与离场帧。标注只用于验证。
2. 断网打开 RIFT.html，导入片段，在人物内部点选，再对误选部分点排除。检查正负点、撤销、取消、涂抹、擦除与确认。选同画面中的其他目标重复，检查结果是否随指定主体变化。
3. 从中间帧双向传播，在各标注帧计算交并比、精确率和召回率，对照原画、蒙版和人工边线检查漏选、背景误选与漂移。分开记录自动与手工纠正后的结果、点击数、选中耗时和逐帧耗时。帧数只说明处理范围。
4. 检查遮挡后能否重新识别，低可信区有无残留，纠正中间一帧并继续，确认不会覆盖其他人工锚点。检查取消、锁、撤销、重做、旧跟踪、裁剪、变速、定格、环绕中心、保存重开、对照无损输出与暂停预览。

## v0.6.4-edit.8 后续反馈复现与验收

1. 在主画面、同源叠画和缩小的画中画上分别使用矢量、区域、笔触、擦除与灰度图。检查四边、斜边、凹处、孔、贴画框处和反选后的 alpha 过渡，单看遮罩，核对最终无损输出。连续拖高度、扩缩、羽化和画面选框，记录渲染次数、耗时、松手清晰度、取消与撤销。
2. 打开多色方块人物与带杯柄的物体，不逐色点选。对照人工标注，检查自动选择、一次拖动、排除干扰物、手工修正和撤销。
3. 使用运动视频，在中间帧选中目标。向前和向后跟踪，对照源帧测位移和尺度，检查丢失、取消、锁、手动修正、裁剪、重开与导出。
4. 将主体、文字、背景、调整层跨轨调序，直接选择要调的层，切换可见性并调整，测试锁、取消、撤销、重开与导出。
5. 对有蒙版、无蒙版、分离后的主体分别添加环绕文字，检查自动绑定、指定与解除、前后部分穿越、露出主体外部的远侧字。连续调整轨道尺寸、形状、旋转、透视与字形。观察侧面透视、深度和运动，保存重开并对照无损成片。复查老工程原样播放。
6. 用 Dusk、Frost 分别在第 36 工程帧整图识别，按实剪中的人工轮廓计算交并比。检查旁边的武器、高亮背景和脚下阴影是否误选，并确认离开中心的人物、静止画面、视频两端和单帧定格仍有可用的选择方式。测试取消、跟踪和一键提取后的工程保存。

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

用 `node tests/check-tool.cjs examples/soft-zoom.rift-tool.json` 检查工具定义。运行 `node --test tests/tool-guide.test.cjs` 验证 [开发规范](./TOOL-DEVELOPMENT.md) 的合法和非法样例。

## 不同比例与长工程复测

- 由编号片生成 12 帧的 3840 × 2160 横片和 1080 × 1920 竖片，检查预览读取尺寸、原始取帧尺寸、连续拼接导出与画面比例。
- `tests/stability.e2e.cjs` 从两个有声视频生成 120 个片段、600 个标记和 120 段配乐的 18000 帧工程。快速定位 200 次后停到 17999，导出最后 12 帧核对编号，再与旧照片工程反复切换。用 1920 × 1080、1366 × 768、1040 × 680、390 × 844 的浏览器窗口检查轨道对齐与导出窗口。窗口尺寸测试不能替代真机触控验证。
- `tests/long-export.cjs` 使用两个 384 × 216 的编号测试片交替拼出 120 段，每段 150 帧。导出整段 720p MOV，FFmpeg 在浏览器之外逐帧读取编号，检查 2400 处脉冲或静音，并核对 48 kHz 双声道采样总量。需要预留临时磁盘空间，本轮成片约 311 MB。此项验证时长、连续编码和音画对齐，不代表大码率 4K 能在所有设备顺畅运行。
- 手动复查时，把视频从文件夹拖到已有片段上，确认只新增素材。点视频开始剪辑，在预览区帧号框输入 124，直接按 Ctrl+S。重开下载的工程后应停在 124，素材可播放。拖入工程文件应提示从工程菜单打开，不能替换当前工程。

## 基础剪辑补充验收

0. 取同一帧旋转的编号片与叠画。分别检查原始解码尺寸、预览画布、导出编码前的像素和导出文件解码后的像素，单独统计高反差斜边。用 RGB 还原后再缩放对比，避免二次缩小色度通道。验证 1:1 模式平移不改变构图，无损输出要求解码后像素完全相同。
1. 打开旧照片与含视频工程。主画面、叠画、标题分别移动、等比缩放、旋转、翻转和重置。拖角和旋转柄时检查构图、中心吸附、锁、Esc 取消与一次撤销。改构图前后的运镜关键帧必须相同。分割、独立拖动和保存重开后检查参数与画面。
2. 在主画面或叠画上直接添加椭圆、矩形和灰度图蒙版。调大小、比例、角度和位置，测试反选和羽化。对同一灰度图的两次使用做不同调整，原图不得改变。旧闪色仍只影响 285 至 288 帧。
3. 在时间轴选中绑定项，检查连接线指向、缩放、重排、隐藏和解除。将蒙版连接到指定运镜后修改该运镜，检查预览随动、取消、重开、删除与撤销，确保引用有效。
4. 实际导出，用 FFmpeg 比较画面取样和声音。变换框、把手、对齐线及连接线不进入成片。跑既有单元与 Chrome、Edge 断网回归。

5. 叠放三层以上画面和三路以上音乐。交叉拖放、插入、锁定、隐藏或静音、独立调节、重排、删除空轨，核对混音、层级、保存重开和导出。在短片与十分钟时间轴上以播放头或鼠标位置放大、缩小、适应全片，确认可准确定位相邻帧、滚动后轨道标题对齐。取消、冲突或锁定不得部分生效。

6. 选主画面按 Ctrl+D，调小副本，连续撤销两次。点原有文字按 S，文字应分为两段，原视频切点保持不动。复制右段文字到新轨道，旋转、保存并重开。检查只读素材、原始绑定和新轨道均正确。

## 0.6 基座验收清单

以下是验收条件。已执行结果单独写入 PROGRESS.md。

| 版本 | 复现步骤与通过条件 |
| --- | --- |
| 0.6.0 | 复核依赖图和公开入口，在 Node 与离线版执行同一份工具。改变目标、选区、工程或锁后旧草稿不得误提交，历史不保存草稿 |
| 0.6.1 | 按开发规范复制一个示例，更换名称和 ID，运行合法及非法用例，无需改宿主即可载入，记录失败、回退与接口变化 |
| 0.6.2 | 对照能力表，分别向控件、定义、预设和执行入口传下限、上限、非步进、未知字段和错误类型，结果一致 |
| 0.6.3 | 将现有工具组合、嵌套、导出再导入。和逐步执行比较结果。中间步骤失败或取消不改变原工程，成功一次撤销。拒绝循环、过深或过大的组合 |
| 0.6.4 | 对缺少和多余权限、越权嵌套、损坏定义、加载失败、执行异常和未知版本进行隔离。继续用合法工具编辑，旧工程、旧工具、旧预设往返通过。跑全套单元、两浏览器断网、长工程和独立解码回归 |

0.6.5 的 AI 工具生成、0.6.6 的管理调试和 0.6.7 的专项压力测试另行验收。

### 0.6.2 参数一致性复现

- 在「路灯下」打开工具，导入 gentle.rift-tool.json。检查幅度滑杆和输入框范围 10 到 90、步长 5、初值 50。输入 10 和 90 时横移第 30 帧应为 −5.5 和 −49.5。输入 51 时撤回草稿、禁止应用，另存预设和导入同值预设也要失败。重置后可再次预览。
- 改动作参数 ID 并颠倒声明顺序，验证控件仍按动作显示帧、百分比、像素和开关。缩放中心跟随工程属性范围。背景工具把时长改为 1 到 15、步长 2，更换参数名和标签。界面与执行都接受 1、15，拒绝 4。
- 在 Node 逐项核对能力、选区、动作槽位和工程属性。拒绝未知、重复、类型错误、非整数、额外字段、越过单位范围、绑定到错误参数和错误版本。检查旧版定义和预设仍能通过。

### 0.6.3 组合与嵌套复现

1. 打开「路灯下」的工具页，点「组合工具」里的示例「柔和卡点」。它把横移、缩放分别减半，再一起提前两帧。选 27 到 60。逐步看第 1、2、3 步，前两步不得单独应用。整组预览时横移应为 [28, −27.5]、[58, 24]，缩放应为 [25, 110.5]、[57, 104]。与三个工具依次运行对照。原工程在确认前不变。
2. 按 Esc、切换工具、锁轨，或让最后一步越界、与未选点碰撞。失败和取消不留历史。恢复后点一次应用，Ctrl+Z 一次还原，重做和保存重开核对两轴。调整每步的参数、保存预设、重载后调用。
3. 在工具页自己把「定点摇摆」与「横移幅度」组合。片内 45 帧插入再减半，应为 [39, 0]、[45, 24]、[51, 0]，已有点不变。将已有组合加进新组合，调换顺序、删除步骤，保存后导出定义。移除原工具，换浏览器重导，结果仍要一致。
4. 单元覆盖嵌套、重复使用同一工具、双轴中只移动一个轴、精确选区、相反操作抵消、组合中途失败、取消、重开、叶子和各级权限。拒绝循环、超过 3 层组合、展开超过 8 步或 24 个参数、超过 64 KiB、未知版本、错误选区和没有对应输入点的步骤。背景闪色需要单独选标记和蒙版，不能混入关键帧组合。

### 0.6.4 权限、兼容与全项目复现

- 分别篡改组合外层、子组合、单动作的权限，加入未知字段、脚本字段、错误版本和超长文件。导入后工具数、工程与历史保持不变，可用合法工具继续。主动使运行中的计算抛错或产生越权结果，预览和提交都要拒绝。修改公开草稿中未授权的曲线、标题、引用和闪色副本，原工程与最终结果不变。换片段、换工程、隐藏、上锁、取消、重复提交后拒绝旧草稿。
- 在空测试浏览器中写入部分损坏的 rift.toolbox.v1。依次测试损坏的列表、列表内错项、整段不是 JSON、本机存储不可写。保留有效工具、收藏、禁用和预设，提示未能载入或写入；仍可导出工具、撤销、重开。测试旧 rift-tool/1 和 rift-preset/1，另存新预设后用相同 ID 换轴，不能误用。测试延迟读取完成时已切走工具页或已换选区。
- 用同一个工具在组合中连用两次，分别设 30% 与 80%，另存预设，再把这个预设放进新组合。保存、刷新页面后检查两次参数依旧独立。
- 分别打开 rift-ui/0.1、0.3.1、0.5、0.5.8、0.5.9、0.5.10 格式的工程。在片内第 27～60 帧使用横移幅度 50%，第 30 帧应为 −27.5。保存后刷新重开，数据与版本保持一致。打开不支持的 9.9 后仍保留当前编辑。
- 检查旧照片、独立运镜、旧视频工程与新多轨工程。拖运镜曲线点或滑杆时按 Esc、失焦、取消指针和仅单击，确认不写历史。正常松手用一次撤销恢复。锁轨、重复分割、跨轨和关联删除后保存重开。
- v0.6.4 验收时在两个浏览器分别做过十分钟实导。检查同一份 RIFT.html 再次构建后内容一致。使用仓库外的旧工程另存一份多轨、蒙版连线样例，重开并独立解码预览及样片。仓库现已公开，本轮仅核对本地提交和标签。

### 0.6.4 编辑边界回归

- 在一条恰有 5000 个点的曲线上添加或覆盖一点。新增要有提示且不改变工程，覆盖合法。曲线末端之外分割仍能保存重开，检查保留的端点。检查提前、延后和越界的片段时刻。
- 锁住标记后删除会裁掉独立尾部标记的主画面，或锁住运镜后移动与背景闪色绑定的画面。应拒绝连带改变锁定元素，解锁后可操作。锁住附加轨道后不能通过删除运镜改写该轨的蒙版连接。
- 将新视频替换、跨轨、裁剪、分割、复制、移动和删除组合进行，逐步检查每一个返回成功的工程是否能保存，再用旧样例做真实重开和回放。异常解码后复用预览队列，下一次成功定位能正常显示。

### 多轨标题画质复现

使用含平滑运镜、两张旋转矩形蒙版、3 路视频及 2 路标题的工程，先预览、取消，再跳到 149、150、185 帧，分别在可见画布、全新离屏画布上绘制第 185 帧。保存预览 PNG，将范围设为 185 到 185，导出 1080p 无损 MOV。FFmpeg 还原 RGB 后比较 6,220,800 个字节，必须完全一致。改字、颜色、位置、隐藏一行、撤销后重画，确认不会留旧字幕。普通 MP4 分开统计误差。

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

## 混剪第一阶段 · 专业关键帧与曲线

1. 用默认「路灯下」打开运镜，逐段选择保持、线性、缓入、缓出、缓入缓出、过冲和回弹。拖入射、出射手柄，比较联动和断开，再按 Esc、撤销、重做。Shift 多选同一属性数个点，拖动水平和垂直方向，验证不会越过邻点。
2. 复制曲线到另一段，保存预设后刷新、重用，核对工程保存重开。用锚点设置画面、叠画与文字的旋转和缩放中心。对照画面选框、导出像素与预览。锁定后禁止写入。
3. 测试旧工程、旧工具、保持段和自定义贝塞尔在任意帧分割、双端裁剪、重复裁剪前后的逐帧误差。检查超过点数上限和非法手柄均拒绝，原输入不变。

## 混剪第二阶段 · 源时间与定格

1. 用 fixtures.cjs 的二进制编号画面及立体声脉冲在本机生成恒定 60 fps MOV，30 fps 工程中逐帧验证常速、半速、区间倒放、曲线变速和跳转。拒绝 25 fps、缺帧、重复及 VFR。核对缩略图与保存重开。
2. 在视频命中帧加标记，建立音乐和独立定格，调节时长，添加蒙版，检查定格源编号、运动构图、静音、历史和主轨时长。检查锁、越界与切点前后，提取原声后再改速。
3. 同一映射以源时间边界驱动取帧和 48 kHz 混音。用 FFmpeg 独立解出无损 MOV 的画面编号、双声道样本并核对，另验非线性曲线在分割和裁剪后的采样。

## 混剪第三阶段 · 主体与蒙版

1. 用本地编号片与原创方块人物图点选钢笔。沿轮廓打点，点边插点、选点拖动、删除点，涂抹补图、擦除挖空，调整扩张、收缩和羽化。取消不写历史，提交只写一次。对比内部、外部、边沿及被擦除部分的像素。
2. 在两帧设置不同形状，检查中间轮廓，分割与裁剪后比较每帧。复用蒙版、提取透明主体或分离主体与反选背景，检查构图、分离声道、锁、撤销、重开与无损导出。复跑旧灰度、形状和运镜连线断言。
3. 手动通过后再验证离线交互分割。使用原创方块人物和普通物体，增加前景、排除背景并用手工继续修正。使用真实像素与对照区域计算覆盖率，关闭分割路径仍能手抠。

## 混剪第四阶段 · 合成与特效

1. 用 v、两条画面轨和两条标题轨改变相对顺序，验证文字可以穿到底层、主体上方或主体后方。切换透明度与亮度轨道遮罩、反相与只用作遮罩，验证锁轨、空帧与删除引用的限制。
2. 添加调整层，动画化四边黑框及调色，让上层主体越过黑框。叠加描边、内外发光，改变顺序、开关、删除、复制。抽样关键帧中点，检查混合模式、历史、切割和重开。
3. 实际浏览器比较原图、效果图与转场拼图，FFmpeg 无损解码与预览核对。保留无特效的旧版回归。

## 混剪第五阶段 · 镜头

1. 在黑底白条上做水平运镜，比较不同快门角度、采样和强度的横向亮度分布，验证垂直边界无扩散。静止或 0 快门时逐像素不变。分别比较方向、旋转径向和缩放模糊的轨迹。
2. 给主画面、文字和定格主体上方的调整层添加推拉、横移、冲击、震动和边缘镜像。固定种子重复跳帧，改变种子、频率、衰减和时长。核对主体和文字相对位置、边角像素、RGB 偏移、鱼眼和局部扭曲半径外的像素。
3. 用真实编号视频测试多帧残影及拖尾，在区间导出首帧使用更早的源内容。保存重开并用 FFmpeg 检查动态输出。

## 混剪第六阶段 · 文字与 2.5D

1. 编辑文字的字体、字距、描边、阴影、逐字进场，单独修改一个字的位置、旋转、缩放和透明度。修改贝塞尔路径控制点，验证沿路径的分布和切线。旋转画面及文字的 XYZ，检查自定义锚点和透视远近。
2. 添加椭圆和圆形环绕文字，分别更改半径、倾角、起始角、速度与方向。绑定带蒙版的主体。用单字交替转至主体正后和正前，检测遮挡像素。移动主体，核对中心及前后分离。分割、复制、锁、撤销、重开后继续验证。
3. 提取空间转场拼图，比较无损 MOV 和预览画布。普通标题继续跑旧画质回归。

## 混剪第七阶段 · 组合和复用

1. 在「工具 → ＋组合」选纵移、旋转、不透明度的定点动作。选择片段内的标记，移动播放头核对预览锚点固定。取消后原曲线不变，整组应用后检查各轴时间和数值，撤销一次还原。旧版嵌套、背景和错误权限仍按原测试运行。
2. 在命中处准备定格主体、黑框和镜头调整层、绑定主体的环绕文字。保存跨层组合，选择可调的特效、蒙版参数。导出并检查 JSON 中没有原素材、轨道或蒙版 ID。另开素材导入组合，换主体和蒙版，先取消，再预览和提交。检查相对时间、层级、动画、遮挡、独立编辑和一次撤销。
3. 验证缺少或失效的选择、锁轨、时间冲突、非法属性、额外脚本、过期和篡改的草稿均不提交。试用背景闪色和运镜组合，检查标记和蒙版重绑定。验证工程重开和 FFmpeg 解码。

## 综合实剪 · 双段命中

使用测试素材，原片和成片均只生成到本地。素材生成器使用 Node 24、FFmpeg、@napi-rs/canvas 0.1.100。只在测试环境使用该依赖。

1. 运行 node tests/mix-media.cjs 生成两段独立的 60 fps 方块人物视频和原创 48 kHz 双声道配乐。运行 node --test tests/mix-workflow.cjs，设置 RIFT_MIX_OUT 可指定仓库外的空输出目录。
2. 从 file 地址导入并拼接两段，添加音乐。在第 36 帧打标记并定格，钢笔沿人物外轮廓打点，提取透明叠画。保留背景定格做调色和四边黑框动画。主体层描边和发光，文字绑定主体环绕，在上方增加统一镜头推拉、横移和轨迹模糊。检查第 66 帧恢复主视频。
3. 在第 132 帧再次打标记，通过组合工具从第二段视频重新取帧。验证时间、源帧、组内引用、一次撤销、保存重开。导出整段 MP4，独立解码检查帧数、音频、命中和恢复帧。抽取无损帧和预览逐字节比较，以压缩拼图检查构图、遮挡和镜头。

本轮终验分开运行 Chrome 与 Edge，分别使用 node --test --test-concurrency=2 tests/*.e2e.cjs。实剪单独执行，不和其他浏览器套件并行。此前在本机并行运行两款浏览器的高分辨率测试时出现过主体与单字的像素异常，排查记录在 PROGRESS.md。普通回归含长工程跳转和短区间验证。十分钟整片实导仍保留原命令，本轮未重复执行。

## 反馈专项与移动样片

在上文的浏览器和 FFmpeg 环境下运行 `node --test --test-concurrency=2 tests/feather.e2e.cjs tests/subject.e2e.cjs tests/mask-track.e2e.cjs tests/layer-panel.e2e.cjs tests/orbit-3d.e2e.cjs`。单元随 `node --test tests/*.test.cjs` 执行。打开旧工程时先检查没有自动添加 orbit3D，再检查原画面与保存重开后内容。用同一浏览器在旧版和新版渲染同一帧，比较解码后的 RGB，排除设备差异。

与双段实剪使用同一份 60 fps 素材。设置 RIFT_TRACK_OUT 到仓库外输出目录后单独运行 `node --test tests/tracking-workflow.cjs`。流程从第 36 帧框选完整人物，整段双向跟踪，提取，标题直接启用 3D，保存重开，对照运动中心、无损第 55 帧、96 帧 MP4 和第 6、32、50、75 帧拼图。单独检查「文字与空间 → 3D 环绕 → 一键选主体 → 提取并绑定 → 自动跟踪主体」的取消、一次撤销与重做。

使用双段实剪的测试依赖单独运行 `node --test tests/action-workflow.cjs`。自动生成缺少的素材。对两条 60 fps 视频核对运动候选、背景干扰、偏心位置、切换与撤销、取消、定格不依赖在线或模型服务、保存重开和无损导出。普通回归已包含 motion-cut.test 和常规自动主体跟踪。

将 RIFT_TRACK_AUTO 设为 1，再以不同的 RIFT_TRACK_OUT 运行 `node --test tests/tracking-workflow.cjs`，可从新建标题的一键选择和直接跟踪入口复现实剪。不设该变量时仍走最初的手动框选路径。用同一个工程分别检查播放、暂停和 1:1，记录实际显示的帧号、合成次数与耗时。用暂停画面和无损导出对照，检查移动中的主体不滞后，草稿画布不能进入编码器。

## 视频分割与旧识别入口

### 宽松框选和自动跟踪的验收顺序

1. 用本机原片 BedFight 从 593.5 秒开始的 240 个 1920×1080 60 fps 原生帧。帧号从零开始。相对第 108 帧给一个半开矩形 (962,397) 至 (1154,608)，再独立测试较松的 (935,385) 至 (1180,625)。每次清空推理状态，双向自动分析。取第 94、108、120、130、140、150、160、176、190 帧对照原有的九张 640×360 手绘可见轮廓。第 140 帧是旧测试的工程第 25 帧。单列完全离场和重返，不能因标注稀疏把九帧成绩当成整段。
2. 固定 AnimeRun 三组原始帧和 DAVIS 的街舞、跑酷、黑天鹅，沿用同一组首次框选和单击坐标。动画参考轮廓由颜色规则辅助生成，逐图检查偏差。另检查独立镜头。比较不同方法时给相同提示，评分只在预测结束后读取标注，原片级边缘另查。在同一镜头分别检查整人、头发、左右手脚及被遮住后仍可见的部分。
3. 记录原片索引、输入方式、首帧耗时、传播时间和操作次数。检查整帧和原分辨率局部，展示图不可作为输入。首轮目标沿用 docs/SUBJECT-PLAN.md，零修正和后续提示分开计，出现可见肢体缺失即报告。
4. 编辑器中检查从中间帧反向拖框、取消和中途失败、锁定、撤销重做、倒放变速、原画不变。将同一结果用于独立主体、发光和环绕遮挡。保存后禁用推理重开，核对无损导出和预览、旧工程、离线入口。模型和用户素材均不放入仓库。

框选另列为主要交互。看原图手工给一个宽松矩形，锁定后在各模型上使用同一坐标。请求中不传原片以外的画面、标注或人体关键点。按头、躯干、左右手脚分别检查可见区域，遮挡或离场单列，漏掉可见肢体即记录失败。对比框选、单击和至多三处提示的自动结果，保留失败例与输出精度检查。

原片精度检查要区分原始素材自身压缩、重编码、模型内部尺度和展示图。正式推理从指明的源文件解码，禁止 JPEG 截图、代理和转码测试片替代原片。对照另一次直接解码的帧号、尺寸、内容，保存时逐像素比对非透明区 RGB 和蒙版。涉及原片窗口裁切时验证坐标映射和图像边缘。可视拼图只供检查，不能作为推理输入。

视频研究先固定提示再预测。同一目标每次从零开始，给 1～3 个坐标和帧号，不给框、手绘掩膜或其他提示。对照单向、双向传播及自动复核。BedFight 沿用 595 秒起片段第 9 帧胸口、头、手臂、腿各自独立的单击，追加第 30 和 43 帧作跨遮挡对照。另选至少 90 帧的镜头及不同题材的动画。只在预测后用标注计算各帧 IoU、精确率、召回和边界误差，点击帧分列，消失时检查错误残留。记录输入、输出帧率和分辨率、最差帧、人工点击、耗时和资源。检查实际图像。理想候选上限和人工修正不得计入成绩。

[单击候选与易错区域实验](./research/subject/README.md)使用独立 Python 环境。运行 `python -m unittest discover -s research/subject -p 'test_*.py'`，再分别运行推理和评测。核对自动选择的透明 PNG 与原片对应像素。定位错误的对照需保持每帧 4×4 小块数相同，区分选区覆盖率与修复后的真实质量。

单击整物调研单独验收。使用现有 595 秒起 2 秒 BedFight 测试片，第 n 个工程帧解码原生帧 2n。第 9 帧在 640×360 坐标固定点 (356,167)、(355,147)、(334,167)、(349,189)，映射回 1920×1080，分别独立运行。先看此帧四点，再看同片段其余八帧，不以帧数判断成功。比较每个模型的默认最高分、最大面积与人工事后最佳候选。另测以点击为中心、边长为短边 60% 和 32% 的正方形裁切，以及用候选内部点独立复核。预测阶段禁止访问手绘标注或其他测试点的预测。报告空结果、最差帧、设备和耗时。原片、标注和临时权重不入库。

单独运行 `node --test tests/video-matte-workflow.cjs`。复用现有 60 fps 运动测试卡，框选后仅向片头分析 15 个工程帧，比较多个位置的蒙版像素与已知轮廓。检查取消、未分析区间、隐藏、撤销、重开与无损导出。该用例依赖内置模型，在无 GPU 的机器上会更慢。它验证接线与像素，不替代真实人物测试。

构建后离线运行 `node --test --test-concurrency=2 tests/subject.e2e.cjs tests/mask-track.e2e.cjs tests/interactive.e2e.cjs`。从标题面板和蒙版面板分别调用旧的一键识别，确认独立 Worker 能初始化、选择、提取并撤销。运行 `node --test tests/video-matte.test.cjs` 检查 v2 数据与手动边界，再运行全套单元和浏览器回归。

在本地授权的 BedFight 录像 595 秒起截取 2 秒恒定 60 fps 素材，以 30 fps 工程的第 9 帧为起点，打开小目标，点人物、右键排除背景后双向分割。将 2、9、15、20、25、30、35、43、50 帧与事先手绘的可见人物轮廓逐帧对照。分别记录自动、纠正 25 和 35 帧、从 35 帧向后续算的交并比和误选。保存重开，对比 25 和 43 帧无损 RGB。另取 593.5 秒起的 2 秒，从第 8 帧选人，逐帧检查离场、剑尖误选和重返。记录实际耗时、设备和联网请求。原片、标注和工程只留本地。

### edit.18 本机版与原片工程

先按照 [本机准备](desktop/README.md) 核对运行库。在根目录设置上文的浏览器、Playwright 与 FFmpeg 环境。纯单元和 CLI 复测分别见下方和 [主体研究](research/subject/README.md)。按浏览器依次运行，测试会生成同名测试卡。

```powershell
node build.mjs
node --test tests/*.test.cjs
foreach ($sample in Get-ChildItem examples -Filter *.rift-tool.json) {
  node tests/check-tool.cjs $sample.FullName
  if ([bool]$LASTEXITCODE -ne ($sample.Name -eq 'invalid.rift-tool.json')) { throw $sample.Name }
}
& ./desktop/runtime/python/python.exe -B -X utf8 desktop/prepare.py --check
& ./desktop/runtime/python/python.exe -B -X utf8 -m unittest discover -s research/subject -p 'test_*.py'
node tests/fixtures.cjs
node --test --test-concurrency=1 tests/*.e2e.cjs
node --test --test-concurrency=1 tests/precision-quick.cjs tests/video-matte-workflow.cjs tests/long-export.cjs
```

短卡在 `tests/precision-quick.cjs` 中生成。运行 Windows 测试宿主前为 `RIFT_HOST_TEST_MEDIA` 指定该卡或另一段本人有权使用的素材。这个测试版本读取原始字节，向编辑器发送真实导入、框选、取消、补框和保存指令，输出按任务分开。测试版不随正式程序启动。以下示例为短卡。

```powershell
& ./desktop/build.ps1 -Test
$env:RIFT_HOST_TEST_MEDIA = (Resolve-Path node_modules/verify/cards/motion-subject.mp4).Path
$env:RIFT_HOST_TEST_CONFIG = '{"d":7,"sourceIn":15,"frame":3,"cancel":true,"extra":{"n":38,"box":[130,9,253,208]}}'
Start-Process -FilePath (Resolve-Path ./RIFT-HostCheck.exe) -WorkingDirectory (Get-Location).Path -WindowStyle Hidden -Wait
$id = Get-Content desktop/.build/latest-test.txt
Get-Content -Encoding utf8 "desktop/.build/host-$id.json"
```

核对 `pass=true`、`errors=[]`、源帧 30～43、`anchors=[36,38]`。短卡的补框仅分析 37～43 帧。测试宿主还会比较原层、历史、锁定和工程回读。仅在可分离物件的单提示样本添加 `checkItem`。启动正式版时使用 `& ./desktop/build.ps1`。

PVP 原录像约 33 分钟，超过编辑器导入限制。用无重编码的 416 帧恒定 60 fps 封装片段，第 174～413 帧与原片对应 240 帧逐帧哈希全相同。把上述环境变量改为该片段的路径和 `{"d":120,"sourceIn":87,"frame":54,"box":[935,385,1180,625],"checkItem":true}`，单独复跑固定框时为 `{"d":120,"sourceIn":87,"frame":54,"box":[962,397,1154,608]}`。对照相对第 108 帧实际框坐标、45～74 帧透明与 75 帧重返。独立检查 36、44、99、112、128、140、152、154～159、165、173 帧的浮块、武器遮挡、误删肢体和残留。额外用 (840,340) 至 (1220,690) 的大框、(918,318) 至 (1177,690) 的偏框、(1020,422) 至 (1120,571) 的局部框检查稳定性。标注不交给分析进程。

```powershell
$env:RIFT_SUBJECT_PROJECT = (Resolve-Path "desktop/.build/test-$id.rift").Path
node --test tests/precision-reopen.cjs
```

此项针对 PVP 工程。用浏览器离线重开 RIFT06，核验 8 位透明度、蒙版单帧纠正和隐藏、撤销、静音独立层、描边、发光、环绕文字、无损 MOV 与预览。可选设置 `RIFT_EFFECTS_PROJECT` 为仓库外另一工程路径。再分别使用不同的 `RIFT_BROWSER` 重跑。浏览器测试不能代替实际 GPU 传播。

DAVIS 每段在第 0 帧框选一次，breakdance、parkour、blackswan、dog、dog-agility、bike-packing 的原图坐标依次为 (202,0,463,462)、(493,38,609,234)、(119,52,540,418)、(115,0,550,340)、(305,166,837,440)、(231,141,509,480)。三段 AnimeRun 原始 PNG 序列 sprite_080_0010_A、agent_indoor2_fighting、cami_07_01_A_part2 使用 (370,15,638,429)、(455,65,880,429)、(208,46,744,540)。保持分组，逐帧索引、人工提示、复查数与原帧分辨率单列。

### 首帧容差和不同指定时刻

在同一次解码出的原图上，每次仅使用一个提示，不在相邻框之间共享轮廓或记忆。用上面的 CLI 取原录像 `--first 35718 --count 1 --origin 0`，分别替换 `--box` 为下列坐标。对应上述 240 帧选段相对第 108 帧。首帧评分取默认手持物分离后的 8 位透明度。单帧与完整传播的结果分开。

| 框法 | 左、上、右、下 |
|---|---|
| 固定 | 962 397 1154 608 |
| 松框 | 935 385 1180 625 |
| 大框 | 840 340 1220 690 |
| 更大 | 835 264 1276 735 |
| 偏上 | 918 318 1177 690 |
| 左移 | 900 385 1140 620 |
| 偏左 | 825 378 1133 650 |
| 偏右 | 904 330 1260 640 |
| 包含图标 | 968 370 1199 600 |
| 内缩 | 990 419 1125 582 |
| 窄框 | 1016 403 1155 607 |
| 躯干 | 1020 422 1120 571 |
| 头部 | 1018 406 1124 495 |

另测 `--point` 头、胸、手、腿，分别为 1065 441、1068 501、1002 501、1047 567。跨题材首帧另以九个原框为基础，左右各放宽 round(0.28 × 宽)，上下各放宽 round(0.23 × 高)，截到画面内。内缩用相同两种增量，左、上、下各向内取增量整除 2，右侧向内取增量整除 3。保留源分辨率和官方序列帧号。

原片不同指定时刻另外单独固定一框。相对帧 94、120、130、140、150、160、176、190 分别用 (777,368,947,578)、(867,480,1084,790)、(861,508,1070,747)、(850,425,1115,708)、(853,352,1095,618)、(860,273,1077,560)、(908,320,1042,470)、(865,388,1010,553)。其中重遮挡帧是故意保留的难例。禁止用其他帧的指定框作为该次输入。

### 起框时刻的自动复查

用同一段 240 帧做独立测试。每个固定框单独启动，`--first 35610 --count 240 --origin <相对帧号>`。另加无手绘的相对第 16、36、221 帧，分别框 (900,400,1025,574)、(816,515,954,696)、(836,448,990,618)。保存原图和每次最终轮廓，分别记录墙面、地面、前景剑、手脚和人物是否正确。只能使用本次指定帧和当前镜头的未标注图像。禁止从其他请求借用提示、轮廓或工程。

复查需保留原始人工涂抹边界，不能跨越切镜、相邻手动锚点和离场空白。单张与缺少连续上下文时保留正常的单帧流程。必须另跑原有松框、大框、紧框和单击，验证对已选全的原始结果没有明显退化。每次自动查询和回传不增加操作数。中间定位、临时实验、保存回读的实测分别记录。

### 日系二次元插画与实拍单框对照

1. 每张独立读入原始文件，记录哈希、尺寸和一次拖框的坐标。不补点，不涂改。对灰度 PNG 分别测试 8 位、16 位，检查三个通道与源灰度值逐像素相同。
2. 先保存默认透明度，再用相同文件和提示复测。只在输出完成后读取数据集参考。按原尺寸、透明度 ≥ 128 逐图记录 IoU、精确率和召回率。实拍无参考时保留目检，禁止用模型自己的输出作标准。
3. 并列查看原图、提示框、实际透明输出和失败例。核对导出 PNG 的颜色、透明度与解码结果。静图不能用来证明跟踪、遮挡或重返已经通过。
4. 大框复查先测候选重复、选到背景、只选中局部、相邻物体被并入、触边的人物和被遮挡的手。原框、宽松框和内缩框按上文 27 组样例重跑，另测原片和单击，保留低分与回退例。补画、锁定和已分离的手持物不能被覆盖。

### edit.18 收尾与下一阶段真实素材验收

1. 收尾先保存上一轮 48 张静图的固定输入、清单、预测和 6 张独立结果。A34 已暴露失败，之后列入开发集。分别比较整人和只选衣物的候选，禁止以翻转蒙版代替分割。复跑固定的 13 + 4 + 27 个起框/单击用例及独立插画。选取新样本并冻结输入、代码、提示后再读标注。静图还要核对 16 位源的 PNG 透明度动态范围。
2. 继续以相同一框分析原片 240 帧。保留原 9 张身体标注及评分。单列 94、108 的敌方手持物、112 和 140 的前景遮挡、154～157 的同色背景和手脚。分别记录可见部分、手持物覆盖、误选第一视角武器和丢失帧，参考只用于事后评分。独立视频沿用一次提示和最多三处提示的区分。
3. 精修验收对同一次识别保存初始蒙版、独立附属物及精修结果，按原尺寸比较区域、边缘与时间稳定性；单列空帧、已确认帧、切镜和故障回退。检查硬边、孔洞、长线、毛发、半透明与前景颜色。除人工检查，还需有可复现的确定性测试，禁止从目标文件名、具体颜色、标注或分数决定特定样本处理。
4. 实际操作切换附属物和局部画笔，检查强度和背景改变不重复推理，传播不越界。放大看透明、黑、白、自定底和原图。验证取消、撤销、重做、重置、原层不变、锁、重开和旧工程。用强描边、发光、替换背景连续播放并实际导出，检查预览与无损帧。原片和实验图保存在本机仓库外或忽略目录。
5. 把第 99 帧附近的同一个方块作为两种归属对照。原片中与人分离的方块应被排除；复制同一块外观到手部并跟随手移动时应被保留。分别报告两条序列的方块覆盖、身体变化和误选。注明合成对照，另测真实手持素材。仅用位置与运动改变关系，不利用文件名、固定颜色、坐标或参考蒙版推理。

### edit.19 智能精修和附属物

[验收步骤](docs/REFINE-CHECKS.md)包含冻结清单、原片、同方块对照、实拍和插画的复测命令。实测与未通过的样例见[结果](docs/REFINE-RESULTS.md)。在 edit.18 的环境中增加以下测试。嵌入解释器运行全体 `test_*.py`，Node 全测包含 `tests/refine.test.cjs`。双浏览器全测包含 `tests/precision.e2e.cjs` 的画笔、取消、框选、传播和物件定位。新旧 v3 都必须支持。

用 `& ./desktop/build.ps1 -Test` 编译核验宿主。以下几组各自独立打开，前两个使用 edit.18 原字节封装片段。最后一组需要把 `RIFT_HOST_TEST_MEDIA` 指向 A50 原图。每次启动前配置对应的 `RIFT_HOST_TEST_CONFIG`。

| 测项 | 配置 |
|---|---|
| 单框自动 4 秒 | `{"d":120,"sourceIn":87,"frame":54,"box":[935,385,1180,625],"checkItem":true}` |
| 30 帧交互 | `{"d":15,"sourceIn":131,"frame":10,"box":[935,385,1180,625],"checkItem":true,"refine":{"edge":[[1010,444],[1003,538]],"patch":[[1058,463]],"colors":true}}` |
| A50 静图补画 | `{"still":true,"frame":0,"box":[0,0,480,628],"refine":{"edge":[[154,104],[162,212]],"missing":[[47,118],[101,205],[154,254],[112,300]],"diameter":45}}` |

每次运行后保留任务编号。使用 `desktop/.build/host-编号.json` 核对耗时、额外提示、独立层、原片读取和双向传播。静图的额外重识别计一次人工修正。30 帧交互故意擦除五官以便断言，不能作为展示自动质量的成片。使用全段单框自动工程复测以下命令，需指定前文的 Playwright 和本机 FFmpeg。输出目录需保留约 1 GiB 空间。

```powershell
$env:RIFT_REFINED_PROJECT = (Resolve-Path "desktop/.build/test-$id.rift").Path
$env:RIFT_REFINED_RESULTS = (Join-Path $env:RIFT_REFINE_OUTPUT 'reopen')
$env:RIFT_REFINED_FULL = '1'
node --test tests/refine-reopen.cjs
$env:RIFT_SUBJECT_PROJECT = $env:RIFT_REFINED_PROJECT
node --test tests/precision-reopen.cjs
```

强描边和发光的全段导出会较慢。全段测试打印进度并等待至多 15 分钟。未设置 `RIFT_REFINED_FULL` 时默认取起框附近 12 帧。对所有导出的工程帧，比较编辑器完整预览与 FFmpeg 还原的 1920 × 1080 RGB 摘要，同时检查 3 种黑底效果的单帧。静图、新素材及修正工程分别使用新目录。

- `tests/refine-consumer.cjs` 的 `RIFT_REFINED_INPUT` 接受 JSON，包含 `media`（等帧媒体路径）、`prediction`（已封存的预测目录）、`first`（封装中的首帧）和 `output`（新工程名）。使用编辑器的同一套草稿校验和分层接口导入，按原片帧率建层，验证重开与无损导出。该测试不执行模型。
- `tests/refine-correction.cjs` 使用相同的 `RIFT_REFINED_PROJECT` 和新的 `RIFT_REFINED_RESULTS`。在 `RIFT_REFINED_STROKES` 传入 JSON，包含相对于选段的源帧号 `offset`、笔迹列表 `strokes`。每笔指定 `layer`、`tool`、`diameter`、`points`。不传播时检查其他帧和笔迹外不变，分别验证精修历史和工程历史。保存为独立的 manual.rift。
- `tests/refine-color.cjs` 使用 `RIFT_REFINED_COLOR` 指向带局部去杂色的静图工程，自动寻找真实改色点，吸管取样，保护后比较原色、预览、强度、撤回重做、重开与无损结果。用 U05 和独立人像 r03 分别验证。
- `tests/precision.e2e.cjs` 另检查精修窗「段内帧」按分析范围首帧为 0 计数。60 fps 源帧可定位到奇数帧，按钮、左右键和滑杆同步。越界夹取、空值与小数退回，Esc 取消输入，计算中禁用。常规和高级界面的 Ctrl+Z / Ctrl+Y 都只操作草稿。
- 30 fps 序列的本机复测使用逐帧对齐的无损 RGB 封装。冰球使用 `{"d":75,"sourceIn":0,"frame":0,"box":[255,37,537,351]}`，动画使用 `{"d":48,"sourceIn":0,"frame":0,"box":[376,42,657,429]}`。不额外补框。用原始序列执行 `track_cli.py` 的结果逐帧核对二进制附件解包后的冻结样本、状态、分数、分层和颜色修正。

### 已保存工程的手工验证

以下配置只存在于测试宿主，坐标不参与自动识别。每行单独执行。令 `RIFT_HOST_TEST_MEDIA` 指向对应的完整工程，`RIFT_HOST_TEST_CONFIG` 设置为表中 JSON，运行 `RIFT-HostCheck.exe` 后核对 `pass`、`operations`、`changed`，并检查另存的新工程。原始工程只读。

| 工程与测试 | 配置 |
|---|---|
| edit.18 的 Wide-04，原始 v3 无精修记录。在确认区外重算整段 | `{"project":true,"polish":true,"offset":108,"diameter":40,"points":[[1010,444],[1003,538]]}` |
| 独立组 held-block 自动工程。在第 36 帧点一次重新识别，自动传播 | `{"project":true,"offset":36,"diameter":16,"points":[[976,493]],"span":45}` |

旧工程重算逐个比较 240 个原始蒙版和最终输出，确认区内必须存在模型本会修改的像素，且实际合成不改这些像素。重识别测试逐帧核验原图层、传播上限、原片缓存、确认帧、隐藏新物件、撤销、重做、保存和重开。继续用 `tests/refine-reopen.cjs` 验证新工程。

标准工程第 140 帧的另存补笔使用 `tests/refine-correction.cjs`，`RIFT_REFINED_STROKES` 取下值。该例不传播，保留原始识别。两次补笔都不参与自动评分。

```json
{"offset":140,"strokes":[{"layer":0,"tool":"keep","diameter":15,"points":[[1002,488],[1010,493],[1013,505]]},{"layer":1,"tool":"erase","diameter":16,"points":[[969,621],[978,641],[990,665],[997,681]]}]}
```

### 实片修正遇到切镜

`tests/subject-propagation-case.py` 使用上一项真实手持方块的单笔工程，读取二进制附件并验证校验值。传入的是完整原录像和手工另存后的项目。脚本只在内存组合不同片段，不写回原片。用同一个经过本机重识别的笔迹，先对连续原片双向传播，再把相对第 30～42 帧之外换成录像开头或另一工具段。要求内部 12 个邻帧与连续原片逐像素相同，两个接缝外没有任何修改。

```powershell
& ./desktop/runtime/python/python.exe -B -X utf8 tests/subject-propagation-case.py $env:RIFT_ORIGINAL $env:RIFT_BLOCK_MANUAL
```
