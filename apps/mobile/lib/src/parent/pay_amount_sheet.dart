import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/ais_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'parent_models.dart';
import 'parent_parts.dart';

/// How much of one bill to pay (S2-PAY-12, owner answer D32): any amount
/// from one rupee up to what is left, the whole of it preselected.
///
/// "What is left" is what the bill owes less any payment still in progress
/// on it - the same figure the server holds back - so the field's limit and
/// the server's agree. The server checks the amount again; this is a
/// courtesy that saves a round trip, not the rule.
///
/// Returns the amount in paise, or null if the family closed the sheet.
Future<int?> showPayAmountSheet(
  BuildContext context, {
  required Invoice invoice,
  required String childName,
  required int leftPaise,
  required int inProgressPaise,
}) {
  final l = AppLocalizations.of(context);
  return showAisSheet<int>(
    context,
    title: l.parentPaySheetTitle,
    subtitle: l.parentPayDescription(invoice.title, childName),
    scrollable: true,
    builder: (context) => PayAmountForm(
      leftPaise: leftPaise,
      inProgressPaise: inProgressPaise,
      onPay: (paise) => Navigator.of(context).pop(paise),
    ),
  );
}

/// Why an amount cannot be paid, or null when it can.
enum AmountProblem { empty, malformed, belowOneRupee, overLeft }

/// "4,200.50" or "₹ 4200" into paise; null when it is not an amount of
/// rupees with at most two places of paise.
int? paiseFromText(String text) {
  final cleaned = text.replaceAll(RegExp(r'[₹,\s]'), '');
  final match = RegExp(r'^(\d{1,9})(?:\.(\d{1,2}))?$').firstMatch(cleaned);
  if (match == null) return null;
  final rupees = int.parse(match[1]!);
  final fraction = (match[2] ?? '').padRight(2, '0');
  return rupees * 100 + int.parse(fraction);
}

/// What the field shows for [paise]: "4200", or "4200.50" - no grouping, so
/// the number pad can edit it.
String textFromPaise(int paise) {
  final rupees = paise ~/ 100;
  final rest = paise % 100;
  return rest == 0 ? '$rupees' : '$rupees.${rest.toString().padLeft(2, '0')}';
}

AmountProblem? amountProblem(String text, {required int leftPaise}) {
  if (text.trim().isEmpty) return AmountProblem.empty;
  final paise = paiseFromText(text);
  if (paise == null) return AmountProblem.malformed;
  if (paise < 100) return AmountProblem.belowOneRupee;
  if (paise > leftPaise) return AmountProblem.overLeft;
  return null;
}

/// The sheet's body: the amount, the reason it cannot be paid if it cannot,
/// and the button that hands over to the UPI app.
class PayAmountForm extends StatefulWidget {
  const PayAmountForm({
    super.key,
    required this.leftPaise,
    required this.inProgressPaise,
    required this.onPay,
  });

  final int leftPaise;
  final int inProgressPaise;
  final ValueChanged<int> onPay;

  @override
  State<PayAmountForm> createState() => _PayAmountFormState();
}

class _PayAmountFormState extends State<PayAmountForm> {
  late final TextEditingController _amount;
  bool _touched = false;

  @override
  void initState() {
    super.initState();
    final full = textFromPaise(widget.leftPaise);
    // The whole amount, selected: typing replaces it in one go.
    _amount = TextEditingController(text: full)
      ..selection = TextSelection(baseOffset: 0, extentOffset: full.length);
  }

  @override
  void dispose() {
    _amount.dispose();
    super.dispose();
  }

  void _submit() {
    setState(() => _touched = true);
    if (amountProblem(_amount.text, leftPaise: widget.leftPaise) != null) {
      return;
    }
    widget.onPay(paiseFromText(_amount.text)!);
  }

  void _payAll() {
    final full = textFromPaise(widget.leftPaise);
    setState(() {
      _amount.value = TextEditingValue(
        text: full,
        selection: TextSelection.collapsed(offset: full.length),
      );
    });
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final left = rupeesFromPaise(widget.leftPaise);
    final problem = amountProblem(_amount.text, leftPaise: widget.leftPaise);
    final paise = problem == null ? paiseFromText(_amount.text) : null;
    final whole = paise == widget.leftPaise;

    return SingleChildScrollView(
      padding: EdgeInsets.fromLTRB(
        AisMobileLayout.gutter,
        AisSpace.tight,
        AisMobileLayout.gutter,
        AisSpace.base + MediaQuery.viewInsetsOf(context).bottom,
      ),
      child: AisStack(
        gap: AisSpace.base,
        children: [
          Text(
            l.parentPayLeft(left),
            key: const ValueKey('pay-sheet-left'),
            style: context.style(AisMobileType.body, t.colorTextSecondary),
          ),
          if (widget.inProgressPaise > 0)
            InlineNotice(
              key: const ValueKey('pay-sheet-in-progress'),
              message: l.parentPayHeldInProgress(
                rupeesFromPaise(widget.inProgressPaise),
              ),
              tone: AisTone.info,
            ),
          TextField(
            key: const ValueKey('pay-sheet-amount'),
            controller: _amount,
            autofocus: true,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            inputFormatters: [
              FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]')),
              LengthLimitingTextInputFormatter(13),
            ],
            textInputAction: TextInputAction.done,
            style: AisMobileType.metric.copyWith(
              color: t.colorTextPrimary,
              fontFeatures: tabularFigures,
            ),
            decoration: InputDecoration(
              labelText: l.parentPayAmountLabel,
              prefixText: '₹ ',
              helperText: l.parentPayAmountHelp(left),
              helperMaxLines: 2,
              errorMaxLines: 2,
              errorText: _touched || _amount.text.isNotEmpty
                  ? switch (problem) {
                      AmountProblem.empty when _touched =>
                        l.parentPayAmountEmpty,
                      AmountProblem.malformed => l.parentPayAmountMalformed,
                      AmountProblem.belowOneRupee => l.parentPayAmountTooSmall,
                      AmountProblem.overLeft => l.parentPayAmountTooBig(left),
                      _ => null,
                    }
                  : null,
            ),
            onChanged: (_) => setState(() {}),
            onSubmitted: (_) => _submit(),
          ),
          if (!whole)
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: AisButton(
                key: const ValueKey('pay-sheet-all'),
                label: l.parentPayAll(left),
                variant: AisButtonVariant.text,
                size: AisButtonSize.small,
                onPressed: _payAll,
              ),
            ),
          AisButton(
            key: const ValueKey('pay-sheet-confirm'),
            label: paise == null
                ? l.parentPayWithUpi
                : l.parentPayAmountWithUpi(rupeesFromPaise(paise)),
            icon: Icons.lock_rounded,
            expand: true,
            onPressed: problem == null ? _submit : null,
          ),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(Icons.smartphone_rounded, size: 18, color: t.colorTextMuted),
              const SizedBox(width: AisSpace.tight),
              Expanded(
                child: Text(
                  l.parentPayUpiApps,
                  style: context.style(AisMobileType.caption, t.colorTextMuted),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
