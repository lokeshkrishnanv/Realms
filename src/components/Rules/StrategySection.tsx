import { rankOf, squareLabel } from '../../engine/board';
import { BLUE, PLAYER_NAMES, PURPLE, type Square } from '../../types/game';
import { inWords, joinWords, wardenColourFacts, wardenFacts } from './diagrams';
import { useManualRules, type ManualRules } from './manualRules';
import { RuleSection } from './RulesUI';
import { SECTIONS } from './rulesNav';

interface Tip {
  title: string;
  text: string;
}

/** Blue's home edge is rank 1, Purple's is rank 8. */
const nearerBlue = (o: Square) => rankOf(o) < 7 - rankOf(o);
const nearerPurple = (o: Square) => rankOf(o) > 7 - rankOf(o);

function buildTips(m: ManualRules): Tip[] {
  const shadowNodes = m.shadowNodes;
  const shadowNodeText = joinWords(shadowNodes.map(squareLabel));
  const colour = wardenColourFacts(m.rules);
  const wardens = wardenFacts(m.rules);
  // Standard: one Warden on each colour, each on the colour of its own board's nodes.
  const bothColours = wardens.some((w) => w.dark) && wardens.some((w) => !w.dark);
  const first = m.rules.firstPlayer;
  const limit = m.rules.noProgressLimit;
  const all = m.need >= m.total;
  const tips: Tip[] = [];

  if (shadowNodes.length === 1) {
    tips.push({
      title: 'Contest the Shadow node early',
      text: `${shadowNodeText} is the only node in the Shadow, so every win on the nodes runs through it, and each side starts with just ${inWords(
        m.army.shadow,
      )} pieces on that board. Get there first and make it expensive to take.`,
    });
  } else if (all && m.total > 2) {
    tips.push({
      title: 'One blocked node holds the game',
      text: `Needing all ${inWords(m.total)} nodes at once means a defender only has to keep one of them blocked. To win, threaten two nodes at the same time, so a single block is not enough.`,
    });
  } else if (!all) {
    tips.push({
      title: `Choose your ${inWords(m.need)}`,
      text: `Any ${inWords(m.need)} of the ${inWords(m.total)} nodes win, so you never need every one. ${
        m.surfaceNodes.length === 2 && m.shadowNodes.length === 2 && m.need === 3
          ? 'Take both nodes on the board where you are stronger and one on the other, and keep your opponent guessing which one.'
          : 'Concentrate on the nodes you can hold and leave the hardest one to your opponent.'
      }`,
    });
  }
  tips.push(
    m.gate
      ? {
          title: 'Your Shifter is a door',
          text: `Any piece standing next to your Shifter can cross to the other board. Park the Shifter beside the pieces you want to move, not where they need to go, and they can step through one by one; keep their twin squares on the other board clear. Lose the Shifter and the door closes for good.`,
        }
      : {
          title: 'Your Shifter is your reinforcement',
          text: `A win on the nodes needs ${inWords(m.surfaceNodes.length)} occupier${m.surfaceNodes.length === 1 ? '' : 's'} on the Surface and ${inWords(
            shadowNodes.length,
          )} in the Shadow. The Shifter is the only piece that can bring an extra piece across to whichever board is short: keep it alive, and keep its mirror square free when you need it.`,
        },
  );
  if (bothColours) {
    const eachOwn = wardens.every((w) => w.ownNodes.length > 0);
    tips.push({
      title: 'Keep your Wardens near the nodes',
      text: `A Warden next to a node can shield the node holder at the critical moment. Even unused, the threat of a shield save forces your opponent to prepare more than one attack.${
        eachOwn ? ' Each of your Wardens starts on the colour of its own board’s nodes, so it can also hold one itself.' : ''
      } You have one shield between them${m.cooldown ? `, and it recharges for ${m.cooldown} moves after each use` : ''}: choose the moment, and the Warden.`,
    });
  } else if (shadowNodes.length > 0) {
    const one = shadowNodes.length === 1;
    tips.push({
      title: one ? 'Keep the Warden near the Shadow node' : 'Keep the Warden near the Shadow nodes',
      text: `A Warden next to ${one ? shadowNodeText : 'a Shadow node'} can shield the node holder at the critical moment. Even unused, the threat of a shield save forces your opponent to prepare more than one attack.${
        colour.startsDark
          ? colour.nodeSameColour
            ? one
              ? ' Wardens live on dark squares, and the Shadow node is one, so a Warden can also hold it.'
              : ` Wardens live on dark squares, and ${shadowNodeText} are dark too, so a Warden can also hold either.`
            : ` Wardens live on dark squares and not every Shadow node is one, so look at which nodes your Warden can hold.`
          : ''
      }`,
    });
  }
  if (m.rams) {
    tips.push({
      title: 'Use the Ram to open a node',
      text: 'A push drives a defender off a node without a trade, and the Ram stays where it is. It works the other way too: a node holder with a piece standing right behind it, as seen from the Ram, cannot be pushed off.',
    });
  }
  if (m.rules.recruitment) {
    tips.push(
      {
        title: 'Every capture counts twice',
        text: 'A capture takes a piece from your opponent and puts it in your reserve. An even trade is no longer even if only one side can recruit at once, and a piece you lose may come back against you.',
      },
      {
        title: 'Recruit where it works next turn',
        text: 'A recruit enters at the back, so place it where it is useful at once: a Tower on a file leading to a node, a defender next to a node you hold, a piece beside your Shifter ready to cross. A recruit in the wrong corner is a wasted turn.',
      },
    );
  }
  tips.push(
    {
      title: 'Towers need open lines',
      text: 'Any piece blocks a Tower, including your own. Open lanes for yours, and drop a cheap blocker into an enemy Tower’s path to a node.',
    },
    {
      title: 'Respect the Lancer',
      text: 'Lancer jumps ignore walls of defenders. Before you settle on a node, look at every square an L-jump away from it.',
    },
    {
      title: 'Count the immediate threats',
      text: `Whenever a player is one node short of ${all ? 'the full set' : `the ${inWords(m.need)} they need`}, ask: can the missing node be reached next turn? If your opponent threatens it, block the path, capture the attacker or raise your shield, now.`,
    },
  );
  if (m.elimination) {
    tips.push({
      title: 'Count the pieces too',
      text: 'Capturing every enemy piece also wins. A side reduced to a few pieces can be hunted down even while it blocks a node, so late in the game material can decide after all.',
    });
  }
  tips.push(
    {
      title: 'Trade into a position they cannot win on the nodes',
      text: `${
        m.gate
          ? 'Capture the enemy Shifter and its gate closes: the rest of that army can never change boards again.'
          : 'Non-Shifters never change board.'
      } ${
        bothColours ? 'Each Warden only ever reaches squares of its own colour' : 'Wardens only reach dark squares'
      }, so the right captures can leave your opponent unable to ever fill ${m.needText} nodes.${
        m.elimination ? ' From then on they can only win by capturing every one of your pieces.' : ' From then on, the worst that can happen to you is a draw.'
      }`,
    },
    {
      title: 'Don’t overvalue the Core',
      text: 'It is worth the most in trades, but capturing it ends nothing by itself. A Core on a node is simply a sturdy defender, and a Core hunt can cost you the tempo you needed for the nodes.',
    },
    {
      title: `Mind the ${limit}-half-move clock`,
      text: m.captureOnlyCounter
        ? `Under the ${m.label} only captures reset the no-progress counter; stepping on and off a node${m.rams ? ', or pushing a piece,' : ''} does not. Ahead? Keep forcing exchanges. Behind? A solid, patient defence may hold the draw.`
        : `Under the ${m.label}, captures and node changes reset the no-progress counter. Ahead? Keep making progress. Behind? A solid, patient defence may hold the draw.`,
    },
  );

  // Geometry of the layout: which nodes sit nearer which home edge.
  const blueSide = m.objectives.filter(nearerBlue);
  const purpleSide = m.objectives.filter(nearerPurple);
  const nodeRanks = [...new Set(m.objectives.map((o) => rankOf(o) + 1))];
  if (blueSide.length === m.objectives.length && first === BLUE) {
    tips.push({
      title: `As ${PLAYER_NAMES[PURPLE]}, contest rather than race`,
      text: `Under the ${m.label} the nodes sit on rank ${joinWords(nodeRanks.map(String))}, nearer ${PLAYER_NAMES[BLUE]}’s home rows, and ${PLAYER_NAMES[BLUE]} moves first. Expect ${PLAYER_NAMES[BLUE]} to arrive first and plan to challenge occupied nodes instead of racing for empty ones.`,
    });
  } else if (blueSide.length > 0 && purpleSide.length > 0) {
    const names = (list: Square[]) => joinWords(list.map(squareLabel));
    const is = (list: Square[]) => (list.length === 1 ? 'is' : 'are');
    const balanced = blueSide.length === purpleSide.length;
    const tempo =
      first === BLUE && purpleSide.length > blueSide.length
        ? ` ${PLAYER_NAMES[BLUE]} moves first, ${PLAYER_NAMES[PURPLE]} starts nearer ${inWords(purpleSide.length)} of the ${inWords(
            m.objectives.length,
          )} nodes, and that nearness offsets the extra tempo.`
        : balanced
          ? ' Neither side is nearer overall.'
          : '';
    tips.push({
      title: 'Know which nodes are nearer to you',
      text: `Under the ${m.label}, ${names(blueSide)} ${is(blueSide)} nearer ${PLAYER_NAMES[BLUE]}’s home rows and ${names(purpleSide)} ${is(
        purpleSide,
      )} nearer ${PLAYER_NAMES[PURPLE]}’s.${tempo} Plan which nodes you can reach first and which you will have to take from your opponent.`,
    });
  }
  return tips;
}

export function StrategySection() {
  const m = useManualRules();
  const tips = buildTips(m);
  return (
    <RuleSection
      section={SECTIONS.strategy}
      lead="The rules fit on a page; the strategy does not. These principles will carry you through your first games."
    >
      <ol className="grid gap-x-12 gap-y-7 md:grid-cols-2">
        {tips.map((t, i) => (
          <li key={t.title} className="grid grid-cols-[2.25rem_minmax(0,1fr)] border-t border-line pt-4">
            <span className="display text-[20px] leading-[1.1] text-fg-3" aria-hidden>
              {i + 1}
            </span>
            <div>
              <h3 className="text-[15px] font-medium leading-snug text-fg">{t.title}</h3>
              <p className="mt-1.5 text-[14px] leading-[1.6] text-fg-2">{t.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </RuleSection>
  );
}
