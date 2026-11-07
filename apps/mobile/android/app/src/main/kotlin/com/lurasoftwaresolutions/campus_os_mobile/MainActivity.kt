package com.lurasoftwaresolutions.campus_os_mobile

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.concurrent.Executors

class MainActivity : FlutterActivity() {
    /**
     * Downloaded notes, read with no signal (S3-MOB-17,
     * lib/src/learn/library/pdf_pages.dart): Android's own PdfRenderer draws
     * a page to a PNG the app shows. One thread, because a renderer is not to
     * be used from two at once, and off the main one, because a dense page
     * takes a moment.
     */
    private val pdfThread = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.lurasoftwaresolutions/pdf")
            .setMethodCallHandler { call, result ->
                val path = call.argument<String>("path")
                if (path == null) {
                    result.error("bad_args", "No path.", null)
                    return@setMethodCallHandler
                }
                when (call.method) {
                    "count", "render" -> pdfThread.execute {
                        try {
                            val value: Any = if (call.method == "count") {
                                open(path) { it.pageCount }
                            } else {
                                val page = call.argument<Int>("page") ?: 0
                                val width = call.argument<Int>("width") ?: 1080
                                open(path) { render(it, page, width) }
                            }
                            main.post { result.success(value) }
                        } catch (e: Exception) {
                            main.post { result.error("pdf", e.message, null) }
                        }
                    }
                    else -> result.notImplemented()
                }
            }
    }

    /** The renderer owns the descriptor and closes it with itself. */
    private fun <T> open(path: String, block: (PdfRenderer) -> T): T {
        val fd = ParcelFileDescriptor.open(File(path), ParcelFileDescriptor.MODE_READ_ONLY)
        val renderer = PdfRenderer(fd)
        try {
            return block(renderer)
        } finally {
            renderer.close()
        }
    }

    private fun render(renderer: PdfRenderer, index: Int, width: Int): ByteArray {
        val page = renderer.openPage(index.coerceIn(0, renderer.pageCount - 1))
        try {
            val w = width.coerceIn(200, 2400)
            val h = (w.toFloat() * page.height / page.width).toInt().coerceAtLeast(1)
            val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            // A PDF page has no background of its own: paper is white.
            bitmap.eraseColor(Color.WHITE)
            page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
            val out = ByteArrayOutputStream()
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
            bitmap.recycle()
            return out.toByteArray()
        } finally {
            page.close()
        }
    }

    override fun onDestroy() {
        pdfThread.shutdown()
        super.onDestroy()
    }
}
