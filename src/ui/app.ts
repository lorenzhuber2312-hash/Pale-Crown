// App shell: owns content, meta state, current run and screen switching. Autosaves after every change.
import type { Content, RunState } from '../engine/types.ts';
import { Session } from '../engine/session.ts';
import { addToHallOfFame, migrateMeta, migrateRun, newMeta, type MetaState } from '../engine/save.ts';
import { hallEntry } from '../engine/progression.ts';
import { getStore } from '../platform/storage.ts';

const RUN_KEY = 'pc.run';
const META_KEY = 'pc.meta';

export type Screen = (app: App) => HTMLElement;

export class App {
  readonly c: Content;
  meta: MetaState = newMeta();
  session: Session | null = null;
  readonly root: HTMLElement;
  private cleanup: (() => void)[] = [];

  constructor(content: Content, root: HTMLElement) {
    this.c = content;
    this.root = root;
  }

  async load(): Promise<void> {
    const store = getStore();
    try {
      const m = await store.get(META_KEY);
      if (m) this.meta = migrateMeta(JSON.parse(m));
    } catch (e) {
      console.warn('meta unreadable, starting fresh', e);
    }
    try {
      const r = await store.get(RUN_KEY);
      const run = r ? migrateRun(JSON.parse(r) as RunState) : null;
      if (run && !run.ended) this.session = new Session(this.c, run);
    } catch (e) {
      console.warn('run unreadable', e);
    }
  }

  get run(): RunState | null {
    return this.session?.run ?? null;
  }

  async saveRun(): Promise<void> {
    const store = getStore();
    if (this.session && !this.session.run.ended) await store.set(RUN_KEY, JSON.stringify(this.session.run));
    else await store.remove(RUN_KEY);
  }

  async saveMeta(): Promise<void> {
    await getStore().set(META_KEY, JSON.stringify(this.meta));
  }

  startRun(run: RunState): void {
    this.session = new Session(this.c, run);
    this.meta.runsStarted += 1;
    void this.saveRun();
    void this.saveMeta();
  }

  /** Called once when a run has ended: hall of fame, bestiary. Returns rank (0-based) or -1. */
  finishRun(): number {
    const run = this.run;
    if (!run?.ended || run.ended.recorded) return -1;
    run.ended.recorded = true;
    for (const [id, n] of Object.entries(run.kills)) this.meta.bestiary[id] = (this.meta.bestiary[id] ?? 0) + n;
    for (const a of run.achievements) if (!this.meta.achievements.includes(a)) this.meta.achievements.push(a);
    const rank = addToHallOfFame(this.meta, hallEntry(run));
    void this.saveMeta();
    void this.saveRun();
    return rank;
  }

  replaceAll(run: RunState | null, meta: MetaState): void {
    this.meta = meta;
    this.session = run && !run.ended ? new Session(this.c, run) : null;
    void this.saveMeta();
    void this.saveRun();
  }

  abandonRun(): void {
    this.session = null;
    void this.saveRun();
  }

  /** Register a cleanup for the current screen (listeners, animation frames). */
  onLeave(fn: () => void): void {
    this.cleanup.push(fn);
  }

  show(screen: Screen): void {
    for (const fn of this.cleanup.splice(0)) fn();
    this.root.replaceChildren(screen(this));
    this.root.scrollTop = 0;
  }
}
