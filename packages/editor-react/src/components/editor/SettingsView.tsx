import type React from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import type { EditorSettings } from '../../settings';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '../ui/segmented-control';
import { Switch } from '../ui/switch';
import { FontsSettings } from './FontsSettings';
import { NumberInput, SCENE_LAYERS, Select } from './fields';
import { SHORTCUT_GROUPS, ShortcutsList } from './Shortcuts';

export const SETTINGS_SECTIONS = [
  { id: 'General', words: ['New items go', 'Reset layout and settings'] },
  {
    id: 'Appearance',
    words: ['Theme', 'Light', 'Dark', 'Closed sidebars', 'Library side'],
  },
  {
    id: 'Canvas',
    words: ['Backdrop', 'Outline the selection', 'Snap when dragging'],
  },
  { id: 'Timeline', words: ['Show the timeline'] },
  { id: 'Shortcuts', words: ['Keyboard', 'Keys'] },
  { id: 'Fonts', words: ['Upload a font', 'Web font', 'Installed fonts'] },
  {
    id: 'AI agents',
    words: ['Connect', 'MCP', 'Claude', 'Cursor', 'VS Code', 'API keys'],
  },
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]['id'];

const opensSettings = (event: React.KeyboardEvent) =>
  event.key === '?' || (event.key === ',' && (event.metaKey || event.ctrlKey));

const matches = (text: string, query: string) =>
  text.toLowerCase().includes(query);

const shortcutsMatching = (query: string) =>
  SHORTCUT_GROUPS.map(
    ([title, rows]) =>
      [
        title,
        rows.filter(
          ([keys, action]) =>
            matches(title, query) ||
            matches(action, query) ||
            matches(keys, query),
        ),
      ] as (typeof SHORTCUT_GROUPS)[number],
  ).filter(([, rows]) => rows.length > 0);

/**
 * The editor's settings, in place of the canvas and the timeline: sections on
 * the left, with a search, and the chosen section's settings on the right.
 */
export function SettingsView({
  section,
  onSectionChange,
  onClose,
  settings,
  onChange,
  onReset,
  agents,
}: {
  section: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
  onClose: () => void;
  settings: EditorSettings;
  onChange: (change: Partial<EditorSettings>) => void;
  onReset: () => void;
  /** The way to connect AI agents, from the host. */
  agents?: React.ReactNode;
}) {
  const [query, setQuery] = useState('');
  const search = query.trim().toLowerCase();
  const shortcuts = shortcutsMatching(search);
  const shown = SETTINGS_SECTIONS.filter(
    ({ id, words }) =>
      (id !== 'AI agents' || agents) &&
      (!search ||
        matches(id, search) ||
        words.some(word => matches(word, search)) ||
        (id === 'Shortcuts' && shortcuts.length > 0)),
  );
  const current = shown.find(({ id }) => id === section)?.id ?? shown[0]?.id;

  const root = useRef<HTMLDivElement>(null);
  useEffect(() => root.current?.focus(), []);

  return (
    <div
      className="absolute inset-0 z-30 flex bg-background outline-none"
      onKeyDown={event => {
        if (event.key === 'Escape') onClose();
        else if (!opensSettings(event)) event.stopPropagation();
      }}
      ref={root}
      tabIndex={-1}
    >
      <nav
        aria-label="Settings sections"
        className="flex w-56 shrink-0 flex-col gap-0.5 border-r bg-sidebar p-3"
      >
        <Input
          aria-label="Search settings"
          className="mb-2"
          onChange={event => setQuery(event.currentTarget.value)}
          placeholder="Search settings"
          size="sm"
          type="search"
          value={query}
        />
        {shown.map(({ id }) => (
          <button
            aria-current={id === current ? 'page' : undefined}
            className={cn(
              'flex h-8 cursor-pointer items-center justify-between rounded-md px-2.5 text-left text-muted-foreground text-sm outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
              id === current && 'bg-accent font-medium text-foreground',
            )}
            key={id}
            onClick={() => onSectionChange(id)}
            type="button"
          >
            {id}
            {id === 'Shortcuts' && (
              <kbd className="font-mono text-muted-foreground text-xs">?</kbd>
            )}
          </button>
        ))}
        {shown.length === 0 && (
          <p className="px-2.5 py-1.5 text-muted-foreground text-sm">
            No settings match.
          </p>
        )}
      </nav>
      <main className="scroll-fade min-w-0 flex-1 overflow-auto px-12 py-8">
        <div className="mx-auto flex max-w-3xl flex-col gap-6">
          <div className="flex items-center justify-between gap-4">
            <h1 className="font-semibold text-xl">{current ?? 'Settings'}</h1>
            <Button onClick={onClose} size="sm">
              Back to editor
            </Button>
          </div>
          {current === 'General' && (
            <Rows>
              <Row label="New items go">
                <Select
                  onChange={newItemLayer => onChange({ newItemLayer })}
                  options={SCENE_LAYERS}
                  value={settings.newItemLayer}
                />
              </Row>
              <Row label="Reset layout and settings">
                <Button onClick={onReset} size="sm" variant="outline">
                  Reset
                </Button>
              </Row>
            </Rows>
          )}
          {current === 'Appearance' && (
            <>
              <ThemeCards
                onChange={theme => onChange({ theme })}
                value={settings.theme}
              />
              <Rows>
                <Choice
                  label="Closed sidebars"
                  onChange={collapseTo => onChange({ collapseTo })}
                  options={[
                    { value: 'icon', label: 'Show icons' },
                    { value: 'offcanvas', label: 'Hide fully' },
                  ]}
                  value={settings.collapseTo}
                />
                <Choice
                  label="Library side"
                  onChange={side =>
                    onChange({ swapSidebars: side === 'right' })
                  }
                  options={[
                    { value: 'left', label: 'Left' },
                    { value: 'right', label: 'Right' },
                  ]}
                  value={settings.swapSidebars ? 'right' : 'left'}
                />
              </Rows>
            </>
          )}
          {current === 'Canvas' && (
            <Rows>
              <Choice
                label="Backdrop"
                onChange={viewportBackground =>
                  onChange({ viewportBackground })
                }
                options={[
                  { value: 'system', label: 'Follow theme' },
                  { value: 'dark', label: 'Dark' },
                  { value: 'light', label: 'Light' },
                  { value: 'checker', label: 'Checkerboard' },
                ]}
                value={settings.viewportBackground}
              />
              <Toggle
                checked={settings.showSelection}
                label="Outline the selection"
                onChange={showSelection => onChange({ showSelection })}
              />
              <Row label="Snap when dragging">
                <span className="w-20">
                  <NumberInput
                    min={0}
                    onChange={snap => onChange({ snap })}
                    step={1}
                    value={settings.snap}
                  />
                </span>
                <span className="text-muted-foreground text-xs">px</span>
              </Row>
            </Rows>
          )}
          {current === 'Timeline' && (
            <Rows>
              <Toggle
                checked={settings.showTimeline}
                label="Show the timeline"
                onChange={showTimeline => onChange({ showTimeline })}
              />
            </Rows>
          )}
          {current === 'Shortcuts' && (
            <ShortcutsList
              groups={
                search && !matches('Shortcuts', search)
                  ? shortcuts
                  : SHORTCUT_GROUPS
              }
            />
          )}
          {current === 'Fonts' && <FontsSettings />}
          {current === 'AI agents' && agents}
        </div>
      </main>
    </div>
  );
}

