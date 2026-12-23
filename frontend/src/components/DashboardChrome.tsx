import {
  Columns3,
  Cpu,
  Grid2X2,
  History,
  House,
  Layers3,
  ListTree,
  Network,
  RefreshCw,
  Search,
} from 'lucide-react';
import type { ChangeEvent, KeyboardEvent, ReactNode } from 'react';
import { COMMON_DEV_PORTS } from '../processUtils';
import type { ProcessSummary } from '../types';
import { ThemeSwitcher } from './ThemeSwitcher';

export type ViewMode = 'table' | 'cards' | 'ports';
type StatusState = 'live' | 'refreshing' | 'stale';

export function BrandMark() {
  // The same logo as the favicon. The link around it already has an accessible name.
  return <img className="brand-mark" src="/favicon.svg" alt="" width={42} height={42} />;
}

export function AppNavigation({
  summary,
  isOnline,
  activeSection,
}: {
  summary: ProcessSummary;
  isOnline: boolean;
  /** The id of the section currently in view, e.g. "workspace". */
  activeSection?: string;
}) {
  const commonPortCount = summary.active_ports.filter((port) =>
    (COMMON_DEV_PORTS as readonly number[]).includes(port),
  ).length;

  const navItems: Array<{
    href: string;
    label: string;
    Icon: typeof House;
    count?: number;
  }> = [
    { href: '#overview', label: 'Overview', Icon: House },
    { href: '#dev-ports', label: 'Dev ports', Icon: Network, count: commonPortCount },
    { href: '#workspace', label: 'Processes', Icon: Layers3, count: summary.process_count },
    { href: '#activity', label: 'Activity', Icon: History },
  ];

  return (
    <aside className="app-navigation">
      {/* The label includes the visible words (WCAG "label in name"); it is also the only name
          the link has once the sidebar shrinks to icons. */}
      <a className="nav-brand" href="#overview" aria-label="Server-View local command center, overview">
        <BrandMark />
        <span className="brand-copy">
          <strong>SERVER-VIEW</strong> <small>LOCAL COMMAND CENTER</small>
        </span>
      </a>
      <nav className="nav-links" aria-label="Main navigation">
        {navItems.map(({ href, label, Icon, count }) => (
          <a
            className="nav-link"
            href={href}
            aria-label={count === undefined ? label : `${label} ${count}`}
            // This is one long page, so "location" is the honest state, not "page".
            aria-current={href === `#${activeSection}` ? 'location' : undefined}
            key={label}
          >
            <Icon size={18} strokeWidth={1.7} aria-hidden="true" />
            <span>{label}</span>
            {count !== undefined ? <> <span className="nav-count">{count}</span></> : null}
          </a>
        ))}
      </nav>
      <div className="agent-status">
        <span className={isOnline ? 'online-dot' : 'online-dot is-offline'} />
        <span><strong>{isOnline ? 'Agent online' : 'Agent reconnecting'}</strong><small>127.0.0.1:8008</small></span>
      </div>
    </aside>
  );
}

export function DashboardHeader({
  hostName,
  statusState,
  statusLabel,
  isRefreshing,
  compact,
  onToggleCompact,
  onRefresh,
}: {
  hostName: string;
  statusState: StatusState;
  statusLabel: string;
  isRefreshing: boolean;
  compact: boolean;
  onToggleCompact: () => void;
  onRefresh: () => void;
}) {
  return (
    <header className="dashboard-header">
      <div className="hero-copy">
        <p className="eyebrow">WORKSTATION / {hostName.toUpperCase()}</p>
        <h1>Local services, <em>clearly.</em></h1>
        <p className="hero-description">
          A focused command center for organizing the same live process data.
        </p>
      </div>
      <div className="header-controls">
        <span className="status-pill" data-state={statusState} role="status" aria-live="polite">{statusLabel}</span>
        <ThemeSwitcher />
        <button className="control-button" type="button" aria-pressed={compact} onClick={onToggleCompact}>
          <Columns3 size={17} strokeWidth={1.7} />
          <span>{compact ? 'Comfortable' : 'Compact'}</span>
        </button>
        <button className="control-button" type="button" onClick={onRefresh} disabled={isRefreshing}>
          <RefreshCw size={17} strokeWidth={1.7} className={isRefreshing ? 'is-spinning' : undefined} />
          <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
        </button>
      </div>
    </header>
  );
}

function SummaryMetric({
  icon,
  label,
  value,
  detail,
  id,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  detail: string;
  id?: string;
}) {
  return (
    <article className="summary-metric" id={id}>
      <span className="metric-icon">{icon}</span>
      <span className="metric-copy">
        <span className="metric-label">{label}</span>
        <strong>{value}</strong>
        <small>{detail}</small>
      </span>
    </article>
  );
}

