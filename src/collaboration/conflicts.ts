import * as Y from 'yjs';
import type {
  CanvasConnector as SharedCanvasConnector,
  CanvasObject,
} from '../../shared/types/canvas';
import type {
  CanvasConnector as BoardConnector,
  CanvasNode,
  StudioMode,
} from '../types/canvas';
import type {
  DesignElement,
  PresentationSlide,
  SlideElement,
} from '../types/studio';
import { getConnectors } from './connectorOperations';
import { getSharedCollections } from './document';
import { getObjects } from './objectOperations';
import { CONFLICT_RESOLUTION_ORIGIN } from './transactions';

export type ConflictScope =
  | 'canvas-node'
  | 'canvas-connector'
  | 'design-element'
  | 'slide'
  | 'slide-element'
  | 'object';

export type ConflictKind =
  | 'edit-vs-edit'
  | 'edit-vs-delete'
  | 'delete-vs-edit'
  | 'add-vs-add';

export type ChangeAction = 'added' | 'edited' | 'moved' | 'deleted';

export type ConflictResolutionChoice = 'mine' | 'theirs' | 'merge';

export type PlainRecord = Record<string, unknown>;

export interface CanvasBoardJson {
  nodes: Record<string, CanvasNode>;
  nodeOrder: string[];
  connectors: Record<string, BoardConnector>;
  connectorOrder: string[];
}

export interface DocJsonSnapshot {
  objects: Record<string, CanvasObject>;
  connectors: Record<string, SharedCanvasConnector>;
  studioDesignElements: Record<string, DesignElement>;
  studioDesignOrder: string[];
  studioSlides: Record<string, Omit<PresentationSlide, 'elements'>>;
  studioSlideOrder: string[];
  studioSlideElements: Record<string, SlideElement & { __slideId: string }>;
  studioSlideElementOrder: Record<string, string[]>;
  canvasBoards: Record<StudioMode, CanvasBoardJson>;
}

export interface ElementChange {
  id: string;
  scope: ConflictScope;
  studio?: StudioMode;
  slideId?: string;
  action: ChangeAction;
  label: string;
  changedProps: string[];
  before: PlainRecord | null;
  after: PlainRecord | null;
}

export interface ElementConflict {
  key: string;
  id: string;
  scope: ConflictScope;
  studio?: StudioMode;
  slideId?: string;
  label: string;
  kind: ConflictKind;
  teammateName: string;
  base: PlainRecord | null;
  mine: PlainRecord | null;
  theirs: PlainRecord | null;
  changedPropsMine: string[];
  changedPropsTheirs: string[];
  overlappingProps: string[];
  mergedPreview: PlainRecord | null;
}

export interface AutoMergedItem {
  key: string;
  id: string;
  scope: ConflictScope;
  studio?: StudioMode;
  slideId?: string;
  source: 'mine' | 'theirs' | 'both';
  action: ChangeAction;
  value: PlainRecord | null;
}

export interface ConflictDiffResult {
  base: DocJsonSnapshot;
  mine: DocJsonSnapshot;
  theirs: DocJsonSnapshot;
  mineChanges: ElementChange[];
  theirChanges: ElementChange[];
  autoMerged: AutoMergedItem[];
  conflicts: ElementConflict[];
}

const TEXT_PROPS = new Set(['text', 'title', 'body', 'subtext', 'notes', 'label']);
const IGNORED_DIFF_PROPS = new Set(['updatedAt', 'lamport', 'updatedBy', '__slideId']);

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function stableEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== typeof b) return false;
  if (typeof a !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    return a.every((item, idx) => stableEqual(item, b[idx]));
  }
  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const keysA = Object.keys(objA).filter((k) => !IGNORED_DIFF_PROPS.has(k));
  const keysB = Object.keys(objB).filter((k) => !IGNORED_DIFF_PROPS.has(k));
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k) => stableEqual(objA[k], objB[k]));
}

