const test = require('node:test');
const assert = require('node:assert/strict');
const {seed,at,put,locate,span,cutClip,suggest,patched,validate,tc} = require('../ui/src/model.js');
const clone = v => JSON.parse(JSON.stringify(v));

test('24 秒示例 · 左闭右开，所有片段边界都能准确定位', () => {
  const doc = seed();
  assert.equal(span(doc),720);
  assert.equal(tc(719),'00:00:23:29');
  assert.equal(tc(720),'00:00:24:00');
  let frame=0;
  for (const clip of doc.clips) {
    assert.deepEqual(locate(doc,frame),{c:clip,start:frame,local:0});
    assert.equal(locate(doc,frame+clip.d-1).c,clip);
    frame+=clip.d;
  }
  assert.equal(locate(doc,270).local,45);
  assert.equal(locate(doc,270).c.id,4);
});

test('半幅摇摆的提案不写原工程，应用不改缩放或切点', () => {
  const doc=seed(),original=clone(doc);
  const clip=doc.clips[3],p=suggest(clip,'左右摇摆减半，缩放别动');
  assert.deepEqual(p.keys,[[0,0],[30,-27.5],[60,24],[89,-12],[119,0]]);
  assert.equal(p.k,'x');
  assert.deepEqual(doc,original);
  const next=patched(clip,p);
  assert.deepEqual(next.keys.scale,original.clips[3].keys.scale);
  assert.equal(next.d,clip.d);
  assert.deepEqual(next.keys.x,p.keys);
  assert.equal(patched(doc.clips[4],p),doc.clips[4]);
  assert.deepEqual(doc,original);
});

test('规则只处理支持的类型，数值有界', () => {
  const clip=seed().clips[3];
  assert.equal(suggest(clip,'换成别的音乐'),null);
  assert.equal(suggest(clip,'按节拍推近到 118%').keys[1][1],118);
  assert.equal(suggest(clip,'按节拍推近到 200%').keys[1][1],170);
  assert.equal(suggest(clip,'加一点旋转，结尾回正').keys.at(-1)[1],0);
  assert.equal(suggest(clip,'慢慢淡入').keys[0][1],0);
});

test('同一帧写入只留一个值，帧序不乱，范围钳制', () => {
  const c=seed().clips[2];
  put(c,'opacity',23,120);
  put(c,'opacity',0,5.13);
  put(c,'opacity',0,-2);
  assert.deepEqual(c.keys.opacity,[[0,0],[23,100]]);
  assert.equal(at(c,'opacity',31),100);
  assert.equal(at(c,'scale',31),100);
});

test('预览的线性与平滑插值', () => {
  const c=seed().clips[2];
  put(c,'x',0,0);
  put(c,'x',4,100);
  assert.equal(at(c,'x',1),15.625);
  c.ease='linear';
  assert.equal(at(c,'x',1),25);
});

test('切开后总长与切点两侧采样值一致，右片段从零计时', () => {
  const doc=seed(),c=doc.clips[3],old=clone(c);
  assert.equal(cutClip(doc,225,78),false);
  const r=cutClip(doc,270,79);
  assert.equal(r.id,79);
  assert.equal(span(doc),720);
  assert.equal(c.d,45);
  assert.equal(r.d,75);
  for (const k of ['x','scale']) {
    assert.ok(Math.abs(at(old,k,44)-at(c,k,44))<0.051);
    assert.ok(Math.abs(at(old,k,45)-at(r,k,0))<0.051);
  }
  assert.equal(validate(doc,[]),true);
});

test('所有允许的单次切点都能保存并重新载入', () => {
  for (let frame=0;frame<720;frame++) {
    const doc=seed(),{c,local}=locate(doc,frame);
    const allowed=local>=3&&local<=c.d-3;
    assert.equal(Boolean(cutClip(doc,frame,31)),allowed);
    assert.equal(span(doc),720);
    assert.ok(validate(clone(doc),[]));
  }
});

test('拒绝非法帧、重复 ID、未声明素材、错误轴及错误结构', () => {
  const doc=seed();
  assert.equal(validate(doc,[]),true);
  const invalid=[
    d=>d.clips[0].id=2, d=>d.marks.push(720), d=>d.clips[3].keys.x.push([119,5]),
    d=>d.clips[0].asset=12, d=>d.clips[0].keys.z=[[3,4]], d=>d.clips[3].keys.x=[[0,9999]],
    d=>d.clips[3].ease='unknown', d=>d.clips[3]=null,d=>d.lock=3,
  ];
  invalid.forEach(fn=>{const d=clone(doc);fn(d);assert.equal(validate(d,[]),false)});
  assert.equal(validate(doc,[{name:'a',src:'https://example.invalid/1.webp'}]),false);
  assert.equal(validate(doc,[null]),false);
});
