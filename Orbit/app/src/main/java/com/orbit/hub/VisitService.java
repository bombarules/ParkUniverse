package com.orbit.hub;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.DateFormat;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

/**
 * Automatic check-ins with the screen off.
 *
 * A location foreground service (an always-on notification says it is running) that notices when this phone arrives
 * at a park or pool and when it leaves, the same rules as visits.js:
 *   arrive = two or more readings within 150 m of a property's center over at least 2 minutes,
 *   leave  = a reading more than 250 m away after 3 minutes without one inside, or arriving somewhere else.
 * Each visit is a "checkin" item. It is sent to Supabase right away with the access token the app last handed over;
 * if that fails (token expired, no signal) it waits in a queue, and the app saves it the next time it opens.
 * Only arrival and leaving times and the arrival point are kept, never a trail.
 *
 * Started and configured from the WebView (BombaNative.visitStart / visitToken / visitStop / visitTake).
 */
public class VisitService extends Service {
    static final String PREFS = "pu-visits";
    private static final String CH = "pu-visits";
    private static final int NOTE_ID = 7101;
    private static final double IN_M = 150, OUT_M = 250, MAX_ACC = 80;
    private static final long DWELL = 2 * 60000L, GONE = 3 * 60000L;

    private LocationManager lm;
    private HandlerThread thread;
    private Handler io;
    private LocationListener listener;

    /* candidate arrival */
    private String candPark = null;
    private long candFirst = 0;
    private int candN = 0;

    public static void start(Context c) {
        Intent i = new Intent(c, VisitService.class);
        if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
    }

