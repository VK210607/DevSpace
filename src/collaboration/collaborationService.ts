import { IndexeddbPersistence } from 'y-indexeddb';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import { AwarenessManager } from './awareness';
import {
  addConnector,
  deleteConnector,
  getConnectors,
  updateConnector,
} from './connectorOperations';
import {
  createProjectDocument,
  getProjectRoomName,
  getSharedCollections,
} from './document';
import {
  addObject,
  deleteObject,
  deleteText,
  getObject,
  getObjects,
  insertText,
  moveObject,
  updateObject,
} from './objectOperations';
import {
  applyResolvedSnapshotToDoc,
  extractDocJsonSnapshot,
  type DocJsonSnapshot,
} from './conflicts';
import {
  CONFLICT_RESOLUTION_ORIGIN,
  isLocalUserTransaction,
  LOCAL_USER_ORIGIN,
} from './transactions';
import type {
  CanvasConnector,
  CanvasObject,
  CollaborationInitConfig,
  CollaborationService,
  CollaboratorAwarenessState,
  ConnectionStatus,
  CreateCanvasObjectInput,
  CreateConnectorInput,
  CursorPoint,
  DocumentUpdateEvent,
  DragPreviewState,
  RemoteSnapshotResult,
  SharedCollections,
  UndoStateSnapshot,
  UnsubscribeFn,
  UpdateCanvasObjectProperties,
  UpdateConnectorProperties,
} from './types';
import { PersonalUndoController } from './undoManager';

const rawWsUrl =
  ((import.meta as { env?: Record<string, string | undefined> }).env
    ?.VITE_WS_URL as string | undefined) || 'ws://127.0.0.1:1234';

const runtimeHost =
  typeof window !== 'undefined' && window.location.hostname
    ? window.location.hostname
    : 'localhost';

const DEFAULT_WS_URL =
  runtimeHost !== 'localhost' && runtimeHost !== '127.0.0.1'
    ? rawWsUrl.replace('localhost', runtimeHost).replace('127.0.0.1', runtimeHost)
    : rawWsUrl;

const DEBUG_SYNC =
  typeof import.meta !== 'undefined' &&
  Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV);
const EMPTY_UNDO_STATE: UndoStateSnapshot = {
  canUndo: false,
  canRedo: false,
  undoCount: 0,
  redoCount: 0,
  historyResetCount: 0,
};

export function getIndexedDbNamespace(
  userId: string,
  projectId: string,
): string {
  const safeUser = userId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeProject = projectId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `devstudio:yjs:${safeUser}:${safeProject}`;
}

export interface StandaloneRemoteSnapshotParams {
  projectId: string;
  userId: string;
  wsUrl?: string;
  auth?: CollaborationInitConfig['auth'];
  timeoutMs?: number;
}

/**
 * Self-contained remote snapshot fetcher.
 * Creates a temporary Y.Doc and temporary WebsocketProvider (with disableBc: true),
 * waits up to `timeoutMs` (default 5000ms) for the Yjs "sync" event, extracts the
 * plain-JSON snapshot and binary update, and destroys the temporary doc/provider.
 * Never depends on or writes to the live collaboration session.
 */
