import type { IconType } from 'react-icons';
import type { Persona } from '../game/types.ts';
import {
  GiArmorVest, GiBattleAxe, GiBowArrow, GiBroadsword, GiCrossedSwords, GiCyberEye, GiEnergySword, GiFamas,
  GiMagicSwirl, GiCrossedPistols, GiPointySword, GiRoundShield, GiStoneSpear, GiSwitchblade, GiWarPick, GiWinchesterRifle,
} from 'react-icons/gi';

// Weapon art from game-icons.net (CC BY 3.0); the credit is on the Hero screen and in the README.
export const ICONS: Record<string, IconType> = {
  axe: GiBattleAxe, swords: GiCrossedSwords, shield: GiRoundShield, bow: GiBowArrow, pistol: GiCrossedPistols, pick: GiWarPick,
  broadsword: GiBroadsword, pointed: GiPointySword, signs: GiMagicSwirl, spear: GiStoneSpear, eye: GiCyberEye,
  rifle: GiFamas, blade: GiEnergySword, armor: GiArmorVest, knife: GiSwitchblade, longrifle: GiWinchesterRifle,
};

// A character's avatar: a crest of the weapon they are known for.
export function Crest({ persona, size = 'md' }: { persona: Persona; size?: 'sm' | 'md' | 'lg' }) {
  const Icon = ICONS[persona.armory[0]!.icon]!;
  return <span className={`crest ${size} crest-${persona.username}`} aria-hidden><Icon key={persona.username} /></span>;
}

export function PersonaCard({ persona }: { persona: Persona }) {
  const facts = [['Game', persona.game], ['Gender', persona.gender], ['Home', persona.home], ['Excels at', persona.excels], ['Character', persona.character]];
  return (
    <section key={persona.username} className="card persona swap">
      <div className="row">
        <Crest persona={persona} size="lg" />
        <h3>{persona.name}</h3>
      </div>
      <p>{persona.story}</p>
      <dl>
        {facts.map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value}</dd></div>)}
      </dl>
      <h4>Armory</h4>
      <ul className="armory">
        {persona.armory.map(({ icon, name }) => {
          const Icon = ICONS[icon]!;
          return <li key={name}><Icon aria-hidden />{name}</li>;
        })}
      </ul>
      <p className="muted">Weapon icons by the <a href="https://game-icons.net" target="_blank" rel="noreferrer">game-icons.net</a> authors, CC BY 3.0. A fan tribute for personal study; the characters belong to their owners.</p>
    </section>
  );
}