    public static void stop(Context c) { c.stopService(new Intent(c, VisitService.class)); }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, MODE_PRIVATE); }

    @Override
    public void onCreate() {
        super.onCreate();
        thread = new HandlerThread("pu-visits");
        thread.start();
        io = new Handler(thread.getLooper());
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        showNote(currentText());
        io.post(this::flush);
        if (listener == null) startUpdates();
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        try { if (lm != null && listener != null) lm.removeUpdates(listener); } catch (Exception ignored) {}
        listener = null;
        /* stopping ends a visit in progress at the last time this phone was seen there */
        final Context ctx = this;
        io.post(() -> { closeCurrent(ctx, 0); flush(); thread.quitSafely(); });
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    /* ---------------- location ---------------- */

    private void startUpdates() {
        if (checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED
                && checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            stopSelf();
            return;
        }
        lm = (LocationManager) getSystemService(LOCATION_SERVICE);
        listener = new LocationListener() {
            @Override public void onLocationChanged(Location l) { io.post(() -> onFix(l)); }
            @Override public void onStatusChanged(String p, int s, Bundle b) {}
            @Override public void onProviderEnabled(String p) {}
            @Override public void onProviderDisabled(String p) {}
        };
        try {
            Looper lp = thread.getLooper();
            if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER))
                lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 45000L, 15f, listener, lp);
            if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER))
                lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 60000L, 25f, listener, lp);
        } catch (SecurityException e) {
            stopSelf();
        }
    }

    private void onFix(Location l) {
        if (l == null || (l.hasAccuracy() && l.getAccuracy() > MAX_ACC)) return;
        SharedPreferences p = prefs(this);
        if (!p.getBoolean("on", false) || p.getString("who", "").isEmpty()) return;
        long now = System.currentTimeMillis();
        double lng = l.getLongitude(), lat = l.getLatitude();
        JSONObject cur = current(this);
        String[] near = nearest(p, lng, lat);   /* name, distance */
        if (cur != null) {
            double d = meters(lng, lat, cur.optDouble("lng"), cur.optDouble("lat"));
            if (d <= OUT_M) {
                try { cur.put("last", now); } catch (Exception ignored) {}
                p.edit().putString("cur", cur.toString()).apply();
                candPark = null;
                return;
            }
            boolean elsewhere = near != null && Double.parseDouble(near[1]) <= IN_M && !near[0].equals(cur.optString("park"));
            if (now - cur.optLong("last") >= GONE) { closeCurrent(this, cur.optLong("last")); cur = null; showNote(currentText()); }
            else if (!elsewhere) return;
        }
        if (near == null || Double.parseDouble(near[1]) > IN_M) { candPark = null; return; }
        if (candPark == null || !candPark.equals(near[0])) { candPark = near[0]; candFirst = now; candN = 1; return; }
        candN++;
        if (candN >= 2 && now - candFirst >= DWELL) {
            if (cur != null) closeCurrent(this, now);
            openVisit(near[0], lng, lat, candFirst, now);
            candPark = null;
        }
    }

    /* ---------------- visits ---------------- */

    static JSONObject current(Context c) {
        String s = prefs(c).getString("cur", null);
        if (s == null) return null;
        try { return new JSONObject(s); } catch (Exception e) { return null; }
    }

    private void openVisit(String park, double lng, double lat, long inAt, long now) {
        SharedPreferences p = prefs(this);
        String who = p.getString("who", "");
        String id = "ci-" + Long.toString(now, 36) + Long.toString((long) (Math.random() * 1679616), 36);
        try {
            JSONObject props = new JSONObject().put("who", who).put("inAt", inAt).put("outAt", JSONObject.NULL)
                    .put("note", "").put("auto", true).put("bg", true);
            JSONObject row = new JSONObject().put("id", id).put("layer", "work").put("type", "checkin").put("park", park)
                    .put("lng", Math.round(lng * 1e6) / 1e6).put("lat", Math.round(lat * 1e6) / 1e6)
                    .put("label", (who + " at " + park).length() > 80 ? (who + " at " + park).substring(0, 80) : who + " at " + park)
                    .put("props", props).put("photo_count", 0).put("deleted", false).put("created_at", iso(now));
            JSONObject cur = new JSONObject().put("id", id).put("park", park).put("lng", lng).put("lat", lat).put("last", now).put("row", row);
            p.edit().putString("cur", cur.toString()).apply();
            queue(this, row);
            showNote(currentText());
            flush();
        } catch (Exception ignored) {}
    }

    /** Ends the visit in progress at its last-seen time (or at `at` if given). */
    static void closeCurrent(Context c, long at) {
        JSONObject cur = current(c);
        if (cur == null) return;
        prefs(c).edit().remove("cur").apply();
        try {
            JSONObject row = cur.getJSONObject("row");
            JSONObject props = row.getJSONObject("props");
            long end = at > 0 ? at : cur.optLong("last");
            props.put("outAt", Math.max(end, props.optLong("inAt")));
            queue(c, row);
        } catch (Exception ignored) {}
    }

    /** Keeps the newest version of each visit until it reaches the server and the app has taken it. */
    static synchronized void queue(Context c, JSONObject row) {
        SharedPreferences p = prefs(c);
        try {
            JSONObject q = new JSONObject(p.getString("queue", "{}"));
            JSONObject e = new JSONObject().put("row", row).put("sent", false);
            q.put(row.getString("id"), e);
            p.edit().putString("queue", q.toString()).apply();
        } catch (Exception ignored) {}
    }

    /** Sends unsent visits with the app's last access token. Failures stay queued. */
    private void flush() {
        SharedPreferences p = prefs(this);
        String url = p.getString("url", ""), key = p.getString("key", ""), token = p.getString("token", "");
        if (url.isEmpty() || key.isEmpty() || token.isEmpty()) return;
        try {
            JSONObject q = new JSONObject(p.getString("queue", "{}"));
            JSONArray rows = new JSONArray();
            java.util.Iterator<String> it = q.keys();
            while (it.hasNext()) { JSONObject e = q.getJSONObject(it.next()); if (!e.optBoolean("sent")) rows.put(e.getJSONObject("row")); }
            if (rows.length() == 0) return;
            HttpURLConnection h = (HttpURLConnection) new URL(url + "/rest/v1/items").openConnection();
            h.setRequestMethod("POST");
            h.setConnectTimeout(15000);
            h.setReadTimeout(20000);
            h.setDoOutput(true);
            h.setRequestProperty("Content-Type", "application/json");
            h.setRequestProperty("apikey", key);
            h.setRequestProperty("Authorization", "Bearer " + token);
            h.setRequestProperty("Prefer", "resolution=merge-duplicates,return=minimal");
            try (OutputStream o = h.getOutputStream()) { o.write(rows.toString().getBytes(StandardCharsets.UTF_8)); }
            int code = h.getResponseCode();
            h.disconnect();
            if (code >= 200 && code < 300) {
                synchronized (VisitService.class) {
                    JSONObject q2 = new JSONObject(p.getString("queue", "{}"));
                    for (int i = 0; i < rows.length(); i++) {
                        JSONObject r = rows.getJSONObject(i), e = q2.optJSONObject(r.getString("id"));
                        /* only mark it sent if it hasn't changed since (a visit that closed meanwhile goes again) */
                        if (e != null && e.getJSONObject("row").toString().equals(r.toString())) e.put("sent", true);
                    }
                    p.edit().putString("queue", q2.toString()).apply();
                }
            } else if (code == 401 || code == 403) {
                p.edit().putString("token", "").apply();   /* wait for the app to hand over a fresh one */
            }
        } catch (Exception ignored) {}
    }

    /** Called by the app: every visit recorded here (sent or not), so it lands in the phone's store too. */
    static synchronized String take(Context c) {
        SharedPreferences p = prefs(c);
        try {
            JSONObject q = new JSONObject(p.getString("queue", "{}"));
            JSONArray out = new JSONArray();
            JSONObject keep = new JSONObject();
            JSONObject cur = current(c);
            String curId = cur == null ? "" : cur.optString("id");
            java.util.Iterator<String> it = q.keys();
            while (it.hasNext()) {
                String id = it.next();
                JSONObject e = q.getJSONObject(id);
                out.put(e.getJSONObject("row"));
                /* the visit in progress stays, so its ending is sent later */
                if (id.equals(curId)) keep.put(id, e);
            }
            p.edit().putString("queue", keep.toString()).apply();
            return out.toString();
        } catch (Exception e) {
            return "[]";
        }
    }

    /* ---------------- helpers ---------------- */

    private static String[] nearest(SharedPreferences p, double lng, double lat) {
        try {
            JSONArray parks = new JSONArray(p.getString("parks", "[]"));
            String best = null;
            double bd = 1e12;
            for (int i = 0; i < parks.length(); i++) {
                JSONArray x = parks.getJSONArray(i);
                double d = meters(lng, lat, x.getDouble(1), x.getDouble(2));
                if (d < bd) { bd = d; best = x.getString(0); }
            }
            return best == null ? null : new String[]{best, String.valueOf(bd)};
        } catch (Exception e) {
            return null;
        }
    }

    private static double meters(double lng1, double lat1, double lng2, double lat2) {
        double R = 6371000, t = Math.PI / 180, dLat = (lat2 - lat1) * t, dLng = (lng2 - lng1) * t;
        double x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * t) * Math.cos(lat2 * t) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
        return 2 * R * Math.asin(Math.sqrt(x));
    }

    private static String iso(long t) {
        DateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return f.format(new Date(t));
    }

    private String currentText() {
        JSONObject cur = current(this);
        if (cur == null) return "Visits to parks and pools are logged automatically";
        String t = DateFormat.getTimeInstance(DateFormat.SHORT).format(new Date(cur.optJSONObject("row") != null
                ? cur.optJSONObject("row").optJSONObject("props").optLong("inAt") : cur.optLong("last")));
        return "At " + cur.optString("park") + " since " + t;
    }

    private void showNote(String text) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26)
            nm.createNotificationChannel(new NotificationChannel(CH, "Visit log", NotificationManager.IMPORTANCE_LOW));
        Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new Notification.Builder(this, CH)
                .setContentTitle("Park Universe is logging visits")
                .setContentText(text)
                .setSmallIcon(android.R.drawable.ic_menu_mylocation)
                .setContentIntent(pi)
                .setOngoing(true)
                .build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
        else startForeground(NOTE_ID, n);
    }
}
