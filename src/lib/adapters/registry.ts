/**
 * Adapter registry — add new vendor adapters here.
 * Call detectAndNormalize() to auto-detect the vendor and normalize the JSON.
 */
import type { VendorAdapter } from './vendor.interface';
import type { CanonicalDocument } from '@/types/canonical';
import { uipathAdapter } from './uipath';

const adapters: VendorAdapter[] = [
  uipathAdapter,
  // Future adapters:
  // azureAdapter,
  // googleDocAIAdapter,
  // rossumAdapter,
];

export function detectVendor(raw: unknown): string {
  for (const adapter of adapters) {
    if (adapter.detect(raw)) return adapter.vendorId;
  }
  return 'unknown';
}

export function getAdapter(vendorId: string): VendorAdapter | undefined {
  return adapters.find((a) => a.vendorId === vendorId);
}

export function detectAndNormalize(raw: unknown): {
  vendorId: string;
  vendorName: string;
  document: CanonicalDocument;
} {
  for (const adapter of adapters) {
    if (adapter.detect(raw)) {
      return {
        vendorId: adapter.vendorId,
        vendorName: adapter.name,
        document: adapter.normalize(raw),
      };
    }
  }
  throw new Error(
    'Unsupported IDP vendor format. No registered adapter matched this JSON.'
  );
}
