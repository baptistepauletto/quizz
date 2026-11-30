import QRCode from 'qrcode';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Logo } from '../components/Logo';
import { TvBoard } from '../components/MemoryGrid';
import { PhotoReveal } from '../components/PhotoReveal';
import { Scoreboard } from '../components/Scoreboard';
import { ChipStack, Confetti, CountUp, CountdownRing, DecoCorners, Die, Marquee, Token, useFlash } from '../components/stage';
import type { StackMode } from '../components/stage';
import { ConnectionPill, DifficultyChip, OptionsList, formatNumbersIn, nameOf } from '../components/ui';
import { fetchInfo, lanOrigin } from '../lib/api';
import type { LanInfo } from '../lib/api';
import { PLAYER_COLORS, playerColors } from '../lib/colors';
import { audioReady, isMuted, onAudioChange, playSfx, setMusicPhase, toggleMusic, toggleMute, unlockAudio } from '../lib/sfx';
import { useGame } from '../lib/useGame';
import { MEMORY_TURNS, climaxMultipleLabel, climaxStackAmount, climaxWinDelta, estimateClosestBoost } from '../../shared/types';
import type { GameEvent, GameView, Phase, PlayerView } from '../../shared/types';

const HELLO = { t: 'hello', role: 'tv' } as const;

interface Fx {
  kind: 'ok' | 'bad';
  playerId: string | null;
  key: number;
}

function fxFor(event: GameEvent): Omit<Fx, 'key'> | null {
  const p = event.payload;
  const playerId = typeof p.playerId === 'string' ? p.playerId : null;
  switch (event.type) {
    case 'sprint.resolved':
      return p.correct ? { kind: 'ok', playerId } : null;
    case 'sprint.pass':
      return { kind: 'bad', playerId };
    case 'memory.consumed':
      return { kind: p.result === 'hit' ? 'ok' : 'bad', playerId };
    case 'climax.judged':
      return { kind: p.correct ? 'ok' : 'bad', playerId };
    case 'climax.estimate_revealed':
      return { kind: p.closest ? 'ok' : p.inRange ? 'ok' : 'bad', playerId };
    default:
      return null;
  }
}

export function Tv() {
  const [fx, setFx] = useState<Fx | null>(null);
  const onEvent = useCallback((event: GameEvent) => {
    playSfx(event);
    const f = fxFor(event);
    if (f) setFx({ ...f, key: event.seq * 100 + Math.random() });
  }, []);
  const { state, connection } = useGame({ hello: HELLO, onEvent });
  const [info, setInfo] = useState<LanInfo | null>(null);
  useEffect(() => {
    fetchInfo().then(setInfo).catch(() => undefined);
  }, []);

  // If the PC has several networks and the QR code points at the wrong one, press "i" to try the next.
  const [ipIndex, setIpIndex] = useState(0);
  const sound = useSoundControls();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'i') setIpIndex((i) => i + 1);
      if (k === 'm') toggleMute();
      if (k === 'b') toggleMusic();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => setMusicPhase(state?.phase ?? 'lobby'), [state?.phase]);

  const phaseCard = usePhaseCard(state?.phase ?? null);
  const fxOn = useFlash(fx?.key ?? null, 1400);
  const colors = playerColors(state?.players ?? []);

  const joinUrl = `${lanOrigin(info, ipIndex)}/play`;
  const flood =
    state?.phase === 'sprint' && state.sprint.status === 'locked' && state.sprint.buzzPlayerId
      ? colors.get(state.sprint.buzzPlayerId)
      : undefined;

  return (
    <div
      className={`tv ${fxOn && fx?.kind === 'bad' ? 'shake' : ''}`}
      data-phase={state?.phase ?? 'none'}
      data-flood={flood ? 'on' : undefined}
      style={{ '--flood': flood } as CSSProperties}
    >
      <div className="stage-lights" aria-hidden="true" />
      <DecoCorners />
      <header className="tv-head">
        <Logo />
        {state?.phase === 'memory' && <MemoryStatus state={state} colors={colors} />}
        {state && state.phase !== 'lobby' && (
          <div className="tv-code">
            <small>code</small>
            {state.joinCode}
          </div>
        )}
      </header>
      {!state ? (
        <div className="tv-center">
          <div className="tv-title">En attente de l’hôte…</div>
          <div className="tv-sub">Lance une partie depuis /host sur ton téléphone.</div>
        </div>
      ) : state.phase === 'lobby' ? (
        <Lobby state={state} joinUrl={joinUrl} colors={colors} />
      ) : state.phase === 'results' ? (
        <Results state={state} colors={colors} />
      ) : (
        <div className="tv-body">
          <div className="tv-main">
            {state.phase === 'predictions' && <PredictionsBoard state={state} colors={colors} />}
            {state.phase === 'sprint' && <Sprint state={state} colors={colors} />}
            {state.phase === 'memory' && <Memory state={state} colors={colors} />}
            {state.phase === 'climax' && <Climax state={state} colors={colors} />}
            {state.phase === 'reveal' && <RevealBoard state={state} colors={colors} />}
          </div>
          <Scoreboard
            players={state.players}
            chips={state.phase !== 'memory'}
            strip={state.phase === 'memory'}
            turnPlayerId={state.phase === 'memory' ? state.memory.turnPlayerId : null}
            buzzPlayerId={state.phase === 'sprint' ? state.sprint.buzzPlayerId : null}
          />
        </div>
      )}

      {state?.phase === 'sprint' && <BuzzSlam state={state} colors={colors} />}
      {fxOn && fx && (
        <div className={`fx fx-${fx.kind}`} style={{ '--pc': fx.playerId ? colors.get(fx.playerId) : undefined } as CSSProperties}>
          {fx.kind === 'ok' && (
            <Confetti
              key={fx.key}
              colors={[fx.playerId ? (colors.get(fx.playerId) ?? '#e0a878') : '#ff2e88', '#e0a878', '#f4efe4']}
              count={70}
              duration={2.2}
            />
          )}
        </div>
      )}
      {phaseCard && <PhaseCard phase={phaseCard.phase} key={phaseCard.key} />}

      {sound.hint && <div className="sound-pill">{sound.hint}</div>}
      <ConnectionPill connection={connection} />
    </div>
  );
}

