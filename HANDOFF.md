# 当前阶段

v0.6.4-edit.13，3D 环绕、主体遮挡与交互验证。

## 已经完成

新建环绕按曲面和字厚投影，每个像素按深度绕过已绑定主体。支持俯视八点塑形、四种轨道、可读背面、空间锚点和从标题提取与跟踪主体。保留旧环绕。已实剪 Impact 和移动样片 Follow。

## 修改的关键文件

ui/src/orbit-3d.js、orbit-render.js、orbit-ui.js、typography.js、type-render.js、type-ui.js、edit-model.js、composite.js、video.js、mask-track-ui.js、layer-group.js，tests/orbit-3d.*、tracking-workflow.cjs，RIFT.html。

## 测试结果

node build.mjs，单元 111 项通过，Chrome 专项 11 项通过。旧工程 5 个抽查帧逐字节相同。跟踪样片 96 帧和双段卡点 192 帧均保存重开并导出，抽查无损帧与画布一致。移动样片拖动蒙版参数实测约 32～36 次/秒。

## 未解决的问题

无绑定时没有主体轮廓。绑定不透明背景会遮住整段远侧字。U²-Netp 在复杂画面可能选中亮武器。跟踪是整体位移、缩放和旋转，形变要手修。未测真实游戏录像。重叠特效和 3D 在高分辨率下耗时。

## 下一步操作

检查复杂对战场景的一键选择，完成 Chrome、Edge 完整回归，更新样片说明和最终交接。仅本地提交和标签。
