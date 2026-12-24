# RIFT 0.6 工具接口

自定义工具的制作、示例验收、离线检查命令与变更规则见 [工具开发规范](./TOOL-DEVELOPMENT.md)。

## 音乐卡点 · edit.31

`rift-ui/0.6-edit` 工程可选 `doc.rhythm`。以下两拍从工程第 90 帧同时开始。

```json
{
  "v": 1,
  "hits": [
    {"kind":"shake","at":90,"frequency":17,"points":[[0,85,{"mode":"out"}],[4,47,{"mode":"smooth"}],[11,0]]},
    {"kind":"black","at":90,"points":[[0,0,{"mode":"smooth"}],[5,100,{"mode":"smooth"}],[13,0]]}
  ]
}
```

- `v` 固定为 1。`hits` 含 1–5000 拍，按起始帧非降序保存。删除最后一拍即省略 `rhythm`。旧工程未使用此功能时沿用原格式。添加拍点或设置卡点轨状态时升级工程版本。未知字段、未知版本、顺序或范围错误会拒绝打开。
- `at` 为 30 fps 整数工程帧，范围 `[0, span(doc))`。`kind` 仅允许 `shake` 和 `black`，同类同帧唯一。仅振动要求 `frequency`，范围 0.1–30 Hz。拍点独立于剪辑和标记。修剪导致起始帧越界时会阻止提交。删除主画面会同步移除片尾外的拍点，卡点轨锁定时会拒绝这种删除。
- `points` 使用 `Curves` 格式 `[相对帧, 强度百分比, 可选元数据]`，至少两点。第一帧为 0，严格递增的整数，末帧不超过 300。强度 0–100，缺省线性插值。末帧仍采样，区间为 `[at, at + 末帧 + 1)`，工程外不渲染。界面时长显示首尾之间的帧距。新建时尽量等比缩短到片尾，首点为零且无法容纳所有关键帧时拒绝添加。
- `Rhythm.edit(doc,total,old,hit)` 校验后返回新工程，新增时 `old=null`，删除时 `hit=null`。修改时 `old` 必须是现有拍点引用。可选布尔值 `doc.lock.rhythm` 禁止修改，`doc.hide.rhythm` 同时禁止编辑和渲染。两者不改变拍点数据。
- `Rhythm.sample(doc,frame)` 返回 `{black,shake,time,frequency}` 或无效果时的 `undefined`。`time` 为最强振动的局部帧，等强时取较新拍点。黑色独立取最大覆盖百分比，在振动之后合成。预览速度、键位、本机预设均不写入工程。

## 锚点轨迹与编辑器内部接口 · edit.30

### 空间摆放与镜头

- 可选 `anchor25` v3 为 `{v:3,asset,mode,base,wall,air,cover}`。base 可为空或为同素材的 v1/v2 完整绑定。mode 取 plane 或 pin，分别选择 wall 或 air，当前项必须存在。两种几何共存时必须同尺寸、同帧率、同源帧区间。cover 为按原片帧号递增的 `{frame,polygon}` 数组，每帧最多一个 3–100 点多边形，两种模式共用，在图层特效后遮住对应区域。它独立于 v1 主体蒙版。
- `wall={frame,ruler,ratio,aspect,center,height,angle,blur?,fix?}` 依赖 base 中的 plane 轨迹。ruler 为指定帧上同面矩形依左上、右上、右下、左下排序的原片像素坐标，ratio 为实际宽高比。标尺高为一单位。angle 用顺时针角度，aspect 为字面宽高比。超出采样区域会标记 extrapolated。
- `air={camera,center,height,aspect,angle,depth,facing,blur?,card?,fix?,lensFix?}`。center 是旋转中心在参考帧上的像素坐标，height 是未旋转的参考像素高度。depth 为参考相机坐标系中的相对深度 Z，范围 0.05–50。仅转动时固定为 1。无 card 的旧工程保持原有显示，只有原来存有 facing=true 的图层能沿用随镜头转向。新建和复用时默认固定朝向。
- `card={v:1,pitch,yaw,wide,pivot:[u,v],lock}` 要求 facing=false。固定方向为 `Ry(yaw) Rx(pitch) Rz(angle)`，三角度均以度计，保存范围 ±360°。wide 是宽度相对原始比例的倍率，范围 0.0001–10000。lock 为布尔值，控制后续宽高编辑是否联动。pivot 为归一化字面坐标，左上为 [0,0]，右下为 [1,1]，分量允许 −100 至 100。面板中旋转中心用百分比输入，缩放 100% 对应图层在 Z=1 时的原始尺寸。
- 参考帧焦距为 f0，主点为 C。旋转中心 O 的前两维为 `(center-C) * depth/f0`，第三维为 depth。字高 `h=height*depth/f0`，宽为 `h*最新图层宽高比*wide`。世界点为 O 加沿旋转矩阵前两列方向的局部偏移。三轴移动保持世界尺寸。沿视线调距会同时调整尺寸，保留参考帧投影。移动旋转中心先换算 O，原字面不动。建议朝向仅点击时计算一次。
- `Anchor25.spatial.card` 提供 fixed、position、place、axes、geometry、pivot、suggest、sample 等纯计算。刚性字面使用带符号的投影，允许背面镜像。穿过相机时按近裁面裁切，clipped=true 时 corners 是可见多边形，matrix 仍映射原 UV 且末项不保证为 1。恰好侧对相机或完全在后方时该帧无投影，仍可保存。曝光不跨裁切或翻面帧。
- 可选 `blur` 分模式保存，限 0–200 的有限数值，百分比。缺省或 0 均关闭。新建标定或新解算的界面初值为 65。旧工程打开、切换、调整其他项不自动启用。含此字段的工程请用本轮或更新版打开。交换轨迹与相机 JSON 不带模糊。
- `Anchor25.spatial.distortion(b)` 按整段检查固定字面的对边比例，悬空兼查角度与宽高比，返回最需复核的原片帧和风险，无可见帧时为空。`fitWall(b)` 对可投影的贴墙返回全段统一缩小系数，目标为对边比不超过 1.5，仅由用户点选并应用草稿后写入高度。两个辅助函数均不改变播放姿态。
- `AnchorExposure.plan(b,pose,aspect)` 用当前和相邻原片帧的投影估计曝光。`field(plan,nativeToPixel)` 将其变换到实际画布像素，第二个参数为行优先 3×3 仿射矩阵。`filter(imageData,left,top,field)` 在透明层上对预乘颜色做对称积分，后续图层效果和前景仍由原合成器处理。草稿、主预览与导出共用。
- `PrecisionBridge.anchor` 使用 `{engine:'camera',source,reference,alpha,fov,rotationOnly}` 调用本机解算。最多 600 源帧、4096×2160 像素。fov 为 null 时估计可变焦距，给出 12–155 度水平视场角时为固定焦距。仅转动须提供角度。桥接结果为 `{tracks,report}`，其中 tracks 为 `{version:'rift.camera/1',source,reference,model,lens,frames,samples}`。model 可为 perspective 或 rotation，lens 可为 auto 或 fixed。每帧保存 `{frame,r,t,f,points,error,confidence}`。以参考相机为世界坐标系，x 向右、y 向下、z 向前，r 是行优先 3×3 旋转，先旋转后加 t。投影使用像素焦距 f 和画面中心主点。error 是内点重投影残差中位数，samples 为参考帧可取样的 [x,y,z]，仅转动时为空。相机 JSON 不含原片标识，导入须由使用者确认确为同一镜头。
- `Anchor25.sample(binding,n,aspect)` 接受最新图层宽高比。v3 用 `Anchor25.spatial` 构建草稿。保存检查相机、范围和各参数，固定字面的逐帧可见性不影响保存。轨迹导出只在全段可表示为 v1 四角时可用。遇到背面、裁切、退化或不可见帧，`Anchor25.exported` 返回 null，界面提示保存完整工程。独立相机文件保留解算结果。完整双模式、遮挡与额外参数保存在工程。旧版 place/setKey 仍限 v1/v2。

