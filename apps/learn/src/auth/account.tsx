/**
 * The screens after the door: already signed in, the welcome after sign-up
 * (which points a parent to "Add your child"), and the teacher's next steps.
 * Server components; the buttons that act are client islands.
 */
import { ArrowRight, BadgeCheck, BookOpenCheck, CircleUserRound, Landmark, PartyPopper, UserRoundPlus } from 'lucide-react';
import type { Strings } from '../i18n.ts';
import { Button } from '../ui/button.tsx';
import { Reveal } from '../ui/motion.tsx';
import { SignOutButton } from './flows.tsx';
import type { Who } from './session.ts';
import { AuthHeading } from './shell.tsx';

/** Sign-in or sign-up opened while signed in: the no-permission state for those screens. */
export function SignedInAlready({ t, who, next }: { t: Strings; who: Who; next: string }) {
  return (
    <div data-state="signedIn" className="flex flex-col">
      <Avatar name={who.name} />
      <AuthHeading title={t.signedInAs(who.name)} body={t.signedInBody} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Button asChild size="lg" className="h-12">
          <a href={next}>
            {t.continueBrowsing}
            <ArrowRight aria-hidden="true" />
          </a>
        </Button>
        <SignOutButton label={t.signOut} variant="outline" className="h-12 text-[15px]" />
      </div>
    </div>
  );
}

export function Avatar({ name, size = 'lg' }: { name: string; size?: 'sm' | 'lg' }) {
  const initial = name.trim().charAt(0).toUpperCase();
  if (size === 'sm') {
    return (
      <span aria-hidden="true" className="flex size-8 flex-none items-center justify-center rounded-full bg-primary text-sm font-extrabold text-primary-foreground">
        {initial || <CircleUserRound className="size-5" />}
      </span>
    );
  }
  return (
    <span aria-hidden="true" className="mb-6 flex size-14 items-center justify-center rounded-[18px] bg-primary text-2xl font-extrabold text-primary-foreground shadow-soft">
      {initial || <CircleUserRound className="size-7" />}
    </span>
  );
}

/**
 * After sign-up. A learner or parent is pointed straight at adding a child -
 * the only way a child ever gets onto the platform - with "learning for
 * myself" as the quieter second choice. A teacher sees what comes next.
 */
export function WelcomeView({ t, who, returning, next }: { t: Strings; who: Who; returning: boolean; next: string }) {
  const title = returning ? t.welcomeBack(who.name) : t.welcomeTitle(who.name);
  if (who.kind === 'teacher') {
    const steps = [
      { Icon: CircleUserRound, text: t.teacherStep1 },
      { Icon: Landmark, text: t.teacherStep2 },
      { Icon: BookOpenCheck, text: t.teacherStep3 },
    ];
    return (
      <div data-state="welcomeTeacher">
        <Badge />
        <AuthHeading kicker={t.welcomeBody} title={title} body={t.welcomeTeacherBody} />
        <ol className="grid gap-3">
          {steps.map(({ Icon, text }, i) => (
            <li key={text} className="flex items-center gap-4 rounded-[20px] border bg-card p-4">
              <span className="flex size-10 flex-none items-center justify-center rounded-[14px] bg-secondary text-secondary-foreground">
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <span className="text-[15px] font-semibold">
                <span className="mr-2 text-muted-foreground tabular-nums">{i + 1}.</span>
                {text}
              </span>
            </li>
          ))}
        </ol>
        <Button asChild variant="cta" size="lg" className="mt-8 h-12 w-full">
          <a href={next.startsWith('/studio') ? next : '/studio'}>
            {t.openStudio}
            <ArrowRight aria-hidden="true" />
          </a>
        </Button>
        <Button asChild variant="ghost" size="lg" className="mt-2 h-12 w-full">
          <a href={next.startsWith('/studio') ? '/' : next}>{t.browseMarketplace}</a>
        </Button>
      </div>
    );
  }
  return (
    <div data-state="welcomeLearner">
      <Badge />
      <AuthHeading kicker={t.welcomeBody} title={title} />
      <Reveal>
        <section aria-labelledby="add-child-title" className="relative isolate overflow-hidden rounded-[24px] border border-primary/20 bg-secondary p-6 sm:p-7">
          <svg className="absolute -right-10 -top-10 -z-10 size-44 text-primary/10" viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="50" fill="currentColor" />
          </svg>
          <span className="flex size-12 items-center justify-center rounded-[16px] bg-primary text-primary-foreground shadow-soft">
            <UserRoundPlus className="size-6" aria-hidden="true" />
          </span>
          <h2 id="add-child-title" className="mt-5 text-balance text-xl font-extrabold tracking-tight text-secondary-foreground">
            {t.welcomeParentTitle}
          </h2>
          <p className="mt-2 text-pretty text-[15px] leading-relaxed text-secondary-foreground/85">{t.welcomeParentBody}</p>
          <Button asChild variant="cta" size="lg" className="mt-6 h-12 w-full sm:w-auto">
            <a href="/family/add">
              <UserRoundPlus aria-hidden="true" />
              {t.addChild}
            </a>
          </Button>
        </section>
      </Reveal>
      <Button asChild variant="outline" size="lg" className="mt-4 h-12 w-full">
        <a href={next}>
          {t.laterBrowse}
          <ArrowRight aria-hidden="true" />
        </a>
      </Button>
    </div>
  );
}

function Badge() {
  return (
    <span className="mb-6 flex size-14 items-center justify-center rounded-[18px] bg-cta text-cta-foreground shadow-soft">
      <PartyPopper className="size-7" aria-hidden="true" />
    </span>
  );
}

/** The add-child page opened from a teacher account: children belong to a parent account. */
export function TeacherCannotAddChild({ t }: { t: Strings }) {
  return (
    <div data-state="noPermission">
      <span className="mb-6 flex size-14 items-center justify-center rounded-[18px] bg-muted text-foreground/70">
        <BadgeCheck className="size-7" aria-hidden="true" />
      </span>
      <AuthHeading title={t.teacherNoChildren} body={t.teacherNoChildrenBody} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Button asChild size="lg" className="h-12">
          <a href="/">{t.browseMarketplace}</a>
        </Button>
        <SignOutButton label={t.signOut} variant="outline" className="h-12 text-[15px]" />
      </div>
    </div>
  );
}
