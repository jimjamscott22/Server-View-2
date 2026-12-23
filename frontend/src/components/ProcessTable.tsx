import { ChevronDown, ChevronRight, Folder } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { AlertKind } from '../alerts';
import { processKey } from '../alerts';
import { TREND_WINDOW_MINUTES } from '../trends';
import type { TrendPoint } from '../trends';
import { KindBadge } from './KindBadge';
import { Sparkline } from './Sparkline';
import { formatUptime } from '../processUtils';
import type { RenderGroup } from '../processUtils';
import type { ProcessInfo } from '../types';

type StopError = { pid: number; message: string };

function statusClass(status: string): string {
  const value = status.toLowerCase();
  if (value.includes('run')) {
    return 'status status-ok';
  }
  if (['zombie', 'dead', 'stopped'].some((flag) => value.includes(flag))) {
    return 'status status-bad';
  }
  return 'status';
}

function Ports({ ports, conflictPorts }: { ports: number[]; conflictPorts: Set<number> }) {
  if (ports.length === 0) {
    return <span className="muted">None</span>;
  }

  return (
    <div className="port-list" aria-label="Listening ports">
      {ports.map((port) => {
        const inConflict = conflictPorts.has(port);
        return (
          <span
            className={inConflict ? 'port port-conflict' : 'port'}
            key={port}
            title={inConflict ? 'Claimed by more than one process' : undefined}
          >
            {port}
          </span>
        );
      })}
    </div>
  );
}

/** Docker port owners can't be stopped, so they can't be selected for a bulk stop either. */
export function isStoppable(process: ProcessInfo): boolean {
  return process.category !== 'docker';
}

function ProcessRow({
  process,
  isChild,
  isSelected,
  isChecked,
  alertKinds,
  conflictPorts,
  stopError,
  onStop,
  onToggleCheck,
  trend,
  trendNow,
}: {
  process: ProcessInfo;
  isChild: boolean;
  isSelected: boolean;
  isChecked: boolean;
  alertKinds: Set<AlertKind> | undefined;
  /** Recent readings, oldest first; no sparkline until there are two. */
  trend: TrendPoint[] | undefined;
  /** Epoch seconds at the sparklines' right edge. */
  trendNow: number;
  conflictPorts: Set<number>;
  stopError: StopError | null;
  onStop: (process: ProcessInfo) => void;
  onToggleCheck: (process: ProcessInfo) => void;
}) {
  const isRestricted = !process.command && !process.cwd;
  const failedStop = stopError?.pid === process.pid ? stopError : null;
  const rowClass = [
    isChild ? 'row-child' : '',
    isRestricted ? 'row-restricted' : '',
    isSelected ? 'row-selected' : '',
    isChecked ? 'row-checked' : '',
    alertKinds?.size ? 'row-alert' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <tr className={rowClass || undefined} role="row">
      <td role="cell" className="select-cell">
        {isStoppable(process) ? (
          <input
            type="checkbox"
            checked={isChecked}
            onChange={() => onToggleCheck(process)}
            aria-label={`Select ${process.name} (PID ${process.pid})`}
          />
        ) : null}
      </td>
      <td role="cell" className="process-cell">
        <div className="process-name" id={`process-${process.pid}-name`}>{process.name}</div>
        <div className="process-meta" id={`process-${process.pid}-meta`}>PID {process.pid}</div>
        <code>{process.command || 'Command unavailable'}</code>
        {isChild ? null : (
          <div className="cwd">
            {process.cwd ?? 'Working directory unavailable'}
            {process.cwd_inferred ? (
              <span className="cwd-inferred" title="The OS hid this process's working directory, so this folder comes from paths in its command line.">
                {' '}· from command line
              </span>
            ) : null}
          </div>
        )}
        <KindBadge process={process} />
        {isRestricted ? <span className="tag-restricted">Limited access</span> : null}
      </td>
      <td role="cell" className="ports-cell" data-label="Ports"><Ports ports={process.ports} conflictPorts={conflictPorts} /></td>
      <td role="cell" className={`num cpu-cell${alertKinds?.has('cpu') ? ' is-over-limit' : ''}`} data-label="CPU">
        <span className="metric-value">{process.cpu_usage.toFixed(1)}%</span>
        <Sparkline
          points={(trend ?? []).map((point) => ({ time: point.time, value: point.cpu }))}
          label="CPU"
          format={(value) => `${value.toFixed(1)}%`}
          windowSeconds={TREND_WINDOW_MINUTES * 60}
          now={trendNow}
          minScale={5}
          overLimit={alertKinds?.has('cpu')}
        />
      </td>
      <td role="cell" className={`num memory-cell${alertKinds?.has('memory') ? ' is-over-limit' : ''}`} data-label="Memory">
        <span className="metric-value">{process.memory_mb.toFixed(1)} MB</span>
        <Sparkline
          points={(trend ?? []).map((point) => ({ time: point.time, value: point.memory }))}
          label="Memory"
          format={(value) => `${value.toFixed(1)} MB`}
          windowSeconds={TREND_WINDOW_MINUTES * 60}
          now={trendNow}
          minScale={1}
          overLimit={alertKinds?.has('memory')}
        />
      </td>
      <td role="cell" className="num uptime-cell" data-label="Uptime">{formatUptime(process.uptime_seconds)}</td>
      <td role="cell" className="status-cell" data-label="Status"><span className={statusClass(process.status)}>{process.status}</span></td>
      <td role="cell" className="action-cell" data-label="Action">
        {process.category === 'docker' ? (
          <span className="muted" title="Stop the container with docker stop">Managed by Docker</span>
        ) : (
          <button
            className="danger"
            type="button"
            // Every row's button says just "Stop"; the description tells a screen reader which process.
            aria-describedby={`process-${process.pid}-name process-${process.pid}-meta`}
            onClick={() => onStop(process)}
          >
            Stop
          </button>
        )}
        {failedStop ? <div className="stop-error" role="alert">{failedStop.message}</div> : null}
      </td>
    </tr>
  );
}

