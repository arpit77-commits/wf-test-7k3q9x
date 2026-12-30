import React, { useEffect, useRef, useState, useCallback } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet, Platform, BackHandler, Linking, AppState, Share, PermissionsAndroid } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import * as Notifications from 'expo-notifications';
import * as Location from 'expo-location';
import * as Device from 'expo-device';
import * as IntentLauncher from 'expo-intent-launcher';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFonts, Outfit_300Light, Outfit_400Regular, Outfit_500Medium, Outfit_600SemiBold } from '@expo-google-fonts/outfit';
import { startCompass, stopCompass, setCompassPlace } from './src/compass';
// phones with less memory (same rule as the pages' lightest quality level)
const MEM_GB = (Number(Device.totalMemory) || 0) / 1073741824;
const SLOW = MEM_GB > 0 && MEM_GB < 4.5;

// Test option: a web address here loads the pages from the web instead of from inside the app.
// Keep '' for real use (pages load from inside the app).
const TEST_URL = '';
const LAUNCH = Date.now();
const HOME = TEST_URL || 'file:///android_asset/www/shell.html';
const CHANNEL = 'sky-alerts';
const TEST_CH = 'wf-test';
const TEST_ID = 'wf-test-alert';
const PKG = 'package:app.wishfall.test';
const SPACE = '#04060f';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

// Location: the app asks only for APPROXIMATE (town-level) location. That is all the sky needs,
// and it is what Google Play asks apps to use when precise location is not needed.
const COARSE = PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION;
const locAllowed = async () => { try { return await PermissionsAndroid.check(COARSE); } catch (e) { return false; } };
// 'granted', 'denied', or 'blocked' (after two "Don't allow" taps Android stops showing the popup: only the
// app's settings page can turn location back on)
const askLocPermR = async () => {
  try {
    const r = await PermissionsAndroid.request(COARSE);
    if (r === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) { AsyncStorage.setItem('wf_loc_never', '1').catch(() => {}); return 'blocked'; }
    if (r === PermissionsAndroid.RESULTS.GRANTED) { AsyncStorage.removeItem('wf_loc_never').catch(() => {}); return 'granted'; }
    return 'denied';
  } catch (e) { return 'denied'; }
};
const askLocPerm = async () => (await askLocPermR()) === 'granted';
const wait = (ms, v) => new Promise((r) => setTimeout(() => r(v), ms));

const F = { l: 'Outfit_300Light', r: 'Outfit_400Regular', m: 'Outfit_500Medium', s: 'Outfit_600SemiBold' };

/* ---------------- first-run setup ---------------- */
function Step({ n, title, text, label, onPress, done, strong }) {
  return (
    <View style={s.card}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={[s.num, done && { backgroundColor: '#7ee7c7', borderColor: '#7ee7c7' }]}>
          <Text style={[s.numTxt, done && { color: '#06110d' }]}>{done ? '✓' : n}</Text>
        </View>
        <Text style={s.cardTitle}>{title}</Text>
      </View>
      <Text style={s.cardText}>{text}</Text>
      <Pressable onPress={onPress} style={({ pressed }) => [s.btn, strong && s.btnStrong, pressed && { opacity: 0.7 }]}>
        <Text style={[s.btnTxt, strong && { color: '#0b0e1d' }]}>{label}</Text>
      </Pressable>
    </View>
  );
}

// One "session" = one start of the app. A place picked by hand lasts only for the session it was picked in;
// the next start goes back to the phone's real location and asks for location access again if it is off.
const SESSION = String(Date.now());
let setupShownThisSession = false;

