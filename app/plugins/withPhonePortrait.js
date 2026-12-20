// Phones stay upright (portrait). Big screens (tablets, open foldables: 600dp and wider) may turn,
// as Android 16 and Google Play expect. The lock is set in code instead of the app manifest,
// so Play does not see a fixed orientation. If the expected code is not found the build stops,
// so the lock can never be silently lost.
const { withMainActivity } = require('expo/config-plugins');
const MARK = '// wishfall: phones stay upright';
module.exports = (config) =>
  withMainActivity(config, (cfg) => {
    let s = cfg.modResults.contents;
    if (cfg.modResults.language !== 'kt') throw new Error('withPhonePortrait: MainActivity is not Kotlin');
    if (s.includes(MARK)) return cfg;
    const on = /override fun onCreate\(savedInstanceState: Bundle\?\) \{\n/;
    if (!on.test(s)) throw new Error('withPhonePortrait: onCreate not found in MainActivity');
    s = s.replace(on, (m) => m + '    wfLockPhone(resources.configuration.smallestScreenWidthDp)\n');
    if (/override fun onConfigurationChanged/.test(s)) throw new Error('withPhonePortrait: MainActivity already has onConfigurationChanged');
    const last = s.lastIndexOf('}');
    s = s.slice(0, last) +
      '\n  ' + MARK + '\n' +
      '  private fun wfLockPhone(sw: Int) {\n' +
      '    val want = if (sw in 1..599) android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT else android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED\n' +
      '    if (requestedOrientation != want) requestedOrientation = want\n' +
      '  }\n\n' +
      '  override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {\n' +
      '    super.onConfigurationChanged(newConfig)\n' +
      '    wfLockPhone(newConfig.smallestScreenWidthDp)\n' +
      '  }\n' +
      s.slice(last);
    cfg.modResults.contents = s;
    return cfg;
  });
