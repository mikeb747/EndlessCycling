import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  FileUp,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  BUILTIN_WORKOUTS,
  cloneWorkoutForEditing,
  createStarterCustomWorkout,
  normalizeWorkoutBlock,
  parseWorkoutFile,
  type WorkoutParseResult,
} from '../game/workoutLibrary';
import {
  buildWorkoutRouteProfile,
  DEFAULT_WORKOUT_PATH_LAYOUT,
  ftpPercentToWorkoutGrade,
  WORKOUT_ZONE_COLORS,
  type WorkoutBlockSpec,
  type WorkoutBlockType,
  type WorkoutDefinition,
} from '../game/workoutRoute';
import {
  riderProfileToPowerBalanceConfig,
  type RiderProfileSettings,
} from '../game/riderProfile';
import { WorkoutProfileChart } from './WorkoutProfileChart';

type ManagerTab = 'library' | 'import' | 'editor';

interface WorkoutManagerModalProps {
  activeWorkoutId: string;
  customWorkouts: WorkoutDefinition[];
  riderProfile: RiderProfileSettings;
  isMidRide: boolean;
  onSelectWorkout: (workout: WorkoutDefinition) => void;
  onSaveCustomWorkout: (workout: WorkoutDefinition, loadImmediately: boolean) => void;
  onDeleteCustomWorkout: (workoutId: string) => void;
  onClose: () => void;
}

function formatDurationHm(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remM = mins % 60;
    return `${hrs}h ${remM}m`;
  }
  if (rem === 0) return `${mins}m`;
  return `${mins}m ${rem}s`;
}

