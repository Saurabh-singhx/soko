#!/usr/bin/env bash
set +x
set -e

# ==============================================================================
# Soko Monorepo APK Generator
# Builds production-ready, signed, zipalign-verified Android APKs
# for both Soko Desktop HUD and Soko Mobile Companion.
# ==============================================================================

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUILD_DIR="${PROJECT_ROOT}/build_apk_tmp"
SIGNING_DIR=""
BUILD_STARTED=0
cleanup() {
  if [ -n "${SIGNING_DIR}" ]; then rm -rf -- "${SIGNING_DIR}"; fi
  if [ "${BUILD_STARTED:-0}" = 1 ]; then rm -rf -- "${BUILD_DIR}"; fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
source "${PROJECT_ROOT}/scripts/signing/release_signing.sh"
prepare_release_signing
# Signing validation runs before SDK detection, counters, assets, or output writes.

# Detect Android SDK Home across GitHub Actions and local environments
SDK_HOME="${ANDROID_HOME:-}"
if [ -z "${SDK_HOME}" ] || [ ! -d "${SDK_HOME}" ]; then
  if [ -n "${ANDROID_SDK_ROOT:-}" ] && [ -d "${ANDROID_SDK_ROOT}" ]; then
    SDK_HOME="${ANDROID_SDK_ROOT}"
  elif [ -d "/usr/local/lib/android/sdk" ]; then
    SDK_HOME="/usr/local/lib/android/sdk"
  elif [ -d "${HOME}/Android/Sdk" ]; then
    SDK_HOME="${HOME}/Android/Sdk"
  elif [ -d "/home/saurabh/Android/Sdk" ]; then
    SDK_HOME="/home/saurabh/Android/Sdk"
  fi
fi

if [ -z "${SDK_HOME}" ] || [ ! -d "${SDK_HOME}" ]; then
  echo "[ERROR] Android SDK not found. Please set ANDROID_HOME or ANDROID_SDK_ROOT."
  exit 1
fi

# Detect Build Tools (find latest installed directory containing aapt2 and d8)
BUILD_TOOLS_DIR="${SDK_HOME}/build-tools"
BUILD_TOOLS=""
if [ -d "${BUILD_TOOLS_DIR}" ]; then
  for dir in $(find "${BUILD_TOOLS_DIR}" -mindepth 1 -maxdepth 1 -type d | sort -Vr); do
    if [ -f "${dir}/aapt2" ] && [ -f "${dir}/d8" ]; then
      BUILD_TOOLS="${dir}"
      break
    fi
  done
fi

if [ -z "${BUILD_TOOLS}" ]; then
  echo "[ERROR] No valid build-tools containing aapt2 and d8 found in ${BUILD_TOOLS_DIR}."
  exit 1
fi

# Detect Platform JAR (find highest API platform containing android.jar)
PLATFORMS_DIR="${SDK_HOME}/platforms"
PLATFORM_JAR=""
if [ -d "${PLATFORMS_DIR}" ]; then
  for dir in $(find "${PLATFORMS_DIR}" -mindepth 1 -maxdepth 1 -type d | sort -Vr); do
    if [ -f "${dir}/android.jar" ]; then
      PLATFORM_DIR="${dir}"
      PLATFORM_JAR="${dir}/android.jar"
      break
    fi
  done
fi

if [ -z "${PLATFORM_JAR}" ]; then
  echo "[ERROR] No android.jar platform found in ${PLATFORMS_DIR}."
  exit 1
fi

AAPT2="${BUILD_TOOLS}/aapt2"
D8="${BUILD_TOOLS}/d8"

ZIPALIGN="${BUILD_TOOLS}/zipalign"
if [ ! -f "${ZIPALIGN}" ]; then
  ZIPALIGN="$(which zipalign 2>/dev/null || echo "${BUILD_TOOLS}/zipalign")"
fi

APKSIGNER="${BUILD_TOOLS}/apksigner"
if [ ! -f "${APKSIGNER}" ]; then
  APKSIGNER="$(which apksigner 2>/dev/null || echo "${BUILD_TOOLS}/apksigner")"
fi

# ==============================================================================
# Dynamic Version Resolution & Auto-Incrementing Build Counter
# ==============================================================================
BUILD_COUNTER_FILE="${PROJECT_ROOT}/.build_number"
GIT_COUNT="$(git -C "${PROJECT_ROOT}" rev-list --count HEAD 2>/dev/null || echo "44")"

if [ -f "${BUILD_COUNTER_FILE}" ]; then
  LAST_BUILD="$(cat "${BUILD_COUNTER_FILE}" | tr -d '[:space:]')"
  if ! [[ "${LAST_BUILD}" =~ ^[0-9]+$ ]]; then
    LAST_BUILD="${GIT_COUNT}"
  fi
else
  LAST_BUILD="${GIT_COUNT}"
fi

# Ensure build number is always strictly greater than git count and strictly increasing
if [ "${LAST_BUILD}" -lt "${GIT_COUNT}" ]; then
  LAST_BUILD="${GIT_COUNT}"
fi

NEW_BUILD=$(( LAST_BUILD + 1 ))
echo "${NEW_BUILD}" > "${BUILD_COUNTER_FILE}"
VERSION_CODE="${SOKO_BUILD_NUMBER:-${NEW_BUILD}}"

BASE_VERSION="$(node -p "require('${PROJECT_ROOT}/package.json').version" 2>/dev/null || echo "1.0.1")"
VERSION_NAME="${SOKO_VERSION:-${BASE_VERSION}.${VERSION_CODE}}"

echo "=== Soko Android APK Generator ==="
echo "Project Root: ${PROJECT_ROOT}"
echo "Android SDK: ${SDK_HOME}"
echo "Build Tools: ${BUILD_TOOLS}"
echo "Target Platform: ${PLATFORM_JAR}"
echo "Build Version: ${VERSION_NAME} (code: ${VERSION_CODE})"

# Ensure desktop web assets are freshly built
echo "[1/6] Building apps/desktop web assets..."
cd "${PROJECT_ROOT}/apps/desktop"
npm run build

# Generate Soko Bot Mascot launcher icons if needed
if [ ! -f "${PROJECT_ROOT}/apps/mobile/res/mipmap-xxxhdpi/ic_launcher.png" ]; then
  echo "[1b/6] Generating Soko Bot mascot icons for Android launcher..."
  python3 "${PROJECT_ROOT}/scripts/generate_apk_icon.py" || true
fi

# Prepare temporary build directory
BUILD_STARTED=1
rm -rf "${BUILD_DIR}"
mkdir -p "${BUILD_DIR}/desktop"
mkdir -p "${BUILD_DIR}/mobile"

# ------------------------------------------------------------------------------
# Helper: Build an APK
# $1: app_id ('desktop' or 'mobile')
# $2: package_name
# $3: app_name
# $4: output_filename
# $5: assets_source_dir (optional)
# ------------------------------------------------------------------------------
build_apk() {
  local APP_ID="$1"
  local PKG_NAME="$2"
  local APP_NAME="$3"
  local OUT_NAME="$4"
  local ASSETS_SRC="$5"
  local WORK="${BUILD_DIR}/${APP_ID}"

  echo "----------------------------------------------------"
  echo "Building APK for: ${APP_NAME} (${PKG_NAME})"
  echo "----------------------------------------------------"

  mkdir -p "${WORK}/res/values"
  mkdir -p "${WORK}/res/drawable"
  mkdir -p "${WORK}/res/mipmap-mdpi"
  mkdir -p "${WORK}/res/mipmap-hdpi"
  mkdir -p "${WORK}/res/mipmap-xhdpi"
  mkdir -p "${WORK}/res/mipmap-xxhdpi"
  mkdir -p "${WORK}/res/mipmap-xxxhdpi"
  mkdir -p "${WORK}/src/com/soko/${APP_ID}"
  mkdir -p "${WORK}/gen"
  mkdir -p "${WORK}/obj"
  mkdir -p "${WORK}/dex"
  mkdir -p "${WORK}/assets"

  # Copy Soko Bot Mascot launcher icons
  if [ -d "${PROJECT_ROOT}/apps/mobile/res" ]; then
    cp -r "${PROJECT_ROOT}/apps/mobile/res/"* "${WORK}/res/"
  fi

  # 1. Strings & Styles
  cat <<EOF > "${WORK}/res/values/strings.xml"
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">${APP_NAME}</string>
</resources>
EOF

  cat <<EOF > "${WORK}/res/values/styles.xml"
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme" parent="@android:style/Theme.NoTitleBar">
        <item name="android:windowBackground">#090B10</item>
        <item name="android:colorBackground">#090B10</item>
        <item name="android:statusBarColor">#090B10</item>
        <item name="android:navigationBarColor">#090B10</item>
        <item name="android:windowDrawsSystemBarBackgrounds">true</item>
    </style>
</resources>
EOF

  # 2. AndroidManifest.xml
  cat <<EOF > "${WORK}/AndroidManifest.xml"
<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="${PKG_NAME}"
    android:versionCode="${VERSION_CODE}"
    android:versionName="${VERSION_NAME}">

    <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="35" />

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
    <uses-permission android:name="android.permission.CHANGE_WIFI_STATE" />
    <uses-permission android:name="android.permission.BLUETOOTH" />
    <uses-permission android:name="android.permission.BLUETOOTH_ADMIN" />
    <uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />
    <uses-permission android:name="android.permission.BLUETOOTH_SCAN" />
    <uses-permission android:name="android.permission.BLUETOOTH_ADVERTISE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-feature android:name="android.hardware.camera" android:required="false" />
    <uses-feature android:name="android.hardware.camera.autofocus" android:required="false" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />
    <uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />

    <application
        android:label="@string/app_name"
        android:icon="@drawable/ic_launcher"
        android:roundIcon="@drawable/ic_launcher_round"
        android:theme="@style/AppTheme"
        android:hardwareAccelerated="true"
        android:usesCleartextTraffic="true">
        <activity
            android:name="com.soko.${APP_ID}.MainActivity"
            android:exported="true"
            android:configChanges="orientation|screenSize|keyboardHidden"
            android:theme="@style/AppTheme">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
EOF

  if [ "${APP_ID}" = "mobile" ]; then
    cat <<EOF >> "${WORK}/AndroidManifest.xml"
        <!-- Persistent Foreground Service to prevent background process kill -->
        <service
            android:name="com.soko.mobile.SokoBackgroundService"
            android:label="Soko Link Service"
            android:foregroundServiceType="connectedDevice|mediaPlayback"
            android:exported="false" />

        <!-- Real Android System Notification Interceptor Service -->
        <service
            android:name="com.soko.mobile.SokoNotificationListener"
            android:label="Soko Notification Mirror"
            android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE"
            android:exported="true">
            <intent-filter>
                <action android:name="android.service.notification.NotificationListenerService" />
            </intent-filter>
        </service>

        <!-- Boot Receiver to auto-start daemon on phone reboot -->
        <receiver
            android:name="com.soko.mobile.BootReceiver"
            android:enabled="true"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.QUICKBOOT_POWERON" />
            </intent-filter>
        </receiver>
EOF
  fi

  cat <<EOF >> "${WORK}/AndroidManifest.xml"
    </application>
</manifest>
EOF

  # 3. MainActivity.java
  if [ -n "${ASSETS_SRC}" ]; then
    # Webview-based companion activity hosting built web bundle
    cp -r "${ASSETS_SRC}/"* "${WORK}/assets/"
    cat <<EOF > "${WORK}/src/com/soko/${APP_ID}/MainActivity.java"
package com.soko.${APP_ID};

import android.app.Activity;
import android.app.AlertDialog;
import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebChromeClient;
import android.webkit.PermissionRequest;
import android.webkit.DownloadListener;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.JavascriptInterface;
import android.net.Uri;
import android.content.ClipData;
import android.app.DownloadManager;
import android.os.Environment;
import android.view.Window;
import android.view.WindowManager;
import android.view.View;
import android.graphics.Color;
import android.content.Intent;
import android.content.SharedPreferences;
import android.provider.Settings;
import android.util.Log;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.media.MediaMetadata;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.IntentFilter;
import android.os.PowerManager;
import android.net.wifi.WifiManager;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.net.URL;
import java.net.HttpURLConnection;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

public class MainActivity extends Activity {
    private static final int FILECHOOSER_RESULTCODE = 1001;
    private static final String MEDIA_CHANNEL_ID = "soko_media_playback";
    private static final int MEDIA_NOTIF_ID = 9001;
    private ValueCallback<Uri[]> uploadMessage = null;
    private PermissionRequest pendingCameraRequest = null;
    private WebView webView;
    private MediaSession mediaSession;
    private Bitmap currentCoverBitmap = null;
    private String currentCoverUrl = null;
    private String currentTitle = "YouTube Track";
    private String currentArtist = "Soko Music";
    private boolean currentIsPlaying = false;
    private PowerManager.WakeLock wakeLock = null;
    private WifiManager.WifiLock wifiLock = null;

    private synchronized void acquireAppWakeLock(String tag, long timeoutMs) {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Soko:AppWakeLock:" + (tag != null ? tag : "Active"));
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                long timeout = (timeoutMs > 0 && timeoutMs <= 7200000L) ? timeoutMs : 1800000L;
                wakeLock.acquire(timeout);
                Log.i("SokoApp", "Acquired partial WakeLock (" + tag + ", timeout: " + timeout + "ms)");
            }

            if (wifiLock == null) {
                WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wm != null) {
                    int mode = (android.os.Build.VERSION.SDK_INT >= 29)
                        ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                        : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                    wifiLock = wm.createWifiLock(mode, "Soko:AppWifiLock:" + (tag != null ? tag : "Active"));
                    wifiLock.setReferenceCounted(false);
                }
            }
            if (wifiLock != null && !wifiLock.isHeld()) {
                wifiLock.acquire();
                Log.i("SokoApp", "Acquired WifiLock (" + tag + ")");
            }

            if ("mobile".equals("${APP_ID}")) {
                try {
                    Intent lockIntent = new Intent();
                    lockIntent.setClassName(this, "com.soko.mobile.SokoBackgroundService");
                    lockIntent.setAction("com.soko.mobile.ACTION_ACQUIRE_WAKELOCK");
                    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                        startForegroundService(lockIntent);
                    } else {
                        startService(lockIntent);
                    }
                } catch (Exception e) {}
            }
        } catch (Exception e) {
            Log.w("SokoApp", "Failed to acquire Wake/WifiLock: " + e.getMessage());
        }
    }

    private synchronized void releaseAppWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
                Log.i("SokoApp", "Released partial WakeLock");
            }
            if (wifiLock != null && wifiLock.isHeld()) {
                wifiLock.release();
                Log.i("SokoApp", "Released WifiLock");
            }

            if ("mobile".equals("${APP_ID}")) {
                try {
                    Intent unlockIntent = new Intent();
                    unlockIntent.setClassName(this, "com.soko.mobile.SokoBackgroundService");
                    unlockIntent.setAction("com.soko.mobile.ACTION_RELEASE_WAKELOCK");
                    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                        startForegroundService(unlockIntent);
                    } else {
                        startService(unlockIntent);
                    }
                } catch (Exception e) {}
            }
        } catch (Exception e) {
            Log.w("SokoApp", "Failed to release Wake/WifiLock: " + e.getMessage());
        }
    }

    private BroadcastReceiver mediaActionReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null || intent.getAction() == null) return;
            String action = intent.getAction();
            final String mappedAction;
            if ("com.soko.mobile.ACTION_TOGGLE".equals(action)) {
                mappedAction = "toggle";
            } else if ("com.soko.mobile.ACTION_NEXT".equals(action)) {
                mappedAction = "next";
            } else if ("com.soko.mobile.ACTION_PREV".equals(action)) {
                mappedAction = "prev";
            } else {
                return;
            }
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (webView != null) webView.evaluateJavascript("handleNativeMediaAction('" + mappedAction + "')", null);
                }
            });
        }
    };

    private void createMediaNotificationChannel() {
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                MEDIA_CHANNEL_ID,
                "Soko Music Playback",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Shows active playback controls in Quick Settings and lock screen.");
            channel.setShowBadge(false);
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.createNotificationChannel(channel);
            }
        }
    }

    private void postMediaNotification(String title, String artist, boolean isPlaying) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;

            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M) {
                flags |= PendingIntent.FLAG_IMMUTABLE;
            }

            Intent openIntent = new Intent(this, MainActivity.class);
            openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent openPendingIntent = PendingIntent.getActivity(this, 0, openIntent, flags);

            PendingIntent toggleIntent = PendingIntent.getBroadcast(
                this, 1, new Intent("com.soko.mobile.ACTION_TOGGLE").setPackage(getPackageName()), flags
            );
            PendingIntent prevIntent = PendingIntent.getBroadcast(
                this, 2, new Intent("com.soko.mobile.ACTION_PREV").setPackage(getPackageName()), flags
            );
            PendingIntent nextIntent = PendingIntent.getBroadcast(
                this, 3, new Intent("com.soko.mobile.ACTION_NEXT").setPackage(getPackageName()), flags
            );

            Notification.Builder builder;
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                builder = new Notification.Builder(this, MEDIA_CHANNEL_ID);
            } else {
                builder = new Notification.Builder(this);
            }

            Notification.MediaStyle style = new Notification.MediaStyle();
            if (mediaSession != null) {
                style.setMediaSession(mediaSession.getSessionToken());
            }
            style.setShowActionsInCompactView(0, 1, 2);

            builder.setStyle(style)
                .setSmallIcon(android.R.drawable.ic_media_play)
                .setContentTitle(title != null && !title.isEmpty() ? title : "YouTube Track")
                .setContentText(artist != null && !artist.isEmpty() ? artist : "Soko Music")
                .setContentIntent(openPendingIntent)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setOngoing(isPlaying);

            builder.addAction(new Notification.Action.Builder(
                android.R.drawable.ic_media_previous, "Previous", prevIntent
            ).build());

            builder.addAction(new Notification.Action.Builder(
                isPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                isPlaying ? "Pause" : "Play",
                toggleIntent
            ).build());

            builder.addAction(new Notification.Action.Builder(
                android.R.drawable.ic_media_next, "Next", nextIntent
            ).build());

            if (currentCoverBitmap != null) {
                builder.setLargeIcon(currentCoverBitmap);
            }

            nm.notify(MEDIA_NOTIF_ID, builder.build());
        } catch (Exception e) {
            Log.e("SokoApp", "Error posting media notification: " + e.getMessage());
        }
    }

    public class SokoNativeBridge {
        @JavascriptInterface
        public boolean isNotificationAccessGranted() {
            try {
                String pkg = getPackageName();
                String listeners = Settings.Secure.getString(
                    getContentResolver(), "enabled_notification_listeners"
                );
                return listeners != null && listeners.contains(pkg);
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void openNotificationAccess() {
            try {
                Intent intent = new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS");
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            } catch (Exception e) {
                Log.e("SokoApp", "Error opening notification settings", e);
            }
        }

        @JavascriptInterface
        public void saveBridgeIp(String ip) {
            try {
                SharedPreferences prefs = getSharedPreferences("soko_prefs", MODE_PRIVATE);
                String enrolled = prefs.getString("bridge_ip", "");
                String pin = prefs.getString("cert_fp", "");
                if (pin != null && !pin.isEmpty() && !enrolled.equals(ip)) return;
                prefs.edit().putString("bridge_ip", ip).apply();
            } catch (Exception e) {
                Log.e("SokoApp", "Error saving bridge IP", e);
            }
        }

        @JavascriptInterface
        public String getSavedBridgeIp() {
            try {
                SharedPreferences prefs = getSharedPreferences("soko_prefs", MODE_PRIVATE);
                return prefs.getString("bridge_ip", "");
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void savePairToken(String token) {
            try {
                SharedPreferences prefs = getSharedPreferences("soko_prefs", MODE_PRIVATE);
                prefs.edit().putString("pair_token", token).apply();
            } catch (Exception e) {
                Log.e("SokoApp", "Error saving pair token", e);
            }
        }

        @JavascriptInterface
        public String getSavedPairToken() {
            try {
                SharedPreferences prefs = getSharedPreferences("soko_prefs", MODE_PRIVATE);
                return prefs.getString("pair_token", "");
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean enrollBridgeIdentity(String host, int port, String fingerprint) {
            try {
                if (host == null || !host.matches("[0-9.]+") || port < 1 || port > 65535 ||
                    fingerprint == null || !fingerprint.matches("(?i)SHA256:([0-9A-F]{2}:){31}[0-9A-F]{2}")) return false;
                String[] parts = host.split("\\\\.");
                if (parts.length != 4) return false;
                for (String part : parts) {
                    if (part.isEmpty() || part.length() > 3 || Integer.parseInt(part) > 255) return false;
                }
                final String target = host + ":" + port;
                final String nextPin = fingerprint.toUpperCase(java.util.Locale.ROOT);
                SharedPreferences prefs = getSharedPreferences("soko_prefs", MODE_PRIVATE);
                String oldPin = prefs.getString("cert_fp", "");
                String oldTarget = prefs.getString("bridge_ip", "");
                if (nextPin.equals(oldPin) && target.equals(oldTarget)) return true;
                if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) return false;
                final CountDownLatch decision = new CountDownLatch(1);
                final AtomicBoolean accepted = new AtomicBoolean(false);
                runOnUiThread(() -> new AlertDialog.Builder(MainActivity.this)
                    .setTitle(oldPin == null || oldPin.isEmpty() ? "Trust desktop bridge?" : "Bridge identity changed")
                    .setMessage("Confirm this QR is shown on your own desktop.\\n\\nHost: " + target +
                        "\\nNew SHA-256: " + nextPin +
                        (oldPin == null || oldPin.isEmpty() ? "" : "\\nPreviously trusted: " + oldPin))
                    .setNegativeButton("Cancel", (dialog, which) -> decision.countDown())
                    .setPositiveButton("Trust this bridge", (dialog, which) -> {
                        accepted.set(true);
                        decision.countDown();
                    })
                    .setOnCancelListener(dialog -> decision.countDown())
                    .show());
                if (!decision.await(60, TimeUnit.SECONDS) || !accepted.get()) return false;
                return prefs.edit().putString("cert_fp", nextPin).putString("bridge_ip", target).commit();
            } catch (Exception e) {
                Log.e("SokoApp", "Bridge identity enrollment failed", e);
                return false;
            }
        }

        @JavascriptInterface
        public String getSavedCertFingerprint() {
            try {
                SharedPreferences prefs = getSharedPreferences("soko_prefs", MODE_PRIVATE);
                return prefs.getString("cert_fp", "");
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void saveSessionKey(String key) {
            try {
                SharedPreferences prefs = getSharedPreferences("soko_prefs", MODE_PRIVATE);
                prefs.edit().putString("session_key", key != null ? key.trim() : "").apply();
            } catch (Exception e) {
                Log.e("SokoApp", "Error saving session key", e);
            }
        }

        @JavascriptInterface
        public String getSavedSessionKey() {
            try {
                SharedPreferences prefs = getSharedPreferences("soko_prefs", MODE_PRIVATE);
                return prefs.getString("session_key", "");
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean isBatteryOptimizationIgnored() {
            try {
                if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M) {
                    android.os.PowerManager pm = (android.os.PowerManager) getSystemService(POWER_SERVICE);
                    return pm != null && pm.isIgnoringBatteryOptimizations(getPackageName());
                }
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void requestIgnoreBatteryOptimization() {
            try {
                if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M) {
                    String pkg = getPackageName();
                    android.os.PowerManager pm = (android.os.PowerManager) getSystemService(POWER_SERVICE);
                    if (pm != null && !pm.isIgnoringBatteryOptimizations(pkg)) {
                        Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                        intent.setData(Uri.parse("package:" + pkg));
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                    }
                }
            } catch (Exception e) {
                try {
                    Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Exception ex) {
                    Log.e("SokoApp", "Error requesting battery optimization exemption", ex);
                }
            }
        }

        @JavascriptInterface
        public void downloadFile(String fileUrl, String filename, String mimeType) {
            try {
                DownloadManager.Request request = new DownloadManager.Request(Uri.parse(fileUrl));
                if (mimeType != null && !mimeType.isEmpty()) {
                    request.setMimeType(mimeType);
                }
                String name = (filename != null && !filename.isEmpty()) ? filename : "soko-transfer.bin";
                request.setTitle(name);
                request.setDescription("Saved from Soko Desktop link");
                request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);

                DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
                if (dm != null) {
                    dm.enqueue(request);
                }
            } catch (Exception e) {
                try {
                    Intent intent = new Intent(Intent.ACTION_VIEW);
                    intent.setDataAndType(Uri.parse(fileUrl), (mimeType != null && !mimeType.isEmpty()) ? mimeType : "*/*");
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Exception ex) {
                    Log.e("SokoApp", "Error downloading file", ex);
                }
            }
        }

        @JavascriptInterface
        public String getAppVersion() {
            return "__VERSION_NAME__ (Build __VERSION_CODE__)";
        }

        @JavascriptInterface
        public void updateNativePlayer(final String title, final String artist, final boolean isPlaying, final int durationSec, final int positionSec, final String coverUrl) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    currentTitle = (title != null && !title.isEmpty()) ? title : "YouTube Track";
                    currentArtist = (artist != null && !artist.isEmpty()) ? artist : "Soko Music";
                    currentIsPlaying = isPlaying;

                    if (mediaSession != null) {
                        try {
                            PlaybackState.Builder stateBuilder = new PlaybackState.Builder();
                            stateBuilder.setActions(
                                PlaybackState.ACTION_PLAY |
                                PlaybackState.ACTION_PAUSE |
                                PlaybackState.ACTION_PLAY_PAUSE |
                                PlaybackState.ACTION_SKIP_TO_NEXT |
                                PlaybackState.ACTION_SKIP_TO_PREVIOUS |
                                PlaybackState.ACTION_SEEK_TO
                            );
                            stateBuilder.setState(
                                isPlaying ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                                positionSec * 1000L,
                                isPlaying ? 1.0f : 0.0f
                            );
                            mediaSession.setPlaybackState(stateBuilder.build());

                            MediaMetadata.Builder metaBuilder = new MediaMetadata.Builder();
                            metaBuilder.putString(MediaMetadata.METADATA_KEY_TITLE, currentTitle);
                            metaBuilder.putString(MediaMetadata.METADATA_KEY_ARTIST, currentArtist);
                            metaBuilder.putString(MediaMetadata.METADATA_KEY_ALBUM, "Soko Music Library");
                            metaBuilder.putLong(MediaMetadata.METADATA_KEY_DURATION, durationSec * 1000L);

                            if (currentCoverBitmap != null) {
                                metaBuilder.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, currentCoverBitmap);
                                metaBuilder.putBitmap(MediaMetadata.METADATA_KEY_ART, currentCoverBitmap);
                            }

                            mediaSession.setMetadata(metaBuilder.build());
                            mediaSession.setActive(true);
                        } catch (Exception e) {
                            Log.e("SokoApp", "Error updating MediaSession state: " + e.getMessage());
                        }
                    }

                    postMediaNotification(currentTitle, currentArtist, currentIsPlaying);
                }
            });

            if (coverUrl != null && !coverUrl.isEmpty() && !coverUrl.equals(currentCoverUrl)) {
                currentCoverUrl = coverUrl;
                new Thread(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            URL url = new URL(coverUrl);
                            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                            conn.setDoInput(true);
                            conn.setConnectTimeout(4000);
                            conn.setReadTimeout(6000);
                            conn.connect();
                            InputStream input = conn.getInputStream();
                            final Bitmap bmp = BitmapFactory.decodeStream(input);
                            if (bmp != null) {
                                currentCoverBitmap = bmp;
                                runOnUiThread(new Runnable() {
                                    @Override
                                    public void run() {
                                        if (mediaSession != null && mediaSession.isActive()) {
                                            try {
                                                MediaMetadata currentMeta = mediaSession.getController().getMetadata();
                                                MediaMetadata.Builder mb = currentMeta != null ? new MediaMetadata.Builder(currentMeta) : new MediaMetadata.Builder();
                                                mb.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, bmp);
                                                mb.putBitmap(MediaMetadata.METADATA_KEY_ART, bmp);
                                                mediaSession.setMetadata(mb.build());
                                            } catch (Exception e) {}
                                        }
                                        postMediaNotification(currentTitle, currentArtist, currentIsPlaying);
                                    }
                                });
                            }
                        } catch (Exception ex) {
                            Log.w("SokoApp", "Could not load album art bitmap: " + ex.getMessage());
                        }
                    }
                }).start();
            }
        }

        @JavascriptInterface
        public void releaseNativePlayer() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (mediaSession != null) {
                        try {
                            mediaSession.setActive(false);
                        } catch (Exception e) {}
                    }
                    try {
                        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                        if (nm != null) {
                            nm.cancel(MEDIA_NOTIF_ID);
                        }
                    } catch (Exception e) {}
                }
            });
        }

        @JavascriptInterface
        public void acquireWakeLock(String tag, long timeoutMs) {
            acquireAppWakeLock(tag, timeoutMs);
        }

        @JavascriptInterface
        public void releaseWakeLock() {
            releaseAppWakeLock();
        }

        @JavascriptInterface
        public void postSystemNotification(final String title, final String message) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                        if (nm == null) return;
                        String channelId = "soko_agent_channel";
                        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                            NotificationChannel channel = new NotificationChannel(
                                channelId, "Agent Task Notifications", NotificationManager.IMPORTANCE_HIGH
                            );
                            channel.setDescription("Alerts for completed AI CLI and Antigravity agent tasks.");
                            nm.createNotificationChannel(channel);
                        }
                        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
                        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M) {
                            flags |= PendingIntent.FLAG_IMMUTABLE;
                        }
                        Intent openIntent = new Intent(MainActivity.this, MainActivity.class);
                        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
                        PendingIntent pendingIntent = PendingIntent.getActivity(MainActivity.this, 0, openIntent, flags);

                        Notification.Builder builder;
                        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                            builder = new Notification.Builder(MainActivity.this, channelId);
                        } else {
                            builder = new Notification.Builder(MainActivity.this);
                        }
                        builder.setSmallIcon(android.R.drawable.stat_notify_chat)
                            .setContentTitle(title != null ? title : "Agent Done")
                            .setContentText(message != null ? message : "Agent task completed")
                            .setContentIntent(pendingIntent)
                            .setAutoCancel(true);
                        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.LOLLIPOP) {
                            builder.setVisibility(Notification.VISIBILITY_PUBLIC);
                        }
                        nm.notify((int)(System.currentTimeMillis() & 0x7fffffff), builder.build());
                    } catch (Exception e) {
                        Log.e("SokoApp", "Error posting system notification: " + e.getMessage());
                    }
                }
            });
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);

        // Safe Area View: System status bar & navigation bar theme
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.LOLLIPOP) {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS | WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            getWindow().setStatusBarColor(Color.parseColor("#090B10"));
            getWindow().setNavigationBarColor(Color.parseColor("#090B10"));
        }

        // Support display cutouts / notches safely on Android 9+
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.P) {
            getWindow().getAttributes().layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }

        if ("mobile".equals("${APP_ID}")) {
            try {
                Intent serviceIntent = new Intent();
                serviceIntent.setClassName(this, "com.soko.mobile.SokoBackgroundService");
                if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                    startForegroundService(serviceIntent);
                } else {
                    startService(serviceIntent);
                }
            } catch (Exception e) {
                Log.w("SokoApp", "Could not start Soko background service: " + e.getMessage());
            }

        }

        if (android.os.Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 103);
        }

        createMediaNotificationChannel();
        try {
            IntentFilter filter = new IntentFilter();
            filter.addAction("com.soko.mobile.ACTION_TOGGLE");
            filter.addAction("com.soko.mobile.ACTION_NEXT");
            filter.addAction("com.soko.mobile.ACTION_PREV");
            if (android.os.Build.VERSION.SDK_INT >= 33) {
                registerReceiver(mediaActionReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                registerReceiver(mediaActionReceiver, filter);
            }
        } catch (Exception e) {
            Log.w("SokoApp", "Error registering mediaActionReceiver: " + e.getMessage());
        }

        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.LOLLIPOP) {
            try {
                mediaSession = new MediaSession(this, "SokoMusicPlayer");
                mediaSession.setCallback(new MediaSession.Callback() {
                    @Override
                    public void onPlay() {
                        runOnUiThread(new Runnable() {
                            @Override
                            public void run() {
                                if (webView != null) webView.evaluateJavascript("handleNativeMediaAction('play')", null);
                            }
                        });
                    }
                    @Override
                    public void onPause() {
                        runOnUiThread(new Runnable() {
                            @Override
                            public void run() {
                                if (webView != null) webView.evaluateJavascript("handleNativeMediaAction('pause')", null);
                            }
                        });
                    }
                    @Override
                    public void onSkipToNext() {
                        runOnUiThread(new Runnable() {
                            @Override
                            public void run() {
                                if (webView != null) webView.evaluateJavascript("handleNativeMediaAction('next')", null);
                            }
                        });
                    }
                    @Override
                    public void onSkipToPrevious() {
                        runOnUiThread(new Runnable() {
                            @Override
                            public void run() {
                                if (webView != null) webView.evaluateJavascript("handleNativeMediaAction('prev')", null);
                            }
                        });
                    }
                    @Override
                    public void onSeekTo(final long pos) {
                        runOnUiThread(new Runnable() {
                            @Override
                            public void run() {
                                if (webView != null) webView.evaluateJavascript("seekConnectorTrack(" + (pos / 1000) + ")", null);
                            }
                        });
                    }
                });
                mediaSession.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
            } catch (Exception e) {
                Log.e("SokoApp", "Error initializing MediaSession: " + e.getMessage());
            }
        }

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#090B10"));
        webView.setFitsSystemWindows(true);

        // Remove all scrollbars completely and disable overscroll glow
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);
        webView.setScrollBarStyle(View.SCROLLBARS_INSIDE_OVERLAY);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        // The bundled page uses a trustworthy HTTPS origin so getUserMedia can open the camera.
        // The desktop bridge still uses local HTTP/WS during pairing.
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.JELLY_BEAN_MR1) {
            settings.setMediaPlaybackRequiresUserGesture(false);
        }

        webView.addJavascriptInterface(new SokoNativeBridge(), "SokoNative");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if ("https".equalsIgnoreCase(uri.getScheme()) &&
                    "appassets.androidplatform.net".equalsIgnoreCase(uri.getHost()) &&
                    uri.getPath() != null && uri.getPath().startsWith("/assets/")) return false;
                if ("http".equalsIgnoreCase(uri.getScheme()) || "https".equalsIgnoreCase(uri.getScheme())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (Exception ignored) {}
                }
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!"https".equalsIgnoreCase(uri.getScheme()) ||
                    !"appassets.androidplatform.net".equalsIgnoreCase(uri.getHost())) return null;
                String path = uri.getPath();
                if (path == null || !path.startsWith("/assets/")) return null;
                String assetPath = path.substring("/assets/".length());
                if (assetPath.isEmpty() || assetPath.contains("..") || assetPath.startsWith("/")) return null;
                String mime = "application/octet-stream";
                if (assetPath.endsWith(".html")) mime = "text/html";
                else if (assetPath.endsWith(".js")) mime = "application/javascript";
                else if (assetPath.endsWith(".css")) mime = "text/css";
                else if (assetPath.endsWith(".png")) mime = "image/png";
                else if (assetPath.endsWith(".svg")) mime = "image/svg+xml";
                else if (assetPath.endsWith(".json")) mime = "application/json";
                try {
                    return new WebResourceResponse(mime, "UTF-8", getAssets().open(assetPath));
                } catch (Exception e) {
                    Log.e("SokoApp", "Bundled asset unavailable: " + assetPath, e);
                    return null;
                }
            }

            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                Log.e("SokoApp", "Resource error on " + failingUrl + ": " + description);
            }

            @Override
            public void onReceivedSslError(WebView view, android.webkit.SslErrorHandler handler, android.net.http.SslError error) {
                try {
                    SharedPreferences prefs = getSharedPreferences("soko_prefs", MODE_PRIVATE);
                    String pinnedFp = prefs.getString("cert_fp", "");
                    if (pinnedFp != null && !pinnedFp.trim().isEmpty()) {
                        android.net.http.SslCertificate sslCert = error != null ? error.getCertificate() : null;
                        if (sslCert != null) {
                            java.security.cert.X509Certificate x509 = sslCert.getX509Certificate();
                            if (x509 == null) {
                                Bundle bundle = android.net.http.SslCertificate.saveState(sslCert);
                                byte[] bytes = bundle != null ? bundle.getByteArray("x509-certificate") : null;
                                if (bytes != null) {
                                    java.security.cert.CertificateFactory cf = java.security.cert.CertificateFactory.getInstance("X.509");
                                    x509 = (java.security.cert.X509Certificate) cf.generateCertificate(new java.io.ByteArrayInputStream(bytes));
                                }
                            }
                            if (x509 != null) {
                                java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
                                byte[] digest = md.digest(x509.getEncoded());
                                StringBuilder sb = new StringBuilder("SHA256:");
                                for (int i = 0; i < digest.length; i++) {
                                    sb.append(String.format("%02X", digest[i]));
                                    if (i < digest.length - 1) sb.append(":");
                                }
                                String cleanPinned = pinnedFp.replaceAll("[^0-9A-Fa-f]", "").toUpperCase();
                                String cleanActual = sb.toString().replaceAll("[^0-9A-Fa-f]", "").toUpperCase();
                                if (cleanPinned.equals(cleanActual)) {
                                    Log.i("SokoApp", "TLS Certificate Pinning Verified for " + error.getUrl());
                                    handler.proceed();
                                    return;
                                } else {
                                    Log.w("SokoApp", "TLS Pinning MISMATCH! Pinned: " + cleanPinned + ", Actual: " + cleanActual);
                                }
                            }
                        }
                    }
                } catch (Exception e) {
                    Log.e("SokoApp", "SSL Pinning verification exception: " + e.getMessage());
                }
                handler.cancel();
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        boolean isAllowedOrigin = false;
                        Uri originUri = request.getOrigin();
                        if (originUri != null) {
                            String scheme = originUri.getScheme();
                            if ("file".equalsIgnoreCase(scheme)) {
                                isAllowedOrigin = true;
                            } else if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) {
                                String host = originUri.getHost();
                                if (host != null) {
                                    if (host.equals("localhost") || host.equals("127.0.0.1") || host.equals("::1") || host.equals("[::1]") ||
                                        ("https".equalsIgnoreCase(scheme) && host.equals("appassets.androidplatform.net"))) {
                                        isAllowedOrigin = true;
                                    } else {
                                        int firstDot = host.indexOf('.');
                                        if (firstDot > 0) {
                                            try {
                                                int p0 = Integer.parseInt(host.substring(0, firstDot));
                                                int secondDot = host.indexOf('.', firstDot + 1);
                                                if (secondDot > firstDot) {
                                                    int p1 = Integer.parseInt(host.substring(firstDot + 1, secondDot));
                                                    int thirdDot = host.indexOf('.', secondDot + 1);
                                                    if (thirdDot > secondDot) {
                                                        int p2 = Integer.parseInt(host.substring(secondDot + 1, thirdDot));
                                                        int p3 = Integer.parseInt(host.substring(thirdDot + 1));
                                                        if (p0 >= 0 && p0 <= 255 && p1 >= 0 && p1 <= 255 && p2 >= 0 && p2 <= 255 && p3 >= 0 && p3 <= 255) {
                                                            // RFC 1918 Private Address Ranges:
                                                            // 10.0.0.0/8, 172.16.0.0/12 (172.16-172.31), 192.168.0.0/16
                                                            if (p0 == 10 || (p0 == 192 && p1 == 168) || (p0 == 172 && p1 >= 16 && p1 <= 31)) {
                                                                isAllowedOrigin = true;
                                                            }
                                                        }
                                                    }
                                                }
                                            } catch (Exception ignored) {}
                                        }
                                    }
                                }
                            }
                        }
                        if (isAllowedOrigin) {
                            boolean needsCamera = false;
                            for (String resource : request.getResources()) {
                                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) needsCamera = true;
                            }
                            if (needsCamera && checkSelfPermission(android.Manifest.permission.CAMERA) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                                pendingCameraRequest = request;
                                requestPermissions(new String[]{android.Manifest.permission.CAMERA}, 102);
                            } else {
                                request.grant(request.getResources());
                            }
                        } else {
                            request.deny();
                        }
                    }
                });
            }

            @Override
            public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> filePathCallback, FileChooserParams fileChooserParams) {
                if (uploadMessage != null) {
                    uploadMessage.onReceiveValue(null);
                    uploadMessage = null;
                }
                uploadMessage = filePathCallback;

                Intent intent = null;
                try {
                    if (fileChooserParams != null) {
                        intent = fileChooserParams.createIntent();
                    }
                } catch (Exception e) {
                    intent = null;
                }

                if (intent == null) {
                    intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                }

                try {
                    startActivityForResult(Intent.createChooser(intent, "Select File to Send"), FILECHOOSER_RESULTCODE);
                    return true;
                } catch (Exception e) {
                    Log.e("SokoApp", "Cannot start file chooser", e);
                    if (uploadMessage != null) {
                        uploadMessage.onReceiveValue(null);
                        uploadMessage = null;
                    }
                    return false;
                }
            }
        });

        webView.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String contentDisposition, String mimeType, long contentLength) {
                try {
                    DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
                    if (mimeType != null && !mimeType.isEmpty()) {
                        request.setMimeType(mimeType);
                    }
                    String filename = URLUtil.guessFileName(url, contentDisposition, mimeType);
                    request.setTitle(filename);
                    request.setDescription("Saved from Soko Desktop");
                    request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                    request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename);

                    DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
                    if (dm != null) {
                        dm.enqueue(request);
                    }
                } catch (Exception e) {
                    try {
                        Intent intent = new Intent(Intent.ACTION_VIEW);
                        intent.setDataAndType(Uri.parse(url), (mimeType != null && !mimeType.isEmpty()) ? mimeType : "*/*");
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                    } catch (Exception ex) {
                        Log.e("SokoApp", "Download listener error", ex);
                    }
                }
            }
        });

        webView.loadUrl("https://appassets.androidplatform.net/assets/index.html");

        setContentView(webView);

    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == 102 && pendingCameraRequest != null) {
            PermissionRequest request = pendingCameraRequest;
            pendingCameraRequest = null;
            if (grantResults.length > 0 && grantResults[0] == android.content.pm.PackageManager.PERMISSION_GRANTED) {
                request.grant(request.getResources());
            } else {
                request.deny();
            }
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILECHOOSER_RESULTCODE) {
            if (uploadMessage == null) return;
            Uri[] results = null;
            if (resultCode == Activity.RESULT_OK && data != null) {
                String dataString = data.getDataString();
                ClipData clipData = data.getClipData();
                if (clipData != null && clipData.getItemCount() > 0) {
                    results = new Uri[clipData.getItemCount()];
                    for (int i = 0; i < clipData.getItemCount(); i++) {
                        results[i] = clipData.getItemAt(i).getUri();
                    }
                } else if (dataString != null) {
                    results = new Uri[]{ Uri.parse(dataString) };
                } else if (data.getData() != null) {
                    results = new Uri[]{ data.getData() };
                }
            }
            uploadMessage.onReceiveValue(results);
            uploadMessage = null;
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        releaseAppWakeLock();
        if (mediaSession != null) {
            try {
                mediaSession.setActive(false);
                mediaSession.release();
                mediaSession = null;
            } catch (Exception e) {}
        }
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(MEDIA_NOTIF_ID);
        } catch (Exception e) {}
        try {
            unregisterReceiver(mediaActionReceiver);
        } catch (Exception e) {}
        super.onDestroy();
    }
}
EOF
    sed -i "s/__VERSION_NAME__/${VERSION_NAME}/g" "${WORK}/src/com/soko/${APP_ID}/MainActivity.java"
    sed -i "s/__VERSION_CODE__/${VERSION_CODE}/g" "${WORK}/src/com/soko/${APP_ID}/MainActivity.java"
  else
    # Native Mobile Companion Dashboard Activity
    cat <<EOF > "${WORK}/src/com/soko/${APP_ID}/MainActivity.java"
