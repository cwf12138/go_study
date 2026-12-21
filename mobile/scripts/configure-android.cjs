const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..'), android = path.join(root, 'android');
if (!fs.existsSync(path.join(android, 'app/src/main/AndroidManifest.xml'))) throw Error('先执行 npm run android:init 创建 Android 工程。');
const java = path.join(android, 'app/src/main/java/app/daynest/personal'), xml = path.join(android, 'app/src/main/res/xml');
fs.mkdirSync(java, { recursive: true }); fs.mkdirSync(xml, { recursive: true });
for (const file of ['MainActivity.java', 'DaynestFilesPlugin.java', 'DaynestRemindersPlugin.java', 'CalendarReminderReceiver.java', 'DaynestGentlePlugin.java', 'GentleReminderReceiver.java', 'GentleTimerService.java', 'GentleReminderSchedule.java', 'DaynestBrowsersPlugin.java', 'DaynestSpeechPlugin.java']) fs.copyFileSync(path.join(root, 'native', file), path.join(java, file));
fs.copyFileSync(path.join(root, 'native/network_security_config.xml'), path.join(xml, 'network_security_config.xml'));
fs.copyFileSync(path.join(root, 'native/daynest_icon.xml'), path.join(android, 'app/src/main/res/drawable/daynest_icon.xml'));
const manifest = path.join(android, 'app/src/main/AndroidManifest.xml');
let content = fs.readFileSync(manifest, 'utf8');
if (!content.includes('android.intent.category.APP_BROWSER')) {
  const browserQuery = '        <intent>\n            <action android:name="android.intent.action.MAIN" />\n            <category android:name="android.intent.category.APP_BROWSER" />\n        </intent>\n';
  content = content.includes('</queries>') ? content.replace('</queries>', browserQuery + '    </queries>') :
    content.replace('<application', '<queries>\n' + browserQuery + '    </queries>\n\n    <application');
}
if (!content.includes('android.intent.action.TTS_SERVICE')) {
  content = content.replace(/ *<\/queries>/, '        <intent>\n            <action android:name="android.intent.action.TTS_SERVICE" />\n        </intent>\n    </queries>');
}
content = content.replace(/android:allowBackup="[^"]*"/, 'android:allowBackup="false"');
content = content.replace(/android:icon="[^"]*"/, 'android:icon="@drawable/daynest_icon"').replace(/android:roundIcon="[^"]*"/, 'android:roundIcon="@drawable/daynest_icon"');
if (!content.includes('android:networkSecurityConfig=')) content = content.replace('<application', '<application android:networkSecurityConfig="@xml/network_security_config"');
if (!content.includes('android:windowSoftInputMode=')) content = content.replace('android:launchMode="singleTask"', 'android:launchMode="singleTask"\n            android:windowSoftInputMode="adjustResize"');
if (!content.includes('android:name=".MallMapActivity"')) content = content.replace('</application>', `    <activity android:name=".MallMapActivity" android:exported="false" android:theme="@style/AppTheme.NoActionBar" />
    </application>`);
if (!content.includes('android:name="com.amap.api.location.APSService"')) content = content.replace('</application>', `    <service android:name="com.amap.api.location.APSService" android:exported="false" />
    </application>`);
// Weather and quick check-ins request foreground location on demand.
for (const permission of ['ACCESS_COARSE_LOCATION','ACCESS_FINE_LOCATION']) {
  if (!content.includes('android.permission.'+permission)) content = content.replace('</manifest>', '    <uses-permission android:name="android.permission.'+permission+'" />\n</manifest>');
}
content = content.replace(/^\s*<uses-permission android:name="android\.permission\.PACKAGE_USAGE_STATS" \/>\r?\n/m, '\n');
for (const permission of ['POST_NOTIFICATIONS', 'RECEIVE_BOOT_COMPLETED', 'SCHEDULE_EXACT_ALARM', 'VIBRATE']) {
  if (!content.includes('android.permission.' + permission)) content = content.replace('</manifest>', '    <uses-permission android:name="android.permission.' + permission + '" />\n</manifest>');
}
if (!content.includes('android:name=".CalendarReminderReceiver"')) content = content.replace('</application>', `    <receiver android:name=".CalendarReminderReceiver" android:exported="false">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
                <action android:name="android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED" />
            </intent-filter>
        </receiver>
    </application>`);
if (!content.includes('android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED')) {
  content = content.replace('<action android:name="android.intent.action.MY_PACKAGE_REPLACED" />', '<action android:name="android.intent.action.MY_PACKAGE_REPLACED" />\n                <action android:name="android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED" />');
}
if (!content.includes('android:name=".GentleReminderReceiver"')) content = content.replace('</application>', `    <receiver android:name=".GentleReminderReceiver" android:exported="false">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
                <action android:name="android.intent.action.TIME_SET" />
                <action android:name="android.intent.action.TIMEZONE_CHANGED" />
                <action android:name="android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED" />
            </intent-filter>
        </receiver>
    </application>`);
content = content.replace(/<receiver android:name="\.GentleReminderReceiver"[\s\S]*?<\/receiver>/, receiver =>
  receiver.includes('SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED') ? receiver : receiver.replace('</intent-filter>',
    '    <action android:name="android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED" />\n            </intent-filter>'));
if (!content.includes('android:name=".GentleReminderReceiver$Recovery"')) content = content.replace('</application>', `    <service android:name=".GentleReminderReceiver$Recovery" android:permission="android.permission.BIND_JOB_SERVICE" android:exported="true" />
    </application>`);
for (const permission of ['FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_SPECIAL_USE']) {
  if (!content.includes('android.permission.' + permission + '"')) content = content.replace('</manifest>', '    <uses-permission android:name="android.permission.'+permission+'" />\n</manifest>');
}
if (!content.includes('android:name=".GentleTimerService"')) content = content.replace('</application>', `    <service android:name=".GentleTimerService" android:exported="false" android:stopWithTask="false" android:foregroundServiceType="specialUse">
            <property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE" android:value="User-enabled recurring interval timer with visible next alert and app shortcut" />
        </service>
    </application>`);
fs.writeFileSync(manifest, content);
const styles = path.join(android, 'app/src/main/res/values/styles.xml');
let style = fs.readFileSync(styles, 'utf8');
style = style.replace('<item name="android:background">@drawable/splash</item>', '<item name="windowSplashScreenBackground">#2E675B</item>\n        <item name="windowSplashScreenAnimatedIcon">@drawable/daynest_icon</item>\n        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>');
fs.writeFileSync(styles, style);
const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
if(!/^[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?$/.test(pkg.version)||!Number.isSafeInteger(pkg.daynestAndroidVersionCode)||pkg.daynestAndroidVersionCode<1)throw Error('版本配置无效');
const gradle=path.join(android,'app/build.gradle');
fs.writeFileSync(gradle,fs.readFileSync(gradle,'utf8').replace(/versionCode\s+\d+/, 'versionCode '+pkg.daynestAndroidVersionCode).replace(/versionName\s+"[^"]+"/,'versionName "'+pkg.version+'"'));
const instrumentation = path.join(android, 'app/src/androidTest/java/com/getcapacitor/myapp/ExampleInstrumentedTest.java');
if (fs.existsSync(instrumentation)) fs.writeFileSync(instrumentation, fs.readFileSync(instrumentation, 'utf8').replace('"com.getcapacitor.app"', '"app.daynest.personal"'));
console.log('Android native files configured. Edit mobile/native/, not its generated copies.');
