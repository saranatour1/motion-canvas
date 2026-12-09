import type {Project} from '@saranatour1/core';
import type React from 'react';
import {useId} from 'react';
import type {EditorItem, ItemType} from '../../items/types';
import type {ItemsStore} from '../../items/useItems';
import type {EditorSettings} from '../../settings';
import {Button} from '../ui/button';
import {Input} from '../ui/input';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  type SidebarCollapsible,
  type SidebarSide,
  useSidebar,
  useSidebarState,
} from '../ui/sidebar';
import {Switch} from '../ui/switch';
import {Tabs, TabsList, TabsPanel, TabsTab} from '../ui/tabs';
import {FieldControl, FieldRow, NumberInput, Select} from './fields';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CopyIcon,
  InspectIcon,
  SettingsIcon,
  TrashIcon,
} from './icons';

export type InspectorTab = 'inspect' | 'settings';

/**
 * The selected item's properties, and the editor's and project's settings.
 */
export function InspectorSidebar({
  side,
  collapsible,
  tab,
  onTabChange,
  project,
  item,
  itemType,
  store,
  onSelect,
  settings,
  onSettingsChange,
  onReset,
}: {
  side: SidebarSide;
  collapsible: SidebarCollapsible;
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  project: Project;
  item: EditorItem | null;
  itemType: ItemType | null;
  store: ItemsStore;
  onSelect: (id: string | null) => void;
  settings: EditorSettings;
  onSettingsChange: (change: Partial<EditorSettings>) => void;
  onReset: () => void;
}) {
  return (
    <Sidebar collapsible={collapsible} side={side}>
      <CollapsedRail onTabChange={onTabChange} side={side} tab={tab} />
      <ExpandedOnly>
        <Tabs
          className="min-h-0 flex-1 p-2"
          onValueChange={value => onTabChange(value as InspectorTab)}
          value={tab}
        >
          <TabsList className="w-full" size="sm">
            <TabsTab value="inspect">Inspect</TabsTab>
            <TabsTab value="settings">Settings</TabsTab>
          </TabsList>
          <TabsPanel className="min-h-0 overflow-auto" value="inspect">
            {item && itemType ? (
              <Inspector
                item={item}
                itemType={itemType}
                onSelect={onSelect}
                store={store}
              />
            ) : (
              <p className="px-2 py-1 text-muted-foreground text-xs">
                Select an item in the layers list or on the canvas to edit it.
              </p>
            )}
          </TabsPanel>
          <TabsPanel className="min-h-0 overflow-auto" value="settings">
            <SettingsPanel
              onChange={onSettingsChange}
              onReset={onReset}
              project={project}
              settings={settings}
            />
          </TabsPanel>
        </Tabs>
      </ExpandedOnly>
    </Sidebar>
  );
}

function ExpandedOnly({children}: {children: React.ReactNode}) {
  const {collapsed} = useSidebarState();
  return collapsed ? null : children;
}

/** Icon buttons that open the sidebar on a tab, while it is collapsed. */
function CollapsedRail({
  side,
  tab,
  onTabChange,
}: {
  side: SidebarSide;
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
}) {
  const {collapsed} = useSidebarState();
  const {setOpen} = useSidebar();
  if (!collapsed) return null;

  const open = (next: InspectorTab) => {
    onTabChange(next);
    setOpen(side, true);
  };

  return (
    <SidebarContent className="py-2">
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton
            isActive={tab === 'inspect'}
            onClick={() => open('inspect')}
            tooltip="Inspect"
          >
            <InspectIcon />
          </SidebarMenuButton>
        </SidebarMenuItem>
        <SidebarMenuItem>
          <SidebarMenuButton
            isActive={tab === 'settings'}
            onClick={() => open('settings')}
            tooltip="Settings"
          >
            <SettingsIcon />
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarContent>
  );
}

function Inspector({
  item,
  itemType,
  store,
  onSelect,
}: {
  item: EditorItem;
  itemType: ItemType;
  store: ItemsStore;
  onSelect: (id: string | null) => void;
}) {
  const nameId = useId();
  const values = {...itemType.defaults, ...item.values};
  const groups = new Map<string, typeof itemType.fields>();
  for (const field of itemType.fields) {
    const group = field.group ?? 'Properties';
    groups.set(group, [...(groups.get(group) ?? []), field]);
  }

  return (
    <div className="flex flex-col">
      <Section title={itemType.label}>
        <FieldRow htmlFor={nameId} label="Name">
          <Input
            id={nameId}
            onChange={event =>
              store.update(item.id, {
                name: (event.currentTarget as HTMLInputElement).value,
              })
            }
            size="sm"
            value={item.name}
          />
        </FieldRow>
        <FieldRow label="Layer">
          <Select
            onChange={layer => store.update(item.id, {layer})}
            options={[
              {value: 'front', label: 'In front of the scene'},
              {value: 'back', label: 'Behind the scene'},
            ]}
            value={item.layer}
          />
        </FieldRow>
        <FieldRow label="Visible">
          <Switch
            checked={!item.hidden}
            onCheckedChange={visible =>
              store.update(item.id, {hidden: !visible})
            }
          />
        </FieldRow>
      </Section>
      {[...groups].map(([group, fields]) => (
        <Section key={group} title={group}>
          {fields.map(field => (
            <FieldControl
              field={field}
              key={field.key}
              onChange={value => store.setValues(item.id, {[field.key]: value})}
              value={values[field.key]}
            />
          ))}
        </Section>
      ))}
      <div className="flex flex-wrap gap-1 px-2 py-3">
        <Button
          onClick={() => store.move(item.id, 1)}
          size="sm"
          title="Bring forward"
          variant="outline"
        >
          <ArrowUpIcon />
          Forward
        </Button>
        <Button
          onClick={() => store.move(item.id, -1)}
          size="sm"
          title="Send backward"
          variant="outline"
        >
          <ArrowDownIcon />
          Backward
        </Button>
        <Button
          onClick={() => onSelect(store.duplicate(item.id))}
          size="sm"
          variant="outline"
        >
          <CopyIcon />
          Duplicate
        </Button>
        <Button
          onClick={() => {
            store.remove(item.id);
            onSelect(null);
          }}
          size="sm"
          variant="destructive-outline"
        >
          <TrashIcon />
          Delete
        </Button>
      </div>
    </div>
  );
}

function SettingsPanel({
  settings,
  onChange,
  onReset,
  project,
}: {
  settings: EditorSettings;
  onChange: (change: Partial<EditorSettings>) => void;
  onReset: () => void;
  project: Project;
}) {
  const preview = project.meta.getFullPreviewSettings();
  const rendering = project.meta.getFullRenderingSettings();

  return (
    <div className="flex flex-col">
      <Section title="Appearance">
        <FieldRow label="Theme">
          <Select
            onChange={theme => onChange({theme})}
            options={[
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
        <ReadOnlyRows
          rows={[
            ['Size', `${preview.size.width} × ${preview.size.height}`],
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

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <SidebarGroup className="px-0 py-1.5">
      <SidebarGroupLabel>{title}</SidebarGroupLabel>
      <SidebarGroupContent className="flex flex-col gap-2 px-2">
        {children}
      </SidebarGroupContent>
    </SidebarGroup>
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
