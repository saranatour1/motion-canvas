import type {Project} from '@saranatour1/core';
import {Group, Panel, Separator} from 'react-resizable-panels';
import {usePlayer} from '../../hooks/usePlayer';
import {PlaybackBar} from './PlaybackBar';
import {Sidebar} from './Sidebar';
import {Timeline} from './Timeline';
import {Viewport} from './Viewport';

const separator =
  'bg-border transition-colors hover:bg-ring data-[separator=active]:bg-ring';

/**
 * The editor layout: a resizable sidebar, the viewport, and the playback bar
 * and timeline under it.
 */
export function Editor({project}: {project: Project}) {
  const handle = usePlayer(project);

  return (
    <div className="h-dvh w-full bg-background text-foreground">
      <Group orientation="horizontal">
        <Panel defaultSize="22" minSize={200}>
          <Sidebar project={project} />
        </Panel>
        <Separator className={`w-px ${separator}`} />
        <Panel>
          <Group orientation="vertical">
            <Panel defaultSize="70" minSize={160}>
              {handle && <Viewport stage={handle.stage} />}
            </Panel>
            <Separator className={`h-px ${separator}`} />
            <Panel minSize={120}>
              {handle && (
                <div className="flex h-full flex-col">
                  <PlaybackBar player={handle.player} />
                  <Timeline player={handle.player} />
                </div>
              )}
            </Panel>
          </Group>
        </Panel>
      </Group>
    </div>
  );
}
