import type { CanonicalDocument } from '@/types/canonical';
import { applyBusinessRuleAutoConfirmations, withBusinessRules } from '@/lib/businessRules';
import { withOriginalValueSnapshots } from '@/lib/originalValues';
import { withReviewProfile } from '@/lib/reviewProfile';

interface PrepareDocumentForReviewOptions {
  autoConfirmPassedRuleValues: boolean;
}

export function prepareDocumentForReview(
  document: CanonicalDocument,
  options: PrepareDocumentForReviewOptions
): CanonicalDocument {
  const reviewedDocument = withBusinessRules(
    withReviewProfile(withOriginalValueSnapshots(document))
  );

  return applyBusinessRuleAutoConfirmations(
    reviewedDocument,
    options.autoConfirmPassedRuleValues
  );
}
