import type React from 'react';
import {useId} from 'react';
import type {EditorSettings} from '../../settings';
import {Button} from '../ui/button';
import {Switch} from '../ui/switch';
import {FontsSettings} from './FontsSettings';
import {FieldRow, NumberInput, SCENE_LAYERS, Section, Select} from './fields';

/** The editor's and the project's settings. */
export function SettingsPanel({
  settings,
  onChange,
  onReset,
  onShowShortcuts,
  agents,
}: {
  onShowShortcuts: () => void;
  /** The way to connect AI agents, from the host. */
  agents?: React.ReactNode;
  settings: EditorSettings;
  onChange: (change: Partial<EditorSettings>) => void;
  onReset: () => void;
}) {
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
        <Button onClick={onShowShortcuts} size="sm" variant="outline">
          Keyboard shortcuts
        </Button>
      </Section>
      <Section title="Fonts">
        <FontsSettings />
      </Section>
      <Section title="Items">
        <FieldRow label="New items go">
          <Select
            onChange={newItemLayer => onChange({newItemLayer})}
            options={SCENE_LAYERS}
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