function Rows({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col">{children}</div>;
}

function Row({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-6 border-b py-2 last:border-b-0">
      <label className="text-sm" htmlFor={htmlFor}>
        {label}
      </label>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

function Toggle({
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
    <Row htmlFor={id} label={label}>
      <Switch checked={checked} id={id} onCheckedChange={onChange} />
    </Row>
  );
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <Row label={label}>
      <SegmentedControl aria-label={label} role="radiogroup" size="sm">
        {options.map(option => (
          <SegmentedControlItem
            aria-checked={option.value === value}
            data-pressed={option.value === value ? '' : undefined}
            key={option.value}
            onClick={() => onChange(option.value)}
            role="radio"
          >
            {option.label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </Row>
  );
}

interface Look {
  bg: string;
  side: string;
  stage: string;
  line: string;
  clip: string;
}

const LOOKS: Record<'light' | 'dark', Look> = {
  light: {
    bg: '#ffffff',
    side: '#fafafa',
    stage: '#f0f0f1',
    line: 'rgba(0,0,0,0.08)',
    clip: '#e5e5e5',
  },
  dark: {
    bg: '#111112',
    side: '#161617',
    stage: '#0a0a0b',
    line: 'rgba(255,255,255,0.08)',
    clip: '#2a2a2d',
  },
};

const THEMES: { value: EditorSettings['theme']; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

function ThemeCards({
  value,
  onChange,
}: {
  value: EditorSettings['theme'];
  onChange: (theme: EditorSettings['theme']) => void;
}) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-medium text-sm">Theme</h2>
      <div
        aria-label="Theme"
        className="grid grid-cols-3 gap-3"
        role="radiogroup"
      >
        {THEMES.map(theme => {
          const on = theme.value === value;
          return (
            <button
              aria-checked={on}
              className="group flex cursor-pointer flex-col gap-2 text-left outline-none"
              key={theme.value}
              onClick={() => onChange(theme.value)}
              role="radio"
              type="button"
            >
              <span
                className={cn(
                  'relative aspect-[16/10] overflow-hidden rounded-lg ring-1 ring-border transition-shadow group-focus-visible:ring-2 group-focus-visible:ring-ring',
                  on && 'ring-2 ring-primary',
                )}
              >
                <Preview
                  look={LOOKS[theme.value === 'dark' ? 'dark' : 'light']}
                />
                {theme.value === 'system' && (
                  <Preview
                    className="[clip-path:inset(0_0_0_50%)]"
                    look={LOOKS.dark}
                  />
                )}
              </span>
              <span className="flex items-center gap-2 text-sm">
                <span
                  className={cn(
                    'size-3.5 rounded-full border',
                    on && 'border-4 border-primary',
                  )}
                />
                {theme.label}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function Preview({ look, className }: { look: Look; className?: string }) {
  const edge = { background: look.side, borderColor: look.line };
  const clip = { background: look.clip };
  return (
    <span
      className={cn('absolute inset-0 flex', className)}
      style={{ background: look.bg }}
    >
      <span className="w-[22%] border-r" style={edge} />
      <span className="flex flex-1 flex-col">
        <span className="h-[18%] border-b" style={edge} />
        <span
          className="flex flex-1 items-center justify-center"
          style={{ background: look.stage }}
        >
          <span className="h-[52%] w-[58%] rounded-sm bg-linear-135 from-slate-800 to-slate-950" />
        </span>
        <span
          className="flex h-[28%] flex-col gap-1 border-t px-2 py-1.5"
          style={{ borderColor: look.line }}
        >
          <span className="h-1.5 w-3/5 rounded-full" style={clip} />
          <span className="h-1.5 w-4/5 rounded-full" style={clip} />
        </span>
      </span>
      <span className="w-[22%] border-l" style={edge} />
    </span>
  );
}