### 手动修正

- `wall.fix` 和 `air.fix` 分别保存本层贴墙与悬空的修正。可选的 `air.lensFix` 只用于含固定 card 的悬空图层。三者均为 `{v:1,keys:[...]}`。无修正时字段缺省，拒收空数组、重复或乱序键、未知版本和多余字段。
- 单层键为 `{frame,radius,dx,dy,scale,roll}`，镜头键另含 `pitch,yaw`。frame 是在 `[source.start,source.end)` 内严格递增的整数源帧，radius 为 0 至两倍源帧率的整数，表示每侧受影响的源帧数。其余值为有限数。dx、dy 以原片像素计，绝对值上限分别为四倍画宽和画高。scale 为 1–10000 的百分比，中性值 100。roll、pitch、yaw 用度，范围 ±360°，正 roll 在原图中顺时针。
- `Anchor25.spatial.correction` 提供 valid、put、replace、at、camera、apply 等纯计算。put 按帧插入、替换或传 null 删除，删完返回 undefined。replace 在没有键时移除对应字段。at 精确命中时取键，0 半径仅覆盖当帧，未命中时忽略这些单帧键。非零半径按距最近左右键的距离 d 计算，跨度 L 取半径加一与两键间距的较小值。权重为 `1 - 3(d/L)^2 + 2(d/L)^3`，到达跨度后为零。左右相对中性值的偏差加权相加。贴墙在 `base.tracks.breaks` 处断开。变速、倒放和重复帧由 TimeMap 映射到同一源帧。
- 镜头修正先令 `Q = Ry(yaw) Rx(pitch)`，临时使用 `QR, Qt` 投影，保持世界坐标下的相机中心。再绕原片主点等比缩放、旋转和平移。单层修正最后绕投影后的旋转中心做等比缩放和旋转，再平移。整段移位反算时抵消已有修正。移动方向用相邻投影估计，动态模糊的两次取样使用同一组当前修正，单帧调整不污染邻帧。
- 编辑窗口独立取帧，使用主合成器。按选中的作用范围对比前后。同机位要求同素材、同相机内容，在当前主片段中时间重叠且均为固定悬空，镜头修正值须一致。提交时复查选区、时间、锁和绑定，一次写入所有相关图层，原相机和各层空间参数保持原值。复用跟踪继承镜头修正，清除单层修正。可表示为四角的导出轨迹含修正后的采样，原始相机 JSON 不含修正。完整修正随工程保存。

### 原有轨迹与本机跟踪

[`rift.anchor/1`](./docs/ANCHOR-V1.md) 交换原片整数帧、钉点或四角贴面、质量标记和手动覆盖。两种引擎共用 [Schema](./research/anchor/track.schema.json)。沿用 RIFT06 容器与自定义工具动作白名单。

- 仅主编辑器调用 `PrecisionBridge.anchor(asset,config,notify,signal)`。消息 `beginAnchor` 复用 begin 的原片传输、缓存和取消，宿主固定启动 `research/anchor/editor.py`。config 为 `{engine,source,reference,region,alpha,spot?}`。region 是原片四角。alpha 逐帧给出 `[frame,code]`，用 v3 软透明度，空串表示无前景。可选 spot 是悬空字中心的原片像素坐标，后端在附近选择参照，前端保留用户指定的落点。上限 36000 原片帧、4096×2160 像素、原片 1 GiB、前景编码 38 MiB、宿主配置 40 Mi 字符。
- 进程返回 `{anchor:{pin,plane,support,breaks},report}`。进度事件不写工程。收到 exit 后桥接层返回 `{tracks,report}`，主编辑器核对片段、原片、参考帧、区间、引擎、前景及锁。取消、迟到、重复、缺帧或失效的目标不写入。
- 指定 `spot` 时，自动选出的搜索矩形用于取点，返回的 plane 参考框取中心一半的宽高。pin 保持同一参考中心，点选位置由 layout 的偏移还原。省略 `spot` 时，完整的 region 同时用于取点和定位。重新跟踪成功会同时替换两条轨迹和摆放，原数据可撤销。
- 文字或非调整叠画可保存 `anchor25:{v:2,asset,mode,tracks,layout,refined}`，排除环绕排版。tracks.pin 和 tracks.plane 各为一份同源标准轨迹。可选 support 逐帧给出 `[有效点数,最弱分区保留百分比]`，低速时另附同批点相对上一帧的位移中位数 dx 和 dy。可选 breaks 是严格递增的原片帧号，表示从该帧开始与前帧不连续。refined 表示按已精修或外部给定的几何取样。旧工程 `{v:1,asset,mode,tracks}` 保留原预览滤波。
- layout.plane 为相对跟踪平面的四个 UV，允许超出单位方形，任一帧翻折或跨过投影极点均拒收。layout.pin 为 `{x,y,scale,rotation,level,fixed}`，依次是相对位移、百分比、角度、保持水平和锁定大小。两模式独立保存整段摆放与各自轨迹的 manual。
- `Anchor25.validTrack(track,asset)` 和 `valid(binding,asset)` 检查字段、坐标、矩阵、源区间和引用。`sample(binding,n)` 按原片整数帧解析并返回 reason、hold 和手调命中时的 edited。`place(binding,n,target,options)` 计算整段摆放，`setKey(binding,n,key)` 写入或用 null 移除单帧覆盖。返回新绑定，提交前需再校验。局部修偏以运动中的自动值为基准，在相邻帧过渡，遇 breaks 截止。
- `exported(binding)` 按当前模式输出单条 V1，带摆放和稀疏手动帧，钉点缩放与角度相对参考帧归一。另一模式、样式、辅助点、断点和编辑器渐变策略仅在工程中保留。导入器检查原片参数，尺寸和帧率相同的不同视频仍需用户确认来源。

## 编辑器内部的精细主体接口

仅由编辑器调用。自定义工具仍沿用原有动作白名单，不能读取本机路径、选择模型或调用工作进程。本次没有增加自定义工具能力。

