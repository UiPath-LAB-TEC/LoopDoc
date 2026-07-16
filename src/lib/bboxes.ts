import type { NormalizedBBox } from '@/types/canonical';

const SAME_LINE_CENTER_SPREAD_RATIO = 0.8;

interface VisualLineGroup {
  boxes: NormalizedBBox[];
  centerY: number;
  averageHeight: number;
}

function bboxCenterY(bbox: NormalizedBBox): number {
  return bbox.y + bbox.h / 2;
}

function average(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function lineTolerance(averageHeight: number): number {
  return averageHeight * SAME_LINE_CENTER_SPREAD_RATIO;
}

function addToLineGroup(group: VisualLineGroup, bbox: NormalizedBBox): void {
  group.boxes.push(bbox);
  group.centerY = average(group.boxes.map(bboxCenterY));
  group.averageHeight = average(group.boxes.map((item) => item.h).filter((height) => height > 0));
}

function belongsToLineGroup(group: VisualLineGroup, bbox: NormalizedBBox): boolean {
  const nextAverageHeight = average(
    [...group.boxes.map((item) => item.h), bbox.h].filter((height) => height > 0)
  );
  const tolerance = lineTolerance(nextAverageHeight || group.averageHeight || bbox.h);
  return Math.abs(bboxCenterY(bbox) - group.centerY) <= tolerance;
}

function displayBboxesForSinglePage(bboxes: NormalizedBBox[]): NormalizedBBox[] {
  const sorted = [...bboxes].sort(
    (a, b) => bboxCenterY(a) - bboxCenterY(b) || a.x - b.x || a.y - b.y
  );
  const groups: VisualLineGroup[] = [];

  for (const bbox of sorted) {
    const group = groups.find((item) => belongsToLineGroup(item, bbox));
    if (group) {
      addToLineGroup(group, bbox);
    } else {
      groups.push({
        boxes: [bbox],
        centerY: bboxCenterY(bbox),
        averageHeight: bbox.h,
      });
    }
  }

  return groups
    .sort((a, b) => a.centerY - b.centerY)
    .map(visualLineBbox)
    .filter((bbox): bbox is NormalizedBBox => bbox !== null);
}

function visualLineBbox(group: VisualLineGroup): NormalizedBBox | null {
  const bbox = unionBboxes(group.boxes);
  if (!bbox) return null;

  const height = group.averageHeight || bbox.h;
  return {
    ...bbox,
    y: Math.max(0, group.centerY - height / 2),
    h: Math.min(1, group.centerY + height / 2) - Math.max(0, group.centerY - height / 2),
  };
}

export function bboxesOnPage(bboxes: NormalizedBBox[], page: number): NormalizedBBox[] {
  return bboxes.filter((bbox) => bbox.page === page);
}

export function unionBboxes(bboxes: NormalizedBBox[]): NormalizedBBox | null {
  if (bboxes.length === 0) return null;

  const left = Math.min(...bboxes.map((bbox) => bbox.x));
  const top = Math.min(...bboxes.map((bbox) => bbox.y));
  const right = Math.max(...bboxes.map((bbox) => bbox.x + bbox.w));
  const bottom = Math.max(...bboxes.map((bbox) => bbox.y + bbox.h));

  return {
    page: bboxes[0].page,
    x: left,
    y: top,
    w: right - left,
    h: bottom - top,
  };
}

export function bboxesShareVisualLine(bboxes: NormalizedBBox[]): boolean {
  if (bboxes.length < 2) return false;

  const page = bboxes[0].page;
  if (bboxes.some((bbox) => bbox.page !== page)) return false;

  const heights = bboxes.map((bbox) => bbox.h).filter((height) => height > 0);
  if (heights.length === 0) return false;

  const averageHeight = average(heights);
  const centers = bboxes.map(bboxCenterY);
  const centerSpread = Math.max(...centers) - Math.min(...centers);

  return centerSpread <= lineTolerance(averageHeight);
}

export function displayBboxes(bboxes: NormalizedBBox[]): NormalizedBBox[] {
  const boxesByPage = new Map<number, NormalizedBBox[]>();

  for (const bbox of bboxes) {
    const pageBoxes = boxesByPage.get(bbox.page);
    if (pageBoxes) {
      pageBoxes.push(bbox);
    } else {
      boxesByPage.set(bbox.page, [bbox]);
    }
  }

  return Array.from(boxesByPage.entries())
    .sort(([pageA], [pageB]) => pageA - pageB)
    .flatMap(([, pageBboxes]) => displayBboxesForSinglePage(pageBboxes));
}

export function displayBboxesForPage(bboxes: NormalizedBBox[], page: number): NormalizedBBox[] {
  return displayBboxesForSinglePage(bboxesOnPage(bboxes, page));
}

export function focusBboxForPage(bboxes: NormalizedBBox[], page: number): NormalizedBBox | null {
  return unionBboxes(displayBboxesForPage(bboxes, page));
}