function useSoundControls(): { hint: string | null } {
  const [, force] = useState(0);
  useEffect(() => {
    const off = onAudioChange(() => force((n) => n + 1));
    const unlock = () => unlockAudio();
    window.addEventListener('keydown', unlock);
    window.addEventListener('pointerdown', unlock);
    return () => {
      off();
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('pointerdown', unlock);
    };
  }, []);
  if (!audioReady()) return { hint: 'Appuie sur une touche pour activer le son' };
  if (isMuted()) return { hint: 'Son coupé · M pour le remettre' };
  return { hint: null };
}

/** A full-screen title card each time the host moves to another phase (not on a TV refresh). */
function usePhaseCard(phase: Phase | null): { phase: Phase; key: number } | null {
  const prev = useRef<Phase | null>(null);
  const [card, setCard] = useState<{ phase: Phase; key: number } | null>(null);
  useEffect(() => {
    const before = prev.current;
    prev.current = phase;
    if (!phase || !before || before === phase || phase === 'lobby') return;
    setCard({ phase, key: Date.now() });
    const id = setTimeout(() => setCard(null), 2600);
    return () => clearTimeout(id);
  }, [phase]);
  return card;
}

const PHASE_CARDS: Partial<Record<Phase, { kicker: string; title: string; sub: string }>> = {
  predictions: {
    kicker: 'Avant le jeu',
    title: 'Le Pari du soir',
    sub: 'Qui va gagner ? Voyez juste pour gagner des points !',
  },
  sprint: { kicker: 'Phase 1', title: 'Le Sprint', sub: 'Le plus rapide au buzzer répond' },
  memory: { kicker: 'Phase 2', title: 'La Grille', sub: '7 tours · choisissez une carte ouverte' },
  climax: { kicker: 'Phase 3', title: 'La Finale', sub: 'Misez selon la difficulté · 1,5× / 2× / 3×' },
  reveal: { kicker: 'Avant le podium', title: 'Révélation', sub: 'Qui avait parié sur qui ?' },
  results: { kicker: 'Fin de partie', title: 'Le Classement', sub: 'Qui monte sur le podium ?' },
};

