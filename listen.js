/* Pixel Wanderer's own page (index.html) listening to music, as the TV app's player lets it there (wanderer.js
 * pins.analyser): songs dropped on the window are played and heard, one after another; or, with "Listen to the room" on in
 * the window, the microphone (music playing in the room). The sound is only measured, here in the page - never kept or sent.
 *
 *   PWListen.files(list)   play these audio files (a drop on the window, or the file picker)
 *   PWListen.room(on)      the microphone on or off (the setting PW.settings.room)
 *   PWListen.pick()        a file picker for songs (the window's "Play songs")
 */
(function (G) {
"use strict";
let ctx = null, an = null, player = null, mic = null, queue = [], url = "";
const analyser = () => {
  if (an) return an;
  ctx = new AudioContext();
  an = ctx.createAnalyser(); an.fftSize = 1024; an.smoothingTimeConstant = 0.55;   // (as the TV app's: audio.js reads it the same)
  return an;
};
const hear = () => G.Wanderer.listenTo(analyser(), () => (player && !player.paused && !player.ended) || !!mic);
const title = (f) => f.name.replace(/\.[a-z0-9]+$/i, "").replace(/[_]+/g, " ");
function next() {
  const f = queue.shift(); if (!f) return;
  if (!player) {
    player = new Audio(); player.addEventListener("ended", next);
    const src = ctx.createMediaElementSource(player); src.connect(ctx.destination); src.connect(an);   // heard, and measured
  }
  if (url) URL.revokeObjectURL(url);
  player.src = url = URL.createObjectURL(f); player.play().catch(() => {});
  G.Wanderer.nowPlaying(title(f), queue.length ? queue.length + " more" : "");
}
const PWListen = {
  files(list) {
    const songs = [...list].filter((f) => /^audio\//.test(f.type) || /\.(mp3|ogg|oga|opus|flac|wav|m4a|aac|webm)$/i.test(f.name));
    if (!songs.length) return false;
    analyser(); if (ctx.state !== "running") ctx.resume();
    queue = songs; hear(); next(); return true;
  },
  async room(on) {
    if (!on) { if (mic) { mic.getTracks().forEach((t) => t.stop()); mic = null; } return true; }
    if (mic) return true;
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
      analyser(); if (ctx.state !== "running") await ctx.resume();
      ctx.createMediaStreamSource(mic).connect(an);   // (measured only: not passed on to the speakers)
      hear(); return true;
    } catch (e) { mic = null; if (G.PW && G.PW.say) G.PW.say(["Can't hear the room", "the browser gave no microphone"], 6000); return false; }
  },
  pick() {
    const i = document.createElement("input"); i.type = "file"; i.accept = "audio/*"; i.multiple = true;
    i.onchange = () => { if (i.files.length) PWListen.files(i.files); }; i.click();
  },
  get on() { return !!mic; },
};
// songs dropped anywhere on the window
addEventListener("dragover", (e) => { e.preventDefault(); });
addEventListener("drop", (e) => { e.preventDefault(); if (e.dataTransfer && e.dataTransfer.files.length) PWListen.files(e.dataTransfer.files); });
G.PWListen = PWListen;
})(typeof self !== "undefined" ? self : this);
