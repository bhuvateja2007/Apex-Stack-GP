import React from 'react';
import { soundEngine } from '../game/audioSystem';
import { GAME_MODE_META } from '../game/careerSystem';
import { MultiplayerRoomState } from '../game/multiplayerClient';
import { RaceTelemetry } from '../game/types';
import { AvatarBadge } from './MultiplayerPanel';
import { formatRaceTime } from './RacingHud';

interface StatusModalsProps {
  telemetry: RaceTelemetry;
  isMultiplayerRace: boolean;
  activeRoom: MultiplayerRoomState | null;
  localPlayerId: string;
  onResume: () => void;
  onRestart: () => void;
  onReturnToTitle: () => void;
  onReturnToMpLobby: () => void;
}

export const StatusModals: React.FC<StatusModalsProps> = ({
  telemetry,
  isMultiplayerRace,
  activeRoom,
  localPlayerId,
  onResume,
  onRestart,
  onReturnToTitle,
  onReturnToMpLobby,
}) => {
  if (telemetry.gameState !== 'paused' && telemetry.gameState !== 'gameover') {
    return null;
  }

  const isPaused = telemetry.gameState === 'paused';
  const modeLabel = GAME_MODE_META[telemetry.gameMode]?.label || 'Circuit Race';
  const isHost = activeRoom?.hostId === localPlayerId;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-3 sm:p-4 pointer-events-auto"
      style={{ backgroundColor: 'rgba(9, 13, 22, 0.86)' }}
    >
      {isPaused ? (
        /* PAUSE MODAL CARD */
        <div
          role="dialog"
          aria-labelledby="pause-modal-title"
          className="w-full max-w-md bg-slate-950 border-2 border-slate-800 rounded-md p-4 sm:p-6 shadow-2xl"
        >
          <div className="text-xs font-mono-tabular uppercase tracking-widest text-amber-400">
            {modeLabel} · {isMultiplayerRace ? `ROOM ${activeRoom?.code}` : 'RACE PAUSED'}
          </div>
          <h2 id="pause-modal-title" className="text-xl sm:text-2xl font-pixel text-white mt-1">
            PIT STOP MENU
          </h2>

          {/* Live Session Snapshot */}
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5 my-4 sm:my-5 font-mono-tabular">
            <div className="bg-slate-900 border border-slate-800 rounded p-2 sm:p-2.5 min-w-0">
              <div className="text-[10px] text-slate-400 truncate">POSITION</div>
              <div className="text-xs sm:text-lg font-bold text-white mt-0.5 truncate">
                P{telemetry.position} / {telemetry.totalCars}
              </div>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded p-2 sm:p-2.5 min-w-0">
              <div className="text-[10px] text-slate-400 truncate">RACE TIME</div>
              <div className="text-xs sm:text-lg font-bold text-emerald-400 mt-0.5 truncate">
                {formatRaceTime(telemetry.raceTimer)}
              </div>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded p-2 sm:p-2.5 min-w-0">
              <div className="text-[10px] text-slate-400 truncate">DRIFT PTS</div>
              <div className="text-xs sm:text-lg font-bold text-amber-400 mt-0.5 truncate">
                {telemetry.driftScore}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick(780);
                onResume();
              }}
              className="w-full py-2.5 px-4 bg-red-600 hover:bg-red-500 text-white font-pixel text-xs tracking-wider rounded transition-colors cursor-pointer"
            >
              RESUME RACE
            </button>
            {!isMultiplayerRace && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playUiClick(680);
                  onRestart();
                }}
                className="w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold text-xs tracking-wider rounded transition-colors cursor-pointer"
              >
                RESTART SESSION
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                soundEngine.playUiClick(540);
                if (isMultiplayerRace) {
                  onReturnToMpLobby();
                } else {
                  onReturnToTitle();
                }
              }}
              className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 font-bold text-xs tracking-wider rounded transition-colors cursor-pointer"
            >
              {isMultiplayerRace ? 'RETURN TO MP LOBBY' : 'RETURN TO GARAGE'}
            </button>
          </div>
        </div>
      ) : (
        /* RACE RESULTS / FINISH MODAL CARD */
        <div
          role="dialog"
          aria-labelledby="results-modal-title"
          className="w-full max-w-lg bg-slate-950 border-2 border-slate-800 rounded-md p-4 sm:p-6 shadow-2xl max-h-[92vh] overflow-y-auto"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-mono-tabular uppercase tracking-widest">
            <span className="text-emerald-400 truncate min-w-0">
              {isMultiplayerRace && activeRoom
                ? `ONLINE MP · ROOM ${activeRoom.code} · ${modeLabel}`
                : `CHECKERED FLAG · ${modeLabel}`}
            </span>
            <span className="text-yellow-400 font-bold text-sm shrink-0">
              {'★'.repeat(telemetry.earnedStars)}
              <span className="text-slate-700">{'★'.repeat(3 - telemetry.earnedStars)}</span>
            </span>
          </div>

          <div className="flex items-baseline justify-between gap-2 mt-1">
            <h2 id="results-modal-title" className="text-xl sm:text-2xl font-pixel text-white">
              {telemetry.position === 1 ? 'VICTORY PODIUM!' : `FINISHED P${telemetry.position}`}
            </h2>
            <span className="text-sm font-mono-tabular font-bold text-emerald-400 shrink-0">
              +{telemetry.earnedCredits} CR
            </span>
          </div>

          {/* Mastery Metrics */}
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5 my-3.5 sm:my-4 font-mono-tabular">
            <div className="bg-slate-900 border border-slate-800 rounded p-2 sm:p-3 min-w-0">
              <div className="text-[10px] text-slate-400 truncate">TOTAL TIME</div>
              <div className="text-xs sm:text-lg font-bold text-white mt-0.5 truncate">
                {formatRaceTime(telemetry.raceTimer)}
              </div>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded p-2 sm:p-3 min-w-0">
              <div className="text-[10px] text-slate-400 truncate">BEST LAP</div>
              <div className="text-xs sm:text-lg font-bold text-emerald-400 mt-0.5 truncate">
                {formatRaceTime(telemetry.bestLapTime)}
              </div>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded p-2 sm:p-3 min-w-0">
              <div className="text-[10px] text-slate-400 truncate">
                {telemetry.gameMode === 'checkpoint_challenge' ? 'GATES CLEARED' : 'DRIFT SCORE'}
              </div>
              <div className="text-xs sm:text-lg font-bold text-amber-400 mt-0.5 truncate">
                {telemetry.gameMode === 'checkpoint_challenge'
                  ? telemetry.checkpointsCleared
                  : telemetry.driftScore}
              </div>
            </div>
          </div>

          {/* Authoritative Multiplayer Leaderboard or Solo Standings Table */}
          {isMultiplayerRace && activeRoom && activeRoom.finalLeaderboard.length > 0 ? (
            <div className="bg-slate-900/90 border border-slate-800 rounded overflow-hidden mb-4 sm:mb-5">
              <div className="px-3 py-2 bg-slate-900 border-b border-slate-800 text-[11px] font-mono-tabular text-emerald-400 flex justify-between">
                <span>OFFICIAL ROOM {activeRoom.code} STANDINGS</span>
                <span>FINISH · BEST LAP · DRIFT</span>
              </div>
              <div className="divide-y divide-slate-800/80 font-mono-tabular text-xs">
                {activeRoom.finalLeaderboard.map((entry) => {
                  const isMe = entry.playerId === localPlayerId;
                  return (
                    <div
                      key={entry.playerId}
                      className={`px-3 py-2.5 flex items-center justify-between gap-2 ${
                        isMe ? 'bg-red-950/35 text-white font-bold' : 'text-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2 truncate">
                        <span className="w-5 text-amber-400 font-bold">P{entry.position}</span>
                        <AvatarBadge avatarId={entry.avatarId} size="sm" />
                        <span className="truncate">{entry.displayName}</span>
                      </div>
                      <div className="shrink-0 text-right text-[11px]">
                        <span className="text-emerald-400">
                          {formatRaceTime(entry.finishTime)}
                        </span>
                        <span className="text-slate-500 mx-1">·</span>
                        <span className="text-amber-300">{entry.driftScore} PTS</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="bg-slate-900/90 border border-slate-800 rounded overflow-hidden mb-4 sm:mb-5">
              <div className="px-3 py-2 bg-slate-900 border-b border-slate-800 text-[11px] font-mono-tabular text-slate-400 flex justify-between">
                <span>DRIVER STANDINGS</span>
                <span>
                  {telemetry.gameMode === 'drift_challenge'
                    ? 'DRIFT SCORE'
                    : telemetry.gameMode === 'championship'
                      ? 'TIME · GP PTS'
                      : 'TIME / STATUS'}
                </span>
              </div>
              <div className="divide-y divide-slate-800/80 font-mono-tabular text-xs">
                {telemetry.standings.map((row) => (
                  <div
                    key={row.id}
                    className={`px-3 py-2.5 flex items-center justify-between ${
                      row.isPlayer ? 'bg-red-950/35 text-white font-bold' : 'text-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 truncate">
                      <span className="w-5 text-amber-400 font-bold">P{row.position}</span>
                      <span className="truncate">{row.name}</span>
                    </div>
                    <div className="shrink-0">
                      {row.eliminated
                        ? 'KNOCKED OUT'
                        : telemetry.gameMode === 'drift_challenge'
                          ? `${row.driftScore} PTS`
                          : telemetry.gameMode === 'championship'
                            ? `${row.finishTime !== null ? formatRaceTime(row.finishTime) : `LAP ${row.lap}`} · ${row.championshipPts} PTS`
                            : row.finishTime !== null
                              ? formatRaceTime(row.finishTime)
                              : `LAP ${row.lap}`}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5">
            {isMultiplayerRace ? (
              <>
                <button
                  type="button"
                  data-testid="return-mp-lobby-btn"
                  onClick={() => {
                    soundEngine.playUiClick(840);
                    onReturnToMpLobby();
                  }}
                  className="flex-1 py-2.5 px-4 bg-red-600 hover:bg-red-500 text-white font-pixel text-xs tracking-wider rounded transition-colors cursor-pointer"
                >
                  {isHost ? 'REMATCH IN LOBBY' : 'RETURN TO MP LOBBY'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playUiClick(560);
                    onReturnToTitle();
                  }}
                  className="flex-1 py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs tracking-wider rounded transition-colors cursor-pointer"
                >
                  MAIN MENU
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  data-start="true"
                  onClick={() => {
                    soundEngine.playUiClick(880);
                    onRestart();
                  }}
                  className="flex-1 py-2.5 px-4 bg-red-600 hover:bg-red-500 text-white font-pixel text-xs tracking-wider rounded transition-colors cursor-pointer"
                >
                  RACE AGAIN
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playUiClick(560);
                    onReturnToTitle();
                  }}
                  className="flex-1 py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs tracking-wider rounded transition-colors cursor-pointer"
                >
                  WORLD MAP / GARAGE
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
