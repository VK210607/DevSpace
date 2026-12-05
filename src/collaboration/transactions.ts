/**
 * Consistent transaction origin constants for Yjs mutations.
 * Task 6 (Y.UndoManager) tracks `LOCAL_USER_ORIGIN` so personal undo
 * only reverts the local user's own operations and ignores remote updates.
 */
export const LOCAL_USER_ORIGIN = 'devstudio:local-user';
export const SYSTEM_INIT_ORIGIN = 'devstudio:system-init';
export const CONFLICT_RESOLUTION_ORIGIN = 'conflict-resolution';

export function isLocalUserTransaction(origin: unknown): boolean {
  return origin === LOCAL_USER_ORIGIN;
}

export function isConflictResolutionTransaction(origin: unknown): boolean {
  return origin === CONFLICT_RESOLUTION_ORIGIN;
}
