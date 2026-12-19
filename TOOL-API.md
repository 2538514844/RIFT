# 0.2 关键帧工具接口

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
- `host.apply(result)` 在松手或单步时确认当前片段和锁状态，沿用 `checkpoint()` 记录一次历史，替换目标片段并跟随选区。取消或失败不写历史。
- `historyStep(true)` 撤销，`historyStep(false)` 重做。历史包含片内选区，工程文件只存应用后的普通关键帧。快捷键存在浏览器本地，受限时只在本次打开期间有效。

接口供内置工具使用。0.2 沿用 `rift-ui/0.1` 工程格式，工具文件导入留到 0.3。
