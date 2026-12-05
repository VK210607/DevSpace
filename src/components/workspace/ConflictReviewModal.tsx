import {
  AlertTriangle,
  Check,
  CheckCircle2,
  GitMerge,
  Layers,
  Sparkles,
  User,
  Users,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  resolveSnapshot,
  snapshotToArrays,
  type ConflictDiffResult,
  type ConflictResolutionChoice,
  type ElementConflict,
  type PlainRecord,
} from '../../collaboration/conflicts';
import type { StudioMode } from '../../types/canvas';
import { cn } from '../../utils/format';

interface ConflictReviewModalProps {
  diff: ConflictDiffResult;
  activeStudio?: StudioMode;
  onApply: (choices: Record<string, ConflictResolutionChoice>) => void;
  onCancel?: () => void;
}

const DISPLAY_PROPS = [
  'title',
  'text',
  'body',
  'subtext',
  'notes',
  'label',
  'x',
  'y',
  'width',
  'height',
  'color',
  'fillColor',
  'strokeColor',
  'textColor',
  'fill',
  'stroke',
  'fontSize',
  'theme',
];

function formatValue(val: unknown): string {
  if (val === undefined) return '—';
  if (val === null) return 'null';
  if (typeof val === 'string') return val || '(empty)';
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  return JSON.stringify(val);
}

function getPreviewSummaryProps(
  record: PlainRecord | null,
  highlightProps: string[],
): Array<{ key: string; value: string; highlighted: boolean }> {
  if (!record) return [];
  const keys = Array.from(
    new Set([
      ...highlightProps,
      ...DISPLAY_PROPS.filter((k) => record[k] !== undefined),
    ]),
  ).slice(0, 8);

  return keys.map((key) => ({
    key,
    value: formatValue(record[key]),
    highlighted: highlightProps.includes(key),
  }));
}

