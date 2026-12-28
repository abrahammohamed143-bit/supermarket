package com.supermarket.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;

/**
 * غلاف بسيط: التطبيق كله صفحة واحدة محلية في assets، والبيانات محفوظة على الجهاز.
 * الجسر AndroidBridge بيخلي الصفحة تشارك صورة القايمة أو ملف النسخة الاحتياطية
 * عن طريق شاشة المشاركة في أندرويد (واتساب وغيره).
 */
public class MainActivity extends Activity {
    private static final String APP_ASSET_PREFIX = "file:///android_asset/";
    private static final int FILE_CHOOSER_REQUEST = 1001;

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        // عشان الملفات المحلية والكاش يشتغلوا من غير إنترنت
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);

        webView.addJavascriptInterface(new AndroidBridge(), "AndroidBridge");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleExternalUrl(request.getUrl().toString());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleExternalUrl(url);
            }
        });

        // اختيار صورة للصنف من الكاميرا أو من ملفات الموبايل
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                Intent intent = params.createIntent();
                try {
                    startActivityForResult(intent, FILE_CHOOSER_REQUEST);
                } catch (ActivityNotFoundException error) {
                    filePathCallback = null;
                    return false;
                }
                return true;
            }
        });

        setContentView(webView);
        webView.loadUrl(APP_ASSET_PREFIX + "index.html");
    }

    private boolean handleExternalUrl(String url) {
        if (url.startsWith(APP_ASSET_PREFIX)) {
            return false;
        }
        if (url.startsWith("http://") || url.startsWith("https://")) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            } catch (ActivityNotFoundException ignored) {
                // مفيش تطبيق يقدر يفتح اللينك ده
            }
        }
        return true;
    }

    private void showToast(final String message) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Toast.makeText(MainActivity.this, message, Toast.LENGTH_SHORT).show();
            }
        });
    }

    /** الجسر بين الصفحة وأندرويد. */
    private class AndroidBridge {

        @JavascriptInterface
        public void shareText(final String text) {
            if (text == null || text.trim().isEmpty()) {
                return;
            }
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    Intent intent = new Intent(Intent.ACTION_SEND);
                    intent.setType("text/plain");
                    intent.putExtra(Intent.EXTRA_TEXT, text);
                    try {
                        startActivity(Intent.createChooser(intent, "مشاركة القايمة"));
                    } catch (ActivityNotFoundException error) {
                        showToast("مفيش تطبيق يشارك النص ده");
                    }
                }
            });
        }

        @JavascriptInterface
        public void shareBase64(final String filename, final String mimeType, final String base64) {
            if (base64 == null || base64.isEmpty()) {
                return;
            }
            final byte[] bytes;
            try {
                bytes = Base64.decode(base64, Base64.DEFAULT);
            } catch (IllegalArgumentException error) {
                showToast("الملف مش سليم");
                return;
            }
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        File dir = new File(getCacheDir(), "shared");
                        if (!dir.exists() && !dir.mkdirs()) {
                            showToast("مش عارف أجهز الملف للمشاركة");
                            return;
                        }
                        File file = new File(dir, safeFileName(filename));
                        FileOutputStream output = new FileOutputStream(file);
                        output.write(bytes);
                        output.close();

                        Uri uri = FileProvider.getUriForFile(
                                MainActivity.this,
                                getPackageName() + ".fileprovider",
                                file);
                        Intent intent = new Intent(Intent.ACTION_SEND);
                        intent.setType(mimeType == null || mimeType.isEmpty() ? "*/*" : mimeType);
                        intent.putExtra(Intent.EXTRA_STREAM, uri);
                        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivity(Intent.createChooser(intent, "مشاركة الملف"));
                    } catch (Exception error) {
                        showToast("مش عارف أجهز الملف للمشاركة");
                    }
                }
            });
        }
    }

    private String safeFileName(String filename) {
        if (filename == null || filename.trim().isEmpty()) {
            return "file";
        }
        String cleaned = filename.replace("/", "-").replace("\\", "-").trim();
        if (cleaned.isEmpty()) {
            return "file";
        }
        return cleaned;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQUEST) {
            if (filePathCallback == null) {
                super.onActivityResult(requestCode, resultCode, data);
                return;
            }
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    ArrayList<Uri> uris = new ArrayList<>();
                    for (int i = 0; i < count; i++) {
                        uris.add(data.getClipData().getItemAt(i).getUri());
                    }
                    results = uris.toArray(new Uri[0]);
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        super.onBackPressed();
    }
}
