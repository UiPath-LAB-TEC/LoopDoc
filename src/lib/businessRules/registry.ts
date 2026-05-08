import type { CanonicalDocument } from '@/types/canonical';
import {
  evaluateBusinessRules,
  type BusinessRulePack,
} from './core';
import { bankStatementRulePack } from './rules/bankStatement';
import { invoiceRulePack } from './rules/invoice';
import { paystubRulePack } from './rules/paystub';

const registeredBusinessRulePacks: BusinessRulePack[] = [
  bankStatementRulePack,
  invoiceRulePack,
  paystubRulePack,
];

export function withBusinessRules(document: CanonicalDocument): CanonicalDocument {
  return {
    ...document,
    businessRules: evaluateBusinessRules(document, registeredBusinessRulePacks),
  };
}

export function registeredRulePacks(): BusinessRulePack[] {
  return registeredBusinessRulePacks;
}