- `Precision.range(clip,asset,origin,seconds,track)` 返回 `{w,h,fps,nativeFrames,first,last,origin}`，帧号为从 0 开始的绝对源帧，first 和 last 都包括在内。秒数 0 表示整个片段。手动隐藏和人工帧限定续算区间。再附加 `box:[x0,y0,x1,y1]`、`point:[x,y]` 或 `alpha` 中的一项，坐标用源像素，矩形右端和下端不包含在内。原始视频只读。
- `PrecisionBridge.analyze(asset,config,old,notify,signal)` 异步返回 `{track,report,inclusive?,edgeB?}`。begin 带任务 id、文件引用或分块字节，同一 Blob 用 cache 编号复用，关闭时 release。more 请求下一块，running、event、exit 为反馈，error 或 cancel 终止本次任务。event 为单条 JSON，含进度、preview、sample 与 detail 或 report。首帧预览不能代替完整结果。旧引擎可提供 inclusive 备选。失败、取消、缺帧和晚到消息不提交。
- 本机新建视频主体时，编辑器默认随 box 或 point 发送 `edgeMode` 为 `B`。选择「原有分层精修」时省略该字段，保留原接口行为。`A` 或 `B` 只计算对应的单层后处理。`AB` 的 sample 和 detail 代表 A，每帧额外的 edgeB 是 B 的 detail。两者共享源帧号、状态、分数与初始透明度。桥接层检查两版初始图一致后返回两个独立的 v3 草稿。确认时只写入选中的一个，工程格式不变。静图、单帧、补画传播和旧蒙版重算均不提供这个选项。
- 从 edit.32 开始，三个模式的 `layers[0].base` 都使用跟踪融合、遮挡处理和持物复核后的单层轮廓。自动边缘处理保留初始透明度 ≥128 的像素集合。报告中的 `heldFrames` 统计有独立持物复核结果的源帧数，可能包含原本已经选中的像素。无可用复核结果时为 0。
- `Precision.draft(config,old)` 接收 `add(row,alternate?,detail?)`，完成后 `finish(withItems=false)` 校验覆盖范围和指定帧。新旧自动预测大幅冲突时保护原来稳定的结果，人工指定优先。确认后 `Precision.layer(doc,ref,track,origin,layout,replace=false)` 返回新 doc 和 item 或 error。默认新建跟随原片的静音层，replace 只用于已有 v3。
- 静图另带 `still:true`，fps 为 30，nativeFrames 为 1，起止和提示帧均为 0。定格使用原视频的实际源帧。原片局部操作由 `PrecisionBridge.revise(asset,config,notify,signal)` 发给同一进程入口。替换提示字段为 `edit:{mode,mask,value,source,subject}`，四份透明度依次是涂抹范围、笔触目标值、当前图层与合成。mode 可选 recompute、infer、propagate。返回 `patch:[n,mask,value]`。整段精修用 `polish:[[n,base,...],...]`，每批不超过 512 帧，首尾重叠供相邻帧对齐，返回 `polished:[n,detail]`。两者都须收到计数一致的 report 才可应用。
- v3 可含 `refine:{v:1,enabled,strength,visible,frames,palette?}`。强度 0～100，visible 对应主体与最多 8 个附属物，palette 最多 16 个 RGB 三元组。每帧 `{n,state,score,layers,tint?,mute?}` 与 samples 一一对应，前三项保留识别时的源帧、状态和分数。可选 `mute:true` 只允许用于已隐藏的输出帧，保留隐藏前的图层和手工修改。
- 每层 `{base,auto?,mask?,value?,guard?,excluded?,originalRGB?}` 依次为分层后的初始透明度、自动精修、人工或传播范围、覆盖透明度、已确认区、原始排除备份和原色保护范围。只允许主体层带 excluded，供「恢复原始」局部找回。tint 为三个 RGB 修正通道，透明表示零变化，有值则减去 128 得到有符号变化量。「颜色保护」和「恢复原始」会在可见图层的 originalRGB 区域保留原色。「擦除修正」同时清除当地的原色保护。全都复用 v3 编码和 CRC 附件。先按强度混合，再覆盖手工修改，最后对可见图层取最大值。播放与导出读取已提交样本和稀疏颜色修正。补框时按共同源帧上的物件轮廓匹配旧层，不确定的新物件另建一层，超出容量则保留旧稿。
- `VideoMatte` 的 `{v:3,w,h,samples:[[n,state,score,code],…]}` 按原生帧升序，最多 36000 帧。state 为 anchor、auto、review、lost、found 或 hidden。score 在 0～100，表示模型间一致程度，不等于真实精度。lost、hidden 的 code 为空。其他项为稀疏透明度的标准 Base64。静态区域为 `{w,h,alpha:code}`。用 `alphaInto(region,zeroedBuffer,stride,channel)` 写入已清零缓冲区。原片尺寸和数据量须通过 v3 校验。
- 二进制流重复写入无符号 LEB128 的起点差和 `2*长度+类型`。差值相对上一段结束位置，以行优先像素计。类型 0 为实心 255，类型 1 后接逐像素 1～254。跳过的像素透明。RIFT06 由魔数和换行、4 字节小端头长度、UTF-8 JSON、按 `alphaV1` 中的 `[字节数,CRC32]` 顺序拼接的二进制附件及原媒体构成。头内用索引去重。工程透明度附件合计最多 96 MiB。普通工程仍使用 RIFT05。

## 0.6.4 工具隔离与版本兼容

| 对象 | 当前格式 | 兼容约定 |
| --- | --- | --- |
| 工具与组合 | `rift-tool/1`、`rift-group/1` | 每份文件最多 64 KiB，拒绝未知动作、能力、版本及额外字段 |
| 参数预设 | `rift-preset/2` | 仍读 `rift-preset/1`。旧版没有动作记录，只能核对工具 ID、字段和参数范围 |
| 宿主 | `rift-host/1` | 编辑器用 `ToolRuntime.create({singlePreview:true})`。任意一次新预览请求，包括失败的请求，都会使上一次草稿失效。默认 `create()` 可并行保留独立草稿 |
| 工程 | `rift-ui/0.5.10` | 兼容 0.1、0.3.1、0.5、0.5.8、0.5.9。只应用关键帧工具无需升级工程版本。未知版本打开失败时保留现有工程 |

- 工具文件只描述数据。曲线计算器收到目标 ID、片长、运镜名称、所需曲线的副本及选区等参数。背景计算器只用片段 ID 和时长、标记、蒙版 ID、已有闪色的副本。宿主保留实际工程、素材及历史。
- stage 和 commit 各自计算。宿主检查目标、显隐和锁，核对返回的属性、关键帧范围和未选点。背景只允许更新目标标记上的闪色。成功预览与工程分离。修改预览对象不会改变最终提交内容。提交时再次检查源、选区及冲突，失败返回 `{error}`，需要重新预览。
- `ToolCatalog.create().restore(raw)` 接收本机工具箱 JSON 字符串或 null。每个工具、预设、收藏与禁用项独立检查，返回跳过的条数。浏览器存储不可写时，本次打开仍可使用和手动导出工具。
- 同一工具可在组合中重复使用，每一步有独立的默认值。用预设再次嵌套时保留每一步的设置。

## 0.6.3 组合与复用

[柔和卡点](./examples/smooth-sync.rift-tool.json) 是可直接导入的 `rift-group/1`。同样使用 .rift-tool.json。顶层字段严格为 schema、id、name、selection、capabilities、steps。steps 依次嵌入完整的单工具或组合定义，不从浏览器工具箱按名称查找。保存时将选用的预设值写进副本的默认值，后续修改、禁用或移除原工具不影响副本。

- 每层 2 到 8 个直接步骤，最多 3 层组合、合计 8 个单工具、24 个参数，文件上限仍为 64 KiB。祖先的 ID 不能再次出现在自己的分支上。不同位置可重复使用同一个工具。每层能力必须与其所有子步骤的写入能力并集完全一致。
- keys 组合从同一片段的指定关键帧开始。所有涉及的曲线都参与，按轴记录选中点的准确帧号，每次移动只更新对应轴。playhead 组合以插入开始，后续调整只能使用先前插入的轴和点，锚点固定。嵌套按书写顺序展开。背景闪色每个标记只有一个结果且依赖蒙版，不混入关键帧组合。
- 组合参数直接来自单工具。按展开顺序从 1 编号，每项 ID 为 `s序号-原参数ID`。例如示例默认值为 `{"s1-strength":50,"s2-strength":50,"s3-offset":-2}`。每次复用的参数与开关各自独立，控件的 stepIndex 从 0 起。只有内嵌单工具声明 parameters。
- 在 Node 可用 `require('./ui/src/tool-group.js').create(id,name,steps)` 生成副本，继续用 RiftTools.check、controls、defaults、checkPreset、ToolRuntime 的 stage、commit、discard。成功草稿的 steps 数组保存每一步执行后的累计 clip 和 selection。中间画面只能查看，任一步失败不返回可提交的部分结果。全部效果相互抵消时 changed 为假。
- 最终只写入普通关键帧。工程无需保留工具 ID、预设或组合定义。

