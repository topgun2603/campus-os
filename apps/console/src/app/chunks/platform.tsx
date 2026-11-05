import { useMemo } from 'react';
import { CommissionScreen } from '../../platform/CommissionScreen.js';
import { SellersScreen, apiSellersSource } from '../../platform/SellersScreen.js';
import { apiCommissionSource } from '../../platform/commission.source.js';
import { OpsScreen } from '../../platform/OpsScreen.js';
import { PlatformTenantsScreen } from '../../platform/PlatformTenantsScreen.js';
import { apiPlansSource } from '../../platform/plans.source.js';
import { apiProductsSource } from '../../platform/products.source.js';
import { apiPlatformModulesSource } from '../../platform/modules.source.js';
import { apiImpersonationSource } from '../../platform/impersonation.source.js';
import { apiPlatformSource } from '../../platform/platform.source.js';
import { DisputesScreen } from '../../platform/DisputesScreen.js';
import { apiDisputeSource } from '../../platform/disputes.source.js';
import { CreatorProfileScreen, CreatorsScreen } from '../../platform/CreatorsScreen.js';
import { apiCreatorKycSource } from '../../platform/creators.source.js';
import { ReviewsScreen } from '../../platform/ReviewsScreen.js';
import { apiReviewSource } from '../../platform/reviews.source.js';
import { ShortsReviewScreen } from '../../platform/ShortsReviewScreen.js';
import { apiShortsSource } from '../../platform/shorts.source.js';
import { CommunityScreen } from '../../platform/CommunityScreen.js';
import { apiCommunitySource } from '../../platform/community.source.js';
import { ReportedCoursesScreen } from '../../platform/ReportedCoursesScreen.js';
import { apiModerationSource } from '../../platform/moderation.source.js';
import { CreatorPayoutsScreen } from '../../platform/CreatorPayoutsScreen.js';
import { apiPayoutsSource } from '../../platform/payouts.source.js';
import { BrandsScreen } from '../../platform/BrandsScreen.js';
import { apiBrandsSource } from '../../platform/brands.source.js';
import { MarketplaceScreen } from '../../platform/MarketplaceScreen.js';
import { VendorReviewScreen, apiVendorReviewSource } from '../../platform/VendorReviewScreen.js';
import { apiMarketplaceSource } from '../../platform/marketplace.source.js';
import { apiPreviewPlayerSource } from '../../platform/preview.source.js';
import { apiPlatformAddonSource } from '../../settings/addon.source.js';
import { PlatformAddonScreen } from '../../platform/PlatformAddonScreen.js';
import { ClaudeUsageScreen } from '../../platform/ClaudeUsageScreen.js';
import { apiClaudeUsageSource } from '../../platform/usage.source.js';
import { apiSchoolsSource } from '../../platform/schools.source.js';
import { SchoolDetailScreen } from '../../platform/SchoolDetailScreen.js';
import { apiSchoolCampusesSource } from '../../settings/CampusesPanel.js';
import { PlatformHomeScreen } from '../../platform/PlatformHomeScreen.js';
import { PlatformAuditScreen } from '../../platform/PlatformAuditScreen.js';
import { PlatformTeamScreen } from '../../platform/PlatformTeamScreen.js';
import { apiTeamSource } from '../../platform/team.source.js';
import { apiAnnouncementsSource } from '../../platform/announcements.source.js';
import { PlatformAnnouncementsScreen } from '../../platform/PlatformAnnouncementsScreen.js';
import { SystemScreen, apiSystemSource } from '../../platform/SystemScreen.js';
import { BillingScreen, apiBillingSource } from '../../platform/BillingScreen.js';
import { FlagsScreen, apiFlagsSource } from '../../platform/FlagsScreen.js';
import { AppVersionsScreen, apiAppVersionsSource } from '../../platform/AppVersionsScreen.js';
import { OnboardingScreen, apiOnboardingSource } from '../../platform/OnboardingScreen.js';
import { RenewalsScreen, apiRenewalsSource } from '../../platform/RenewalsScreen.js';
import { SalesPipelineScreen, apiLeadsSource } from '../../platform/LeadsScreen.js';
import { QuoteBuilderScreen } from '../../platform/QuoteBuilderScreen.js';
import { apiQuotesSource } from '../../platform/quotes.source.js';
import { TemplatesScreen, apiTemplatesSource } from '../../platform/TemplatesScreen.js';
import { NpsScreen, apiNpsSource } from '../../platform/NpsScreen.js';
import { RolloverScreen, apiRolloverSource } from '../../platform/RolloverScreen.js';
import { ImportCentreScreen, apiImportSource } from '../../platform/ImportCentreScreen.js';
import { MessagesScreen, apiMessagesSource } from '../../platform/MessagesScreen.js';
import { FindPersonScreen, apiFindSource } from '../../platform/FindPersonScreen.js';
import { OverdueScreen, apiOverdueSource } from '../../platform/OverdueScreen.js';
import { SupportTimesScreen, apiSupportTimesSource } from '../../platform/SupportTimesScreen.js';
import { DataRequestsScreen, apiPlatformRequestsSource } from '../../platform/DataRequestsScreen.js';
import { SupportDeskScreen } from '../../platform/SupportDeskScreen.js';
import { AdoptionScreen } from '../../platform/AdoptionScreen.js';
import { apiAdoptionSource, apiPlatformSupportSource } from '../../platform/support.source.js';
import { PlayerScreen } from '../../lms/PlayerScreen.js';
import { useStrings } from '../../i18n/context.js';
import { useGo } from '../../lib/go.js';
import { api, authedFetch, baseUrl, enterSupport } from '../../auth/session.js';
import { useModules } from '../../shell/modules-context.js';

