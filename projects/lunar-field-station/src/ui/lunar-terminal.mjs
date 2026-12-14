// Hold the radio in the same lower-third lane, never render two labels there.
export function createCaptionMux(body, radio, cinematic) {
  let last;
  return (wantsRadio, wantsCinematic) => {
    const key = (wantsRadio ? 1 : 0) | (wantsCinematic ? 2 : 0);
    if (key === last) return;
    last = key;
    const radioVisible = wantsRadio && !wantsCinematic;
    radio.hidden = !radioVisible;
    cinematic.hidden = !wantsCinematic;
    radio.dataset.show = String(radioVisible);
    cinematic.dataset.active = String(wantsCinematic);
    body.dataset.campRadio = String(radioVisible);
    body.dataset.campCine = String(wantsCinematic);
  };
}
