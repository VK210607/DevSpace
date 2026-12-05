import assert from 'node:assert/strict';
import test from 'node:test';
import * as Y from 'yjs';
import {
  applyResolution,
  applyResolvedSnapshotToDoc,
  diff3,
  extractDocJsonSnapshot,
  snapshotToArrays,
  threeWayMergeText,
} from '../../src/collab/conflicts';
import {
  CONFLICT_RESOLUTION_ORIGIN,
  createProjectDocument,
  LOCAL_USER_ORIGIN,
  PersonalUndoController,
} from '../../src/collaboration';
import type { CanvasNode } from '../../src/types/canvas';

function makeNode(
  id: string,
  title: string,
  overrides: Partial<CanvasNode> = {},
): CanvasNode {
  return {
    id,
    studio: 'brainstorming',
    kind: 'sticky',
    x: 100,
    y: 100,
    width: 180,
    height: 110,
    title,
    body: 'Initial body',
    color: 'indigo',
    zIndex: 1,
    createdBy: 'user-a',
    updatedBy: 'user-a',
    updatedAt: 1000,
    lamport: 1,
    ...overrides,
  };
}

function writeNodesToDoc(doc: Y.Doc, nodes: CanvasNode[], origin = LOCAL_USER_ORIGIN): void {
  const boards = doc.getMap<Y.Map<unknown>>('boards');
  doc.transact(() => {
    let m = boards.get('__canvas_board_brainstorming__');
    if (!m) {
      m = new Y.Map<unknown>();
      boards.set('__canvas_board_brainstorming__', m);
    }
    m.set('nodes', JSON.stringify(nodes));
    m.set('connectors', JSON.stringify([]));
  }, origin);
}

test('threeWayMergeText merges non-overlapping edits and flags overlapping ones', () => {
  const base = 'Hello World';
  const nonOverlap = threeWayMergeText(base, 'Hi! Hello World', 'Hello World!');
  assert.equal(nonOverlap.hadConflict, false);
  assert.equal(nonOverlap.merged, 'Hi! Hello World!');

  const overlap = threeWayMergeText(base, 'Hello Alice', 'Hello Bob');
  assert.equal(overlap.hadConflict, true);
  assert.equal(overlap.merged, 'Hello Bob');
});

test('computeThreeWayDiff auto-merges Y (added) and Z (deleted) while flagging X (edit vs edit)', () => {
  const { doc: baseDoc } = createProjectDocument();
  const nodeX = makeNode('X', 'Original X', { x: 100, y: 100, color: 'indigo' });
  const nodeZ = makeNode('Z', 'Original Z', { x: 400, y: 100 });
  writeNodesToDoc(baseDoc, [nodeX, nodeZ]);

  const baseSnap = extractDocJsonSnapshot(baseDoc);

  // User A (offline): edits X (title + x) and adds Y
  const { doc: docA } = createProjectDocument();
  Y.applyUpdate(docA, Y.encodeStateAsUpdate(baseDoc));
  const nodeXA = makeNode('X', 'A Title X', { x: 250, y: 100, color: 'indigo', updatedBy: 'Alice' });
  const nodeY = makeNode('Y', 'New Y by A', { x: 600, y: 200, updatedBy: 'Alice' });
  writeNodesToDoc(docA, [nodeXA, nodeZ, nodeY]);
  const mineSnap = extractDocJsonSnapshot(docA);

  // User B (online): edits X (title + color) and deletes Z
  const { doc: docB } = createProjectDocument();
  Y.applyUpdate(docB, Y.encodeStateAsUpdate(baseDoc));
  const nodeXB = makeNode('X', 'B Title X', { x: 100, y: 100, color: 'emerald', updatedBy: 'Bob' });
  writeNodesToDoc(docB, [nodeXB]);
  const theirSnap = extractDocJsonSnapshot(docB);

  const diff = diff3(baseSnap, mineSnap, theirSnap, 'Bob');

  assert.equal(diff.conflicts.length, 1);
  assert.equal(diff.conflicts[0].id, 'X');
  assert.equal(diff.conflicts[0].kind, 'edit-vs-edit');
  assert.equal(diff.conflicts[0].teammateName, 'Bob');
  assert.ok(diff.conflicts[0].overlappingProps.includes('title'));

  // Y added by A and Z deleted by B should be auto-merged
  assert.equal(diff.autoMerged.length, 2);

  // Method 1: Choose one side ('mine' and 'theirs')
  const resolvedMine = applyResolution(diff, 'choose-one', { side: 'mine' });
  const arrMine = snapshotToArrays(resolvedMine).boards.brainstorming.nodes;
  assert.equal(arrMine.find((n) => n.id === 'X')?.title, 'A Title X');
  assert.ok(arrMine.find((n) => n.id === 'Y'));
  assert.equal(arrMine.find((n) => n.id === 'Z'), undefined);

  const resolvedTheirs = applyResolution(diff, 'choose-one', { side: 'theirs' });
  const arrTheirs = snapshotToArrays(resolvedTheirs).boards.brainstorming.nodes;
  assert.equal(arrTheirs.find((n) => n.id === 'X')?.title, 'B Title X');
  assert.ok(arrTheirs.find((n) => n.id === 'Y'));
  assert.equal(arrTheirs.find((n) => n.id === 'Z'), undefined);

  // Method 2: Merge both -> combines A's x=250 and B's color='emerald', falls back to theirs ('B Title X') for overlapping title
  const resolvedMerge = applyResolution(diff, 'merge-both', {});
  const mergedX = snapshotToArrays(resolvedMerge).boards.brainstorming.nodes.find((n) => n.id === 'X')!;
  assert.equal(mergedX.x, 250);
  assert.equal(mergedX.color, 'emerald');
  assert.equal(mergedX.title, 'B Title X');

  // Method 3: Pick elements from each
  const resolvedPick = applyResolution(diff, 'pick-elements', {
    elementChoices: { [diff.conflicts[0].key]: 'mine' },
  });
  const arrPick = snapshotToArrays(resolvedPick).boards.brainstorming.nodes;
  assert.equal(arrPick.find((n) => n.id === 'X')?.title, 'A Title X');
  assert.ok(arrPick.find((n) => n.id === 'Y'));
  assert.equal(arrPick.find((n) => n.id === 'Z'), undefined);
});