package com.soko.${APP_ID};

import android.app.Activity;
import android.os.Bundle;
import android.view.Gravity;
import android.view.Window;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.graphics.Color;
import android.graphics.Typeface;

public class MainActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.LOLLIPOP) {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS | WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            getWindow().setStatusBarColor(Color.parseColor("#090B10"));
            getWindow().setNavigationBarColor(Color.parseColor("#090B10"));
        }

        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundColor(Color.parseColor("#08090A"));
        layout.setPadding(48, 48, 48, 48);

        TextView title = new TextView(this);
        title.setText("SOKO MOBILE");
        title.setTextColor(Color.parseColor("#FFFFFF"));
        title.setTextSize(26);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);

        TextView subtitle = new TextView(this);
        subtitle.setText("Glassmorphic Companion Controller\nBLE & Hotspot Active");
        subtitle.setTextColor(Color.parseColor("#8A8F98"));
        subtitle.setTextSize(14);
        subtitle.setGravity(Gravity.CENTER);
        subtitle.setPadding(0, 24, 0, 48);

        TextView status = new TextView(this);
        status.setText("● Ready for Pairing with Desktop Island");
        status.setTextColor(Color.parseColor("#30D158"));
        status.setTextSize(13);
        status.setGravity(Gravity.CENTER);

        layout.addView(title);
        layout.addView(subtitle);
        layout.addView(status);

        setContentView(layout);
    }
}
EOF
  fi

  if [ "${APP_ID}" = "mobile" ]; then
    cat <<EOF > "${WORK}/src/com/soko/mobile/SokoBackgroundService.java"