/**
 * The Platform team's own screens. No school opens any of them, so no school
 * downloads them (S4-WEB-34).
 */
const platform = apiPlatformSource(api);
const reviewSource = apiReviewSource(api);
const shortsSource = apiShortsSource(api);
const communitySource = apiCommunitySource(api);
const marketplaceSource = apiMarketplaceSource(api);
const moderationSource = apiModerationSource(api);
const payoutsSource = apiPayoutsSource(api);
const sellersSource = apiSellersSource(api);
const vendorReviewSource = apiVendorReviewSource(api);
const brandsSource = apiBrandsSource(api);
const creatorKycSource = apiCreatorKycSource(api);
const commissionSource = apiCommissionSource(api);
const disputeSource = apiDisputeSource(api);
const plansSource = apiPlansSource(api);
// Products sold to schools, on the same page (S4-PLT-07).
const productsSource = apiProductsSource(api);
// A school's modules as tiles, from the same page (S4-PLT-09).
const platformModulesSource = apiPlatformModulesSource(api);
// Acting as one user of a school, from the same screen (S4-PLT-03).
const actingSource = apiImpersonationSource(api);
const addonSource = apiPlatformAddonSource(api);
const claudeUsageSource = apiClaudeUsageSource(api);
const schoolsSource = apiSchoolsSource(api, (path) => authedFetch(path));
const supportDeskSource = apiPlatformSupportSource(api);
const adoptionSource = apiAdoptionSource(api);
const announcementsSource = apiAnnouncementsSource(api);
// Integrations and system health (S4-PLT-16, S4-PLT-18): one read, two pages.
const systemSource = apiSystemSource(api);
const appVersionsSource = apiAppVersionsSource(api);
const onboardingSource = apiOnboardingSource(api);
const renewalsSource = apiRenewalsSource(api);
const leadsSource = apiLeadsSource(api);
const salesPlans = () => plansSource.plans().then((list) => list.items);
const quotesSource = apiQuotesSource(api);
const templatesSource = apiTemplatesSource(api);
const npsSource = apiNpsSource(api);
const rolloverSource = apiRolloverSource(api);
const importSource = apiImportSource(api);
const messagesSource = apiMessagesSource(api);
const findSource = apiFindSource(api);
const overdueSource = apiOverdueSource(api);
const supportTimesSource = apiSupportTimesSource(api);
const platformRequestsSource = apiPlatformRequestsSource(api);
const flagsSource = apiFlagsSource(api);
const billingSource = apiBillingSource(api, (path) => authedFetch(path));
const platformTeamSource = apiTeamSource(api);

