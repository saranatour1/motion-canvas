import type { AgentStep } from '../../project/store';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';
import { ACTIVE, agentColors, endOf, useNow } from './agents';

export function AgentsButton({
  steps = [],
  open,
  onOpen,
}: {
  steps?: AgentStep[];
  open: boolean;
  onOpen: () => void;
}) {
  const now = useNow(steps.length > 0);
  const colors = agentColors(steps);
  const working = [
    ...new Set(
      steps
        .filter(step => endOf(step, now) > now - ACTIVE)
        .map(step => step.agent),
    ),
  ];
  const label =
    working.length === 0
      ? 'Agents'
      : working.length === 1
        ? `${working[0]} is working`
        : `${working.length} agents working`;

  return (
    <Button
      aria-label={label}
      aria-pressed={open}
      data-pressed={open ? '' : undefined}
      onClick={onOpen}
      size="sm"
      title="Agents and activity"
      variant="ghost"
    >
      {working.length > 0 && (
        <span aria-hidden="true" className="flex -space-x-1">
          {working.slice(0, 3).map(agent => (
            <span
              className={cn(
                'size-2.5 animate-pulse rounded-full ring-2 ring-sidebar',
                colors.get(agent)?.dot,
              )}
              key={agent}
            />
          ))}
        </span>
      )}
      Agents
    </Button>
  );
}
