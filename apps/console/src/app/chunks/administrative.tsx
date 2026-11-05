import { StudentsScreen } from '../../students/StudentsScreen.js';
import { CameFrom } from '../../students/CameFrom.js';
import { ParentAccess } from '../../students/ParentAccess.js';
import { apiGuardianSource } from '../../students/guardians.source.js';
import { apiStudentSource } from '../../students/students.source.js';
import { AdmissionsScreen } from '../../admissions/AdmissionsScreen.js';
import { apiAdmissionsSource } from '../../admissions/admissions.source.js';
import { StaffScreen } from '../../staff/StaffScreen.js';
import { apiStaffSource } from '../../staff/staff.source.js';
import { CertificatesScreen } from '../../certificates/CertificatesScreen.js';
import { apiCertificateSource } from '../../certificates/certificates.source.js';
import { AuditScreen } from '../../audit/AuditScreen.js';
import { PermissionDesigner } from '../../roles/PermissionDesigner.js';
import { SettingsScreen } from '../../settings/SettingsScreen.js';
import { apiSettingsSource } from '../../settings/settings.source.js';
import { AcademicScreen } from '../../settings/AcademicScreen.js';
import { apiAcademicSource } from '../../settings/academic.source.js';
import { CampusesScreen, apiCampusesSource } from '../../settings/CampusesPanel.js';
import { ModulesScreen } from '../../settings/ModulesScreen.js';
import { apiMyModulesSource } from '../../platform/modules.source.js';
import { AddonScreen } from '../../settings/AddonScreen.js';
import { apiAddonSource } from '../../settings/addon.source.js';
import { ConsentScreen } from '../../consent/ConsentScreen.js';
import { apiConsentSource } from '../../consent/consent.source.js';
import { AlumniScreen } from '../../alumni/AlumniScreen.js';
import { apiAlumniSource } from '../../alumni/alumni.source.js';
import { SchoolSupportScreen } from '../../support/SchoolSupportScreen.js';
import { apiSchoolSupportSource } from '../../platform/support.source.js';
import { DataRequestsScreen, apiSchoolRequestsSource } from '../../platform/DataRequestsScreen.js';
import { PromoteScreen } from '../../promote/PromoteScreen.js';
import { apiPromoteSource } from '../../promote/promote.source.js';
import { BenchmarkScreen } from '../../group/BenchmarkScreen.js';
import { apiBenchmarkSource } from '../../group/benchmark.source.js';
import { useModules } from '../../shell/modules-context.js';
import { api, baseUrl, ensureSession } from '../../auth/session.js';

/**
 * The Administrative plug-in module (ADR-0029): the roster, staff, roles and the
 * school's own settings. Under every product, so every school may come here.
 */
const students = apiStudentSource(api);
// Guardians' app logins, on the profile and as the roster's bulk action (S3-API-13).
const guardians = apiGuardianSource(api);
const admissions = apiAdmissionsSource(api);
const staff = apiStaffSource(api);
/*
 * The document is fetched by hand because it is HTML, so the source needs the
 * base URL and the session's own token reader - `ensureSession`, not a second
 * idea of what signed in means.
 */
const certificates = apiCertificateSource(api, baseUrl(), async () => {
  const session = await ensureSession();
  return session?.accessToken ?? null;
});
const settings = apiSettingsSource(api);
const academic = apiAcademicSource(api);
const campuses = apiCampusesSource(api);
const myModules = apiMyModulesSource(api);
const addon = apiAddonSource(api);
const consent = apiConsentSource(api);
const alumni = apiAlumniSource(api);
const support = apiSchoolSupportSource(api);
const schoolRequests = apiSchoolRequestsSource(api);
const benchmark = apiBenchmarkSource(api);
const promote = apiPromoteSource(api);

export const StudentsPage = () => <StudentsScreen source={students} guardians={guardians} />;

export function StudentProfilePage({ studentId }: { studentId: string }) {
  return (
    <div className="notbuilt">
      <h1 className="ais-type-page-title">Student profile</h1>

      {/*
        One real thing on a page that is otherwise an apology.

        Where this child came from is the other end of the link an enrolled
        application points with, and this is where that link lands. It draws
        nothing for a child who never applied, so the page is unchanged for
        the roll a school arrived with.
      */}
      <CameFrom source={students} studentId={studentId} />

      {/*
        Who can open this child in the parent app. The section asks the API
        and draws its own five states, refusal included, so the page stays
        usable for somebody who may read the record and not its guardians.
      */}
      <ParentAccess source={guardians} studentId={studentId} />

      <p className="ais-type-body">
        The 360° profile — risk with its reasons, the mastery heatmap, next actions — is{' '}
        <code className="notbuilt-item">S4-WEB-01</code>, and it waits on the risk model in{' '}
        <code className="notbuilt-item">S4-AI-03</code>.
      </p>
      <p className="ais-type-meta">
        Student <code className="notbuilt-item">{studentId}</code>
      </p>
    </div>
  );
}

export const AdmissionsPage = () => <AdmissionsScreen source={admissions} />;
export const StaffPage = () => <StaffScreen source={staff} />;
export const CertificatesPage = () => <CertificatesScreen source={certificates} students={students} />;
export const AuditPage = () => <AuditScreen />;
export const RolesPage = () => <PermissionDesigner />;
export const SettingsPage = () => <SettingsScreen source={settings} />;
export const AcademicPage = () => <AcademicScreen source={academic} />;
export const MyModulesPage = () => <ModulesScreen source={myModules} />;
export const AddonPage = () => <AddonScreen source={addon} />;
export const ConsentPage = () => <ConsentScreen source={consent} />;
export const AlumniPage = () => <AlumniScreen source={alumni} />;
export const SupportPage = () => <SchoolSupportScreen source={support} />;
export const SchoolRequestsPage = () => <DataRequestsScreen source={schoolRequests} seat="school" />;
export const BenchmarkPage = () => <BenchmarkScreen source={benchmark} />;
export const PromotePage = () => <PromoteScreen source={promote} />;

// A school's campuses (owner, 2026-11-02): add, rename, close, reopen.
export function CampusesPage() {
  const modules = useModules();
  return <CampusesScreen source={campuses} onChanged={() => modules?.reload?.()} />;
}