function diffChangedProps(
  base: PlainRecord | null,
  next: PlainRecord | null,
): string[] {
  if (!base && !next) return [];
  if (!base) return Object.keys(next ?? {}).filter((k) => !IGNORED_DIFF_PROPS.has(k));
  if (!next) return Object.keys(base).filter((k) => !IGNORED_DIFF_PROPS.has(k));

  const keys = new Set([...Object.keys(base), ...Object.keys(next)]);
  const changed: string[] = [];
  keys.forEach((k) => {
    if (IGNORED_DIFF_PROPS.has(k)) return;
    if (!stableEqual(base[k], next[k])) {
      changed.push(k);
    }
  });
  return changed;
}

function classifyAction(
  before: PlainRecord | null,
  after: PlainRecord | null,
  changedProps: string[],
): ChangeAction {
  if (!before && after) return 'added';
  if (before && !after) return 'deleted';
  if (
    changedProps.length > 0 &&
    changedProps.every((p) => p === 'x' || p === 'y' || p === 'x2' || p === 'y2')
  ) {
    return 'moved';
  }
  return 'edited';
}

function getElementLabel(record: PlainRecord | null, fallbackId: string): string {
  if (!record) return fallbackId;
  const candidate =
    record.title ?? record.name ?? record.text ?? record.label ?? record.kind ?? record.type;
  if (typeof candidate === 'string' && candidate.trim()) {
    return candidate.trim().slice(0, 48);
  }
  return fallbackId;
}

/**
 * 3-way text merge:
 * - If only one side changed relative to base, returns that side.
 * - If both sides changed to the same string, returns it.
 * - Otherwise preserves common prefix/suffix around base and merges non-overlapping
 *   edits; if edits overlap, combines both or falls back cleanly with hadConflict=true.
 */
export function threeWayMergeText(
  base: string,
  mine: string,
  theirs: string,
): { merged: string; hadConflict: boolean } {
  if (mine === theirs) return { merged: mine, hadConflict: false };
  if (mine === base) return { merged: theirs, hadConflict: false };
  if (theirs === base) return { merged: mine, hadConflict: false };

  // Compute common prefix & suffix of mine vs base and theirs vs base
  const findEditSpan = (src: string, dst: string) => {
    let prefix = 0;
    const minLen = Math.min(src.length, dst.length);
    while (prefix < minLen && src[prefix] === dst[prefix]) {
      prefix += 1;
    }
    let suffix = 0;
    while (
      suffix < minLen - prefix &&
      src[src.length - 1 - suffix] === dst[dst.length - 1 - suffix]
    ) {
      suffix += 1;
    }
    return {
      start: prefix,
      end: src.length - suffix,
      inserted: dst.slice(prefix, dst.length - suffix),
    };
  };

  const spanM = findEditSpan(base, mine);
  const spanT = findEditSpan(base, theirs);

  // Non-overlapping spans in base
  if (spanM.end <= spanT.start) {
    const merged =
      base.slice(0, spanM.start) +
      spanM.inserted +
      base.slice(spanM.end, spanT.start) +
      spanT.inserted +
      base.slice(spanT.end);
    return { merged, hadConflict: false };
  }
  if (spanT.end <= spanM.start) {
    const merged =
      base.slice(0, spanT.start) +
      spanT.inserted +
      base.slice(spanT.end, spanM.start) +
      spanM.inserted +
      base.slice(spanM.end);
    return { merged, hadConflict: false };
  }

  // Overlapping edits on the same text span: fall back to theirs as primary
  return { merged: theirs, hadConflict: true };
}

/**
 * Combines non-overlapping property changes from both sides.
 * For text properties changed on both sides, uses 3-way merge.
 * For overlapping non-text properties (or overlapping text conflicts), falls back to theirs
 * and records those property names in `overlappingProps`.
 */
