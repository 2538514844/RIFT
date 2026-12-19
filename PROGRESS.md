# RIFT 开发进度

## 当前范围（2026-12-19）

当前执行 [混剪开发清单](./TASK.md)。保留 [项目目标](./GOAL.md)。基准 v0.6.4（03cddaf）。先做曲线、时间、蒙版、合成、镜头、空间文字和组合复用，再逐项实剪。AI 工具生成与通用模型接入暂缓。仓库现已公开，只保留本地提交和标签。旧版样片与复测条件见 v0.6.4 历史及 TESTING.md。

## 混剪 · 第一阶段

复现基准问题，旧分割和裁剪只补边界值，平滑曲线在新端点处重新减速。以切割前每一帧为基准，另测自定义曲线、保持段、工具与存档。

## v0.6.4 工具权限、异常隔离、版本兼容与全项目验收

新增 tool-catalog.js、curve-ui.js 和工具、编辑边界、曲线回归测试。更新工具定义与组合、工具箱、运行时、编辑器、模型、轨道、渲染、解码、离线入口及文档。工具计算用数据副本，预览和提交各自校验，越权或过期草稿拒绝写入。逐项恢复有效工具，延迟读取不覆盖新面板。新预设 rift-preset/2 核对实际动作，仍可使用旧预设。工程格式保持 rift-ui/0.5.10。

修复了曲线单击写历史、滑杆未松手就改工程、超长曲线分割越过 5000 点、编辑连带改变已锁定标记或蒙版、解码与清理同时失败后无法继续定位等问题。同一工具的两个步骤曾共用默认参数，改为独立副本后，30% 和 80% 另存预设、再嵌套和刷新都保持正确。初测三层视频与双标题的同帧无损对照发现 10 个 RGB 字节差 1，另一次有 45 个。补充能复现失败的断言，再将标题与阴影按合成尺寸单独绘制，重测无差异。