package com.soko.mobile;

import android.app.Service;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.wifi.WifiManager;
import android.os.PowerManager;
import android.os.IBinder;
import android.os.Build;
import android.util.Log;

public class SokoBackgroundService extends Service {
    private static final String TAG = "SokoBgService";
    public static final String CHANNEL_ID = "soko_foreground_link";
    public static final int NOTIF_ID = 8766;

    public static final String ACTION_ACQUIRE_WAKELOCK = "com.soko.mobile.ACTION_ACQUIRE_WAKELOCK";
    public static final String ACTION_RELEASE_WAKELOCK = "com.soko.mobile.ACTION_RELEASE_WAKELOCK";

    private PowerManager.WakeLock wakeLock = null;
    private WifiManager.WifiLock wifiLock = null;

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        startInForeground();
        Log.i(TAG, "Soko Persistent Foreground Service started.");
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Soko Dynamic Island Link",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Maintains background connectivity and notification mirroring to Desktop Dynamic Island.");
            channel.setShowBadge(false);
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) {
                nm.createNotificationChannel(channel);
            }
        }
    }

    private void startInForeground() {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pendingIntent = PendingIntent.getActivity(
            this,
            0,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0)
        );

        Notification.Builder builder;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            builder = new Notification.Builder(this, CHANNEL_ID);
        } else {
            builder = new Notification.Builder(this);
        }

        builder.setContentTitle("Soko Link Active")
               .setContentText("Mirroring phone alerts to Desktop Dynamic Island")
               .setSmallIcon(android.R.drawable.stat_notify_sync)
               .setContentIntent(pendingIntent)
               .setOngoing(true);

        Notification notification = builder.build();
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(
                NOTIF_ID,
                notification,
                android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE |
                android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            );
        } else if (Build.VERSION.SDK_INT >= 29) {
            startForeground(
                NOTIF_ID,
                notification,
                android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE
            );
        } else {
            startForeground(NOTIF_ID, notification);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        startInForeground();
        if (intent != null) {
            String action = intent.getAction();
            if (ACTION_ACQUIRE_WAKELOCK.equals(action)) {
                acquireLocks();
            } else if (ACTION_RELEASE_WAKELOCK.equals(action)) {
                releaseLocks();
            }
        }
        return START_STICKY;
    }

    private synchronized void acquireLocks() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Soko:BgServiceWakeLock");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(1800000L); // 30 min safety cap
                Log.i(TAG, "Background service acquired WakeLock");
            }

            if (wifiLock == null) {
                WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wm != null) {
                    int mode = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q)
                        ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                        : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                    wifiLock = wm.createWifiLock(mode, "Soko:BgServiceWifiLock");
                    wifiLock.setReferenceCounted(false);
                }
            }
            if (wifiLock != null && !wifiLock.isHeld()) {
                wifiLock.acquire();
                Log.i(TAG, "Background service acquired WifiLock");
            }
        } catch (Exception e) {
            Log.w(TAG, "Failed to acquire locks in service: " + e.getMessage());
        }
    }

    private synchronized void releaseLocks() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
                Log.i(TAG, "Background service released WakeLock");
            }
            if (wifiLock != null && wifiLock.isHeld()) {
                wifiLock.release();
                Log.i(TAG, "Background service released WifiLock");
            }
        } catch (Exception e) {
            Log.w(TAG, "Failed to release locks in service: " + e.getMessage());
        }
    }

    @Override
    public void onDestroy() {
        releaseLocks();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
EOF

    cat <<EOF > "${WORK}/src/com/soko/mobile/BootReceiver.java"
package com.soko.mobile;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.util.Log;

public class BootReceiver extends BroadcastReceiver {
    private static final String TAG = "SokoBootReceiver";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(action) ||
            "android.intent.action.QUICKBOOT_POWERON".equals(action)) {
            Log.i(TAG, "Device booted. Starting Soko background service...");
            Intent serviceIntent = new Intent(context, SokoBackgroundService.class);
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(serviceIntent);
                } else {
                    context.startService(serviceIntent);
                }
            } catch (Exception e) {
                Log.e(TAG, "Failed starting Soko background service on boot", e);
            }
        }
    }
}
EOF

    cat <<EOF > "${WORK}/src/com/soko/mobile/SokoNotificationListener.java"
