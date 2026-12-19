import type { Change, Content, HeroState, StatKey } from '../engine/types.ts';

export function makeT(c: Content) {
  return (key: string) => c.strings[key] ?? key;
}

export function className(c: Content, classId: string, gender: 'm' | 'f'): string {
  return c.classes[classId]?.name[gender] ?? classId;
}

export function heroClassName(c: Content, hero: HeroState): string {
  return className(c, hero.classId, hero.gender);
}

const sign = (n: number) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);

export function formatChange(c: Content, ch: Change): string | null {
  const t = makeT(c);
  switch (ch.type) {
    case 'hp': return ch.amount ? `${sign(ch.amount)} LP` : null;
    case 'mana': return ch.amount ? `${sign(ch.amount)} Mana` : null;
    case 'gold': return ch.amount ? `${sign(ch.amount)} Gold` : null;
    case 'xp': return `+${ch.amount} EP`;
    case 'levelUp': return `Stufe ${ch.level} erreicht`;
    case 'item': return `Erhalten: ${c.items[ch.item]?.name ?? ch.item}${ch.count > 1 ? ` ×${ch.count}` : ''}`;
    case 'removeItem': return `Abgegeben: ${c.items[ch.item]?.name ?? ch.item}${ch.count > 1 ? ` ×${ch.count}` : ''}`;
    case 'companion': return `${c.companions[ch.id]?.name ?? ch.id} schließt sich an`;
    case 'companionLeft': return `${c.companions[ch.id]?.name ?? ch.id} geht eigene Wege`;
    case 'travel': return `Reise nach ${c.regions[ch.region]?.name ?? ch.region}`;
    case 'rest': return 'Ausgeruht';
    case 'journal': return 'Tagebuch ergänzt';
    case 'slot': return `Neuer Platz: ${t('slot.' + ch.slot)}`;
    case 'bag': return `+${ch.amount} Taschenplätze`;
    case 'score': return `+${ch.amount} Punkte`;
    case 'achievement': return `Erfolg: ${ch.id}`;
    case 'skill': return `Neuer Skill: ${c.skills[ch.id]?.name ?? ch.id}`;
    case 'secret': return 'Geheimnis entdeckt';
    case 'purify': return ch.count ? 'Der Fluch ist gebrochen' : null;
    case 'shop': case 'forge': case 'combat': case 'death': return null;
  }
}

export function statName(c: Content, k: StatKey, short = false): string {
  return c.strings[(short ? 'statShort.' : 'stat.') + k] ?? k;
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return isNaN(+d) ? '' : d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}
