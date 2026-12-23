# 轻量 2.5D 锚点 V1

[JSON Schema](../research/anchor/track.schema.json)　·　[钉点示例](../examples/anchor-pin.json)　·　[贴面示例](../examples/anchor-plane.json)

一份轨迹对应一条原片、一种引擎和一个锚点。引擎只交付几何与质量信息。字体、发光、前景像素和曲线均留在消费端。文件独立于 RIFT06 工程。

- `version: "rift.anchor/1"`，`engine` 为 `cotracker3` 或 `lk`。两种引擎同字段、同参考帧、同坐标。
- `source` 记录原片宽高、帧率、左闭右开的原片区间 `[start, end)`。每个 `frame` 和 `reference` 都是从 0 开始的原片整数帧。自动 `frames` 按帧递增且无缺口。30 fps 工程在无变速情况下按 `start + floor(段内工程帧 × fps / 30)` 取样。独立验收可播放全部源帧。
- 位置使用原片像素，左上原点，向右、向下为正，允许出画。钉点 `pin` 给出 `position: [x,y]`、等比 `scale`（100 为原大）与顺时针角度 `rotation`。参考帧缩放为 100，角度为 0。
- 四角贴面 `plane` 给出 `corners`（依次为贴图左上、右上、右下、左下）和 9 个数的行优先 `matrix`。矩阵将单位方形 (0,0)、(1,0)、(1,1)、(0,1) 直接投到该帧原片，齐次除法后得像素坐标，末项为 1。四角是主数据，矩阵必须与四角一致，禁止翻折、投影跨无穷远或面积退化。
- 每帧 `confidence` 在 0 到 1 之间，由可用点、内点覆盖和重投影残差估计，只宜作复核提示。`occluded` 表示前景遮住一部分锚点。`held` 表示定位失败且沿用最近的可信几何，置信度为 0。遮挡和失跟各自独立。渲染仍用同帧软透明度逐像素遮挡。
- `manual` 为独立的稀疏关键帧，默认空数组，帧号严格递增。命中时优先使用完整手动钉点或四角，贴面矩阵即时重算。保留机器输出与质量标记，手动值可覆盖失跟。未命中帧用自动值。V1 不隐式跨帧传播。后续特效曲线在解析后的贴图局部空间施加。

导入时拒绝未知版本、非有限值、缺帧、重号、越界手动帧、模式混用和矩阵不一致。示例中的素材尺寸和坐标仅用于互操作测试。

## 主编辑器 · edit.29

