import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import 'package:campus_os_mobile_core/l10n/app_localizations.dart';
import 'package:campus_os_mobile_core/theme/cos_tokens.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';

import 'gallery_samples.dart';

/// One part of the gallery: every component of a kind, in every state.
///
/// The golden tests pump each section on its own, in light, dark and Hindi
/// (test/golden/kit_golden_test.dart), so a section is the unit a change to
/// the kit is reviewed in.
class GallerySection {
  const GallerySection(this.id, this.title, this.builder);

  final String id;
  final String title;
  final Widget Function(BuildContext context, GallerySamples s) builder;
}

final List<GallerySection> gallerySections = [
  GallerySection('type', 'Type', (c, s) => _TypeSection(s)),
  GallerySection('colour', 'Colour', (c, s) => const _ColourSection()),
  GallerySection('buttons', 'Buttons', (c, s) => _ButtonsSection(s)),
  GallerySection(
    'pills',
    'Pills, chips and badges',
    (c, s) => _PillsSection(s),
  ),
  GallerySection('cards', 'Cards and rows', (c, s) => _CardsSection(s)),
  GallerySection(
    'identity',
    'Avatars, marks and badges',
    (c, s) => _IdentitySection(s),
  ),
  GallerySection('charts', 'Charts and stats', (c, s) => _ChartsSection(s)),
  GallerySection('insights', 'Insight cards', (c, s) => _InsightsSection(s)),
  GallerySection('loading', 'Loading', (c, s) => const _LoadingSection()),
  GallerySection('states', 'Screen states', (c, s) => _StatesSection(s)),
  GallerySection(
    'shell',
    'Shell and child switcher',
    (c, s) => _ShellSection(s),
  ),
  GallerySection(
    'feedback',
    'Toasts, sheets and celebration',
    (c, s) => _FeedbackSection(s),
  ),
  GallerySection('chat-list', 'Chat list', (c, s) => _ChatListSection(s)),
  GallerySection('chat-thread', 'Chat thread', (c, s) => _ChatThreadSection(s)),
  GallerySection(
    'illustrations',
    'Illustrations',
    (c, s) => const _IllustrationsSection(),
  ),
  GallerySection(
    'attendance',
    'Attendance calendar',
    (c, s) => const _AttendanceSection(),
  ),
];

/// A section's frame: its title, then its items with their names.
class GalleryFrame extends StatelessWidget {
  const GalleryFrame({super.key, required this.title, required this.children});

  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(
      horizontal: CosMobileLayout.gutter,
      vertical: CosSpace.loose,
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(title, style: context.style(CosMobileType.headline)),
        const SizedBox(height: CosSpace.base),
        ...children,
      ],
    ),
  );
}

/// The name of the item below it, in the overline style.
class _Spec extends StatelessWidget {
  const _Spec(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: CosSpace.loose, bottom: CosSpace.tight),
    child: CosOverline(text),
  );
}

Widget _wrap(List<Widget> children) => Wrap(
  spacing: CosSpace.tight,
  runSpacing: CosSpace.tight,
  crossAxisAlignment: WrapCrossAlignment.center,
  children: children,
);

/// Monday to Saturday of one week, in the reader's language.
List<String> _weekdays(BuildContext context) {
  final locale = Localizations.localeOf(context).toLanguageTag();
  final monday = DateTime(2026, 10, 19);
  return [
    for (var i = 0; i < 6; i++)
      DateFormat.E(locale).format(monday.add(Duration(days: i))),
  ];
}

// ------------------------------------------------------------------ type

class _TypeSection extends StatelessWidget {
  const _TypeSection(this.s);

  final GallerySamples s;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final styles = {
      'display 32/800': CosMobileType.display,
      'metric 28/800': CosMobileType.metric,
      'headline 24/800': CosMobileType.headline,
      'title 18/700': CosMobileType.title,
      'subtitle 16/700': CosMobileType.subtitle,
      'body 15/500': CosMobileType.body,
      'label 14/700': CosMobileType.label,
      'caption 13/500': CosMobileType.caption,
    };
    return GalleryFrame(
      title: 'Type',
      children: [
        for (final MapEntry(:key, :value) in styles.entries) ...[
          _Spec(key),
          Text(
            key.startsWith('metric') ? s.statDue : s.attendanceSentence,
            style: context.style(value, t.colorTextPrimary),
          ),
        ],
        const _Spec('overline 11/700 mono'),
        CosOverline(s.attendanceLabel),
      ],
    );
  }
}

// ------------------------------------------------------------------ colour

