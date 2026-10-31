import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../l10n/app_localizations.dart';
import '../../theme/ais_tokens.dart';
import '../../ui/kit.dart';
import '../learn_files.dart';
import 'library_providers.dart';
import 'pdf_pages.dart';

/// Where a saved item's pages come from: its file on the phone, and how many
/// pages it has. Null when it is not saved (any more).
final _readerProvider = FutureProvider.autoDispose
    .family<({String path, int pages, DownloadedItem item})?, String>((
      ref,
      id,
    ) async {
      final saved = (await ref.watch(downloadsProvider.future))[id];
      if (saved == null) return null;
      final path = await ref.watch(learnFilesProvider).pathOf(saved.file);
      if (path == null) return null;
      if (saved.contentType != 'application/pdf') {
        return (path: path, pages: 0, item: saved);
      }
      final pages = await ref.watch(pdfPagesProvider).count(path);
      return (path: path, pages: pages, item: saved);
    }, retry: (_, _) => null);

typedef _PageKey = ({String path, int page, int width});

final _pageProvider = FutureProvider.autoDispose.family<Uint8List, _PageKey>(
  (ref, k) =>
      ref.watch(pdfPagesProvider).render(k.path, k.page, width: k.width),
  retry: (_, _) => null,
);

/// Saved notes, read on the phone - signal or none. Pages are drawn as the
/// reader scrolls to them; a tap opens one page to pinch and zoom.
class ReaderScreen extends ConsumerWidget {
  const ReaderScreen({super.key, required this.itemId});

  final String itemId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final reader = ref.watch(_readerProvider(itemId));
    final title = reader.value?.item.title;
    return Scaffold(
      appBar: AisAppBar(
        title: title ?? l.learnLibReaderTitle,
        subtitle: reader.value == null
            ? null
            : l.learnLibReaderPages(reader.value!.pages),
      ),
      body: SafeArea(
        top: false,
        child: switch (reader) {
          AsyncData(value: null) => _panel(
            StatePanel(
              state: ScreenState.empty,
              title: l.learnLibNotSavedTitle,
              message: l.learnLibNotSavedBody,
            ),
          ),
          AsyncData(:final value?) when value.pages == 0 => _panel(
            StatePanel(
              state: ScreenState.empty,
              title: l.learnLibCannotShowTitle,
              message: l.learnLibCannotShowBody,
            ),
          ),
          AsyncData(:final value?) => LayoutBuilder(
            builder: (context, box) {
              final width =
                  (box.maxWidth * MediaQuery.devicePixelRatioOf(context))
                      .round();
              return ListView.separated(
                key: const Key('reader-pages'),
                padding: const EdgeInsets.all(AisSpace.base),
                itemCount: value.pages,
                separatorBuilder: (_, _) =>
                    const SizedBox(height: AisSpace.base),
                itemBuilder: (context, i) => _Page(
                  page: (path: value.path, page: i, width: width),
                  label: l.learnLibReaderPage(i + 1, value.pages),
                ),
              );
            },
          ),
          AsyncError(:final error) => _panel(
            StatePanel(
              state: ScreenState.error,
              title: error is MissingPluginException
                  ? l.learnLibCannotShowTitle
                  : l.learnLibReaderError,
              message: error is MissingPluginException
                  ? l.learnLibCannotShowBody
                  : l.nothingWritten,
              action: l.retry,
              onAction: () => ref.invalidate(_readerProvider(itemId)),
            ),
          ),
          _ => const Padding(
            padding: EdgeInsets.all(AisSpace.base),
            child: Shimmer(
              key: Key('state-loading'),
              child: SkeletonBox(height: 480, radius: AisRadius.inner),
            ),
          ),
        },
      ),
    );
  }

  Widget _panel(Widget child) => ListView(
    padding: const EdgeInsets.all(AisMobileLayout.gutter),
    children: [child],
  );
}

class _Page extends ConsumerWidget {
  const _Page({required this.page, required this.label});

  final _PageKey page;
  final String label;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = context.tokens;
    final png = ref.watch(_pageProvider(page));
    return Semantics(
      label: label,
      image: true,
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: t.colorSurfaceCard,
          borderRadius: BorderRadius.circular(AisRadius.chip),
          boxShadow: t.shadowRaised,
        ),
        child: switch (png) {
          AsyncData(:final value) => GestureDetector(
            onTap: () => Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (_) => _Zoom(png: value, label: label),
              ),
            ),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(AisRadius.chip),
              child: Image.memory(
                value,
                fit: BoxFit.fitWidth,
                gaplessPlayback: true,
              ),
            ),
          ),
          AsyncError() => const AspectRatio(
            aspectRatio: 1 / 1.414,
            child: Center(child: Icon(Icons.broken_image_rounded)),
          ),
          _ => const AspectRatio(
            aspectRatio: 1 / 1.414,
            child: Shimmer(child: SkeletonBox(height: double.infinity)),
          ),
        },
      ),
    );
  }
}

/// One page, to pinch and zoom.
class _Zoom extends StatelessWidget {
  const _Zoom({required this.png, required this.label});

  final Uint8List png;
  final String label;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AisAppBar(title: label),
    body: InteractiveViewer(
      minScale: 1,
      maxScale: 5,
      child: Center(child: Image.memory(png, semanticLabel: label)),
    ),
  );
}
