package app.dayleaf.todo;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import okhttp3.Credentials;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.json.JSONException;
import org.json.JSONObject;

final class Dav {
    private static final int MAX_BYTES = 16 * 1024 * 1024;
    private final OkHttpClient client = new OkHttpClient.Builder()
            .followRedirects(false)
            .followSslRedirects(false)
            .callTimeout(60, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .build();

    JSONObject perform(JSONObject params) throws JSONException, IOException {
        HttpUrl url = HttpUrl.parse(params.getString("url"));
        if (url == null || !url.username().isEmpty() || !url.password().isEmpty() || url.query() != null || url.fragment() != null) {
            throw new IOException("请检查 WebDAV 地址，并在单独的输入框中填写登录信息");
        }
        String method = params.getString("method");
        if (!method.equals("GET") && !method.equals("PUT") && !method.equals("MKCOL")) {
            throw new IOException("不支持的 WebDAV 操作");
        }
        Request.Builder builder = new Request.Builder().url(url);
        JSONObject headers = params.optJSONObject("headers");
        if (headers != null) {
            for (Iterator<String> it = headers.keys(); it.hasNext();) {
                String name = it.next();
                switch (name.toLowerCase(Locale.ROOT)) {
                    case "if-none-match", "if-match", "content-type", "accept", "cache-control" ->
                            builder.header(name, headers.getString(name));
                }
            }
        }
        String user = params.optString("username");
        String pass = params.optString("password");
        if (!user.isEmpty() || !pass.isEmpty()) {
            builder.header("Authorization", Credentials.basic(user, pass, StandardCharsets.UTF_8));
        }
        RequestBody body = null;
        if ("PUT".equals(method)) {
            byte[] bytes = params.getString("body").getBytes(StandardCharsets.UTF_8);
            if (bytes.length > MAX_BYTES) throw new IOException("上传内容超过 16 MiB");
            body = RequestBody.create(bytes, null);
        }
        try (Response response = client.newCall(builder.method(method, body).build()).execute()) {
            ResponseBody source = response.body();
            if (source != null && (source.contentLength() > MAX_BYTES || source.source().request(MAX_BYTES + 1L))) {
                throw new IOException("WebDAV 响应超过 16 MiB");
            }
            String etag = response.header("ETag");
            return new JSONObject()
                    .put("status", response.code())
                    .put("body", source == null ? "" : source.string())
                    .put("etag", etag == null ? JSONObject.NULL : etag);
        }
    }

    void cancel() {
        client.dispatcher().cancelAll();
    }
}