function Setup({ onDone }) {
  const insets = useSafeAreaInsets();
  const [notif, setNotif] = useState(false);
  const [loc, setLoc] = useState(false);
  const [exactSeen, setExactSeen] = useState(false);
  const [batSeen, setBatSeen] = useState(false);
  const brand = String(Device.manufacturer || '').toLowerCase();
  const api = Device.platformApiLevel || 0;
  const refresh = useCallback(async () => {
    try { setNotif((await Notifications.getPermissionsAsync()).status === 'granted'); } catch (e) {}
    setLoc(await locAllowed());
  }, []);
  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') refresh(); });
    return () => sub.remove();
  }, [refresh]);
  const askNotif = async () => {
    if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync(CHANNEL, { name: 'Sky alerts', importance: Notifications.AndroidImportance.HIGH, vibrationPattern: [0, 200, 100, 200], lightColor: '#cfdbff' });
    const r = await Notifications.requestPermissionsAsync(); setNotif(r.status === 'granted');
    if (r.status !== 'granted') Linking.openSettings();
  };
  // blocked (refused twice before): the popup can no longer show, so open Wishfall's settings page instead
  const askLoc = async () => { const r = await askLocPermR(); setLoc(r === 'granted'); if (r === 'blocked') Linking.openSettings(); };
  const open = async (action, data) => { try { await IntentLauncher.startActivityAsync(action, data ? { data } : {}); } catch (e) { Linking.openSettings(); } };
  const exact = async () => { setExactSeen(true); if (api < 31) return; await open('android.settings.REQUEST_SCHEDULE_EXACT_ALARM', PKG); };
  const battery = async () => { setBatSeen(true); await open('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS'); };
  const hint = /xiaomi|redmi|poco/.test(brand) ? 'On Xiaomi, Redmi and POCO phones also turn Autostart ON for Wishfall (Settings, Apps, Manage apps, Wishfall).'
    : /oppo|realme|oneplus/.test(brand) ? 'On Oppo, Realme and OnePlus phones also allow Auto launch and background activity in the app info page.'
    : /vivo|iqoo/.test(brand) ? 'On Vivo and iQOO phones also allow Autostart and high background power use in the app info page.'
    : /samsung/.test(brand) ? 'On Samsung phones make sure Wishfall is not listed under Sleeping apps or Deep sleeping apps (Settings, Battery).'
    : /huawei|honor/.test(brand) ? 'On Huawei and Honor phones open App launch, switch Wishfall to Manage manually, and allow all three options.'
    : /tecno|infinix|itel/.test(brand) ? 'On Tecno, Infinix and itel phones also allow Auto-start in Phone Master, and set battery to No restriction.'
    : 'Some phone makers also stop apps in the background. If alerts are late, look for an Autostart or Background activity setting for Wishfall.';
  return (
    <View style={{ flex: 1, backgroundColor: SPACE }}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 28, paddingBottom: insets.bottom + 28, paddingHorizontal: 24 }}>
        <Text style={s.h1}>Four quick steps</Text>
        <Text style={s.p}>So Wishfall can tell you about the sky exactly when it matters, even with the phone locked. You only do this once.</Text>
        <Step n="1" title="Allow alerts" text="Lets us tell you the evening before a meteor shower, eclipse or Moon event." label={notif ? 'Allowed' : 'Allow notifications'} done={notif} strong={!notif} onPress={askNotif} />
        <Step n="2" title="On time, not late" text={api >= 31 ? 'Android delays alerts by minutes unless you allow exact alarms. Switch it ON for Wishfall.' : 'This phone already allows exact alerts.'} label={api >= 31 ? (exactSeen ? 'Open again' : 'Open exact alarm setting') : 'Already allowed'} done={api < 31 || exactSeen} strong={api >= 31 && !exactSeen} onPress={exact} />
        <Step n="3" title="Keep running at night" text={'Choose Wishfall and set it to Unrestricted or Don\'t optimise, so the phone does not put it to sleep. ' + hint} label={batSeen ? 'Open again' : 'Open battery setting'} done={batSeen} strong={!batSeen} onPress={battery} />
        <Step n="4" title="Your sky, your place" text="Your location gives the real Moon, planets and rise times for where you stand. It is never sent to us." label={loc ? 'Allowed' : 'Allow location'} done={loc} strong={!loc} onPress={askLoc} />
        <Pressable onPress={onDone} style={({ pressed }) => [s.btn, s.btnStrong, { marginTop: 8 }, pressed && { opacity: 0.7 }]}>
          <Text style={[s.btnTxt, { color: '#0b0e1d' }]}>Open Wishfall</Text>
        </Pressable>
        <Text style={[s.p, { marginTop: 14, textAlign: 'center', fontSize: 13 }]}>You can skip any step and do it later in your phone's settings.</Text>
      </ScrollView>
    </View>
  );
}

