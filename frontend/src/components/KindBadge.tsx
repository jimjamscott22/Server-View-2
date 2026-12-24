import { Container, Database, Globe, Server, Terminal } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { describeProcess } from '../processKind';
import type { ProcessKind } from '../processKind';
import type { ProcessInfo } from '../types';

const ICONS: Record<ProcessKind, LucideIcon> = {
  frontend: Globe,
  service: Server,
  database: Database,
  docker: Container,
  tool: Terminal,
};

/** Spoken name of each kind, for places that show the icon without a text label. */
const KIND_NAMES: Record<ProcessKind, string> = {
  frontend: 'Frontend dev server',
  service: 'Service',
  database: 'Database',
  docker: 'Docker',
  tool: 'Tool',
};

type Described = Pick<ProcessInfo, 'name' | 'command' | 'category'>;

/**
 * An icon and a text label for what a process is. The icon's shape carries the kind and the
 * label spells it out, so it never relies on color. Database and Docker keep the text the
 * table has always shown for them.
 */
export function KindBadge({ process }: { process: Described }) {
  const { kind, label } = describeProcess(process);
  const Icon = ICONS[kind];
  return (
    <span className={`tag-category kind-badge kind-${kind}`}>
      <Icon size={12} strokeWidth={2} aria-hidden="true" />
      {label}
    </span>
  );
}

/** Just the icon, in a tile, for compact rows. Named for screen readers since it has no text. */
export function KindTile({ process }: { process: Described }) {
  const { kind, label } = describeProcess(process);
  const Icon = ICONS[kind];
  return (
    <span className={`kind-tile kind-${kind}`} role="img" aria-label={`${KIND_NAMES[kind]}: ${label}`} title={label}>
      <Icon size={14} strokeWidth={1.9} aria-hidden="true" />
    </span>
  );
}
