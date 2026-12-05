package com.orbit.hub;

import android.content.Context;
import android.net.Uri;
import android.webkit.WebResourceResponse;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

/**
 * The offline satellite map.
 *
 * Map pieces (256 px tiles) come from the USGS National Map imagery service, which is public domain
 * (USDA NAIP and USGS orthoimagery). Every piece the map asks for is answered here: from the phone's
 * storage when it has been saved, otherwise from USGS (and then saved), and with an empty piece when
 * there is no signal. "Download for offline" fetches all the pieces around the parks in one go.
 *
 * Pieces live in the app's private storage (files/offline/usgs/z/x/y), so they are removed with the app
 * and nothing else on the phone can read them.
 */
final class OfflineTiles {
    static final String HOST = "basemap.nationalmap.gov";
    static final String PATH = "/arcgis/rest/services/USGSImageryOnly/MapServer/tile/";
    private static final String UA = "ParkUniverse (park maintenance app; Android)";
    /** 1 x 1 transparent PNG, for pieces we don't have while offline. */
    private static final byte[] EMPTY = Base64Png.decode();

    interface Progress { void post(String json); }

    private final File root;
    private volatile boolean online = true;
    private volatile Job job;

    OfflineTiles(Context c) {
        root = new File(c.getFilesDir(), "offline/usgs");
    }

    void setOnline(boolean on) { online = on; }

    private File file(int z, int x, int y) {
        return new File(root, z + "/" + x + "/" + y);
    }

    /** Answers a map-piece request, or returns null if the request isn't one. Runs on a WebView worker thread. */
    WebResourceResponse serve(Uri u) {
        if (u == null || !"https".equals(u.getScheme()) || !HOST.equals(u.getHost())) return null;
        String p = u.getPath();
        if (p == null || !p.startsWith(PATH)) return null;
        String[] s = p.substring(PATH.length()).split("/");
        if (s.length != 3) return null;
        int z, y, x;
        try {
            z = Integer.parseInt(s[0]);
            y = Integer.parseInt(s[1]);
            x = Integer.parseInt(s[2]);
        } catch (NumberFormatException e) {
            return null;
        }
        if (z < 0 || z > 22 || x < 0 || y < 0 || x >= (1 << z) || y >= (1 << z)) return empty();
        File f = file(z, x, y);
        if (f.length() > 0) {
            try {
                return image(sniff(f), new FileInputStream(f));
            } catch (IOException ignored) {
            }
        }
        if (!online) return empty();
        byte[] b = fetch(z, x, y);
        if (b == null) return empty();
        if (z <= 19) save(f, b);          // whatever you look at online is there offline later
        return image(sniff(b), new ByteArrayInputStream(b));
    }

    private static Map<String, String> headers() {
        Map<String, String> h = new HashMap<>();
        h.put("Access-Control-Allow-Origin", "*");
        h.put("Cache-Control", "max-age=86400");
        return h;
    }

    private static WebResourceResponse image(String type, InputStream in) {
        return new WebResourceResponse(type, null, 200, "OK", headers(), in);
    }

    private static WebResourceResponse empty() {
        return image("image/png", new ByteArrayInputStream(EMPTY));
    }