export function SummaryBand({ summary, isOnline }: { summary: ProcessSummary; isOnline: boolean }) {
  const conflicts = summary.conflict_count ?? 0;
  const healthScore = isOnline ? (conflicts > 0 ? 86 : 98) : 68;
  return (
    <section className="summary-band" aria-label="System summary">
      <SummaryMetric
        icon={<Layers3 size={22} strokeWidth={1.7} />}
        label="Processes"
        value={String(summary.process_count)}
        detail={`across ${summary.group_count ?? 0} projects`}
      />
      <SummaryMetric
        icon={<Cpu size={22} strokeWidth={1.7} />}
        label="Memory"
        value={`${summary.total_memory_mb.toFixed(1)} MB`}
        detail={`${(summary.memory_percent ?? 0).toFixed(1)}% of system RAM`}
      />
      <SummaryMetric
        id="ports"
        icon={<Network size={22} strokeWidth={1.7} />}
        label="Listening ports"
        value={String(summary.active_ports.length)}
        detail={conflicts ? `${conflicts} conflict${conflicts === 1 ? '' : 's'} detected` : 'no conflicts detected'}
      />
      <article className="summary-metric health-metric">
        <span className="health-ring" style={{ '--health': healthScore } as React.CSSProperties}>{healthScore}</span>
        <span className="metric-copy">
          <span className="metric-label">Dev health</span>
          <strong>{healthScore > 90 ? 'Excellent' : healthScore > 75 ? 'Good' : 'Attention'}</strong>
          <small>{isOnline ? 'All services responding' : 'Agent connection degraded'}</small>
        </span>
      </article>
    </section>
  );
}

const modeMeta: Record<ViewMode, { label: string; kicker: string; heading: string; Icon: typeof ListTree }> = {
  table: { label: 'Grouped table', kicker: 'Precision view', heading: 'Scan every process at once', Icon: ListTree },
  cards: { label: 'Project cards', kicker: 'Project view', heading: 'See services in their project context', Icon: Grid2X2 },
  ports: { label: 'Port map', kicker: 'Network view', heading: 'Follow ports back to their owners', Icon: Network },
};

export const VIEW_PANEL_ID = 'view-panel';
export const viewTabId = (mode: ViewMode) => `view-tab-${mode}`;

export function WorkspaceHeader({
  mode,
  onModeChange,
}: {
  mode: ViewMode;
  onModeChange: (mode: ViewMode) => void;
}) {
  const entries = Object.entries(modeMeta) as [ViewMode, (typeof modeMeta)[ViewMode]][];
  const modes = entries.map(([value]) => value);

  // The WAI-ARIA tabs pattern: the tab row is one tab stop, and the arrow keys move within it.
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = modes.indexOf(mode);
    let next: number;
    switch (event.key) {
      case 'ArrowRight':
        next = (index + 1) % modes.length;
        break;
      case 'ArrowLeft':
        next = (index - 1 + modes.length) % modes.length;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = modes.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    onModeChange(modes[next]);
    document.getElementById(viewTabId(modes[next]))?.focus();
  }

  return (
    <div className="workspace-heading">
      <div>
        <p className="eyebrow">{modeMeta[mode].kicker}</p>
        <h2>{modeMeta[mode].heading}</h2>
      </div>
      <div className="view-tabs" role="tablist" aria-label="Choose a viewing mode" onKeyDown={handleKeyDown}>
        {entries.map(([value, meta]) => (
          <button
            type="button"
            role="tab"
            id={viewTabId(value)}
            aria-selected={mode === value}
            aria-controls={VIEW_PANEL_ID}
            // Only the selected tab is in the tab order; the arrow keys reach the others.
            tabIndex={mode === value ? 0 : -1}
            className={mode === value ? 'view-tab is-active' : 'view-tab'}
            onClick={() => onModeChange(value)}
            key={value}
          >
            <meta.Icon size={16} strokeWidth={1.7} aria-hidden="true" />
            {meta.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ProcessToolbar({
  query,
  showing,
  total,
  onQueryChange,
}: {
  query: string;
  showing: number;
  total: number;
  onQueryChange: (value: string) => void;
}) {
  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    onQueryChange(event.target.value);
  }
  return (
    <div className="toolbar-row">
      <div className="process-toolbar">
        <label className="visually-hidden" htmlFor="process-search">Search</label>
        <Search size={17} strokeWidth={1.7} aria-hidden="true" />
        <input
          id="process-search"
          type="search"
          placeholder="Search name, command, directory, port, or PID"
          value={query}
          onChange={handleChange}
        />
      </div>
      <span className="showing-count" role="status">SHOWING {showing} OF {total}</span>
    </div>
  );
}
