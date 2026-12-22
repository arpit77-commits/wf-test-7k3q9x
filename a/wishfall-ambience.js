// Wishfall space ambience: a soft, slowly changing drone made live in the phone (no audio file, nothing to download).
// Layers: a deep warm drone, a slow pad chord that breathes, faint "cosmic wind", and rare soft high chimes, all through a long reverb.
(function () {
  var LEVEL = 1.3;
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  function build(ctx, out) {
    var master = ctx.createGain(); master.gain.value = 0; master.connect(out);
    // long, smooth reverb made from decaying noise
    var rev = ctx.createConvolver(), len = Math.floor(ctx.sampleRate * 6), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (var c = 0; c < 2; c++) { var d = ir.getChannelData(c); for (var i = 0; i < len; i++) { d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); } }
    rev.buffer = ir;
    var wet = ctx.createGain(); wet.gain.value = 0.85; rev.connect(wet); wet.connect(master);
    var dry = ctx.createGain(); dry.gain.value = 0.35; dry.connect(master);
    function send(node) { node.connect(rev); node.connect(dry); }

    // 1. deep drone (A1 + E2), gently detuned, warm low-pass
    var droneF = ctx.createBiquadFilter(); droneF.type = 'lowpass'; droneF.frequency.value = 220; droneF.Q.value = 0.5;
    var droneG = ctx.createGain(); droneG.gain.value = 0.16; droneF.connect(droneG); send(droneG);
    [[55, -4], [55, 5], [82.41, -3], [110, 2]].forEach(function (p) {
      var o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = p[0]; o.detune.value = p[1];
      var g = ctx.createGain(); g.gain.value = p[0] > 100 ? 0.25 : 0.5; o.connect(g); g.connect(droneF); o.start();
    });
    // slow "breathing" of the drone
    var lfo = ctx.createOscillator(); lfo.frequency.value = 0.045; var lfoG = ctx.createGain(); lfoG.gain.value = 0.05;
    lfo.connect(lfoG); lfoG.connect(droneG.gain); lfo.start();

    // 2. cosmic wind: soft noise through a slowly moving band
    var nb = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate), nd = nb.getChannelData(0), last = 0;
    for (var j = 0; j < nd.length; j++) { var w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; nd[j] = last * 3.5; }
    var ns = ctx.createBufferSource(); ns.buffer = nb; ns.loop = true;
    var nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 420; nf.Q.value = 0.9;
    var ng = ctx.createGain(); ng.gain.value = 0.05; ns.connect(nf); nf.connect(ng); send(ng); ns.start();
    var wl = ctx.createOscillator(); wl.frequency.value = 0.02; var wlg = ctx.createGain(); wlg.gain.value = 260;
    wl.connect(wlg); wlg.connect(nf.frequency); wl.start();

    // 3. pad notes and 4. chimes are scheduled ahead in time
    var PAD = [110, 164.81, 220, 246.94, 277.18, 329.63, 369.99, 440];   // A-major add9 / 6 colours, all consonant
    var CHIME = [880, 987.77, 1108.73, 1318.51, 1479.98, 1760];
    var padF = ctx.createBiquadFilter(); padF.type = 'lowpass'; padF.frequency.value = 900; padF.Q.value = 0.3; send(padF);
    var nextPad = ctx.currentTime + 0.5, nextChime = ctx.currentTime + rnd(6, 12);
    function padNote(t) {
      var f = pick(PAD), dur = rnd(9, 16), peak = rnd(0.018, 0.032);
      var g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + dur * 0.45); g.gain.linearRampToValueAtTime(0, t + dur);
      g.connect(padF);
      [-7, 7].forEach(function (dt) { var o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = dt; o.connect(g); o.start(t); o.stop(t + dur + 0.1); });
    }
    function chime(t) {
      var f = pick(CHIME), g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(rnd(0.012, 0.02), t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 5);
      var o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(rev); o.start(t); o.stop(t + 5.1);
      var o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2.01; var g2 = ctx.createGain(); g2.gain.value = 0.25; o2.connect(g2); g2.connect(g); o2.start(t); o2.stop(t + 5.1);
    }
    function schedule(until) {
      while (nextPad < until) { padNote(nextPad); nextPad += rnd(2.5, 5); }
      while (nextChime < until) { chime(nextChime); nextChime += rnd(9, 22); }
    }
    return { master: master, schedule: schedule };
  }

  // Playback: the sound above is made ONCE, in the background (an offline render that runs on the audio
  // thread, not the screen's thread), into a 60 second loop with a smooth join. Then it is simply replayed.
  // Replaying a loop costs almost nothing, so slow phones no longer stutter or crackle while the 3D sky runs.
  var SR = 22050, LOOP = 60, XF = 4, PRE = 7;   // sample rate, loop length, join fade, warm-up (reverb fills in)
  var ctx = null, master = null, srcNode = null, loopBuf = null, making = false, on = false, failed = false;
  function makeLoop(done) {
    if (loopBuf || making || failed) return; making = true;
    try {
      var OC = window.OfflineAudioContext || window.webkitOfflineAudioContext, total = PRE + LOOP + XF;
      var oc = new OC(2, Math.floor(SR * total), SR), b = build(oc, oc.destination);
      b.master.gain.setValueAtTime(LEVEL, 0); b.schedule(total);
      var p = oc.startRendering(), fin = function (raw) {
        try {
          var n = Math.floor(SR * LOOP), f = Math.floor(SR * XF), p0 = Math.floor(SR * PRE), out = ctx.createBuffer(2, n, SR);
          for (var c = 0; c < 2; c++) {
            var src = raw.getChannelData(c), dst = out.getChannelData(c);
            for (var i = 0; i < n; i++) dst[i] = src[p0 + i];
            // the end of the loop flows into the start: blend the first seconds with what came right after the end
            for (var j = 0; j < f; j++) { var t = j / f; dst[j] = src[p0 + j] * Math.sqrt(t) + src[p0 + n + j] * Math.sqrt(1 - t); }
          }
          // same loudness every time (the notes are random): match the original level, never above 0.8 peak
          var ss = 0, pk = 0, m = 0;
          for (var c2 = 0; c2 < 2; c2++) { var d2 = out.getChannelData(c2); for (var k = 0; k < n; k++) { var v = Math.abs(d2[k]); ss += v * v; if (v > pk) pk = v; m++; } }
          var rms = Math.sqrt(ss / Math.max(1, m)), gn = rms > 0 ? Math.min(0.085 / rms, 0.8 / Math.max(pk, 1e-6)) : 1;
          if (Math.abs(gn - 1) > 0.01) for (var c3 = 0; c3 < 2; c3++) { var d3 = out.getChannelData(c3); for (var q = 0; q < n; q++) d3[q] *= gn; }
          loopBuf = out;
        } catch (e) { failed = true; }
        making = false; done();
      };
      if (p && p.then) p.then(fin, function () { making = false; failed = true; }); else oc.oncomplete = function (e) { fin(e.renderedBuffer); };
    } catch (e) { making = false; failed = true; }
  }
  function play() {
    if (!on || !loopBuf || !ctx) return;
    try {
      if (!srcNode) { srcNode = ctx.createBufferSource(); srcNode.buffer = loopBuf; srcNode.loop = true; srcNode.connect(master); srcNode.start(); }
      if (ctx.state === 'suspended') ctx.resume();
      var t = ctx.currentTime; master.gain.cancelScheduledValues(t); master.gain.setValueAtTime(master.gain.value, t); master.gain.linearRampToValueAtTime(1, t + 4);
    } catch (e) {}
  }
  function start(retry) {
    if (on) { if (retry && ctx && ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} } return; }
    on = true;
    try {
      if (!ctx) {
        var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
        try { ctx = new AC({ latencyHint: 'playback' }); } catch (e) { ctx = new AC(); }   // bigger sound buffer: steadier on slow phones
        master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') ctx.resume();
      if (loopBuf) play(); else makeLoop(play);
    } catch (e) {}
  }
  function stop(fast) {
    if (!on) return; on = false;
    try {
      var t = ctx.currentTime; master.gain.cancelScheduledValues(t); master.gain.setValueAtTime(master.gain.value, t); master.gain.linearRampToValueAtTime(0, t + (fast ? 0.3 : 1.5));
      setTimeout(function () { if (!on && ctx && ctx.state === 'running') ctx.suspend(); }, fast ? 400 : 1700);
    } catch (e) {}
  }
  // offline render for previews and tests
  function render(seconds) {
    var OC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    var oc = new OC(2, Math.floor(44100 * seconds), 44100), b = build(oc, oc.destination);
    b.master.gain.setValueAtTime(0, 0); b.master.gain.linearRampToValueAtTime(LEVEL, 4); b.master.gain.setValueAtTime(LEVEL, seconds - 4); b.master.gain.linearRampToValueAtTime(0, seconds);
    b.schedule(seconds);
    return oc.startRendering();
  }
  window.WishfallAmbience = { start: start, stop: stop, isOn: function () { return on; }, render: render, _loop: function () { return loopBuf; } };
})();