export function mergeElementVersions(
  base: PlainRecord | null,
  mine: PlainRecord | null,
  theirs: PlainRecord | null,
): { merged: PlainRecord | null; overlappingProps: string[] } {
  if (!mine && !theirs) return { merged: null, overlappingProps: [] };
  if (!mine) return { merged: cloneJson(theirs), overlappingProps: [] };
  if (!theirs) return { merged: cloneJson(mine), overlappingProps: [] };

  const result: PlainRecord = cloneJson(base ?? theirs);
  const overlappingProps: string[] = [];
  const allKeys = new Set([
    ...Object.keys(base ?? {}),
    ...Object.keys(mine),
    ...Object.keys(theirs),
  ]);

  allKeys.forEach((key) => {
    if (IGNORED_DIFF_PROPS.has(key)) {
      if (theirs[key] !== undefined) result[key] = cloneJson(theirs[key]);
      return;
    }

    const baseVal = base ? base[key] : undefined;
    const mineVal = mine[key];
    const theirVal = theirs[key];

    const mineChanged = !stableEqual(baseVal, mineVal);
    const theirChanged = !stableEqual(baseVal, theirVal);

    if (mineChanged && !theirChanged) {
      if (mineVal === undefined) {
        delete result[key];
      } else {
        result[key] = cloneJson(mineVal);
      }
    } else if (!mineChanged && theirChanged) {
      if (theirVal === undefined) {
        delete result[key];
      } else {
        result[key] = cloneJson(theirVal);
      }
    } else if (mineChanged && theirChanged) {
      if (stableEqual(mineVal, theirVal)) {
        if (mineVal !== undefined) result[key] = cloneJson(mineVal);
      } else if (
        TEXT_PROPS.has(key) &&
        typeof mineVal === 'string' &&
        typeof theirVal === 'string'
      ) {
        const baseStr = typeof baseVal === 'string' ? baseVal : '';
        const textMerge = threeWayMergeText(baseStr, mineVal, theirVal);
        result[key] = textMerge.merged;
        if (textMerge.hadConflict) {
          overlappingProps.push(key);
        }
      } else {
        // Overlapping non-text property: fall back to theirs and mark
        if (theirVal === undefined) {
          delete result[key];
        } else {
          result[key] = cloneJson(theirVal);
        }
        overlappingProps.push(key);
      }
    } else if (theirVal !== undefined) {
      result[key] = cloneJson(theirVal);
    }
  });

  return { merged: result, overlappingProps };
}

export function createEmptyDocJsonSnapshot(): DocJsonSnapshot {
  return {
    objects: {},
    connectors: {},
    studioDesignElements: {},
    studioDesignOrder: [],
    studioSlides: {},
    studioSlideOrder: [],
    studioSlideElements: {},
    studioSlideElementOrder: {},
    canvasBoards: {
      brainstorming: {
        nodes: {},
        nodeOrder: [],
        connectors: {},
        connectorOrder: [],
      },
      architecture: {
        nodes: {},
        nodeOrder: [],
        connectors: {},
        connectorOrder: [],
      },
    },
  };
}

/**
 * Extracts a deterministic plain-JSON snapshot of all shared collections in a Y.Doc.
 */
export function extractDocJsonSnapshot(doc: Y.Doc): DocJsonSnapshot {
  const snapshot = createEmptyDocJsonSnapshot();
  const { boards } = getSharedCollections(doc);

  for (const obj of getObjects(doc)) {
    snapshot.objects[obj.id] = obj;
  }
  for (const conn of getConnectors(doc)) {
    snapshot.connectors[conn.id] = conn;
  }

  const studioMap = boards.get('__studio_state__');
  if (studioMap) {
    const rawEls = studioMap.get('designElements');
    if (typeof rawEls === 'string') {
      try {
        const parsed = JSON.parse(rawEls) as DesignElement[];
        for (const el of parsed) {
          snapshot.studioDesignElements[el.id] = el;
          snapshot.studioDesignOrder.push(el.id);
        }
      } catch {
        // ignore malformed JSON
      }
    }

    const rawSlides = studioMap.get('slides');
    if (typeof rawSlides === 'string') {
      try {
        const parsed = JSON.parse(rawSlides) as PresentationSlide[];
        for (const slide of parsed) {
          const { elements, ...rest } = slide;
          snapshot.studioSlides[slide.id] = rest;
          snapshot.studioSlideOrder.push(slide.id);
          snapshot.studioSlideElementOrder[slide.id] = [];
          for (const el of elements ?? []) {
            const key = `${slide.id}::${el.id}`;
            snapshot.studioSlideElements[key] = { ...el, __slideId: slide.id };
            snapshot.studioSlideElementOrder[slide.id].push(el.id);
          }
        }
      } catch {
        // ignore malformed JSON
      }
    }
  }

  for (const studio of ['brainstorming', 'architecture'] as const) {
    const boardMap = boards.get(`__canvas_board_${studio}__`);
    if (!boardMap) continue;

    const rawNodes = boardMap.get('nodes');
    if (typeof rawNodes === 'string') {
      try {
        const parsed = JSON.parse(rawNodes) as CanvasNode[];
        for (const n of parsed) {
          snapshot.canvasBoards[studio].nodes[n.id] = n;
          snapshot.canvasBoards[studio].nodeOrder.push(n.id);
        }
      } catch {
        // ignore malformed JSON
      }
    }

    const rawConnectors = boardMap.get('connectors');
    if (typeof rawConnectors === 'string') {
      try {
        const parsed = JSON.parse(rawConnectors) as BoardConnector[];
        for (const c of parsed) {
          snapshot.canvasBoards[studio].connectors[c.id] = c;
          snapshot.canvasBoards[studio].connectorOrder.push(c.id);
        }
      } catch {
        // ignore malformed JSON
      }
    }
  }

  return snapshot;
}