    private static String sniff(byte[] b) {
        return b.length > 1 && (b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xD8 ? "image/jpeg" : "image/png";
    }

    private static String sniff(File f) {
        try (FileInputStream in = new FileInputStream(f)) {
            byte[] b = new byte[2];
            return in.read(b) == 2 ? sniff(b) : "image/png";
        } catch (IOException e) {
            return "image/png";
        }
    }

    private static byte[] fetch(int z, int x, int y) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL("https://" + HOST + PATH + z + "/" + y + "/" + x).openConnection();
            c.setConnectTimeout(8000);
            c.setReadTimeout(20000);
            c.setRequestProperty("User-Agent", UA);
            if (c.getResponseCode() != 200) return null;
            String ct = c.getContentType();
            if (ct != null && !ct.startsWith("image/")) return null;
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream(32768);
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                byte[] b = out.toByteArray();
                return b.length > 60 ? b : null;
            }
        } catch (IOException e) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** Writes to a temporary file first, so a half-written piece is never served. */
    private static void save(File f, byte[] b) {
        try {
            File dir = f.getParentFile();
            if (dir != null && !dir.isDirectory() && !dir.mkdirs() && !dir.isDirectory()) return;
            File tmp = new File(f.getPath() + ".part" + Thread.currentThread().getId());
            try (FileOutputStream out = new FileOutputStream(tmp)) {
                out.write(b);
            }
            if (!tmp.renameTo(f)) tmp.delete();
        } catch (IOException ignored) {
        }
    }

    /* ---------------- download for offline ---------------- */

    private static final class Job {
        volatile boolean cancelled;
    }

    /** tiles: "z/x/y" strings. Progress goes to cb about three times a second, and once more at the end. */
    void download(final List<String> tiles, final Progress cb) {
        cancel();
        final Job j = new Job();
        job = j;
        final int total = tiles.size();
        final AtomicInteger done = new AtomicInteger(), failed = new AtomicInteger(), had = new AtomicInteger();
        final AtomicLong bytes = new AtomicLong();
        final ExecutorService pool = Executors.newFixedThreadPool(4);
        for (final String t : tiles) {
            pool.execute(() -> {
                try {
                    if (j.cancelled) return;
                    String[] s = t.split("/");
                    int z = Integer.parseInt(s[0]), x = Integer.parseInt(s[1]), y = Integer.parseInt(s[2]);
                    File f = file(z, x, y);
                    if (f.length() > 0) { had.incrementAndGet(); return; }
                    byte[] b = null;
                    for (int attempt = 0; attempt < 3 && b == null && !j.cancelled; attempt++) {
                        if (attempt > 0) try { Thread.sleep(1500L * attempt); } catch (InterruptedException e) { return; }
                        b = fetch(z, x, y);
                    }
                    if (b == null) { if (!j.cancelled) failed.incrementAndGet(); return; }
                    save(f, b);
                    bytes.addAndGet(b.length);
                } catch (Exception e) {
                    failed.incrementAndGet();
                } finally {
                    done.incrementAndGet();
                }
            });
        }
        pool.shutdown();
        new Thread(() -> {
            try {
                while (!pool.awaitTermination(350, TimeUnit.MILLISECONDS)) {
                    cb.post(status(j, total, done.get(), failed.get(), had.get(), bytes.get(), false));
                    if (j.cancelled) { pool.shutdownNow(); }
                }
            } catch (InterruptedException ignored) {
            }
            if (job == j) job = null;
            cb.post(status(j, total, done.get(), failed.get(), had.get(), bytes.get(), true));
        }).start();
    }

    private static String status(Job j, int total, int done, int failed, int had, long bytes, boolean finished) {
        try {
            JSONObject o = new JSONObject();
            o.put("total", total);
            o.put("done", done);
            o.put("failed", failed);
            o.put("had", had);
            o.put("bytes", bytes);
            o.put("finished", finished);
            o.put("cancelled", j.cancelled);
            return o.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    void cancel() {
        Job j = job;
        if (j != null) j.cancelled = true;
    }

    boolean running() { return job != null; }

    /** {"tiles": n, "bytes": n, "running": bool} */
    String info() {
        long[] c = new long[2];
        count(root, c);
        try {
            JSONObject o = new JSONObject();
            o.put("tiles", c[0]);
            o.put("bytes", c[1]);
            o.put("running", running());
            return o.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    private static void count(File d, long[] c) {
        File[] fs = d.listFiles();
        if (fs == null) return;
        for (File f : fs) {
            if (f.isDirectory()) count(f, c);
            else if (!f.getName().contains(".part")) { c[0]++; c[1] += f.length(); }
        }
    }

    void clear() {
        cancel();
        delete(root);
    }

    private static void delete(File f) {
        File[] fs = f.listFiles();
        if (fs != null) for (File c : fs) delete(c);
        f.delete();
    }

    /** Kept apart so the PNG bytes are easy to see. */
    private static final class Base64Png {
        static byte[] decode() {
            return android.util.Base64.decode(
                    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4XmNgYGBgAAAABQABGWkDzwAAAABJRU5ErkJggg==",
                    android.util.Base64.DEFAULT);
        }
    }
}