## 0.6.2 共用能力与参数

`ui/src/tool-spec.js` 在浏览器中为 ToolSpec，在 Node 中直接 require。axes 给出每项能力的名称、单位、上下限和曲线中心。actions 列出允许的动作、必选字段和成组出现的可选参数。数字步长以参数下限为起点。属性范围来自工程，具体工具可进一步收窄范围。调整幅度后还要检查输出是否仍在属性范围内。片长、锁和冲突由执行时另行检查。

- `RiftTools.check(t)` 校验定义。`RiftTools.controls(t)` 对已校验定义按声明顺序返回新对象，附带 slot、unit 和可选的 when（决定该控件显隐的开关 ID）。这些描述用于显示，不是工具文件的新字段。
- `RiftTools.defaults(t)` 返回参数 ID 到默认值的映射。`RiftTools.checkValues(t,values)` 校验全部参数。`RiftTools.checkPreset(t,preset)` 还检查预设版本、名称、目标工具 ID 和字段，成功返回原预设，失败抛出错误。
- 导入、另存和重开都验证预设。无效输入不能应用，工具面板上的可用偏移还会随当前片长收窄。0.6.2 沿用 rift-tool/1 和 rift-preset/1。0.6.4 起另存预设使用 rift-preset/2。

## 0.6.0 稳定宿主契约

`rift-host/1` 是编辑器内部的工具事务接口。工程版本、工具定义版本、预设版本分别独立。定义校验继续用 RiftTools.check 和 checkValues，纯计算仍可用 preview。用户操作需要走 ToolRuntime.create() 创建的会话。调用方传入已校验的工程、只读选区、片内锚点、定义和参数。不要把素材、HTML、浏览器对象或历史传入工具。

```js
const runtime=require('./ui/src/tool-runtime.js').create();
const tools=require('./ui/src/tool-engine.js');
const doc=require('./ui/src/model.js').seed();
const def=require('./examples/gentle.rift-tool.json');
const range={clipId:4,start:27,end:61,axes:['x']};
const draft=runtime.stage(doc,range,45,def,tools.defaults(def));
if(draft.error)throw Error(draft.error);
const result=runtime.commit(doc,range,draft);
if(result.error)throw Error(result.error);
console.log(result.doc.clips[3].keys.x[1]); // [30, -27.5]
```

- stage 成功返回预览数据，changed 为真时才可提交。曲线结果提供 clip 和 selection，背景效果提供 doc、effect、start。返回对象及其共享字段一律按只读处理。
- commit 要求同一个会话、同一工程与同一选区，消费一次草稿。宿主复核状态，按已校验的定义和参数重新计算，返回带 doc 的结果。调用方只在成功后登记一次历史并替换工程。
- discard(draft) 取消，不写工程。失效、冲突、取消、重复使用或无改动都不会生成可应用的新工程。可恢复错误返回 {error}。规则由 tests/tool-runtime.test.cjs 和离线面板测试覆盖。

## 工程与历史接口

0.5.0 保持原有工具与宿主调用方式。界面模块的拆分不改变工具权限。历史由 history.js 统一管理，草稿不进入历史。

0.4 保留 `rift-tool/1` 与原有工程格式。导出整条时间轴由用户在编辑器中发起，工具没有下载或写文件的能力。工具预览和 AI 提案需先处理，确认写入的关键帧由预览与导出共用的 `drawFrame` 读取。运镜按其自身的片内帧取样，文字按工程帧查找，独立移动与绑定关系继续生效。

### 0.5.1 素材

导入视频或音乐后工程为 `rift-ui/0.5`。素材库前 8 个索引为内置图。含音视频时以 `.rift` 保存，依次为 7 字节 ASCII `RIFT05\n`、4 字节小端清单长度、UTF-8 JSON 和按素材顺序拼接的音视频原始字节。清单的 `assets` 对图片保留 name/src，对音视频记录 name/kind/type/frames/bytes。打开时复核类型、帧数、字节边界与可解码性。纯图片继续使用 `.rift.json`。解码缓冲、文件对象和地址不向声明式工具开放。

### 0.5.2 视频帧

主画面 `sourceIn` 是素材起始帧，工程帧通过 locate 得到片内 local 后，解码 `sourceIn + local`。以素材首个显示时间为零点。分割时右段 sourceIn 增加切点的片内偏移，播放头与工程时长不因分割改变。practice 为 false 时停用示例音乐。

### 0.5.3 区间编辑

`EditModel.trim(doc, {lane,id}, left, right, pool)` 的 left 和 right 是相对原始两端的整数偏移，正值向右。主画面 lane 为 v。叠画在 doc.parts，lane 为 ov，含 asset、可选 sourceIn 和原有绑定位置。独立部分按原轨时间放置，主画面编辑自动合拢。返回 {doc,item} 或 {error}，不写输入工程。`EditModel.add` 与 `splitPart` 采用相同约定。

### 0.5.4 声音与标记

音乐片段在 doc.parts，lane 为 a1 或 a2。gain 为片段音量百分比 0 到 200，主视频和音乐默认 100，叠画默认 0。master 为总音量 0 到 100。Mixer.plan 和 Mixer.samples 以 48 kHz 取样，每帧 1600 个采样点，保留单声道或立体声。手动节拍 doc.tempo 含 bpm 与起点 start。0.5 工程中新增标记的 uid 随绑定、移动保留，旧工程仍可使用数字标记。

### 0.5.5 画中画与背景工具

叠画的 box 含 x、y、size 和 opacity 四个百分比。x 和 y 表示剩余可移动空间中的位置。尺寸 5 至 100，其他参数 0 至 100。图层顺序从下到上为背景、主画面主体、叠画、标题。灰度图白色保留，黑色替换，灰色按亮度乘自身透明度。

[背景闪色定义示例](./examples/flash.rift-tool.json) 使用 `selection: "subject"`、单一能力 `write.background`、`action.type: "background"`，参数映射 duration 为 1 到 300 的整数帧，color 为六位十六进制颜色。引用只来自当前工程。蒙版表 masks 存储 {id,asset}，应用结果 flashes 为 {clipId,markId,maskId,d,color}。markId 对应标记 uid，不依赖数组顺序。每个标记最多一组，修改后复用已计算的蒙版。使用当前片段和有效标记尝试如下调用。

```js
const tools=require('./ui/src/tool-engine.js');
const layers=require('./ui/src/layers.js');
const {seed}=require('./ui/src/model.js');
const doc=layers.register(seed(),8).doc; // 8 指向项目导入的第一张灰度图
const tool=require('./examples/flash.rift-tool.json');
const refs={clipId:4,markId:doc.marks[3].uid,maskId:1};
const draft=tools.preview(doc,refs,0,tool,tools.defaults(tool));
console.log(draft.start,draft.effect.d); // 285 4
```

### 0.5.6 输出范围