function GroupHeader({
  group,
  expanded,
  hasConflict,
  onToggle,
}: {
  group: RenderGroup;
  expanded: boolean;
  hasConflict: boolean;
  onToggle: () => void;
}) {
  const Chevron = expanded ? ChevronDown : ChevronRight;

  return (
    <tr className="group-row" role="row">
      <td role="cell" colSpan={8}>
        <div className="group-head">
          <button
            type="button"
            className="disclosure"
            aria-expanded={expanded}
            aria-label={`${expanded ? 'Collapse' : 'Expand'} ${group.label} helper processes`}
            onClick={onToggle}
          >
            <Chevron className="chevron" size={18} strokeWidth={1.75} aria-hidden="true" />
            <Folder size={18} strokeWidth={1.75} aria-hidden="true" />
            <span className="group-label">{group.label}</span>
          </button>
          {group.projectPath ? <span className="group-path">{group.projectPath}</span> : null}
          <div className="group-meta">
            {hasConflict ? <span className="conflict-badge">Port conflict</span> : null}
            <span className="group-stat">{group.processes.length} processes</span>
            <span className="group-stat">{group.totalMemoryMb.toFixed(1)} MB</span>
            {group.helperCount > 0 ? (
              <span className="group-stat group-helpers">
                {expanded
                  ? 'Hide helpers'
                  : `+${group.helperCount} helper${group.helperCount === 1 ? '' : 's'}`}
              </span>
            ) : null}
          </div>
        </div>
      </td>
    </tr>
  );
}

