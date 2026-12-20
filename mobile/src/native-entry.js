import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import './core.js';
import { boot } from './mobile-client.js';
import appConfig from '../app-config.json';
import { version as appVersion } from '../package.json';
import { installMobileUX } from './mobile-ux.js';
import { installMobileReminders } from './mobile-reminders.js';
import { installMobileToday } from './mobile-today.js';
import { installMobileCommute } from './mobile-commute.js';
import { installMobileMalls } from './mobile-malls.js';
import { installMobileBrowsers } from './mobile-browsers.js';
import { installPlaces } from './mobile-place-book.js';
if (Capacitor.isNativePlatform()) {
  window.DaynestInstallPlaces = installPlaces;
  boot({ Http: CapacitorHttp, App, Files: registerPlugin('DaynestFiles'), defaultServer: appConfig.defaultServer, appVersion });
  window.DaynestGentleNative = registerPlugin('DaynestGentle');
  const speech = registerPlugin('DaynestSpeech');
  window.DaynestSpeech = { speak: options => speech.speak(options), stop: () => speech.stop().catch(() => {}) };
  window.addEventListener('daynest:mobile-pause', window.DaynestSpeech.stop);
  installMobileUX();
  installMobileToday();
  installMobileCommute();
  const maps = registerPlugin('DaynestMaps');
  const browsers = registerPlugin('DaynestBrowsers');
  window.DaynestCheckinMap = {
    locate: () => maps.locate(),
    cancelLocate: () => maps.cancelLocate(),
    pick: (point, name) => maps.pick({purpose:'checkin', selected:point && {...point,name,coordinateSystem:point.coordinate}}),
    openPlace: (point, name) => maps.openPlace({...point,name,coordinateSystem:point.coordinate}),
    openLink: url => browsers.openArticle({url,choose:false}),
  };
  installMobileMalls(maps);
  installMobileBrowsers(browsers);
  installMobileReminders(App, registerPlugin('DaynestReminders'));
}
else document.addEventListener('DOMContentLoaded', () => { document.body.textContent = '这是 Android 打包资源，请通过 Go 服务打开网页版，或在 Android App 中运行。'; });