export async function fetchRemoteSnapshotStandalone(
  options: StandaloneRemoteSnapshotParams,
): Promise<RemoteSnapshotResult> {
  const { projectId, userId, wsUrl: customWsUrl, auth, timeoutMs = 5000 } = options;
  const wsUrl = customWsUrl || DEFAULT_WS_URL;
  const roomName = getProjectRoomName(projectId);

  const params: Record<string, string> = {
    ...(auth?.params ?? {}),
    userId: `${userId}__sync_probe`,
  };
  if (auth?.token) {
    params.token = auth.token;
  }

  console.log(`[offline-sync] temp provider URL = ${wsUrl}/${roomName}`);

  const remoteDoc = new Y.Doc();
  const remoteProvider = new WebsocketProvider(wsUrl, roomName, remoteDoc, {
    connect: true,
    disableBc: true,
    params,
  });

  let synced = false;
  try {
    await new Promise<void>((resolve, reject) => {
      if (remoteProvider.synced) {
        synced = true;
        resolve();
        return;
      }
      const timer = window.setTimeout(() => {
        cleanup();
        reject(new Error(`Timed out after ${timeoutMs}ms waiting for sync from ${wsUrl}`));
      }, timeoutMs);

      const handleSync = (isSynced: boolean) => {
        if (isSynced) {
          synced = true;
          cleanup();
          resolve();
        }
      };
      const handleError = (event: unknown) => {
        cleanup();
        const detail =
          event instanceof Error
            ? event.message
            : typeof event === 'object' && event !== null && 'message' in event
              ? String((event as { message: unknown }).message)
              : 'WebSocket connection failed';
        reject(new Error(detail));
      };
      const cleanup = () => {
        window.clearTimeout(timer);
        remoteProvider.off('sync', handleSync);
        remoteProvider.off('connection-error', handleError);
      };

      remoteProvider.on('sync', handleSync);
      remoteProvider.on('connection-error', handleError);
    });

    console.log(`[offline-sync] temp provider synced = ${synced ? 'yes' : 'no'}`);

    const teammateNames: string[] = [];
    remoteProvider.awareness.getStates().forEach((state) => {
      const user = state?.user as
        | { userId?: string; username?: string }
        | undefined;
      if (
        user?.username &&
        user.userId !== userId &&
        !user.userId?.endsWith('__sync_probe') &&
        !teammateNames.includes(user.username)
      ) {
        teammateNames.push(user.username);
      }
    });

    return {
      remoteUpdate: Y.encodeStateAsUpdate(remoteDoc),
      remoteJson: extractDocJsonSnapshot(remoteDoc),
      teammateNames,
    };
  } catch (err) {
    console.log(`[offline-sync] temp provider synced = ${synced ? 'yes' : 'no'}`);
    throw err;
  } finally {
    remoteProvider.disconnect();
    remoteProvider.destroy();
    remoteDoc.destroy();
  }
}

export class YjsCollaborationService implements CollaborationService {
  private doc: Y.Doc | null = null;
  private collections: SharedCollections | null = null;
  private provider: WebsocketProvider | null = null;
  private idbProvider: IndexeddbPersistence | null = null;
  private undoController: PersonalUndoController | null = null;
  private awarenessManager: AwarenessManager | null = null;
  private connectionStatus: ConnectionStatus = 'disconnected';
  private synced = false;
  private offlineReady = false;
  private storageError: string | null = null;
  private hasEverConnected = false;
  private initConfig: CollaborationInitConfig | null = null;

  private objectSubscribers = new Set<{
    boardId?: string;
    callback: (objects: CanvasObject[]) => void;
  }>();
  private connectorSubscribers = new Set<{
    boardId?: string;
    callback: (connectors: CanvasConnector[]) => void;
  }>();
  private statusSubscribers = new Set<(status: ConnectionStatus) => void>();
  private syncSubscribers = new Set<(synced: boolean) => void>();
  private offlineSubscribers = new Set<
    (ready: boolean, storageError: string | null) => void
  >();
  private undoSubscribers = new Set<(state: UndoStateSnapshot) => void>();
  private collaboratorSubscribers = new Set<
    (collaborators: CollaboratorAwarenessState[]) => void
  >();
  private updateSubscribers = new Set<(event: DocumentUpdateEvent) => void>();

  private cleanupFns: Array<() => void> = [];

