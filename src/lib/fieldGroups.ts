import type {
  CanonicalDocument,
  CanonicalFieldGroup,
  CanonicalGroupComponent,
  CanonicalGroupOccurrence,
  CanonicalGroupSchemaNode,
  GroupComponentReviewTarget,
  GroupContextFrame,
} from '@/types/canonical';

/** Confidence boundaries used for group review filtering. */
interface GroupConfidenceThresholds {
  veryLow: number;
  low: number;
  high: number;
}

const DEFAULT_GROUP_THRESHOLDS: GroupConfidenceThresholds = { veryLow: 0.5, low: 0.75, high: 0.9 };

/** Filters group components using the same rules as the review queue. */
export interface GroupComponentFilter {
  lowConfidenceOnly?: boolean;
  thresholds?: GroupConfidenceThresholds;
  spatialOrder?: boolean;
}

/** A stable identity for the branch changed by a group operation. */
export type GroupBranchTarget =
  | { groupId: string }
  | { occurrenceId: string }
  | { componentId: string };

/** Produces the generated root used by a reviewer-added occurrence. */
export function createGroupOccurrenceId(): string {
  return globalThis.crypto.randomUUID();
}

/** Finds a group by its stable canonical identity. */
export function findFieldGroup(document: CanonicalDocument, groupId: string): CanonicalFieldGroup | null {
  const visit = (groups: CanonicalFieldGroup[]): CanonicalFieldGroup | null => {
    for (const group of groups) {
      if (group.id === groupId) return group;
      const nested = visit(group.occurrences.flatMap((occurrence) => occurrence.children.filter((child): child is CanonicalFieldGroup => child.kind === 'group')));
      if (nested) return nested;
    }
    return null;
  };
  return visit(document.fieldGroups ?? []);
}

/** Finds an occurrence by its stable canonical identity. */
export function findGroupOccurrence(document: CanonicalDocument, occurrenceId: string): CanonicalGroupOccurrence | null {
  for (const group of document.fieldGroups ?? []) {
    const found = findOccurrenceInGroup(group, occurrenceId);
    if (found) return found;
  }
  return null;
}

function findOccurrenceInGroup(group: CanonicalFieldGroup, occurrenceId: string): CanonicalGroupOccurrence | null {
  for (const occurrence of group.occurrences) {
    if (occurrence.id === occurrenceId) return occurrence;
    for (const child of occurrence.children) {
      if (child.kind === 'group') {
        const found = findOccurrenceInGroup(child, occurrenceId);
        if (found) return found;
      }
    }
  }
  return null;
}

/** Finds a component by its stable canonical identity. */
export function findGroupComponent(document: CanonicalDocument, componentId: string): CanonicalGroupComponent | null {
  for (const group of document.fieldGroups ?? []) {
    const found = findComponentInGroup(group, componentId);
    if (found) return found;
  }
  return null;
}

/**
 * Returns a concise leaf label, adding its group and occurrence path only when
 * another group leaf shares its name or vendor FieldId.
 */
export function groupComponentLabel(document: Pick<CanonicalDocument, 'fieldGroups'>, componentId: string): string | null {
  const paths: Array<{ component: CanonicalGroupComponent; context: string[] }> = [];
  const visit = (groups: CanonicalFieldGroup[], parents: string[]) => {
    groups.forEach((group) => group.occurrences.forEach((occurrence, index) => {
      const context = [...parents, `${group.name} ${index + 1}`];
      occurrence.children.forEach((child) => {
        if (child.kind === 'component') paths.push({ component: child, context });
        else visit([child], context);
      });
    }));
  };
  visit(document.fieldGroups ?? [], []);
  const target = paths.find(({ component }) => component.id === componentId);
  if (!target) return null;
  const duplicate = paths.some(({ component }) =>
    component.id !== componentId &&
    (component.name === target.component.name || component.fieldId === target.component.fieldId)
  );
  return duplicate ? `${target.context.join(' · ')} · ${target.component.name}` : target.component.name;
}

function findComponentInGroup(group: CanonicalFieldGroup, componentId: string): CanonicalGroupComponent | null {
  for (const occurrence of group.occurrences) for (const child of occurrence.children) {
    if (child.kind === 'component' && child.id === componentId) return child;
    if (child.kind === 'group') {
      const found = findComponentInGroup(child, componentId);
      if (found) return found;
    }
  }
  return null;
}