const securityAlertsSource = {
  async alerts() {
    const { data, response } = await api.GET('/v1/platform/security/alerts');
    if (!response.ok || !data) throw new Error(`alerts ${response.status}`);
    return data.items;
  },
};

export const ShortsReviewPage = () => <ShortsReviewScreen source={shortsSource} />;
export const MarketplacePage = () => <MarketplaceScreen source={marketplaceSource} />;
export const CommunityPage = () => <CommunityScreen source={communitySource} />;
export const ReportedPage = () => <ReportedCoursesScreen source={moderationSource} />;
export const PayoutsPage = () => <CreatorPayoutsScreen source={payoutsSource} />;
export const SellersPage = () => <SellersScreen source={sellersSource} />;
export const VendorReviewPage = () => <VendorReviewScreen source={vendorReviewSource} />;
export const BrandsPage = () => <BrandsScreen source={brandsSource} />;
export const CommissionPage = () => <CommissionScreen source={commissionSource} />;
export const DisputesPage = () => <DisputesScreen source={disputeSource} />;
export const ClaudeUsagePage = () => <ClaudeUsageScreen source={claudeUsageSource} />;
export const SupportDeskPage = () => <SupportDeskScreen source={supportDeskSource} />;
export const AdoptionPage = () => <AdoptionScreen source={adoptionSource} />;
export const AnnouncementsPage = () => <PlatformAnnouncementsScreen source={announcementsSource} />;
export const IntegrationsPage = () => <SystemScreen source={systemSource} section="integrations" />;
export const SystemHealthPage = () => <SystemScreen source={systemSource} section="health" />;
export const AppVersionsPage = () => <AppVersionsScreen source={appVersionsSource} />;
export const OnboardingPage = () => <OnboardingScreen source={onboardingSource} />;
export const RenewalsPage = () => <RenewalsScreen source={renewalsSource} />;
export const LeadsPage = () => <SalesPipelineScreen source={leadsSource} schools={schoolsSource} plans={salesPlans} />;
export const QuotesPage = () => <QuoteBuilderScreen source={quotesSource} />;
export const TemplatesPage = () => <TemplatesScreen source={templatesSource} />;
export const NpsPage = () => <NpsScreen source={npsSource} />;
export const RolloverPage = () => <RolloverScreen source={rolloverSource} />;
export const ImportCentrePage = () => <ImportCentreScreen source={importSource} />;
export const MessageUsagePage = () => <MessagesScreen source={messagesSource} />;
export const FindPersonPage = () => <FindPersonScreen source={findSource} />;
export const OverduePage = () => <OverdueScreen source={overdueSource} />;
export const SupportTimesPage = () => <SupportTimesScreen source={supportTimesSource} />;
export const PlatformRequestsPage = () => <DataRequestsScreen source={platformRequestsSource} seat="platform" />;
export const FlagsPage = () => <FlagsScreen source={flagsSource} />;
export const BillingPage = () => <BillingScreen source={billingSource} />;
export const PlatformTeamPage = () => <PlatformTeamScreen source={platformTeamSource} />;
export const PlatformPlansPage = () => <PlatformTenantsScreen section="plans" source={plansSource} />;

export function PlatformAddonPage() {
  const go = useGo();
  return <PlatformAddonScreen source={addonSource} onSeeUsage={() => go('/platform/claude-usage')} />;
}

export function ReviewsPage() {
  const go = useGo();
  return (
    <ReviewsScreen
      source={reviewSource}
      kyc={creatorKycSource}
      onCreator={(entry) => go(`/platform/creators/${entry.id}`)}
      onPreview={(_preview, review) => {
        // The reviewer's preview (S3-API-53), not a support session: the
        // console stays the platform's, and the learner's player opens on the
        // course under review, fed by the preview and nothing else.
        go(`/platform/reviews/${review.id}/preview`);
      }}
    />
  );
}