/* ---------------- the app: your designed pages ---------------- */
function Shell() {
  const insets = useSafeAreaInsets();
  const web = useRef(null);
  const stopCmp = useRef(null);
  const pending = useRef(null);
  const loaded = useRef(false);
  const shellReady = useRef(false);
  const tapSeen = useRef('');
  const lastSig = useRef('');
  const [box, setBox] = useState(null);
  const [boot, setBoot] = useState(null);
  const locBusy = useRef(false);
  const locAt = useRef(0);
  const sessAsked = useRef(false);
  useEffect(() => { AsyncStorage.getItem('wf_last_obs').then((v) => setBoot(v || '')).catch(() => setBoot('')); }, []);
  const [err, setErr] = useState(null);
  // last lines of what happened, for the "Share a report" button
  const logs = useRef([]); const crashes = useRef(0);
  const note = useCallback((t) => { console.log('WFLOG ' + t); logs.current.push(new Date().toISOString().slice(11, 19) + ' ' + String(t).slice(0, 300)); if (logs.current.length > 40) logs.current.shift(); }, []);
  const shareReport = useCallback((extra) => { Share.share({ message: 'Wishfall report (app ' + PKG.replace('package:', '') + ', Android ' + Platform.Version + ', ' + (Device.manufacturer || '') + ' ' + (Device.modelName || '') + ', ' + Math.round((Number(Device.totalMemory) || 0) / 1073741824) + ' GB, renderer crashes ' + crashes.current + ')\n' + (extra ? String(extra) + '\n' : '') + logs.current.join('\n') }).catch(() => {}); }, []);
  const [wk, setWk] = useState(0);
  const wkRef = useRef(0); wkRef.current = wk;

  const run = useCallback((js) => { if (web.current && js) web.current.injectJavaScript(js); }, []);

  // compass for the live sky: only while a screen asks for it AND the app is on screen
  const wantSens = useRef(false);
  const lastOri = useRef(0);
  const pendForce = useRef(false);
  const pushRef = useRef(null);
  const sensors = useCallback(async (on) => {
    wantSens.current = !!on;
    stopCompass(); stopCmp.current = null;
    if (!on || AppState.currentState !== 'active') return;
    stopCmp.current = await startCompass(
      (x, y, z) => {
        // phones with less memory draw the sky at about 30 frames a second: sending the direction more often than that only adds work
        const now = Date.now(); if (SLOW && now - lastOri.current < 33) return; lastOri.current = now;
        run('window.__ori&&window.__ori(' + x.toFixed(5) + ',' + y.toFixed(5) + ',' + z.toFixed(5) + ');true;');
      },
      (st) => run('window.__oriCal&&window.__oriCal(' + JSON.stringify(st) + ');true;'));
  }, [run]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') { if (wantSens.current) sensors(true); }
      else { stopCompass(); stopCmp.current = null; }
    });
    return () => sub.remove();
  }, [sensors]);

  const schedule = useCallback(async (list) => {
    try {
      const p = await Notifications.getPermissionsAsync(); if (p.status !== 'granted') return;
      const sig = list.map((a) => a.id + ':' + a.at).join('|'); if (sig === lastSig.current) return; lastSig.current = sig;
      try { const cur = await Notifications.getAllScheduledNotificationsAsync(); for (const c of cur) { if (c.identifier !== TEST_ID) await Notifications.cancelScheduledNotificationAsync(c.identifier); } } catch (e) {}
      for (const a of list) {
        if (a.at < Date.now() + 30000) continue;
        try {
          await Notifications.scheduleNotificationAsync({
            content: { title: a.title, body: a.body || '', data: { js: a.js }, sound: true },
            trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(a.at), channelId: CHANNEL },
          });
        } catch (e) {}
      }
    } catch (e) {}
  }, []);

  const testAlert = useCallback(async () => {
    const reply = (o) => run('window.__wfTest=' + JSON.stringify(Object.assign({ t: Date.now() }, o)) + ';true;');
    try {
      let p = await Notifications.getPermissionsAsync();
      if (p.status !== 'granted') p = await Notifications.requestPermissionsAsync();
      if (p.status !== 'granted') return reply({ ok: false, err: 'perm' });
      if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync(TEST_CH, { name: 'Test alert', importance: Notifications.AndroidImportance.MAX, vibrationPattern: [0, 250, 150, 250], lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC, enableVibrate: true, showBadge: false });
      try { await Notifications.cancelScheduledNotificationAsync(TEST_ID); } catch (e) {}
      const at = Date.now() + 120000;
      await Notifications.scheduleNotificationAsync({
        identifier: TEST_ID,
        content: { title: 'Wishfall test alert', body: 'This is your 2-minute test. Alerts are working on this phone.', sound: true, priority: Notifications.AndroidNotificationPriority.MAX, data: { js: "(window.__shellGo||function(){})('Alerts.dc.html');true;" } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(at), channelId: TEST_CH },
      });
      reply({ ok: true, at: at });
    } catch (e) { reply({ ok: false, err: String(e && e.message || e) }); }
  }, [run]);

  // Real location comes from Android itself (web pages inside the app cannot use GPS reliably).
  // force = the person tapped "Use my phone's location"; start = the first check of a session.
  // The answer goes back to the page with a reason when there is no position:
  // 'blocked' (permission refused for good: needs the settings page), 'denied', 'off' (phone location switched off), 'nofix'.
  const pushLoc = useCallback(async (force, start) => {
    if (locBusy.current) { if (force) pendForce.current = true; return; }   // a tap while a check runs is not lost: it runs right after
    if (!force && Date.now() - locAt.current < 20 * 60000) return;
    locBusy.current = true;
    let res = null, allowed = false, why = '';
    try {
      allowed = await locAllowed();
      // ask at the start of every session (not right after the first-run setup, which has just asked)
      if (!allowed && (force || (start && !setupShownThisSession && (await AsyncStorage.getItem('wf_loc_never')) !== '1'))) {
        const r = await askLocPermR(); allowed = r === 'granted'; if (r === 'blocked') why = 'blocked';
      }
      if (!allowed && !why) why = 'denied';
      note('location: ' + (allowed ? 'allowed' : 'not allowed' + (why ? ' (' + why + ')' : '')));
      if (allowed) {
        let pos = null;
        try { pos = await Location.getLastKnownPositionAsync({ maxAge: 30 * 60000 }); } catch (e) {}
        if (!pos || force) {
          // Google's "turn on device location" popup may show only at the start of a session or when the person taps
          // the button (never on the quiet refresh when coming back to the app, else it would keep coming back).
          // The time the person takes to answer it is NOT counted as searching time.
          if (force || start) {
            const ok = await Promise.race([Location.enableNetworkProviderAsync().then(() => true, () => false), wait(90000, null)]);
            if (ok === false) note('location: turn-on popup declined or not possible');
          }
          let on = true; try { on = await Location.hasServicesEnabledAsync(); } catch (e) {}
          if (!on) why = 'off';
          else {
            try { pos = await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced, mayShowUserSettingsDialog: false }), wait(20000, null)]) || pos; } catch (e) {}
            if (!pos) { try { pos = await Location.getLastKnownPositionAsync({}); } catch (e) {} }   // any age is better than nothing
          }
        }
        if (pos) {
          let name = 'Your location';
          try {
            const g = await Promise.race([Location.reverseGeocodeAsync({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }), wait(4000, null)]);
            const a = g && g[0]; if (a) name = a.city || a.district || a.subregion || a.region || name;
          } catch (e) {}
          res = { lat: Math.round(pos.coords.latitude * 1e4) / 1e4, lon: Math.round(pos.coords.longitude * 1e4) / 1e4, name, real: true };
          locAt.current = Date.now(); why = '';
          setCompassPlace(res.lat, res.lon);
          AsyncStorage.setItem('wf_last_obs', JSON.stringify(res)).catch(() => {});
        } else if (!why) why = 'nofix';
        note('location: ' + (res ? 'got a position' : 'no position (' + why + ')'));
      }
    } catch (e) { if (!why) why = 'nofix'; }
    locBusy.current = false;
    const again = pendForce.current; pendForce.current = false;
    // answer the waiting button now only if there is a position, or if no tapped check is about to run
    const answer = !!res || !again;
    run('(function(){try{var n=' + JSON.stringify(res) + ',why=' + JSON.stringify(why) + ',f=' + (force ? 'true' : 'false') + ';if(n){var o=null;try{o=JSON.parse(localStorage.getItem("wf_obs")||"null");}catch(e){}if(f||!o||!o.manual){var same=o&&!o.manual&&Math.abs(o.lat-n.lat)<0.02&&Math.abs(o.lon-n.lon)<0.02&&o.name===n.name;if(f||!same){localStorage.setItem("wf_obs",JSON.stringify(n));if(f&&window.__wfObsChanged)window.__wfObsChanged();else window.dispatchEvent(new Event("wf-obs"));}}}' + (answer ? 'if(window.__wfGpsCb){var c=window.__wfGpsCb;window.__wfGpsCb=null;c(n,why);}' : '') + '}catch(e){}})();true;');
    // location is off at the start of a session: open the place search so the person can pick their town
    if (start && !allowed) run('window.__wfAskPlace&&window.__wfAskPlace();true;');
    if (again) setTimeout(() => { if (pushRef.current) pushRef.current(true); }, 50);
  }, [run, note]);
  pushRef.current = pushLoc;

  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      // tell the pages the app went to the background / came back (the Sky page stops or resumes its sound)
      if (loaded.current) run('window.__wfAppState&&window.__wfAppState(' + JSON.stringify(st) + ');true;');
      if (st === 'active' && loaded.current) pushLoc(false);
    });
    return () => sub.remove();
  }, [pushLoc, run]);

  // An alert was tapped: open what it points to, once, and only when the app shell is ready.
  const onTap = useCallback(async (resp) => {
    const n = resp && resp.notification; const js = n && n.request.content.data && n.request.content.data.js;
    if (!js) return;
    const key = n.request.identifier + ':' + n.date;
    if (tapSeen.current === key) return;
    try { if ((await AsyncStorage.getItem('wf_last_tap')) === key) return; } catch (e) {}
    tapSeen.current = key; AsyncStorage.setItem('wf_last_tap', key).catch(() => {});
    if (Date.now() - (n.date || Date.now()) > 24 * 3600000) return; // an old alert from long ago: just open the app
    if (shellReady.current) run(js); else pending.current = js;
  }, [run]);

  useEffect(() => {
    if (Platform.OS === 'android') Notifications.setNotificationChannelAsync(CHANNEL, { name: 'Sky alerts', importance: Notifications.AndroidImportance.HIGH, vibrationPattern: [0, 200, 100, 200], lightColor: '#cfdbff' }).catch(() => {});
    Notifications.getLastNotificationResponseAsync().then((r) => { if (r) onTap(r); }).catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(onTap);
    const bh = BackHandler.addEventListener('hardwareBackPress', () => { run('window.__shellBack&&window.__shellBack();true;'); return true; });
    return () => { sub.remove(); bh.remove(); if (stopCmp.current) stopCmp.current(); };
  }, [onTap, run]);

  const onMessage = (e) => {
    let m; try { m = JSON.parse(e.nativeEvent.data); } catch (er) { return; }
    if (m.t === 'sensors') { if (m.obs && isFinite(m.obs.lat) && isFinite(m.obs.lon)) setCompassPlace(m.obs.lat, m.obs.lon); sensors(!!m.on); }
    else if (m.t === 'alerts') schedule(m.list || []);
    else if (m.t === 'testAlert') testAlert();
    else if (m.t === 'gps') pushLoc(true);
    else if (m.t === 'appSettings') Linking.openSettings().catch(() => {});
    else if (m.t === 'exit') BackHandler.exitApp();
    else if (m.t === 'log') note(m.s);
    else if (m.t === 'share') shareReport(m.s);
    else if (m.t === 'shell') { shellReady.current = true; if (pending.current) { const j = pending.current; pending.current = null; setTimeout(() => run(j), 300); } }
  };

    return (
    <View style={{ flex: 1, backgroundColor: SPACE, paddingTop: insets.top, paddingBottom: insets.bottom }}>
      <StatusBar style="light" />
      <View style={{ flex: 1 }} onLayout={(e) => { const { width, height } = e.nativeEvent.layout; if (!box || Math.abs(box.w - width) > 1 || Math.abs(box.h - height) > 1) setBox({ w: width, h: height }); }}>
        {box && boot !== null ? (
          <WebView
            key={wk}
            ref={web}
            style={{ flex: 1, backgroundColor: SPACE }}
            source={{ uri: TEST_URL ? HOME + '?t=' + LAUNCH : HOME }}
            originWhitelist={['*']}
            cacheMode="LOAD_DEFAULT"
            javaScriptEnabled
            domStorageEnabled
            allowFileAccess
            allowFileAccessFromFileURLs
            allowUniversalAccessFromFileURLs
            geolocationEnabled
            mixedContentMode="always"
            overScrollMode="never"
            androidLayerType="hardware"
            textZoom={100}
            forceDarkOn={false}
            webviewDebuggingEnabled={PKG.endsWith('.test')}
            setBuiltInZoomControls={false}
            setDisplayZoomControls={false}
            setSupportMultipleWindows={false}
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            injectedJavaScriptBeforeContentLoaded={'window.__WF_MEM=' + (Number(Device.totalMemory) || 0) + ';' + 'try{var _o=JSON.parse(localStorage.getItem("wf_obs")||"null");var _n=localStorage.getItem("wf_sess")!=="' + SESSION + '";if(_n)localStorage.setItem("wf_sess","' + SESSION + '");if(!_o||!_o.manual||_n){' + (boot ? 'localStorage.setItem("wf_obs",' + JSON.stringify(boot) + ');' : 'if(_o&&_o.manual)localStorage.removeItem("wf_obs");') + '}}catch(e){}' + 'true;'}
            onMessage={onMessage}
            onLoadStart={(e) => { shellReady.current = false; note('native loadStart ' + e.nativeEvent.url); }}
            onLoadEnd={(e) => { note('native loadEnd ' + e.nativeEvent.url); loaded.current = true; const first = !sessAsked.current; sessAsked.current = true; setTimeout(() => pushLoc(false, first), 1200); const k0 = wkRef.current; setTimeout(() => { if (!shellReady.current && wkRef.current === k0) { note('shell never started'); setErr('stuck'); } }, 15000); }}
            onError={(e) => { note('native error ' + JSON.stringify(e.nativeEvent)); setErr('load'); }}
            onHttpError={() => setErr('load')}
            onRenderProcessGone={(e) => { crashes.current++; note('renderer gone ' + JSON.stringify((e && e.nativeEvent) || {})); if (crashes.current > 3) { setErr('crash'); return; } loaded.current = false; shellReady.current = false; lastSig.current = ''; setErr(null); setWk((k) => k + 1); }}
            onContentProcessDidTerminate={() => { loaded.current = false; lastSig.current = ''; setWk((k) => k + 1); }}
            onShouldStartLoadWithRequest={(r) => {
              if (/^(file|about|blob|data):/.test(r.url)) return true;
              if (TEST_URL && r.url.indexOf(TEST_URL.replace(/shell\.html$/, '')) === 0) return true;
              if (/^https?:/.test(r.url)) { Linking.openURL(r.url).catch(() => {}); return false; }
              return true;
            }}
          />
        ) : null}
        {err ? <View style={s.err}><Pressable onPress={() => { setErr(null); crashes.current = 0; setWk((k) => k + 1); }}><Text style={s.errTxt}>Wishfall could not open this screen. Tap here to try again.</Text></Pressable><Pressable onPress={() => shareReport('native: ' + err)} style={{ marginTop: 10 }}><Text style={[s.errTxt, { textDecorationLine: 'underline' }]}>Share a report with the developer</Text></Pressable></View> : null}
      </View>
    </View>
  );
}

