/** Product-configured document-level indexing catalog. */
const INDEX_CATALOG = [
  {
    parent: 'Benefits',
    children: [
      'Accelerated Benefit Rider',
      'Annuitization',
      'Authorization',
      'Autopsy Report',
      'Death Certificate',
      'Death Notice',
      'Life Insurance Claim Packet',
      'Maturity Claim Packet',
      'Medical Records',
      'Miscellaneous Inquiry',
      'Notice of Claim Under ADB Provision',
      'Police Report',
      'Statement of Eye Witness',
    ],
  },
  {
    parent: 'CntrctReinstate',
    children: [
      'Life Reinstatement Application',
      'REIN Quote',
      'Reinstate Policy',
      'Reinstatement Additional Requirements',
    ],
  },
  {
    parent: 'Corr',
    children: [
      'Billing Amount Change',
      'Billing Correspondence',
      'Frequency Change',
      'Payment Coupon',
      'Premium Payment Form',
    ],
  },
  {
    parent: 'CustAddrNmeChng',
    children: [
      'Address Change',
      'Returned Mail Address Pending',
      'Returned Mail Forwarding - High Priority',
      'Returned Mail Forwarding - Privacy',
      'Returned Mail Forwarding - Regulatory',
      'Returned Mail NON Forwarding - High Priority',
      'Returned Mail NON Forwarding - Privacy',
      'Returned Mail NON Forwarding - Regulatory',
      'Returned Mail Pending',
    ],
  },
  {
    parent: 'DivdndOptionChng',
    children: ['Dividend Option Change', 'Standing Dividend Order'],
  },
  {
    parent: 'Dividend',
    children: ['Dividend History', 'Dividend Research', 'Dividend Withdrawal'],
  },
  {
    parent: 'FullSurrender',
    children: [
      '1035 Exchange External',
      '1035 Exchange Internal',
      '1035 Release of Assignment External',
      'ACH Partial Withdrawal',
      'ACH Surrenders',
      'Absolute Assignment',
      'Disability Policy Cancellation Request',
      'EFT/Wire Transfer Request',
      'Federal Tax Withholding',
      'Full Surrender',
      'Full Surrender - TSA',
      'Not Taken',
      'Partial Surrender',
      'Partial Surrender - TSA',
      'Request to Surrender Policy',
      'Required Minimum Distribution Form',
      'Surrender Form Request',
      'Surrender Research',
      'Surrender Under IS',
      'Tax - Full Surr Do Not Withhold',
      'Tax - Part Surr Do Not Withhold',
      'Term Cancellation',
    ],
  },
  {
    parent: 'General',
    children: [
      '1099 Research or Reissue',
      'Agency Phone Request',
      'Annual Statement',
      'Annual Statement Bulk',
      'Census Reconciliation - New Participants',
      'Census Reconciliation - Terminated Participants',
      'Complex Report',
      'Cost Basis',
      'Deferment',
      'Duplicate Policy No Check',
      'Duplicate Statement',
      'Extension Beyond 65',
      'Extension Beyond 65 - Urgent',
      'Form Inquiry',
      'General Inquiry',
      'General Inquiry Bulk',
      'General Inquiry with Inforce Ledger',
      'Legal Document',
      'Lien Notice',
      'Lien Release',
      'Maturity Claim Packet',
      'Miscellaneous Inquiry',
      'PS58 Cost',
      'Power of Attorney',
      'Premium History',
      'Quarterly Confirmation',
      'Reissue Check',
      'Request for Cost Information',
      'Return SL Delivery Requirements',
      'Taxpayer ID Action Required',
      'Third Party Authorization',
      'Third Party Authorization - Maine',
      'Variable Life Select Delivery Receipt',
    ],
  },
  {
    parent: 'GiftTax',
    children: ['712 Cash Value', '712 Death', '712 Request'],
  },
  {
    parent: 'InactivePolicyResearch',
    children: ['Inactive Policy Research'],
  },
  {
    parent: 'Loan',
    children: [
      'ACH-Div',
      'ACH-Loan',
      'ACH/EFT - Loan',
      'FR2345',
      'Loan History',
      'Loan Research',
      'Request for Policy Loan',
      'Wire Transfer - Loan',
    ],
  },
  {
    parent: 'ModGrp',
    children: [
      'Census Reconciliation - New Participants',
      'Census Reconciliation - Terminated Participants',
      'Group Add Policy',
      'Group Remove Policy',
      'eBill Setup',
    ],
  },
  {
    parent: 'OwnrBenePayor',
    children: [
      'Bene Form Request',
      'Beneficiary',
      'Certification of Trust Agreement',
      'Collateral Assignment',
      'Customer Identification Protection',
      'Customer Identification Protection - Death Referral',
      'Death Certificate',
      'F6734 - Trust Certificate',
      'F6734NY - Trust Cert NY',
      'F7833 - Partnership Cert',
      'F9528 - Split Dollar Acknow',
      'FR2054 - LTC Acknow and Disc',
      'FR2057 - Corporate Resolution',
      'FR2103 - Additional Bene Info',
      'FR2104 - Additional Owner Info',
      'FR3025-Associated Person Info',
      'Name Change',
      'Owner Beneficiary Info Request',
      'Owner Beneficiary Written Correspondence',
      'Owner Change',
      'Owner Form Request',
      'Quote',
      'Recipient Benefits',
      'Release of Assignment',
      'Tax id or SSN Change',
      'Trustee Change',
      'W-9',
    ],
  },
  {
    parent: 'PolChng',
    children: [
      '8424',
      'Add/Delete Rider',
      'Age/Gender Error',
      'Automatic Benefit Increase',
      'Cancellation Request',
      'Certification of Trust Agreement',
      'Change to Life Policy (A11) - Section 2',
      'Change to Life Policy (A11) - Section 3',
      'Change to Life Policy (A11) - Section 4 or 5',
      'Change to Life Policy (A60) with Additional Forms',
      'Change to Life Policy FR2105 Form',
      'Chg to Life (A11) - Sec 1 - Chk Conv/Opt',
      'Chg to Life (A11) - Sec 1 - Unchk Conv/Opt',
      'Contract Signature Authorization',
      'Court Docs',
      'Death Benefit Option',
      'Deferment',
      'Dollar Cost Averaging',
      'Duplicate Policy',
      'FTR/CTR Conversion Notice',
      'Face Amount Increase',
      'Face Amount Reduction',
      'Fund Allocation',
      'Fund Transfer',
      'General Plan Change Request',
      'Insurance Enrollment',
      'LISR Change',
      'Lapse',
      'Lost Policy Agreement',
      'Military Reinstatement',
      'Military Suspend',
      'Modified Endowment Contract',
      'Policy Certificate',
      'Portfolio Rebalancing Request',
      'Power of Attorney',
      'RER Exchange',
      'Secondary Address',
      'Smoker Change',
      'Source of Funds',
      'Suitability Review',
      'Variable Life Product Directed Monthly Deduction Program Request',
      'Variable Life Product Unscheduled Portfolio Rebalancing Request',
      'Variable Loan Rate Update',
    ],
  },
  {
    parent: 'PrivEnhancement',
    children: ['Domestic Violence'],
  },
  {
    parent: 'ProdRoleChng',
    children: ['Agent Change'],
  },
  {
    parent: 'Replacement',
    children: ['Reg 60', 'Reg 60 Replacement Follow-up', 'Replacement', 'Replacement Follow-up'],
  },
  {
    parent: 'RevQuote',
    children: [
      'Cash Value Quote',
      'Cash Value Quote Bulk',
      'Cash and Death Benefit Quote',
      'Death Benefit',
      'Death Payout',
      'Inforce Illustration',
      'Inforce Illustration - Urgent',
      'Loan Value',
      'Schedule A',
      'Split Dollar Annual Report',
    ],
  },
  {
    parent: 'StndConfirm',
    children: ['Standard Confirmation'],
  },
  {
    parent: 'UncashedCheck',
    children: [
      'CM2/SWL',
      'HOSU',
      'IPM-96017',
      'MPR CS DIV',
      'MPR EX DIV',
      'MPR Loan/Div',
      'MPR Surr',
      'Miscellaneous',
      'OPM CS Div',
      'OPM DA',
      'OPM Loan',
      'OPM PD',
      'OPM Surr',
      'SPM Group',
      'SPM IND',
    ],
  },
] as const;

