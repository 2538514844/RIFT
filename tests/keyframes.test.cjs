const test = require('node:test');
const assert = require('node:assert/strict');
const {seed, at, validate} = require('../ui/src/model.js');
const {preview} = require('../ui/src/keyframes.js');

const range = {clipId:4, start:27, end:61, axes:['x','scale']};

test('路灯下 · 提前两帧只改选中四点的时间，可保存重开', () => {
  const doc = seed();
  const {clip, selection, count} = preview(doc, range, -2);
  assert.equal(count, 4);
  assert.deepEqual(selection, {...range, start:25, end:59, frames:{x:[28,58],scale:[25,57]}});
  assert.deepEqual(doc, seed());
  const expected = seed().clips[3];
  expected.keys.x = [[0,0],[28,-55],[58,48],[89,-24],[119,0]];
  expected.keys.scale = [[0,104],[25,121],[57,108],[89,117],[119,104]];
  assert.deepEqual(clip, expected);
  doc.clips[3] = clip;
  const reopened = JSON.parse(JSON.stringify(doc));
  assert.equal(validate(reopened, []), true);
  assert.deepEqual(reopened.clips[3], expected);
  assert.deepEqual(preview(reopened, selection, 2).clip, seed().clips[3]);
});

test('只勾横移 · 连按两次提前一帧，120 帧缩放逐帧不变', () => {
  const doc = seed();
  const original = doc.clips[3];
  const x = {...range, axes:['x']};
  const first = preview(doc, x, -1);
  doc.clips[3] = first.clip;
  const second = preview(doc, first.selection, -1);
  assert.equal(second.count, 2);
  assert.deepEqual(second.clip, preview(seed(), x, -2).clip);
  for (let i=0; i<120; i++) assert.equal(at(second.clip,'scale',i), at(original,'scale',i));
});

test('区间左闭右开 · 空轴不新增，零偏移只读取选中数量', () => {
  const doc = seed();
  const selection = {...range, clipId:1, start:0, end:45};
  const {clip, count, selection:zero} = preview(doc, selection, 0);
  assert.equal(count, 1);
  assert.deepEqual(zero.frames, {x:[],scale:[0]});
  assert.deepEqual(clip, doc.clips[0]);
  assert.deepEqual(preview(doc, selection, 1).clip.keys, {scale:[[1,100],[45,109],[89,100]]});
});

test('越界、碰撞、跨过未选邻点或锁定运镜时整组不动', () => {
  const doc = seed();
  for (const [selection, delta] of [
    [{...range, start:0}, -1], [{...range, end:120}, 1],
    [range,-27], [range,29], [range,-28], [range,30],
  ]) {
    const result = preview(doc, selection, delta);
    assert.ok(result.error);
    assert.equal(result.clip, undefined);
    assert.deepEqual(doc, seed());
  }
  doc.lock = {fx:true};
  assert.match(preview(doc, range, -2).error, /锁/);
  doc.lock = {v:true, a:true, t:true};
  assert.equal(preview(doc, range, -2).count, 4);
});

test('拒绝过期片段、空选区、越权轴、非法帧和偏移', () => {
  const doc = seed();
  for (const change of [
    {clipId:42}, {clipId:2}, {axes:[]}, {axes:['rot']}, {axes:['x','x']}, {axes:'x'},
    {start:27.5}, {start:-1}, {start:61}, {start:62}, {end:121}, {end:NaN}, {end:Infinity},
    {start:31, end:59}, {frames:{}}, {frames:{x:[29],scale:[]}}, {frames:{x:[89],scale:[]}},
    {frames:{x:[30,30],scale:[]}}
  ]) assert.ok(preview(doc, {...range, ...change}, 1).error);
  for (const delta of [0.1, NaN, Infinity, '2', null]) assert.ok(preview(doc, range, delta).error);
  assert.deepEqual(doc, seed());
});

test('仅裁越界的空白边，选区覆盖其他点后连移不多选', () => {
  const doc = seed();
  const first = preview(doc, {...range, start:1, end:89}, -10);
  assert.equal(first.count, 4);
  assert.deepEqual(first.selection, {...range, start:0, end:79, frames:{x:[20,50],scale:[17,49]}});
  doc.clips[3] = first.clip;
  const next = preview(doc, first.selection, 11);
  assert.equal(next.count, 4);
  assert.deepEqual(next.selection, {...range, start:11, end:90, frames:{x:[31,61],scale:[28,60]}});
  assert.deepEqual(next.clip, preview(seed(), range, 1).clip);
  assert.equal(preview({...doc, clips:[next.clip]}, next.selection, 0).count, 4);
});

test('跨轴允许重叠，同轴只阻止撞上未选点，连续步进跟随最初选中的点', () => {
  const doc = seed();
  doc.clips[3].keys = {x:[[30,1],[31,2],[61,3]],scale:[[60,120]]};
  const first = preview(doc, range, 1);
  assert.deepEqual(first.selection.frames, {x:[31,32],scale:[61]});
  doc.clips[3] = first.clip;
  const next = preview(doc, first.selection, 1);
  assert.deepEqual(next.clip.keys, {x:[[32,1],[33,2],[61,3]],scale:[[62,120]]});
});