function diffRecordMap(params: {
  scope: ConflictScope;
  studio?: StudioMode;
  baseMap: Record<string, PlainRecord>;
  mineMap: Record<string, PlainRecord>;
  theirsMap: Record<string, PlainRecord>;
  teammateName: string;
  mineChanges: ElementChange[];
  theirChanges: ElementChange[];
  autoMerged: AutoMergedItem[];
  conflicts: ElementConflict[];
  skipIds?: Set<string>;
}): void {
  const {
    scope,
    studio,
    baseMap,
    mineMap,
    theirsMap,
    teammateName,
    mineChanges,
    theirChanges,
    autoMerged,
    conflicts,
    skipIds,
  } = params;

  const allIds = new Set([
    ...Object.keys(baseMap),
    ...Object.keys(mineMap),
    ...Object.keys(theirsMap),
  ]);

  allIds.forEach((rawId) => {
    const base = baseMap[rawId] ?? null;
    const mine = mineMap[rawId] ?? null;
    const theirs = theirsMap[rawId] ?? null;

    const slideId =
      scope === 'slide-element'
        ? ((mine?.__slideId ?? theirs?.__slideId ?? base?.__slideId) as string | undefined)
        : undefined;
    const displayId =
      scope === 'slide-element' && rawId.includes('::')
        ? rawId.split('::')[1]
        : rawId;
    const key = studio ? `${scope}:${studio}:${rawId}` : `${scope}:${rawId}`;

    const mineProps = diffChangedProps(base, mine);
    const theirProps = diffChangedProps(base, theirs);
    const mineChanged = mineProps.length > 0 || (Boolean(base) !== Boolean(mine));
    const theirChanged = theirProps.length > 0 || (Boolean(base) !== Boolean(theirs));

    const label = getElementLabel(mine ?? theirs ?? base, displayId);

    if (mineChanged) {
      mineChanges.push({
        id: displayId,
        scope,
        studio,
        slideId,
        action: classifyAction(base, mine, mineProps),
        label,
        changedProps: mineProps,
        before: base,
        after: mine,
      });
    }

    if (theirChanged) {
      theirChanges.push({
        id: displayId,
        scope,
        studio,
        slideId,
        action: classifyAction(base, theirs, theirProps),
        label,
        changedProps: theirProps,
        before: base,
        after: theirs,
      });
    }

    if (skipIds?.has(rawId)) {
      return;
    }

    if (!mineChanged && !theirChanged) {
      return;
    }

    if (mineChanged && !theirChanged) {
      autoMerged.push({
        key,
        id: rawId,
        scope,
        studio,
        slideId,
        source: 'mine',
        action: classifyAction(base, mine, mineProps),
        value: mine,
      });
      return;
    }

    if (!mineChanged && theirChanged) {
      autoMerged.push({
        key,
        id: rawId,
        scope,
        studio,
        slideId,
        source: 'theirs',
        action: classifyAction(base, theirs, theirProps),
        value: theirs,
      });
      return;
    }

    // Both sides changed
    if (stableEqual(mine, theirs)) {
      autoMerged.push({
        key,
        id: rawId,
        scope,
        studio,
        slideId,
        source: 'both',
        action: classifyAction(base, mine, mineProps),
        value: mine,
      });
      return;
    }

    let kind: ConflictKind;
    if (!base && mine && theirs) {
      kind = 'add-vs-add';
    } else if (mine && !theirs) {
      kind = 'edit-vs-delete';
    } else if (!mine && theirs) {
      kind = 'delete-vs-edit';
    } else {
      kind = 'edit-vs-edit';
    }

    const { merged, overlappingProps } = mergeElementVersions(base, mine, theirs);
    const inferredTeammate =
      (typeof theirs?.updatedBy === 'string' && theirs.updatedBy) ||
      (typeof theirs?.createdBy === 'string' && theirs.createdBy) ||
      (typeof theirs?.authorId === 'string' && theirs.authorId) ||
      teammateName;

    conflicts.push({
      key,
      id: rawId,
      scope,
      studio,
      slideId,
      label,
      kind,
      teammateName: inferredTeammate,
      base,
      mine,
      theirs,
      changedPropsMine: mineProps,
      changedPropsTheirs: theirProps,
      overlappingProps,
      mergedPreview: merged,
    });
  });
}