- 连续运行 node build.mjs，RIFT.html 的 SHA256 均为 7062CA81A6C54AF26BBDB9389511C7A842BC0721F4C2FB03A1729AA8DC7815A3。node tests/check-tool.cjs 通过 4 个合法示例，按预期拒绝 invalid。TOOL-API 中的 5 段 JavaScript 均实际运行。
- node --test tests/*.test.cjs 共 80 项通过。固定种子测试包含 900 次混合剪辑。额外用种子 1～80 重跑该序列，共尝试 72000 次操作，33707 个成功结果全部通过 JSON 往返和工程校验，所有操作均检查输入不变。
- 设置 RIFT_FFMPEG 后运行 node --test --test-concurrency=3 tests/*.e2e.cjs，Chrome、Edge 断网各 35 项通过，无跳过。含六种工程版本打开、应用、保存重开，非法定义和异常恢复，多轨、缩放、连线、画质、撤销与导出。另为两浏览器分别设 RIFT_SAMPLES 运行 tests/real-export.e2e.cjs。720p 和 1080p 的 MP4、MOV、WebM 均独立解码核对 353 帧，另检查片段 97 帧和指定区间 47 帧。ffprobe 确认 1080p 三格式均为 30 fps、48 kHz 双声道。
- node --test tests/long-export.cjs 在两浏览器分别导出十分钟 720p MOV。Chrome 约 109.9 秒，Edge 约 85.1 秒，各 310814025 字节。FFmpeg 独立核对每份 18000 帧编号、2400 处脉冲或静音和双声道完整采样长度。测试源是 384 × 216 编号片。未验证多路 4K 满载实时播放或实体移动设备。
- 仓库外保留可编辑的《追光而行》、24 秒 1080p MP4 和截图。工程保存再打开内容一致。两浏览器实际改字、换色、移位、隐藏并逐项撤销，画布逐次恢复。FFmpeg 核对成片 720 帧、每声道 1152000 个采样点。第 185 帧 1080p 无损 MOV 与预览 PNG 的 6220800 个 RGB 字节完全相同。普通 MP4 抽查 10 帧，平均通道绝对误差为 0.103～1.370。普通编码仍有损，无损 MOV 暂存上限 1 GiB，播放器支持有限。
- 回退点 v0.6.3。0.6.4 为本轮验收终点。0.6.5 的 AI 工具生成等用户单独安排。

## v0.6.3 关键帧工具组合、嵌套和逐步预览

新增 tool-group、group-ui、嵌套示例 smooth-sync 和 tool-group 测试。调整 tool-spec、tool-engine、toolbox、tools、样式、离线入口和使用与接口文档。可以在面板里组合现有工具与预设，另存完整定义，按步骤看累计效果或整组应用。仅合并关键帧工具，标记与蒙版工具仍独立。内嵌定义最多 3 层、8 个单工具、24 个参数、64 KiB。

手动检查发现未预览时选区框已偏移、应用后额外显示一次偏移，已按实际选区显示并补测试。390 × 844 下时间轴拖条会压住面板，调整层级后实测点击位置。另看过 1040 × 680、1190 × 720、1366 × 768 和 1760 × 1020。运行 node build.mjs、node tests/check-tool.cjs examples/smooth-sync.rift-tool.json、node --test tests/*.test.cjs 共 70 项通过。启用 RIFT_FFMPEG 执行 node --test --test-concurrency=3 tests/tool*.e2e.cjs tests/editor.e2e.cjs tests/lanes.e2e.cjs tests/layers.e2e.cjs，Chrome、Edge 各 10 项断网通过。含中间预览、取消、整组撤销、嵌套后移除源工具、清空测试工具箱重导。回退 v0.6.2，下一版做隔离、兼容与全量回归。

## v0.6.2 统一工具能力、参数、控件与预设校验

新增 tool-spec.js 和 tests/tool-spec 两组测试，调整 tool-engine、keyframes、layers、tools、layers-ui、toolbox、检查器与离线版。属性范围沿用工程定义，时长沿用背景模型。按动作匹配参数 ID，控件显示相应单位和开关。预设和执行复用同一数值检查。更新 README、ARCHITECTURE、TOOL-API、TOOL-DEVELOPMENT 与 TESTING。

node build.mjs、node tests/check-tool.cjs examples/gentle.rift-tool.json、node --test tests/*.test.cjs 通过，65 项单元。启用 RIFT_FFMPEG 执行 node --test --test-concurrency=3 tests/tool*.e2e.cjs tests/layers.e2e.cjs tests/editor.e2e.cjs，Chrome 与 Edge 各 5 项断网通过。实测 10% 和 90% 横移，错误步长 51% 不保留草稿，背景时长改用 1、3 至 15 帧后拒绝 4。未在本版跑完整十分钟输出。回退 v0.6.1，接下来做组合与嵌套。

## v0.6.1 工具开发规范、工作规则与离线示例验收

新增 TOOL-DEVELOPMENT.md、HANDOFF.md、examples/soft-zoom.rift-tool.json、tests/check-tool.cjs 和两份 tool-guide 测试。更新 AGENTS、README、TESTING、TOOL-API 和离线版。规范覆盖最小变更、参数、权限、失效、测试、交付与回退。交接记录本轮截至 0.6.4 的范围及未完成项。

执行 node build.mjs、node tests/check-tool.cjs examples/soft-zoom.rift-tool.json、node --test tests/*.test.cjs，62 项单元通过。检查器对三个合法示例返回成功，对能力不匹配的示例返回失败。Chrome 与 Edge 各运行 tests/tool-guide.e2e.cjs 通过。将复制的示例改为 my-push 后实际导入，核对第 27、59 帧缩放为 110.5% 和 104%，原横移不变，取消、提交、撤销、重做、重开正确。回退 v0.6.0。下一个未完成项是 0.6.2 统一基础能力与参数。

## v0.6.0 基座架构审查与稳定接口定稿

补充 ARCHITECTURE 的依赖、边界和审查结论，在 TOOL-API 固化 rift-host/1。新增 tool-runtime.js，工具预览、应用和丢弃走同一事务。调整 editor、tools、layers-ui、keyframes 和 tool-engine，独立运镜按原 ID 查找，无需改变主画面列表。新增 tool-runtime 测试与架构依赖检查。首次检查发现 media.js 用页面画布生成缩略图，改用离屏画布并在异步结束后再次确认节点有效。

node build.mjs、node --test tests/*.test.cjs 共 60 项通过。Chrome 和 Edge 各通过 tools、editor、tracks、layers、media、video 六项断网回归。验证锁、选区、源对象、换工程、重复提交与丢弃，以及有效的独立运镜和背景工具。架构静态检查覆盖显式本地依赖，未声称消除所有经典脚本全局状态。回退 v0.5.10。下一版制定开发规范与样例验证流程。

## v0.5.10 自由多轨与逐帧缩放

新增 lanes、lanes-ui、time-scale 和 zoom-ui。扩展轨道校验、独立解码、叠放、文字、混音与导出。增加轨道、同类移动、重排、隐藏、静音、锁定、改名、删除空轨，Ctrl+D 复制、文字单独分割。新增时间轴高度拖动、按播放头或鼠标位置缩放、适应片段与全片，刻度按当前可见区域生成。更新 README、TOOL-API、ARCHITECTURE 与 TESTING。

node build.mjs、node --test tests/*.test.cjs 共 55 项通过。启用 RIFT_FFMPEG 执行 node --test --test-concurrency=3 tests/*.e2e.cjs，Chrome、Edge 断网各 22 项通过，均无跳过。测试含三路视频、三条音乐加原声、双文字轨同帧合成并保存重开。FFmpeg 解码无损 MOV 比较首帧和 4 帧立体声样本。九轨界面在四种尺寸下滚动后对齐。放大 18000 帧时间轴，实点 17991 帧定位正确。12 路附加画面、16 路音乐和 8 路文字为工程数量边界，未验证满载 4K 实时播放。回退 v0.5.9。后续按路线先定稿 0.6.0 基座接口。

## v0.5.9 可调蒙版和时间轴运镜连接

新增 mask、mask-ui、connections-ui，调整图层、时间轴、变换框、渲染、工程校验和轨道编辑。支持主画面与叠画分别使用矩形、椭圆和灰度图，选择画布、所在画面或指定运镜，黄点拖线连接。框内可调整位置、宽高、角度、羽化和反选。背景闪色可单独编辑蒙版。运镜变化由稳定 ID 引用，解绑、删除、分割和重开有回归测试。更新 README、ARCHITECTURE 与 TOOL-API。

运行 node build.mjs、node --test tests/*.test.cjs 共 51 项。Chrome、Edge 断网运行 mask、layers、placement、edits、tracks 和 quality 六个 e2e 文件各 8 项通过。用真实编号片和灰度图验证屏幕操作、锁、取消、撤销、灰度缓存、合成与无损导出逐字节一致。另在 285 帧的闪色面板实际旋转到 −45°，检查遮罩可见且只转换一次。没有自动跟踪人物。回退 v0.5.8，下一版做可增减的多轨与逐帧缩放。

## v0.5.8 整段构图、原尺寸取帧与无损 RGB 导出

新增 geometry、placement-ui、canvas-ui 与 lossless-mov。修改模型、图层、预览、导出、时间轴及工程界面，重建 RIFT.html。支持画面、标题和叠画拖动、缩放、旋转、翻转和透明度，预览以 1080p 合成，1:1 检查不改变工程。新增 geometry、placement 和 quality 用例。规范、路线和接口见对应文档。

观察到旧缩略图直接缩小 YUV 后出现色度台阶。用相同文件先转 RGB 再缩小后明显改善。首次回归发现无声导出传入零码率，已跳过无声编码配置。旧测试用不同算法把两种分辨率缩为 160 × 90，第 45 帧误差 5.12 超限。改为高质量缩小并先还原 RGB，保留原阈值，同时新增全尺寸对照。

执行 node build.mjs、node --test tests/*.test.cjs，48 项通过。启用 RIFT_FFMPEG 执行 node --test --test-concurrency=3 tests/*.e2e.cjs，Chrome、Edge 各 17 项断网通过。实测 4K 横片和 1080 × 1920 竖片按源尺寸读取。FFmpeg 解码无损 MOV，工程帧 90、120、125 与预览逐字节一致，核对 36 帧 48 kHz 双声道及静音、取消重试。旋转编号片 MP4 全帧 RGBA 平均绝对误差 1.08，12519 个高对比边缘像素的最大通道差取平均为 12.15。普通视频有损，未验证所有播放器。回退 v0.5.7，下一版做可独立编辑的蒙版和连接。

## v0.5.7 长时间轴、音画联动和 0.5.x 验收

0.5.0 至 0.5.7 已完成。更新 ui/src 的轨道、裁剪、历史、音频、视频、素材、工程、时间轴及编辑器，刷新 ui/index.html 与 RIFT.html。分离原声完整对齐时随片段剪切与重排，独立配乐可以跨轨，超出画面的声音可拖回。优化长时间轴缩放、六轨布局、元素命中和共享缓存。新增 tests/stability.e2e.cjs、tests/long-export.cjs，补齐音频、剪辑和历史用例，更新 README、TESTING、ARCHITECTURE、TOOL-API 和两张截图。工程与音视频样片留在仓库外。

首次外部拖放用例因浏览器不接受放置而失败，改为只导入素材，拖入工程不替换正在编辑的时间轴。帧号框内 Ctrl+S 可直接保存当前帧位置。竖片首次测试预览仍取 1080 × 1920，修正为按任意一边超出预览框时等比缩小。3840 × 2160 横片与 1080 × 1920 竖片各 12 帧，复测预览分别为 1280 × 720 与 405 × 720，原尺寸读取后拼接输出 1080p 的 24 帧编号和竖片比例通过。

- 运行 node build.mjs、node --test tests/*.test.cjs，45 项通过。设置 RIFT_FFMPEG，运行 node --test --test-concurrency=3 tests/*.e2e.cjs，Chrome 与 Edge 各 14 项断网通过，均无跳过。重建离线入口逐字节一致。三种容器各解码 353 帧，另验证 47 帧区间和 97 帧片段。
- 120 段、600 个标记、120 段配乐的工程快速定位 200 次后停到 17999，导出最后 12 帧核对编号。与旧工程反复切换 3 轮，检查 1920 × 1080、1366 × 768、1040 × 680、390 × 844 的浏览器窗口。
- 另运行 node --test tests/long-export.cjs，Chrome 和 Edge 各完成十分钟 720p MOV。两次成片均为 243966341 字节，编码各约 78 秒。独立解码逐帧核对 18000 个帧号、2400 处脉冲或静音及整段 48 kHz 双声道采样长度。长测使用重复拼接的 384 × 216 编号素材，未验证十分钟 4K、高内存满载、其他硬件或实体手机。
- 用本地夏夜漫游成片制作 8 段示例，重开后检查 285–288 背景闪黑及 405–494 画中画。将第四段拖至片头，原声与闪色一同移动，标记从 285 移至 60，撤销后恢复。示例 MP4 经 ffprobe 核对为 24 秒、720 帧、1920 × 1080、30 fps。
- 回退点 v0.5.6。输入仍限恒定 30 fps。当前蒙版是静态图，AI 仍为本地演示规则。下一阶段 0.6 先核对模块边界与基座规范，再按路线接入离线「做个工具」入口。

## v0.5.6 真实剪辑导出与分块封装

新增 blob-store.js、tests/output.test.cjs 与 tests/real-export.e2e.cjs。更新 export.js、export-ui.js、样式、文档和离线入口。整片、当前画面片段或指定首尾帧均按工程时间取样并从零编码，视频和 PCM 对齐。分块暂存，取消和解码失败释放读取器并可重试。

node build.mjs、node --test tests/*.test.cjs 41 项，RIFT_FFMPEG 下 node --test --test-concurrency=3 tests/*.e2e.cjs 10 套 Chrome 断网通过。另设置 RIFT_SAMPLES 跑真实合成 1080p。三格式均由 FFmpeg 解码并经 ffprobe 计数 353 帧、30 fps、48 kHz 双声道。MOV 每声道 564800 个采样点，MP4 565248，WebM 565128，尾部填充均小于一帧。验证所有可见编号、切点、120–164 画中画、285–288 背景闪黑和脉冲时机，指定范围 47 帧、当前片段 97 帧。回退 v0.5.5。下一版做性能和稳定性验收。

## v0.5.5 灰度蒙版、背景闪色和画中画

新增 layers.js、layers-ui.js、composite.js、tests/layers.*.cjs 和 examples/flash.rift-tool.json。维护工程、锁、引用、操作界面、工具协议、预览与导出合成、离线入口和文档。保留示例的三个关键帧工具，导入素材后按上下文启用背景工具，旧示例也可从工具页直接导入蒙版。

node build.mjs、node --test tests/*.test.cjs 40 项，RIFT_FFMPEG 下 node --test --test-concurrency=3 tests/*.e2e.cjs 9 套 Chrome 断网通过。实测 284–289 的背景、主体像素及双声道 PCM，改黑色四帧为绿色六帧后同一遮罩只构建 1 次。移动标记、重开、拖动画中画、取消和撤销通过。首轮旧面板测试报数量 4 对 3，修正为按素材上下文显示并重跑通过。使用静态灰度图，未接自动跟踪模型。回退 v0.5.4。下一版升级并独立解码合成后的真实成片。

## v0.5.4 真实音频、波形与手动节拍

新增 mixer.js、audio-ui.js、tests/audio.*.cjs。更新音轨、模型、轨道、工程面板、预览与导出、文档及离线入口。原声可分离，双音乐轨可单独剪，预览以音频时钟为准，波形基于源 PCM，D 打点保持播放。修复亚 4 像素的一帧拖动与切换选区后属性未刷新的问题。

node build.mjs、node --test tests/*.test.cjs 38 项，RIFT_FFMPEG 下 node --test --test-concurrency=3 tests/*.e2e.cjs 8 套 Chrome 断网通过。实测 Web Audio 起音、双轨、导入 44.1/48 kHz、音量与重开，核对 15/150/285 帧的脉冲位置，三种来源距目标均小于 400 采样点。回退 v0.5.3。下一版完成图层与遮罩。

## v0.5.3 双画面轨、裁剪与拼接

新增 edit-model.js、trim-ui.js、tests/edits.*.cjs。改动模型、轨道、时间轴和素材面板、预览与导出、浏览器辅助、文档及离线入口。主轨自动合拢，叠画独立移动与绑定，文字和运镜也能单独裁剪；吸附包含手工标记。

node build.mjs、node --test tests/*.test.cjs 35 项、设置 RIFT_FFMPEG 后 node --test --test-concurrency=3 tests/*.e2e.cjs 7 套 Chrome 断网通过。实拖两端、Esc、锁轨、分割、拼接、重排、绑定、恢复、重开，查看 1366×768、1040×680 和 390×844 布局。回退 v0.5.2。下一版接入音频剪辑和实时标记。

## v0.5.2 准确寻帧、上轨与视频缩略图

新增 video.js、thumbnail-ui.js 和 tests/video.e2e.cjs。更新模型、素材卡片、预览与导出、工程读写、时间轴和样式。可从视频开始、追加、分割、输入工程帧号；分割保留原始入点，解码和缩略图以显示时间为准。

node build.mjs、node --test tests/*.test.cjs 32 项、设置 RIFT_FFMPEG 后 node --test --test-concurrency=3 tests/*.e2e.cjs 6 套 Chrome 断网通过。MP4、MOV、WebM 逐项核对帧号、速跳 150 次、播放、缩略图、切点两侧、撤销、重开。回退 v0.5.1。后续处理多轨修剪，真实原声与音乐混合在 0.5.4 交付。

## v0.5.1 真实素材导入、管理与可携带工程

新增 media.js、media-ui.js、project-file.js 和 tests/{fixtures,browser,media.*}.cjs。更新模型、轨道、工程和素材库界面、离线入口与文档。全片按显示时间校验 30 fps，对 B 帧排序，兼容毫秒量化。解码单双声道音频，保存 .rift 原始字节，重开时重新验证，保留图片 JSON。

node tests/fixtures.cjs 生成 360 帧有声片等素材。node build.mjs、node --test tests/*.test.cjs 32 项、设置 RIFT_FFMPEG 后 node --test --test-concurrency=3 tests/*.e2e.cjs 5 套 Chrome 断网回归通过。MP4、MOV、WebM、WAV、MP3、PNG 实测，包括试听、移除、撤销、重开、截断、取消、拒绝变帧与 25 fps。回退 v0.5.0。视频上轨、准确定位与缩略图留到下一版。

## v0.5.0 模块及开发规范

已核对 v0.4 树与远端，拆出 ui/src 下的 library-ui、timeline-ui、inspector-ui、project-ui 和 history。editor.js 保留装配与编辑状态，历史持有素材引用。更新 ui/index.html、RIFT.html、RIFT-Next.md、TOOL-API.md，新增 AGENTS.md、ARCHITECTURE.md、TESTING.md 及 tests/architecture.test.cjs。

起点 node --test tests/model.test.cjs 8 项，构建后 28 项单元与 4 套 Chrome 断网回归通过。本版 node build.mjs、node --test tests/*.test.cjs 30 项、node --test tests/*.e2e.cjs 4 套 Chrome 断网回归含 FFmpeg 通过。回退 v0.4。下一版接入真实素材探测、可携带工程和素材库。

## v0.4 离线多格式视频导出已完成

双击根目录 `RIFT.html`，点右上角「导出」，默认 MP4、1080p、有声。另有 MOV、WebM 和 720p。沿用浏览器离线入口，WebCodecs 在本地编码，Mediabunny 1.66.8 封装文件，无需另外安装桌面程序。回退点为 `v0.3.1`，本版为 `v0.4`。

### 实现

- `ui/src/render.js` 与 `editor.js` 共用逐帧绘制。预览独有的对比、原片、参考线和草稿不进入视频。导出遵循轨道显示和已应用的关键帧，按独立文字、运镜各自的时间取样。
- `ui/src/audio.js` 按绝对帧从同一合成音轨取样，处理延迟、提前、循环和音量。输出 48 kHz 单声道。静音或取消勾选时省略音轨。
- `ui/src/export.js` 编码并封装，`export-ui.js` 负责选择、进度、取消和重试。完整封装后才用带毫秒时间戳的新文件名发起下载。取消或错误释放编码资源，不写半成品。原工程与撤销历史不变。
- 更新 `ui/index.html`、`ui/src/editor.css`、`ui/vendor/`、`.gitattributes`、`RIFT.html`、`README.md`、`TOOL-API.md`，新增截图 `docs/RIFT-0.4.png` 与测试 `tests/export.e2e.cjs`。

### 验收和复测

1. 起点运行 `node --test tests/model.test.cjs`，8 项通过，`node build.mjs` 成功。完成后再次构建，`node --test tests/*.test.cjs` 共 28 项通过。
2. 设置 `RIFT_FFMPEG` 指向本机 FFmpeg，运行 `node --test tests/*.e2e.cjs`。Windows 上 Chrome 159 与 Edge 159 断网各 4 套通过。Edge 通过 `RIFT_BROWSER` 指定。导出测试读取真实下载文件，逐帧核对时间戳，额外解码全部画面，比对 22 个画面位置（含所有切点两侧）和 4 段声音。未设置 FFmpeg 时只运行浏览器操作和封装、轨道、帧时间检查。
3. 内置 8 张示例图和练习音轨，另用界面实际导出三份 1920 × 1080 成片。ffprobe 逐帧计数均为 30 fps、720 帧。MP4 使用 H.264 / AAC，MOV 使用 H.264 / PCM，时长均为 24 秒。WebM 使用 VP9 / Opus，画面 24 秒，容器因音频包尾部填充显示 24.02 秒。
4. 开分屏与安全框再导出，检查成片不带辅助画面。另测标题绑定到第 225 帧、运镜移至第 120 帧、音乐延后和提前 30 帧、37 帧有声和无声短片、静音状态、待确认提案拦截、按钮和 Esc 取消、模拟缺失编码器与中途抛错、失败后重试。检查 1366 × 768 和 390 × 844 下的弹窗。

### 限制和下一步

压缩后的视频在内存中封装，未做长工程内存极限测试。直接双击 `ui/index.html` 会受浏览器本地图片安全策略限制，使用根目录离线版。未测 Safari、实体移动设备、其他硬件编码器。v0.5 再做真实视频和音乐的导入、探测、寻帧、修剪与同步。

## v0.3.1 时间轴独立移动与绑定已完成

- 新增 `ui/src/tracks.js`、`ui/src/track-ui.js` 和 `tests/tracks.test.cjs`、`tests/tracks.e2e.cjs`。更新模型、编辑器、音轨、工具宿主、界面与样式、离线入口、说明和截图。
- 画面重新排序时，绑定的元素按原偏移跟随。横拖自动独立，Shift 横拖保留绑定，拖到画面上可对齐片头并绑定。下拉菜单可原地改绑。音乐允许负起点。
- 修改前完成 22 项测试和构建。修改后运行 `node --test tests/*.test.cjs`，28 项通过。`node build.mjs` 构建成功。Chrome 和 Edge 断网运行 `node --test tests/*.e2e.cjs`，各 3 套通过。通过 Web Audio 分析器实测延后 30 帧时先静音再起音，提前 30 帧时从开头即有信号。
- 另在 Chrome 的开发入口实测拖到画面绑定、逐帧微调、删除元素和撤销。离线版实测移动独立运镜后应用本地提案、分割画面、校验工程和撤销。
- 旧工程可以打开。使用新位置数据后，保存格式为 `rift-ui/0.3.1`。同轨不支持重叠。音乐为整条合成练习音轨，未实现真实音频导入或多段音频剪辑。未测实体触屏和 Safari。
- 回退点为 `v0.3`。下一步仍是 v0.4 离屏导出，需要沿用新时间轴的独立运镜、文字和音乐起点。

### 复测方法

1. 拖文字、运镜和音乐，检查画面顺序不变，预览与起音随新时间变化。取消、锁轨或同轨冲突不写历史。
2. 把不同元素绑定到同一个画面，移动画面后核对相对时间。解绑再排画面，检查独立元素位置不变。
3. 移动运镜后修改关键帧，检查曲线使用运镜自己的时间。测试分割、删除、撤销、重做、旧工程和新工程保存重开。
4. 回归原有 0.2、0.3 工具。验证离线单文件和开发入口。


## v0.3 已完成

启动根目录 `RIFT.html`，打开右侧「工具」。本版保留 0.2 的移动、拖动和一次撤销，新增横移幅度、定点摇摆、导入导出、参数预设、收藏和工具管理。旧版保存在 `v0.2`，本版为 `v0.3`。

### 已验收

- 开始前运行 0.2 的 15 项单元测试并执行 `node build.mjs`，均通过。
- Node.js 24 下运行 `node --test tests/*.test.cjs`，22 项通过。校验工具格式、类型、范围、能力、非法字段、非有限数、原子失败与三种动作的数值结果。
- `node build.mjs` 成功。运行 `node --test tests/*.e2e.cjs`，Chrome 和 Edge 在断网模式下各通过两套浏览器回归。Edge 通过环境变量 `RIFT_BROWSER` 指定。
- 实测导入「柔和摇摆」生成 10% 至 90% 的滑杆。导出定义能再次导入，40% 预设重开后可复用。禁用、移除后再次导出、重开工程并播放，横移点仍为 −22 px。错误能力样例被拒绝。
- 检查了 1600 × 960、1366 × 768、1040 × 680 和 390 × 844 的布局。额外验证了分屏对照、窄屏切回预览再应用和撤销、全部工具禁用后重新导入。未测实体触屏、Safari 和浏览器存储满的场景。

### 变更文件

- `ui/src/tool-engine.js` 校验定义并计算草稿，`ui/src/toolbox.js` 管理定义与预设。`ui/src/tools.js` 根据声明生成工具控件。
- `ui/src/model.js` 复用项目数值范围，`ui/src/editor.js` 管理草稿、历史与播放。`ui/index.html`、`ui/src/editor.css`、`RIFT.html` 更新界面和离线入口。
- `examples/*.rift-tool.json`、`tests/tools.test.cjs`、`tests/tools.e2e.cjs` 提供样例和回归用例。`README.md`、`TOOL-API.md`、`docs/RIFT-0.3.png` 提供使用说明和截图。

### 下一步

v0.4 先用 8 张内置测试图与练习音轨验证 30 fps、24 秒、720 帧的有声 MP4 离屏导出。当前版本仍只导出工程和 PNG。

### v0.3 复测方法

1. 保留 0.2 的逐帧移动、框选与拖动。导入新名称和范围的工具，让同一面板自动绘制参数和开关。
2. 在「路灯下」的第 27 至 60 帧预览 50% 横移，峰值应从 55 变为 27.5 px。测试非零中心、取消、重复预览、一次撤销和重做。
3. 在播放头插入一组相对帧，测试锁轨、越界和已有点冲突。禁用和移除工具，重开工程仍要能播放。
4. 保存定义与参数预设，重载后复用收藏与绑定。确认非法动作、能力、数值和脚本被拒绝。

## v0.2 历史记录

v0.2 已完成本地验收。启动入口为根目录 `RIFT.html`。Git 标签 `v0.1` 对应原始源码，`v0.2` 对应本版源码与离线文件。

| 文件 | 变更 |
| --- | --- |
| `ui/src/keyframes.js`、`tests/keyframes.test.cjs` | 移动预览与边界校验，按具体点连续移动，7 项新增单元测试 |
| `ui/src/tools.js`、`ui/index.html`、`ui/src/editor.css` | 双曲线框选与预览、输入片内范围、单步按钮、可修改快捷键 |
| `ui/src/editor.js` | 预览与应用、历史选区、复用曲线路径、工程菜单和帮助 |
| `tests/editor.e2e.cjs` | 浏览器断网回归，含实际 JSON 下载、重开 |
| `README.md`、`TOOL-API.md`、`PROGRESS.md` | 使用、接口与验收说明 |
| `.gitattributes`、`.gitignore`、`RIFT.html` | 标注构建产物，忽略个人工程和测试依赖，提供开箱可用的离线文件 |

## 实测结果

- Node.js 24.19.0 下运行 `node --test tests/model.test.cjs tests/keyframes.test.cjs`，15 项通过，原有断言全部保留。`node build.mjs` 成功。
- 用 Playwright 1.62.1 运行 `node tests/editor.e2e.cjs`，Chrome 159 和 Edge 159 断网各通过一次。验证了下方的双轴结果、单轴 120 帧、保存重开、连续移动、锁轨、越界、碰撞、撤销、重做、Esc 取消和重新绑定快捷键。
- 回归修正了设键触发移动、无效帧输入后误带未勾选轴、只点把手改变范围或增加选点等问题。已加入浏览器断言。
- Chrome 额外实测了分割、删除、单点拖动、插值、AI 提案确认与放弃、切换片段、播放推进、分屏临时画面和取消后恢复。导入图片后用 Ctrl+S 保存，重开仍保留图片和移动结果。离线入口实际下载了 1280 × 720 PNG。
- 检查了 1366 × 768、1050 × 680、1920 × 1080 和 390 × 844 布局。390 × 844 下实测移动和撤销。窄屏使用桌面浏览器模拟，未测实体触屏设备和 Safari。
- Chrome 以本地文件直接打开开发页 `ui/index.html` 时会限制 PNG 下载。已添加提示，使用构建出的 `RIFT.html` 可正常导出。

## v0.2 验收方法

1. 用浏览器打开构建生成的 `RIFT.html`，在「路灯下」打开右侧「工具」，按片内帧选择 27 到 60，含两端。勾选横移和缩放，连续提前两次。横移 30、60 应到 28、58，缩放 27、59 应到 25、57。其他点和所有值不变。导出 JSON，重新打开核对。
2. 只勾横移再移动，逐帧对比 120 个缩放采样。检查键盘绑定、连续步进、撤销和重做。
3. 拖动选区，检查预览时工程数据不变。按 Esc 取消，再拖动多帧并松手。一次撤销应还原全部点。越界、碰到同轴未选点、锁住运镜轨时检查整组原地保留。
4. 回归原来的曲线、剪辑与本地提案功能。分别打开开发入口和离线单文件，检查桌面和窄屏布局。

## 起点

- 原压缩包位于项目上级目录。原始项目已备份到 Git 标签 `v0.1`。
- 修改前运行 `node --test tests/model.test.cjs`，8 项通过。`node build.mjs` 构建成功。

### 第一阶段 · 专业关键帧与曲线 · 本地标签 v0.6.4-edit.1

逐段插值、贝塞尔自由手柄、联动与断开、过冲与回弹、多选同移、单段和整条复制、预设、锚点已接入预览和输出。旧工程保留原公式，裁剪与分割用精确细分。

新增用例先复现旧版切后横移 −0.179259 变为 −0.35，改后 920 个切点与重复裁剪逐帧误差低于 1e-7。架构规则曾将注释中的 window 误判为浏览器依赖，改写注释保留原断言。手柄、取消、撤销、刷新预设与保存重开已实测。检查面板截图 s1-curve.jpg，测试日志 s1-unit、s1-chrome、s1-edge 在 node_modules/verify。

node build.mjs 成功。83 项单元、Chrome 断网全套 36 项通过。末次画布把手按锚点计算后 Edge 相关 5 项通过。FFmpeg 核对 269 帧 1080p 无损 MOV 全部 RGB 与预览一致。自定义控制点受属性范围限制。整条粘贴限定同一属性，预设在浏览器本地。固定 30 fps。

下一步为第二阶段，定格、源时间映射、音频、60 fps 输入。

### 第二阶段 · 定格与时间控制 · 本地标签 v0.6.4-edit.2

恒定 60 fps 原生帧探测、时间戳取帧、局部倍速、倒放、慢动作、可拖动曲线、分离原声同步、一次建立独立定格并改时长，均已接入预览、存档与导出。

测试本地生成 180 个原生帧和已知立体声 PCM，常速对应 90 个工程帧。FFmpeg 解码 25 帧区间全部编号正确，按 53 个采样间隔核对两声道与独立源数据，相差不超过 1 个 16 位单位。另验 3 帧定格无损导出，源编号均为 21。最初测试向共享的只读 lock 对象写入锁，已让测试构造新锁快照，保留输入不变断言。s2-unit、s2-chrome、s2-edge、s2-map.jpg 留在本机。

构建成功，单元 87/87，Chrome 断网全套 37/37，Edge 音频、导入、视频与时间 5/5。手柄和时间面板截图已检查。30 fps 工程与输出。只接受恒定 30 或 60 fps，音调随变速变化，倒放远距离寻帧可能较慢。

下一步为第三阶段手动多边形、画笔、蒙版形状动画与主体提取，手动完成后验证本地交互分割。

### 第三阶段 · 主体提取与蒙版 · 本地标签 v0.6.4-edit.3

钢笔、画笔、擦除、边缘扩缩和羽化、形状帧、提取透明主体或分离主体背景、跨层复用与本机交互图割均接入存档和输出。

手动编辑首轮发现修改后续形状帧污染首帧，分离了可写轮廓和保存的帧快照。单测用内置图时补齐测试素材表，校验复制独立性改为和复制前实值对照。仓库无预训练权重，接入当前帧拟合的颜色混合模型和图割。早期排除同色背景会同时去除人物前臂，现只在相连区域传播负样本。浏览器实测方块人和杯子选区 IoU 分别为 0.9915 和 0.9894。测试页叠加手工擦除后保存重开并无损导出。截图 s3-pen、s3-cup，日志 s3-manual2、s3-unit、s3-chrome、s3-edge。

构建成功，90 项单元、Chrome 断网全套 39 项、Edge 相关 4 项全过。手动与本机点选的无损 RGB 均与预览一致。训练样本来自当前帧，分割分辨率长边至多 512。使用原创方块人和杯子测试图，未验证实际 Minecraft 游戏录像、发丝与复杂遮挡。手工修正笔触在形状帧间保持，等点数轮廓插值。

下一步为第四阶段图层自由排序、遮罩、黑框、可动画特效栈、调整层与混合。

### 第四阶段 · 合成与特效 · 本地标签 v0.6.4-edit.4

画面、文字、主轨自由排序。新增透明度与亮度轨道遮罩、四边动画黑框、调整层、描边、内外发光、基础调色、混合模式、可复制排序的特效栈和参数动画，接入导出。

检查截图 s4-subject 与 s4-inspector。验证了调整层黑框收拢、主体在上层突破、描边内外光排序与复制、文字移到主轨后遮挡、亮度和透明度轨道遮罩。修复未重排时可删除仍作为遮罩引用的空轨。日志 s4-chrome、s4-guards、s4-edge。

93 项单元，Chrome 全套 41 项通过。补强空轨遮罩引用与偏移边界后 Edge 相关 7 项通过。FFmpeg 逐字节核对黑框突破、层级与遮罩样例。遮罩读取来源应用特效后的透明度或亮度，不递归读取来源自身轨道遮罩。高分辨率叠加描边和模糊会增加渲染耗时。

下一步为第五阶段，镜头轨迹采样、残影、震动和畸变。
