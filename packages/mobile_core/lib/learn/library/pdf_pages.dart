import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Draws the pages of a PDF on the phone, for reading downloaded notes with
/// no signal.
///
/// Android's own `PdfRenderer` through a small channel in MainActivity.kt -
/// no package, no PDF engine shipped in the app. Each page comes back as a
/// PNG at the width asked for.
abstract interface class PdfPages {
  Future<int> count(String path);
  Future<Uint8List> render(String path, int page, {required int width});
}

class ChannelPdfPages implements PdfPages {
  const ChannelPdfPages();

  static const _channel = MethodChannel('com.lurasoftwaresolutions/pdf');

  @override
  Future<int> count(String path) async =>
      (await _channel.invokeMethod<int>('count', {'path': path})) ?? 0;

  @override
  Future<Uint8List> render(String path, int page, {required int width}) async =>
      (await _channel.invokeMethod<Uint8List>('render', {
        'path': path,
        'page': page,
        'width': width,
      })) ??
      Uint8List(0);
}

final pdfPagesProvider = Provider<PdfPages>((ref) => const ChannelPdfPages());