/**
 * Computes a 3-way diff between `base` (saved when going offline), `mine` (local offline state),
 * and `theirs` (remote server state on reconnect).
 */
export function computeThreeWayDiff(
  base: DocJsonSnapshot,
  mine: DocJsonSnapshot,
  theirs: DocJsonSnapshot,
  teammateName = 'Teammate',
): ConflictDiffResult {
  const mineChanges: ElementChange[] = [];
  const theirChanges: ElementChange[] = [];
  const autoMerged: AutoMergedItem[] = [];
  const conflicts: ElementConflict[] = [];

  for (const studio of ['brainstorming', 'architecture'] as const) {
    diffRecordMap({
      scope: 'canvas-node',
      studio,
      baseMap: base.canvasBoards[studio].nodes as unknown as Record<string, PlainRecord>,
      mineMap: mine.canvasBoards[studio].nodes as unknown as Record<string, PlainRecord>,
      theirsMap: theirs.canvasBoards[studio].nodes as unknown as Record<string, PlainRecord>,
      teammateName,
      mineChanges,
      theirChanges,
      autoMerged,
      conflicts,
    });

    diffRecordMap({
      scope: 'canvas-connector',
      studio,
      baseMap: base.canvasBoards[studio].connectors as unknown as Record<string, PlainRecord>,
      mineMap: mine.canvasBoards[studio].connectors as unknown as Record<string, PlainRecord>,
      theirsMap: theirs.canvasBoards[studio].connectors as unknown as Record<string, PlainRecord>,
      teammateName,
      mineChanges,
      theirChanges,
      autoMerged,
      conflicts,
    });
  }

  diffRecordMap({
    scope: 'design-element',
    baseMap: base.studioDesignElements as unknown as Record<string, PlainRecord>,
    mineMap: mine.studioDesignElements as unknown as Record<string, PlainRecord>,
    theirsMap: theirs.studioDesignElements as unknown as Record<string, PlainRecord>,
    teammateName,
    mineChanges,
    theirChanges,
    autoMerged,
    conflicts,
  });

  diffRecordMap({
    scope: 'slide',
    baseMap: base.studioSlides as unknown as Record<string, PlainRecord>,
    mineMap: mine.studioSlides as unknown as Record<string, PlainRecord>,
    theirsMap: theirs.studioSlides as unknown as Record<string, PlainRecord>,
    teammateName,
    mineChanges,
    theirChanges,
    autoMerged,
    conflicts,
  });

  diffRecordMap({
    scope: 'slide-element',
    baseMap: base.studioSlideElements as unknown as Record<string, PlainRecord>,
    mineMap: mine.studioSlideElements as unknown as Record<string, PlainRecord>,
    theirsMap: theirs.studioSlideElements as unknown as Record<string, PlainRecord>,
    teammateName,
    mineChanges,
    theirChanges,
    autoMerged,
    conflicts,
  });

  // Avoid duplicate conflict cards for canvas nodes mirrored in `collections.objects`
  const canvasNodeIds = new Set<string>([
    ...Object.keys(base.canvasBoards.brainstorming.nodes),
    ...Object.keys(mine.canvasBoards.brainstorming.nodes),
    ...Object.keys(theirs.canvasBoards.brainstorming.nodes),
    ...Object.keys(base.canvasBoards.architecture.nodes),
    ...Object.keys(mine.canvasBoards.architecture.nodes),
    ...Object.keys(theirs.canvasBoards.architecture.nodes),
  ]);

  diffRecordMap({
    scope: 'object',
    baseMap: base.objects as unknown as Record<string, PlainRecord>,
    mineMap: mine.objects as unknown as Record<string, PlainRecord>,
    theirsMap: theirs.objects as unknown as Record<string, PlainRecord>,
    teammateName,
    mineChanges,
    theirChanges,
    autoMerged,
    conflicts,
    skipIds: canvasNodeIds,
  });

  return {
    base,
    mine,
    theirs,
    mineChanges,
    theirChanges,
    autoMerged,
    conflicts,
  };
}

