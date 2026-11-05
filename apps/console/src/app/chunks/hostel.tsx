import { FacilitiesScreen } from '../../facilities/FacilitiesScreen.js';
import { apiFacilitiesSource } from '../../facilities/facilities.source.js';
import { api } from '../../auth/session.js';

/** The Hostel plug-in module, which is the hostel and facilities cells (ADR-0029). */
const facilities = apiFacilitiesSource(api);

export const FacilitiesPage = () => <FacilitiesScreen source={facilities} />;
