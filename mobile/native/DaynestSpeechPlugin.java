package app.daynest.personal;

import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import com.getcapacitor.Plugin;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Comparator;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

@CapacitorPlugin(name = "DaynestSpeech")
public class DaynestSpeechPlugin extends Plugin {
    private final Handler main = new Handler(Looper.getMainLooper());
    private TextToSpeech engine;
    private boolean initialized;
    private PluginCall waiting;
    private PluginCall queued;
    private String utterance;
    private boolean approximate;

    private void finish(String id, boolean failed) {
        if (queued == null || !id.equals(utterance)) return;
        PluginCall call = queued;
        queued = null;
        if (failed) call.reject("手机语音播放失败。");
        else call.resolve(new JSObject().put("approximate", Boolean.valueOf(approximate)));
    }

    private final UtteranceProgressListener playback = new UtteranceProgressListener() {
        @Override public void onStart(String id) {}
        @Override public void onDone(String id) { main.post(() -> finish(id, false)); }
        @Override public void onError(String id) { main.post(() -> finish(id, true)); }
    };

    @PluginMethod public void speak(PluginCall call) {
        String text = call.getString("text", "").trim();
        String tag = call.getString("locale", "");
        boolean chinese = "zh-CN".equals(tag);
        if (text.isEmpty() || text.length() > (chinese ? TextToSpeech.getMaxSpeechInputLength() : 160)
                || !(chinese || "en-US".equals(tag) || "en-GB".equals(tag))) {
            call.reject("发音内容或口音选项无效。");
            return;
        }
        main.post(() -> {
            if (initialized) {
                pronounce(call);
                return;
            }
            if (waiting != null) waiting.resolve();
            waiting = call;
            if (engine == null) {
                engine = new TextToSpeech(getContext(), status -> main.post(() -> {
                    initialized = status == TextToSpeech.SUCCESS;
                    PluginCall pending = waiting;
                    waiting = null;
                    if (initialized) {
                        engine.setOnUtteranceProgressListener(playback);
                        if (pending != null) pronounce(pending);
                    } else {
                        if (engine != null) engine.shutdown();
                        engine = null;
                        if (pending != null) pending.reject("文字转语音暂不可用，请检查手机的系统语音设置。");
                    }
                }));
            }
        });
    }

    @PluginMethod public void stop(PluginCall call) {
        main.post(() -> {
            if (waiting != null) waiting.resolve();
            waiting = null;
            if (queued != null) finish(utterance, false);
            if (initialized) engine.stop();
            call.resolve();
        });
    }

    private void pronounce(PluginCall call) {
        if (queued != null) finish(utterance, false);
        String tag = call.getString("locale", "");
        if ("zh-CN".equals(tag)) {
            if (engine.setLanguage(Locale.CHINA) < TextToSpeech.LANG_AVAILABLE) {
                call.reject("请先安装中文语音包。");
                return;
            }
            play(call, false, .80f);
            return;
        }
        Locale locale = "en-GB".equals(tag) ? Locale.UK : Locale.US;
        Set<Voice> available = engine.getVoices();
        Voice voice = available == null ? null : available.stream()
            .filter(candidate -> matches(candidate, locale))
            .filter(DaynestSpeechPlugin::isInstalled)
            .min(Comparator.comparing(Voice::isNetworkConnectionRequired)
                .thenComparing(Comparator.comparingInt(Voice::getQuality).reversed()))
            .orElse(null);
        boolean ready = voice != null
            ? engine.setVoice(voice) == TextToSpeech.SUCCESS
            : engine.isLanguageAvailable(locale) >= TextToSpeech.LANG_COUNTRY_AVAILABLE
                && engine.setLanguage(locale) >= TextToSpeech.LANG_COUNTRY_AVAILABLE
                && matches(engine.getVoice(), locale)
                && isInstalled(engine.getVoice());
        boolean approximate = false;
        if (!ready && Boolean.TRUE.equals(call.getBoolean("allowEnglishFallback"))) {
            // Some Android engines expose English without an installed regional voice.
            ready = engine.setLanguage(Locale.ENGLISH) >= TextToSpeech.LANG_AVAILABLE;
            approximate = ready;
        }
        if (!ready) {
            call.reject("当前语音引擎未安装" + (locale.equals(Locale.UK) ? "英音" : "美音") + "，请在系统文字转语音设置中添加对应语音。");
            return;
        }
        play(call, approximate, .9f);
    }

    private void play(PluginCall call, boolean fallback, float rate) {
        engine.setSpeechRate(rate);
        approximate = fallback;
        queued = call;
        String id = utterance = UUID.randomUUID().toString();
        if (engine.speak(call.getString("text", "").trim(), TextToSpeech.QUEUE_FLUSH, null, id) == TextToSpeech.ERROR)
            finish(id, true);
    }

    private static boolean matches(Voice voice, Locale locale) {
        return voice != null && voice.getLocale() != null && locale.getLanguage().equals(voice.getLocale().getLanguage())
            && locale.getCountry().equals(voice.getLocale().getCountry());
    }

    private static boolean isInstalled(Voice voice) {
        Set<String> features = voice.getFeatures();
        return features == null || !features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED);
    }

    @Override protected void handleOnDestroy() {
        main.removeCallbacksAndMessages(null);
        if (engine != null) engine.shutdown();
        engine = null;
        initialized = false;
        waiting = null;
        queued = null;
        super.handleOnDestroy();
    }
}
