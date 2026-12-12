import type {Project} from '@saranatour1/core';
import type React from 'react';
import {useId} from 'react';
import {
  MIN_VIDEO_SIDE,
  type VideoSize,
  videoSize,
} from '../../hooks/useVideoSize';
import type {EditorSettings} from '../../settings';
import {Button} from '../ui/button';
import {Switch} from '../ui/switch';
import {FontsSettings} from './FontsSettings';
import {FieldRow, NumberInput, Section, Select} from './fields';

/** The editor's and the project's settings. */
export function SettingsPanel({
  settings,
  onChange,
  onVideoSizeChange,
  onReset,
  project,
  agents,
}: {
  /** The way to connect AI agents, from the host. */
  agents?: React.ReactNode;
  settings: EditorSettings;
  onChange: (change: Partial<EditorSettings>) => void;
  onVideoSizeChange?: (size: VideoSize) => void;
  onReset: () => void;
  project: Project;
}) {
  const preview = project.meta.getFullPreviewSettings();
  const rendering = project.meta.getFullRenderingSettings();
  const widthId = useId();
  const heightId = useId();

  return (
    <div className="flex flex-col">
      {agents && <Section title="AI agents">{agents}</Section>}
      <Section title="Appearance">
        <FieldRow label="Theme">
          <Select
            onChange={theme => onChange({theme})}
            options={[
              {value: 'system', label: 'System'},
              {value: 'dark', label: 'Dark'},
              {value: 'light', label: 'Light'},
            ]}
            value={settings.theme}
          />
        </FieldRow>
        <FieldRow label="Canvas backdrop">
          <Select
            onChange={viewportBackground => onChange({viewportBackground})}
            options={[
              {value: 'system', label: 'System'},
              {value: 'dark', label: 'Dark'},
              {value: 'light', label: 'Light'},
              {value: 'checker', label: 'Checkerboard'},
            ]}
            value={settings.viewportBackground}
          />
        </FieldRow>
        <ToggleRow
          checked={settings.showTimeline}
          label="Timeline"
          onChange={showTimeline => onChange({showTimeline})}
        />
      </Section>
      <Section title="Layout">
        <FieldRow label="Closed sidebars">
          <Select
            onChange={collapseTo => onChange({collapseTo})}
            options={[
              {value: 'icon', label: 'Show icons'},
              {value: 'offcanvas', label: 'Hide fully'},
            ]}
            value={settings.collapseTo}
          />
        </FieldRow>
        <ToggleRow
          checked={settings.swapSidebars}
          label="Swap sides"
          onChange={swapSidebars => onChange({swapSidebars})}
        />
        <p className="text-muted-foreground text-xs">
          Ctrl+B opens and closes the left sidebar, and Alt+Ctrl+B the right
          one. Drag the edges to resize them.
        </p>
      </Section>
      <Section title="Fonts">
        <FontsSettings />
      </Section>
      <Section title="Items">
        <FieldRow label="New items go">
          <Select
            onChange={newItemLayer => onChange({newItemLayer})}
            options={[
              {value: 'front', label: 'In front'},
              {value: 'back', label: 'Behind'},
            ]}
            value={settings.newItemLayer}
          />
        </FieldRow>
        <FieldRow label="Snap when dragging">
          <NumberInput
            min={0}
            onChange={snap => onChange({snap})}
            step={1}
            value={settings.snap}
          />
          <span className="text-muted-foreground text-xs">px</span>
        </FieldRow>
        <ToggleRow
          checked={settings.showSelection}
          label="Outline the selection"
          onChange={showSelection => onChange({showSelection})}
        />
      </Section>
      <Section title="Video">
        {onVideoSizeChange && (
          <>
            <FieldRow htmlFor={widthId} label="Width">
              <NumberInput
                id={widthId}
                min={MIN_VIDEO_SIDE}
                onChange={width =>
                  onVideoSizeChange(videoSize(width, preview.size.height))
                }
                step={2}
                value={preview.size.width}
              />
              <span className="text-muted-foreground text-xs">px</span>
            </FieldRow>
            <FieldRow htmlFor={heightId} label="Height">
              <NumberInput
                id={heightId}
                min={MIN_VIDEO_SIDE}
                onChange={height =>
                  onVideoSizeChange(videoSize(preview.size.width, height))
                }
                step={2}
                value={preview.size.height}
              />
              <span className="text-muted-foreground text-xs">px</span>
            </FieldRow>
          </>
        )}
        <ReadOnlyRows
          rows={[
            ...(onVideoSizeChange
              ? []
              : ([
                  ['Size', `${preview.size.width} × ${preview.size.height}`],
                ] as [string, string][])),
            ['Preview fps', String(preview.fps)],
            ['Preview scale', String(preview.resolutionScale)],
          ]}
        />
      </Section>
      <Section title="Rendering">
        <ReadOnlyRows
          rows={[
            ['Rendering fps', String(rendering.fps)],
            ['Rendering scale', String(rendering.resolutionScale)],
            ['Exporter', rendering.exporter.name],
          ]}
        />
      </Section>
      <div className="px-2 py-3">
        <Button onClick={onReset} size="sm" variant="outline">
          Reset layout and settings
        </Button>
      </div>
    </div>
  );
}

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <FieldRow htmlFor={id} label={label}>
      <Switch checked={checked} id={id} onCheckedChange={onChange} />
    </FieldRow>
  );
}

function ReadOnlyRows({rows}: {rows: [string, string][]}) {
  return (
    <dl className="grid grid-cols-[minmax(4.5rem,38%)_1fr] gap-x-2 gap-y-1 text-xs">
      {rows.map(([label, value]) => (
        <div className="contents" key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-mono tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
