import { useLiveMatch } from '../../context/LiveMatchContext.jsx';
import { Panel } from '../common/Panel.jsx';
import { LoadingBlock } from '../common/States.jsx';
import { strikeRate } from '../../utils/cricket.js';
import { Users } from 'lucide-react';

const th = 'px-2 py-2 text-right text-[11px] font-semibold tracking-wider text-fg-subtle uppercase';
const td = 'px-2 py-2.5 text-right tabular';

export function BattersBowlerCard() {
  const { latestBall } = useLiveMatch();
  if (!latestBall) {
    return (
      <Panel title="At the crease" icon={Users}>
        <LoadingBlock label="Loading batters" />
      </Panel>
    );
  }
  const { batters, bowlerFigures: bowler } = latestBall;

  return (
    <Panel title="At the crease" icon={Users} bodyClassName="p-0">
      <table className="w-full text-sm">
        <caption className="sr-only">Current batters and bowler</caption>
        <thead className="border-b border-ink-700">
          <tr>
            <th scope="col" className={`${th} pl-4 text-left`}>Batter</th>
            <th scope="col" className={th}>R</th>
            <th scope="col" className={th}>B</th>
            <th scope="col" className={th}>4s</th>
            <th scope="col" className={th}>6s</th>
            <th scope="col" className={`${th} pr-4`}>SR</th>
          </tr>
        </thead>
        <tbody>
          {batters.map((batter) => (
            <tr key={batter.name} className="border-b border-ink-700/60 last:border-0">
              <th scope="row" className="py-2.5 pl-4 text-left font-medium">
                <span className={batter.onStrike ? 'text-fg' : 'text-fg-muted'}>{batter.name}</span>
                {batter.onStrike && <span className="ml-1.5 text-pitch-400" aria-label="on strike">*</span>}
              </th>
              <td className={`${td} font-bold`}>{batter.runs}</td>
              <td className={`${td} text-fg-muted`}>{batter.balls}</td>
              <td className={`${td} text-fg-muted`}>{batter.fours}</td>
              <td className={`${td} text-fg-muted`}>{batter.sixes}</td>
              <td className={`${td} pr-4 text-fg-muted`}>{strikeRate(batter.runs, batter.balls)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {bowler && (
        <table className="w-full border-t border-ink-700 bg-ink-800/50 text-sm">
          <caption className="sr-only">Current bowler</caption>
          <thead>
            <tr>
              <th scope="col" className={`${th} pl-4 text-left`}>Bowler</th>
              <th scope="col" className={th}>O</th>
              <th scope="col" className={th}>R</th>
              <th scope="col" className={th}>W</th>
              <th scope="col" className={`${th} pr-4`}>Econ</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row" className="py-2.5 pl-4 text-left font-medium">{bowler.name}</th>
              <td className={td}>{bowler.overs}</td>
              <td className={td}>{bowler.runs}</td>
              <td className={`${td} font-bold`}>{bowler.wickets}</td>
              <td className={`${td} pr-4 text-fg-muted`}>{economy(bowler)}</td>
            </tr>
          </tbody>
        </table>
      )}
    </Panel>
  );
}

function economy({ overs, runs }) {
  const [full, balls] = overs.split('.').map(Number);
  const legal = full * 6 + balls;
  return legal ? ((runs * 6) / legal).toFixed(2) : '0.00';
}
