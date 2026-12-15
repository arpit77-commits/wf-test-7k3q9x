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

  var ctx = null, g = null, timer = null, on = false;
  function start(retry) {
    if (on) { if (retry && ctx && ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} } return; }
    on = true;
    try {
      if (!ctx) { var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; ctx = new AC(); g = build(ctx, ctx.destination); }
      if (ctx.state === 'suspended') ctx.resume();
      var t = ctx.currentTime; g.master.gain.cancelScheduledValues(t); g.master.gain.setValueAtTime(g.master.gain.value, t); g.master.gain.linearRampToValueAtTime(LEVEL, t + 4);
      g.schedule(t + 12); clearInterval(timer); timer = setInterval(function () { g.schedule(ctx.currentTime + 12); }, 4000);
    } catch (e) {}
  }
  function stop(fast) {
    if (!on) return; on = false;
    try {
      var t = ctx.currentTime; g.master.gain.cancelScheduledValues(t); g.master.gain.setValueAtTime(g.master.gain.value, t); g.master.gain.linearRampToValueAtTime(0, t + (fast ? 0.3 : 1.5));
      clearInterval(timer); timer = null;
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
  window.WishfallAmbience = { start: start, stop: stop, isOn: function () { return on; }, render: render };
})();