package com.soko.mobile;

import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.app.Notification;
import android.os.Bundle;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ApplicationInfo;
import android.util.Log;
import java.io.OutputStream;
import java.net.URL;

public class SokoNotificationListener extends NotificationListenerService {
    private static final String TAG = "SokoNotifListener";

    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        Log.i(TAG, "Soko Notification Listener connected and active!");
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;

        // Skip ongoing system notifications (e.g. music playback, active calls)
        if (sbn.isOngoing()) return;

        String packageName = sbn.getPackageName();
        if (packageName == null || packageName.equals(getPackageName())) {
            return;
        }

        Notification notification = sbn.getNotification();
        if (notification == null) return;

        Bundle extras = notification.extras;
        if (extras == null) return;

        CharSequence titleCs = extras.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence textCs = extras.getCharSequence(Notification.EXTRA_TEXT);
        CharSequence bigTextCs = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);

        String title = titleCs != null ? titleCs.toString() : "";
        String body = bigTextCs != null ? bigTextCs.toString() : (textCs != null ? textCs.toString() : "");

        if (title.isEmpty() && body.isEmpty()) {
            return;
        }

        PackageManager pm = getPackageManager();
        String appName = packageName;
        try {
            ApplicationInfo ai = pm.getApplicationInfo(packageName, 0);
            appName = pm.getApplicationLabel(ai).toString();
        } catch (Exception ignored) {}

        SharedPreferences prefs = getSharedPreferences("soko_prefs", MODE_PRIVATE);
        String bridgeIp = prefs.getString("bridge_ip", "");
        String pairToken = prefs.getString("pair_token", "");
        String pinnedFp = prefs.getString("cert_fp", "");
        // The address and pin are committed together by the native QR enrollment dialog.
        // Old unpinned/plaintext installations must scan a new QR before background mirroring.
        if (bridgeIp == null || !bridgeIp.matches("[0-9.]+:[0-9]{1,5}") ||
            pinnedFp == null || !pinnedFp.matches("(?i)SHA256:([0-9A-F]{2}:){31}[0-9A-F]{2}") ||
            pairToken == null || pairToken.trim().isEmpty()) return;
        String[] address = bridgeIp.split(":");
        String[] octets = address[0].split("\\\\.");
        if (address.length != 2 || octets.length != 4) return;
        try {
            int port = Integer.parseInt(address[1]);
            if (port < 1 || port > 65535) return;
            for (String octet : octets) {
                if (octet.isEmpty() || octet.length() > 3 || Integer.parseInt(octet) > 255) return;
            }
        } catch (NumberFormatException e) { return; }
        final String endpoint = "https://" + bridgeIp + "/api/notify";
        final String finalPairToken = pairToken;
        final String finalPinnedFp = pinnedFp;
        final String jsonPayload = "{"
            + "\"id\":\"" + escapeJson(sbn.getKey() != null ? sbn.getKey() : packageName + "_" + System.currentTimeMillis()) + "\","
            + "\"appName\":\"" + escapeJson(appName) + "\","
            + "\"packageName\":\"" + escapeJson(packageName) + "\","
            + "\"title\":\"" + escapeJson(title) + "\","
            + "\"body\":\"" + escapeJson(body) + "\""
            + "}";

        final String finalAppName = appName;
        final String finalTitle = title;

        new Thread(new Runnable() {
            @Override
            public void run() {
                javax.net.ssl.HttpsURLConnection conn = null;
                try {
                    URL url = new URL(endpoint);
                    if (!"https".equals(url.getProtocol()) ||
                        !url.getHost().matches("[0-9.]+") ||
                        !endpoint.equals(url.toString())) return;
                    conn = (javax.net.ssl.HttpsURLConnection) url.openConnection();
                    javax.net.ssl.TrustManager[] trustManagers = new javax.net.ssl.TrustManager[] {
                        new javax.net.ssl.X509TrustManager() {
                            public java.security.cert.X509Certificate[] getAcceptedIssuers() { return new java.security.cert.X509Certificate[0]; }
                            public void checkClientTrusted(java.security.cert.X509Certificate[] chain, String authType) throws java.security.cert.CertificateException {
                                throw new java.security.cert.CertificateException("Client certificates are not accepted");
                            }
                            public void checkServerTrusted(java.security.cert.X509Certificate[] chain, String authType) throws java.security.cert.CertificateException {
                                if (chain == null || chain.length == 0) throw new java.security.cert.CertificateException("No server certificate");
                                try {
                                    java.security.cert.X509Certificate leaf = chain[0];
                                    leaf.checkValidity();
                                    if (!leaf.getSubjectX500Principal().equals(leaf.getIssuerX500Principal())) {
                                        throw new java.security.cert.CertificateException("Bridge certificate is not self-signed");
                                    }
                                    leaf.verify(leaf.getPublicKey());
                                    String expectedHex = finalPinnedFp.substring(7).replace(":", "");
                                    byte[] expected = new byte[32];
                                    for (int i = 0; i < expected.length; i++) {
                                        expected[i] = (byte) Integer.parseInt(expectedHex.substring(i * 2, i * 2 + 2), 16);
                                    }
                                    byte[] actual = java.security.MessageDigest.getInstance("SHA-256").digest(leaf.getEncoded());
                                    if (!java.security.MessageDigest.isEqual(expected, actual)) {
                                        throw new java.security.cert.CertificateException("Bridge certificate fingerprint changed");
                                    }
                                } catch (java.security.cert.CertificateException ex) {
                                    throw ex;
                                } catch (Exception ex) {
                                    throw new java.security.cert.CertificateException("Bridge certificate validation failed", ex);
                                }
                            }
                        }
                    };
                    javax.net.ssl.SSLContext sc = javax.net.ssl.SSLContext.getInstance("TLS");
                    sc.init(null, trustManagers, new java.security.SecureRandom());
                    conn.setSSLSocketFactory(sc.getSocketFactory());
                    // Keep Android's default hostname verifier; it checks the enrolled IP SAN.
                    conn.setInstanceFollowRedirects(false);
                    conn.setRequestMethod("POST");
                    conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                    conn.setRequestProperty("Authorization", "Bearer " + finalPairToken.trim());
                    conn.setConnectTimeout(3000);
                    conn.setReadTimeout(3000);
                    conn.setDoOutput(true);

                    byte[] bytes = jsonPayload.getBytes("UTF-8");
                    OutputStream os = conn.getOutputStream();
                    os.write(bytes);
                    os.flush();
                    os.close();

                    int code = conn.getResponseCode();
                    Log.i(TAG, "Mirrored notification to desktop [" + code + "]: " + finalAppName + " - " + finalTitle);
                } catch (Exception e) {
                    Log.w(TAG, "Failed sending notification to " + endpoint + ": " + e.getMessage());
                } finally {
                    if (conn != null) conn.disconnect();
                }
            }
        }).start();
    }

    private String escapeJson(String s) {
        if (s == null) return "";
        return s.replace("\\\\", "\\\\\\\\")
                .replace("\"", "\\\\\"")
                .replace("\n", "\\\\n")
                .replace("\r", "\\\\r")
                .replace("\t", "\\\\t");
    }
}
EOF
  fi

  # 4. Compile Resources with AAPT2
  local AAPT_ASSETS=""
  if [ -d "${WORK}/assets" ] && [ "$(ls -A "${WORK}/assets")" ]; then
    AAPT_ASSETS="-A ${WORK}/assets"
  fi

  "${AAPT2}" compile --dir "${WORK}/res" -o "${WORK}/res.zip"
  "${AAPT2}" link -I "${PLATFORM_JAR}" \
    --auto-add-overlay \
    -R "${WORK}/res.zip" \
    --manifest "${WORK}/AndroidManifest.xml" \
    ${AAPT_ASSETS} \
    --java "${WORK}/gen" \
    -o "${WORK}/unaligned.apk"

  # 5. Compile Java Sources
  javac -source 8 -target 8 -d "${WORK}/obj" \
    -cp "${PLATFORM_JAR}" \
    "${WORK}/gen/com/soko/${APP_ID}/R.java" \
    $(find "${WORK}/src" -name "*.java")

  # 6. Convert Classes to DEX with D8
  "${D8}" --min-api 26 \
    --lib "${PLATFORM_JAR}" \
    --output "${WORK}/dex" \
    $(find "${WORK}/obj" -name "*.class")

  # 7. Add DEX to APK
  (cd "${WORK}/dex" && zip -u "${WORK}/unaligned.apk" classes.dex)

  # 8. Align APK with Zipalign
  "${ZIPALIGN}" -p -f 4 "${WORK}/unaligned.apk" "${WORK}/aligned.apk"

  # 9. Sign APK with apksigner (enforcing V1, V2, and V3 signatures)
  local FINAL_OUT="${OUTPUT_DIR}/${OUT_NAME}"
  "${APKSIGNER}" sign \
    --ks "${KEYSTORE}" \
    --ks-key-alias "${KEY_ALIAS}" \
    --ks-pass env:ANDROID_KEYSTORE_PASSWORD \
    --key-pass env:ANDROID_KEY_PASSWORD \
    --v1-signing-enabled true \
    --v2-signing-enabled true \
    --v3-signing-enabled true \
    --out "${FINAL_OUT}" \
    "${WORK}/aligned.apk"

  # 10. Verify signature
  "${APKSIGNER}" verify --verbose "${FINAL_OUT}"
  # Verify the produced artifact's signer, not just that its signature is valid.
  ANDROID_HOME="${SDK_HOME}" bash "${PROJECT_ROOT}/scripts/verify_apk_signature.sh" "${FINAL_OUT}"
  echo "Successfully generated signed APK: ${FINAL_OUT} ($(du -h "${FINAL_OUT}" | cut -f1))"
}

OUTPUT_DIR="${SOKO_APK_DIR:-${PROJECT_ROOT}/apks}"
mkdir -p "${OUTPUT_DIR}"

# Build Soko Desktop (Dynamic Island HUD for Android)
build_apk "desktop" "com.soko.desktop" "Soko HUD" "soko-desktop.apk" "${PROJECT_ROOT}/apps/desktop/dist"

# Build Soko Mobile (Mobile Companion Controller with native notification listener)
build_apk "mobile" "com.soko.mobile" "Soko Mobile" "soko-mobile.apk" "${PROJECT_ROOT}/apps/mobile/companion"

# Build Soko Mobile Lite (Clean companion without BIND_NOTIFICATION_LISTENER_SERVICE - 0 Play Protect warnings)
build_apk "companion" "com.soko.companion" "Soko Companion Lite" "soko-mobile-lite.apk" "${PROJECT_ROOT}/apps/mobile/companion"

echo "----------------------------------------------------"
echo "ALL APKS SUCCESSFULLY GENERATED IN ${OUTPUT_DIR}:"
echo "----------------------------------------------------"
ls -lh "${OUTPUT_DIR}"/*.apk

# Cleanup temp files
rm -rf "${BUILD_DIR}"
echo "Done!"