/** Returns the occurrence-editor route for a nested component. */
export function findGroupComponentRoute(document: CanonicalDocument, componentId: string): GroupContextFrame[] | null {
  const makeFrame = (groupId: string, occurrenceId: string, returnComponentId: string | null): GroupContextFrame =>
    ({ groupId, occurrenceId, returnComponentId });
  const visit = (group: CanonicalFieldGroup, frames: GroupContextFrame[]): GroupContextFrame[] | null => {
    for (const occurrence of group.occurrences) {
      const next = frames.concat(makeFrame(group.id, occurrence.id, null));
      for (let index = 0; index < occurrence.children.length; index += 1) {
        const child = occurrence.children[index];
        if (child.kind === 'component' && child.id === componentId) return next;
        if (child.kind === 'group') {
          const siblings = occurrence.children;
          const preceding = siblings.slice(0, index).reverse().find((sibling): sibling is CanonicalGroupComponent => sibling.kind === 'component');
          const following = siblings.slice(index + 1).find((sibling): sibling is CanonicalGroupComponent => sibling.kind === 'component');
          const nested = visit(child, next);
          if (nested) {
            const nestedFrameIndex = next.length;
            nested[nestedFrameIndex] = makeFrame(
              nested[nestedFrameIndex].groupId,
              nested[nestedFrameIndex].occurrenceId,
              preceding?.id ?? following?.id ?? null,
            );
            return nested;
          }
        }
      }
    }
    return null;
  };
  for (const group of document.fieldGroups ?? []) {
    const route = visit(group, []);
    if (route) return route;
  }
  return null;
}

/**
 * Returns why a group component cannot be changed, including malformed source
 * collections on the component itself or on every containing route frame.
 */
export function groupComponentMutationBlockReason(document: CanonicalDocument, componentId: string): string | null {
  const component = findGroupComponent(document, componentId);
  if (!component) return 'Group component is unavailable';
  if (component.valuesCollection?.canMutate === false) return 'Source collection cannot be changed';

  const route = findGroupComponentRoute(document, componentId);
  if (!route) return 'Group component route is unavailable';
  for (const frame of route) {
    const group = findFieldGroup(document, frame.groupId);
    const occurrence = findGroupOccurrence(document, frame.occurrenceId);
    if (!group || !occurrence || occurrence.groupId !== group.id) return 'Group component route is unavailable';
    if (group.valuesCollection?.canMutate === false || occurrence.componentsCollection?.canMutate === false) {
      return 'An ancestor source collection cannot be changed';
    }
  }
  return null;
}

/** Determines whether a group component and every containing source collection can mutate. */
export function canMutateGroupComponent(document: CanonicalDocument, componentId: string): boolean {
  return groupComponentMutationBlockReason(document, componentId) === null;
}

/** Returns the full ancestor route for a group, if it is nested. */
export function findFieldGroupRoute(document: CanonicalDocument, groupId: string): GroupContextFrame[] | null {
  const visit = (group: CanonicalFieldGroup, frames: GroupContextFrame[]): GroupContextFrame[] | null => {
    if (group.id === groupId && group.occurrences.length === 0) return frames;
    for (const occurrence of group.occurrences) {
      const route = [...frames, { groupId: group.id, occurrenceId: occurrence.id, returnComponentId: null }];
      if (group.id === groupId) return route;
      for (let index = 0; index < occurrence.children.length; index += 1) {
        const child = occurrence.children[index];
        if (child.kind !== 'group') continue;
        const previous = occurrence.children.slice(0, index).reverse().find((item): item is CanonicalGroupComponent => item.kind === 'component');
        const next = occurrence.children.slice(index + 1).find((item): item is CanonicalGroupComponent => item.kind === 'component');
        const nested = visit(child, [...frames, { groupId: group.id, occurrenceId: occurrence.id, returnComponentId: null }]);
        if (nested) {
          nested[nested.length - 1] = { ...nested[nested.length - 1], returnComponentId: previous?.id ?? next?.id ?? null };
          return nested;
        }
      }
    }
    return null;
  };
  for (const group of document.fieldGroups ?? []) {
    if (group.id === groupId) return [];
    const route = visit(group, []);
    if (route) return route;
  }
  return null;
}