class _ColourSection extends StatelessWidget {
  const _ColourSection();

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    Widget swatch(String name, Color bg, Color ink) => Container(
      width: 104,
      height: 64,
      padding: const EdgeInsets.all(CosSpace.tight),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(CosRadius.inner),
        border: Border.all(color: t.colorBorderHairline),
      ),
      alignment: Alignment.bottomLeft,
      child: Text(
        name,
        style: CosMobileType.caption.copyWith(
          color: ink,
          fontWeight: CosWeight.bold,
          height: 1.2,
        ),
      ),
    );
    return GalleryFrame(
      title: 'Colour',
      children: [
        const _Spec('surfaces and accent'),
        _wrap([
          swatch('ink', t.colorSurfaceInk, t.colorTextOnInk),
          swatch('paper', t.colorSurfacePaper, t.colorTextPrimary),
          swatch('card', t.colorSurfaceCard, t.colorTextPrimary),
          swatch('accent', t.colorAccentIndigo, t.colorTextOnAccent),
          swatch('selected', t.pillSelectedBg, t.pillSelectedInk),
          swatch('lime · AI', t.colorAccentLime, t.colorSurfaceInk),
        ]),
        const _Spec('semantic'),
        _wrap([
          for (final tone in [
            CosTone.positive,
            CosTone.attention,
            CosTone.alert,
            CosTone.info,
            CosTone.neutral,
          ])
            swatch(tone.name, tone.bg(t), tone.ink(t)),
        ]),
        const _Spec('module tints'),
        _wrap([
          for (final hue in CosHue.values)
            swatch(hue.name, hue.bg(t), hue.ink(t)),
        ]),
      ],
    );
  }
}

// ------------------------------------------------------------------ buttons

class _ButtonsSection extends StatelessWidget {
  const _ButtonsSection(this.s);

  final GallerySamples s;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    void none() {}
    return GalleryFrame(
      title: 'Buttons',
      children: [
        const _Spec('primary · large · full width'),
        CosButton(
          label: s.payButton,
          onPressed: none,
          size: CosButtonSize.large,
          expand: true,
          icon: Icons.lock_rounded,
        ),
        const _Spec('variants'),
        _wrap([
          CosButton(label: s.payButton, onPressed: none),
          CosButton(
            label: s.receiptsButton,
            onPressed: none,
            variant: CosButtonVariant.secondary,
          ),
          CosButton(
            label: s.browseButton,
            onPressed: none,
            variant: CosButtonVariant.tonal,
            icon: Icons.storefront_rounded,
          ),
          CosButton(
            label: s.seeMore,
            onPressed: none,
            variant: CosButtonVariant.text,
            trailingIcon: Icons.arrow_forward_rounded,
          ),
          CosButton(
            label: s.withdrawButton,
            onPressed: none,
            variant: CosButtonVariant.destructive,
          ),
        ]),
        const _Spec('states: busy · done · disabled'),
        _wrap([
          CosButton(label: s.submitButton, onPressed: none, busy: true),
          CosButton(
            label: s.submitButton,
            doneLabel: s.submittedButton,
            onPressed: none,
            done: true,
          ),
          CosButton(label: s.disabledButton, onPressed: null),
        ]),
        const _Spec('sizes'),
        _wrap([
          CosButton(label: l.done, onPressed: none, size: CosButtonSize.small),
          CosButton(label: l.done, onPressed: none),
          CosButton(label: l.done, onPressed: none, size: CosButtonSize.large),
        ]),
        const _Spec('on ink'),
        CosCard(
          kind: CosCardKind.ink,
          child: Row(
            children: [
              Expanded(
                child: CosButton(
                  label: s.trackButton,
                  onPressed: none,
                  variant: CosButtonVariant.onInk,
                  expand: true,
                ),
              ),
              const SizedBox(width: CosSpace.tight),
              Expanded(
                child: CosButton(
                  label: s.receiptsButton,
                  onPressed: none,
                  variant: CosButtonVariant.ghostOnInk,
                  expand: true,
                ),
              ),
            ],
          ),
        ),
        const _Spec('icon buttons'),
        _wrap([
          CosIconButton(
            icon: Icons.notifications_none_rounded,
            tooltip: l.notifications,
            onPressed: none,
            badge: true,
            filled: true,
          ),
          CosIconButton(
            icon: Icons.arrow_back_rounded,
            tooltip: MaterialLocalizations.of(context).backButtonTooltip,
            onPressed: none,
            filled: true,
          ),
          CosIconButton(
            icon: Icons.copy_rounded,
            tooltip: l.copyReference,
            onPressed: null,
          ),
          Container(
            decoration: BoxDecoration(
              color: t.colorSurfaceInk,
              borderRadius: BorderRadius.circular(CosRadius.card),
            ),
            child: CosIconButton(
              icon: Icons.notifications_none_rounded,
              tooltip: l.notifications,
              onPressed: none,
              onInk: true,
              filled: true,
              badge: true,
            ),
          ),
        ]),
      ],
    );
  }
}

// ------------------------------------------------------------------ pills

class _PillsSection extends StatefulWidget {
  const _PillsSection(this.s);

  final GallerySamples s;