导出范围由宿主 UI 选择。Movie.encode 使用工程绝对帧区间 `[start,end)`，默认完整工程。输出从时间戳 0 开始，视频、混音、叠画和背景共同使用相同工程起点。自定义范围界面填写结束帧时自动加一，示例 253 到 299 共 47 帧。导出使用独立读取器、提交后快照和按块暂存，只有完成封装的文件才会触发下载。工具没有导出能力。

### 0.5.7 轨道与原声

- `Tracks.place(doc, ref, start, bind, lane)` 的第五个参数可省略，默认保留原轨。只有 `a1`、`a2` 可互换，源轨与目标轨的锁均生效。已选音乐片段 `p` 可通过 `Tracks.place(doc, p, p.start, p.bind, 'a2')` 原地转到音乐 2。
- `Tracks.visible(start, d, total)` 返回画面范围内的起点、时长和要跳过的源帧数。例如 `Tracks.visible(-10, 90, 50)` 返回 `{start:0, d:50, skip:10}`。画面外的配乐保留在工程中，至少有 3 帧需要在范围内。
- `Tracks.mirrors(clip, part)` 检查音乐片段与主画面是否绑定、来源相同、起点对齐、源入点和时长相同。满足这些条件时随主画面剪切。以上接口供宿主调用，不增加声明式工具权限。

### 0.5.8 整段构图与输出画质

- 写入构图时工程使用 `rift-ui/0.5.8`，旧版工程继续读取。主画面 `pose` 与标题 `titlePose` 的 x、y 为相对画布中心的像素，scale 为 1 到 500 的百分数。标题可含六位 color。叠画沿用 box。三者都支持 rot（−180° 至 180°）、flipX、flipY、opacity。参数范围和反变换以 geometry.js 为准。构图与运镜分别保存。
- Movie.encode 接受 quality。high 为默认，standard 为标准，lossless 仅对应 mov。无损指合成后 RGB 像素，声音以 48 kHz、16 位 PCM 保存。1:1 和选框只供宿主显示，不开放文件写入权限。

### 0.5.9 蒙版实例与联系

- 写入蒙版时使用 `rift-ui/0.5.9`。画面、叠画和背景闪色可有自己的 mask。kind 为 ellipse、rect 或 image。image 引用蒙版表的 maskId。x、y 是相对基准中心的百分比，w、h 为宽高百分比，rot 为角度，feather 为工程像素，invert 为布尔值。合法边界由 MaskModel.limits 给出。
- follow 为 clip 时使用所在画面的最终矩形，screen 使用固定画布，运镜 ID 使用整段构图加一次指定运镜。按所属片段局部帧加可选 offset 取样，超出时固定在首尾，分割保留右段偏移。移动和删除由模型维护引用。已应用的背景闪色在更新颜色与时长时保留该实例。时间轴连线和选框不写工程。

### 0.5.10 多轨

- 工程版本 `rift-ui/0.5.10`。首次手动管理轨道时保存 lanes。video 数组的 ID 为 ov、ov2 至 ov12，text 为 t、t2 至 t8，均按从下到上的顺序合成。audio 是 a1 至 a16 的子集，按界面从上到下排列。names 只存自定义名称。画面、音乐可以全部移除，保留主画面 v、运镜 fx 与文字 t。轨道顺序和 ID 独立，hide、lock 按 ID 保存。
- `Tracks.manage(doc,layout,action,id,name)` 返回 {doc,id} 或 {error}。add 的 id 用 video、audio 或 text。up、down、rename、remove 使用已有 ID。Tracks.place 可在同类附加轨道间移动。EditModel.duplicate 复制到一条新轨道。标题可单独分割。主画面副本绑定原片，保留构图，默认静音。
- 旧画中画保留 box，新增全画面轨可用 pose。解码结果按轨道 ID 分配独立 slot。音视频的源入点、混音与时间范围沿用原规则。不为声明式工具增加管理轨道或导出权限。

## 工具定义

`.rift-tool.json` 是 UTF-8 JSON。每个文件最多 64 KiB。单工具只声明一个动作，多步使用上面的组合格式。宿主根据参数顺序生成滑杆、数值框和开关。下面是一个可直接导入的例子。

```json
{
  "schema": "rift-tool/1",
  "id": "small-pan",
  "name": "小幅摇摆",
  "selection": "keys",
  "capabilities": ["write.x"],
  "parameters": [
    {"id":"power","type":"number","label":"幅度","min":0,"max":80,"step":5,"default":50}
  ],
  "action": {"type":"scale","axis":"x","amount":"power"}
}
```

[完整的可调中心示例](./examples/gentle.rift-tool.json) 和 [应被拒绝的能力不匹配示例](./examples/invalid.rift-tool.json) 都可通过工具栏导入。修改现有定义制作新工具时，请使用新 ID，避免覆盖原工具。

| 字段 | 约束 |
| --- | --- |
| `schema` | 固定为 `rift-tool/1` |
| `id` 和参数 ID | 以小写英文字母开头，后接英文字母、数字、下划线或连字符，共 1 至 48 个字符。工具 ID 在工具箱内唯一，参数 ID 在单个工具内唯一 |
| `name`、参数的 `label` | 非空文本，最多 32 个字符，拒绝尖括号和控制字符 |
| `selection` | `keys` 使用片内关键帧选区，`playhead` 使用当前片段内的播放头，`subject` 使用主画面、标记和蒙版引用 |
| `parameters` | 每项含 `id,label,type,default`。布尔开关使用 `boolean`。背景颜色使用 `color` 和 `#RRGGBB`。数值使用 `number` 并提供整数 `min,max,step`。步长为正，上限、默认值和输入值均须从下限按步长到达。每项必须且只能被动作引用一次 |
| `capabilities` | 声明下表所需的全部写入能力，禁止增加额外能力 |

## 能力和单位

| 能力 | 允许的操作 | 结果范围 |
| --- | --- | --- |
| `write.x` | 移动、调整幅度或插入横移点 | −400 至 400 项目像素，默认中心 0 |
| `write.background` | 主画面标记处合成背景 | 1 到 300 帧，且不得越过切点 |
| `write.scale` | 移动、调整幅度或插入缩放点 | 65% 至 170%，默认中心 100% |

| 动作 | 选区 | `action` 的其他字段与计算方法 |
| --- | --- | --- |
| `move` | `keys` | `axes` 为允许的轴数组。只移动勾选轴上命中的点。`offset` 引用整数帧参数，允许 −18000 至 18000，负数提前。能取正负 1 且步长为 1 时额外提供快捷按钮 |
| `scale` | `keys` | `axis` 取 `x` 或 `scale`，`amount` 引用幅度百分比参数。可同时提供 `useCenter` 开关和 `center` 数值参数。开启后按指定中心 b 计算 b + (原值 − b) × 幅度 / 100，中心范围同对应轴 |
| `insert` | `playhead` | `axis` 和 `amount` 同上，可含布尔参数引用 `reverse`。`points` 是 1 至 128 个递增的 [相对整数帧, 属性值]。以预览开始的帧为锚点，按轴的默认中心调幅，反向时将偏移取反 |

幅度参数的声明范围为 0% 至 400% 以内。定点摇摆的点组为 `[[-6,0],[0,48],[6,0]]`。切换片段后旧草稿失效。参数调整始终使用已提交的原曲线，应用后可一次撤销。

## 调用、预设与错误

