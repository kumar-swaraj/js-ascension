import type { ReactNode } from 'react';
import type { HeroClass, QuestParams, RealmCard, Save, Screen, User } from './game/types.ts';
import type { Replica } from './game/cache.ts';
import { Component, useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { BookOpen, Flame, Hammer, Map as MapIcon, Mic, Music, Music2, RefreshCw, Trophy, Volume2, VolumeX } from 'lucide-react';
import { activeStreak, bossRun, levelOf, nemesisRun, titleOf, topicMastery, topicRun, xpForLevel } from './game/engine.ts';
import { COUNTED, QUESTIONS, REGIONS, TOPIC_NAMES } from './game/data.ts';
import { meets, standing, type Rank } from './game/rank.ts';
import { realms as readRealms } from './game/api.ts';
import { Game, useGameStore } from './game/store.ts';
import { music } from './game/music.ts';
import { FADE, RISE, SPRING } from './game/motion.ts';
import { Avatar, Backdrop, LevelUp, TitleScreen } from './components/Overlays.tsx';
import { Home } from './screens/Home.tsx';
import { Quest, type PreparedQuest } from './screens/Quest.tsx';
import { Interview } from './screens/Interview.tsx';
import { Codex } from './screens/Codex.tsx';
import { Forge } from './screens/Forge.tsx';
import { Hero } from './screens/Hero.tsx';
import { Trial } from './screens/Trial.tsx';
import { Crest } from './components/Armory.tsx';
import { personaOf } from './game/personas.ts';

type View = { screen: Screen; n: number; params?: QuestParams; quest?: PreparedQuest | null };
const NAV: [Screen, string, typeof BookOpen][] = [['home', 'World', MapIcon], ['interview', 'Interview', Mic], ['codex', 'Codex', BookOpen], ['forge', 'Forge', Hammer], ['hero', 'Hero', Trophy]];

// Builds the question list once, when the quest starts.
function prepare({ kind, topic, region: regionId, questions, title }: QuestParams, state: Save): PreparedQuest {
  if (kind === 'topic') return { kind, title: TOPIC_NAMES[topic!]!, initial: topicRun(QUESTIONS, topic!, state.qstats) };
  if (kind === 'nemesis') return { kind, title: 'Nemesis Hunt', initial: nemesisRun(QUESTIONS, state) };
  if (kind === 'drill') return { kind, title: title!, initial: questions! };
  const region = REGIONS.find((r) => r.id === regionId)!;
  return { kind, region, title: `Boss: ${region.boss}`, initial: bossRun(QUESTIONS, region.topics.map((t) => t.id), state.qstats) };
}

class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return <div className="card">Something broke on this screen: {this.state.error.message}. Pick another screen above; your progress is saved.</div>;
  }
}