function makeBlockId(): string {
  return `blk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export const WorkoutManagerModal: React.FC<WorkoutManagerModalProps> = ({
  activeWorkoutId,
  customWorkouts,
  riderProfile,
  isMidRide,
  onSelectWorkout,
  onSaveCustomWorkout,
  onDeleteCustomWorkout,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<ManagerTab>('library');
  const [importDragActive, setImportDragActive] = useState(false);
  const [importFileName, setImportFileName] = useState<string>('');
  const [importResult, setImportResult] = useState<WorkoutParseResult | null>(null);
  const [importNameOverride, setImportNameOverride] = useState<string>('');
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteContent, setPasteContent] = useState('');
  const [pasteFormat, setPasteFormat] = useState<'zwo' | 'mrc' | 'erg'>('zwo');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [draft, setDraft] = useState<WorkoutDefinition>(() => createStarterCustomWorkout());

  const physicsConfig = useMemo(
    () => riderProfileToPowerBalanceConfig(riderProfile),
    [riderProfile]
  );

  // Close on Escape unless inside an input
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [onClose]);

  const allLibraryWorkouts = useMemo(
    () => [...BUILTIN_WORKOUTS, ...customWorkouts],
    [customWorkouts]
  );

  const trainerDifficulty = riderProfile.trainerDifficultyPct / 100;

  // Compute Martin et al. route stats for every library entry at the active Rider Profile FTP & Trainer Difficulty
  const librarySummaries = useMemo(() => {
    return allLibraryWorkouts.map((w) => ({
      workout: w,
      profile: buildWorkoutRouteProfile(
        riderProfile.ftpWatts,
        physicsConfig,
        w,
        trainerDifficulty
      ),
    }));
  }, [allLibraryWorkouts, riderProfile.ftpWatts, physicsConfig, trainerDifficulty]);

  // Live route preview for the Quick Editor draft
  const editorPreview = useMemo(() => {
    const normalizedBlocks =
      draft.blocks.length > 0
        ? draft.blocks.map((b, i) => normalizeWorkoutBlock(b, i))
        : createStarterCustomWorkout().blocks;
    const normalizedDraft: WorkoutDefinition = {
      ...draft,
      blocks: normalizedBlocks,
    };
    return {
      workout: normalizedDraft,
      profile: buildWorkoutRouteProfile(
        riderProfile.ftpWatts,
        physicsConfig,
        normalizedDraft,
        trainerDifficulty
      ),
    };
  }, [draft, riderProfile.ftpWatts, physicsConfig, trainerDifficulty]);

  // Live route preview for parsed import
  const importedPreview = useMemo(() => {
    if (!importResult || !importResult.ok) return null;
    const namedWorkout: WorkoutDefinition = {
      ...importResult.workout,
      name: importNameOverride.trim() || importResult.workout.name,
    };
    return {
      workout: namedWorkout,
      profile: buildWorkoutRouteProfile(
        riderProfile.ftpWatts,
        physicsConfig,
        namedWorkout,
        trainerDifficulty
      ),
    };
  }, [importResult, importNameOverride, riderProfile.ftpWatts, physicsConfig, trainerDifficulty]);

  const handleParseText = (fileName: string, content: string) => {
    setImportFileName(fileName);
    const parsed = parseWorkoutFile(fileName, content, riderProfile.ftpWatts);
    setImportResult(parsed);
    if (parsed.ok) {
      setImportNameOverride(parsed.workout.name);
    } else {
      setImportNameOverride('');
    }
  };

  const handleFilePicked = (file: File | null | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      handleParseText(file.name, text);
    };
    reader.onerror = () => {
      setImportResult({ ok: false, error: 'Could not read the selected file.' });
    };
    reader.readAsText(file);
  };

  const handleOpenInEditor = (sourceWorkout: WorkoutDefinition) => {
    setDraft(cloneWorkoutForEditing(sourceWorkout));
    setActiveTab('editor');
  };

  const updateDraftBlock = (index: number, patch: Partial<WorkoutBlockSpec>) => {
    setDraft((prev) => {
      const nextBlocks = prev.blocks.map((blk, i) => {
        if (i !== index) return blk;
        const merged: WorkoutBlockSpec = { ...blk, ...patch, title: undefined };
        if (merged.type === 'steady') {
          merged.endFtpPct = merged.startFtpPct;
          merged.label = `Steady ${Math.round(merged.startFtpPct)}%`;
        } else if (merged.type === 'ramp') {
          merged.label = `Ramp ${Math.round(merged.startFtpPct)}→${Math.round(merged.endFtpPct)}%`;
        } else if (merged.type === 'intervals') {
          merged.endFtpPct = merged.startFtpPct;
          merged.repeat = merged.repeat ?? 4;
          merged.offDurationSec = merged.offDurationSec ?? 30;
          merged.offFtpPct = merged.offFtpPct ?? 50;
          merged.label = `On ${Math.round(merged.startFtpPct)}%`;
          merged.offLabel = `Off ${Math.round(merged.offFtpPct)}%`;
        }
        return merged;
      });
      return { ...prev, blocks: nextBlocks };
    });
  };

  const addDraftBlock = (type: WorkoutBlockType) => {
    const newBlock: WorkoutBlockSpec =
      type === 'steady'
        ? {
            id: makeBlockId(),
            type: 'steady',
            label: 'Steady 85%',
            durationSec: 180,
            startFtpPct: 85,
            endFtpPct: 85,
          }
        : type === 'ramp'
          ? {
              id: makeBlockId(),
              type: 'ramp',
              label: 'Ramp 55→85%',
              durationSec: 180,
              startFtpPct: 55,
              endFtpPct: 85,
            }
          : {
              id: makeBlockId(),
              type: 'intervals',
              label: 'On 115%',
              durationSec: 30,
              startFtpPct: 115,
              endFtpPct: 115,
              repeat: 6,
              offDurationSec: 30,
              offFtpPct: 50,
              offLabel: 'Off 50%',
            };
    setDraft((prev) => ({ ...prev, blocks: [...prev.blocks, newBlock] }));
  };

  const moveDraftBlock = (index: number, delta: -1 | 1) => {
    setDraft((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.blocks.length) return prev;
      const next = [...prev.blocks];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return { ...prev, blocks: next };
    });
  };

  const duplicateDraftBlock = (index: number) => {
    setDraft((prev) => {
      const src = prev.blocks[index];
      if (!src) return prev;
      const copy: WorkoutBlockSpec = { ...src, id: makeBlockId() };
      const next = [...prev.blocks];
      next.splice(index + 1, 0, copy);
      return { ...prev, blocks: next };
    });
  };

  const removeDraftBlock = (index: number) => {
    setDraft((prev) => {
      if (prev.blocks.length <= 1) return prev;
      return { ...prev, blocks: prev.blocks.filter((_, i) => i !== index) };
    });
  };

  const handleSaveEditorWorkout = (loadImmediately: boolean) => {
    const cleanWorkout: WorkoutDefinition = {
      ...editorPreview.workout,
      name: draft.name.trim() || 'Custom Workout',
      description:
        draft.description.trim() ||
        `${editorPreview.workout.blocks.length} custom blocks (${formatDurationHm(editorPreview.profile.totalDurationSec)}).`,
      pathLayout: DEFAULT_WORKOUT_PATH_LAYOUT,
    };
    onSaveCustomWorkout(cleanWorkout, loadImmediately);
    if (!loadImmediately) {
      setActiveTab('library');
    }
  };

  const handleSaveImportedWorkout = (loadImmediately: boolean) => {
    if (!importedPreview) return;
    onSaveCustomWorkout(importedPreview.workout, loadImmediately);
    if (!loadImmediately) {
      setActiveTab('library');
    }
  };

  return (
    <div
      data-testid="workout-manager-modal"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[rgba(10,18,14,0.72)] p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workout-manager-title"
    >
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl bg-[#18241d] border border-[rgba(246,243,232,0.22)] shadow-[0_22px_56px_rgba(0,0,0,0.62)] text-[#f6f3e8] overflow-hidden">
        {/* Header */}
        <div className="shrink-0 flex items-start justify-between gap-4 px-5 pt-4 pb-3 border-b border-[rgba(246,243,232,0.12)]">
          <div>
            <h2
              id="workout-manager-title"
              className="font-display text-xl sm:text-2xl font-bold text-[#f6f3e8]"
            >
              Workouts &amp; Route Builder
            </h2>
            <p className="mt-0.5 text-xs text-[#a9baad]">
              {isMidRide
                ? `Active FTP ${riderProfile.ftpWatts}W · Loading a workout keeps your ride distance & stats and builds the new road ahead`
                : `Active FTP ${riderProfile.ftpWatts}W · Road gradients auto-scale from Z1 (0%) to Z5+ (25%) using Martin et al. physics`}
            </p>
          </div>
          <button
            type="button"
            data-testid="workout-manager-close"
            aria-label="Close Workout Manager"
            onClick={(e) => {
              e.currentTarget.blur();
              onClose();
            }}
            className="h-8 w-8 rounded-lg flex items-center justify-center bg-[rgba(246,243,232,0.08)] hover:bg-[rgba(246,243,232,0.16)] text-[#dce5de] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="shrink-0 px-5 pt-3 pb-2.5 flex items-center justify-between gap-3 border-b border-[rgba(246,243,232,0.1)]">
          <div
            role="tablist"
            aria-label="Workout Manager Tabs"
            className="inline-flex items-center gap-1 rounded-xl bg-[#111b15] p-1 border border-[rgba(246,243,232,0.1)]"
          >
            {(
              [
                { id: 'library', label: `Library (${allLibraryWorkouts.length})` },
                { id: 'import', label: 'Import (.ZWO / .ERG)' },
                { id: 'editor', label: 'Quick Editor' },
              ] as const
            ).map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  data-testid={`workout-tab-${tab.id}`}
                  aria-selected={selected}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setActiveTab(tab.id);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    selected
                      ? 'bg-[#e9b44c] text-[#16221b]'
                      : 'text-[#c9d6cc] hover:bg-[rgba(246,243,232,0.08)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="hidden sm:flex items-center gap-2 text-[11px] font-mono-num text-[#9fb2a3] whitespace-nowrap">
            <span>Z1 0%</span>
            <span aria-hidden="true">·</span>
            <span>Z2 4%</span>
            <span aria-hidden="true">·</span>
            <span>Z3 8%</span>
            <span aria-hidden="true">·</span>
            <span>Z4 15%</span>
            <span aria-hidden="true">·</span>
            <span>Z5+ 25%</span>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {activeTab === 'library' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {librarySummaries.map(({ workout, profile }) => {
                const isActive = workout.id === activeWorkoutId;
                return (
                  <div
                    key={workout.id}
                    data-testid={`workout-card-${workout.id}`}
                    className={`rounded-xl p-3.5 border transition-colors flex flex-col justify-between gap-2.5 ${
                      isActive
                        ? 'bg-[#1f3127] border-[#e9b44c]'
                        : 'bg-[#121d17] border-[rgba(246,243,232,0.12)] hover:border-[rgba(246,243,232,0.26)]'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <h3 className="text-sm font-bold text-[#f6f3e8] truncate">
                              {workout.name}
                            </h3>
                          </div>
                          <p className="mt-0.5 text-[11px] text-[#9eb0a2] whitespace-nowrap truncate">
                            {workout.category} ·{' '}
                            {workout.source === 'builtin'
                              ? 'Built-in'
                              : workout.source === 'imported'
                                ? 'Imported'
                                : 'Custom'}
                            {isActive ? ' · Active' : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            title="Edit a copy in Quick Editor"
                            aria-label={`Edit ${workout.name}`}
                            onClick={(e) => {
                              e.currentTarget.blur();
                              handleOpenInEditor(workout);
                            }}
                            className="h-7 w-7 rounded-md bg-[rgba(246,243,232,0.06)] hover:bg-[rgba(246,243,232,0.14)] text-[#c9d6cc] flex items-center justify-center cursor-pointer transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          {workout.source !== 'builtin' && (
                            <button
                              type="button"
                              title="Delete saved workout"
                              aria-label={`Delete ${workout.name}`}
                              onClick={(e) => {
                                e.currentTarget.blur();
                                onDeleteCustomWorkout(workout.id);
                              }}
                              className="h-7 w-7 rounded-md bg-[rgba(240,122,106,0.12)] hover:bg-[rgba(240,122,106,0.24)] text-[#f2a094] flex items-center justify-center cursor-pointer transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="mt-2.5">
                        <WorkoutProfileChart workout={workout} height={46} />
                      </div>

                      <div className="mt-2 flex items-center gap-1.5 text-[11px] font-mono-num text-[#d5dfd7] whitespace-nowrap">
                        <span>{formatDurationHm(profile.totalDurationSec)}</span>
                        <span aria-hidden="true" className="text-[#697c6e]">·</span>
                        <span>{(profile.totalDistanceM / 1000).toFixed(1)} km</span>
                        <span aria-hidden="true" className="text-[#697c6e]">·</span>
                        <span>{profile.avgSpeedKmh.toFixed(1)} km/h</span>
                        <span aria-hidden="true" className="text-[#697c6e]">·</span>
                        <span className="text-[#e9b44c]">
                          +{Math.round(profile.totalElevationGainM)} m
                        </span>
                      </div>

                      <p className="mt-1 text-[11px] text-[#9eb0a2] line-clamp-2 leading-relaxed">
                        {workout.description}
                      </p>
                    </div>

                    <button
                      type="button"
                      data-testid={`workout-load-${workout.id}`}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onSelectWorkout(workout);
                      }}
                      className={`w-full py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        isActive
                          ? 'bg-[#e9b44c] hover:bg-[#f0c05e] text-[#16221b]'
                          : 'bg-[#23372c] hover:bg-[#e9b44c] text-[#f6f3e8] hover:text-[#16221b] border border-[rgba(246,243,232,0.14)]'
                      }`}
                    >
                      {isMidRide
                        ? isActive
                          ? 'Restart This Workout Ahead'
                          : 'Load Workout & Build Road Ahead'
                        : isActive
                          ? 'Active Workout · Ready'
                          : 'Select & Build Road'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {activeTab === 'import' && (
            <div className="flex flex-col gap-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setImportDragActive(true);
                }}
                onDragLeave={() => setImportDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setImportDragActive(false);
                  const file = e.dataTransfer.files?.[0];
                  handleFilePicked(file);
                }}
                className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
                  importDragActive
                    ? 'border-[#e9b44c] bg-[#1e2f25]'
                    : 'border-[rgba(246,243,232,0.2)] bg-[#111b15]'
                }`}
              >
                <FileUp className="w-7 h-7 mx-auto text-[#e9b44c]" aria-hidden="true" />
                <p className="mt-2 text-sm font-semibold text-[#f6f3e8]">
                  Drop a .ZWO, .ERG, or .MRC workout file here
                </p>
                <p className="mt-1 text-xs text-[#9eb0a2]">
                  Zwift XML (.zwo), % FTP (.mrc), and absolute-wattage (.erg) files are parsed locally in your browser.
                </p>
                <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".zwo,.erg,.mrc,.xml,.txt"
                    data-testid="workout-file-input"
                    className="hidden"
                    onChange={(e) => {
                      handleFilePicked(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      fileInputRef.current?.click();
                    }}
                    className="px-4 py-2 rounded-lg bg-[#e9b44c] hover:bg-[#f0c05e] text-[#16221b] text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors"
                  >
                    Choose Workout File
                  </button>
                  <button
                    type="button"
                    data-testid="workout-paste-toggle"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      setPasteOpen((prev) => !prev);
                    }}
                    className="px-3.5 py-2 rounded-lg bg-[#203229] hover:bg-[#2a4236] text-[#dce5de] text-xs font-semibold border border-[rgba(246,243,232,0.14)] cursor-pointer whitespace-nowrap transition-colors"
                  >
                    {pasteOpen ? 'Hide Text Paste' : 'Paste ZWO / MRC Text'}
                  </button>
                </div>
              </div>

              {pasteOpen && (
                <div className="rounded-xl bg-[#111b15] border border-[rgba(246,243,232,0.12)] p-3.5 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#d5dfd7]">
                      Paste raw workout text
                    </span>
                    <div className="flex items-center gap-1">
                      {(['zwo', 'mrc', 'erg'] as const).map((fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => setPasteFormat(fmt)}
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold uppercase cursor-pointer ${
                            pasteFormat === fmt
                              ? 'bg-[#e9b44c] text-[#16221b]'
                              : 'text-[#a9baad] hover:bg-[rgba(246,243,232,0.08)]'
                          }`}
                        >
                          .{fmt}
                        </button>
                      ))}
                    </div>
                  </div>
                  <textarea
                    data-testid="workout-paste-textarea"
                    rows={5}
                    value={pasteContent}
                    onChange={(e) => setPasteContent(e.target.value)}
                    placeholder="Paste <workout_file> XML (.zwo) or [COURSE DATA] (.mrc / .erg) content here..."
                    className="w-full rounded-lg bg-[#0c1410] border border-[rgba(246,243,232,0.16)] px-3 py-2 text-xs font-mono text-[#e8efe9] placeholder:text-[#66786b] focus:outline-none focus:border-[#e9b44c]"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      data-testid="workout-parse-paste-btn"
                      onClick={() =>
                        handleParseText(`pasted.${pasteFormat}`, pasteContent)
                      }
                      className="px-3.5 py-1.5 rounded-lg bg-[#24392e] hover:bg-[#2f493b] text-[#f6f3e8] text-xs font-semibold border border-[rgba(246,243,232,0.16)] cursor-pointer whitespace-nowrap"
                    >
                      Parse Workout
                    </button>
                  </div>
                </div>
              )}

              {importResult && !importResult.ok && (
                <div
                  role="alert"
                  data-testid="workout-import-error"
                  className="rounded-xl bg-[rgba(145,48,42,0.28)] border border-[rgba(240,122,106,0.45)] px-4 py-3 text-xs text-[#f7c8c0]"
                >
                  {importResult.error}
                </div>
              )}

              {importResult && importResult.ok && importedPreview && (
                <div
                  data-testid="workout-import-preview"
                  className="rounded-xl bg-[#121d17] border border-[#e9b44c] p-4 flex flex-col gap-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex-1 min-w-[200px]">
                      <label
                        htmlFor="imported-workout-name"
                        className="block text-[11px] font-semibold tracking-wider text-[#9db0a2] mb-1"
                      >
                        WORKOUT NAME ({importResult.format.toUpperCase()} · {importFileName})
                      </label>
                      <input
                        id="imported-workout-name"
                        type="text"
                        value={importNameOverride}
                        onChange={(e) => setImportNameOverride(e.target.value)}
                        className="w-full rounded-lg bg-[#0c1410] border border-[rgba(246,243,232,0.18)] px-3 py-1.5 text-sm font-semibold text-[#f6f3e8] focus:outline-none focus:border-[#e9b44c]"
                      />
                    </div>
                  </div>

                  <WorkoutProfileChart workout={importedPreview.workout} height={64} />

                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono-num text-[#d9e4dc]">
                    <span>{formatDurationHm(importedPreview.profile.totalDurationSec)}</span>
                    <span aria-hidden="true" className="text-[#697c6e]">·</span>
                    <span>{(importedPreview.profile.totalDistanceM / 1000).toFixed(2)} km</span>
                    <span aria-hidden="true" className="text-[#697c6e]">·</span>
                    <span>{importedPreview.profile.avgSpeedKmh.toFixed(1)} km/h avg</span>
                    <span aria-hidden="true" className="text-[#697c6e]">·</span>
                    <span className="text-[#e9b44c]">
                      +{Math.round(importedPreview.profile.totalElevationGainM)} m climb
                    </span>
                    <span aria-hidden="true" className="text-[#697c6e]">·</span>
                    <span>{importedPreview.workout.blocks.length} sections</span>
                  </div>

                  {importResult.warnings.length > 0 && (
                    <p className="text-[11px] text-[#e9c87a]">
                      {importResult.warnings.join(' ')}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleOpenInEditor(importedPreview.workout)}
                      className="px-3.5 py-2 rounded-lg bg-[#203229] hover:bg-[#2a4236] text-[#dce5de] text-xs font-semibold border border-[rgba(246,243,232,0.14)] cursor-pointer whitespace-nowrap"
                    >
                      Tweak in Editor
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveImportedWorkout(false)}
                      className="px-3.5 py-2 rounded-lg bg-[#203229] hover:bg-[#2a4236] text-[#f6f3e8] text-xs font-semibold border border-[rgba(246,243,232,0.14)] cursor-pointer whitespace-nowrap"
                    >
                      Save to Library
                    </button>
                    <button
                      type="button"
                      data-testid="workout-import-load-btn"
                      onClick={() => handleSaveImportedWorkout(true)}
                      className="px-4 py-2 rounded-lg bg-[#e9b44c] hover:bg-[#f0c05e] text-[#16221b] text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      {isMidRide ? 'Save & Build Road Ahead' : 'Save & Load Workout'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'editor' && (
            <div className="flex flex-col gap-3.5">
              {/* Name & Live Route Preview */}
              <div className="rounded-xl bg-[#111b15] border border-[rgba(246,243,232,0.12)] p-3.5 flex flex-col gap-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="editor-workout-name"
                      className="block text-[11px] font-semibold tracking-wider text-[#9db0a2] mb-1"
                    >
                      WORKOUT NAME
                    </label>
                    <input
                      id="editor-workout-name"
                      data-testid="editor-workout-name"
                      type="text"
                      value={draft.name}
                      onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                      className="w-full rounded-lg bg-[#0c1410] border border-[rgba(246,243,232,0.16)] px-3 py-1.5 text-sm font-semibold text-[#f6f3e8] focus:outline-none focus:border-[#e9b44c]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="editor-workout-desc"
                      className="block text-[11px] font-semibold tracking-wider text-[#9db0a2] mb-1"
                    >
                      NOTES
                    </label>
                    <input
                      id="editor-workout-desc"
                      type="text"
                      value={draft.description}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, description: e.target.value }))
                      }
                      className="w-full rounded-lg bg-[#0c1410] border border-[rgba(246,243,232,0.16)] px-3 py-1.5 text-xs text-[#dce5de] focus:outline-none focus:border-[#e9b44c]"
                    />
                  </div>
                </div>

                <WorkoutProfileChart workout={editorPreview.workout} height={60} />

                <div
                  data-testid="editor-live-summary"
                  className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-num text-[#d5dfd7]"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span>{formatDurationHm(editorPreview.profile.totalDurationSec)}</span>
                    <span aria-hidden="true" className="text-[#697c6e]">·</span>
                    <span>{(editorPreview.profile.totalDistanceM / 1000).toFixed(2)} km</span>
                    <span aria-hidden="true" className="text-[#697c6e]">·</span>
                    <span>{editorPreview.profile.avgSpeedKmh.toFixed(1)} km/h</span>
                    <span aria-hidden="true" className="text-[#697c6e]">·</span>
                    <span className="text-[#e9b44c]">
                      +{Math.round(editorPreview.profile.totalElevationGainM)} m climb
                    </span>
                  </div>
                  <span className="text-[11px] text-[#9eb0a2]">
                    {draft.blocks.length} block{draft.blocks.length === 1 ? '' : 's'}
                  </span>
                </div>
              </div>

              {/* Interval Blocks */}
              <div className="flex flex-col gap-2">
                {draft.blocks.map((blk, idx) => {
                  const midPct =
                    blk.type === 'ramp'
                      ? 0.5 * (blk.startFtpPct + blk.endFtpPct)
                      : blk.startFtpPct;
                  const gradeInfo = ftpPercentToWorkoutGrade(midPct);
                  return (
                    <div
                      key={blk.id}
                      data-testid={`editor-block-${idx}`}
                      className="rounded-xl bg-[#121d17] border border-[rgba(246,243,232,0.12)] p-3 flex flex-col gap-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className="font-mono-num text-xs font-bold"
                            style={{ color: WORKOUT_ZONE_COLORS[gradeInfo.zoneId] }}
                          >
                            {gradeInfo.zoneId} ({gradeInfo.gradePercent}%)
                          </span>
                          <span aria-hidden="true" className="text-[#5e7163]">·</span>
                          <select
                            aria-label={`Block ${idx + 1} type`}
                            value={blk.type}
                            onChange={(e) =>
                              updateDraftBlock(idx, {
                                type: e.target.value as WorkoutBlockType,
                              })
                            }
                            className="rounded-md bg-[#0c1410] border border-[rgba(246,243,232,0.16)] px-2 py-1 text-xs font-semibold text-[#f6f3e8] focus:outline-none focus:border-[#e9b44c]"
                          >
                            <option value="steady">Steady</option>
                            <option value="ramp">Ramp</option>
                            <option value="intervals">Intervals (On/Off)</option>
                          </select>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            aria-label="Move block up"
                            onClick={() => moveDraftBlock(idx, -1)}
                            className="h-7 w-7 rounded-md bg-[rgba(246,243,232,0.06)] hover:bg-[rgba(246,243,232,0.14)] disabled:opacity-30 text-[#c9d6cc] flex items-center justify-center cursor-pointer disabled:cursor-default"
                          >
                            <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === draft.blocks.length - 1}
                            aria-label="Move block down"
                            onClick={() => moveDraftBlock(idx, 1)}
                            className="h-7 w-7 rounded-md bg-[rgba(246,243,232,0.06)] hover:bg-[rgba(246,243,232,0.14)] disabled:opacity-30 text-[#c9d6cc] flex items-center justify-center cursor-pointer disabled:cursor-default"
                          >
                            <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label="Duplicate block"
                            onClick={() => duplicateDraftBlock(idx)}
                            className="h-7 w-7 rounded-md bg-[rgba(246,243,232,0.06)] hover:bg-[rgba(246,243,232,0.14)] text-[#c9d6cc] flex items-center justify-center cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={draft.blocks.length <= 1}
                            aria-label="Remove block"
                            onClick={() => removeDraftBlock(idx)}
                            className="h-7 w-7 rounded-md bg-[rgba(240,122,106,0.12)] hover:bg-[rgba(240,122,106,0.24)] disabled:opacity-30 text-[#f2a094] flex items-center justify-center cursor-pointer disabled:cursor-default"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 text-xs">
                        {blk.type === 'intervals' && (
                          <label className="flex items-center gap-1.5 text-[#a9baad]">
                            <span>Reps</span>
                            <input
                              type="number"
                              min={1}
                              max={60}
                              value={blk.repeat ?? 4}
                              onChange={(e) =>
                                updateDraftBlock(idx, {
                                  repeat: Math.max(1, Math.min(60, Number(e.target.value) || 1)),
                                })
                              }
                              className="w-14 rounded-md bg-[#0c1410] border border-[rgba(246,243,232,0.16)] px-2 py-1 font-mono-num text-[#f6f3e8]"
                            />
                          </label>
                        )}

                        <label className="flex items-center gap-1.5 text-[#a9baad]">
                          <span>{blk.type === 'intervals' ? 'On (s)' : 'Duration (s)'}</span>
                          <input
                            type="number"
                            min={5}
                            max={7200}
                            step={5}
                            value={blk.durationSec}
                            onChange={(e) =>
                              updateDraftBlock(idx, {
                                durationSec: Math.max(
                                  5,
                                  Math.min(7200, Number(e.target.value) || 30)
                                ),
                              })
                            }
                            className="w-18 rounded-md bg-[#0c1410] border border-[rgba(246,243,232,0.16)] px-2 py-1 font-mono-num text-[#f6f3e8]"
                          />
                        </label>

                        <label className="flex items-center gap-1.5 text-[#a9baad]">
                          <span>
                            {blk.type === 'ramp'
                              ? 'Start %'
                              : blk.type === 'intervals'
                                ? 'On %'
                                : '% FTP'}
                          </span>
                          <input
                            type="number"
                            min={25}
                            max={280}
                            step={5}
                            value={blk.startFtpPct}
                            onChange={(e) =>
                              updateDraftBlock(idx, {
                                startFtpPct: Math.max(
                                  25,
                                  Math.min(280, Number(e.target.value) || 50)
                                ),
                              })
                            }
                            className="w-16 rounded-md bg-[#0c1410] border border-[rgba(246,243,232,0.16)] px-2 py-1 font-mono-num text-[#f6f3e8]"
                          />
                        </label>

                        {blk.type === 'ramp' && (
                          <label className="flex items-center gap-1.5 text-[#a9baad]">
                            <span>End %</span>
                            <input
                              type="number"
                              min={25}
                              max={280}
                              step={5}
                              value={blk.endFtpPct}
                              onChange={(e) =>
                                updateDraftBlock(idx, {
                                  endFtpPct: Math.max(
                                    25,
                                    Math.min(280, Number(e.target.value) || 50)
                                  ),
                                })
                              }
                              className="w-16 rounded-md bg-[#0c1410] border border-[rgba(246,243,232,0.16)] px-2 py-1 font-mono-num text-[#f6f3e8]"
                            />
                          </label>
                        )}

                        {blk.type === 'intervals' && (
                          <>
                            <label className="flex items-center gap-1.5 text-[#a9baad]">
                              <span>Off (s)</span>
                              <input
                                type="number"
                                min={5}
                                max={3600}
                                step={5}
                                value={blk.offDurationSec ?? 30}
                                onChange={(e) =>
                                  updateDraftBlock(idx, {
                                    offDurationSec: Math.max(
                                      5,
                                      Math.min(3600, Number(e.target.value) || 30)
                                    ),
                                  })
                                }
                                className="w-16 rounded-md bg-[#0c1410] border border-[rgba(246,243,232,0.16)] px-2 py-1 font-mono-num text-[#f6f3e8]"
                              />
                            </label>
                            <label className="flex items-center gap-1.5 text-[#a9baad]">
                              <span>Off %</span>
                              <input
                                type="number"
                                min={25}
                                max={280}
                                step={5}
                                value={blk.offFtpPct ?? 50}
                                onChange={(e) =>
                                  updateDraftBlock(idx, {
                                    offFtpPct: Math.max(
                                      25,
                                      Math.min(280, Number(e.target.value) || 50)
                                    ),
                                  })
                                }
                                className="w-16 rounded-md bg-[#0c1410] border border-[rgba(246,243,232,0.16)] px-2 py-1 font-mono-num text-[#f6f3e8]"
                              />
                            </label>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Add Block Buttons + Save/Load Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="editor-add-steady"
                    onClick={() => addDraftBlock('steady')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#203229] hover:bg-[#2a4236] text-[#dce5de] text-xs font-semibold border border-[rgba(246,243,232,0.14)] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#e9b44c]" aria-hidden="true" />
                    <span>Steady</span>
                  </button>
                  <button
                    type="button"
                    data-testid="editor-add-ramp"
                    onClick={() => addDraftBlock('ramp')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#203229] hover:bg-[#2a4236] text-[#dce5de] text-xs font-semibold border border-[rgba(246,243,232,0.14)] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#e9b44c]" aria-hidden="true" />
                    <span>Ramp</span>
                  </button>
                  <button
                    type="button"
                    data-testid="editor-add-intervals"
                    onClick={() => addDraftBlock('intervals')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#203229] hover:bg-[#2a4236] text-[#dce5de] text-xs font-semibold border border-[rgba(246,243,232,0.14)] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#e9b44c]" aria-hidden="true" />
                    <span>Intervals</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="editor-save-only-btn"
                    onClick={() => handleSaveEditorWorkout(false)}
                    className="px-3.5 py-2 rounded-lg bg-[#203229] hover:bg-[#2a4236] text-[#f6f3e8] text-xs font-semibold border border-[rgba(246,243,232,0.14)] cursor-pointer whitespace-nowrap"
                  >
                    Save to Library
                  </button>
                  <button
                    type="button"
                    data-testid="editor-save-load-btn"
                    onClick={() => handleSaveEditorWorkout(true)}
                    className="px-4 py-2 rounded-lg bg-[#e9b44c] hover:bg-[#f0c05e] text-[#16221b] text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    {isMidRide ? 'Save & Build Road Ahead' : 'Save & Load Workout'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
