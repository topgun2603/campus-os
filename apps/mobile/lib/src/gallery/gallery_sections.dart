import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../flavor.dart';
import '../home/home_parts.dart';
import '../l10n/app_localizations.dart';
import '../learn_app/learn_nav_bar.dart';
import '../theme/ais_tokens.dart';
import '../theme/theme.dart';
import '../ui/kit.dart';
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
  GallerySection(
    'learn-nav',
    'Learning app navigation',
    (c, s) => const _LearnNavSection(),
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
      horizontal: AisMobileLayout.gutter,
      vertical: AisSpace.loose,
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(title, style: context.style(AisMobileType.headline)),
        const SizedBox(height: AisSpace.base),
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
    padding: const EdgeInsets.only(top: AisSpace.loose, bottom: AisSpace.tight),
    child: AisOverline(text),
  );
}

Widget _wrap(List<Widget> children) => Wrap(
  spacing: AisSpace.tight,
  runSpacing: AisSpace.tight,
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
      'display 32/800': AisMobileType.display,
      'metric 28/800': AisMobileType.metric,
      'headline 24/800': AisMobileType.headline,
      'title 18/700': AisMobileType.title,
      'subtitle 16/700': AisMobileType.subtitle,
      'body 15/500': AisMobileType.body,
      'label 14/700': AisMobileType.label,
      'caption 13/500': AisMobileType.caption,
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
        AisOverline(s.attendanceLabel),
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
      padding: const EdgeInsets.all(AisSpace.tight),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(AisRadius.inner),
        border: Border.all(color: t.colorBorderHairline),
      ),
      alignment: Alignment.bottomLeft,
      child: Text(
        name,
        style: AisMobileType.caption.copyWith(
          color: ink,
          fontWeight: AisWeight.bold,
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
            AisTone.positive,
            AisTone.attention,
            AisTone.alert,
            AisTone.info,
            AisTone.neutral,
          ])
            swatch(tone.name, tone.bg(t), tone.ink(t)),
        ]),
        const _Spec('module tints'),
        _wrap([
          for (final hue in AisHue.values)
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
        AisButton(
          label: s.payButton,
          onPressed: none,
          size: AisButtonSize.large,
          expand: true,
          icon: Icons.lock_rounded,
        ),
        const _Spec('variants'),
        _wrap([
          AisButton(label: s.payButton, onPressed: none),
          AisButton(
            label: s.receiptsButton,
            onPressed: none,
            variant: AisButtonVariant.secondary,
          ),
          AisButton(
            label: s.browseButton,
            onPressed: none,
            variant: AisButtonVariant.tonal,
            icon: Icons.storefront_rounded,
          ),
          AisButton(
            label: s.seeMore,
            onPressed: none,
            variant: AisButtonVariant.text,
            trailingIcon: Icons.arrow_forward_rounded,
          ),
          AisButton(
            label: s.withdrawButton,
            onPressed: none,
            variant: AisButtonVariant.destructive,
          ),
        ]),
        const _Spec('states: busy · done · disabled'),
        _wrap([
          AisButton(label: s.submitButton, onPressed: none, busy: true),
          AisButton(
            label: s.submitButton,
            doneLabel: s.submittedButton,
            onPressed: none,
            done: true,
          ),
          AisButton(label: s.disabledButton, onPressed: null),
        ]),
        const _Spec('sizes'),
        _wrap([
          AisButton(label: l.done, onPressed: none, size: AisButtonSize.small),
          AisButton(label: l.done, onPressed: none),
          AisButton(label: l.done, onPressed: none, size: AisButtonSize.large),
        ]),
        const _Spec('on ink'),
        AisCard(
          kind: AisCardKind.ink,
          child: Row(
            children: [
              Expanded(
                child: AisButton(
                  label: s.trackButton,
                  onPressed: none,
                  variant: AisButtonVariant.onInk,
                  expand: true,
                ),
              ),
              const SizedBox(width: AisSpace.tight),
              Expanded(
                child: AisButton(
                  label: s.receiptsButton,
                  onPressed: none,
                  variant: AisButtonVariant.ghostOnInk,
                  expand: true,
                ),
              ),
            ],
          ),
        ),
        const _Spec('icon buttons'),
        _wrap([
          AisIconButton(
            icon: Icons.notifications_none_rounded,
            tooltip: l.notifications,
            onPressed: none,
            badge: true,
            filled: true,
          ),
          AisIconButton(
            icon: Icons.arrow_back_rounded,
            tooltip: MaterialLocalizations.of(context).backButtonTooltip,
            onPressed: none,
            filled: true,
          ),
          AisIconButton(
            icon: Icons.copy_rounded,
            tooltip: l.copyReference,
            onPressed: null,
          ),
          Container(
            decoration: BoxDecoration(
              color: t.colorSurfaceInk,
              borderRadius: BorderRadius.circular(AisRadius.card),
            ),
            child: AisIconButton(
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
      AisTone.positive,
      AisTone.attention,
      AisTone.alert,
      AisTone.accent,
      AisTone.info,
      AisTone.neutral,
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
            tone: AisTone.positive,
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
            AisChoiceChip(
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
          style: AisMobileType.title.copyWith(
            color: onInk ? t.colorTextOnInk : t.colorTextPrimary,
          ),
        ),
        const SizedBox(height: 4),
        Text(
          text,
          style: AisMobileType.body.copyWith(
            color: onInk ? t.colorTextOnInkSoft : t.colorTextMuted,
          ),
        ),
      ],
    );
    final tones = [AisTone.attention, AisTone.positive, AisTone.accent];
    return GalleryFrame(
      title: 'Cards and rows',
      children: [
        const _Spec('surface card · tappable'),
        AisCard(onTap: () {}, child: body(s.cardTitle, s.cardBody)),
        const _Spec('ink card · one per screen'),
        AisCard(
          kind: AisCardKind.ink,
          child: body(s.inkTitle, s.inkBody, onInk: true),
        ),
        const _Spec('tinted card'),
        AisCard(
          kind: AisCardKind.tinted,
          tone: AisTone.attention,
          child: Text(
            s.homeworkSupport,
            style: AisMobileType.subtitle.copyWith(color: t.pillPendingInk),
          ),
        ),
        AisSectionHeader(
          title: s.homeworkLabel,
          action: s.seeMore,
          onAction: () {},
        ),
        AisListGroup(
          children: [
            for (var i = 0; i < s.rows.length; i++)
              AisListRow(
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
            AisListRow(
              title: l.courseDiscussion,
              subtitle: switch (backlogItem('S3-API-17')) {
                final item? => l.courseDiscussionArrives(item),
                null => l.courseDiscussionLater,
              },
              leading: const ModuleMark(
                icon: Icons.forum_rounded,
                hue: AisHue.operations,
              ),
              enabled: false,
            ),
          ],
        ),
        const _Spec('boxed row · with a pill'),
        AisListRow(
          boxed: true,
          title: s.rows.first.$1,
          subtitle: s.rows.first.$2,
          leading: const ModuleMark(mark: 'MA', hue: AisHue.finance),
          trailing: StatusPill(label: s.pills[1], tone: AisTone.attention),
          onTap: () {},
        ),
        const _Spec('quick tiles'),
        Row(
          children: [
            for (final (i, (icon, hue)) in [
              (Icons.directions_bus_rounded, AisHue.operations),
              (Icons.account_balance_wallet_rounded, AisHue.finance),
              (Icons.auto_stories_rounded, AisHue.academics),
              (Icons.chat_bubble_rounded, AisHue.exams),
            ].indexed) ...[
              if (i > 0) const SizedBox(width: AisSpace.tight + 2),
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
          AisAvatar(name: s.childA, size: 56, ring: true),
          AisAvatar(name: s.childB, size: 48),
          AisAvatar(name: s.teacher, online: true),
          AisAvatar(name: s.teacher2, size: 32),
          AisAvatar(name: s.groupName, icon: Icons.groups_rounded),
        ]),
        const _Spec('avatar stack'),
        AvatarStack(names: names),
        const _Spec('module marks'),
        _wrap([
          const ModuleMark(mark: 'MA', hue: AisHue.academics),
          const ModuleMark(mark: 'SC', hue: AisHue.exams),
          const ModuleMark(mark: 'FE', hue: AisHue.finance),
          const ModuleMark(mark: 'TT', hue: AisHue.operations),
          const ModuleMark(icon: Icons.quiz_rounded, tone: AisTone.positive),
          ModuleMark(mark: markOf(s.childA), seed: s.childA, size: 52),
        ]),
        const _Spec('achievements · earned and not yet'),
        _wrap([
          AchievementBadge(label: s.badges[0], icon: Icons.play_lesson_rounded),
          AchievementBadge(
            label: s.badges[1],
            icon: Icons.local_fire_department_rounded,
            hue: AisHue.finance,
          ),
          AchievementBadge(
            label: s.badges[2],
            icon: Icons.quiz_rounded,
            hue: AisHue.academics,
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
            const SizedBox(width: AisSpace.base),
            Expanded(
              child: StatTile(
                label: s.homeworkLabel.split(' · ').first,
                value: s.statHomework,
                note: s.statHomeworkNote,
              ),
            ),
          ],
        ),
        const SizedBox(height: AisSpace.base),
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
          ProgressRing(value: 1, tone: AisTone.positive),
          ProgressRing(value: 0.4, tone: AisTone.attention, size: 48),
        ]),
        const _Spec('progress bars'),
        const AisStack(
          gap: AisSpace.base,
          children: [
            ProgressBar(value: 0.75),
            ProgressBar(value: 0.3, tone: AisTone.attention),
            ProgressBar(value: 1, tone: AisTone.positive),
          ],
        ),
        const _Spec('segments · paid and due'),
        SegmentBar(
          semanticLabel: s.feesSupport,
          segments: const [
            (value: 12600, tone: AisTone.positive),
            (value: 4200, tone: AisTone.attention),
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
        AisStack(
          children: [
            InsightCard(
              label: s.attendanceLabel,
              icon: Icons.event_available_rounded,
              hue: AisHue.academics,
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
              hue: AisHue.finance,
              sentence: s.feesSentence,
              support: s.feesSupport,
              visual: const ProgressRing(value: 0.75, tone: AisTone.attention),
              tone: AisTone.attention,
              onTap: () {},
            ),
            InsightCard(
              label: s.marksLabel,
              icon: Icons.trending_up_rounded,
              hue: AisHue.exams,
              sentence: s.marksSentence,
              support: s.marksSupport,
              delta: DeltaChip(label: s.marksDelta, direction: 1, good: true),
              visual: Sparkline(
                values: const [64, 68, 66, 71, 74, 78],
                target: 71,
                semanticLabel: s.marksTrend,
                tone: AisTone.positive,
              ),
              placement: InsightVisualPlacement.below,
            ),
            InsightCard(
              label: s.studyLabel,
              icon: Icons.timer_rounded,
              hue: AisHue.operations,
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
              hue: AisHue.academics,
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
        child: AisStack(
          children: [
            SkeletonInsightCard(),
            Row(
              children: [
                Expanded(child: SkeletonStatTile()),
                SizedBox(width: AisSpace.base),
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
        const SizedBox(height: AisSpace.tight),
        InlineNotice(message: l.errWrongCode),
        const SizedBox(height: AisSpace.tight),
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
      AisDestination(
        id: 'home',
        label: l.navHome,
        icon: Icons.home_outlined,
        selectedIcon: Icons.home_rounded,
      ),
      AisDestination(
        id: 'bus',
        label: l.navBus,
        icon: Icons.directions_bus_outlined,
        selectedIcon: Icons.directions_bus_rounded,
      ),
      AisDestination(
        id: 'fees',
        label: l.navFees,
        icon: Icons.account_balance_wallet_outlined,
        selectedIcon: Icons.account_balance_wallet_rounded,
        badge: 1,
      ),
      AisDestination(
        id: 'learn',
        label: l.navLearn,
        icon: Icons.auto_stories_outlined,
        selectedIcon: Icons.auto_stories_rounded,
      ),
      AisDestination(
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
          child: AisHomeHeader(
            brand: 'AI School Parent',
            kicker: l.parentOf,
            title: shown.name,
            subtitle: shown.detail,
            leading: AisAvatar(name: shown.name, size: 48),
            onTitleTap: () {},
            actions: [
              AisIconButton(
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
          child: const AisHomeHeader(
            brand: 'AI School Parent',
            title: '',
            loading: true,
          ),
        ),
        const _Spec('child picker · the sheet\'s list'),
        AisCard(
          padding: const EdgeInsets.symmetric(vertical: AisSpace.tight),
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
          child: AisPageHeader(
            title: l.learnTitle,
            subtitle: l.learnFor(shown.name),
          ),
        ),
        const _Spec('bottom navigation · with badges'),
        MediaQuery.removePadding(
          context: context,
          removeBottom: true,
          child: AisNavBar(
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
          AisButton(
            label: 'Toast',
            variant: AisButtonVariant.secondary,
            icon: Icons.notifications_rounded,
            onPressed: () =>
                showAisToast(context, s.toast, icon: Icons.schedule_rounded),
          ),
          AisButton(
            label: 'Sheet',
            variant: AisButtonVariant.secondary,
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
          AisButton(
            label: 'Celebrate',
            variant: AisButtonVariant.tonal,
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
            borderRadius: BorderRadius.circular(AisMobileRadius.card),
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
        AisCard(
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
        const SizedBox(height: AisSpace.tight),
        ChatHeaderTitle(name: s.teacher2, typing: s.teacher2),
        const SizedBox(height: AisSpace.base),
        const ModeratedBanner(),
        const SizedBox(height: AisSpace.tight),
        const Align(
          alignment: AlignmentDirectional.centerStart,
          child: ModeratorBadge(),
        ),
        const _Spec('a conversation'),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: AisSpace.base),
          decoration: BoxDecoration(
            color: t.colorSurfacePaper,
            borderRadius: BorderRadius.circular(AisMobileRadius.card),
            border: Border.all(color: t.colorBorderHairline),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              DaySeparator(label: l.chatYesterday),
              SystemNotice(text: s.systemNotice, icon: Icons.group_add_rounded),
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
                reply: ReplyQuote(name: m[1].$2, text: s.replyText, own: true),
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
              const SizedBox(height: AisSpace.tight),
            ],
          ),
        ),
        const _Spec('composer · replying'),
        ClipRRect(
          borderRadius: BorderRadius.circular(AisMobileRadius.card),
          child: MediaQuery.removePadding(
            context: context,
            removeBottom: true,
            child: ChatComposer(
              controller: _draft,
              onSend: () => _draft.clear(),
              onAttach: () {},
              onVoice: () {},
              replyTo: ReplyQuote(name: m[1].$2, text: s.replyText),
              onCancelReply: () {},
            ),
          ),
        ),
        const _Spec('announcement channel'),
        ClipRRect(
          borderRadius: BorderRadius.circular(AisMobileRadius.card),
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
        for (final kind in AisIllustrationKind.values)
          Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              AisIllustration(kind, size: 104),
              Text(
                kind.name,
                style: context.style(
                  AisMobileType.caption,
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
        AisCard(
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

// ------------------------------------------------------------- learn nav

/// The learning app's bottom navigation (S4-MOB-02), in the learning app's
/// own theme whatever app the gallery is open in: it exists only there.
class _LearnNavSection extends StatefulWidget {
  const _LearnNavSection();

  @override
  State<_LearnNavSection> createState() => _LearnNavSectionState();
}

class _LearnNavSectionState extends State<_LearnNavSection> {
  int _tab = 0;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final destinations = destinationsFor(Flavor.learn, l);
    final brightness = Theme.of(context).brightness;
    Widget bar(int index, {double scale = 1}) => MediaQuery(
      // Docked at a phone's foot: the gesture area under it is the bar's.
      data: MediaQuery.of(context).copyWith(
        textScaler: TextScaler.linear(scale),
        padding: const EdgeInsets.only(bottom: 16),
      ),
      child: LearnNavBar(
        destinations: destinations,
        index: index,
        onSelect: (i) => setState(() => _tab = i),
      ),
    );
    return Theme(
      data: aisTheme(brightness, brand: AisBrands.learn),
      child: Builder(
        builder: (context) => ColoredBox(
          color: Theme.of(context).scaffoldBackgroundColor,
          child: GalleryFrame(
            title: 'Learning app navigation',
            children: [
              const _Spec('docked · tap a tab'),
              bar(_tab),
              for (final (i, d) in destinations.indexed.skip(1)) ...[
                _Spec('${d.id} chosen'),
                bar(i),
              ],
              // At the kit's 360 dp the bar is 320 wide: the narrowest phone.
              const _Spec('320 wide · 200% text'),
              bar(1, scale: 2),
            ],
          ),
        ),
      ),
    );
  }
}