/** Immutably maps one group while preserving every unrelated branch reference. */
export function mapFieldGroup(document: CanonicalDocument, groupId: string, update: (group: CanonicalFieldGroup) => CanonicalFieldGroup): CanonicalDocument {
  let changed = false;
  const mapGroup = (group: CanonicalFieldGroup): CanonicalFieldGroup => {
    if (group.id === groupId) {
      changed = true;
      return update(group);
    }
    let groupChanged = false;
    const occurrences = group.occurrences.map((occurrence) => {
      let occurrenceChanged = false;
      const children = occurrence.children.map((child) => {
        if (child.kind !== 'group') return child;
        const mapped = mapGroup(child);
        if (mapped !== child) occurrenceChanged = groupChanged = true;
        return mapped;
      });
      return occurrenceChanged ? { ...occurrence, children } : occurrence;
    });
    return groupChanged ? { ...group, occurrences } : group;
  };
  const fieldGroups = (document.fieldGroups ?? []).map(mapGroup);
  return changed ? { ...document, fieldGroups } : document;
}

/** Immutably maps one occurrence while preserving every unrelated branch reference. */
export function mapGroupOccurrence(document: CanonicalDocument, occurrenceId: string, update: (occurrence: CanonicalGroupOccurrence) => CanonicalGroupOccurrence): CanonicalDocument {
  let changed = false;
  const mapGroup = (group: CanonicalFieldGroup): CanonicalFieldGroup => {
    let groupChanged = false;
    const occurrences = group.occurrences.map((occurrence) => {
      if (occurrence.id === occurrenceId) {
        changed = groupChanged = true;
        return update(occurrence);
      }
      let occurrenceChanged = false;
      const children = occurrence.children.map((child) => {
        if (child.kind !== 'group') return child;
        const mapped = mapGroup(child);
        if (mapped !== child) occurrenceChanged = true;
        return mapped;
      });
      if (occurrenceChanged) groupChanged = true;
      return occurrenceChanged ? { ...occurrence, children } : occurrence;
    });
    return groupChanged ? { ...group, occurrences } : group;
  };
  const fieldGroups = (document.fieldGroups ?? []).map(mapGroup);
  return changed ? { ...document, fieldGroups } : document;
}

/** Immutably maps one component while preserving every unrelated branch reference. */
export function mapGroupComponent(document: CanonicalDocument, componentId: string, update: (component: CanonicalGroupComponent) => CanonicalGroupComponent): CanonicalDocument {
  let changed = false;
  const mapGroup = (group: CanonicalFieldGroup): CanonicalFieldGroup => {
    let groupChanged = false;
    const occurrences = group.occurrences.map((occurrence) => {
      let occurrenceChanged = false;
      const children = occurrence.children.map((child) => {
        if (child.kind === 'component') {
          if (child.id !== componentId) return child;
          changed = groupChanged = occurrenceChanged = true;
          return update(child);
        }
        const mapped = mapGroup(child);
        if (mapped !== child) groupChanged = occurrenceChanged = true;
        return mapped;
      });
      return occurrenceChanged ? { ...occurrence, children } : occurrence;
    });
    return groupChanged ? { ...group, occurrences } : group;
  };
  const fieldGroups = (document.fieldGroups ?? []).map(mapGroup);
  return changed ? { ...document, fieldGroups } : document;
}

