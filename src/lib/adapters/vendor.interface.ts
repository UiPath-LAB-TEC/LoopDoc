import type { CanonicalDocument } from '@/types/canonical';

/**
 * Every IDP vendor adapter implements this interface.
 * Add new vendors by creating a new file in ./adapters/ and registering
 * it in registry.ts.
 */
export interface VendorAdapter {
  /** Display name shown in the UI */
  readonly name: string;
  /** Unique key used in the registry */
  readonly vendorId: string;
  /** Return true if this adapter can handle the given raw JSON */
  detect(raw: unknown): boolean;
  /** Convert raw vendor JSON → canonical LoopDoc document */
  normalize(raw: unknown): CanonicalDocument;
}