export function CreatorsPage() {
  const go = useGo();
  return <CreatorsScreen source={creatorKycSource} onOpen={(creator) => go(`/platform/creators/${creator.id}`)} />;
}

export function CreatorProfilePage({ creatorId }: { creatorId: string }) {
  const go = useGo();
  return (
    <CreatorProfileScreen
      source={creatorKycSource}
      id={creatorId}
      reviews={reviewSource}
      onBack={() => go('/platform/creators')}
      onOpenReviews={() => go('/platform/reviews')}
    />
  );
}

/**
 * The lesson player over a reviewer's preview (S3-API-53). The review id names
 * the course; the API decides whether a live preview of it is this reviewer's.
 */
export function ReviewPreviewPage({ reviewId }: { reviewId: string }) {
  const go = useGo();
  const t = useStrings();
  const source = useMemo(() => apiPreviewPlayerSource(api, reviewId), [reviewId]);
  return (
    <PlayerScreen
      source={source}
      courseId={reviewId}
      lead={t.reviews.previewPlayerLead}
      backLabel={t.reviews.previewBack}
      module={t.reviews.module}
      explain={(status) =>
        status === 410 ? t.reviews.previewEnded : status === 409 ? t.reviews.previewClosed : undefined
      }
      resolveUrl={(path) => (path.startsWith('/') ? `${baseUrl()}${path}` : path)}
      onBack={() => go('/platform/reviews')}
    />
  );
}

export function TenantsPage() {
  const modules = useModules();
  const go = useGo();
  return (
    <PlatformTenantsScreen
      section="schools"
      source={plansSource}
      products={productsSource}
      modules={platformModulesSource}
      schools={schoolsSource}
      onViewSchool={(schoolId) => go(`/platform/schools/${schoolId}`)}
      acting={actingSource}
      onActing={(session) => {
        // As a support session does: the token is held in memory and the
        // context re-read, so the console becomes that person's, with the band.
        enterSupport({
          accessToken: session.accessToken,
          expiresIn: session.expiresIn,
          tenantSlug: session.schoolId,
        });
        modules?.reload?.();
      }}
    />
  );
}

// One school, for the platform (S4-PLT-11): reached from its card on Schools.
export function SchoolPage({ schoolId }: { schoolId: string }) {
  const go = useGo();
  // One source per school, not per render: the panel reloads when its source changes.
  const campuses = useMemo(() => apiSchoolCampusesSource(api, schoolId), [schoolId]);
  return (
    <SchoolDetailScreen
      schoolId={schoolId}
      campuses={campuses}
      schools={schoolsSource}
      plans={plansSource}
      products={productsSource}
      addon={addonSource}
      onBack={() => go('/platform/tenants')}
      onManagePlans={() => go('/platform/tenants')}
      onManageClaude={() => go('/platform/claude-addon')}
    />
  );
}

// The platform home (S4-PLT-13).
export function PlatformHomePage() {
  const go = useGo();
  return (
    <PlatformHomeScreen
      plans={plansSource}
      schools={schoolsSource}
      usage={claudeUsageSource}
      support={supportDeskSource}
      security={securityAlertsSource}
      onGo={go}
    />
  );
}

// The platform's audit trail (S4-PLT-14).
export function PlatformAuditPage() {
  const go = useGo();
  return <PlatformAuditScreen schools={schoolsSource} onSchool={(schoolId) => go(`/platform/schools/${schoolId}`)} />;
}

export function OpsPage() {
  const modules = useModules();
  return (
    <OpsScreen
      source={platform}
      onOpened={(session) => {
        /*
         * The console becomes the school's from here.
         *
         * The support token is held in memory and `/v1/me/context` is
         * read again, which returns that school and the operator's
         * name - so the band appears, the rail is the school's, and
         * every screen below is theirs.
         */
        enterSupport({
          accessToken: session.accessToken,
          expiresIn: session.expiresIn,
          tenantSlug: session.schoolId,
        });
        modules?.reload?.();
      }}
    />
  );
}