function SelectAllCheckbox({
  selectable,
  checkedPids,
  onSetChecked,
}: {
  selectable: ProcessInfo[];
  checkedPids: Set<number>;
  onSetChecked: (processes: ProcessInfo[], checked: boolean) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const checkedCount = selectable.filter((process) => checkedPids.has(process.pid)).length;
  const all = selectable.length > 0 && checkedCount === selectable.length;
  const some = checkedCount > 0 && !all;

  useEffect(() => {
    if (ref.current) {
      ref.current.indeterminate = some;
    }
  }, [some]);

  return (
    <input
      ref={ref}
      type="checkbox"
      checked={all}
      disabled={selectable.length === 0}
      onChange={() => onSetChecked(selectable, !all)}
      aria-label="Select all shown processes"
    />
  );
}

export function ProcessTable({
  groups,
  conflictPorts,
  expandedGroups,
  onToggleGroup,
  isStale,
  selectedPid,
  stopError,
  onStop,
  checkedPids,
  onSetChecked,
  alertKinds,
  trends,
  trendNow,
}: {
  groups: RenderGroup[];
  conflictPorts: Set<number>;
  expandedGroups: Set<string>;
  onToggleGroup: (key: string) => void;
  isStale: boolean;
  selectedPid: number | null;
  stopError: StopError | null;
  onStop: (process: ProcessInfo) => void;
  /** Rows ticked for a bulk stop. */
  checkedPids: Set<number>;
  onSetChecked: (processes: ProcessInfo[], checked: boolean) => void;
  /** Active resource alerts by PID. */
  alertKinds: Map<number, Set<AlertKind>>;
  /** Recent readings per process, keyed by `processKey`. */
  trends: Map<string, TrendPoint[]>;
  trendNow: number;
}) {
  const visibleRows = (group: RenderGroup) =>
    group.processes.length > 1 && !expandedGroups.has(group.key)
      ? group.processes.slice(0, group.primaryCount)
      : group.processes;
  // "Select all" means the rows on screen, not helpers hidden in collapsed groups.
  const selectable = groups.flatMap(visibleRows).filter(isStoppable);
  const rowProps = (process: ProcessInfo, isChild: boolean) => ({
    process,
    isChild,
    isSelected: selectedPid === process.pid,
    isChecked: checkedPids.has(process.pid),
    alertKinds: alertKinds.get(process.pid),
    conflictPorts,
    stopError,
    onStop,
    onToggleCheck: (target: ProcessInfo) => onSetChecked([target], !checkedPids.has(target.pid)),
    trend: trends.get(processKey(process)),
    trendNow,
  });

  return (
    <div className={`table-wrap${isStale ? ' is-stale' : ''}`}>
      {/* Explicit roles: below 760px the CSS makes these elements display:block, which makes some
          browsers and screen readers drop the table semantics. */}
      <table role="table">
        <thead role="rowgroup">
          <tr role="row">
            <th className="col-select" role="columnheader">
              <SelectAllCheckbox selectable={selectable} checkedPids={checkedPids} onSetChecked={onSetChecked} />
            </th>
            <th role="columnheader">Process</th>
            <th className="col-ports" role="columnheader">Ports</th>
            <th className="col-cpu" role="columnheader">CPU</th>
            <th className="col-mem" role="columnheader">Memory</th>
            <th className="col-uptime" role="columnheader">Uptime</th>
            <th className="col-status" role="columnheader">Status</th>
            <th className="col-actions" role="columnheader">
              <span className="visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        {groups.map((group) => {
          const isGrouped = group.processes.length > 1;
          const hasConflict = group.ports.some((port) => conflictPorts.has(port));

          if (!isGrouped) {
            return (
              <tbody key={group.key} role="rowgroup">
                <ProcessRow {...rowProps(group.processes[0], false)} />
              </tbody>
            );
          }

          const expanded = expandedGroups.has(group.key);

          return (
            <tbody key={group.key} className="group" role="rowgroup">
              <GroupHeader
                group={group}
                expanded={expanded}
                hasConflict={hasConflict}
                onToggle={() => onToggleGroup(group.key)}
              />
              {visibleRows(group).map((process, index) => (
                <ProcessRow key={process.pid} {...rowProps(process, index >= group.primaryCount)} />
              ))}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}