  initializeCollaboration(config: CollaborationInitConfig): void {
    this.destroy();
    this.initConfig = config;

    const { doc, collections } = createProjectDocument();
    this.doc = doc;
    this.collections = collections;
    this.synced = false;
    this.offlineReady = false;
    this.storageError = null;
    this.hasEverConnected = false;
    this.setConnectionStatus('disconnected');

    // 1. Attach IndexedDB persistence (namespaced by userId + projectId)
    if (typeof window !== 'undefined' && 'indexedDB' in window) {
      try {
        const dbName = getIndexedDbNamespace(config.userId, config.projectId);
        const idb = new IndexeddbPersistence(dbName, doc);
        this.idbProvider = idb;

        const handleIdbSynced = () => {
          this.offlineReady = true;
          this.notifyOfflineSubscribers();
        };
        idb.on('synced', handleIdbSynced);
        this.cleanupFns.push(() => idb.off('synced', handleIdbSynced));
      } catch (err) {
        this.storageError =
          err instanceof Error
            ? `Offline storage unavailable: ${err.message}`
            : 'Offline storage quota exceeded or unavailable.';
        this.notifyOfflineSubscribers();
      }
    }

    // 2. Attach Personal Y.UndoManager tracking only LOCAL_USER_ORIGIN
    const undoCtrl = new PersonalUndoController(collections);
    this.undoController = undoCtrl;
    const unsubUndo = undoCtrl.subscribe((state) => {
      this.undoSubscribers.forEach((cb) => cb(state));
    });
    this.cleanupFns.push(unsubUndo);

    // 3. Attach WebsocketProvider
    const wsUrl = config.wsUrl || DEFAULT_WS_URL;
    const roomName = getProjectRoomName(config.projectId);

    const params: Record<string, string> = {
      ...(config.auth?.params ?? {}),
      userId: config.userId,
    };
    if (config.auth?.token) {
      params.token = config.auth.token;
    }

    const provider = new WebsocketProvider(wsUrl, roomName, doc, {
      connect: false,
      disableBc: true,
      params,
    });
    this.provider = provider;

    this.awarenessManager = new AwarenessManager(provider.awareness, {
      userId: config.userId,
      username: config.username,
      activeBoardId: config.activeBoardId ?? null,
    });

    // Observe object mutations (including nested Y.Map and Y.Text edits)
    const handleObjectsChange = () => {
      this.notifyObjectSubscribers();
    };
    collections.objects.observeDeep(handleObjectsChange);
    this.cleanupFns.push(() =>
      collections.objects.unobserveDeep(handleObjectsChange),
    );

    // Observe connector mutations
    const handleConnectorsChange = () => {
      this.notifyConnectorSubscribers();
    };
    collections.connectors.observeDeep(handleConnectorsChange);
    this.cleanupFns.push(() =>
      collections.connectors.unobserveDeep(handleConnectorsChange),
    );

    // Observe raw Y.Doc updates for Task 8 performance instrumentation
    const handleDocUpdate = (update: Uint8Array, origin: unknown) => {
      const event: DocumentUpdateEvent = {
        origin,
        isLocal: isLocalUserTransaction(origin),
        timestamp: Date.now(),
        byteLength: update.byteLength,
      };
      this.updateSubscribers.forEach((cb) => cb(event));
    };
    doc.on('update', handleDocUpdate);
    this.cleanupFns.push(() => doc.off('update', handleDocUpdate));

    // Observe WebSocket connection lifecycle
    const handleStatus = ({ status }: { status: string }) => {
      if (status === 'connected') {
        this.hasEverConnected = true;
        this.setConnectionStatus('connected');
      } else if (status === 'connecting') {
        this.setConnectionStatus(
          this.hasEverConnected ? 'reconnecting' : 'connecting',
        );
      } else {
        this.setConnectionStatus('disconnected');
      }
    };
    provider.on('status', handleStatus);
    this.cleanupFns.push(() => provider.off('status', handleStatus));

    // Observe initial synchronization
    const handleSync = (isSynced: boolean) => {
      this.synced = isSynced;
      this.syncSubscribers.forEach((cb) => cb(isSynced));
    };
    provider.on('sync', handleSync);
    this.cleanupFns.push(() => provider.off('sync', handleSync));

    // Observe collaborator awareness changes
    const handleAwarenessChange = () => {
      this.notifyCollaboratorSubscribers();
    };
    provider.awareness.on('change', handleAwarenessChange);
    this.cleanupFns.push(() =>
      provider.awareness.off('change', handleAwarenessChange),
    );

    // Emit initial snapshots to existing subscribers
    this.notifyObjectSubscribers();
    this.notifyConnectorSubscribers();
    this.notifyCollaboratorSubscribers();
    this.notifyOfflineSubscribers();
  }

  connect(): void {
    if (!this.provider) return;
    if (DEBUG_SYNC) {
      console.log('[offline-sync] provider.connect() called', new Error().stack);
    }
    this.setConnectionStatus(
      this.hasEverConnected ? 'reconnecting' : 'connecting',
    );
    this.provider.connect();
  }

  disconnect(): void {
    if (!this.provider) return;
    this.provider.disconnect();
    this.synced = false;
    this.syncSubscribers.forEach((cb) => cb(false));
    this.setConnectionStatus('disconnected');
  }

  async fetchRemoteSnapshot(timeoutMs = 5000): Promise<RemoteSnapshotResult> {
    const config = this.initConfig;
    if (!config) {
      throw new Error('Collaboration session is not initialized.');
    }
    return fetchRemoteSnapshotStandalone({
      projectId: config.projectId,
      userId: config.userId,
      wsUrl: config.wsUrl,
      auth: config.auth,
      timeoutMs,
    });
  }