function PhaseCard({ phase }: { phase: Phase }) {
  const c = PHASE_CARDS[phase];
  if (!c) return null;
  return (
    <div className="phase-card" data-phase={phase}>
      <div className="phase-card-kicker">{c.kicker}</div>
      <div className="phase-card-title">{c.title}</div>
      <div className="phase-card-sub">{c.sub}</div>
    </div>
  );
}

/** The name slams in over the whole screen for a moment, then the question comes back. */
function BuzzSlam({ state, colors }: { state: GameView; colors: Map<string, string> }) {
  const s = state.sprint;
  const key = s.status === 'locked' && s.buzzPlayerId ? `${s.question?.id}-${s.buzzPlayerId}-${s.lockedOut.length}` : null;
  const on = useFlash(key, 1700);
  if (!on || !s.buzzPlayerId) return null;
  const name = nameOf(state.players, s.buzzPlayerId);
  return (
    <div className="buzz-slam" style={{ '--pc': colors.get(s.buzzPlayerId) } as CSSProperties}>
      <div className="buzz-slam-name" style={{ '--len': [...name].length } as CSSProperties}>
        {name}
      </div>
      <div className="buzz-slam-sub">a buzzé !</div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function Lobby({ state, joinUrl, colors }: { state: GameView; joinUrl: string; colors: Map<string, string> }) {
  const [qr, setQr] = useState('');
  const shortUrl = `${joinUrl}?code=${state.joinCode}`;
  useEffect(() => {
    QRCode.toDataURL(shortUrl, { margin: 1, width: 640, errorCorrectionLevel: 'M' }).then(setQr);
  }, [shortUrl]);

  return (
    <div className="tv-body full">
      <div className="lobby-grid">
        <Marquee>
          <div className="qr">{qr && <img src={qr} alt={`Scanne pour rejoindre ${state.joinCode}`} />}</div>
        </Marquee>
        <div>
          <div className="big-code">{state.joinCode}</div>
          <div className="tv-sub">Scanne pour monter sur le plateau</div>
          <div className="tv-sub lobby-url">{joinUrl.replace(/^https?:\/\//, '')}</div>
          <div className="player-chips">
            {state.players.length === 0 && <span className="tv-sub">En attente des joueurs…</span>}
            {state.players.map((p) => (
              <span key={p.id} className="player-chip" style={{ opacity: p.connected ? 1 : 0.5 }}>
                <Token name={p.name} color={colors.get(p.id)} />
                {p.name}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// --- Phase 1 -----------------------------------------------------------------

const DIFFICULTY_LABEL = { easy: 'Facile', medium: 'Moyen', hard: 'Difficile' } as const;

/** The sprint is a slot machine: the reels land on theme, points (a die) and difficulty for each question. */
function Sprint({ state, colors }: { state: GameView; colors: Map<string, string> }) {
  const s = state.sprint;
  const q = s.question;
  return (
    <div className={`tv-center sprint ${q?.image ? 'has-photo' : ''}`}>
      <div className="slot">
        <div className="slot-crown">
          <span className="slot-name">Le Sprint</span>
          {s.total > 0 && s.index >= 0 && (
            <span className="slot-count">
              question {s.index + 1} sur {s.total}
            </span>
          )}
        </div>
        <div className="slot-reels" key={q?.id ?? 'idle'}>
          <div className="reel">
            <small>Thème</small>
            {/* Photo rounds: hide the theme until resolved, or “Musique” / “Les potes” gives it away. */}
            <b>{!q ? '?' : q.image && s.status !== 'resolved' ? 'Photo' : q.theme}</b>
          </div>
          <div className="reel">
            <small>Points</small>
            {q ? <Die value={q.points} /> : <b>?</b>}
          </div>
          <div className={`reel ${q?.difficulty ?? ''}`}>
            <small>Niveau</small>
            <b>{q ? DIFFICULTY_LABEL[q.difficulty] : '?'}</b>
          </div>
        </div>
        <div className="slot-screen">
          {!q ? (
            <div className="tv-title">Doigts sur les buzzers !</div>
          ) : (
            <>
              {q.image && (
                <PhotoReveal
                  src={q.image}
                  questionId={q.id}
                  phase={s.status === 'resolved' ? 'resolved' : s.status === 'locked' ? 'locked' : 'asking'}
                />
              )}
              {/* The host reads the question aloud; the text only shows up once it is resolved. */}
              {s.status === 'resolved' ? (
                <div className="tv-prompt" style={{ '--len': q.prompt.length } as CSSProperties}>
                  {q.prompt}
                </div>
              ) : (
                <div className="tv-listen">
                  <span className="tv-listen-wave" aria-hidden="true">
                    {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                      <i key={i} style={{ '--i': i } as CSSProperties} />
                    ))}
                  </span>
                  <span className="tv-listen-text">Écoutez bien…</span>
                </div>
              )}
            </>
          )}
        </div>
      </div>
      <div className="sprint-foot">
        {q && s.status === 'locked' && s.buzzPlayerId && (
          <div className="buzz-banner" key={s.buzzPlayerId}>
            <Token name={nameOf(state.players, s.buzzPlayerId)} color={colors.get(s.buzzPlayerId)} />
            <span className="buzz-name">{nameOf(state.players, s.buzzPlayerId)}</span>
            <span>a buzzé !</span>
            {s.answerUntil !== null ? (
              <CountdownRing until={s.answerUntil} className="inline" />
            ) : (
              <span className="buzz-timeout">Temps écoulé</span>
            )}
          </div>
        )}
        {q && s.status === 'asking' && <div className="tv-sub">Buzz sur votre téléphone…</div>}
        {q && s.status === 'resolved' && q.answer && <div className="tv-answer">{q.answer}</div>}
      </div>
    </div>
  );
}

// --- Phase 2 -----------------------------------------------------------------

function Memory({ state, colors }: { state: GameView; colors: Map<string, string> }) {
  const m = state.memory;

  if (m.status === 'finished' && m.tiles.length === 0) {
    return (
      <div className="tv-center">
        <div className="tv-title">Aucune question dans la grille</div>
      </div>
    );
  }

  const turnName = nameOf(state.players, m.turnPlayerId);
  const q = m.asking;
  return (
    <>
      <div className="bj-table">
        <TvBoard memory={m} players={state.players} colors={colors} />
      </div>
      {q && m.askingCoord && (
        <div className="modal">
          <Marquee className="modal-marquee" key={m.askingCoord}>
            <div className="modal-card">
              <div className="modal-head">
                <div className="modal-topic">
                  <span className="chip">{q.theme}</span>
                  {q.contributor && <span className="modal-by">par {q.contributor}</span>}
                </div>
                <div className="modal-who">
                  pour
                  <b style={{ '--pc': m.turnPlayerId ? colors.get(m.turnPlayerId) : undefined } as CSSProperties} className="modal-for">
                    {turnName}
                  </b>
                </div>
                <div className="modal-stakes">
                  <DifficultyChip difficulty={q.difficulty} points={q.points} />
                </div>
              </div>
              <div className={`modal-body ${q.image ? 'with-photo' : ''}`}>
                {q.image && <img className="tv-photo" src={q.image} alt="" />}
                <div className="modal-q">
                  <div className="tv-prompt">{q.prompt}</div>
                  {m.clue && <div className="tv-clue">Indice : {m.clue}</div>}
                  {q.options && <OptionsList options={q.options} />}
                  {m.askStatus === 'leeching' && (
                    <div className="tv-leech-wait">
                      Leech sur les téléphones…
                      <CountdownRing until={m.leechUntil} className="inline" />
                    </div>
                  )}
                </div>
              </div>
            </div>
          </Marquee>
        </div>
      )}
    </>
  );
}

/** One slim line in the TV header instead of a full-width banner above the grid. */
function MemoryStatus({ state, colors }: { state: GameView; colors: Map<string, string> }) {
  const m = state.memory;
  if (m.status === 'finished') return <div className="mem-status">Grille terminée !</div>;
  if (m.status !== 'playing') return null;
  const turnName = nameOf(state.players, m.turnPlayerId);
  const tour = m.turnPlayerId ? (m.turnsTaken[m.turnPlayerId] ?? 0) + 1 : 0;
  const tourLabel = tour > 0 ? `Tour ${tour}/${MEMORY_TURNS}` : '';
  if (m.askStatus === 'leeching') {
    return (
      <div className="mem-status" style={{ '--pc': m.turnPlayerId ? colors.get(m.turnPlayerId) : undefined } as CSSProperties}>
        {m.turnPlayerId && <Token name={turnName} color={colors.get(m.turnPlayerId)} />}
        <span className="muted">{tourLabel}</span>
        <span>
          Leech · <b>{turnName}</b> réfléchit
        </span>
        <CountdownRing until={m.leechUntil} className="inline" />
      </div>
    );
  }
  if (m.askStatus === 'answering') {
    return (
      <div className="mem-status" style={{ '--pc': m.turnPlayerId ? colors.get(m.turnPlayerId) : undefined } as CSSProperties}>
        {m.turnPlayerId && <Token name={turnName} color={colors.get(m.turnPlayerId)} />}
        <span className="muted">{tourLabel}</span>
        <span>
          <b>{turnName}</b> répond à voix haute
        </span>
      </div>
    );
  }
  return (
    <div className="mem-status" style={{ '--pc': m.turnPlayerId ? colors.get(m.turnPlayerId) : undefined } as CSSProperties}>
      {m.turnPlayerId && <Token name={turnName} color={colors.get(m.turnPlayerId)} />}
      <span className="muted">{tourLabel}</span>
      <span>
        <b>{turnName}</b> choisit une carte
      </span>
      <span className="muted">· {m.remaining} restante{m.remaining > 1 ? 's' : ''}</span>
    </div>
  );
}

// --- Phase 3 -----------------------------------------------------------------

function Climax({ state, colors }: { state: GameView; colors: Map<string, string> }) {
  const c = state.climax;
  const bettors = state.players.filter((p) => !p.sitOut);
  const placed = bettors.filter((p) => p.hasBet).length;

  if (c.status === 'idle') {
    return (
      <div className="tv-center">
        <div className="tv-sub">Phase 3</div>
        <Marquee>
          <div className="climax-sign">Quitte ou double</div>
        </Marquee>
        <div className="tv-sub">Bonne réponse : ta mise est multipliée. Mauvaise : tu la perds.</div>
      </div>
    );
  }

  const compact = c.status === 'asking' || c.status === 'revealing' || c.status === 'resolved';
  return (
    <div className={`tv-center climax ${compact ? 'compact' : ''}`}>
      {!compact && <div className="climax-title">Quitte ou double</div>}
      <div className="tv-badges">
        <span className="chip theme-chip">{c.theme}</span>
        {c.difficulty && <DifficultyChip difficulty={c.difficulty} withPoints={false} />}
      </div>

      {c.status === 'announce' && (
        <>
          <div className="tv-title">Préparez vos mises…</div>
          <Table players={state.players} colors={colors} mode={() => 'empty'} />
        </>
      )}

      {c.status === 'betting' && (
        <>
          <div className="tv-sub">
            Placez vos jetons · {placed} mise{placed > 1 ? 's' : ''} sur {bettors.length}
          </div>
          <Table
            players={state.players}
            colors={colors}
            mode={(p) => (p.hasBet ? 'secret' : 'empty')}
            caption={(p) => (p.hasBet ? 'misé' : 'réfléchit…')}
          />
        </>
      )}

      {c.status === 'answering' && c.question && (
        <>
          {c.question.image && <img className="tv-photo" src={c.question.image} alt="" />}
          <div className="tv-prompt">{c.question.prompt}</div>
          <CountdownRing until={c.answerUntil} className="big" />
          <div className="tv-sub">
            {c.question.estimate ? 'Estimez sur votre téléphone' : 'Répondez sur votre téléphone'}
          </div>
        </>
      )}

      {(c.status === 'asking' || c.status === 'revealing' || c.status === 'resolved') && c.question && (
        <>
          {c.question.image && <img className="tv-photo" src={c.question.image} alt="" />}
          <div className="tv-prompt small">{c.question.prompt}</div>
          {c.status === 'resolved' && c.question.answer && (
            <div className="tv-answer">{c.question.estimate ? formatNumbersIn(c.question.answer) : c.question.answer}</div>
          )}
          {c.status === 'revealing' && (
            <div className="tv-sub">
              Du plus loin au plus proche · le plus proche passe au multiple au-dessus · {Math.max(0, c.revealIndex + 1)}/{c.revealOrder.length}
            </div>
          )}
          <Table
            players={state.players.filter((p) => c.submissions.some((s) => s.playerId === p.id))}
            colors={colors}
            mode={(p) => {
              const r = c.results.find((x) => x.playerId === p.id);
              if (r) return r.correct ? 'won' : 'lost';
              return 'shown';
            }}
            amount={(p) => {
              const s = c.submissions.find((x) => x.playerId === p.id);
              const r = c.results.find((x) => x.playerId === p.id);
              const wager = s?.wager ?? 0;
              const diff = c.difficulty ?? 'hard';
              const boost = r ? estimateClosestBoost(r.closest, r.correct) : 0;
              return r ? climaxStackAmount(wager, r.correct, diff, boost) : wager;
            }}
            caption={(p) => {
              const r = c.results.find((x) => x.playerId === p.id);
              if (!r) return null;
              const diff = c.difficulty ?? 'hard';
              const boost = estimateClosestBoost(r.closest, r.correct);
              const base = r.correct ? `+${climaxWinDelta(r.wager, diff, boost)}` : `−${r.wager}`;
              return boost ? `${base} · ${climaxMultipleLabel(diff, boost)}` : base;
            }}
            answer={(p) => {
              const s = c.submissions.find((x) => x.playerId === p.id);
              if (!s) return '—';
              const text = s.text && c.question?.estimate ? formatNumbersIn(s.text) : s.text;
              return s.closest ? `${text || '—'} ★` : text || '—';
            }}
          />
        </>
      )}
    </div>
  );
}

/** The betting table: one seat per player with their chip stack. */
function Table({
  players,
  colors,
  mode,
  amount,
  caption,
  answer,
}: {
  players: PlayerView[];
  colors: Map<string, string>;
  mode: (p: PlayerView) => StackMode;
  amount?: (p: PlayerView) => number;
  caption?: (p: PlayerView) => string | null;
  answer?: (p: PlayerView) => string;
}) {
  const rows = players.length <= 4 ? 1 : players.length <= 10 ? 2 : 3;
  const cols = Math.max(1, Math.ceil(players.length / rows));
  return (
    <div className="felt" style={{ '--cols': cols, '--rows': rows } as CSSProperties}>
      {players.map((p) => {
        const m: StackMode = p.sitOut ? 'empty' : mode(p);
        const cap = p.sitOut ? 'passe' : caption?.(p);
        return (
          <div key={p.id} className={`seat ${m} ${p.sitOut ? 'sit' : ''}`} style={{ '--pc': colors.get(p.id) } as CSSProperties}>
            <ChipStack mode={m} amount={amount?.(p) ?? 0} color={colors.get(p.id)} name={p.name} />
            <div className="seat-who">
              <Token name={p.name} color={colors.get(p.id)} />
              <span>{p.name}</span>
            </div>
            {answer && <div className="seat-answer">{answer(p)}</div>}
            {cap && <div className={`seat-cap ${m}`}>{cap}</div>}
          </div>
        );
      })}
    </div>
  );
}

// --- Predictions (opening) -----------------------------------------------------

function PredictionsBoard({ state, colors }: { state: GameView; colors: Map<string, string> }) {
  const picked = state.players.filter((p) => p.hasPick).length;
  const locked = state.predictions.status === 'locked';
  return (
    <div className="tv-center">
      <div className="tv-title">{locked ? 'Paris verrouillés' : 'Qui va gagner ce soir ?'}</div>
      <div className="tv-sub">
        {locked
          ? `Révélation après la finale · +${state.predictions.bonus} pts si vous avez vu juste`
          : `Choisissez sur votre téléphone · ${picked} / ${state.players.length}`}
      </div>
      <div className="predict-grid" style={{ '--cols': predictCols(state.players.length) } as CSSProperties}>
        {state.players.map((p) => (
          <div
            key={p.id}
            className={`predict-seat ${p.hasPick ? 'ready' : ''}`}
            style={{ '--pc': colors.get(p.id) } as CSSProperties}
          >
            <Token name={p.name} color={colors.get(p.id)} />
            <span>{p.name}</span>
            <small>{p.hasPick ? 'paré' : '…'}</small>
          </div>
        ))}
      </div>
    </div>
  );
}

/** At most 6 seats per row, spread evenly over as few rows as possible. */
function predictCols(n: number): number {
  if (n <= 4) return Math.max(1, n);
  return Math.ceil(n / Math.ceil(n / 6));
}

// --- Reveal (post-climax) ------------------------------------------------------

function RevealBoard({ state, colors }: { state: GameView; colors: Map<string, string> }) {
  const pred = state.predictions;
  const totalPicks = state.players.filter((p) => p.hasPick).length;
  const last = pred.picks[pred.picks.length - 1];
  const allShown = pred.revealIndex >= 0 && (totalPicks === 0 || pred.revealIndex >= totalPicks - 1);

  if (pred.revealIndex < 0) {
    return (
      <div className="tv-center">
        <div className="tv-title">Les paris du soir…</div>
        <div className="tv-sub">Qui avait vu juste ?</div>
      </div>
    );
  }

  if (totalPicks === 0) {
    return (
      <div className="tv-center">
        <div className="tv-title">Personne n’avait parié</div>
        <div className="tv-sub">Direction le podium</div>
      </div>
    );
  }

  return (
    <div className={`tv-center reveal-board ${pred.picks.length > 8 ? 'two-col' : ''}`}>
      <div className="tv-sub">
        En tête après la finale :{' '}
        {pred.winnerIds.map((id) => nameOf(state.players, id)).filter(Boolean).join(' · ') || '—'}
      </div>
      <div className="reveal-list">
        {pred.picks.map((pick) => {
          const isLast = last?.voterId === pick.voterId;
          const ok = pick.correct === true;
          return (
            <div
              key={pick.voterId}
              className={`reveal-row ${isLast ? 'focus' : ''} ${ok ? 'ok' : 'bad'}`}
              style={
                {
                  '--vc': colors.get(pick.voterId),
                  '--tc': colors.get(pick.targetId),
                } as CSSProperties
              }
            >
              <Token name={nameOf(state.players, pick.voterId)} color={colors.get(pick.voterId)} />
              <span className="reveal-voter">{nameOf(state.players, pick.voterId)}</span>
              <span className="reveal-arrow">→</span>
              <Token name={nameOf(state.players, pick.targetId)} color={colors.get(pick.targetId)} />
              <span className="reveal-target">{nameOf(state.players, pick.targetId)}</span>
              <span className={`reveal-tag ${ok ? 'ok' : 'bad'}`}>{ok ? `+${pred.bonus}` : 'raté'}</span>
            </div>
          );
        })}
      </div>
      {pred.awarded && <div className="tv-sub">Bonus appliqués · place au podium</div>}
      {allShown && !pred.awarded && <div className="tv-sub">En attente des bonus…</div>}
    </div>
  );
}

// --- Results -------------------------------------------------------------------

function Results({ state, colors }: { state: GameView; colors: Map<string, string> }) {
  const ranked = [...state.players].sort((a, b) => b.score - a.score);
  const podium = [ranked[1], ranked[0], ranked[2]].filter(Boolean);
  const confettiColors = ranked.length > 0 ? ranked.slice(0, 3).map((p) => colors.get(p.id)!).concat('#e0a878', '#ff2e88') : PLAYER_COLORS;
  return (
    <div className="tv-body">
      <div className="tv-main">
        <div className="tv-center">
          <div className="tv-title">Classement final</div>
          <div className="podium">
            {podium.map((p) => {
              const place = ranked.indexOf(p) + 1;
              return (
                <div key={p.id} className={`step p${place}`} style={{ '--pc': colors.get(p.id) } as CSSProperties}>
                  <span className="beam" aria-hidden="true" />
                  <Token name={p.name} color={colors.get(p.id)} className="podium-token" />
                  <span className="nm">{p.name}</span>
                  <div className="blk">
                    <span className="pl">{place}</span>
                    <span className="sc">
                      <CountUpFromZero value={p.score} delay={place === 1 ? 1400 : place === 2 ? 900 : 500} /> pt
                      {p.score > 1 ? 's' : ''}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <Confetti colors={confettiColors} count={160} duration={4.5} />
      </div>
      <Scoreboard players={state.players} chips />
    </div>
  );
}

function CountUpFromZero({ value, delay }: { value: number; delay: number }) {
  const [target, setTarget] = useState(0);
  useEffect(() => {
    const id = setTimeout(() => setTarget(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return <CountUp value={target} ms={1400} />;
}
