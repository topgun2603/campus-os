import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

import 'homework_models.dart';

/// Something the pupil picked to attach: its name and its bytes.
class PickedAttachment {
  const PickedAttachment({
    required this.name,
    required this.bytes,
    required this.kind,
  });

  final String name;
  final Uint8List bytes;
  final HomeworkFileKind kind;
}

/// The phone's camera, gallery and file chooser, behind one interface so a
/// test never touches a platform channel. Null when the person cancelled.
abstract interface class AttachmentPicker {
  Future<PickedAttachment?> photo({required bool camera});
  Future<PickedAttachment?> document();
}

/// The camera and the gallery through image_picker, documents through
/// file_picker. Neither needs a storage permission: each hands the app a
/// copy of the one thing picked.
class DeviceAttachmentPicker implements AttachmentPicker {
  const DeviceAttachmentPicker();

  /// A notebook page stays legible at 2000px and 70% quality, and a hand-in
  /// of five pages stays under a few megabytes on a weak signal.
  static const _maxSide = 2000.0;
  static const _quality = 70;

  @override
  Future<PickedAttachment?> photo({required bool camera}) async {
    final file = await ImagePicker().pickImage(
      source: camera ? ImageSource.camera : ImageSource.gallery,
      maxWidth: _maxSide,
      maxHeight: _maxSide,
      imageQuality: _quality,
    );
    if (file == null) return null;
    return PickedAttachment(
      name: file.name,
      bytes: await file.readAsBytes(),
      kind: HomeworkFileKind.photo,
    );
  }

  @override
  Future<PickedAttachment?> document() async {
    final file = await FilePicker.pickFile(
      type: FileType.custom,
      // The server reads JPEG, PNG, WebP and PDF; anything else is a 415.
      allowedExtensions: const ['pdf', 'jpg', 'jpeg', 'png', 'webp'],
    );
    if (file == null) return null;
    final ext = (file.extension ?? '').toLowerCase();
    return PickedAttachment(
      name: file.name,
      bytes: await file.readAsBytes(),
      kind: switch (ext) {
        'pdf' => HomeworkFileKind.pdf,
        'jpg' || 'jpeg' || 'png' || 'webp' => HomeworkFileKind.photo,
        _ => HomeworkFileKind.file,
      },
    );
  }
}

final attachmentPickerProvider = Provider<AttachmentPicker>(
  (ref) => const DeviceAttachmentPicker(),
);