test('diff3 reports zero conflicts when changes are on disjoint elements', () => {
  const { doc: baseDoc } = createProjectDocument();
  writeNodesToDoc(baseDoc, [makeNode('X', 'Base X'), makeNode('Z', 'Base Z')]);
  const baseSnap = extractDocJsonSnapshot(baseDoc);

  const { doc: mineDoc } = createProjectDocument();
  writeNodesToDoc(mineDoc, [makeNode('X', 'Base X'), makeNode('Z', 'Base Z'), makeNode('Y', 'Added Y')]);
  const mineSnap = extractDocJsonSnapshot(mineDoc);

  const { doc: theirDoc } = createProjectDocument();
  writeNodesToDoc(theirDoc, [makeNode('X', 'Base X')]); // Deleted Z
  const theirSnap = extractDocJsonSnapshot(theirDoc);

  const diff = diff3(baseSnap, mineSnap, theirSnap, 'Bob');
  assert.equal(diff.conflicts.length, 0);
  assert.equal(diff.autoMerged.length, 2);

  const resolved = applyResolution(diff, 'choose-one', { side: 'theirs' });
  const nodes = snapshotToArrays(resolved).boards.brainstorming.nodes;
  assert.deepEqual(nodes.map((n) => n.id).sort(), ['X', 'Y']);
});

test('detects edit-vs-delete and delete-vs-edit conflicts', () => {
  const { doc: baseDoc } = createProjectDocument();
  const nodeA = makeNode('A', 'Node A');
  const nodeB = makeNode('B', 'Node B');
  writeNodesToDoc(baseDoc, [nodeA, nodeB]);
  const baseSnap = extractDocJsonSnapshot(baseDoc);

  const { doc: mineDoc } = createProjectDocument();
  writeNodesToDoc(mineDoc, [makeNode('A', 'Node A edited by me')]); // B deleted by me
  const mineSnap = extractDocJsonSnapshot(mineDoc);

  const { doc: theirDoc } = createProjectDocument();
  writeNodesToDoc(theirDoc, [makeNode('B', 'Node B edited by them')]); // A deleted by them
  const theirSnap = extractDocJsonSnapshot(theirDoc);

  const diff = diff3(baseSnap, mineSnap, theirSnap, 'Teammate');
  assert.equal(diff.conflicts.length, 2);

  const conflictA = diff.conflicts.find((c) => c.id === 'A')!;
  const conflictB = diff.conflicts.find((c) => c.id === 'B')!;
  assert.equal(conflictA.kind, 'edit-vs-delete');
  assert.equal(conflictB.kind, 'delete-vs-edit');
});

test('applyResolvedSnapshotToDoc runs in a single CONFLICT_RESOLUTION_ORIGIN transaction and syncs cleanly', () => {
  const { doc: liveDoc, collections } = createProjectDocument();
  const undo = new PersonalUndoController(collections);

  const baseNode = makeNode('X', 'Base X');
  writeNodesToDoc(liveDoc, [baseNode], LOCAL_USER_ORIGIN);

  const { doc: remoteDoc } = createProjectDocument();
  Y.applyUpdate(remoteDoc, Y.encodeStateAsUpdate(liveDoc));
  writeNodesToDoc(remoteDoc, [makeNode('X', 'Remote X'), makeNode('W', 'Remote W')], 'remote-user');

  const baseSnap = extractDocJsonSnapshot(liveDoc);
  writeNodesToDoc(liveDoc, [makeNode('X', 'Local X')], LOCAL_USER_ORIGIN);
  const mineSnap = extractDocJsonSnapshot(liveDoc);
  const theirSnap = extractDocJsonSnapshot(remoteDoc);

  const diff = diff3(baseSnap, mineSnap, theirSnap, 'Remote');
  const resolved = applyResolution(diff, 'choose-one', { side: 'mine' });

  const origins: unknown[] = [];
  liveDoc.on('afterTransaction', (tr) => origins.push(tr.origin));

  applyResolvedSnapshotToDoc(
    liveDoc,
    resolved,
    Y.encodeStateAsUpdate(remoteDoc),
    CONFLICT_RESOLUTION_ORIGIN,
  );

  assert.equal(origins.filter((o) => o === CONFLICT_RESOLUTION_ORIGIN).length, 1);

  // Sync liveDoc -> remoteDoc and verify convergence
  Y.applyUpdate(remoteDoc, Y.encodeStateAsUpdate(liveDoc));
  const finalLive = extractDocJsonSnapshot(liveDoc);
  const finalRemote = extractDocJsonSnapshot(remoteDoc);
  assert.deepEqual(
    snapshotToArrays(finalLive).boards.brainstorming.nodes.map((n) => n.id).sort(),
    ['W', 'X'],
  );
  assert.deepEqual(
    snapshotToArrays(finalLive).boards.brainstorming.nodes,
    snapshotToArrays(finalRemote).boards.brainstorming.nodes,
  );

  undo.destroy();
});
