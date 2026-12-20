# 当前阶段

v0.6.4-edit.8 后续反馈，主体跟踪。

## 已经完成

edit.9 改进羽化和拖动，edit.10 离线识别与框划选。edit.11 视频蒙版可从当前帧整段双向或单向跟踪位置、大小和旋转，可只跟位置。保留手工形状帧，按原生视频帧读取轨迹。

## 修改的关键文件

ui/src/mask-track.js、mask-track-ui.js、mask.js、mask-ui.js、render.js、model.js、edit-model.js、layer-group.js，tests/mask-track.*、tracking-card.cjs。

## 测试结果

node build.mjs；16 项跟踪和关联测试通过。60 fps H.264 全 36 工程帧跟踪，最大中心误差 0.18 源像素，重开、倒放、定格、形状校正、撤销、两帧无损通过。另测两段原创方块对战各 96 帧均跟完。

## 未解决的问题

自动识别可能选到强光或武器。跟踪估计整体运动，非逐帧重抠，遮挡或形变需要人工校正。单文件约 11.7 MB。

## 下一步操作

完善图层调整和 3D 文字环绕遮挡。只保留本地回退点。