  @override
  State<_PillsSection> createState() => _PillsSectionState();
}

class _PillsSectionState extends State<_PillsSection> {
  int _selected = 0;

  @override
  Widget build(BuildContext context) {
    final s = widget.s;
    const tones = [
      CosTone.positive,
      CosTone.attention,
      CosTone.alert,
      CosTone.accent,
      CosTone.info,
      CosTone.neutral,
    ];
    return GalleryFrame(
      title: 'Pills, chips and badges',
      children: [
        const _Spec('status pills · one per tone'),
        _wrap([
          for (var i = 0; i < tones.length; i++)
            StatusPill(label: s.pills[i], tone: tones[i]),
          StatusPill(
            label: s.pills[0],
            tone: CosTone.positive,
            icon: Icons.check_rounded,
          ),
        ]),
        const _Spec('delta chips · good, bad, neither, flat'),
        _wrap([
          DeltaChip(label: s.marksDelta, direction: 1, good: true),
          DeltaChip(label: s.attendanceDelta, direction: -1, good: false),
          DeltaChip(label: s.attendanceDelta, direction: 1),
          DeltaChip(label: s.attendanceDelta, direction: 0),
        ]),
        const _Spec('choice chips'),
        _wrap([
          for (var i = 0; i < s.classes.length; i++)
            CosChoiceChip(
              label: s.classes[i],
              selected: i == _selected,
              onTap: () => setState(() => _selected = i),
            ),
        ]),
        const _Spec('count badges'),
        _wrap(const [
          CountBadge(count: 3),
          CountBadge(count: 27),
          CountBadge(count: 120),
          CountBadge(count: 5, muted: true),
        ]),
      ],
    );
  }
}

// ------------------------------------------------------------------ cards

class _CardsSection extends StatelessWidget {
  const _CardsSection(this.s);

  final GallerySamples s;

  @override
  Widget build(BuildContext context) {
    final t = context.tokens;
    final l = AppLocalizations.of(context);
    Widget body(String title, String text, {bool onInk = false}) => Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: CosMobileType.title.copyWith(
            color: onInk ? t.colorTextOnInk : t.colorTextPrimary,
          ),
        ),
        const SizedBox(height: 4),
        Text(
          text,
          style: CosMobileType.body.copyWith(
            color: onInk ? t.colorTextOnInkSoft : t.colorTextMuted,
          ),
        ),
      ],
    );
    final tones = [CosTone.attention, CosTone.positive, CosTone.accent];
    return GalleryFrame(
      title: 'Cards and rows',
      children: [
        const _Spec('surface card · tappable'),
        CosCard(onTap: () {}, child: body(s.cardTitle, s.cardBody)),
        const _Spec('ink card · one per screen'),
        CosCard(
          kind: CosCardKind.ink,
          child: body(s.inkTitle, s.inkBody, onInk: true),
        ),
        const _Spec('tinted card'),
        CosCard(
          kind: CosCardKind.tinted,
          tone: CosTone.attention,
          child: Text(
            s.homeworkSupport,
            style: CosMobileType.subtitle.copyWith(color: t.pillPendingInk),
          ),
        ),
        CosSectionHeader(
          title: s.homeworkLabel,
          action: s.seeMore,
          onAction: () {},
        ),
        CosListGroup(
          children: [
            for (var i = 0; i < s.rows.length; i++)
              CosListRow(
                title: s.rows[i].$1,
                subtitle: s.rows[i].$2,
                leading: ModuleMark(
                  mark: markOf(s.rows[i].$1),
                  seed: s.rows[i].$1,
                ),
                trailingText: s.rows[i].$3,
                trailingTone: tones[i],
                onTap: () {},
              ),
            CosListRow(
              title: l.courseDiscussion,
              subtitle: switch (backlogItem('S3-API-17')) {
                final item? => l.courseDiscussionArrives(item),
                null => l.courseDiscussionLater,
              },
              leading: const ModuleMark(
                icon: Icons.forum_rounded,
                hue: CosHue.operations,
              ),
              enabled: false,
            ),
          ],
        ),
        const _Spec('boxed row · with a pill'),
        CosListRow(
          boxed: true,
          title: s.rows.first.$1,
          subtitle: s.rows.first.$2,
          leading: const ModuleMark(mark: 'MA', hue: CosHue.finance),
          trailing: StatusPill(label: s.pills[1], tone: CosTone.attention),
          onTap: () {},
        ),
        const _Spec('quick tiles'),
        Row(
          children: [
            for (final (i, (icon, hue)) in [
              (Icons.directions_bus_rounded, CosHue.operations),
              (Icons.account_balance_wallet_rounded, CosHue.finance),
              (Icons.auto_stories_rounded, CosHue.academics),
              (Icons.chat_bubble_rounded, CosHue.exams),
            ].indexed) ...[
              if (i > 0) const SizedBox(width: CosSpace.tight + 2),
              Expanded(
                child: QuickTile(
                  label: [l.navBus, l.navFees, l.navLearn, l.navMessages][i],
                  icon: icon,
                  hue: hue,
                  badge: i == 3 ? 2 : 0,
                  onTap: () {},
                ),
              ),
            ],
          ],
        ),
      ],
    );
  }
}

