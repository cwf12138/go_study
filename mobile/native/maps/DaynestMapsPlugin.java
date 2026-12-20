package app.daynest.personal;

import android.app.Activity;
import android.Manifest;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.Address;
import android.location.Geocoder;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.SpannableString;
import android.text.method.LinkMovementMethod;
import android.text.util.Linkify;
import android.widget.TextView;

import androidx.activity.result.ActivityResult;

import java.io.IOException;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.amap.api.location.AMapLocation;
import com.amap.api.location.AMapLocationClient;
import com.amap.api.location.AMapLocationClientOption;
import com.amap.apis.utils.core.api.AMapUtilCoreApi;

@CapacitorPlugin(name = "DaynestMaps", permissions = {
    @Permission(alias = "foregroundLocation", strings = {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION})
})
public class DaynestMapsPlugin extends Plugin {
    private static final long ADDRESS_TIMEOUT = 4500L;
    private static final ExecutorService GEOCODING = Executors.newSingleThreadExecutor();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private PluginCall locating;
    private AMapLocationClient amap;
    private LocationManager systemLocation;
    private LocationListener listener;
    private final Runnable timeout = () -> finishLocation(null, "定位超时，请重试或手动补记。", "LOCATION_TIMEOUT");

    @PluginMethod public void locate(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (locating != null) { call.reject("正在获取当前位置。", "LOCATION_BUSY"); return; }
            Context context = getContext();
            SharedPreferences consent = context.getSharedPreferences("daynest.footprint-location", Context.MODE_PRIVATE);
            if (context.getString(R.string.daynest_amap_android_key).isEmpty() || consent.contains("amap")) {
                askLocation(call);
                return;
            }
            SpannableString policy = new SpannableString("仅在你点击定位打卡时获取位置。使用高德定位时，高德开放平台会处理设备和位置信息，用来返回地点和地址。\n高德隐私政策 https://lbs.amap.com/pages/privacy/");
            Linkify.addLinks(policy, Linkify.WEB_URLS);
            AlertDialog notice = new AlertDialog.Builder(getActivity()).setTitle("使用当前位置打卡")
                .setMessage(policy)
                .setPositiveButton("同意使用高德", (dialog, button) -> { consent.edit().putBoolean("amap", true).apply(); askLocation(call); })
                .setNeutralButton("仅手机定位", (dialog, button) -> { consent.edit().putBoolean("amap", false).apply(); askLocation(call); })
                .setNegativeButton("取消", (dialog, button) -> call.reject("已取消定位。", "LOCATION_CANCELLED"))
                .setOnCancelListener(dialog -> call.reject("已取消定位。", "LOCATION_CANCELLED")).show();
            TextView message = notice.findViewById(android.R.id.message);
            if (message != null) message.setMovementMethod(LinkMovementMethod.getInstance());
        });
    }

    private boolean hasLocation() {
        return getContext().checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || getContext().checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void askLocation(PluginCall call) {
        if (hasLocation()) startLocation(call);
        else requestPermissionForAlias("foregroundLocation", call, "locationPermission");
    }

    @PermissionCallback private void locationPermission(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (hasLocation()) startLocation(call);
            else call.reject("请在系统设置中允许 Daynest 使用位置，或手动补记。", "LOCATION_DENIED");
        });
    }

    private void startLocation(PluginCall call) {
        if (locating != null) { call.reject("正在获取当前位置。", "LOCATION_BUSY"); return; }
        locating = call;
        Context context = getContext().getApplicationContext();
        String key = context.getString(R.string.daynest_amap_android_key);
        if (!key.isEmpty() && context.getSharedPreferences("daynest.footprint-location", Context.MODE_PRIVATE).getBoolean("amap", false)) {
            try {
                AMapLocationClient.updatePrivacyShow(context, true, true);
                AMapLocationClient.updatePrivacyAgree(context, true);
                AMapUtilCoreApi.setCollectInfoEnable(false);
                AMapLocationClient.setApiKey(key);
                amap = new AMapLocationClient(context);
                amap.setLocationOption(new AMapLocationClientOption().setOnceLocation(true).setNeedAddress(false)
                    .setLocationCacheEnable(false).setHttpTimeOut(8000));
                amap.setLocationListener(location -> handler.post(() -> {
                    if (locating != call || amap == null) return;
                    if (location != null && location.getErrorCode() == 0 && validPoint(location)) {
                        resolveAmapAddress(call, location);
                    } else startSystemLocation();
                }));
                handler.postDelayed(this::startSystemLocation, 8000);
                amap.startLocation();
                return;
            } catch (Exception unavailable) { /* Continue with the phone's location. */ }
        }
        startSystemLocation();
    }

    private void resolveAmapAddress(PluginCall call, AMapLocation location) {
        handler.removeCallbacksAndMessages(null);
        boolean gcj = AMapLocation.COORD_TYPE_GCJ02.equalsIgnoreCase(location.getCoordType());
        JSObject result = point(location, gcj ? "gcj02" : "wgs84");
        Runnable fallback = () -> {
            if (locating != call) return;
            stopAmap();
            if (gcj) finishLocation(result, null, null);
            else resolveSystemAddress(call, location, result);
        };
        handler.postDelayed(fallback, ADDRESS_TIMEOUT);
        try {
            amap.setReGeoLocationCallback(address -> handler.post(() -> {
                if (locating != call || amap == null) return;
                if (address == null || (!hasText(address.getAddress()) && !hasText(address.getPoiName()) && !hasText(address.getAoiName()))) {
                    handler.removeCallbacks(fallback);
                    fallback.run();
                    return;
                }
                result.put("name", firstName(address.getAoiName(), address.getPoiName()));
                result.put("poi", address.getPoiName());
                result.put("area", address.getAoiName());
                result.put("address", address.getAddress());
                result.put("district", address.getDistrict());
                result.put("city", address.getCity());
                finishLocation(result, null, null);
            }));
            amap.getReGeoLocation(location);
        } catch (RuntimeException unavailable) {
            handler.removeCallbacks(fallback);
            fallback.run();
        }
    }

    private void startSystemLocation() {
        if (locating == null || listener != null) return;
        handler.removeCallbacksAndMessages(null);
        stopAmap();
        systemLocation = getContext().getSystemService(LocationManager.class);
        listener = new LocationListener() {
            @Override public void onLocationChanged(Location location) {
                long age = SystemClock.elapsedRealtimeNanos() - location.getElapsedRealtimeNanos();
                if (age >= 0 && age < 30_000_000_000L && validPoint(location)) {
                    handler.removeCallbacks(timeout);
                    stopSystemLocation();
                    resolveSystemAddress(locating, location, point(location, "wgs84"));
                }
            }
            @Override public void onProviderEnabled(String provider) {}
            @Override public void onProviderDisabled(String provider) {}
            @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
        };
        boolean requested = false;
        for (String provider : new String[]{LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER}) {
            try {
                if (!systemLocation.isProviderEnabled(provider)) continue;
                systemLocation.requestLocationUpdates(provider, 0L, 0f, listener, Looper.getMainLooper());
                requested = true;
            } catch (IllegalArgumentException | SecurityException unavailable) { /* Try the other provider. */ }
        }
        if (requested) handler.postDelayed(timeout, 12000);
        else finishLocation(null, "手机定位不可用，请检查系统定位或手动补记。", "LOCATION_UNAVAILABLE");
    }

    private void resolveSystemAddress(PluginCall call, Location location, JSObject result) {
        if (!Geocoder.isPresent()) { finishLocation(result, null, null); return; }
        Geocoder geocoder = new Geocoder(getContext(), Locale.getDefault());
        double lat = location.getLatitude(), lng = location.getLongitude();
        handler.postDelayed(() -> { if (locating == call) finishLocation(result, null, null); }, ADDRESS_TIMEOUT);
        if (Build.VERSION.SDK_INT >= 33) {
            try {
                geocoder.getFromLocation(lat, lng, 6, new Geocoder.GeocodeListener() {
                    @Override public void onGeocode(List<Address> addresses) { deliverSystemAddress(call, result, addresses); }
                    @Override public void onError(String error) { deliverSystemAddress(call, result, null); }
                });
            } catch (RuntimeException unavailable) { deliverSystemAddress(call, result, null); }
        } else {
            GEOCODING.execute(() -> {
                List<Address> addresses = null;
                try { addresses = geocoder.getFromLocation(lat, lng, 6); }
                catch (IOException | RuntimeException unavailable) { /* The point is still available. */ }
                deliverSystemAddress(call, result, addresses);
            });
        }
    }

    private void deliverSystemAddress(PluginCall call, JSObject result, List<Address> addresses) {
        handler.post(() -> {
            if (locating != call) return;
            if (addresses != null && !addresses.isEmpty()) {
                Address address = addresses.get(0);
                JSArray nearby = new JSArray();
                for (Address a : addresses) {
                    if (hasText(a.getPremises())) nearby.put(a.getPremises());
                    if (hasText(a.getFeatureName()) && !a.getFeatureName().equals(a.getThoroughfare())) nearby.put(a.getFeatureName());
                }
                result.put("nearby", nearby);
                result.put("street", address.getThoroughfare());
                result.put("area", address.getPremises());
                if (hasText(address.getFeatureName()) && !address.getFeatureName().equals(address.getThoroughfare())) {
                    result.put("poi", address.getFeatureName());
                }
                result.put("name", address.getPremises());
                result.put("address", address.getAddressLine(0));
                result.put("district", address.getSubLocality());
                result.put("city", firstName(address.getLocality(), address.getSubAdminArea()));
            }
            finishLocation(result, null, null);
        });
    }

    private static boolean hasText(String value) { return value != null && !value.trim().isEmpty(); }

    private static String firstName(String preferred, String alternative) {
        return hasText(preferred) ? preferred : alternative;
    }

    private static boolean validPoint(Location location) {
        return Double.isFinite(location.getLatitude()) && Math.abs(location.getLatitude()) <= 90
            && Double.isFinite(location.getLongitude()) && Math.abs(location.getLongitude()) <= 180;
    }

    private static JSObject point(Location location, String coordinate) {
        return new JSObject().put("lat", location.getLatitude()).put("lng", location.getLongitude())
            .put("coordinate", coordinate).put("accuracy", location.getAccuracy());
    }

    private void stopAmap() {
        if (amap == null) return;
        amap.onDestroy();
        amap = null;
    }

    private void stopSystemLocation() {
        if (listener != null) systemLocation.removeUpdates(listener);
        listener = null;
        systemLocation = null;
    }

    private void finishLocation(JSObject result, String error, String code) {
        if (locating == null) return;
        PluginCall call = locating;
        locating = null;
        handler.removeCallbacksAndMessages(null);
        stopAmap();
        stopSystemLocation();
        if (result != null) call.resolve(result);
        else call.reject(error, code);
    }

    @PluginMethod public void cancelLocate(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            finishLocation(null, "已停止定位。", "LOCATION_CANCELLED");
            call.resolve();
        });
    }

    @Override protected void handleOnStop() { finishLocation(null, "已停止定位。", "LOCATION_CANCELLED"); }

    @PluginMethod
    public void openPlace(PluginCall call) {
        double lat = call.getDouble("lat", Double.NaN);
        double lng = call.getDouble("lng", Double.NaN);
        if (!Double.isFinite(lat) || Math.abs(lat) > 90 || !Double.isFinite(lng) || Math.abs(lng) > 180) {
            call.reject("该商场还没有有效位置", "BAD_MAP_INPUT");
            return;
        }
        String name = call.getString("name", "商场位置");
        boolean gcj = "gcj02".equals(call.getString("coordinateSystem"));
        Uri marker = new Uri.Builder().scheme("androidamap").authority("viewMap")
                .appendQueryParameter("sourceApplication", "Daynest")
                .appendQueryParameter("poiname", name)
                .appendQueryParameter("lat", Double.toString(lat))
                .appendQueryParameter("lon", Double.toString(lng))
                .appendQueryParameter("dev", gcj ? "0" : "1")
                .build();
        getActivity().runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, marker).setPackage("com.autonavi.minimap");
                intent.addCategory(Intent.CATEGORY_DEFAULT);
                getActivity().startActivity(intent);
                resolveOpen(call, "app");
            } catch (ActivityNotFoundException | SecurityException unavailable) {
                Uri web = new Uri.Builder().scheme("https").authority("uri.amap.com").path("/marker")
                        .appendQueryParameter("position", lng + "," + lat)
                        .appendQueryParameter("name", name)
                        .appendQueryParameter("coordinate", gcj ? "gaode" : "wgs84")
                        .appendQueryParameter("callnative", "0")
                        .appendQueryParameter("src", "Daynest")
                        .build();
                try {
                    getActivity().startActivity(new Intent(Intent.ACTION_VIEW, web));
                    resolveOpen(call, "web");
                } catch (ActivityNotFoundException | SecurityException error) {
                    call.reject("手机暂时无法打开高德地图", "MAP_OPEN_FAILED");
                }
            }
        });
    }

    private void resolveOpen(PluginCall call, String target) {
        JSObject result = new JSObject();
        result.put("target", target);
        call.resolve(result);
    }

    @PluginMethod
    public void pick(PluginCall call) {
        if (getContext().getString(R.string.daynest_amap_android_key).isEmpty()) {
            call.reject("此安装包尚未配置高德地图", "MISSING_AMAP_KEY");
            return;
        }
        JSObject selected = call.getObject("selected");
        JSArray candidates = call.getArray("candidates", new JSArray());
        if (candidates.length() > 8) {
            call.reject("商场候选最多 8 个", "BAD_MAP_INPUT");
            return;
        }
        Intent intent = new Intent(getActivity(), MallMapActivity.class);
        if ("checkin".equals(call.getString("purpose"))) intent.putExtra("checkin", true);
        if (selected != null) intent.putExtra("selected", selected.toString());
        intent.putExtra("candidates", candidates.toString());
        getActivity().runOnUiThread(() -> startActivityForResult(call, intent, "locationPicked"));
    }

    @ActivityCallback
    private void locationPicked(PluginCall call, ActivityResult response) {
        if (call == null) return;
        Intent data = response.getData();
        JSObject result = new JSObject();
        if (response.getResultCode() != Activity.RESULT_OK || data == null) {
            result.put("cancelled", true);
        } else if (data.hasExtra("error")) {
            call.reject("高德地图暂时无法打开", "AMAP_LOAD_FAILED");
            return;
        } else if (data.hasExtra("candidate")) {
            int index = data.getIntExtra("candidate", -1);
            if (index == -1) result.put("existing", true);
            else result.put("candidate", index);
        } else {
            result.put("lat", data.getDoubleExtra("lat", Double.NaN));
            result.put("lng", data.getDoubleExtra("lng", Double.NaN));
        }
        call.resolve(result);
    }
}
