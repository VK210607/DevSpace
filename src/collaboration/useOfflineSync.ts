import { useCallback, useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';
import {
  applyResolution,
  createEmptyDocJsonSnapshot,
  diff3,
  extractDocJsonSnapshot,
  type ConflictDiffResult,
  type DocJsonSnapshot,
  type ResolutionChoices,
  type ResolutionMethod,
} from '../collab/conflicts';
import type { ToastMessage } from '../components/ui/Toast';
import {
  clearOfflineBaseSnapshot,
  listVersionSnapshots,
  loadOfflineBaseSnapshot,
  saveOfflineBaseSnapshot,
  saveVersionSnapshot,
  type VersionHistorySnapshot,
} from './offlineStorage';
import type { UseCollaborationReturn } from './useCollaboration';

function countSnapshotElements(snap: DocJsonSnapshot): number {
  return (
    Object.keys(snap.objects).length +
    Object.keys(snap.studioDesignElements).length +
    Object.keys(snap.studioSlideElements).length +
    Object.keys(snap.canvasBoards.brainstorming.nodes).length +
    Object.keys(snap.canvasBoards.brainstorming.connectors).length +
    Object.keys(snap.canvasBoards.architecture.nodes).length +
    Object.keys(snap.canvasBoards.architecture.connectors).length
  );
}

function formatDurationLabel(ms: number | null): string {
  if (!ms || ms < 60_000) return 'less than a minute';
  const mins = Math.round(ms / 60_000);
  return `${mins} min`;
}

export interface PendingConflictState {
  diff: ConflictDiffResult;
  remoteUpdate: Uint8Array;
  offlineDurationLabel: string;
}

export function useOfflineSync(params: {
  projectId: string;
  userId: string;
  browserOnline: boolean;
  simulatedOffline: boolean;
  setSimulatedOffline: (offline: boolean) => void;
  collab: UseCollaborationReturn;
}) {
  const {
    projectId,
    userId,
    browserOnline,
    simulatedOffline,
    setSimulatedOffline,
    collab,
  } = params;

  const isOnline = browserOnline && !simulatedOffline;

  const [pendingConflict, setPendingConflict] =
    useState<PendingConflictState | null>(null);
  const [isConflictModalOpen, setIsConflictModalOpen] = useState(false);
  const [isCheckingReconnect, setIsCheckingReconnect] = useState(false);
  const [pendingChangesCount, setPendingChangesCount] = useState(0);
  const [versionSnapshots, setVersionSnapshots] = useState<
    VersionHistorySnapshot[]
  >([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const baseSnapshotRef = useRef<DocJsonSnapshot | null>(null);
  const offlineStartedAtRef = useRef<number | null>(null);
  const prevBrowserOnlineRef = useRef(browserOnline);
  const collabRef = useRef(collab);
  const prevCollaboratorsRef = useRef<Map<string, string>>(new Map());
  const hasSeededPresenceRef = useRef(false);

  useEffect(() => {
    collabRef.current = collab;
  });

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: ToastMessage, autoDismissMs?: number) => {
      setToasts((prev) => {
        const filtered = prev.filter((t) => t.id !== toast.id);
        return [...filtered, toast];
      });
      if (autoDismissMs && autoDismissMs > 0) {
        window.setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== toast.id));
        }, autoDismissMs);
      }
    },
    [],
  );

  // Load version history snapshots
  useEffect(() => {
    let active = true;
    void listVersionSnapshots(projectId).then((items) => {
      if (active) setVersionSnapshots(items);
    });
    return () => {
      active = false;
    };
  }, [projectId]);

  // Track pending offline changes count while offline
  useEffect(() => {
    const doc = collab.document;
    if (isOnline || !doc) {
      if (isOnline && !pendingConflict) {
        setPendingChangesCount(0);
      }
      return;
    }

    const recompute = () => {
      const base = baseSnapshotRef.current;
      if (!base) return;
      const mine = extractDocJsonSnapshot(doc);
      const diff = diff3(base, mine, base);
      setPendingChangesCount(diff.mineChanges.length);
    };

    recompute();
    doc.on('update', recompute);
    return () => {
      doc.off('update', recompute);
    };
  }, [isOnline, collab.document, pendingConflict]);

  // Teammate presence notifications (join / go offline)
  useEffect(() => {
    const current = new Map<string, string>();
    for (const c of collab.collaborators) {
      if (
        c.userId &&
        c.userId !== userId &&
        !c.userId.endsWith('__sync_probe')
      ) {
        current.set(c.userId, c.username);
      }
    }

    if (!hasSeededPresenceRef.current) {
      if (collab.isSynced) {
        prevCollaboratorsRef.current = current;
        hasSeededPresenceRef.current = true;
      }
      return;
    }

    if (!isOnline) {
      prevCollaboratorsRef.current = current;
      return;
    }

    const prev = prevCollaboratorsRef.current;
    prev.forEach((name, id) => {
      if (!current.has(id)) {
        pushToast(
          {
            id: `presence-left-${id}-${Date.now()}`,
            title: `${name} went offline`,
            variant: 'info',
          },
          3500,
        );
      }
    });
    current.forEach((name, id) => {
      if (!prev.has(id)) {
        pushToast(
          {
            id: `presence-joined-${id}-${Date.now()}`,
            title: `${name} came back online`,
            variant: 'info',
          },
          3500,
        );
      }
    });

    prevCollaboratorsRef.current = current;
  }, [collab.collaborators, collab.isSynced, isOnline, userId, pushToast]);

  const goOffline = useCallback(async () => {
    const currentCollab = collabRef.current;
    const doc = currentCollab.document;
    offlineStartedAtRef.current = Date.now();
    if (doc) {
      const jsonState = extractDocJsonSnapshot(doc);
      baseSnapshotRef.current = jsonState;
      setPendingChangesCount(0);
      console.log(
        `[offline-sync] base count = ${countSnapshotElements(jsonState)}`,
      );
      await saveOfflineBaseSnapshot({
        userId,
        projectId,
        binaryUpdate: Y.encodeStateAsUpdate(doc),
        jsonState,
      });
    }
    currentCollab.disconnect();
    setSimulatedOffline(true);
    pushToast({
      id: 'offline-status',
      title:
        "You're offline. Your changes are saved on this device and will sync when you reconnect.",
      variant: 'warning',
    });
  }, [projectId, userId, setSimulatedOffline, pushToast]);

  const goOnline = useCallback(async () => {
    const currentCollab = collabRef.current;
    const doc = currentCollab.document;
    dismissToast('offline-status');

    if (!doc) {
      setSimulatedOffline(false);
      currentCollab.connect();
      return;
    }

    const baseRecord = await loadOfflineBaseSnapshot(userId, projectId);
    const baseJson = baseSnapshotRef.current ?? baseRecord?.jsonState ?? null;

    if (!baseJson) {
      console.log('[offline-sync] no base snapshot found; connecting directly');
      setSimulatedOffline(false);
      currentCollab.connect();
      pushToast(
        {
          id: 'reconnect-status',
          title: 'Synced. No conflicts.',
          variant: 'success',
        },
        4000,
      );
      return;
    }

    setIsCheckingReconnect(true);
    pushToast({
      id: 'reconnect-status',
      title: 'Back online. Checking for changes...',
      variant: 'info',
      loading: true,
    });

    try {
      const { fetchRemoteSnapshotStandalone } = await import(
        './collaborationService'
      );
      const { remoteUpdate, remoteJson, teammateNames } =
        await fetchRemoteSnapshotStandalone({
          projectId,
          userId,
          timeoutMs: 5000,
        });

      const localJson = extractDocJsonSnapshot(doc);
      const diff = diff3(
        baseJson,
        localJson,
        remoteJson,
        teammateNames[0] ?? 'Teammate',
      );

      console.log(
        `[offline-sync] base count = ${countSnapshotElements(baseJson)}, mine count = ${countSnapshotElements(localJson)}, theirs count = ${countSnapshotElements(remoteJson)}, conflicts count = ${diff.conflicts.length}`,
      );

      if (diff.conflicts.length === 0) {
        console.log('[offline-sync] no conflicts');
        const resolved = applyResolution(diff, 'choose-one', { side: 'theirs' });
        setSimulatedOffline(false);
        currentCollab.applyConflictResolution(resolved, remoteUpdate);
        baseSnapshotRef.current = null;
        offlineStartedAtRef.current = null;
        setPendingChangesCount(0);
        await clearOfflineBaseSnapshot(userId, projectId);
        pushToast(
          {
            id: 'reconnect-status',
            title: 'Synced. No conflicts.',
            variant: 'success',
          },
          4000,
        );
      } else {
        console.log('[offline-sync] opening modal');
        const durationLabel = formatDurationLabel(
          offlineStartedAtRef.current
            ? Date.now() - offlineStartedAtRef.current
            : null,
        );
        setPendingConflict({
          diff,
          remoteUpdate,
          offlineDurationLabel: durationLabel,
        });
        setIsConflictModalOpen(true);
        pushToast({
          id: 'reconnect-status',
          title: 'Conflicts found. Review before syncing.',
          variant: 'warning',
          action: {
            label: 'Review now',
            onClick: () => setIsConflictModalOpen(true),
          },
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[offline-sync] reconnect check failed:', message, err);
      pushToast(
        {
          id: 'reconnect-status',
          title: 'Could not reach sync server',
          description: `${message}. Staying offline.`,
          variant: 'error',
        },
        6000,
      );
    } finally {
      setIsCheckingReconnect(false);
    }
  }, [projectId, userId, setSimulatedOffline, pushToast, dismissToast]);

  const toggleOnline = useCallback(() => {
    if (isOnline) {
      void goOffline();
    } else {
      void goOnline();
    }
  }, [isOnline, goOffline, goOnline]);

  // Gate browser's native online/offline events through goOffline / goOnline
  useEffect(() => {
    const prev = prevBrowserOnlineRef.current;
    prevBrowserOnlineRef.current = browserOnline;
    if (prev === browserOnline) return;

    if (!browserOnline) {
      void goOffline();
    } else if (!simulatedOffline) {
      void goOnline();
    }
  }, [browserOnline, simulatedOffline, goOffline, goOnline]);

  const applyResolutionChoice = useCallback(
    async (method: ResolutionMethod, choices: ResolutionChoices) => {
      const currentCollab = collabRef.current;
      if (!pendingConflict || !currentCollab.document) return;
      const doc = currentCollab.document;

      await saveVersionSnapshot({
        userId,
        projectId,
        label: 'Before merge',
        binaryUpdate: Y.encodeStateAsUpdate(doc),
        jsonState: extractDocJsonSnapshot(doc),
      });

      const resolved = applyResolution(pendingConflict.diff, method, choices);
      setSimulatedOffline(false);
      currentCollab.applyConflictResolution(resolved, pendingConflict.remoteUpdate);

      await saveVersionSnapshot({
        userId,
        projectId,
        label: 'After merge',
        binaryUpdate: Y.encodeStateAsUpdate(doc),
        jsonState: resolved,
      });

      baseSnapshotRef.current = null;
      offlineStartedAtRef.current = null;
      setPendingChangesCount(0);
      await clearOfflineBaseSnapshot(userId, projectId);
      const updatedHistory = await listVersionSnapshots(projectId);
      setVersionSnapshots(updatedHistory);
      setPendingConflict(null);
      setIsConflictModalOpen(false);
      dismissToast('reconnect-status');
      pushToast(
        {
          id: `resolved-${Date.now()}`,
          title: 'Conflicts resolved and synced.',
          variant: 'success',
        },
        4000,
      );
    },
    [pendingConflict, userId, projectId, setSimulatedOffline, dismissToast, pushToast],
  );

  const dismissConflictToStayOffline = useCallback(() => {
    setIsConflictModalOpen(false);
    setPendingConflict(null);
    setSimulatedOffline(true);
    dismissToast('reconnect-status');
    pushToast({
      id: 'offline-status',
      title:
        "You're offline. Your changes are saved on this device and will sync when you reconnect.",
      variant: 'warning',
    });
  }, [setSimulatedOffline, dismissToast, pushToast]);

  const simulateConflict = useCallback(() => {
    const doc = collabRef.current.document;
    const base = doc
      ? extractDocJsonSnapshot(doc)
      : createEmptyDocJsonSnapshot();
    const mine = JSON.parse(JSON.stringify(base)) as DocJsonSnapshot;
    const theirs = JSON.parse(JSON.stringify(base)) as DocJsonSnapshot;

    const firstBoardNodeId =
      mine.canvasBoards.brainstorming.nodeOrder[0] ??
      mine.canvasBoards.architecture.nodeOrder[0];

    if (firstBoardNodeId) {
      const studio = mine.canvasBoards.brainstorming.nodes[firstBoardNodeId]
        ? 'brainstorming'
        : 'architecture';
      mine.canvasBoards[studio].nodes[firstBoardNodeId] = {
        ...mine.canvasBoards[studio].nodes[firstBoardNodeId],
        title: 'My offline edit',
        x: mine.canvasBoards[studio].nodes[firstBoardNodeId].x + 60,
        updatedBy: 'You',
      };
      theirs.canvasBoards[studio].nodes[firstBoardNodeId] = {
        ...theirs.canvasBoards[studio].nodes[firstBoardNodeId],
        title: 'Teammate remote edit',
        color: 'emerald',
        updatedBy: 'Aarav',
      };
    } else if (mine.studioDesignOrder[0]) {
      const id = mine.studioDesignOrder[0];
      mine.studioDesignElements[id] = {
        ...mine.studioDesignElements[id],
        text: 'My offline text',
        x: mine.studioDesignElements[id].x + 40,
      };
      theirs.studioDesignElements[id] = {
        ...theirs.studioDesignElements[id],
        text: 'Teammate remote text',
        fillColor: '#10B981',
      };
    } else {
      const id = 'sim-conflict-x';
      base.canvasBoards.brainstorming.nodes[id] = {
        id,
        studio: 'brainstorming',
        kind: 'sticky',
        x: 120,
        y: 120,
        width: 180,
        height: 110,
        title: 'Original Element X',
        body: 'Base content',
        color: 'indigo',
        zIndex: 1,
        createdBy: userId,
        updatedBy: userId,
        updatedAt: Date.now(),
        lamport: 1,
      };
      base.canvasBoards.brainstorming.nodeOrder.push(id);
      mine.canvasBoards.brainstorming.nodes[id] = {
        ...base.canvasBoards.brainstorming.nodes[id],
        title: 'Your offline Element X',
        x: 240,
      };
      mine.canvasBoards.brainstorming.nodeOrder.push(id);
      theirs.canvasBoards.brainstorming.nodes[id] = {
        ...base.canvasBoards.brainstorming.nodes[id],
        title: 'Aarav remote Element X',
        color: 'emerald',
        updatedBy: 'Aarav',
      };
      theirs.canvasBoards.brainstorming.nodeOrder.push(id);
    }

    const diff = diff3(base, mine, theirs, 'Aarav');
    console.log(
      `[offline-sync] simulateConflict: conflicts count = ${diff.conflicts.length}, opening modal`,
    );
    setPendingConflict({
      diff,
      remoteUpdate: doc ? Y.encodeStateAsUpdate(doc) : new Uint8Array(),
      offlineDurationLabel: '4 min',
    });
    setIsConflictModalOpen(true);
    pushToast({
      id: 'reconnect-status',
      title: 'Conflicts found. Review before syncing.',
      variant: 'warning',
      action: {
        label: 'Review now',
        onClick: () => setIsConflictModalOpen(true),
      },
    });
  }, [userId, pushToast]);

  return {
    isOnline,
    pendingConflict,
    isConflictModalOpen,
    openConflictModal: () => setIsConflictModalOpen(true),
    isCheckingReconnect,
    pendingChangesCount,
    versionSnapshots,
    toasts,
    pushToast,
    dismissToast,
    goOffline,
    goOnline,
    toggleOnline,
    applyResolution: applyResolutionChoice,
    dismissConflictToStayOffline,
    simulateConflict,
  };
}