[操作入口](../README.md#快速做一段空间字) · [内部数据与桥接](../TOOL-API.md) · [抖动验收](ANCHOR-CHECKS.md)

本机版可以从主视频或 V1 主体添加空间字，也可以选已有标题或叠画。在一个镜头内选一块背景，生成贴墙与悬空两份轨迹。跟踪点取自背景。V1 主体提供同源软透明度，排除人物和手持物，合成时再盖到文字与光晕前。没有可用前景时照常分析，但无法自动遮挡。

| 用途 | 选择参照 | 摆放 |
| --- | --- | --- |
| 贴墙 | 拖框选择同一块墙面的纹理，避开近处石阶与突出物 | 以四角控制透视，拖中心移动，尽量靠近选区。可按原比例铺开 |
| 悬空 | 点在空白处自动找背景，或手框一块同距离的参照 | 字面正对镜头，默认保持水平，支持等比缩放及锁定大小。拖中心或点选移位 |

悬空依靠附近背景的运动，不会恢复三维深度。需要与柱子保持相对位置时，直接框柱子上稳定的纹理，再移动字。保持水平、锁定大小也会固定相对参照中心的位移方向或长度。框内同时含多个深度、人物未被排除、文字距参照过远时都可能产生滑移。新结果保留完整的低置信度提示，红段可跳到同一组中较弱的一帧。

点放悬空时，在落点附近优先找有纹理且四周都有特征的背景。用整块区域跟踪特征点，用中心一半宽高估算局部透视，保留原点击位置相对中心的偏移。这样在急转镜时，外围的取点可以帮助搜索，突出物或接近消失线的远角对字面影响较小。光流的有效点骤减到一半以下时，还会试原位置和四个分区的运动估计。每次仍要通过整组前后向匹配和前景检查。手动框选保留完整指定区域。

新跟踪默认「整段摆放」。局部修偏按原片帧处理，单个手动值向两边各渐变 0.3 秒源时间。相近的两处修正平滑衔接，失配断点不跨越，重开工程默认局部修偏。切换模式和复用均不重新推理。旧工程保留原轨迹，建议先另存。重新框选成功会建立新轨迹并重置两种模式的摆放及局部修偏，可撤销。单轨 V1 按契约仅在命中 manual 时覆盖，主编辑器才将偏差传播到邻帧。请用 .rift 保留完整效果。

普通播放随声音时钟，负载过高可能跳帧。「逐帧试播」围绕播放头预合成所选图层内最多 6 秒，静音 360p，可选 1×、0.5×、0.25×。低速设备会延长播放时间。上帧、下帧、拖动和「定位到此帧」用于检查，按 Esc 可中止。工程帧号从 0 开始，原片帧号随 TimeMap 映射。暂停后再看高清细节，导出使用完整分辨率合成。

## 独立原型

本机打开工作区 `RIFT-Anchor-29/最终复测/index.html`。旧版 `RIFT-Anchor-V1/index.html` 只作对照。播放中切换引擎不重置播放头，左右键逐帧。切到第 79 帧开关前景，对照举起的方块。第 127 帧查看转镜透视。两个独立版 MP4 均为 CoTracker3 轨迹，原速保留 60 fps，半速为 30 fps，声音也放慢。页面使用相同的贴图、四角和软透明度，视频底图为从原片单独编码的预览。原型贴图与主编辑器字形的有效范围不同，误差分别测量。

[任务示例](../examples/anchor-pvp.json) 在一个参考帧指定同面取点范围 `region`，并给出贴图四角 `corners` 或钉点 `position`。两者独立。可选 `crop` 只限定神经网络推理取景，格式为原片像素的左、上、右、下。可选 `foreground` 是独立的逐帧保留多边形，用于补画前景，和几何覆盖 `manual` 分开。样片坐标只在任务数据中使用。换片后重新选区、重新提取同源蒙版，清空两种修正。

1. `matte` 原样调用 `research/subject/engine.py` 的 B 路径。JSONL 首行是 `{source,edgeMode:"B"}`，随后每行直接保存 V1 的 `[源帧号,状态,分数,编码透明度]`。重用时核对尺寸、区间、帧率和每个帧号。相同尺寸的不同原片要分别管理缓存。
2. `track` 用 V1 反选区域取特征。任何非零前景及其邻域均排除，逐帧再检查落点。CoTracker3 使用官方离线网络，显式查询背景点，原片分批采样到模型输入，参考帧双向推理。LK 使用前后向光流检查、背景模板估计大位移和重新匹配。大位移猜测得到的有效点不足 6 个时，从原位置重试相同的双向检查。两者都以原始参考位置做 RANSAC，再将原图反投影到选区，复核多帧都一致的局部纹理。在相邻帧之间抵消真实运动，按可靠性平均剩余误差。镜头放大、原片纹理会被降采样时，再按两倍采样密度复核相邻帧。两组测量一致才融合四角位置，精细采样的权重至多一半。证据不足时保留原测量。失配或切镜处截断，不跨段平滑。贴面保留四角，钉点只保留局部等比与旋转。无可靠变换时保留上次位置并提示。仅复现 edit.27 时加 `--legacy`。
3. `preview` 读两份已校验的贴面 JSON。网页用视频帧回调、Canvas 和 CSS matrix3d，导出用 OpenCV 透视映射及 FFmpeg。合成相当于原片上加发光字，然后用原片 RGB 和前景软透明度盖回。只交付选中人物的前景，其他遮挡物、游戏界面和粒子不会自动分层。钉点目前提供数据和测试，预览页演示贴面。

## 本机复现

在仓库根目录运行。依赖已有 [本机运行库和增强包](../desktop/README.md)，另需 FFmpeg（libx264、AAC）、[官方 co-tracker](https://github.com/facebookresearch/co-tracker/tree/82e02e8029753ad4ef13cf06be7f4fc5facdda4d) 和 [scaled_offline.pth](https://huggingface.co/facebook/cotracker3/resolve/main/scaled_offline.pth)。本机源代码与权重已在下述缓存中。仅从本地加载，缺文件、校验失败或 CUDA 不可用时直接报错。只跑光流可指定 `--engine lk`。CoTracker3 使用 [CC BY-NC 4.0](https://github.com/facebookresearch/co-tracker/blob/82e02e8029753ad4ef13cf06be7f4fc5facdda4d/LICENSE.md)，商用前需确认许可，仓库不打包模型或上游源码。

权重 SHA-256 为 `2670d4562ed69326dda775a26e54883925cd11b6fc9b24cb7aa9f8078bce7834`。本例的 B 版缓存含 180 帧，追踪和成片只取墙面可见的 138 帧。原片位置从环境变量 `RIFT_PVP_SOURCE` 读取。测试用录像与 edit.25 同源。命令在新目录生成一套副本。

```powershell
$py = '.\desktop\runtime\python\python.exe'
$w = 'node_modules/verify/anchor29'
$ff = 'node_modules/verify/node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe'
$out = "$w/replay"
$video = $env:RIFT_PVP_SOURCE
$cache = 'node_modules/verify/anchor27/house.jsonl'
$model = 'desktop/runtime/anchor'
New-Item -ItemType Directory -Force -Path $out | Out-Null
if (!(Test-Path -LiteralPath $cache)) {
  & $py -B -X utf8 research/anchor/run.py matte --source $video --matte $cache --range 54445 54625 --origin 54530 --box 922 485 1021 650
}
# 只改选区和推理取景，保留同一贴图位置和 22 帧前景补画。
$job = Get-Content examples/anchor-pvp.json -Raw -Encoding utf8 | ConvertFrom-Json
$job.region = @(@(744,464),@(871,464),@(871,581),@(744,581))
$job.PSObject.Properties.Remove('crop')
$job | ConvertTo-Json -Depth 12 | Set-Content "$out/patch.json" -Encoding utf8
foreach ($name in 'wide','surface') {
  $cfg = if ($name -eq 'wide') {'examples/anchor-pvp.json'} else {"$out/patch.json"}
  $base = @('--source',$video,'--matte',$cache,'--job',$cfg,'--out',"$out/$name")
  & $py -B -X utf8 research/anchor/run.py track @base --repo "$model/co-tracker" --weights "$model/scaled_offline.pth"
  if ($LASTEXITCODE) { throw '跟踪失败' }
  & $py -B -X utf8 research/anchor/run.py preview @base --ffmpeg $ff
  if ($LASTEXITCODE) { throw '生成验收片失败' }
}
& $py -B -X utf8 research/anchor/verify_pvp.py --source $video --matte $cache --out "$out/wide"
$checks = @('--source',$video,'--out',"$out/surface",'--baseline','../RIFT-Anchor-V1')
& $py -B -X utf8 research/anchor/verify_surface.py @checks --wide "$out/wide"
& $py -B -X utf8 research/anchor/verify_stability.py @checks --matte $cache --wide "$out/wide"
& $py -B -X utf8 -m unittest discover -s research/anchor -p 'test_*.py'
$env:NODE_PATH = (Resolve-Path node_modules/verify/vos/node_modules).Path
$env:RIFT_ANCHOR_PACKAGE = (Resolve-Path "$out/surface").Path
foreach ($exe in 'C:\Program Files\Google\Chrome\Application\chrome.exe','C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe') {
  $env:RIFT_BROWSER = $exe
  node --test tests/anchor-preview.e2e.cjs
}
```

上述复测使用本地冻结的 edit.27 基准。缺少该目录时，以原始宽框任务运行 `track --legacy` 和 `preview` 生成独立基准，改用其输出路径。若另有修正前的小框结果，可在 `verify_stability.py` 后加 `--before 目录` 生成前后对比列。

验收包内 `cotracker3.json` 和 `lk.json` 是原始轨迹，`*.report.json` 单列耗时、内点及残差。修改 JSON 中的 `manual` 后重新执行 `preview` 即可重建网页与视频。再次执行 `track` 会按任务文件重建轨迹。独立预览必须保留同目录的媒体及 `fg/`。长视频宜按镜头切分。
