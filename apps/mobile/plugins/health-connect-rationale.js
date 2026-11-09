// Health Connect opens the app with an action, not a link, when the person taps
// Parabolic's privacy policy in its permission dialog:
//   androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE (through Android 13)
//   android.intent.action.VIEW_PERMISSION_USAGE       (Android 14 and later)
// react-native-health-connect already declares both in the manifest. Expo Router
// only reacts to links, so this plugin rewrites those two launches into a
// parabolic://health-connect link in MainActivity before React Native reads the
// intent. It reads no health data and adds no permission.
const { withMainActivity, createRunOncePlugin } = require('@expo/config-plugins');

const MARKER = 'parabolicHealthRationale';
const LINK = 'parabolic://health-connect';

const HELPER = `
  // Added by plugins/health-connect-rationale.js
  private fun ${MARKER}(intent: android.content.Intent?) {
    val action = intent?.action ?: return
    if (action == "androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE" ||
        action == "android.intent.action.VIEW_PERMISSION_USAGE") {
      intent.action = android.content.Intent.ACTION_VIEW
      intent.data = android.net.Uri.parse("${LINK}")
    }
  }

  override fun onNewIntent(intent: android.content.Intent) {
    ${MARKER}(intent)
    super.onNewIntent(intent)
  }
`;

/** Pure: returns MainActivity.kt source with the rewrite added once. */
function patchMainActivity(src) {
  if (src.includes(MARKER)) return src;
  const create = /(override fun onCreate\(savedInstanceState: Bundle\?\)\s*\{)/;
  if (!create.test(src)) {
    throw new Error('health-connect-rationale: MainActivity has no onCreate to patch');
  }
  let out = src.replace(create, `$1\n    ${MARKER}(intent)`);
  const end = out.lastIndexOf('}');
  out = out.slice(0, end) + HELPER + out.slice(end);
  return out;
}

const withRationale = (config) =>
  withMainActivity(config, (c) => {
    if (c.modResults.language !== 'kt') {
      throw new Error('health-connect-rationale: expected a Kotlin MainActivity');
    }
    c.modResults.contents = patchMainActivity(c.modResults.contents);
    return c;
  });

module.exports = createRunOncePlugin(withRationale, 'health-connect-rationale', '1.0.0');
module.exports.patchMainActivity = patchMainActivity;
