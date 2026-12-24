import { useParams, useSearchParams, Link } from 'react-router-dom';
import { Bot, LayoutDashboard, ListOrdered, MessageSquareText, MessagesSquare, Target } from 'lucide-react';
import { LiveMatchProvider, useLiveMatch } from '../context/LiveMatchContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { MatchTabs } from '../components/layout/MatchTabs.jsx';
import { Scoreboard } from '../components/scoreboard/Scoreboard.jsx';
import { BattersBowlerCard } from '../components/scoreboard/BattersBowlerCard.jsx';
import { InningsSummaryCard } from '../components/scoreboard/InningsSummaryCard.jsx';
import { CommentaryFeed } from '../components/commentary/CommentaryFeed.jsx';
import { PredictionPanel } from '../components/predictions/PredictionPanel.jsx';
import { MyPredictions } from '../components/predictions/MyPredictions.jsx';
import { LeaderboardTable } from '../components/leaderboard/LeaderboardTable.jsx';
import { ChatPanel } from '../components/chat/ChatPanel.jsx';
import { AskPanel } from '../components/ask-match/AskPanel.jsx';
import { WicketAlertToggle } from '../components/common/WicketAlertToggle.jsx';
import { AdminSimulatorControls } from '../components/common/AdminSimulatorControls.jsx';
import { ErrorState } from '../components/common/States.jsx';

const TABS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'commentary', label: 'Commentary', icon: MessageSquareText },
  { id: 'predictions', label: 'Predictions', icon: Target },
  { id: 'leaderboard', label: 'Leaderboard', icon: ListOrdered },
  { id: 'fanzone', label: 'Fan Zone', icon: MessagesSquare },
  { id: 'ask', label: 'Ask the Match', icon: Bot },
];

function TabContent({ tab }) {
  switch (tab) {
    case 'commentary':
      return <CommentaryFeed />;
    case 'predictions':
      return (
        <>
          <PredictionPanel />
          <MyPredictions />
        </>
      );
    case 'leaderboard':
      return <LeaderboardTable />;
    case 'fanzone':
      return <ChatPanel />;
    case 'ask':
      return <AskPanel />;
    default:
      return (
        <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-1">
            <BattersBowlerCard />
            {/* On large screens the prediction panel lives in the sidebar. */}
            <div className="lg:hidden"><PredictionPanel /></div>
          </div>
          <InningsSummaryCard />
          <CommentaryFeed compact />
        </>
      );
  }
}

function MatchCentre() {
  const { matchId, snapshotQuery } = useLiveMatch();
  const { isAdmin } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'overview';
  const setTab = (id) => setParams(id === 'overview' ? {} : { tab: id }, { replace: true });

  if (snapshotQuery.isError) {
    const missing = snapshotQuery.error?.status === 404;
    return (
      <div className="panel">
        <ErrorState
          title={missing ? 'Match not found' : "Couldn't load the match"}
          error={missing ? { message: 'This match does not exist. Try the live demo match.' } : snapshotQuery.error}
          onRetry={missing ? undefined : snapshotQuery.refetch}
        />
        {missing && <p className="pb-6 text-center"><Link className="font-semibold text-pitch-400" to="/match/demo">Open the live demo match</Link></p>}
      </div>
    );
  }

  const sidebar = tab === 'predictions' ? ['leaderboard'] : tab === 'leaderboard' ? ['prediction'] : ['prediction', 'leaderboard'];

  return (
    <div className="space-y-4">
      {isAdmin && <AdminSimulatorControls matchId={matchId} />}
      <Scoreboard />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          <MatchTabs tabs={TABS} active={tab} onChange={setTab} />
          <div role="tabpanel" id={`match-panel-${tab}`} aria-labelledby={`match-tab-${tab}`} tabIndex={0} className="space-y-4 pt-4 focus:outline-none">
            {tab === 'overview' && (
              <div className="flex justify-end">
                <WicketAlertToggle />
              </div>
            )}
            <TabContent tab={tab} />
          </div>
        </div>
        <aside className="hidden space-y-4 self-start lg:sticky lg:top-[72px] lg:block" aria-label="Predictions and leaderboard">
          {sidebar.includes('prediction') && <PredictionPanel />}
          {sidebar.includes('leaderboard') && <LeaderboardTable limit={5} title="Top fans" />}
        </aside>
      </div>
    </div>
  );
}

export function MatchCentrePage() {
  const { matchId } = useParams();
  return (
    <LiveMatchProvider key={matchId} matchId={matchId}>
      <MatchCentre />
    </LiveMatchProvider>
  );
}