/** Maps one branch and derives every containing occurrence and group while unwinding. */
export function mapGroupBranch(
  document: CanonicalDocument,
  target: GroupBranchTarget,
  update: (node: CanonicalFieldGroup | CanonicalGroupOccurrence | CanonicalGroupComponent) => CanonicalFieldGroup | CanonicalGroupOccurrence | CanonicalGroupComponent,
): CanonicalDocument {
  let changed = false;
  const visitGroup = (group: CanonicalFieldGroup): CanonicalFieldGroup => {
    let groupChanged = false;
    const occurrences = group.occurrences.map((occurrence) => visitOccurrence(occurrence, (item) => { groupChanged ||= item !== occurrence; return item; }));
    let next: CanonicalFieldGroup = groupChanged ? { ...group, occurrences } : group;
    if ('groupId' in target && target.groupId === group.id) {
      next = update(next) as CanonicalFieldGroup;
      changed = groupChanged = true;
    }
    return groupChanged ? deriveGroupConfirmation(next) : next;
  };
  const visitOccurrence = (occurrence: CanonicalGroupOccurrence, mark: (item: CanonicalGroupOccurrence) => CanonicalGroupOccurrence): CanonicalGroupOccurrence => {
    let occurrenceChanged = false;
    const children = occurrence.children.map((child) => {
      if (child.kind === 'component') {
        if (!('componentId' in target) || target.componentId !== child.id) return child;
        changed = occurrenceChanged = true;
        return update(child) as CanonicalGroupComponent;
      }
      const mapped = visitGroup(child);
      if (mapped !== child) occurrenceChanged = true;
      return mapped;
    });
    let next: CanonicalGroupOccurrence = occurrenceChanged ? { ...occurrence, children } : occurrence;
    if ('occurrenceId' in target && target.occurrenceId === occurrence.id) {
      next = update(next) as CanonicalGroupOccurrence;
      changed = occurrenceChanged = true;
    }
    return mark(occurrenceChanged ? next : occurrence);
  };
  const fieldGroups = (document.fieldGroups ?? []).map(visitGroup);
  return changed ? { ...document, fieldGroups } : document;
}

/** Flattens all reviewable descendants in source/schema depth-first order. */
export function groupDescendantComponents(occurrence: CanonicalGroupOccurrence): CanonicalGroupComponent[] {
  return occurrence.children.flatMap((child) => child.kind === 'component'
    ? [child]
    : child.occurrences.flatMap(groupDescendantComponents));
}

/** Returns every group leaf in stable source/schema order. */
export function allGroupComponents(document: Pick<CanonicalDocument, 'fieldGroups'>): CanonicalGroupComponent[] {
  return (document.fieldGroups ?? []).flatMap((group) =>
    group.occurrences.flatMap(groupDescendantComponents)
  );
}

/** Recomputes confirmation from descendants; empty occurrences and groups stay unconfirmed. */
export function deriveGroupConfirmation(group: CanonicalFieldGroup): CanonicalFieldGroup {
  const occurrences = group.occurrences.map((occurrence) => {
    const children = occurrence.children.map((child) => child.kind === 'group' ? deriveGroupConfirmation(child) : child);
    const leaves = children
      .flatMap((child) => child.kind === 'component' ? [child] : child.occurrences.flatMap(groupDescendantComponents))
      .filter((leaf) => leaf.valuesCollection?.canMutate !== false);
    const verified = leaves.length > 0 && leaves.every((leaf) => leaf.verified);
    return children.every((child, index) => child === occurrence.children[index]) && verified === occurrence.verified
      ? occurrence
      : { ...occurrence, children, verified };
  });
  const reviewableOccurrences = occurrences.filter((occurrence) =>
    groupDescendantComponents(occurrence).some((leaf) => leaf.valuesCollection?.canMutate !== false)
  );
  const verified = reviewableOccurrences.length > 0 && reviewableOccurrences.every((occurrence) => occurrence.verified);
  return occurrences.every((occurrence, index) => occurrence === group.occurrences[index]) && verified === group.verified
    ? group
    : { ...group, occurrences, verified };
}

/** Verifies unchanged descendant leaves and derives confirmation in one post-order traversal. */
export function verifyUnchangedOccurrence(occurrence: CanonicalGroupOccurrence): CanonicalGroupOccurrence {
  const visitOccurrence = (current: CanonicalGroupOccurrence): CanonicalGroupOccurrence => {
    const children = current.children.map((child) => {
      if (child.kind === 'component') return child.valuesCollection?.canMutate !== false && child.mutation === 'unchanged' ? {
        ...child, verified: true,
        values: child.values.map((value, index) => index === 0 ? { ...value, verified: true } : value),
      } : child;
      return visitGroup(child);
    });
    const leaves = children
      .flatMap((child) => child.kind === 'component' ? [child] : child.occurrences.flatMap(groupDescendantComponents))
      .filter((leaf) => leaf.valuesCollection?.canMutate !== false);
    return { ...current, children, verified: leaves.length > 0 && leaves.every((leaf) => leaf.verified) };
  };
  const visitGroup = (group: CanonicalFieldGroup): CanonicalFieldGroup => {
    const occurrences = group.occurrences.map(visitOccurrence);
    const reviewableOccurrences = occurrences.filter((occurrence) =>
      groupDescendantComponents(occurrence).some((leaf) => leaf.valuesCollection?.canMutate !== false)
    );
    return {
      ...group,
      occurrences,
      verified: reviewableOccurrences.length > 0 && reviewableOccurrences.every((current) => current.verified),
    };
  };
  return visitOccurrence(occurrence);
}