// ------------------------------------------------------------------ identity

class _IdentitySection extends StatelessWidget {
  const _IdentitySection(this.s);

  final GallerySamples s;

  @override
  Widget build(BuildContext context) {
    final names = [s.childA, s.childB, s.teacher, s.teacher2, s.parentName];
    return GalleryFrame(
      title: 'Avatars, marks and badges',
      children: [
        const _Spec('avatars · sizes, online, selected'),
        _wrap([
          CosAvatar(name: s.childA, size: 56, ring: true),
          CosAvatar(name: s.childB, size: 48),
          CosAvatar(name: s.teacher, online: true),
          CosAvatar(name: s.teacher2, size: 32),
          CosAvatar(name: s.groupName, icon: Icons.groups_rounded),
        ]),
        const _Spec('avatar stack'),
        AvatarStack(names: names),
        const _Spec('module marks'),
        _wrap([
          const ModuleMark(mark: 'MA', hue: CosHue.academics),
          const ModuleMark(mark: 'SC', hue: CosHue.exams),
          const ModuleMark(mark: 'FE', hue: CosHue.finance),
          const ModuleMark(mark: 'TT', hue: CosHue.operations),
          const ModuleMark(icon: Icons.quiz_rounded, tone: CosTone.positive),
          ModuleMark(mark: markOf(s.childA), seed: s.childA, size: 52),
        ]),
        const _Spec('achievements · earned and not yet'),
        _wrap([
          AchievementBadge(label: s.badges[0], icon: Icons.play_lesson_rounded),
          AchievementBadge(
            label: s.badges[1],
            icon: Icons.local_fire_department_rounded,
            hue: CosHue.finance,
          ),
          AchievementBadge(
            label: s.badges[2],
            icon: Icons.quiz_rounded,
            hue: CosHue.academics,
          ),
          AchievementBadge(
            label: s.badges[3],
            icon: Icons.nightlight_round,
            earned: false,
          ),
        ]),
        const _Spec('streak'),
        const Align(
          alignment: AlignmentDirectional.centerStart,
          child: StreakCounter(days: 7),
        ),
      ],
    );
  }
}

// ------------------------------------------------------------------ charts

class _ChartsSection extends StatelessWidget {
  const _ChartsSection(this.s);

  final GallerySamples s;

  @override
  Widget build(BuildContext context) {
    final days = _weekdays(context);
    return GalleryFrame(
      title: 'Charts and stats',
      children: [
        const _Spec('stat tiles'),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: StatTile(
                label: s.attendanceLabel.split(' · ').first,
                value: s.statAttendance,
                count: 96,
                format: (v) => '$v%',
                note: s.statAttendanceNote,
                delta: DeltaChip(label: '4%', direction: 1, good: true),
              ),
            ),
            const SizedBox(width: CosSpace.base),
            Expanded(
              child: StatTile(
                label: s.homeworkLabel.split(' · ').first,
                value: s.statHomework,
                note: s.statHomeworkNote,
              ),
            ),
          ],
        ),
        const SizedBox(height: CosSpace.base),
        StatTile(
          label: s.feesLabel,
          value: s.statDue,
          note: s.statDueNote,
          onInk: true,
        ),
        const _Spec('progress rings'),
        _wrap(const [
          ProgressRing(value: 0.25),
          ProgressRing(value: 0.62, size: 80),
          ProgressRing(value: 1, tone: CosTone.positive),
          ProgressRing(value: 0.4, tone: CosTone.attention, size: 48),
        ]),
        const _Spec('progress bars'),
        const CosStack(
          gap: CosSpace.base,
          children: [
            ProgressBar(value: 0.75),
            ProgressBar(value: 0.3, tone: CosTone.attention),
            ProgressBar(value: 1, tone: CosTone.positive),
          ],
        ),
        const _Spec('segments · paid and due'),
        SegmentBar(
          semanticLabel: s.feesSupport,
          segments: const [
            (value: 12600, tone: CosTone.positive),
            (value: 4200, tone: CosTone.attention),
          ],
        ),
        const _Spec('sparkline · with a target'),
        Sparkline(
          values: const [64, 68, 66, 71, 74, 78],
          target: 71,
          semanticLabel: s.marksTrend,
          height: 56,
        ),
        const _Spec('bars · this week'),
        MiniBarChart(
          values: const [30, 45, 25, 60, 50, 40],
          labels: days,
          semanticLabel: s.studySupport,
          highlight: 3,
          target: 40,
        ),
        const _Spec('week strip'),
        WeekStrip(
          days: const [
            DayMark.present,
            DayMark.present,
            DayMark.late,
            DayMark.absent,
            DayMark.holiday,
            DayMark.upcoming,
          ],
          labels: days,
          today: 4,
        ),
      ],
    );
  }
}

