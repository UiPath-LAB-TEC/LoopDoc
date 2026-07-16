import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('field type badge renders lucide-backed type symbols', () => {
  const source = readFileSync(new URL('./FieldTypeBadge.tsx', import.meta.url), 'utf8');

  assert.match(source, /import \{[^}]*CalendarDays[^}]*Hash[^}]*MapPin[^}]*\} from 'lucide-react';/s);
  assert.match(source, /fieldTypeLabel\(type\)/);
  assert.match(source, /FIELD_TYPE_ICONS\[type\]/);
  assert.match(source, /aria-label=\{fieldTypeLabel\(type\)\}/);
});