function mergeOrders(baseOrder: string[], mineOrder: string[], theirsOrder: string[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const push = (id: string) => {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  };
  theirsOrder.forEach(push);
  mineOrder.forEach(push);
  baseOrder.forEach(push);
  return result;
}

/**
 * Produces the final resolved `DocJsonSnapshot` by combining all non-conflicting
 * auto-merged changes with the user's explicit choice for every conflict.
 */
export function resolveSnapshot(
  diff: ConflictDiffResult,
  choices: Record<string, ConflictResolutionChoice>,
): DocJsonSnapshot {
  const resolved: DocJsonSnapshot = cloneJson(diff.theirs);

  // Merge orders so newly added local items are preserved
  resolved.studioDesignOrder = mergeOrders(
    diff.base.studioDesignOrder,
    diff.mine.studioDesignOrder,
    diff.theirs.studioDesignOrder,
  );
  resolved.studioSlideOrder = mergeOrders(
    diff.base.studioSlideOrder,
    diff.mine.studioSlideOrder,
    diff.theirs.studioSlideOrder,
  );
  for (const slideId of resolved.studioSlideOrder) {
    resolved.studioSlideElementOrder[slideId] = mergeOrders(
      diff.base.studioSlideElementOrder[slideId] ?? [],
      diff.mine.studioSlideElementOrder[slideId] ?? [],
      diff.theirs.studioSlideElementOrder[slideId] ?? [],
    );
  }
  for (const studio of ['brainstorming', 'architecture'] as const) {
    resolved.canvasBoards[studio].nodeOrder = mergeOrders(
      diff.base.canvasBoards[studio].nodeOrder,
      diff.mine.canvasBoards[studio].nodeOrder,
      diff.theirs.canvasBoards[studio].nodeOrder,
    );
    resolved.canvasBoards[studio].connectorOrder = mergeOrders(
      diff.base.canvasBoards[studio].connectorOrder,
      diff.mine.canvasBoards[studio].connectorOrder,
      diff.theirs.canvasBoards[studio].connectorOrder,
    );
  }

  const applyItem = (
    scope: ConflictScope,
    id: string,
    value: PlainRecord | null,
    studio?: StudioMode,
  ) => {
    if (scope === 'canvas-node' && studio) {
      if (value) {
        resolved.canvasBoards[studio].nodes[id] = cloneJson(value) as unknown as CanvasNode;
      } else {
        delete resolved.canvasBoards[studio].nodes[id];
      }
    } else if (scope === 'canvas-connector' && studio) {
      if (value) {
        resolved.canvasBoards[studio].connectors[id] = cloneJson(value) as unknown as BoardConnector;
      } else {
        delete resolved.canvasBoards[studio].connectors[id];
      }
    } else if (scope === 'design-element') {
      if (value) {
        resolved.studioDesignElements[id] = cloneJson(value) as unknown as DesignElement;
      } else {
        delete resolved.studioDesignElements[id];
      }
    } else if (scope === 'slide') {
      if (value) {
        resolved.studioSlides[id] = cloneJson(value) as unknown as Omit<PresentationSlide, 'elements'>;
      } else {
        delete resolved.studioSlides[id];
      }
    } else if (scope === 'slide-element') {
      if (value) {
        resolved.studioSlideElements[id] = cloneJson(value) as unknown as SlideElement & { __slideId: string };
      } else {
        delete resolved.studioSlideElements[id];
      }
    } else if (scope === 'object') {
      if (value) {
        resolved.objects[id] = cloneJson(value) as unknown as CanvasObject;
      } else {
        delete resolved.objects[id];
      }
    }
  };

  for (const item of diff.autoMerged) {
    applyItem(item.scope, item.id, item.value, item.studio);
  }

  for (const conflict of diff.conflicts) {
    const choice = choices[conflict.key] ?? 'theirs';
    let chosenValue: PlainRecord | null = null;
    if (choice === 'mine') {
      chosenValue = conflict.mine;
    } else if (choice === 'theirs') {
      chosenValue = conflict.theirs;
    } else {
      chosenValue = conflict.mergedPreview;
    }
    applyItem(conflict.scope, conflict.id, chosenValue, conflict.studio);
  }

  // Keep `objects` consistent with resolved `canvasBoards` for mirrored nodes
  for (const studio of ['brainstorming', 'architecture'] as const) {
    const board = resolved.canvasBoards[studio];
    for (const [id, node] of Object.entries(board.nodes)) {
      if (resolved.objects[id]) {
        resolved.objects[id] = {
          ...resolved.objects[id],
          x: node.x,
          y: node.y,
          width: node.width,
          height: node.height,
          text: node.title,
        };
      }
    }
  }

  return resolved;
}

/**
 * Reconstructs ordered arrays for UI rendering / preview from a `DocJsonSnapshot`.
 */
export function snapshotToArrays(snapshot: DocJsonSnapshot): {
  designElements: DesignElement[];
  slides: PresentationSlide[];
  boards: Record<StudioMode, { nodes: CanvasNode[]; connectors: BoardConnector[] }>;
} {
  const designElements = snapshot.studioDesignOrder
    .map((id) => snapshot.studioDesignElements[id])
    .filter((el): el is DesignElement => Boolean(el));

  const slides: PresentationSlide[] = snapshot.studioSlideOrder
    .map((slideId) => {
      const slideMeta = snapshot.studioSlides[slideId];
      if (!slideMeta) return null;
      const elOrder = snapshot.studioSlideElementOrder[slideId] ?? [];
      const elements: SlideElement[] = [];
      for (const elId of elOrder) {
        const raw = snapshot.studioSlideElements[`${slideId}::${elId}`];
        if (raw) {
          const { __slideId: _, ...el } = raw;
          elements.push(el);
        }
      }
      return { ...slideMeta, elements };
    })
    .filter((s): s is PresentationSlide => Boolean(s));

  const boards = {
    brainstorming: {
      nodes: snapshot.canvasBoards.brainstorming.nodeOrder
        .map((id) => snapshot.canvasBoards.brainstorming.nodes[id])
        .filter((n): n is CanvasNode => Boolean(n)),
      connectors: snapshot.canvasBoards.brainstorming.connectorOrder
        .map((id) => snapshot.canvasBoards.brainstorming.connectors[id])
        .filter((c): c is BoardConnector => Boolean(c)),
    },
    architecture: {
      nodes: snapshot.canvasBoards.architecture.nodeOrder
        .map((id) => snapshot.canvasBoards.architecture.nodes[id])
        .filter((n): n is CanvasNode => Boolean(n)),
      connectors: snapshot.canvasBoards.architecture.connectorOrder
        .map((id) => snapshot.canvasBoards.architecture.connectors[id])
        .filter((c): c is BoardConnector => Boolean(c)),
    },
  };

  return { designElements, slides, boards };
}

/**
 * Applies a resolved snapshot to the live `Y.Doc` in ONE transaction with the
 * given origin (default `CONFLICT_RESOLUTION_ORIGIN`).
 * If `remoteStateUpdate` is provided, it is applied first inside the same
 * transaction so local `Y.Map` clocks dominate remote clocks on reconnect.
 */
export function applyResolvedSnapshotToDoc(
  doc: Y.Doc,
  resolved: DocJsonSnapshot,
  remoteStateUpdate?: Uint8Array,
  origin: unknown = CONFLICT_RESOLUTION_ORIGIN,
): void {
  const { objects, connectors, boards } = getSharedCollections(doc);
  const arrays = snapshotToArrays(resolved);

  doc.transact(() => {
    if (remoteStateUpdate && remoteStateUpdate.byteLength > 0) {
      Y.applyUpdate(doc, remoteStateUpdate, origin);
    }

    // 1. Sync studio state (designElements + slides)
    if (
      arrays.designElements.length > 0 ||
      arrays.slides.length > 0 ||
      boards.has('__studio_state__')
    ) {
      let studioMap = boards.get('__studio_state__');
      if (!studioMap) {
        studioMap = new Y.Map<unknown>();
        boards.set('__studio_state__', studioMap);
      }
      studioMap.set('designElements', JSON.stringify(arrays.designElements));
      studioMap.set('slides', JSON.stringify(arrays.slides));
    }

    // 2. Sync canvas boards (brainstorming + architecture)
    for (const studio of ['brainstorming', 'architecture'] as const) {
      const boardKey = `__canvas_board_${studio}__`;
      const boardData = arrays.boards[studio];
      if (
        boardData.nodes.length > 0 ||
        boardData.connectors.length > 0 ||
        boards.has(boardKey)
      ) {
        let boardMap = boards.get(boardKey);
        if (!boardMap) {
          boardMap = new Y.Map<unknown>();
          boards.set(boardKey, boardMap);
        }
        boardMap.set('nodes', JSON.stringify(boardData.nodes));
        boardMap.set('connectors', JSON.stringify(boardData.connectors));
      }
    }

    // 3. Sync collections.objects
    const existingObjIds = Array.from(objects.keys());
    for (const id of existingObjIds) {
      if (!resolved.objects[id]) {
        objects.delete(id);
      }
    }
    for (const [id, obj] of Object.entries(resolved.objects)) {
      let objMap = objects.get(id);
      if (!objMap) {
        objMap = new Y.Map<unknown>();
        objects.set(id, objMap);
      }
      objMap.set('id', obj.id);
      objMap.set('boardId', obj.boardId);
      objMap.set('type', obj.type);
      objMap.set('baseX', obj.x);
      objMap.set('baseY', obj.y);
      objMap.set('x', obj.x);
      objMap.set('y', obj.y);
      if (!(objMap.get('moves') instanceof Y.Map)) {
        objMap.set('moves', new Y.Map());
      } else {
        (objMap.get('moves') as Y.Map<unknown>).clear();
      }
      objMap.set('width', obj.width);
      objMap.set('height', obj.height);
      objMap.set('fill', obj.fill);
      objMap.set('stroke', obj.stroke);
      objMap.set('rotation', obj.rotation);
      objMap.set('createdBy', obj.createdBy);
      const existingText = objMap.get('text');
      if (existingText instanceof Y.Text) {
        if (existingText.toString() !== obj.text) {
          existingText.delete(0, existingText.length);
          existingText.insert(0, obj.text);
        }
      } else {
        const yText = new Y.Text();
        if (obj.text) yText.insert(0, obj.text);
        objMap.set('text', yText);
      }
    }

    // 4. Sync collections.connectors
    const existingConnIds = Array.from(connectors.keys());
    for (const id of existingConnIds) {
      if (!resolved.connectors[id]) {
        connectors.delete(id);
      }
    }
    for (const [id, conn] of Object.entries(resolved.connectors)) {
      let connMap = connectors.get(id);
      if (!connMap) {
        connMap = new Y.Map<unknown>();
        connectors.set(id, connMap);
      }
      connMap.set('id', conn.id);
      connMap.set('boardId', conn.boardId);
      connMap.set('sourceId', conn.sourceId);
      connMap.set('targetId', conn.targetId);
      connMap.set('stroke', conn.stroke);
    }
  }, origin);
}