// ------------------------------------------------------------------ insights

class _InsightsSection extends StatelessWidget {
  const _InsightsSection(this.s);

  final GallerySamples s;

  @override
  Widget build(BuildContext context) {
    final days = _weekdays(context);
    return GalleryFrame(
      title: 'Insight cards',
      children: [
        CosStack(
          children: [
            InsightCard(
              label: s.attendanceLabel,
              icon: Icons.event_available_rounded,
              hue: CosHue.academics,
              sentence: s.attendanceSentence,
              support: s.attendanceSupport,
              delta: DeltaChip(
                label: s.attendanceDelta,
                direction: 1,
                good: true,
              ),
              visual: WeekStrip(
                days: List.filled(5, DayMark.present) + [DayMark.upcoming],
                labels: days,
                today: 4,
              ),
              placement: InsightVisualPlacement.below,
              action: s.seeMore,
              onTap: () {},
            ),
            InsightCard(
              label: s.feesLabel,
              icon: Icons.account_balance_wallet_rounded,
              hue: CosHue.finance,
              sentence: s.feesSentence,
              support: s.feesSupport,
              visual: const ProgressRing(value: 0.75, tone: CosTone.attention),
              tone: CosTone.attention,
              onTap: () {},
            ),
            InsightCard(
              label: s.marksLabel,
              icon: Icons.trending_up_rounded,
              hue: CosHue.exams,
              sentence: s.marksSentence,
              support: s.marksSupport,
              delta: DeltaChip(label: s.marksDelta, direction: 1, good: true),
              visual: Sparkline(
                values: const [64, 68, 66, 71, 74, 78],
                target: 71,
                semanticLabel: s.marksTrend,
                tone: CosTone.positive,
              ),
              placement: InsightVisualPlacement.below,
            ),
            InsightCard(
              label: s.studyLabel,
              icon: Icons.timer_rounded,
              hue: CosHue.operations,
              sentence: s.studySentence,
              support: s.studySupport,
              visual: MiniBarChart(
                values: const [30, 45, 25, 60, 50, 40],
                labels: days,
                semanticLabel: s.studySupport,
                height: 56,
              ),
              placement: InsightVisualPlacement.below,
            ),
            InsightCard(
              label: s.homeworkLabel,
              icon: Icons.edit_note_rounded,
              hue: CosHue.academics,
              sentence: s.homeworkSentence,
              support: s.homeworkSupport,
            ),
          ],
        ),
      ],
    );
  }
}

// ------------------------------------------------------------------ loading

class _LoadingSection extends StatelessWidget {
  const _LoadingSection();

  @override
  Widget build(BuildContext context) => const GalleryFrame(
    title: 'Loading',
    children: [
      _Spec('skeletons mirror the final layout'),
      Shimmer(
        child: CosStack(
          children: [
            SkeletonInsightCard(),
            Row(
              children: [
                Expanded(child: SkeletonStatTile()),
                SizedBox(width: CosSpace.base),
                Expanded(child: SkeletonStatTile()),
              ],
            ),
            SkeletonList(rows: 3),
          ],
        ),
      ),
    ],
  );
}

// ------------------------------------------------------------------ states

class _StatesSection extends StatelessWidget {
  const _StatesSection(this.s);

  final GallerySamples s;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    void none() {}
    return GalleryFrame(
      title: 'Screen states',
      children: [
        const _Spec('offline banner and queued marker'),
        OfflineBanner(
          offline: true,
          savedAt: s.savedAt,
          queued: 2,
          onRetry: none,
        ),
        const QueuedMarker(),
        const _Spec('empty'),
        StatePanel(
          state: ScreenState.empty,
          title: s.emptyTitle,
          message: s.emptyBody,
          action: s.browseButton,
          onAction: none,
        ),
        const _Spec('offline'),
        StatePanel(
          state: ScreenState.offline,
          title: l.offlineTitle,
          message: s.offlineBody,
          action: l.retry,
          onAction: none,
        ),
        const _Spec('error · with a reference'),
        StatePanel(
          state: ScreenState.error,
          title: s.errorTitle,
          message: '${l.errUnknown} ${l.nothingWritten}',
          traceId: 'req_8f3a2c91',
          action: l.retry,
          onAction: none,
        ),
        const _Spec('no permission'),
        StatePanel(
          state: ScreenState.noPermission,
          title: l.noPermissionTitle,
          message: l.noPermissionBody,
        ),
        const _Spec('compact, inside a card'),
        StatePanel(
          state: ScreenState.offline,
          title: l.offlineTitle,
          message: s.offlineBody,
          action: l.retry,
          onAction: none,
          compact: true,
        ),
        const SizedBox(height: CosSpace.tight),
        InlineNotice(message: l.errWrongCode),
        const SizedBox(height: CosSpace.tight),
        InlineNotice(message: l.lessonProgressKept, offline: true),
        const _Spec('coming soon'),
        ComingSoon(feature: s.feature, item: 'S3-MOB-06'),
      ],
    );
  }
}

