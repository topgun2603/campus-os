import 'dart:typed_data';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/transport/crew.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

/// One answer on the pre-trip list.
class PreTripAnswer {
  const PreTripAnswer({required this.item, required this.passed, this.note});

  final PreTripItem item;
  final bool passed;
  final String? note;

  Map<String, Object?> toJson() => {
    'key': item.key,
    'label': item.label,
    'passed': passed,
    if (note != null && note!.trim().isNotEmpty) 'note': note!.trim(),
  };
}

/// What the sheet hands back: the answers, and the photo if one was taken.
class PreTripSheetResult {
  const PreTripSheetResult({required this.answers, this.photo});

  final List<PreTripAnswer> answers;
  final Uint8List? photo;
}

/// The phone's camera, behind a provider so a test never touches a platform channel.
/// Small on purpose: this waits in the outbox on a phone that may have no signal, and
/// the desk only has to see that the bus is empty. Null when the person cancelled.
final busPhotoCameraProvider = Provider<Future<Uint8List?> Function()>(
  (ref) => () async {
    final file = await ImagePicker().pickImage(
      source: ImageSource.camera,
      maxWidth: 1280,
      maxHeight: 1280,
      imageQuality: 60,
    );
    return file?.readAsBytes();
  },
);

/// The safety list before Start trip (S4-TRA-06). Every item is answered, one at a
/// time, with no "all fine" button: a tick that costs nothing checks nothing. A
/// problem does not stop the trip. It tells the transport desk, and the crew goes.
class CrewCheckSheet extends ConsumerStatefulWidget {
  const CrewCheckSheet({required this.items, super.key});

  final List<PreTripItem> items;

  @override
  ConsumerState<CrewCheckSheet> createState() => _CrewCheckSheetState();
}

class _CrewCheckSheetState extends ConsumerState<CrewCheckSheet> {
  Uint8List? _photo;

  final _passed = <String, bool>{};
  final _notes = <String, TextEditingController>{};

  @override
  void dispose() {
    for (final c in _notes.values) {
      c.dispose();
    }
    super.dispose();
  }

  bool get _complete => widget.items.every((i) => _passed.containsKey(i.key));
  bool get _anyProblem => _passed.values.any((p) => !p);

  void _finish() {
    Navigator.of(context).pop(
      PreTripSheetResult(
        answers: [
          for (final item in widget.items)
            PreTripAnswer(
              item: item,
              passed: _passed[item.key]!,
              note: _notes[item.key]?.text,
            ),
        ],
        photo: _photo,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final theme = Theme.of(context);
    return SafeArea(
      child: Padding(
        padding: EdgeInsets.only(
          bottom: MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: Column(
          key: const Key('crew-check-sheet'),
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 20, 20, 4),
              child: Text(l.crewCheckTitle, style: theme.textTheme.titleLarge),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 12),
              child: Text(l.crewCheckLead, style: theme.textTheme.bodyMedium),
            ),
            Flexible(
              child: ListView(
                shrinkWrap: true,
                padding: const EdgeInsets.symmetric(horizontal: 20),
                children: [
                  for (final item in widget.items) _row(l, theme, item),
                  Padding(
                    padding: const EdgeInsets.only(top: 8, bottom: 4),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        if (_photo != null)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 8),
                            child: ClipRRect(
                              borderRadius: BorderRadius.circular(16),
                              child: Image.memory(
                                _photo!,
                                key: const Key('crew-check-photo-preview'),
                                height: 120,
                                fit: BoxFit.cover,
                              ),
                            ),
                          ),
                        AisButton(
                          key: const Key('crew-check-photo'),
                          label: _photo == null
                              ? l.crewCheckPhotoAdd
                              : l.crewCheckPhotoAgain,
                          icon: Icons.photo_camera_outlined,
                          variant: AisButtonVariant.secondary,
                          expand: true,
                          onPressed: () async {
                            final bytes = await ref.read(busPhotoCameraProvider)();
                            if (bytes != null && mounted) {
                              setState(() => _photo = bytes);
                            }
                          },
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (_anyProblem)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Text(
                        l.crewCheckProblemNote,
                        key: const Key('crew-check-problem-note'),
                        style: theme.textTheme.bodySmall,
                      ),
                    ),
                  AisButton(
                    key: const Key('crew-check-start'),
                    label: l.crewStart,
                    icon: Icons.play_arrow_rounded,
                    size: AisButtonSize.large,
                    expand: true,
                    onPressed: _complete ? _finish : null,
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _row(AppLocalizations l, ThemeData theme, PreTripItem item) {
    final answer = _passed[item.key];
    return Padding(
      key: Key('crew-check-${item.key}'),
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(item.label, style: theme.textTheme.titleSmall),
          const SizedBox(height: 6),
          Row(
            children: [
              Expanded(
                child: ChoiceChip(
                  key: Key('crew-check-${item.key}-ok'),
                  label: Text(l.crewCheckOk),
                  selected: answer == true,
                  onSelected: (_) => setState(() => _passed[item.key] = true),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: ChoiceChip(
                  key: Key('crew-check-${item.key}-problem'),
                  label: Text(l.crewCheckProblem),
                  selected: answer == false,
                  onSelected: (_) => setState(() {
                    _passed[item.key] = false;
                    _notes.putIfAbsent(item.key, TextEditingController.new);
                  }),
                ),
              ),
            ],
          ),
          if (answer == false)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: TextField(
                key: Key('crew-check-${item.key}-note'),
                controller: _notes[item.key],
                maxLength: 300,
                decoration: InputDecoration(hintText: l.crewCheckNoteHint),
              ),
            ),
        ],
      ),
    );
  }
}
