import { FinanceScreen } from '../../finance/FinanceScreen.js';
import { apiFinanceSource } from '../../finance/finance.source.js';
import { FeeStructureScreen } from '../../fees/FeeStructureScreen.js';
import { apiFeesSource } from '../../fees/fees.source.js';
import { FeeRiskScreen } from '../../fee-risk/FeeRiskScreen.js';
import { apiFeeRiskSource } from '../../fee-risk/fee-risk.source.js';
import { GstScreen } from '../../settings/GstScreen.js';
import { apiGstSource } from '../../settings/gst.source.js';
import { GroupFinanceScreen } from '../../group/GroupFinanceScreen.js';
import { apiGroupFinanceSource } from '../../group/finance.source.js';
import { api } from '../../auth/session.js';

/** The Accounts plug-in module (ADR-0029). */
const finance = apiFinanceSource(api);
const fees = apiFeesSource(api);
const feeRisk = apiFeeRiskSource(api);
const gst = apiGstSource(api);
const groupFinance = apiGroupFinanceSource(api);

export const InvoicesPage = () => <FinanceScreen source={finance} />;
export const FeesPage = () => <FeeStructureScreen source={fees} />;
export const FeeRiskPage = () => <FeeRiskScreen source={feeRisk} />;
export const GstPage = () => <GstScreen source={gst} />;
export const GroupFinancePage = () => <GroupFinanceScreen source={groupFinance} />;