/** Canonical parent-only and parent-child index codes. */
export const INDEX_CATALOG_CODES: string[] = INDEX_CATALOG.flatMap((entry) => [
  entry.parent,
  ...('children' in entry ? entry.children.map((child) => `${entry.parent} > ${child}`) : []),
]);

/** Canonical parent index codes available for manual selection. */
export const INDEX_PARENT_CODES: string[] = INDEX_CATALOG.map((entry) => entry.parent).sort((a, b) =>
  a.localeCompare(b, undefined, { sensitivity: 'base' })
);

const CATALOG_BY_MATCH_KEY = new Map(
  INDEX_CATALOG_CODES.map((code) => [normalizeIndexCodeForMatching(code), code])
);

const CHILDREN_BY_PARENT: Map<string, string[]> = new Map(
  INDEX_CATALOG.map((entry) => [
    entry.parent,
    'children' in entry
      ? [...entry.children].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
      : [],
  ])
);

/** Normalizes user or upstream text for semantic index-code matching. */
export function normalizeIndexCodeForMatching(input: string): string {
  return input.trim().replace(/\s*>\s*/g, ' > ').toLowerCase();
}

/** Returns canonical catalog casing for an input code, or null when unknown. */
export function matchCatalogCode(input: string): string | null {
  return CATALOG_BY_MATCH_KEY.get(normalizeIndexCodeForMatching(input)) ?? null;
}

/** Returns true when an input code exists in the configured catalog. */
export function isCatalogCode(input: string): boolean {
  return matchCatalogCode(input) !== null;
}

/** Returns known child codes for a catalog parent. */
export function childrenForParent(parent: string): string[] {
  const canonicalParent = INDEX_PARENT_CODES.find(
    (item) => normalizeIndexCodeForMatching(item) === normalizeIndexCodeForMatching(parent)
  );
  return canonicalParent ? [...(CHILDREN_BY_PARENT.get(canonicalParent) ?? [])] : [];
}