  applyConflictResolution(
    resolved: DocJsonSnapshot,
    remoteUpdate?: Uint8Array,
  ): void {
    const doc = this.requireDoc();
    applyResolvedSnapshotToDoc(
      doc,
      resolved,
      remoteUpdate,
      CONFLICT_RESOLUTION_ORIGIN,
    );
    this.connect();
  }

  destroy(): void {
    this.cleanupFns.forEach((fn) => fn());
    this.cleanupFns = [];

    if (this.undoController) {
      this.undoController.destroy();
      this.undoController = null;
    }

    if (this.idbProvider) {
      void this.idbProvider.destroy();
      this.idbProvider = null;
    }

    if (this.provider) {
      this.provider.disconnect();
      this.provider.destroy();
      this.provider = null;
    }

    if (this.doc) {
      this.doc.destroy();
      this.doc = null;
    }

    this.collections = null;
    this.awarenessManager = null;
    this.synced = false;
    this.offlineReady = false;
    this.storageError = null;
    this.hasEverConnected = false;
    this.setConnectionStatus('disconnected');
  }

  getConnectionStatus(): ConnectionStatus {
    return this.connectionStatus;
  }

  isSynced(): boolean {
    return this.synced;
  }

  isOfflineReady(): boolean {
    return this.offlineReady;
  }

  getStorageError(): string | null {
    return this.storageError;
  }

  getEncodedSizeBytes(): number {
    if (!this.doc) return 0;
    return Y.encodeStateAsUpdate(this.doc).byteLength;
  }

  getDocument(): Y.Doc | null {
    return this.doc;
  }

  getSharedCollections(): SharedCollections | null {
    if (!this.doc) return null;
    return this.collections ?? getSharedCollections(this.doc);
  }

  // --- Personal Undo / Redo ---

  undo(): boolean {
    return this.undoController?.undo() ?? false;
  }

  redo(): boolean {
    return this.undoController?.redo() ?? false;
  }

  stopCapturing(): void {
    this.undoController?.stopCapturing();
  }

  getUndoState(): UndoStateSnapshot {
    return this.undoController?.getSnapshot() ?? EMPTY_UNDO_STATE;
  }

  subscribeToUndoState(
    callback: (state: UndoStateSnapshot) => void,
  ): UnsubscribeFn {
    this.undoSubscribers.add(callback);
    callback(this.getUndoState());
    return () => {
      this.undoSubscribers.delete(callback);
    };
  }

  subscribeToOfflineStatus(
    callback: (ready: boolean, storageError: string | null) => void,
  ): UnsubscribeFn {
    this.offlineSubscribers.add(callback);
    callback(this.offlineReady, this.storageError);
    return () => {
      this.offlineSubscribers.delete(callback);
    };
  }

  // --- Canvas Object Operations ---

  addObject(object: CreateCanvasObjectInput): CanvasObject {
    const doc = this.requireDoc();
    return addObject(doc, object, LOCAL_USER_ORIGIN);
  }

  getObject(objectId: string): CanvasObject | null {
    if (!this.doc) return null;
    return getObject(this.doc, objectId);
  }

  getObjects(boardId?: string): CanvasObject[] {
    if (!this.doc) return [];
    return getObjects(this.doc, boardId);
  }

  moveObject(
    objectId: string,
    deltaX: number,
    deltaY: number,
  ): CanvasObject | null {
    const doc = this.requireDoc();
    return moveObject(doc, objectId, deltaX, deltaY, LOCAL_USER_ORIGIN);
  }

  updateObject(
    objectId: string,
    properties: UpdateCanvasObjectProperties,
  ): CanvasObject | null {
    const doc = this.requireDoc();
    return updateObject(doc, objectId, properties, LOCAL_USER_ORIGIN);
  }

  deleteObject(objectId: string): void {
    const doc = this.requireDoc();
    deleteObject(doc, objectId, LOCAL_USER_ORIGIN);
  }

  // --- Collaborative Text Operations ---

  insertText(objectId: string, index: number, text: string): void {
    const doc = this.requireDoc();
    insertText(doc, objectId, index, text, LOCAL_USER_ORIGIN);
  }

  deleteText(objectId: string, index: number, length: number): void {
    const doc = this.requireDoc();
    deleteText(doc, objectId, index, length, LOCAL_USER_ORIGIN);
  }

  // --- Connector Operations ---