// ------------------------------------------------------------------ shell

class _ShellSection extends StatefulWidget {
  const _ShellSection(this.s);

  final GallerySamples s;

  @override
  State<_ShellSection> createState() => _ShellSectionState();
}

class _ShellSectionState extends State<_ShellSection> {
  String _child = 'a';
  int _tab = 0;

  @override
  Widget build(BuildContext context) {
    final s = widget.s;
    final l = AppLocalizations.of(context);
    final children = [
      ChildChoice(id: 'a', name: s.childA, detail: s.childDetailA),
      ChildChoice(id: 'b', name: s.childB, detail: s.childDetailB),
    ];
    final shown = children.firstWhere((c) => c.id == _child);
    final destinations = [
      CosDestination(
        id: 'home',
        label: l.navHome,
        icon: Icons.home_outlined,
        selectedIcon: Icons.home_rounded,
      ),
      CosDestination(
        id: 'bus',
        label: l.navBus,
        icon: Icons.directions_bus_outlined,
        selectedIcon: Icons.directions_bus_rounded,
      ),
      CosDestination(
        id: 'fees',
        label: l.navFees,
        icon: Icons.account_balance_wallet_outlined,
        selectedIcon: Icons.account_balance_wallet_rounded,
        badge: 1,
      ),
      CosDestination(
        id: 'learn',
        label: l.navLearn,
        icon: Icons.auto_stories_outlined,
        selectedIcon: Icons.auto_stories_rounded,
      ),
      CosDestination(
        id: 'messages',
        label: l.navMessages,
        icon: Icons.chat_bubble_outline_rounded,
        selectedIcon: Icons.chat_bubble_rounded,
        badge: 3,
      ),
    ];
    return GalleryFrame(
      title: 'Shell and child switcher',
      children: [
        const _Spec('home header · parent, two children'),
        // The header reaches to the screen's edges in an app; here it sits
        // in the column, and the status bar inset is zero.
        MediaQuery.removePadding(
          context: context,
          removeTop: true,
          child: CosHomeHeader(
            brand: 'Realtime Schools Parent',
            kicker: l.parentOf,
            title: shown.name,
            subtitle: shown.detail,
            leading: CosAvatar(name: shown.name, size: 48),
            onTitleTap: () {},
            actions: [
              CosIconButton(
                icon: Icons.notifications_none_rounded,
                tooltip: l.notifications,
                onInk: true,
                badge: true,
                onPressed: () {},
              ),
            ],
            bottom: ChildSwitcherBar(
              children: children,
              selectedId: _child,
              onSelect: (id) => setState(() => _child = id),
            ),
          ),
        ),
        const _Spec('home header · loading'),
        MediaQuery.removePadding(
          context: context,
          removeTop: true,
          child: const CosHomeHeader(
            brand: 'Realtime Schools Parent',
            title: '',
            loading: true,
          ),
        ),
        const _Spec('child picker · the sheet\'s list'),
        CosCard(
          padding: const EdgeInsets.symmetric(vertical: CosSpace.tight),
          child: ChildPickerList(
            children: children,
            selectedId: _child,
            onSelect: (id) => setState(() => _child = id),
          ),
        ),
        const _Spec('page header'),
        MediaQuery.removePadding(
          context: context,
          removeTop: true,
          child: CosPageHeader(
            title: l.learnTitle,
            subtitle: l.learnFor(shown.name),
          ),
        ),
        const _Spec('bottom navigation · with badges'),
        MediaQuery.removePadding(
          context: context,
          removeBottom: true,
          child: CosNavBar(
            destinations: destinations,
            selected: _tab,
            onSelect: (i) => setState(() => _tab = i),
          ),
        ),
      ],
    );
  }
}

// ------------------------------------------------------------------ feedback

class _FeedbackSection extends StatelessWidget {
  const _FeedbackSection(this.s);