`ui/src/tool-engine.js` 提供同一套浏览器和 Node.js 接口。导入时 `check(tool)` 校验定义，`checkValues(tool, values)` 校验预设，失败抛出错误。执行时 `preview` 复核并返回结果或 `{error}`，不修改输入工程。示例可在仓库根目录执行。

```js
const {seed} = require('./ui/src/model.js');
const tools = require('./ui/src/tool-engine.js');
const tool = tools.check(require('./examples/gentle.rift-tool.json'));
const selection = {clipId:4,start:27,end:61,axes:['x']};
const draft = tools.preview(seed(),selection,45,tool,tools.defaults(tool));
if (draft.error) throw Error(draft.error);
console.log(draft.clip.keys.x[1]); // [30, -27.5]
```

预设文件扩展名为 `.rift-preset.json`。给已校验的工具调用 `RiftTools.preset(t,name,values)`，生成一个含 schema、tool、name、values、binding 的新预设。用 `RiftTools.checkPreset(t,preset)` 检查，失败抛出错误。

```js
const tools = require('./ui/src/tool-engine.js');
const t = tools.check(require('./examples/smooth-sync.rift-tool.json'));
const values = {...tools.defaults(t), 's3-offset': -1};
const preset = tools.preset(t, '提前一帧', values);
console.log(tools.checkPreset(t, preset).schema); // rift-preset/2
```

binding 由宿主生成。首项为最外层 schema，后续按展开顺序记录单工具 ID 和按字段名排序的动作键值对。换轴、改变插入点、参数引用或调整不同动作的先后顺序时会拒绝不兼容的预设。更改显示名称不影响匹配。修改参数范围后还要通过当前的数值校验。预设不含素材、选区或工程数据。

以下为兼容读取的旧版示例，对应上面的「小幅摇摆」。核对预览后可另存为新版。

```json
{"schema":"rift-preset/1","tool":"small-pan","name":"四成","values":{"power":40}}
```

- 导入拒绝未知版本、动作、能力、额外字段、任意脚本字段、非有限数和不匹配的参数。只解析数据，不执行文件内容。工具名和标签按文本渲染。
- 运行拒绝锁轨、无效选区、数值越界、同轴冲突、跨越未选点以及插入后单轴超过 5000 点。失败时整组保持原样。
- 工具、收藏和预设保存在浏览器本地，已应用的结果直接写成普通关键帧。0.3.1 同时读取 `rift-ui/0.1` 和 `rift-ui/0.3.1`。

## 0.3.1 时间轴

`ui/src/tracks.js` 统一计算位置。旧工程的整段标题和运镜仍保存在画面片段上。首次移动或解除绑定后，独立文字或运镜存入 `doc.parts` 并从原片段移除。音乐位置保存在 `doc.music`。标记可以是工程帧号或位置对象。

- 位置对象 `{bind, start}` 中，`bind` 为画面 ID 时，`start` 是相对画面开头的整数偏移。为 `null` 时使用工程绝对帧。
- `Tracks.items(doc)` 计算所有非画面元素的绝对起点。`Tracks.place(doc, {lane, id}, start, bind)` 使用绝对帧生成新位置，返回 `{doc,item}` 或 `{error}`。例如 `Tracks.place(seed(), {lane:'t',id:1}, 240, 4)` 将首个标题放在「路灯下」开头之后 15 帧。
- 播放头命中独立运镜时，工具使用该运镜自己的 ID、起点、时长和关键帧。播放画面仍由画面轨定位。跨画面切点时，运镜局部帧连续。

## 选区和预览

`ui/src/keyframes.js` 暴露 `Keyframes.preview(doc, selection, delta)`，Node.js 可用 `require` 导入。传入已校验的工程和当前片段的选区。预览只计算结果，所有输入和共享的未变曲线按只读处理。

| 字段 | 含义 |
| --- | --- |
| `clipId` | 目标片段的数字 ID |
| `start`、`end` | 片内整数帧区间 [start, end)，0 ≤ start < end ≤ 片长。界面结束帧等于 end − 1 |
| `axes` | 勾选的轴，取 `x`（横移，项目像素）和 `scale`（缩放，100 表示原尺寸）的非空子集 |
| `frames` | 可选。按轴记录精确选中的帧号。连续移动时沿用返回的选区，重新框选或改轴时按范围重新计算 |
| `delta` | 第三个参数，有符号整数帧。负数提前，正数延后，0 可查询选中数量 |

可在仓库根目录用 Node.js 执行以下示例。

```js
const {seed} = require('./ui/src/model.js');
const Keyframes = require('./ui/src/keyframes.js');
const doc = seed();
const range = {clipId: 4, start: 27, end: 61, axes: ['x', 'scale']};
const result = Keyframes.preview(doc, range, -2);
if (result.error) throw Error(result.error);
console.log(result.count, result.selection.frames);
// 4 { x: [28, 58], scale: [25, 57] }
```

成功返回 `{clip, selection, count}`。只有勾选且命中的点改变时间。未选点、点值、插值方式和切点保持原样。选区空白部分越界时只裁空白。失败只返回 `{error}`，包括无效片段或范围、空选、旧选点失效、运镜锁定、关键帧越界、同轴碰撞或越过未选点。不同轴允许同帧。

## 面板接入

`ui/src/tools.js` 的 `commands` 统一定义按钮、默认按键和步长。`createToolPanel(host)` 使用 `ui/src/editor.js` 提供的接口。

- `host.read()` 读取工程、当前片段、片段起点、片内帧和选区。`host.select(range)` 只更新临时选区。
- `host.preview(clip)` 让预览与时间轴读取草稿。`host.preview(null)` 清除草稿。每次拖动都从按下时的工程计算。
- `host.apply(draft, selection, keepRange)` 在松手或单步时调用运行时提交，成功才用 `checkpoint()` 记录一次历史并替换工程。keepRange 为真时保留原始选区。取消或失败不写历史。
- `historyStep(true)` 撤销，`historyStep(false)` 重做。历史包含片内选区，工程文件只存应用后的普通关键帧。快捷键存在浏览器本地，受限时只在本次打开期间有效。

内置与导入工具共用上述宿主接口。工具文件不接触宿主对象。

## 混剪 1 · 逐段曲线与锚点

新工程扩展使用 `rift-ui/0.6-edit`，旧版仍读至 0.1，fps 固定为 30。常规点仍是 [帧, 值]。可选第三项对象包含 mode、in、out、linked。mode 属于起点，作用于到下一点的区间。省略沿用整段 ease。可选 linear、hold、in、out、smooth、over、back、bezier。in 和 out 均为 [向相邻点的时长比例, 相对本点的数值偏移]。时长比例 0 至 1，控制点取值限制在属性范围内。linked 为布尔值，联动时另一侧在相邻跨度和属性界限内同步调节。保持段的终点取新值。

- Curves.sample(points,f,ease,initial,lo,hi) 可取子帧。Curves.slice(points,start,d,ease,initial,lo,hi) 返回重新从零起算的点列。Curves.move 同时平移指定索引的时间与数值，受相邻未选点和属性范围约束。model.sliceKeys 在裁剪和分割复用同一路径。
- 本机曲线预设 rift-curve/1 包含 name、axis、points、d、ease、scope。segment 按目标段时长和振幅换算，axis 限相同属性，覆盖该轴并适配片长。最多 40 条，浏览器禁用存储时仅当次有效。预设不含工程或素材标识。
- pose、box、titlePose 可设 anchorX 与 anchorY，相对缩放前的原中心，单位为工程像素，默认 0。变换、画布选框、蒙版跟随和成片共用 Geometry。

## 混剪 2 · 时间映射