/** Whether a value carries a genuine non-empty payload, including zero and false. */
function hasValuePayload(value: unknown): boolean {
  return value !== null && value !== undefined && value !== '';
}

/** Whether an occurrence or a nested occurrence has been explicitly reviewed. */
function occurrenceHasReview(occurrence: CanonicalGroupOccurrence): boolean {
  return Boolean(occurrence.reviewed) || occurrence.children.some((child) =>
    child.kind === 'group' && child.occurrences.some(occurrenceHasReview)
  );
}

/** Whether an occurrence contains content or explicit reviewer intent requiring confirmation before deletion. */
export function groupOccurrenceHasContent(occurrence: CanonicalGroupOccurrence): boolean {
  return occurrenceHasReview(occurrence) || groupDescendantComponents(occurrence).some((leaf) =>
    hasValuePayload(leaf.value) ||
    hasValuePayload(leaf.displayValue) ||
    leaf.values.some((value) => hasValuePayload(value.value) || hasValuePayload(value.displayValue)) ||
    Boolean(leaf.attribution?.length || leaf.bboxes.length) ||
    leaf.verified ||
    leaf.mutation !== 'unchanged'
  );
}

/** Whether deleting an occurrence needs reviewer confirmation. */
export function groupOccurrenceNeedsDeleteConfirmation(occurrence: CanonicalGroupOccurrence): boolean {
  return groupOccurrenceHasContent(occurrence);
}

function schemaChildren(schema: CanonicalGroupSchemaNode[], root: string, groupId: string): Array<CanonicalGroupComponent | CanonicalFieldGroup> {
  return schema.map((node, index) => {
    const id = `${root}/${index}`;
    if (node.kind === 'component') return {
      kind: 'component', id, fieldId: node.fieldId, schemaSlotId: node.slotId, name: node.name, type: node.type,
      isMissing: true, values: [], value: null, displayValue: null, confidence: -1,
      verified: false, bboxes: [], notes: '', provenance: null, origin: 'added', mutation: 'unchanged',
      prototypeSourceId: node.prototypeSourceId, sourceFieldType: node.sourceFieldType,
    };
    const occurrences: CanonicalGroupOccurrence[] = node.repeatable ? [] : (() => {
      const occurrenceId = `${id}/occurrence`;
      return [{ kind: 'occurrence', id: occurrenceId, groupId: id,
        origin: 'added', provenance: null, verified: false, children: schemaChildren(node.children ?? [], occurrenceId, id) }];
    })();
    return {
      kind: 'group', id, fieldId: node.fieldId, schemaSlotId: node.slotId, name: node.name, type: 'fieldGroup',
      repeatable: Boolean(node.repeatable), deletedOccurrenceIds: [], schema: node.children ?? [],
      provenance: null, origin: 'added', verified: false, prototypeSourceId: node.prototypeSourceId,
      occurrencePrototypeSourceId: node.occurrencePrototypeSourceId, occurrences,
    };
  });
}

/** Instantiates one missing, unverified occurrence from a group's recursive schema. */
export function instantiateGroupOccurrence(group: CanonicalFieldGroup, idFactory: () => string = createGroupOccurrenceId): CanonicalGroupOccurrence {
  const root = `new:${idFactory()}`;
  return { kind: 'occurrence', id: root, groupId: group.id, origin: 'added', provenance: null, verified: false,
    children: schemaChildren(group.schema, root, group.id) };
}

/** Returns flattened group leaves for queue construction, optionally ordered spatially. */
/** Whether a component belongs in the focused list for the supplied review mode. */
export function isGroupComponentVisible(component: CanonicalGroupComponent, filter: GroupComponentFilter = {}): boolean {
  if (!filter.lowConfidenceOnly) return true;
  const thresholds = filter.thresholds ?? DEFAULT_GROUP_THRESHOLDS;
  const isHighConfidence = component.confidence >= thresholds.high;
  return !component.verified && (component.isMissing || !isHighConfidence);
}

