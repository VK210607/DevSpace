import {
  AlertTriangle,
  Check,
  CheckCircle2,
  GitMerge,
  Layers,
  Maximize2,
  SlidersHorizontal,
  Sparkles,
  User,
  Users,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  applyResolution,
  snapshotToArrays,
  type ConflictDiffResult,
  type DocJsonSnapshot,
  type ElementConflict,
  type ResolutionChoices,
  type ResolutionMethod,
} from '../../collab/conflicts';
import type { StudioMode } from '../../types/canvas';
import { cn } from '../../utils/format';

interface ConflictResolutionModalProps {
  diff: ConflictDiffResult;
  offlineDurationLabel?: string;
  activeStudio?: StudioMode;
  onApply: (method: ResolutionMethod, choices: ResolutionChoices) => void;
  onCancelStayOffline: () => void;
}

interface PreviewItem {
  id: string;
  label: string;
  sublabel?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

const PROP_LABEL_MAP: Record<string, string> = {
  fillColor: 'colour',
  strokeColor: 'border',
  textColor: 'text colour',
  fill: 'colour',
  stroke: 'border',
  color: 'colour',
  x: 'position',
  y: 'position',
  x2: 'position',
  y2: 'position',
  width: 'size',
  height: 'size',
  text: 'text',
  title: 'title',
  body: 'body',
  subtext: 'subtext',
  notes: 'notes',
  fontSize: 'font size',
  borderRadius: 'radius',
  opacity: 'opacity',
};

function formatChangedPropLabels(props: string[]): string[] {
  const labels: string[] = [];
  const seen = new Set<string>();
  for (const p of props) {
    const label = PROP_LABEL_MAP[p] ?? p;
    if (!seen.has(label)) {
      seen.add(label);
      labels.push(label);
    }
  }
  return labels;
}

function extractPreviewItems(
  snapshot: DocJsonSnapshot,
  activeStudio: StudioMode,
): PreviewItem[] {
  const arrays = snapshotToArrays(snapshot);

  if (arrays.slides.length > 0) {
    return arrays.slides[0].elements.map((el) => ({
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

function SlideCanvasPreview({
  title,
  items,
  heightClass = 'h-64',
  zoom = 1,
  onZoomChange,
  highlightToneById,
  autoPickedById,
}: {
  title: string;
  items: PreviewItem[];
  heightClass?: string;
  zoom?: number;
  onZoomChange?: (next: number) => void;
  highlightToneById?: Map<string, 'mine' | 'theirs' | 'merged'>;
  autoPickedById?: Map<string, string[]>;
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
    <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
      <div className="flex items-center justify-between border-b border-slate-200 bg-white px-3 py-2">
        <span className="text-xs font-semibold text-slate-800">{title}</span>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-slate-500">
            {items.length} element{items.length === 1 ? '' : 's'}
          </span>
          {onZoomChange && (
            <div className="flex items-center gap-0.5 rounded-md border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => onZoomChange(Math.max(0.6, Number((zoom - 0.15).toFixed(2))))}
                title="Zoom out preview"
                className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <ZoomOut className="h-3 w-3" />
              </button>
              <span className="min-w-[34px] text-center text-[10px] font-medium text-slate-700">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => onZoomChange(Math.min(1.6, Number((zoom + 0.15).toFixed(2))))}
                title="Zoom in preview"
                className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <ZoomIn className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => onZoomChange(1)}
                title="Reset preview zoom"
                className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <Maximize2 className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>
      </div>

      <div
        className={cn(
          'relative w-full overflow-auto bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:16px_16px]',
          heightClass,
        )}
      >
        {items.length === 0 ? (
          <div className="flex h-full items-center justify-center text-xs text-slate-400">
            Empty slide / canvas
          </div>
        ) : (
          <div
            style={{
              transform: `scale(${zoom})`,
              transformOrigin: 'top left',
              width: `${100 / zoom}%`,
              height: `${100 / zoom}%`,
            }}
            className="relative min-h-full min-w-full transition-transform duration-150"
          >
            {items.map((item) => {
              const leftPct = ((item.x - bounds.minX) / bounds.width) * 100;
              const topPct = ((item.y - bounds.minY) / bounds.height) * 100;
              const widthPct = Math.max(
                12,
                (Math.max(80, item.width) / bounds.width) * 100,
              );
              const heightPct = Math.max(
                14,
                (Math.max(40, item.height) / bounds.height) * 100,
              );
              const autoPicked = autoPickedById?.get(item.id) ?? [];
              const tone =
                autoPicked.length > 0
                  ? 'merged'
                  : highlightToneById?.get(item.id);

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
                    'absolute flex flex-col justify-between overflow-hidden rounded-lg border px-2 py-1 text-[10px] shadow-sm transition-all duration-150',
                    tone === 'merged' &&
                      'border-amber-400 bg-amber-50 text-amber-950 ring-1 ring-amber-400/50',
                    tone === 'mine' &&
                      'border-indigo-400 bg-indigo-50 text-indigo-950 ring-1 ring-indigo-400/50',
                    tone === 'theirs' &&
                      'border-emerald-400 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-400/50',
                    !tone &&
                      'border-slate-300 bg-white text-slate-900',
                  )}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate font-semibold">{item.label}</span>
                    {autoPicked.length > 0 && (
                      <span className="shrink-0 rounded bg-amber-200 px-1 py-0.5 text-[8px] font-semibold text-amber-900">
                        auto-picked
                      </span>
                    )}
                  </div>
                  {item.sublabel && (
                    <div className="truncate text-[9px] text-slate-500">
                      {item.sublabel}
                    </div>
                  )}
                  {autoPicked.length > 0 && (
                    <div className="truncate text-[9px] text-amber-700">
                      {formatChangedPropLabels(autoPicked).join(', ')}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function ElementThumbnail({ conflict }: { conflict: ElementConflict }) {
  const sample = conflict.mine ?? conflict.theirs ?? conflict.base;
  const dims =
    sample && typeof sample.width === 'number' && typeof sample.height === 'number'
      ? `${Math.round(sample.width)}×${Math.round(sample.height)}`
      : conflict.scope;

  return (
    <div className="flex h-12 w-16 shrink-0 flex-col items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-1.5 text-center">
      <Layers className="mb-0.5 h-3.5 w-3.5 text-indigo-600" />
      <span className="w-full truncate text-[9px] font-medium text-slate-800">
        {conflict.label}
      </span>
      <span className="text-[8px] text-slate-500">{dims}</span>
    </div>
  );
}

export function ConflictResolutionModal({
  diff,
  offlineDurationLabel = 'a few moments',
  activeStudio = 'brainstorming',
  onApply,
  onCancelStayOffline,
}: ConflictResolutionModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  const [selectedMethod, setSelectedMethod] =
    useState<ResolutionMethod | null>(null);
  const [chosenSide, setChosenSide] = useState<'mine' | 'theirs' | null>(null);
  const [elementChoices, setElementChoices] = useState<
    Record<string, 'mine' | 'theirs'>
  >({});
  const [previewZoom, setPreviewZoom] = useState(1);

  const teammateName = diff.conflicts[0]?.teammateName ?? 'Teammate';
  const totalConflicts = diff.conflicts.length;

  const resolvedCount = useMemo(() => {
    if (!selectedMethod) return 0;
    if (selectedMethod === 'choose-one') {
      return chosenSide ? totalConflicts : 0;
    }
    if (selectedMethod === 'merge-both') {
      return totalConflicts;
    }
    return diff.conflicts.filter((c) => Boolean(elementChoices[c.key])).length;
  }, [selectedMethod, chosenSide, totalConflicts, diff.conflicts, elementChoices]);

  const canApply = useMemo(() => {
    if (!selectedMethod) return false;
    if (selectedMethod === 'choose-one') return chosenSide !== null;
    if (selectedMethod === 'merge-both') return true;
    return diff.conflicts.every((c) => Boolean(elementChoices[c.key]));
  }, [selectedMethod, chosenSide, diff.conflicts, elementChoices]);

  const disabledReason = useMemo(() => {
    if (!selectedMethod) {
      return 'Select one of the 3 resolution methods to continue.';
    }
    if (selectedMethod === 'choose-one' && !chosenSide) {
      return 'Choose either Your version or Teammate’s version.';
    }
    if (selectedMethod === 'pick-elements' && !canApply) {
      return `Resolve all remaining conflicts (${resolvedCount} of ${totalConflicts} resolved).`;
    }
    return undefined;
  }, [selectedMethod, chosenSide, canApply, resolvedCount, totalConflicts]);

  const mineFullSnapshot = useMemo(
    () => applyResolution(diff, 'choose-one', { side: 'mine' }),
    [diff],
  );
  const theirsFullSnapshot = useMemo(
    () => applyResolution(diff, 'choose-one', { side: 'theirs' }),
    [diff],
  );

  const finalSnapshot = useMemo(() => {
    if (!selectedMethod) return diff.mine;
    if (selectedMethod === 'choose-one') {
      return applyResolution(diff, 'choose-one', {
        side: chosenSide ?? 'mine',
      });
    }
    if (selectedMethod === 'merge-both') {
      return applyResolution(diff, 'merge-both', {});
    }
    return applyResolution(diff, 'pick-elements', { elementChoices });
  }, [diff, selectedMethod, chosenSide, elementChoices]);

  const minePreviewItems = useMemo(
    () => extractPreviewItems(mineFullSnapshot, activeStudio),
    [mineFullSnapshot, activeStudio],
  );
  const theirsPreviewItems = useMemo(
    () => extractPreviewItems(theirsFullSnapshot, activeStudio),
    [theirsFullSnapshot, activeStudio],
  );
  const finalPreviewItems = useMemo(
    () => extractPreviewItems(finalSnapshot, activeStudio),
    [finalSnapshot, activeStudio],
  );

  const autoPickedById = useMemo(() => {
    if (selectedMethod !== 'merge-both') return undefined;
    const map = new Map<string, string[]>();
    for (const c of diff.conflicts) {
      if (c.overlappingProps.length > 0) {
        const cleanId = c.id.includes('::') ? c.id.split('::')[1] : c.id;
        map.set(cleanId, c.overlappingProps);
      }
    }
    return map;
  }, [selectedMethod, diff.conflicts]);

  const highlightToneById = useMemo(() => {
    const map = new Map<string, 'mine' | 'theirs' | 'merged'>();
    for (const item of diff.autoMerged) {
      const cleanId = item.id.includes('::') ? item.id.split('::')[1] : item.id;
      map.set(cleanId, item.source === 'mine' ? 'mine' : item.source === 'theirs' ? 'theirs' : 'merged');
    }
    for (const c of diff.conflicts) {
      const cleanId = c.id.includes('::') ? c.id.split('::')[1] : c.id;
      if (selectedMethod === 'choose-one' && chosenSide) {
        map.set(cleanId, chosenSide);
      } else if (selectedMethod === 'merge-both') {
        map.set(cleanId, 'merged');
      } else if (selectedMethod === 'pick-elements' && elementChoices[c.key]) {
        map.set(cleanId, elementChoices[c.key]);
      }
    }
    return map;
  }, [diff.autoMerged, diff.conflicts, selectedMethod, chosenSide, elementChoices]);

  const handleSelectAllElements = (side: 'mine' | 'theirs') => {
    const next: Record<string, 'mine' | 'theirs'> = {};
    for (const c of diff.conflicts) {
      next[c.key] = side;
    }
    setElementChoices(next);
  };

  const handleApplyClick = () => {
    if (!selectedMethod || !canApply) return;
    if (selectedMethod === 'choose-one' && chosenSide) {
      onApply('choose-one', { side: chosenSide });
    } else if (selectedMethod === 'merge-both') {
      onApply('merge-both', {});
    } else if (selectedMethod === 'pick-elements') {
      onApply('pick-elements', { elementChoices });
    }
  };

  // Focus trap + Escape / Ctrl+Enter keyboard shortcuts
  useEffect(() => {
    const el = modalRef.current;
    if (!el) return;
    const focusables = el.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    focusables[0]?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancelStayOffline();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        if (canApply && selectedMethod) {
          e.preventDefault();
          if (selectedMethod === 'choose-one' && chosenSide) {
            onApply('choose-one', { side: chosenSide });
          } else if (selectedMethod === 'merge-both') {
            onApply('merge-both', {});
          } else if (selectedMethod === 'pick-elements') {
            onApply('pick-elements', { elementChoices });
          }
        }
        return;
      }
      if (e.key === 'Tab' && focusables.length > 0) {
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canApply, selectedMethod, chosenSide, elementChoices, onApply, onCancelStayOffline]);

  const progressPct =
    totalConflicts > 0 ? Math.round((resolvedCount / totalConflicts) * 100) : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="conflict-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-sm transition-opacity duration-200"
    >
      <div
        ref={modalRef}
        className="flex max-h-[90vh] w-full max-w-[1100px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl"
      >
        {/* Header with subtitle & progress bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-slate-50 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-300 bg-amber-50 text-amber-600">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h2 id="conflict-modal-title" className="text-sm font-semibold text-slate-900">
                Resolve conflicts
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                You were offline for {offlineDurationLabel}. {totalConflicts} element
                {totalConflicts === 1 ? ' was' : 's were'} changed by both you and{' '}
                <span className="font-semibold text-emerald-700">{teammateName}</span>.
              </p>
            </div>
          </div>

          <div className="flex min-w-[180px] flex-col items-end gap-1.5">
            <span className="text-xs font-medium text-slate-700">
              {resolvedCount} of {totalConflicts} resolved
            </span>
            <div className="h-1.5 w-44 overflow-hidden rounded-full bg-slate-200">
              <div
                style={{ width: `${progressPct}%` }}
                className="h-full rounded-full bg-indigo-600 transition-all duration-300"
              />
            </div>
          </div>
        </div>

        {/* Segmented Control: 3 Methods */}
        <div className="border-b border-slate-200 bg-slate-50/60 px-6 py-3">
          <div
            role="tablist"
            aria-label="Conflict resolution methods"
            className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-100 p-1 sm:grid-cols-3"
          >
            <button
              type="button"
              role="tab"
              aria-selected={selectedMethod === 'choose-one'}
              onClick={() => setSelectedMethod('choose-one')}
              className={cn(
                'flex items-start gap-2.5 rounded-lg px-3 py-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                selectedMethod === 'choose-one'
                  ? 'bg-white text-slate-900 shadow-sm ring-1 ring-indigo-500/40'
                  : 'text-slate-600 hover:bg-white/70 hover:text-slate-900',
              )}
            >
              <Users className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
              <div>
                <div className="text-xs font-semibold">Choose one side</div>
                <div className="text-[11px] text-slate-500">
                  Keep your full version or {teammateName}&apos;s.
                </div>
              </div>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={selectedMethod === 'merge-both'}
              onClick={() => setSelectedMethod('merge-both')}
              className={cn(
                'flex items-start gap-2.5 rounded-lg px-3 py-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                selectedMethod === 'merge-both'
                  ? 'bg-white text-slate-900 shadow-sm ring-1 ring-amber-500/50'
                  : 'text-slate-600 hover:bg-white/70 hover:text-slate-900',
              )}
            >
              <GitMerge className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <div className="text-xs font-semibold">Merge both</div>
                <div className="text-[11px] text-slate-500">
                  Combine non-overlapping edits &amp; 3-way merge text.
                </div>
              </div>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={selectedMethod === 'pick-elements'}
              onClick={() => setSelectedMethod('pick-elements')}
              className={cn(
                'flex items-start gap-2.5 rounded-lg px-3 py-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                selectedMethod === 'pick-elements'
                  ? 'bg-white text-slate-900 shadow-sm ring-1 ring-emerald-500/50'
                  : 'text-slate-600 hover:bg-white/70 hover:text-slate-900',
              )}
            >
              <SlidersHorizontal className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <div>
                <div className="text-xs font-semibold">Pick elements</div>
                <div className="text-[11px] text-slate-500">
                  Choose Mine or Theirs per element.
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* Two-column body: Left = Method options, Right = Sticky Final result preview */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 overflow-y-auto p-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            {!selectedMethod && (
              <div className="flex h-72 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center">
                <Sparkles className="mb-2 h-6 w-6 text-indigo-600" />
                <p className="text-xs font-semibold text-slate-800">
                  Choose a resolution method above
                </p>
                <p className="mt-1 max-w-sm text-[11px] text-slate-500">
                  {diff.autoMerged.length} non-conflicting change
                  {diff.autoMerged.length === 1 ? '' : 's'} will be kept automatically.
                </p>
              </div>
            )}

            {/* METHOD 1: Choose one side */}
            {selectedMethod === 'choose-one' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setChosenSide('mine')}
                  className={cn(
                    'flex flex-col gap-3 rounded-xl border p-3.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                    chosenSide === 'mine'
                      ? 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500/40'
                      : 'border-slate-200 bg-white hover:border-slate-300',
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700">
                      <User className="h-3.5 w-3.5" />
                      Your version
                    </span>
                    {chosenSide === 'mine' && (
                      <CheckCircle2 className="h-4 w-4 text-indigo-600" />
                    )}
                  </div>
                  <SlideCanvasPreview
                    title="With your changes"
                    items={minePreviewItems}
                    heightClass="h-48"
                  />
                </button>

                <button
                  type="button"
                  onClick={() => setChosenSide('theirs')}
                  className={cn(
                    'flex flex-col gap-3 rounded-xl border p-3.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500',
                    chosenSide === 'theirs'
                      ? 'border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500/40'
                      : 'border-slate-200 bg-white hover:border-slate-300',
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                      <Users className="h-3.5 w-3.5" />
                      Teammate&apos;s version ({teammateName})
                    </span>
                    {chosenSide === 'theirs' && (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    )}
                  </div>
                  <SlideCanvasPreview
                    title={`With ${teammateName}'s changes`}
                    items={theirsPreviewItems}
                    heightClass="h-48"
                  />
                </button>
              </div>
            )}

            {/* METHOD 2: Merge both */}
            {selectedMethod === 'merge-both' && (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-900">
                    What was merged
                  </h3>
                  <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800">
                    Overlapping fields auto-picked from {teammateName}
                  </span>
                </div>
                <ul className="space-y-2 text-xs">
                  {diff.autoMerged.map((item) => (
                    <li
                      key={item.key}
                      className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2"
                    >
                      <span className="text-slate-600">
                        {item.action} <span className="font-semibold text-slate-900">{item.id}</span>
                      </span>
                      <span
                        className={cn(
                          'rounded px-2 py-0.5 text-[10px] font-medium',
                          item.source === 'mine'
                            ? 'bg-indigo-100 text-indigo-700'
                            : 'bg-emerald-100 text-emerald-700',
                        )}
                      >
                        {item.source === 'mine' ? 'yours' : teammateName}
                      </span>
                    </li>
                  ))}
                  {diff.conflicts.map((c) => {
                    const mineLabels = formatChangedPropLabels(
                      c.changedPropsMine.filter((p) => !c.overlappingProps.includes(p)),
                    );
                    const theirLabels = formatChangedPropLabels(
                      c.changedPropsTheirs.filter((p) => !c.overlappingProps.includes(p)),
                    );
                    const overlapLabels = formatChangedPropLabels(c.overlappingProps);

                    return (
                      <li
                        key={c.key}
                        className="flex items-start gap-3 rounded-lg border border-slate-200 bg-white p-3"
                      >
                        <ElementThumbnail conflict={c} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between">
                            <span className="truncate font-semibold text-slate-900">
                              {c.label}
                            </span>
                            <span className="text-[10px] text-slate-500">
                              {c.kind}
                            </span>
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px]">
                            {mineLabels.length > 0 && (
                              <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-indigo-700">
                                yours: {mineLabels.join(', ')}
                              </span>
                            )}
                            {theirLabels.length > 0 && (
                              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-700">
                                {teammateName}: {theirLabels.join(', ')}
                              </span>
                            )}
                            {overlapLabels.length > 0 && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800">
                                auto-picked: {overlapLabels.join(', ')}
                              </span>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {/* METHOD 3: Pick elements */}
            {selectedMethod === 'pick-elements' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5">
                  <span className="text-xs font-medium text-slate-700">
                    Select a version for each conflicting element
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleSelectAllElements('mine')}
                      className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                      Select all mine
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectAllElements('theirs')}
                      className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                    >
                      Select all theirs
                    </button>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {diff.conflicts.map((conflict) => {
                    const choice = elementChoices[conflict.key];
                    const changedLabels = formatChangedPropLabels([
                      ...conflict.changedPropsMine,
                      ...conflict.changedPropsTheirs,
                    ]);

                    return (
                      <div
                        key={conflict.key}
                        className="rounded-xl border border-slate-200 bg-white p-3"
                      >
                        <div className="mb-2.5 flex items-center gap-3">
                          <ElementThumbnail conflict={conflict} />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-semibold text-slate-900">
                              {conflict.label}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1">
                              {changedLabels.length > 0 && (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                                  changed: {changedLabels.join(', ')}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setElementChoices((prev) => ({
                                ...prev,
                                [conflict.key]: 'mine',
                              }))
                            }
                            className={cn(
                              'flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                              choice === 'mine'
                                ? 'border-indigo-500 bg-indigo-50 text-indigo-900'
                                : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:text-slate-900',
                            )}
                          >
                            <span>Mine</span>
                            {choice === 'mine' && (
                              <Check className="h-3.5 w-3.5 text-indigo-600" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setElementChoices((prev) => ({
                                ...prev,
                                [conflict.key]: 'theirs',
                              }))
                            }
                            className={cn(
                              'flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500',
                              choice === 'theirs'
                                ? 'border-emerald-500 bg-emerald-50 text-emerald-900'
                                : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:text-slate-900',
                            )}
                          >
                            <span>Theirs ({teammateName})</span>
                            {choice === 'theirs' && (
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Right: Sticky Final Result Live Preview + Color Legend */}
          <div className="lg:col-span-5">
            <div className="sticky top-0 space-y-3">
              <SlideCanvasPreview
                title="Final result"
                items={finalPreviewItems}
                heightClass="h-72"
                zoom={previewZoom}
                onZoomChange={setPreviewZoom}
                highlightToneById={highlightToneById}
                autoPickedById={autoPickedById}
              />

              {/* Color Legend */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-medium text-indigo-700">
                  <span className="h-2 w-2 rounded-full bg-indigo-500" />
                  Mine
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  {teammateName}&apos;s
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                  <span className="h-2 w-2 rounded-full bg-amber-500" />
                  Auto-merged
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <button
            type="button"
            onClick={onCancelStayOffline}
            className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            Cancel (stay offline)
          </button>

          <div className="flex items-center gap-3">
            <span className="hidden text-[11px] text-slate-500 sm:inline">
              Esc = cancel, Ctrl+Enter = apply
            </span>
            <span title={disabledReason}>
              <button
                type="button"
                disabled={!canApply}
                onClick={handleApplyClick}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Check className="h-3.5 w-3.5" />
                Apply and sync
              </button>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