素材 frames 仍是 30 fps 工程时长，60 fps 文件另存 fps、nativeFrames，重开时重新探测核对。TimeMap.frame(c,local,asset) 返回原生整数帧号，TimeMap.bounds(c,local) 返回一帧前后两个源时间边界，单位为 1/30 秒。倒序访问从高边界之前的原生帧开始。

- 普通剪辑仍读 sourceIn。使用时间控制写入 time，v 为 1。定格叠画有 freeze（允许半帧），静音且可短至一帧。变速使用 spans，每段为两个曲线点组成的数组，横坐标为连续覆盖 [0,d] 的片内整数边界，纵坐标为源时间。允许在两段之间跳切。支持 linear、in、out、smooth、bezier，最多 512 段。终点是时间边界，与普通关键帧最后一帧的含义不同。
- EditModel.freeze(doc,ref,frame,assets,layout,rect,duration) 在工程绝对帧生成独立定格，rect 是含最终缩放值的当前构图。EditModel.remap(doc,ref,assets,map,d) 只返回草稿，d 可省略。map 可由 TimeMap.replace(c,start,end,from,to,mode) 生成，null 恢复普通读取。锁定的对齐原声阻止变速。
- Mixer 以每工程帧 1600 个采样点在相邻源时间边界间插值。没有音调补偿。保持态不输出原声。

## 混剪 3 · 蒙版与主体

- kind 新增 polygon。points 相对蒙版左上角按宽高归一化，最多 1024 点。strokes 按顺序记录 erase、size（以 1920 宽为基准的直径）、points。最多 512 笔，每笔最多 4096 点。expand 为 −160 至 160 个工程像素，在羽化前执行。原灰度图、矩形和椭圆仍可读。
- frames 可含至多 512 个按 t 递增的 {t,shape}。MaskModel.sample(mask,local) 使用片内帧加 phase，插值几何和等点数的轮廓。笔触和本地分割结果在两帧间保持前值。MaskModel.key(mask,local,remove) 记录或移除形状。分割与裁剪保留局部时间，独立于关联运镜的 offset。
- EditModel.isolate(doc,ref,layout,pair) 用新画面轨生成静音主体副本。pair 为真时原图层改用反选，其他情况恢复未遮罩画面。主画面创建的主体使用 inheritMotion 共用运镜。复用是独立副本。
- LocalCut.fit(rgba,w,h,seeds) 输入本机像素和 [u,v,前景布尔值]，最多 96 个点。在当前画面拟合颜色分布，按相邻像素色差建图，使用二元最小割并保留带前景标记的连通域。返回 region 的 w、h、runs，按行展开的起点和长度成对记录。交互模型长边至多 512 像素。工程保存最终区域，可与手工笔触合用。

## 混剪 4 · 合成层级与特效栈

- doc.stack 可选，从下到上列出 v、所有画面和文字轨 ID 各一次。无此字段时兼容历史顺序。SceneFX.reorder(doc,id,dir) 移动一层，拒绝锁定相邻轨。EditModel.adjustment(doc,layout,start,d) 生成不引用素材的画面轨元素，adjustment 为 true，仅处理下方的合成结果，支持裁剪、分割、移动和复制。
- 画面、调整层使用 mix，文字用 titleMix。EditModel.compose(doc,ref,mix) 校验目标和锁后返回草稿。mix 包含 effects，可选 blend、opacity、matte。blend 使用 SceneFX.blends 枚举。轨道遮罩 matte 包含 lane、mode（alpha、alphaInv、luma、lumaInv）和 only（来源仅作遮罩）。使用来源图层自身蒙版和特效后的画面，独立取样，不递归使用来源的轨道遮罩。无可见来源时按透明处理。
- 每层最多 24 个特效。SceneFX.create(kind) 生成普通数据 {kind, enabled, params, keys}。SceneFX.specs 是参数名称、范围、默认值、步长和单位的唯一来源。grade 调整亮度、对比度、饱和度、色相、染色及混合量，fill 纯色覆盖，bars 四边框，outline 描边，inner、outer 内外发光。
- SceneFX.put(effect,key,local,value,operation,mode) 返回副本。operation 为 key 时切换帧，其他操作在已有动画时写点，否则改默认值。颜色按 RGB 三通道插值。SceneFX.values(effect,local) 使用片内时间加可选 offset 读参数。切割和裁剪移动偏移，已应用的特效无需原定义。

### 主体曲线预设 rift-subject-look/1

这是编辑器本机预设，沿用既有图层效果，不修改外部工具的写入权限。每项含 `schema`、1 至 28 字符的 `name` 和 `effects`。最多 24 个已启用的 outer、inner、outline、fill，全部经过 SceneFX.validEffect。素材、图层引用和蒙版不进入预设。

`SubjectCurves.pulse(kind,at,d,e)` 以 30 fps 片内整数帧 at 为峰值。省略 e 时新建，传入已有特效时保留其他点，冲突时拒绝。发光控制 amount，描边控制 width，闪色控制 fill.amount。`capture(list,at,d,name)` 将对齐帧加到每个效果副本的 offset，`apply(list,item,at,d)` 减去新对齐帧，返回追加效果后的列表。播放速度和手柄不变。宿主再用 EditModel.compose 校验、提交。已应用的工程使用原有 mix.effects 格式。

## 混剪 5 · 镜头与运动

SceneFX.specs 新增 camera、shake、impact、motion、direction、radial、zoomBlur、echo、rgb、fisheye、warp。所有数值含种子、时长、采样、镜像开关均可打点。单位为工程像素、角度、帧、百分数或 Hz，详见参数描述。调整层的镜头作用于其下方已合成画面。

- motion 的时间跨度为 shutter / 360 × strength / 100 帧，按快门中点等距采样 2～32 次，片段边界钳制。合成时包含本层运镜与它前面的镜头变换，未使用画面高斯模糊。静止和 0 强度保持当前姿态清晰。镜像开关以 0 和 1 表示。
- shake 支持 x、y、rot、frequency、seed、decay、duration。impact 支持 zoom、x、y、rot、attack、bounce、duration。随机值由种子和局部时间决定，不依赖播放方向。
- echo 的 count 为 1～6，step 为 1～90 帧，amount、decay、x、y 控制残影强度、衰减与拖尾位移。遇到片段起点停止。历史图像不递归产生新残影，同时解码的去重视频帧限制为 9600 万像素。

## 混剪 6 · 文字和空间

- 文字片段可选 typography。Typography.create() 生成完整值。EditModel.style(doc,ref,settings) 返回草稿，传 null 恢复普通标题。字体名称仅供本机 Canvas，不能加载外部字体。文字颜色、不透明度和整段变换沿用 titlePose。字距、描边、阴影、字体、进场、轨道、轴旋转和锚点范围见 Typography.fields。chars 按字素索引存储 Typography.letter() 的值，索引从 0 起。切割后使用 offset 延续动画。
- layout 支持 line、path 和 orbit。path 是四个工程像素坐标对构成的三次曲线，按弧长放置并匹配切线角。orbit 的 radiusX、radiusY 为半径，tilt 倾角，speed 度每秒，direction 为 1 或 −1，angle 起始角。subject 留空时使用文字位置，绑定 v 或某条画面轨时在出现该层的区间跟随其当前蒙版中心或构图中心。环绕前后两半按实际深度分开，分别合成在主体后方和前方。
- space 是任意画面或调整层可用的特效，rx、ry、rz、depth、perspective、ax、ay、az 可逐项动画。Z 增大表示靠近观察者。透视平面对目标像素反向求交并双线性取样，近裁面保留 4% 焦距。