export default function App() {
  const [fontsReady] = useFonts({ Outfit_300Light, Outfit_400Regular, Outfit_500Medium, Outfit_600SemiBold });
  const [setup, setSetup] = useState(null);
  useEffect(() => { AsyncStorage.getItem('wf_setup_done').then((v) => { if (v !== '1') setupShownThisSession = true; setSetup(v !== '1'); }).catch(() => setSetup(false)); }, []);
  if (setup === null || !fontsReady) return <View style={{ flex: 1, backgroundColor: SPACE }} />;
  return (
    <SafeAreaProvider>
      {setup ? <Setup onDone={() => { AsyncStorage.setItem('wf_setup_done', '1').catch(() => {}); setSetup(false); }} /> : <Shell />}
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  h1: { color: '#fff', fontSize: 32, lineHeight: 40, fontFamily: F.s, letterSpacing: -0.5 },
  p: { color: 'rgba(255,255,255,.78)', fontSize: 15, lineHeight: 22, fontFamily: F.l, marginTop: 8, marginBottom: 20 },
  card: { backgroundColor: 'rgba(22,26,42,.8)', borderColor: 'rgba(255,255,255,.17)', borderWidth: 1, borderRadius: 24, padding: 16, marginBottom: 12 },
  cardTitle: { color: '#fff', fontSize: 18, fontFamily: F.m, flex: 1 },
  cardText: { color: 'rgba(255,255,255,.78)', fontSize: 14, lineHeight: 21, fontFamily: F.l, marginTop: 10, marginBottom: 14 },
  num: { width: 30, height: 30, borderRadius: 15, borderWidth: 1, borderColor: 'rgba(255,255,255,.3)', alignItems: 'center', justifyContent: 'center' },
  numTxt: { color: '#fff', fontSize: 14, fontFamily: F.m },
  btn: { minHeight: 52, borderRadius: 26, borderWidth: 1, borderColor: 'rgba(255,255,255,.25)', backgroundColor: 'rgba(255,255,255,.08)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  btnStrong: { backgroundColor: '#fff', borderColor: '#fff' },
  btnTxt: { color: '#fff', fontSize: 16, fontFamily: F.m, textAlign: 'center' },
  err: { position: 'absolute', left: 16, right: 16, bottom: 16, padding: 12, borderRadius: 16, backgroundColor: 'rgba(40,10,16,.9)' },
  errTxt: { color: '#ffb3bd', fontSize: 13, fontFamily: F.r },
});