export default function App({ user, initial, arrived, onSignOut }: { user: User; initial: Replica; arrived: boolean; onSignOut: () => Promise<boolean> }) {
  const store = useGameStore(user.id, initial, arrived);
  const { state, update, toasts, unsynced, replaced, notice, dismiss, news, flush } = store;
  const rank = standing(state, COUNTED, user.owner);
  // What the server lets this player know about the realms. Kept here, so the map shows it at once on return.
  const [realms, setRealms] = useState<RealmCard[]>();
  const [realmsError, setRealmsError] = useState('');
  const [gates, setGates] = useState<Rank[]>([]);
  const loadRealms = useCallback(() => {
    // Progress first: the server decides from what it has saved.
    flush().then(readRealms).then(
      (data) => { setRealms(data.realms); setGates(data.gates); setRealmsError(''); },
      (e: Error) => setRealmsError(e.message),
    );
  }, [flush]);
  const [started, setStarted] = useState(false);
  const [view, setView] = useState<View>({ screen: 'home', n: 0 });
  const [focus, setFocus] = useState(false);
  const [leaving, setLeaving] = useState<{ screen: Screen; params?: QuestParams } | null>(null);
  const active = useRef(false);

  // `unsaved`: leaving now loses something. `immersed`: hide the menus.
  const onActive = useCallback((unsaved: boolean, immersed = unsaved) => {
    active.current = unsaved;
    setFocus(immersed);
    if (!unsaved) setLeaving(null);
  }, []);

  const navigate = (screen: Screen, params?: QuestParams) => {
    setLeaving(null);
    setView((v) => ({ screen, n: v.n + 1, params, quest: screen === 'quest' ? prepare(params!, state) : null }));
    if (screen !== 'quest' && screen !== 'interview') music.play('world');
    window.scrollTo({ top: 0 });
  };
  const go = (screen: Screen, params?: QuestParams) => {
    if (active.current) return setLeaving({ screen, params });
    navigate(screen, params);
  };

  // The notice's time starts when it can be seen, which at sign-in is after the title screen. It stays longer
  // when it says where to find what was here.
  useEffect(() => {
    if (!started || !notice) return undefined;
    const t = setTimeout(() => dismiss(replaced), news.kept || news.oldTab ? 10_000 : 6000);
    return () => clearTimeout(t);
  }, [started, notice, replaced, news, dismiss]);

  // Asked again on each visit to the map, and when the rank moves.
  useEffect(() => {
    if (view.screen === 'home') loadRealms();
  }, [view.screen, view.n, rank.rank, loadRealms]);

  // The first realm: its name lives on the server with the others.
  const home = realms?.find((r) => r.state === 'open' && r.order === 1);
  const realmName = home?.state === 'open' ? home.name : undefined;
  const trial = realms?.find((r) => r.state === 'next');

  const persona = personaOf(state.avatar, user.username);
  const level = levelOf(state.xp);
  const into = state.xp - xpForLevel(level);
  const need = xpForLevel(level + 1) - xpForLevel(level);

  const [levelUp, setLevelUp] = useState<number | null>(null);
  const previous = useRef({ level, replaced });
  useEffect(() => {
    const before = previous.current;
    previous.current = { level, replaced };
    // A level that arrived with a save from another device was not earned here.
    if (level <= before.level || replaced !== before.replaced) {
      // Its timer has just been cleared, so it is taken down here rather than left up.
      setLevelUp(null);
      return undefined;
    }
    setLevelUp(level);
    music.stinger('levelup');
    const t = setTimeout(() => setLevelUp(null), 3000);
    return () => clearTimeout(t);
  }, [level, replaced]);

  // A rank earned here waits to be stamped on the seal. One that arrived from another device does not.
  const [stamp, setStamp] = useState(false);
  const onStamped = useCallback(() => setStamp(false), []);
  const ranked = useRef({ rank: rank.rank, replaced });
  useEffect(() => {
    const before = ranked.current;
    ranked.current = { rank: rank.rank, replaced };
    if (rank.rank === before.rank) return;
    setStamp(replaced === before.replaced && meets(rank.rank, before.rank));
  }, [rank.rank, replaced]);

  useEffect(() => { music.setEnabled(state.music); }, [state.music]);
  useEffect(() => { music.setVolume(state.volume); }, [state.volume]);

  const start = (cls: HeroClass) => {
    // Nothing to write when nothing changes, so opening the game does not count as playing on this device.
    if (!state.avatar.chosen || state.avatar.cls !== cls) update((s) => ({ ...s, avatar: { ...s.avatar, cls, chosen: true } }));
    music.unlock();
    music.play('world');
    setStarted(true);
  };

  if (!started) {
    return (
      <>
      <Backdrop world={persona?.username} />
      <motion.div {...FADE}>
        <TitleScreen onStart={start} mastered={topicMastery(QUESTIONS, state.qstats).mastered} total={QUESTIONS.length} avatar={state.avatar} realm={realmName} />
      </motion.div>
      </>
    );
  }

  const settings = (
    <div className="settings" role="group" aria-label="Settings">
      <button className="icon-btn" aria-pressed={state.music} aria-label="Music" title="Music" onClick={() => update((s) => ({ ...s, music: !s.music }))}>{state.music ? <Music aria-hidden /> : <Music2 aria-hidden />}</button>
      <input type="range" aria-label="Music volume" min="0" max="1" step="0.05" value={state.volume} disabled={!state.music} onChange={(e) => update((s) => ({ ...s, volume: Number(e.target.value) }))} />
      <button className="icon-btn" aria-pressed={state.sound} aria-label="Sound effects" title="Sound effects" onClick={() => update((s) => ({ ...s, sound: !s.sound }))}>{state.sound ? <Volume2 aria-hidden /> : <VolumeX aria-hidden />}</button>
    </div>
  );

  return (
    <>
    <Backdrop calm={focus} world={persona?.username} />
    <Game.Provider value={store}>
      {focus ? (
        <div className="focus-bar">{settings}</div>
      ) : (
        <header className="top">
          <button className="logo" onClick={() => go('home')}><span>JS</span> Ascension</button>
          <nav>
            {NAV.map(([id, label, Icon]) => (
              <button key={id} className={view.screen === id ? 'on' : ''} aria-current={view.screen === id ? 'page' : undefined} onClick={() => go(id)}>
                {view.screen === id && <motion.span className="nav-pill" layoutId="nav-pill" transition={SPRING} />}
                <Icon aria-hidden />{label}
              </button>
            ))}
          </nav>
          <div className="player">
            {persona ? <Crest persona={persona} size="sm" /> : <Avatar cls={state.avatar.cls} />}
            <div>
              <strong key={persona?.username} className="swap">Lv {level} · {state.avatar.name || titleOf(level)}</strong>
              <div className="bar xp"><i style={{ width: `${(into / need) * 100}%` }} /></div>
              <span className="muted">{into}/{need} XP · <Flame role="img" aria-label="Day streak" /> {activeStreak(state)}</span>
            </div>
            {settings}
          </div>
        </header>
      )}

      <AnimatePresence>
        {leaving && (
          <motion.div className="leave" role="alertdialog" aria-label="Leave this run?" {...RISE}>
          <span>{view.screen === 'trial' ? 'Leave the trial? Your answers are dropped and the clock keeps running.' : 'Leave this run? Answers so far are kept, but the run ends here.'}</span>
          <button className="btn small" autoFocus onClick={() => setLeaving(null)}>Stay</button>
          <button className="btn small ghost" onClick={() => { active.current = false; navigate(leaving.screen, leaving.params); }}>Leave</button>
          </motion.div>
        )}
      </AnimatePresence>

      {unsynced && <p className="sync-note" role="status">{unsynced === 401 ? 'Your session ended. Your progress is kept in this browser; reload to sign in again.' : 'Could not save to the database. Your progress is kept in this browser and is sent again with your next change.'}</p>}

      <AnimatePresence mode="wait" initial={false}>
      <motion.main key={view.n} {...RISE}>
        <Boundary>
          {view.screen === 'home' && <Home go={go} standing={rank} realms={realms} gates={gates} realmName={realmName} realmsError={realmsError} onRetry={loadRealms} stamp={stamp} onStamped={onStamped} />}
          {view.screen === 'trial' && <Trial card={trial?.state === 'next' ? trial : undefined} onExit={() => go('home')} onActive={onActive} />}
          {view.screen === 'quest' && <Quest {...view.quest!} onExit={() => go('home')} onActive={onActive} onAgain={() => go('quest', view.params)} />}
          {view.screen === 'interview' && <Interview onExit={() => go('home')} onActive={onActive} />}
          {view.screen === 'codex' && <Codex go={go} />}
          {view.screen === 'forge' && <Forge />}
          {view.screen === 'hero' && <Hero user={user} standing={rank} onSignOut={() => store.flush().then(onSignOut)} />}
        </Boundary>
      </motion.main>
      </AnimatePresence>

      <AnimatePresence>
        {levelUp && <motion.div key="levelup" {...FADE}><LevelUp level={levelUp} title={titleOf(levelUp)} /></motion.div>}
      </AnimatePresence>
      <div className="toasts" aria-live="polite">
        <AnimatePresence>
          {notice && (
            <motion.div key="replaced" layout className="toast plain" {...RISE}><strong><RefreshCw aria-hidden /> {news.oldTab ? 'Old tab' : 'Updated'}</strong>
              <span>
                {news.oldTab ? `A tab running an older version was set aside. Reload it.${news.kept ? ' Its progress is kept under Hero.' : ''}`
                  : news.arrival ? 'Your account’s progress was loaded. Yours is kept under Hero.'
                  : news.kept ? 'Newer progress loaded. Yours is kept under Hero.'
                  : 'Newer progress from another device or tab was loaded.'}
              </span></motion.div>
          )}
          {toasts.map((t) => (
            <motion.div key={t.id} layout className={`toast ${t.tier}`} {...RISE}><strong><Trophy aria-hidden /> Trophy unlocked</strong><span>{t.name}</span></motion.div>
          ))}
        </AnimatePresence>
      </div>
    </Game.Provider>
    </>
  );
}
