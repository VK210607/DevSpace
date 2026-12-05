import {
  ArrowLeft,
  Boxes,
  Download,
  History,
  Lightbulb,
  PanelRightClose,
  PanelRightOpen,
  Radio,
  Redo2,
  Share2,
  Undo2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { VersionHistorySnapshot } from '../../collaboration/offlineStorage';
import type { Project } from '../../types';
import type { StudioMode } from '../../types/canvas';
import { cn } from '../../utils/format';
import { AvatarStack } from '../ui/AvatarStack';
import { DevStudioLogo } from '../ui/Logo';

interface WorkspaceTopBarProps {
  project: Project;
  activeStudio: StudioMode;
  onChangeStudio: (studio: StudioMode) => void;
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  onUndo: () => void;
  onRedo: () => void;
  isOnline: boolean;
  simulatedOffline: boolean;
  onToggleSimulatedOffline: () => void;
  simulatingTeam: boolean;
  onToggleSimulatingTeam: () => void;
  rightPanelOpen: boolean;
  onToggleRightPanel: () => void;
  onOpenShare: () => void;
  onExportJson: () => void;
  versionSnapshots?: VersionHistorySnapshot[];
  pendingChangesCount?: number;
  onlineCollaborators?: Array<{ userId: string; username: string; cursorColor: string }>;
  onSimulateConflict?: () => void;
}

export function WorkspaceTopBar({
  project,
  activeStudio,
  onChangeStudio,
  canUndo,
  canRedo,
  undoCount,
  onUndo,
  onRedo,
  isOnline,
  simulatedOffline: _simulatedOffline,
  onToggleSimulatedOffline,
  simulatingTeam,
  onToggleSimulatingTeam,
  rightPanelOpen,
  onToggleRightPanel,
  onOpenShare,
  onExportJson,
  versionSnapshots = [],
  pendingChangesCount = 0,
  onlineCollaborators = [],
  onSimulateConflict,
}: WorkspaceTopBarProps) {
  const [historyOpen, setHistoryOpen] = useState(false);
  return (
    <header className="z-30 flex h-13 shrink-0 items-center justify-between gap-3 border-b border-[#212533] bg-[#0F1117] px-3 sm:px-4">
      {/* Left: Back + Brand + Project Name */}
      <div className="flex min-w-0 items-center gap-2.5">
        <Link
          to="/"
          title="Back to Dashboard"
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#262A38] bg-[#151822] px-2.5 text-xs font-medium text-[#CBD2E1] transition-colors hover:border-[#343A4E] hover:bg-[#1B1F2C] hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Dashboard</span>
        </Link>

        <div className="hidden h-4 w-px bg-[#242836] sm:block" />

        <div className="flex min-w-0 items-center gap-2">
          <DevStudioLogo className="hidden h-5 w-5 shrink-0 sm:block" />
          <div className="min-w-0">
            <h1 className="truncate text-xs font-semibold text-[#F1F3F9] sm:text-[13px]">
              {project.name}
            </h1>
          </div>
        </div>
      </div>

      {/* Center: Studio Switcher */}
      <div
        role="tablist"
        aria-label="Design studio switcher"
        className="flex items-center rounded-lg border border-[#252938] bg-[#141720] p-0.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeStudio === 'brainstorming'}
          onClick={() => onChangeStudio('brainstorming')}
          className={cn(
            'inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors',
            activeStudio === 'brainstorming'
              ? 'bg-amber-500/15 text-amber-200 shadow-[inset_0_0_0_1px_rgba(245,158,11,0.35)]'
              : 'text-[#8F96AB] hover:text-[#E2E6F0]',
          )}
        >
          <Lightbulb className="h-3.5 w-3.5" />
          <span>Brainstorm</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeStudio === 'architecture'}
          onClick={() => onChangeStudio('architecture')}
          className={cn(
            'inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors',
            activeStudio === 'architecture'
              ? 'bg-indigo-500/20 text-indigo-200 shadow-[inset_0_0_0_1px_rgba(99,102,241,0.4)]'
              : 'text-[#8F96AB] hover:text-[#E2E6F0]',
          )}
        >
          <Boxes className="h-3.5 w-3.5" />
          <span>Architecture</span>
        </button>
      </div>

      {/* Right: Undo/Redo, Live Team Sim, Offline Toggle, Collaborators, Share, Panel */}
      <div className="flex items-center gap-1.5 sm:gap-2">
        {/* Personal Undo / Redo */}
        <div className="hidden items-center rounded-lg border border-[#242836] bg-[#141720] p-0.5 md:flex">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            title={`Personal Undo (Ctrl+Z) — ${undoCount} personal action(s)`}
            className="flex h-6.5 w-7 items-center justify-center rounded text-[#CBD2E1] transition-colors hover:bg-[#1E2230] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            title="Personal Redo (Ctrl+Shift+Z)"
            className="flex h-6.5 w-7 items-center justify-center rounded text-[#CBD2E1] transition-colors hover:bg-[#1E2230] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Live Team Simulation Toggle (DEV only) */}
        {import.meta.env.DEV && (
          <button
            type="button"
            onClick={onToggleSimulatingTeam}
            title="Dev-only: Toggle simulated live collaborator cursors"
            className={cn(
              'hidden h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium transition-colors lg:inline-flex',
              simulatingTeam
                ? 'border-violet-500/45 bg-violet-500/15 text-violet-200'
                : 'border-[#262A38] bg-[#151822] text-[#9CA3B8] hover:border-[#343A4E] hover:text-white',
            )}
          >
            <Radio
              className={cn(
                'h-3 w-3',
                simulatingTeam && 'animate-pulse text-violet-400',
              )}
            />
            <span>{simulatingTeam ? 'Live Team On' : 'Sim Team'}</span>
          </button>
        )}

        {/* Dev-only Simulate Conflict Button */}
        {import.meta.env.DEV && onSimulateConflict && (
          <button
            type="button"
            onClick={onSimulateConflict}
            title="Dev-only: open Conflict Resolution modal with a simulated conflict"
            className="hidden h-8 items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 text-[11px] font-medium text-amber-200 transition-colors hover:bg-amber-500/20 lg:inline-flex"
          >
            <span>Simulate conflict</span>
          </button>
        )}

        <div className="hidden h-4 w-px bg-[#242836] sm:block" />

        {/* Sync Status Pill */}
        <button
          type="button"
          onClick={onToggleSimulatedOffline}
          title={
            isOnline
              ? 'Online — click to go offline and edit locally'
              : 'Offline — click to reconnect and sync changes'
          }
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400',
            isOnline
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/15'
              : 'border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/20',
          )}
        >
          {isOnline ? (
            <>
              <Wifi className="h-3.5 w-3.5 text-emerald-400" />
              <span>Online</span>
            </>
          ) : (
            <>
              <WifiOff className="h-3.5 w-3.5 text-amber-400" />
              <span>
                Offline
                {pendingChangesCount > 0
                  ? ` - ${pendingChangesCount} pending ${pendingChangesCount === 1 ? 'change' : 'changes'}`
                  : ''}
              </span>
            </>
          )}
        </button>

        {/* Live Collaborator Avatars with Presence Dots */}
        {onlineCollaborators.length > 0 ? (
          <div className="hidden items-center -space-x-1.5 xl:flex">
            {onlineCollaborators.slice(0, 4).map((c) => (
              <div
                key={c.userId}
                title={`${c.username} (online)`}
                className="relative flex h-7 w-7 items-center justify-center rounded-full border-2 border-[#0F1117] text-[10px] font-semibold text-white"
                style={{ backgroundColor: c.cursorColor || '#6366F1' }}
              >
                {c.username.slice(0, 2).toUpperCase()}
                <span className="absolute -right-0.5 -bottom-0.5 h-2 w-2 rounded-full border border-[#0F1117] bg-emerald-400" />
              </div>
            ))}
          </div>
        ) : (
          <div className="hidden xl:block">
            <AvatarStack collaborators={project.collaborators} maxVisible={3} />
          </div>
        )}

        <div className="hidden h-4 w-px bg-[#242836] sm:block" />

        {/* Version History */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setHistoryOpen((v) => !v)}
            title="Version history snapshots"
            className="hidden h-8 items-center gap-1.5 rounded-lg border border-[#262A38] bg-[#151822] px-2.5 text-xs font-medium text-[#CBD2E1] transition-colors hover:border-[#343A4E] hover:bg-[#1B1F2C] sm:inline-flex"
          >
            <History className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">History</span>
            {versionSnapshots.length > 0 && (
              <span className="rounded bg-indigo-500/20 px-1 text-[10px] text-indigo-300">
                {versionSnapshots.length}
              </span>
            )}
          </button>
          {historyOpen && (
            <div className="absolute top-10 right-0 z-50 w-64 rounded-xl border border-[#272C3D] bg-[#131620] p-2.5 shadow-2xl">
              <div className="mb-1.5 text-[11px] font-semibold text-[#E2E6F0]">
                Version History
              </div>
              {versionSnapshots.length === 0 ? (
                <p className="text-[11px] text-[#7D859A]">
                  No merge snapshots yet.
                </p>
              ) : (
                <ul className="max-h-48 space-y-1.5 overflow-y-auto">
                  {versionSnapshots.map((snap) => (
                    <li
                      key={snap.id}
                      className="rounded-lg border border-[#212533] bg-[#0D1017] px-2.5 py-1.5 text-[11px]"
                    >
                      <div className="font-medium text-indigo-200">
                        {snap.label}
                      </div>
                      <div className="text-[10px] text-[#7D859A]">
                        {new Date(snap.createdAt).toLocaleTimeString()}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className="hidden xl:block">
          <AvatarStack collaborators={project.collaborators} maxVisible={3} />
        </div>

        <button
          type="button"
          onClick={onExportJson}
          title="Export workspace JSON"
          className="hidden h-8 items-center gap-1.5 rounded-lg border border-[#262A38] bg-[#151822] px-2.5 text-xs font-medium text-[#CBD2E1] transition-colors hover:border-[#343A4E] hover:bg-[#1B1F2C] sm:inline-flex"
        >
          <Download className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">Export</span>
        </button>

        <button
          type="button"
          onClick={onOpenShare}
          title="Copy invite link"
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 text-xs font-medium text-white shadow-sm transition-colors hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <Share2 className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Share</span>
        </button>

        <button
          type="button"
          onClick={onToggleRightPanel}
          title={rightPanelOpen ? 'Hide side panel' : 'Show side panel'}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#262A38] bg-[#151822] text-[#9CA3B8] transition-colors hover:border-[#343A4E] hover:text-white"
        >
          {rightPanelOpen ? (
            <PanelRightClose className="h-4 w-4" />
          ) : (
            <PanelRightOpen className="h-4 w-4" />
          )}
        </button>
      </div>
    </header>
  );
}