/** Whether a visible component remains eligible for keyboard review navigation. */
export function isGroupComponentReviewTarget(component: CanonicalGroupComponent, filter: GroupComponentFilter = {}): boolean {
  return component.valuesCollection?.canMutate !== false && isGroupComponentVisible(component, filter) && !component.verified;
}

/** Returns an occurrence's reviewer-visible descendant leaves in source/schema order. */
export function visibleGroupDescendantComponents(
  occurrence: CanonicalGroupOccurrence,
  filter: GroupComponentFilter = {}
): CanonicalGroupComponent[] {
  return groupDescendantComponents(occurrence).filter((component) => isGroupComponentVisible(component, filter));
}

/** Whether an occurrence has a reviewer-visible descendant leaf. */
export function isGroupOccurrenceVisible(
  occurrence: CanonicalGroupOccurrence,
  filter: GroupComponentFilter = {}
): boolean {
  if (!filter.lowConfidenceOnly) return true;
  return visibleGroupDescendantComponents(occurrence, filter).length > 0;
}

/** Returns a group's reviewer-visible occurrences in source order. */
export function visibleGroupOccurrences(
  group: CanonicalFieldGroup,
  filter: GroupComponentFilter = {}
): CanonicalGroupOccurrence[] {
  return group.occurrences.filter((occurrence) => isGroupOccurrenceVisible(occurrence, filter));
}

/** Whether a group remains available in the current review filter. */
export function isFieldGroupVisible(
  group: CanonicalFieldGroup,
  filter: GroupComponentFilter = {}
): boolean {
  if (!filter.lowConfidenceOnly) return true;
  // Keep an empty repeatable group available so reviewers can add its first occurrence.
  if (group.repeatable && group.occurrences.length === 0) return true;
  return visibleGroupOccurrences(group, filter).length > 0;
}

/** Returns flattened eligible group leaves, optionally ordered spatially. */
export function groupReviewTargets(document: CanonicalDocument, filter: GroupComponentFilter = {}): GroupComponentReviewTarget[] {
  return eligibleGroupReviewTargets(document, allGroupReviewTargets(document, filter), filter);
}

/** Returns every group leaf in stable source or spatial order, regardless of eligibility. */
export function allGroupReviewTargets(document: CanonicalDocument, filter: Pick<GroupComponentFilter, 'spatialOrder'> = {}): GroupComponentReviewTarget[] {
  // Derive this array from document data so callers retain their Array realm.
  const targets: GroupComponentReviewTarget[] = (document.fieldGroups ?? []).flatMap(() => [] as GroupComponentReviewTarget[]);
  for (const group of document.fieldGroups ?? []) for (const occurrence of group.occurrences) {
    for (const leaf of groupDescendantComponents(occurrence)) {
      const route = findGroupComponentRoute(document, leaf.id);
      if (route) targets.push({ kind: 'group-component', componentId: leaf.id, route, order: targets.length });
    }
  }
  if (!filter.spatialOrder) return targets;
  const positioned = targets.filter((target) => findGroupComponent(document, target.componentId)?.bboxes[0]);
  const fallback = targets.filter((target) => !findGroupComponent(document, target.componentId)?.bboxes[0]);
  positioned.sort((a, b) => {
    const first = findGroupComponent(document, a.componentId)!.bboxes[0];
    const second = findGroupComponent(document, b.componentId)!.bboxes[0];
    return first.page - second.page || first.y - second.y || first.x - second.x || a.order - b.order;
  });
  return positioned.concat(fallback).map((target, order) => ({ ...target, order }));
}

/** Filters a stable group catalog without changing its source-derived order. */
export function eligibleGroupReviewTargets(
  document: CanonicalDocument,
  targets: GroupComponentReviewTarget[],
  filter: GroupComponentFilter = {}
): GroupComponentReviewTarget[] {
  return targets.filter((target) => {
    const component = findGroupComponent(document, target.componentId);
    return component !== null && canMutateGroupComponent(document, target.componentId) && isGroupComponentReviewTarget(component, filter);
  });
}
