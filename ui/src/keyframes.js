// 片内帧区间 [start, end)。后续步进按 frames 跟随同一组点，避免吸入新点。
const Keyframes = {
  axes:(typeof module!=='undefined'?require('./tool-spec.js'):ToolSpec).curves,
  preview(doc, selection, delta) {
    const {clipId, start, end, axes, frames} = selection || {};
    const source = doc.clips.find(c => c.id === clipId) || doc.parts?.find(p=>p.lane==='fx' && p.id===clipId);
    if (!source) return {error:'请重新选择片段'};
    if (doc.lock.fx) return {error:'请先解锁运镜轨'};
    if (![start,end,delta].every(Number.isSafeInteger) || start < 0 || start >= end || end > source.d)
      return {error:'请填写片段内的有效整数帧'};
    if (!Array.isArray(axes) || !axes.length || new Set(axes).size !== axes.length ||
        !axes.every(axis => Keyframes.axes.includes(axis)))
      return {error:'请勾选要调整的曲线'};

    const keys = {...source.keys}, moved = {};
    let count = 0;
    for (const axis of axes) {
      if (frames !== undefined && !Array.isArray(frames?.[axis])) return {error:'请重新选择关键帧'};
      const selected = frames && new Set(frames[axis]);
      const times = moved[axis] = [];
      const points = [];
      let previous = -1;
      for (const [time, value,...info] of source.keys[axis] || []) {
        let next = time;
        if (time >= start && time < end && (!selected || selected.has(time))) {
          next += delta;
          if (next < 0 || next >= source.d) return {error:'关键帧会超出片段范围'};
          times.push(next);
        }
        // 同轴所有选中点等距移动。顺序改变意味着撞上或越过了未选点。
        if (next <= previous) return {error:'不能碰到或越过同一曲线的未选点'};
        previous = next;
        points.push([next,value,...info]);
      }
      if (selected && times.length !== frames[axis].length) return {error:'请重新选择关键帧'};
      if (times.length) keys[axis] = points;
      count += times.length;
    }
    if (!count) return {error:'选区内没有勾选的关键帧'};
    return {
      clip: {...source, keys},
      selection: {clipId, start:Math.max(0,start+delta), end:Math.min(source.d,end+delta), axes, frames:moved},
      count
    };
  }
};

if (typeof module !== 'undefined') module.exports = Keyframes;
