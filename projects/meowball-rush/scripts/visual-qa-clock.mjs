// A fixed-length animation sample is only used for resource lifetime checks.
// A 2 fps software browser should not compare a rendered-up late movement frame
// (different animated pivots/frustum) with a 120 fps cold first frame.
export function installVisualQaClock() {
  const request = window.requestAnimationFrame;
  let sample = null;
  window.lockVisualQaClock = limit => {
    sample = {limit,index:0,frame:null,base:performance.now()};
  };
  window.visualQaClockReady = () => sample?.index >= sample?.limit;
  window.requestAnimationFrame = callback => request.call(window, now => {
    if (!sample) return callback(now);
    if (now !== sample.frame) { sample.frame = now; sample.index++; }
    callback(sample.base + Math.min(sample.limit,sample.index) * 1000/60);
  });
}
