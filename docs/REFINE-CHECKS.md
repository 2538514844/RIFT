# 附属物与智能精修验收

基准为本地标签 `v0.6.4-edit.18`。保留原始结果、提示、人工标记和争议区域。调试只检查完整流程、归属原则和算法共性，完成编辑器后统一运行实片。测试原件、逐帧图像和工程留在本地。

1. 在本机版导入静图、30 和 60 fps 原片，框选一次，收至后台再打开。检查原始、精修、强度、物件可见性、黑白与自选背景、2× 和 4×。来回切换后像素必须一致，过程中没有新的模型请求。
2. 打开高级调整，在同帧编辑主体与附属物。验证多色容差、调整边缘、羽化、平滑、扩缩、前景背景、保护、解锁、恢复原始、擦除与重置。涂抹缺失部位进行局部重识别，只允许修改指定邻域。按原图重算不改确认区。逐步撤销与重做。中断任务和放弃草稿不修改工程。
3. 已确认区域向前后传播，分别验证手动触发和落笔自动传播。检查原帧、两侧、保护区和范围外帧。切镜、遮挡、错位或丢失时停止。重框后回退，保留上次强度与手工记录。锁轨禁止提交。提交仅一次历史，保存并重开，逐帧对齐冻结 alpha 与分层重组结果。
4. 对相同初始蒙版分别保存主体、附属物、合并后原始与自动精修。用固定标注分别检查可见主体、边缘、背景、物件和时间稳定性。标注不含物件时分列，禁止拿合并后面积直接替代主体分数。独立素材先冻结版本、素材和提示，跑完预测才读取参考。记录没有可用标注的区域。
5. Minecraft 使用原始 1080p60 选段，检查 94、108 帧敌方木剑、140 帧遮挡和 99 帧旁置方块。另用相同来源的同一物体作旁置、贴近但相对滑动、随手运动的受控对照，明确哪些是合成。另测二次元、摄影及未参与调试的素材。
6. 重开实测工程，播放连续源帧和时间轴，放大观察，验证黑底、强描边、发光、替换底图和无损导出。离线 Chrome 与 Edge 检查旧工程、修正、回退和渲染一致性。记录机器、用时、帧数、手工次数、失败和局限。

## 固定输入与复跑

在仓库根目录，按 [本机说明](../desktop/README.md) 准备基础与增强模型。编辑器照常启动。以下命令只用于复核结果。测试数据放在忽略目录或仓库外。系统已准备好时无需联网。输入图片按原始序列名排序，DAVIS 使用 JPG，AnimeRun 使用 PNG。PPM-100 按原目录解压。anime-segmentation 包含 imgs 目录。不得用缩放或有损转码结果代替原素材。

[测试清单](../tests/subject-refine-cases.json) 中每行依次为样本名、来源、每秒帧数、选段起点、数量、相对提示帧、原生像素框和 SHA256。视频摘要对连续解码的 BGR 字节计算。单张照片校验文件内容。序列把各输入文件的十六进制摘要按帧号拼接后再计算。版本检查只涉及分析代码与增强模型，标注独立于预测。

```powershell
$python = (Resolve-Path desktop/runtime/python/python.exe).Path
$base = $env:RIFT_REFINE_INPUTS
$out = $env:RIFT_REFINE_OUTPUT
foreach ($v in 'original','mirrored','textured') {
  & $python -B -X utf8 tests/subject-object-pair.py "$base/controls/$v" --variant $v --source $env:RIFT_ORIGINAL
  if ($LASTEXITCODE) { throw $v }
}
foreach ($set in 'development','independent') {
  & $python -B -X utf8 tests/subject-refine-batch.py $set --data $base --recording $env:RIFT_ORIGINAL --run "$out/$set"
  if ($LASTEXITCODE) { throw $set }
}
```

`RIFT_ORIGINAL` 为本机原录像。数据目录下使用 `davis`、`AnimeRun`、`PPM-100`、`anime-segmentation` 和 `controls`。也可分别用同名长参数指定各目录。已生成对照时跳过生成步骤。批量运行需要新输出目录，不加 `--run` 仅校验输入。`--seal 结果目录` 可单独核验提示、源帧范围、分层合成和结果摘要。用开发版标签复测可避免代码变更造成偏差。由本机归档中的输入与分析版本生成同一清单，已在两组上另行校验。

独立组为新材料的第一次固定预测。新组 46 项全部输出并校验后才读取参考标注。严禁把评测用标记、实例编号、诊断帧坐标或参考图引入推理。另加的手工补笔另存，保持自动成绩不变。开发、独立、合成、真实录像四种描述可以交叉，例如镜像对照属于独立组合成输入。

## 标注和计量