  addConnector(connector: CreateConnectorInput): CanvasConnector {
    const doc = this.requireDoc();
    return addConnector(doc, connector, LOCAL_USER_ORIGIN);
  }

  updateConnector(
    connectorId: string,
    properties: UpdateConnectorProperties,
  ): CanvasConnector | null {
    const doc = this.requireDoc();
    return updateConnector(doc, connectorId, properties, LOCAL_USER_ORIGIN);
  }

  deleteConnector(connectorId: string): void {
    const doc = this.requireDoc();
    deleteConnector(doc, connectorId, LOCAL_USER_ORIGIN);
  }

  getConnectors(boardId?: string): CanvasConnector[] {
    if (!this.doc) return [];
    return getConnectors(this.doc, boardId);
  }

  // --- Awareness Operations ---

  updateCursorPosition(position: CursorPoint | null): void {
    this.awarenessManager?.updateCursorPosition(position);
  }

  updateSelectedObjects(objectIds: string[]): void {
    this.awarenessManager?.updateSelectedObjects(objectIds);
  }

  updateActiveBoard(boardId: string | null): void {
    this.awarenessManager?.updateActiveBoard(boardId);
  }

  updateDragPreview(preview: DragPreviewState | null): void {
    this.awarenessManager?.updateDragPreview(preview);
  }

  getCollaborators(): CollaboratorAwarenessState[] {
    return this.awarenessManager?.getCollaborators() ?? [];
  }

  // --- Subscriptions ---

  subscribeToObjects(
    callback: (objects: CanvasObject[]) => void,
    boardId?: string,
  ): UnsubscribeFn {
    const entry = { boardId, callback };
    this.objectSubscribers.add(entry);
    callback(this.getObjects(boardId));
    return () => {
      this.objectSubscribers.delete(entry);
    };
  }

  subscribeToConnectors(
    callback: (connectors: CanvasConnector[]) => void,
    boardId?: string,
  ): UnsubscribeFn {
    const entry = { boardId, callback };
    this.connectorSubscribers.add(entry);
    callback(this.getConnectors(boardId));
    return () => {
      this.connectorSubscribers.delete(entry);
    };
  }

  subscribeToConnectionStatus(
    callback: (status: ConnectionStatus) => void,
  ): UnsubscribeFn {
    this.statusSubscribers.add(callback);
    callback(this.connectionStatus);
    return () => {
      this.statusSubscribers.delete(callback);
    };
  }

  subscribeToSyncStatus(callback: (synced: boolean) => void): UnsubscribeFn {
    this.syncSubscribers.add(callback);
    callback(this.synced);
    return () => {
      this.syncSubscribers.delete(callback);
    };
  }

  subscribeToCollaborators(
    callback: (collaborators: CollaboratorAwarenessState[]) => void,
  ): UnsubscribeFn {
    this.collaboratorSubscribers.add(callback);
    callback(this.getCollaborators());
    return () => {
      this.collaboratorSubscribers.delete(callback);
    };
  }

  subscribeToUpdates(
    callback: (event: DocumentUpdateEvent) => void,
  ): UnsubscribeFn {
    this.updateSubscribers.add(callback);
    return () => {
      this.updateSubscribers.delete(callback);
    };
  }

  // --- Internal Helpers ---

  private requireDoc(): Y.Doc {
    if (!this.doc) {
      throw new Error(
        'Collaboration session is not initialized. Call initializeCollaboration() first.',
      );
    }
    return this.doc;
  }

  private setConnectionStatus(status: ConnectionStatus): void {
    if (this.connectionStatus === status) return;
    this.connectionStatus = status;
    this.statusSubscribers.forEach((cb) => cb(status));
  }

  private notifyObjectSubscribers(): void {
    this.objectSubscribers.forEach(({ boardId, callback }) => {
      callback(this.getObjects(boardId));
    });
  }

  private notifyConnectorSubscribers(): void {
    this.connectorSubscribers.forEach(({ boardId, callback }) => {
      callback(this.getConnectors(boardId));
    });
  }

  private notifyCollaboratorSubscribers(): void {
    const collaborators = this.getCollaborators();
    this.collaboratorSubscribers.forEach((cb) => cb(collaborators));
  }

  private notifyOfflineSubscribers(): void {
    this.offlineSubscribers.forEach((cb) =>
      cb(this.offlineReady, this.storageError),
    );
  }
}

export function createCollaborationService(): CollaborationService {
  return new YjsCollaborationService();
}

export const collaborationService = createCollaborationService();