  final GallerySamples s;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return GalleryFrame(
      title: 'Toasts, sheets and celebration',
      children: [
        const _Spec('try them'),
        _wrap([
          CosButton(
            label: 'Toast',
            variant: CosButtonVariant.secondary,
            icon: Icons.notifications_rounded,
            onPressed: () =>
                showAisToast(context, s.toast, icon: Icons.schedule_rounded),
          ),
          CosButton(
            label: 'Sheet',
            variant: CosButtonVariant.secondary,
            icon: Icons.expand_less_rounded,
            onPressed: () => showAisSheet<void>(
              context,
              title: s.sheetTitle,
              builder: (_) => ChildPickerList(
                children: [
                  ChildChoice(id: 'a', name: s.childA, detail: s.childDetailA),
                  ChildChoice(id: 'b', name: s.childB, detail: s.childDetailB),
                ],
                selectedId: 'a',
                onSelect: (_) => Navigator.of(context).pop(),
              ),
            ),
          ),
          CosButton(
            label: 'Celebrate',
            variant: CosButtonVariant.tonal,
            icon: Icons.celebration_rounded,
            onPressed: () => showCelebration(
              context,
              title: s.celebrateTitle,
              message: s.celebrateBody,
            ),
          ),
        ]),
        const _Spec('the celebration, as it lands'),
        SizedBox(
          height: 440,
          child: ClipRRect(
            borderRadius: BorderRadius.circular(CosMobileRadius.card),
            child: ColoredBox(
              color: context.tokens.colorSurfaceInk,
              child: CelebrationView(
                title: s.celebrateTitle,
                message: s.celebrateBody,
                actionLabel: l.continueAction,
                onDone: () {},
              ),
            ),
          ),
        ),
      ],
    );
  }
}

// ------------------------------------------------------------------ chat

class _ChatListSection extends StatelessWidget {
  const _ChatListSection(this.s);

  final GallerySamples s;