function MiniBoardPreview({
  title,
  items,
  overlappingKeysById,
}: {
  title: string;
  items: Array<{
    id: string;
    label: string;
    x: number;
    y: number;
    width: number;
    height: number;
    color?: string;
    sublabel?: string;
  }>;
  overlappingKeysById?: Map<string, string[]>;
}) {
  const bounds = useMemo(() => {
    if (items.length === 0) {
      return { minX: 0, minY: 0, width: 900, height: 520 };
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const item of items) {
      minX = Math.min(minX, item.x);
      minY = Math.min(minY, item.y);
      maxX = Math.max(maxX, item.x + Math.max(40, item.width));
      maxY = Math.max(maxY, item.y + Math.max(30, item.height));
    }
    const pad = 40;
    return {
      minX: minX - pad,
      minY: minY - pad,
      width: Math.max(360, maxX - minX + pad * 2),
      height: Math.max(220, maxY - minY + pad * 2),
    };
  }, [items]);

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-[#252A38] bg-[#0D0F16]">
      <div className="flex items-center justify-between border-b border-[#1E2230] bg-[#131620] px-3 py-2">
        <span className="text-[11px] font-semibold text-[#CBD2E1]">{title}</span>
        <span className="text-[10px] text-[#7D859A]">
          {items.length} element{items.length === 1 ? '' : 's'}
        </span>
      </div>
      <div className="relative h-56 w-full overflow-hidden bg-[radial-gradient(#1E2230_1px,transparent_1px)] [background-size:16px_16px]">
        {items.length === 0 ? (
          <div className="flex h-full items-center justify-center text-xs text-[#6E768C]">
            Empty canvas / slide
          </div>
        ) : (
          items.map((item) => {
            const leftPct = ((item.x - bounds.minX) / bounds.width) * 100;
            const topPct = ((item.y - bounds.minY) / bounds.height) * 100;
            const widthPct = Math.max(
              10,
              (Math.max(80, item.width) / bounds.width) * 100,
            );
            const heightPct = Math.max(
              12,
              (Math.max(40, item.height) / bounds.height) * 100,
            );
            const overlaps = overlappingKeysById?.get(item.id) ?? [];

            return (
              <div
                key={item.id}
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  width: `${widthPct}%`,
                  height: `${heightPct}%`,
                }}
                className={cn(
                  'absolute flex flex-col justify-between overflow-hidden rounded-md border px-2 py-1 text-[10px] shadow-sm transition-all',
                  overlaps.length > 0
                    ? 'border-amber-400/70 bg-amber-500/15 text-amber-100 ring-1 ring-amber-400/40'
                    : 'border-indigo-500/45 bg-[#181C28]/95 text-[#E5E8F2]',
                )}
              >
                <div className="truncate font-semibold">{item.label}</div>
                {item.sublabel && (
                  <div className="truncate text-[9px] text-[#9CA3B8]">
                    {item.sublabel}
                  </div>
                )}
                {overlaps.length > 0 && (
                  <div className="truncate text-[9px] font-medium text-amber-300">
                    Theirs fallback: {overlaps.join(', ')}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

function extractPreviewItems(
  snapshot: ReturnType<typeof resolveSnapshot>,
  activeStudio: StudioMode,
) {
  const arrays = snapshotToArrays(snapshot);

  if (arrays.slides.length > 0) {
    const firstSlide = arrays.slides[0];
    return firstSlide.elements.map((el) => ({
      id: el.id,
      label: el.text || el.kind,
      sublabel: el.subtext,
      x: el.x,
      y: el.y,
      width: el.width,
      height: el.height,
    }));
  }

  if (arrays.designElements.length > 0) {
    return arrays.designElements.map((el) => ({
      id: el.id,
      label: el.text || el.name || el.kind,
      sublabel: el.subtext,
      x: el.x,
      y: el.y,
      width: el.width,
      height: el.height,
    }));
  }

  const board = arrays.boards[activeStudio];
  if (board.nodes.length > 0) {
    return board.nodes.map((n) => ({
      id: n.id,
      label: n.title || n.kind,
      sublabel: n.body,
      x: n.x,
      y: n.y,
      width: n.width,
      height: n.height,
    }));
  }

  return Object.values(snapshot.objects).map((o) => ({
    id: o.id,
    label: o.text || o.type,
    x: o.x,
    y: o.y,
    width: o.width,
    height: o.height,
  }));
}

export function ConflictReviewModal({
  diff,
  activeStudio = 'brainstorming',
  onApply,
  onCancel,
}: ConflictReviewModalProps) {
  const [choices, setChoices] = useState<
    Record<string, ConflictResolutionChoice>
  >({});

  const totalConflicts = diff.conflicts.length;
  const resolvedCount = diff.conflicts.filter((c) => Boolean(choices[c.key])).length;
  const allResolved = totalConflicts > 0 && resolvedCount === totalConflicts;

  const setAllChoices = (choice: ConflictResolutionChoice) => {
    const next: Record<string, ConflictResolutionChoice> = {};
    for (const c of diff.conflicts) {
      next[c.key] = choice;
    }
    setChoices(next);
  };

  const setChoice = (key: string, choice: ConflictResolutionChoice) => {
    setChoices((prev) => ({ ...prev, [key]: choice }));
  };

  const resolvedSnapshot = useMemo(
    () => resolveSnapshot(diff, choices),
    [diff, choices],
  );

  const beforeItems = useMemo(
    () => extractPreviewItems(diff.base, activeStudio),
    [diff.base, activeStudio],
  );
  const afterItems = useMemo(
    () => extractPreviewItems(resolvedSnapshot, activeStudio),
    [resolvedSnapshot, activeStudio],
  );

  const overlappingKeysById = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const c of diff.conflicts) {
      if (choices[c.key] === 'merge' && c.overlappingProps.length > 0) {
        const cleanId = c.id.includes('::') ? c.id.split('::')[1] : c.id;
        map.set(cleanId, c.overlappingProps);
      }
    }
    return map;
  }, [diff.conflicts, choices]);

  const primaryTeammate =
    diff.conflicts[0]?.teammateName ?? 'Teammate';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Conflict Review"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-[#262B3B] bg-[#0F1117] text-[#F1F3F9] shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#212533] bg-[#131620] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-500/35 bg-amber-500/15 text-amber-300">
              <AlertTriangle className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                Sync Conflict Review ({totalConflicts} conflict
                {totalConflicts === 1 ? '' : 's'})
              </h2>
              <p className="text-xs text-[#9CA3B8]">
                {diff.autoMerged.length} non-conflicting change
                {diff.autoMerged.length === 1 ? '' : 's'} merged automatically.
                Choose how to resolve each conflict with {primaryTeammate}.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="rounded-full border border-[#2A3042] bg-[#171B26] px-2.5 py-1 text-[11px] font-medium text-[#CBD2E1]">
              {resolvedCount} / {totalConflicts} resolved
            </span>
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="rounded-lg border border-[#2A3042] p-1.5 text-[#9CA3B8] hover:bg-[#1C202E] hover:text-white"
                title="Stay offline"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Resolve All + Pick per element bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2230] bg-[#10131C] px-5 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold tracking-wide text-[#8A91A6] uppercase">
              Resolve all:
            </span>
            <button
              type="button"
              onClick={() => setAllChoices('mine')}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-indigo-500/40 bg-indigo-500/15 px-2.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25"
            >
              <User className="h-3 w-3" />
              Keep all mine
            </button>
            <button
              type="button"
              onClick={() => setAllChoices('theirs')}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25"
            >
              <Users className="h-3 w-3" />
              Keep all theirs
            </button>
            <button
              type="button"
              onClick={() => setAllChoices('merge')}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25"
            >
              <GitMerge className="h-3 w-3" />
              Merge all
            </button>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-[#8A91A6]">
            <span>Pick per element:</span>
            <button
              type="button"
              onClick={() => setAllChoices('mine')}
              className="underline decoration-[#4A5168] hover:text-white"
            >
              Select all mine
            </button>
            <span>/</span>
            <button
              type="button"
              onClick={() => setAllChoices('theirs')}
              className="underline decoration-[#4A5168] hover:text-white"
            >
              all theirs
            </button>
          </div>
        </div>

        {/* Main Content: Conflicts List + Live Before/After Preview */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-5 lg:grid-cols-12">
          {/* Left: Per-element conflict cards */}
          <div className="space-y-3 lg:col-span-7">
            {diff.conflicts.map((conflict: ElementConflict) => {
              const choice = choices[conflict.key];
              const mineProps = getPreviewSummaryProps(
                conflict.mine,
                conflict.changedPropsMine,
              );
              const theirProps = getPreviewSummaryProps(
                conflict.theirs,
                conflict.changedPropsTheirs,
              );

              return (
                <div
                  key={conflict.key}
                  className={cn(
                    'rounded-xl border bg-[#131620] p-3.5 transition-colors',
                    choice
                      ? 'border-indigo-500/40'
                      : 'border-amber-500/40',
                  )}
                >
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Layers className="h-3.5 w-3.5 text-indigo-400" />
                      <span className="text-xs font-semibold text-white">
                        {conflict.label}
                      </span>
                      <span className="rounded bg-[#1E2230] px-1.5 py-0.5 text-[10px] text-[#9CA3B8]">
                        {conflict.scope}
                      </span>
                      <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300">
                        {conflict.kind}
                      </span>
                    </div>

                    {choice ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {choice === 'mine'
                          ? 'Keeping yours'
                          : choice === 'theirs'
                            ? `Keeping ${conflict.teammateName}'s`
                            : 'Merging both'}
                      </span>
                    ) : (
                      <span className="text-[11px] text-amber-300">
                        Choice required
                      </span>
                    )}
                  </div>

                  {/* Side-by-side comparison */}
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {/* Your version */}
                    <div
                      onClick={() => setChoice(conflict.key, 'mine')}
                      className={cn(
                        'cursor-pointer rounded-lg border p-2.5 transition-all',
                        choice === 'mine'
                          ? 'border-indigo-400 bg-indigo-500/10'
                          : 'border-[#242838] bg-[#0D1017] hover:border-[#343B52]',
                      )}
                    >
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-300">
                          <input
                            type="radio"
                            name={`conflict-${conflict.key}`}
                            checked={choice === 'mine'}
                            onChange={() => setChoice(conflict.key, 'mine')}
                            className="accent-indigo-500"
                          />
                          Your version
                        </span>
                        {!conflict.mine && (
                          <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] text-rose-300">
                            Deleted
                          </span>
                        )}
                      </div>
                      {conflict.mine ? (
                        <dl className="space-y-1 text-[11px]">
                          {mineProps.map((p) => (
                            <div
                              key={p.key}
                              className={cn(
                                'flex justify-between gap-2 rounded px-1 py-0.5',
                                p.highlighted && 'bg-indigo-500/15 text-indigo-100',
                              )}
                            >
                              <dt className="text-[#7D859A]">{p.key}:</dt>
                              <dd className="truncate font-mono text-[#E2E6F0]">
                                {p.value}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      ) : (
                        <p className="text-[11px] italic text-[#7D859A]">
                          You deleted this element while offline.
                        </p>
                      )}
                    </div>

                    {/* Teammate's version */}
                    <div
                      onClick={() => setChoice(conflict.key, 'theirs')}
                      className={cn(
                        'cursor-pointer rounded-lg border p-2.5 transition-all',
                        choice === 'theirs'
                          ? 'border-emerald-400 bg-emerald-500/10'
                          : 'border-[#242838] bg-[#0D1017] hover:border-[#343B52]',
                      )}
                    >
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300">
                          <input
                            type="radio"
                            name={`conflict-${conflict.key}`}
                            checked={choice === 'theirs'}
                            onChange={() => setChoice(conflict.key, 'theirs')}
                            className="accent-emerald-500"
                          />
                          Teammate&apos;s version ({conflict.teammateName})
                        </span>
                        {!conflict.theirs && (
                          <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] text-rose-300">
                            Deleted
                          </span>
                        )}
                      </div>
                      {conflict.theirs ? (
                        <dl className="space-y-1 text-[11px]">
                          {theirProps.map((p) => (
                            <div
                              key={p.key}
                              className={cn(
                                'flex justify-between gap-2 rounded px-1 py-0.5',
                                p.highlighted &&
                                  'bg-emerald-500/15 text-emerald-100',
                              )}
                            >
                              <dt className="text-[#7D859A]">{p.key}:</dt>
                              <dd className="truncate font-mono text-[#E2E6F0]">
                                {p.value}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      ) : (
                        <p className="text-[11px] italic text-[#7D859A]">
                          {conflict.teammateName} deleted this element.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Per-element action buttons */}
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setChoice(conflict.key, 'mine')}
                        className={cn(
                          'inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-[11px] font-medium transition-colors',
                          choice === 'mine'
                            ? 'border-indigo-400 bg-indigo-600 text-white'
                            : 'border-[#272C3D] bg-[#181C28] text-[#CBD2E1] hover:border-indigo-500/50',
                        )}
                      >
                        Keep mine
                      </button>
                      <button
                        type="button"
                        onClick={() => setChoice(conflict.key, 'theirs')}
                        className={cn(
                          'inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-[11px] font-medium transition-colors',
                          choice === 'theirs'
                            ? 'border-emerald-400 bg-emerald-600 text-white'
                            : 'border-[#272C3D] bg-[#181C28] text-[#CBD2E1] hover:border-emerald-500/50',
                        )}
                      >
                        Keep theirs
                      </button>
                      <button
                        type="button"
                        onClick={() => setChoice(conflict.key, 'merge')}
                        className={cn(
                          'inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-[11px] font-medium transition-colors',
                          choice === 'merge'
                            ? 'border-amber-400 bg-amber-600 text-white'
                            : 'border-[#272C3D] bg-[#181C28] text-[#CBD2E1] hover:border-amber-500/50',
                        )}
                      >
                        <GitMerge className="h-3 w-3" />
                        Merge both
                      </button>
                    </div>

                    {choice === 'merge' && conflict.overlappingProps.length > 0 && (
                      <span className="inline-flex items-center gap-1 rounded border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-200">
                        <Sparkles className="h-3 w-3" />
                        Overlapping ({conflict.overlappingProps.join(', ')}) → theirs
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right: Before / After Live Preview */}
          <div className="space-y-3 lg:col-span-5">
            <MiniBoardPreview
              title="Before (Base Snapshot when going offline)"
              items={beforeItems}
            />
            <MiniBoardPreview
              title="After (Live Final Preview)"
              items={afterItems}
              overlappingKeysById={overlappingKeysById}
            />

            {diff.autoMerged.length > 0 && (
              <div className="rounded-xl border border-[#222634] bg-[#131620] p-3">
                <div className="mb-1.5 text-[11px] font-semibold text-[#CBD2E1]">
                  Auto-merged non-conflicting changes ({diff.autoMerged.length})
                </div>
                <ul className="max-h-28 space-y-1 overflow-y-auto text-[11px] text-[#9CA3B8]">
                  {diff.autoMerged.map((item) => (
                    <li key={item.key} className="flex items-center justify-between">
                      <span className="truncate">
                        {item.action} {item.scope} ({item.id})
                      </span>
                      <span className="ml-2 shrink-0 rounded bg-[#1B1F2C] px-1.5 py-0.5 text-[10px] text-[#CBD2E1]">
                        {item.source}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[#212533] bg-[#131620] px-5 py-3">
          <p className="text-[11px] text-[#8A91A6]">
            Applying resolution creates &quot;Before merge&quot; and &quot;After merge&quot;
            version snapshots and syncs in a single transaction.
          </p>
          <div className="flex items-center gap-2">
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex h-8 items-center rounded-lg border border-[#2A3042] bg-[#171B26] px-3 text-xs font-medium text-[#CBD2E1] hover:bg-[#1F2433]"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              disabled={!allResolved}
              onClick={() => onApply(choices)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Check className="h-3.5 w-3.5" />
              Apply resolution
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
