'use client';

import {
  Braces,
  CalendarDays,
  CircleDollarSign,
  CircleHelp,
  Hash,
  KeyRound,
  ListChecks,
  MapPin,
  Table2,
  ToggleLeft,
  Type,
  UserRound,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import type { FieldType } from '@/types/canonical';
import { fieldTypeLabel } from '@/lib/fieldTypeSymbols';
import { cn } from '@/lib/utils';

const FIELD_TYPE_ICONS: Record<FieldType, LucideIcon> = {
  text: Type,
  name: UserRound,
  address: MapPin,
  keyword: KeyRound,
  set: ListChecks,
  number: Hash,
  monetaryQuantity: CircleDollarSign,
  date: CalendarDays,
  boolean: ToggleLeft,
  table: Table2,
  fieldGroup: UsersRound,
  internal: Braces,
  unknown: CircleHelp,
};

interface FieldTypeBadgeProps {
  type: FieldType;
  className?: string;
}

/** Renders a compact visual indicator for a canonical field type. */
export default function FieldTypeBadge({ type, className }: FieldTypeBadgeProps) {
  const Icon = FIELD_TYPE_ICONS[type];

  return (
    <span
      title={fieldTypeLabel(type)}
      aria-label={fieldTypeLabel(type)}
      className={cn(
        'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] border border-[color:var(--workspace-border)] bg-[var(--workspace-panel-strong)] text-[var(--workspace-accent-strong)]',
        className
      )}
    >
      <Icon size={13} strokeWidth={2.2} aria-hidden="true" />
    </span>
  );
}