- 主体和物件合并前的跟踪、物件分层、合并初始蒙版和精修结果分别读取。初始与最终对比固定输入和提示，精修收益只看同一次的合并初始与最终。edit.18 为另一次冻结运行。手工补笔不计入自动结果。
- `score_refine.py` 将各层自动透明度按像素取最大值，要求与最终输出完全一致。逐帧 IoU 在二值化后测量。边界 F 使用两像素容差。远背景为真值外且不在该边带内的误选像素数。每项先逐帧计算后取平均。可见实例消失的帧不计入该实例召回，误选仍计入整体比较。分别报告独立物件层、合成后物件覆盖率和单独人体；物件层精确率按累计命中像素除以全部选中像素，忽略 DAVIS 的 255 空白标记。
- 时间误差只取相邻帧中前后向光流一致、两侧初始预测非空、无切镜的区域。比较同一运动场上初始轮廓的固定 7×7 边带内透明度平均绝对误差。漏选整个物体也可能降低时间误差。旁证还需查形状和实际播放。
- 连续透明度误差在原图等大网格上计算。边带为初始边缘两侧各 15 px。参考透明度 13 至 242 为混合区域，另外报告两者交集。不存在对应像素时留空。插画参考多为压缩灰度蒙版，摄影连续透明度误差单列。
- 手绘诊断只按所标出的多边形内部像素计算覆盖，阈值 128。第 140 帧等区域有重叠和未圈出的部分。标记不代表整件武器、整个人或整帧背景。动画两只喷罐使用原图手绘局部，未参与预测。其余没有逐帧真值的动画只记时序和可视检查。
- 下面仅示例部分入口。生成 CSV 时使用新文件名。其余区域与物件编号见[验收结果](REFINE-RESULTS.md)。

```powershell
$score = 'research/subject/score_refine.py'
& $python -B -X utf8 $score "$out/development/pvp" "$out/pvp.csv" --regions tests/subject-regions.json
& $python -B -X utf8 $score "$out/development/sprite" "$out/spray.csv" --regions tests/subject-spray.json
& $python -B -X utf8 $score "$out/development/longboard" "$out/board.csv" --source "$base/davis/longboard" --reference "$base/davis/longboard" --label 4 --item 1 --item 3
& $python -B -X utf8 $score "$out/development/d01" "$out/photo.csv" --reference $env:RIFT_ALPHA_REFERENCE --alpha-reference
& $python -B -X utf8 tests/subject-object-pair.py "$base/controls/original" --score "$out/development"
& $python -B -X utf8 tests/subject-object-pair.py "$base/controls/mirrored" --score "$out/independent"
& $python -B -X utf8 tests/subject-object-pair.py "$base/controls/textured" --score "$out/independent"
```

摄影参考用清单中原图的对应 `alpha` 文件替换 `fg` 文件。插画参考用同名 `masks` 文件替换 `imgs` 文件。各输入均按单独一个框运行。原录像的 9 张旧人体评测保留原标注网格，按面积对预测重采样，仅作历史对照。

## 区域统计与宿主核对

```powershell
& $python -B -X utf8 $score "$out/independent/held-block" "$out/block.csv" --regions tests/subject-held-block.json
& $python -B -X utf8 $score "$out/independent/held-tool" "$out/tool.csv" --regions tests/subject-held-tool.json
& $python -B -X utf8 $score "$out/independent/held-block" "$out/block-time.csv" --source $env:RIFT_ORIGINAL
& $python -B -X utf8 $score "$out/independent/kite-walk" "$out/kite.csv" --source "$base/davis/kite-walk" --reference "$base/davis/kite-walk" --label 2 --item 1 --item 3
& $python -B -X utf8 $score "$out/development/sprite" "$out/sprite-time.csv" --source $env:RIFT_SPRITE --images .png
& $python -B -X utf8 tests/subject-refine-batch.py development --seal "$out/development"
& $python -B -X utf8 tests/subject-refine-batch.py independent --seal "$out/independent"
```

- `RIFT_SPRITE` 指向原片段的 PNG 目录。以上复核命令只读取已完成的预测。首次封存生成 `predictions.sha256.json`，以后核验不会覆盖已有清单。区域或评分命令只创建新 CSV，请不要覆盖已保留的结果。
- [自动汇总](../research/subject/refine19.csv)一项一行，[明细](../research/subject/refine19-regions.csv)逐帧列手工标记区及合成方块，DAVIS 按独立实例列可见帧均值和最差帧。局部覆盖值和整图分数均在 0 到 1 范围内。旁置、滑过、第一视角和背景看误选率，越低越好。未提供标注处留空，复核数字时注意 CSV 的舍入。
- [本机与浏览器复测](../TESTING.md#edit19-智能精修和附属物)包含静图、旧工程、真实传播、实际播放和无损输出的独立入口。托管的本机资料不写进 Git。为重开实测准备短视频时，游戏片按完整 GOP 复制原始码流，保留帧率和解码所需的前置帧。验证选段内的解码 BGR 与长录像完全一致后，按实际前置帧数填写 `first`。标准、遮挡、手持方块、工具四个样例分别为 174、174、162、140。原始标注则按选段相对帧，从 0 开始。
- DAVIS 和 AnimeRun 发布的是原始文件序列。若需要在视频编辑器复测，先用 `source_frames.Source` 依次读 BGR，使用 FFmpeg 的 `-f rawvideo -pix_fmt bgr24 -framerate 30 -s 宽x高 -i - -an -c:v libx264rgb -crf 0 -g 15` 封装，复解码后逐像素确认与序列一致。不要将原始 JPG 再压一次。批量自动推理直接读原始序列，不需要封装。
