import type {Project} from '@saranatour1/core';
import {Tabs, TabsList, TabsPanel, TabsTab} from '../ui/tabs';

/**
 * The left panel: the project's scenes and its video and rendering settings.
 * Settings are read-only until editing them is ported.
 */
export function Sidebar({project}: {project: Project}) {
  const preview = project.meta.getFullPreviewSettings();
  const rendering = project.meta.getFullRenderingSettings();

  return (
    <Tabs className="h-full p-2" defaultValue="project">
      <TabsList className="w-full" size="sm">
        <TabsTab value="project">Project</TabsTab>
        <TabsTab value="video">Video</TabsTab>
        <TabsTab value="rendering">Rendering</TabsTab>
      </TabsList>
      <TabsPanel className="overflow-auto px-1 text-sm" value="project">
        <h2 className="mb-2 font-medium">{project.name}</h2>
        <ul className="space-y-1 text-muted-foreground">
          {project.scenes.map(scene => (
            <li key={scene.name}>{scene.name}</li>
          ))}
        </ul>
      </TabsPanel>
      <TabsPanel className="overflow-auto px-1 text-sm" value="video">
        <Settings
          rows={[
            ['Size', `${preview.size.width} × ${preview.size.height}`],
            ['Preview fps', String(preview.fps)],
            ['Preview scale', String(preview.resolutionScale)],
          ]}
        />
      </TabsPanel>
      <TabsPanel className="overflow-auto px-1 text-sm" value="rendering">
        <Settings
          rows={[
            ['Rendering fps', String(rendering.fps)],
            ['Rendering scale', String(rendering.resolutionScale)],
            ['Exporter', rendering.exporter.name],
          ]}
        />
      </TabsPanel>
    </Tabs>
  );
}

function Settings({rows}: {rows: [string, string][]}) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
      {rows.map(([label, value]) => (
        <div className="contents" key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-mono tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
