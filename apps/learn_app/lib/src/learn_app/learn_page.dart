import 'package:flutter/material.dart';

import 'package:ai_school_mobile_core/l10n/app_localizations.dart';
import 'package:ai_school_mobile_core/theme/ais_tokens.dart';
import 'package:ai_school_mobile_core/theme/learn_style.dart';
import 'package:ai_school_mobile_core/ui/kit.dart';
import 'package:ai_school_mobile_core/learn_app/learn_course_parts.dart';
import 'package:ai_school_mobile_core/learn_app/learn_kit.dart';

/// One of the learning app's own pages (S3-MOB-21): a back button on the
/// page, a big title, and what the page holds under it - the look of the
/// course and lesson pages, without a cover. [bottom] pins a call to action
/// under the page, as the course page pins its buy bar.
class LearnPage extends StatelessWidget {
  const LearnPage({
    super.key,
    required this.title,
    required this.children,
    this.subtitle,
    this.bottom,
    this.onRefresh,
  });

  final String title;
  final String? subtitle;
  final List<Widget> children;
  final Widget? bottom;
  final Future<void> Function()? onRefresh;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final top = MediaQuery.paddingOf(context).top;
    Widget list = ListView(
      padding: EdgeInsets.fromLTRB(
        AisMobileLayout.gutter,
        top + AisSpace.tight,
        AisMobileLayout.gutter,
        AisSpace.section,
      ),
      children: [
        const Align(
          alignment: AlignmentDirectional.centerStart,
          child: LearnBackButton(onSurface: true),
        ),
        const SizedBox(height: AisSpace.base),
        Appear(
          child: Semantics(
            header: true,
            child: Text(
              title,
              style: context
                  .scripted(AisMobileType.headline)
                  .copyWith(
                    color: t.colorTextPrimary,
                    fontWeight: FontWeight.w800,
                  ),
            ),
          ),
        ),
        if (subtitle != null) ...[
          const SizedBox(height: 4),
          Text(
            subtitle!,
            style: AisMobileType.body.copyWith(color: t.colorTextMuted),
          ),
        ],
        const SizedBox(height: AisSpace.loose),
        ...children,
      ],
    );
    if (onRefresh != null) {
      list = RefreshIndicator(
        color: t.colorAccentIndigo,
        onRefresh: onRefresh!,
        child: list,
      );
    }
    return Scaffold(
      body: list,
      bottomNavigationBar: bottom == null ? null : LearnCtaBar(child: bottom!),
    );
  }
}

/// A page's list while it loads: rounded rows where each will be.
class LearnListSkeleton extends StatelessWidget {
  const LearnListSkeleton({super.key, this.rows = 3, this.height = 88});

  final int rows;
  final double height;

  @override
  Widget build(BuildContext context) {
    final shape = LearnStyle.of(context).shape;
    final scale = MediaQuery.textScalerOf(context).scale(1).clamp(1.0, 2.5);
    return Shimmer(
      key: const Key('state-loading'),
      child: AisStack(
        children: [
          for (var i = 0; i < rows; i++)
            SkeletonBox(
              width: double.infinity,
              height: height * scale,
              radius: shape.card,
            ),
        ],
      ),
    );
  }
}

/// A card that opens something: a disc, a title, a line under it, and a
/// chevron. The whole card is the target.
class LearnMenuCard extends StatelessWidget {
  const LearnMenuCard({
    super.key,
    required this.icon,
    required this.title,
    required this.onTap,
    this.subtitle,
    this.warm = false,
  });

  final IconData icon;
  final String title;
  final String? subtitle;
  final VoidCallback onTap;
  final bool warm;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    return AisCard(
      onTap: onTap,
      semanticLabel: subtitle == null ? title : '$title. $subtitle',
      padding: const EdgeInsets.symmetric(
        horizontal: AisMobileLayout.cardPadding,
        vertical: AisSpace.base,
      ),
      child: LearnFlexRow(
        reserve: 44 + AisSpace.base + 24,
        trailingGap: 0,
        leading: LearnIconDisc(icon: icon, size: 44, warm: warm),
        body: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              title,
              style: context
                  .scripted(AisMobileType.subtitle)
                  .copyWith(
                    color: t.colorTextPrimary,
                    fontWeight: FontWeight.w700,
                  ),
            ),
            if (subtitle != null)
              Text(
                subtitle!,
                style: AisMobileType.caption.copyWith(color: t.colorTextMuted),
              ),
          ],
        ),
        trailing: Icon(Icons.chevron_right_rounded, color: t.colorTextFaint),
      ),
    );
  }
}

/// Asks before something that cannot be undone from the phone - removing a
/// child's profile, unlinking a school, asking for the money back. True only
/// when the person chose [confirm].
Future<bool> confirmLearn(
  BuildContext context, {
  required String title,
  required String body,
  required String confirm,
  bool destructive = true,
}) async {
  final l = AppLocalizations.of(context);
  final answer = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      key: const Key('confirm-dialog'),
      title: Text(title),
      content: SingleChildScrollView(child: Text(body)),
      actions: [
        TextButton(
          key: const Key('confirm-cancel'),
          onPressed: () => Navigator.of(context).pop(false),
          child: Text(l.learnCancel),
        ),
        TextButton(
          key: const Key('confirm-ok'),
          onPressed: () => Navigator.of(context).pop(true),
          style: destructive
              ? TextButton.styleFrom(
                  foregroundColor: context.tokens.colorSemanticDanger,
                )
              : null,
          child: Text(confirm),
        ),
      ],
    ),
  );
  return answer ?? false;
}

/// A date as a person reads it, in their language: 28 Oct 2026.
String learnDate(BuildContext context, DateTime when) =>
    MaterialLocalizations.of(context).formatMediumDate(when.toLocal());