## 混剪 7 · 工具轴和标记

rift-tool/1 与 rift-group/1 的 move、scale、insert 接受 y、rot、opacity 和相应的 write.y、write.rot、write.opacity。范围、中心、单位来自 PARAMS。RiftTools.accents() 提供纵移、旋转、不透明度的定点动作。播放头和标记都由宿主换算成片内整数帧传给 stage，不保存标记 ID。

### 跨层组合 rift-group/2

- 用 LayerGroup.capture(doc, anchor, refs) 从已提交工程提取图层。anchor 为工程绝对帧，refs 仅作输入，元素包含 lane 与 id。LayerGroup.create(id, name, layers, parameters, motion, flash) 构造定义并校验。根字段固定为 schema、id、name、selection、capabilities、layers、parameters、motion、flash。selection 固定为 layers。最多 12 层、共 24 个控件、64 KiB。版本 1 的组合仍按原规则执行。
- layers 从下到上排列，每项含 kind、start、d、data。start 为相对锚点的整数偏移，d 为帧长。freeze、overlay 只保存构图、跟随、蒙版和特效。adjustment 只存 mix，title 只存文字、构图、排版和文字特效。主体和遮罩引用使用 base 或 r0、r1 等组内位置，灰度图在运行时再绑定。蒙版 follow 仅接受 clip、screen。特效值和形状帧沿用工程校验。
- 能力必须恰好覆盖各图层的 write.freeze、write.overlay、write.adjustment、write.title、write.mask、write.matte、write.effect.特效名及内含动作的能力。LayerGroup.options(t) 枚举可开放项。每一项的 ref 加 id 和 label 构成 parameters 里的参数。layer、index 从零计数，domain 为 effect、mask 或 type。key 必须在相应参数表中，point 为关键帧下标，未动画时填 -1。没有动态代码、对象路径或任意字段写入。
- motion 可为空、一个运镜工具、第一版组合或 LayerGroup.captureKeys(c,localAnchor,from,to) 生成的内嵌 rift-curves/1。后者包含能力和相对整数帧曲线，拒绝越界和目标区间已有点。flash 可为空或一个背景动作，需要本次的标记与灰度图。另存参数使用 rift-preset/2，绑定组合定义和参数结构，不保存运行时选择。
- ToolRuntime.create({media}) 的 media 是由宿主提供的工程素材描述回调，浏览器复用 ProjectFile.describe(pool)。定义没有读取权限。stage(doc,selection,absoluteFrame,t,values) 的 selection 包含 clipId 和 LayerGroup.bindings(t) 返回的 bindings。非素材层填 null，其他层含 asset、frame、mask。asset 为 null 跟随主片时间，否则用本次素材索引与起始帧。mask 为 null 沿用轮廓，或 {kind:'image',id}、{kind:'shape',lane,id}。背景使用 flashMask，调整已有曲线时 start、end 是片内左闭右开选区。commit(doc,selection,draft) 重新计算并校验，discard(draft) 撤销草稿授权。已提交内容不依赖定义。

### 本机主体选择

「指定主体」使用 RITM，正负点仅属于编辑窗。确认后继续使用 mask.region 的行程数据和已有笔触。外部定义不能提交模型、推理代码或文件路径。

一键、框选、划选输出沿用 polygon 的 region 与 strokes，不保存模型、推理输入或路径。组合只接收原有声明式蒙版参数。识别动作需要用户在宿主内发起，工具文件不能指定可执行脚本、Worker、WASM 或权重。

### 视频蒙版逐帧轮廓 v2

仅宿主写入 polygon 且带 region 的蒙版，无额外轮廓点或笔触。mask.track 为 `{v:2,w,h,samples:[[n,state,score,code],…]}`。w、h 各 16～1024，n 为严格递增的原生帧号 0～35999。score 是 0～100 整数，仅供辅助复核。state 为 anchor、auto、review、lost、found 或 hidden。anchor 与 hidden 是手工重算边界。只有 lost 和 hidden 使用空字符串。其余 code 由 VideoMatte.pack 将行优先的间隔和长度成对编码。用 VideoMatte.valid 校验，单帧至多 131072 段，累计至多 35000000 字符。

跟随 clip 时，VideoMatte.region(track,n) 返回该源帧的 {w,h,runs}。重映射落在两个相隔至多 6 个源帧的非空样本之间时取最近者，等距取前者。两端外、其余空隙或显式丢失均为空。interval 以相邻手工帧为界，replace 创建新轨迹。外部定义不得携带跟踪、模型或运行代码。替换素材要重新指定主体。

### 视频蒙版跟踪 v1

可选 mask.track 为 {v:1,samples:[[n,dx,dy,scale,rot],…]}。n 是视频原生帧号，严格递增，最多 36000 项。dx、dy 是相对原始画面宽高的中心偏移比例，scale 是正倍率，rot 是角度。参数限值见 MaskTrack.valid。按原生帧时间线性采样，角度沿短弧，边界外保持。仅 follow 为 clip 时参与合成。删除该字段还原手工轮廓。跟踪不带素材 ID，组合捕获排除此字段，外部模板不能提供轨迹。运行时重新绑定当前工程同一素材的蒙版可以复用其跟踪。

### 图层跨层移动

宿主 SceneFX.moveTo(doc,lane,index) 以从底到顶的 stack 下标作为最终位置。调用返回草稿或 error，拒绝越界与跨过锁定轨道。单步 reorder 继续使用此实现。没有向外部工具增加任意轨道写权限。

### 三维环绕 v1

可选 typography.orbit3D 与 layout 为 orbit 时配合使用。未提供时保留经典环绕。Orbit3D.create() 提供默认值，Orbit3D.valid() 只接受 v 为 1 的完整字段。沿用 radiusX、radiusY、tilt、speed、direction、angle、perspective、XYZ 变换及 subject。半径分别代表横向和纵深，单位为工程像素。非空 subject 须为当前项目画面轨，跨层组合捕获时替换为组内通道，应用时重新解析。空字符串表示自由中心。

| 字段 | 含义 | 限制 |
|---|---|---|
| radii | 从横向正轴起每 45 度的半径倍率 | 8 个数，各 0.2 到 2 |
| arc | 铺开角度 | 1 到 360 度 |
| power | 轨道方圆程度 | 1 到 8 |
| thickness | 字厚 | 0 到 120 像素 |
| height | 字高百分比 | 10 到 500 |
| wave | 轨道起伏 | −1000 到 1000 像素 |
| waves | 每圈波峰数 | 1 到 12 的整数 |
| side | 侧壁颜色 | 六位十六进制颜色，含井号 |
| readBack | 远侧字正向可读 | 布尔值 |

组合可通过原 type 域、index 0、point −1 开放 arc、power、thickness、height、wave、waves。其余造型数据随已校验的标题存储，不允许嵌入脚本、路径、旧素材或外部模型。宿主 EditModel.orbitSubject(doc,title,target,mask,layout) 只返回草稿或错误，检查重叠、锁、蒙版和轨道引用。

### 视频一键选择

宿主 MotionCut.neighbours(count,fps,frame) 返回至多四个源帧号，MotionCut.predict(pixels,w,h,near) 只返回区域数据或无结果，失败可回退到整图候选、框选或手绘。切换候选只改变蒙版编辑草稿。与既有 polygon.region 共享数据契约，组合文件不能指定邻帧、线程或推理代码。
