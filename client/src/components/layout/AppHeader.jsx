import { Link, NavLink, useNavigate } from 'react-router-dom';
import { LogOut, ShieldCheck, UserRound } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { LiveDot } from '../common/LiveIndicator.jsx';
import { Button } from '../common/Button.jsx';
import { cx, initials } from '../../utils/format.js';

function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2" aria-label="Krikbuzz Live home">
      <span className="relative flex size-8 items-center justify-center rounded-lg bg-ink-700">
        <span className="size-4 rounded-full border-[3px] border-pitch-400" />
        <LiveDot className="absolute -top-0.5 -right-0.5 size-2" />
      </span>
      <span className="font-display text-xl leading-none font-bold tracking-wide">
        KRIKBUZZ <span className="text-pitch-400">LIVE</span>
      </span>
    </Link>
  );
}

const navClass = ({ isActive }) =>
  cx('rounded-md px-3 py-1.5 text-sm font-medium transition-colors', isActive ? 'bg-ink-700 text-fg' : 'text-fg-muted hover:text-fg');

export function AppHeader() {
  const { user, isAdmin, logout, status } = useAuth();
  const navigate = useNavigate();

  return (
    <header className="sticky top-0 z-30 border-b border-ink-700 bg-ink-900/95 backdrop-blur supports-[backdrop-filter]:bg-ink-900/80">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
        <div className="flex items-center gap-6">
          <Logo />
          <nav aria-label="Primary" className="hidden items-center gap-1 sm:flex">
            <NavLink to="/" end className={navClass}>Matches</NavLink>
            <NavLink to="/match/demo" className={navClass}>
              <span className="inline-flex items-center gap-1.5"><LiveDot className="size-1.5" /> Live centre</span>
            </NavLink>
          </nav>
        </div>

        {user ? (
          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-2 text-sm sm:flex">
              <span className="text-fg-muted">Hi,</span>
              <span className="max-w-32 truncate font-semibold">{user.name}</span>
            </span>
            {isAdmin && (
              <span className="inline-flex items-center gap-1 rounded-md bg-pitch-900 px-2 py-0.5 text-xs font-semibold text-pitch-300" title="Administrator">
                <ShieldCheck className="size-3.5" aria-hidden="true" /> Admin
              </span>
            )}
            <span className="flex size-8 items-center justify-center rounded-full bg-ink-700 text-xs font-bold" aria-hidden="true">
              {initials(user.name)}
            </span>
            <Button variant="ghost" size="sm" onClick={() => { logout(); navigate('/'); }} aria-label="Log out">
              <LogOut className="size-4" aria-hidden="true" />
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            {status === 'checking' ? (
              <span className="text-sm text-fg-subtle">…</span>
            ) : (
              <>
                <Link to="/login" className="rounded-md px-3 py-1.5 text-sm font-medium text-fg-muted hover:text-fg">Log in</Link>
                <Link to="/signup" className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-pitch-400 px-3 text-sm font-semibold text-ink-950 hover:bg-pitch-300">
                  <UserRound className="size-4" aria-hidden="true" /> Join
                </Link>
              </>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