  @override
  Widget build(BuildContext context) {
    final rows = s.chatList;
    return GalleryFrame(
      title: 'Chat list',
      children: [
        CosCard(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Column(
            children: [
              ChatListRow(
                name: rows[0].$1,
                preview: rows[0].$2,
                time: rows[0].$3,
                unread: 2,
                pinned: true,
                online: true,
                onTap: () {},
              ),
              ChatListRow(
                name: rows[1].$1,
                preview: rows[1].$2,
                time: rows[1].$3,
                group: true,
                typing: true,
                unread: 12,
                onTap: () {},
              ),
              ChatListRow(
                name: rows[2].$1,
                preview: rows[2].$2,
                time: rows[2].$3,
                ownStatus: MessageStatus.read,
                muted: true,
                onTap: () {},
              ),
              ChatListRow(
                name: rows[3].$1,
                preview: rows[3].$2,
                time: rows[3].$3,
                draft: true,
                onTap: () {},
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _ChatThreadSection extends StatefulWidget {
  const _ChatThreadSection(this.s);

  final GallerySamples s;

  @override
  State<_ChatThreadSection> createState() => _ChatThreadSectionState();
}

class _ChatThreadSectionState extends State<_ChatThreadSection> {
  final _draft = TextEditingController();
  bool _playing = false;

  @override
  void dispose() {
    _draft.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.s;
    final l = AppLocalizations.of(context);
    final t = context.tokens;
    final m = s.messages;
    const wave = [
      0.2,
      0.5,
      0.8,
      0.4,
      0.9,
      0.6,
      0.3,
      0.7,
      1.0,
      0.5,
      0.4,
      0.8,
      0.6,
      0.3,
      0.5,
      0.9,
      0.7,
      0.4,
      0.2,
      0.6,
      0.8,
      0.5,
      0.3,
      0.4,
    ];
    return GalleryFrame(
      title: 'Chat thread',
      children: [
        const _Spec('header'),
        ChatHeaderTitle(
          name: s.groupName,
          subtitle: l.chatMembers(s.groupMembers),
          group: true,
          moderated: true,
        ),
        const SizedBox(height: CosSpace.tight),
        ChatHeaderTitle(name: s.teacher2, typing: s.teacher2),
        const SizedBox(height: CosSpace.base),
        const ModeratedBanner(),
        const SizedBox(height: CosSpace.tight),
        const Align(
          alignment: AlignmentDirectional.centerStart,
          child: ModeratorBadge(),
        ),
        const _Spec('a conversation'),
        ClipRRect(
          borderRadius: BorderRadius.circular(CosMobileRadius.card),
          child: ChatWallpaper(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: CosSpace.tight),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  DaySeparator(label: l.chatYesterday),
                  SystemNotice(
                    text: s.systemNotice,
                    icon: Icons.group_add_rounded,
                  ),
                  MessageBubble(
                    own: false,
                    text: m[0].$3,
                    time: '8:41',
                    senderName: m[0].$2,
                    position: BubblePosition.first,
                  ),
                  MessageBubble(
                    own: false,
                    text: m[1].$3,
                    time: '8:42',
                    senderName: m[1].$2,
                    position: BubblePosition.last,
                    reactions: const [
                      Reaction('🙏', 3, mine: true),
                      Reaction('👍', 1),
                    ],
                  ),
                  DaySeparator(label: l.chatToday),
                  MessageBubble(
                    own: true,
                    text: m[2].$3,
                    time: '9:02',
                    status: MessageStatus.read,
                    position: BubblePosition.first,
                    reply: ReplyQuote(
                      name: m[1].$2,
                      text: s.replyText,
                      own: true,
                    ),
                  ),
                  MessageBubble(
                    own: true,
                    text: m[3].$3,
                    time: '9:03',
                    status: MessageStatus.delivered,
                    position: BubblePosition.last,
                    edited: true,
                  ),
                  VoiceNoteBubble(
                    own: false,
                    duration: '0:42',
                    waveform: wave,
                    progress: _playing ? 0.4 : 0,
                    playing: _playing,
                    onPlay: () => setState(() => _playing = !_playing),
                    time: '9:10',
                    senderName: s.teacher,
                  ),
                  ImageBubble(
                    own: true,
                    time: '9:12',
                    caption: s.photoCaption,
                    status: MessageStatus.sent,
                  ),
                  DocumentBubble(
                    own: false,
                    name: s.documentName,
                    details: s.documentDetails,
                    time: '9:15',
                    senderName: s.teacher,
                  ),
                  MessageBubble(
                    own: true,
                    text: m[3].$3,
                    time: '9:20',
                    status: MessageStatus.queued,
                  ),
                  MessageBubble(
                    own: true,
                    text: m[2].$3,
                    time: '9:21',
                    status: MessageStatus.failed,
                    onRetry: () {},
                  ),
                  const MessageBubble(
                    own: false,
                    text: '',
                    time: '9:25',
                    withdrawn: true,
                  ),
                  TypingIndicator(name: s.teacher),
                  const SizedBox(height: CosSpace.tight),
                ],
              ),
            ),
          ),
        ),
        const _Spec('composer · replying'),
        ClipRRect(
          borderRadius: BorderRadius.circular(CosMobileRadius.card),
          child: ChatWallpaper(
            child: MediaQuery.removePadding(
              context: context,
              removeBottom: true,
              child: ChatComposer(
                controller: _draft,
                onSend: () => _draft.clear(),
                onAttach: () {},
                onCamera: () {},
                onVoice: () {},
                replyTo: ReplyQuote(name: m[1].$2, text: s.replyText),
                onCancelReply: () {},
              ),
            ),
          ),
        ),
        const _Spec('announcement channel'),
        ClipRRect(
          borderRadius: BorderRadius.circular(CosMobileRadius.card),
          child: MediaQuery.removePadding(
            context: context,
            removeBottom: true,
            child: const AnnouncementBanner(),
          ),
        ),
      ],
    );
  }
}

// ------------------------------------------------------------------ pictures

class _IllustrationsSection extends StatelessWidget {
  const _IllustrationsSection();

  @override
  Widget build(BuildContext context) => GalleryFrame(
    title: 'Illustrations',
    children: [
      _wrap([
        for (final kind in CosIllustrationKind.values)
          Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              CosIllustration(kind, size: 104),
              Text(
                kind.name,
                style: context.style(
                  CosMobileType.caption,
                  context.tokens.colorTextMuted,
                ),
              ),
            ],
          ),
      ]),
    ],
  );
}

// ------------------------------------------------------------------ register

/// The attendance calendar (S3-MOB-06): a week for a home, a month for the
/// attendance screen, and the legend. October 2026, with every state.
class _AttendanceSection extends StatelessWidget {
  const _AttendanceSection();

  static AttendanceDay _october(DateTime d) {
    if (d.weekday == DateTime.sunday) return AttendanceDay.noSchool;
    if (d.day >= 22) return AttendanceDay.upcoming;
    return switch (d.day) {
      2 => AttendanceDay.noSchool,
      7 => AttendanceDay.absent,
      9 || 15 => AttendanceDay.late,
      13 => AttendanceDay.partial,
      17 => AttendanceDay.unmarked,
      _ when d.weekday == DateTime.saturday => AttendanceDay.noSchool,
      _ => AttendanceDay.present,
    };
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context).toLanguageTag();
    final monday = DateTime(2026, 10, 19);
    final narrow = [
      for (var i = 0; i < 7; i++)
        DateFormat.E(locale).format(monday.add(Duration(days: i))),
    ];
    return GalleryFrame(
      title: 'Attendance calendar',
      children: [
        const _Spec('week · unmarked is not present'),
        AttendanceWeek(
          days: const [
            AttendanceDay.present,
            AttendanceDay.partial,
            AttendanceDay.unmarked,
            AttendanceDay.upcoming,
            AttendanceDay.upcoming,
          ],
          labels: narrow.take(5).toList(),
          today: 3,
        ),
        const _Spec('month'),
        CosCard(
          child: AttendanceMonth(
            month: DateTime(2026, 10),
            dayOf: _october,
            weekdayLabels: narrow,
            dateLabel: (d) => DateFormat.MMMMd(locale).format(d),
          ),
        ),
        const _Spec('legend'),
        const AttendanceLegend(),
      ],
    );
  }
}
