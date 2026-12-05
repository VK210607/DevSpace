import {
  applyResolvedSnapshotToDoc,
  computeThreeWayDiff,
  createEmptyDocJsonSnapshot,
  extractDocJsonSnapshot,
  mergeElementVersions,
  resolveSnapshot,
  snapshotToArrays,
  threeWayMergeText,
  type AutoMergedItem,
  type ConflictDiffResult,
  type ConflictResolutionChoice,
  type DocJsonSnapshot,
  type ElementConflict,
} from '../collaboration/conflicts';

export * from '../collaboration/conflicts';

export type ResolutionMethod = 'choose-one' | 'merge-both' | 'pick-elements';

export interface ResolutionChoices {
  /** Required for method === 'choose-one' */
  side?: 'mine' | 'theirs';
  /** Required for method === 'pick-elements' */
  elementChoices?: Record<string, 'mine' | 'theirs'>;
}

export interface Diff3Result extends ConflictDiffResult {
  autoMerged: AutoMergedItem[];
  conflicts: ElementConflict[];
}

/**
 * Compares three plain-JSON snapshots (BASE, MINE, THEIRS) per element id.
 * Non-conflicting changes are returned in `autoMerged`; conflicting changes
 * (same element edited on both sides, or edit vs delete) are returned in `conflicts`.
 */
export function diff3(
  base: DocJsonSnapshot,
  mine: DocJsonSnapshot,
  theirs: DocJsonSnapshot,
  teammateName = 'Teammate',
): Diff3Result {
  return computeThreeWayDiff(base, mine, theirs, teammateName);
}

/**
 * Builds the final resolved `DocJsonSnapshot` from the chosen resolution method
 * and per-method choices:
 * - 'choose-one': applies all non-conflicting autoMerged + chosen side ('mine' | 'theirs')
 * - 'merge-both': combines non-overlapping properties, 3-way merges text, falls back to theirs on overlap
 * - 'pick-elements': applies per-conflict 'mine' | 'theirs' selection
 */
export function applyResolution(
  diff: ConflictDiffResult,
  method: ResolutionMethod,
  choices: ResolutionChoices = {},
): DocJsonSnapshot {
  const perConflict: Record<string, ConflictResolutionChoice> = {};

  if (method === 'choose-one') {
    const side = choices.side ?? 'theirs';
    for (const conflict of diff.conflicts) {
      perConflict[conflict.key] = side;
    }
    return resolveSnapshot(diff, perConflict);
  }

  if (method === 'merge-both') {
    for (const conflict of diff.conflicts) {
      perConflict[conflict.key] = 'merge';
    }
    return resolveSnapshot(diff, perConflict);
  }

  // method === 'pick-elements'
  const elementChoices = choices.elementChoices ?? {};
  for (const conflict of diff.conflicts) {
    perConflict[conflict.key] = elementChoices[conflict.key] ?? 'theirs';
  }
  return resolveSnapshot(diff, perConflict);
}

export {
  applyResolvedSnapshotToDoc,
  createEmptyDocJsonSnapshot,
  extractDocJsonSnapshot,
  mergeElementVersions,
  snapshotToArrays,
  threeWayMergeText,
};
