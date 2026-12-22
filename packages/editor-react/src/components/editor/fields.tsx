import type React from 'react';
import { useId, useRef, useState } from 'react';
import { COMMON_FONTS } from '../../fonts/fontFamily';
import { useFonts } from '../../fonts/useFonts';
import { usePersistentState } from '../../hooks/usePersistentState';
import type { ItemField, ItemValue } from '../../items/types';
import { cn } from '../../lib/utils';
import { type UploadMedia, useUploadMedia } from '../../project/store';
import { reportError } from '../../report';
import { Input } from '../ui/input';
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
} from '../ui/sidebar';
import { Switch } from '../ui/switch';
import { CodeEditor } from './LazyCodeEditor';
import { ChevronDownIcon, KeyframeIcon, UploadIcon } from './icons';

export const fieldControl =
  'w-full rounded-lg border border-input bg-background not-dark:bg-clip-padding px-[calc(--spacing(2.5)-1px)] text-base shadow-xs/5 outline-none transition-shadow focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/24 sm:text-sm dark:bg-input/32';

/** A label and a control on one row. */
export function FieldRow({
  label,
  htmlFor,
  children,
  className,
  stacked,
}: {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
  className?: string;
  /** Puts the label above the control, which then takes the whole width. */
  stacked?: boolean;
}) {
  return (
    <div
      className={cn(
        stacked
          ? 'grid grid-cols-1 gap-1'
          : 'grid grid-cols-[minmax(4.5rem,38%)_1fr] items-center gap-2',
        className,
      )}
    >
      <label
        className="truncate text-muted-foreground text-xs"
        htmlFor={htmlFor}
      >
        {label}
      </label>
      <div className="flex min-w-0 items-center gap-1.5">{children}</div>
    </div>
  );
}

/**
 * A number input that keeps what is being typed, such as a lone minus sign,
 * and passes on only numbers.
 */
export function NumberInput({
  value,
  onChange,
  min,
  max,
  step,
  id,
  'aria-label': label,
}: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  id?: string;
  'aria-label'?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <Input
      aria-label={label}
      id={id}
      inputMode="decimal"
      max={max}
      min={min}
      onBlur={() => setDraft(null)}
      onChange={event => {
        const input = event.currentTarget as HTMLInputElement;
        setDraft(input.value);
        const number = input.valueAsNumber;
        if (!Number.isFinite(number)) return;
        onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, number)));
      }}
      size="sm"
      step={step}
      type="number"
      value={draft ?? format(value)}
    />
  );
}

function format(value: number) {
  return Number.isFinite(value) ? String(Math.round(value * 1000) / 1000) : '';
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

let paint: CanvasRenderingContext2D | null | undefined;

function swatchOf(value: string) {
  if (HEX_COLOR.test(value)) return value;
  paint ??= document.createElement('canvas').getContext('2d');
  if (!paint) return '#000000';
  paint.fillStyle = '#000000';
  paint.fillStyle = value;
  const style = String(paint.fillStyle);
  if (HEX_COLOR.test(style)) return style;
  const channels = style.match(/[\d.]+/g)?.slice(0, 3);
  return channels?.length === 3
    ? `#${channels.map(channel => Math.round(Number(channel)).toString(16).padStart(2, '0')).join('')}`
    : '#000000';
}

/** A color swatch with the value as text, so any CSS color can be typed. */
export function ColorInput({
  value,
  onChange,
  id,
}: {
  value: string;
  onChange: (value: string) => void;
  id?: string;
}) {
  return (
    <>
      <input
        aria-label="Pick a color"
        className="size-7 shrink-0 cursor-pointer rounded-md border border-input bg-transparent p-0.5 sm:size-6.5"
        onChange={event => onChange(event.currentTarget.value)}
        type="color"
        value={swatchOf(value)}
      />
      <Input
        id={id}
        onChange={event =>
          onChange((event.currentTarget as HTMLInputElement).value)
        }
        size="sm"
        spellCheck={false}
        value={value}
      />
    </>
  );
}

/**
 * A font name with suggestions: the fonts added to the project, common fonts,
 * and the fonts installed on this computer once they have been listed. Any
 * other name can be typed too.
 */
function FontInput({
  value,
  onChange,
  id,
}: {
  value: string;
  onChange: (value: string) => void;
  id?: string;
}) {
  const { fonts, installed } = useFonts();
  const listId = useId();
  const families = fonts.map(font => font.family);
  const suggestions = new Set([...families, ...COMMON_FONTS, ...installed]);

  return (
    <>
      <Input
        id={id}
        list={listId}
        onChange={event =>
          onChange((event.currentTarget as HTMLInputElement).value)
        }
        size="sm"
        spellCheck={false}
        value={value}
      />
      <datalist id={listId}>
        {[...suggestions].map(family => (
          <option key={family} value={family} />
        ))}
      </datalist>
    </>
  );
}

export function Select<T extends string>({
  value,
  onChange,
  options,
  id,
  'aria-label': label,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
  id?: string;
  'aria-label'?: string;
}) {
  return (
    <select
      aria-label={label}
      className={cn(fieldControl, 'h-7.5 cursor-pointer sm:h-6.5')}
      id={id}
      onChange={event => onChange(event.currentTarget.value as T)}
      value={value}
    >
      {options.map(option => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

/**
 * Whether a field moves: `static` when no keyframe sets it, `animated` when
 * keyframes set it but none at this frame, and `keyed` when one at this frame
 * does.
 */
export type KeyState = 'static' | 'animated' | 'keyed';

/**
 * The diamond next to a field. Pressing it keys the field at the current
 * frame, or takes the key out when there is one here.
 */
function KeyButton({
  label,
  state,
  onToggle,
}: {
  label: string;
  state: KeyState;
  onToggle: () => void;
}) {
  return (
    <button
      aria-label={
        state === 'keyed'
          ? `Remove the ${label} keyframe at this frame`
          : `Add a ${label} keyframe at this frame`
      }
      aria-pressed={state === 'keyed'}
      className={cn(
        'flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3',
        state === 'static' ? 'text-muted-foreground/60' : 'text-primary',
      )}
      onClick={onToggle}
      title={
        state === 'static'
          ? `Animate ${label}`
          : state === 'keyed'
            ? `Remove this ${label} keyframe`
            : `Key ${label} at this frame`
      }
      type="button"
    >
      <KeyframeIcon filled={state === 'keyed'} />
    </button>
  );
}

/** Picks a file, uploads it and hands back its URL. */
export function UploadButton({
  accept,
  label,
  upload,
  onUploaded,
}: {
  accept: string;
  label: string;
  upload: UploadMedia;
  onUploaded: (url: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<'idle' | 'uploading' | 'failed'>('idle');

  const send = async (file: File) => {
    setState('uploading');
    try {
      onUploaded(await upload(file));
      setState('idle');
    } catch (error) {
      reportError('upload', error);
      setState('failed');
    }
  };

  return (
    <>
      <input
        accept={accept}
        className="hidden"
        onChange={event => {
          const file = event.currentTarget.files?.[0];
          // Cleared so that picking the same file again uploads it again.
          event.currentTarget.value = '';
          if (file) void send(file);
        }}
        ref={input}
        type="file"
      />
      <button
        aria-busy={state === 'uploading'}
        aria-label={`Upload ${label}`}
        className={cn(
          'flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5',
          state === 'failed'
            ? 'text-destructive-foreground'
            : 'text-muted-foreground',
          state === 'uploading' && 'animate-pulse',
        )}
        onClick={() => {
          if (state !== 'uploading') input.current?.click();
        }}
        title={
          state === 'uploading'
            ? 'Uploading…'
            : state === 'failed'
              ? 'The upload failed. Click to try again.'
              : `Upload a file for the ${label}`
        }
        type="button"
      >
        <UploadIcon />
      </button>
    </>
  );
}

/** The control for one of an item's fields. */
export function FieldControl({
  field,
  value,
  onChange,
  keyframe,
  items = [],
}: {
  field: ItemField;
  value: ItemValue | undefined;
  onChange: (value: ItemValue) => void;
  /** Shows the diamond that keys the field. */
  keyframe?: { state: KeyState; onToggle: () => void };
  /** The items an item field can pick, by id. */
  items?: { value: string; label: string }[];
}) {
  const id = useId();
  const uploadMedia = useUploadMedia();

  let control: React.ReactNode;
  switch (field.type) {
    case 'number':
      control = (
        <NumberInput
          id={id}
          max={field.max}
          min={field.min}
          onChange={onChange}
          step={field.step}
          value={Number(value ?? 0)}
        />
      );
      break;
    case 'color':
      control = (
        <ColorInput id={id} onChange={onChange} value={String(value ?? '')} />
      );
      break;
    case 'font':
      control = (
        <FontInput id={id} onChange={onChange} value={String(value ?? '')} />
      );
      break;
    case 'boolean':
      control = (
        <Switch
          checked={Boolean(value)}
          id={id}
          onCheckedChange={checked => onChange(checked)}
        />
      );
      break;
    case 'select':
      control = (
        <Select
          id={id}
          onChange={onChange}
          options={field.options}
          value={String(value ?? '')}
        />
      );
      break;
    case 'item':
      control = (
        <Select
          id={id}
          onChange={onChange}
          options={[{ value: '', label: 'None' }, ...items]}
          value={String(value ?? '')}
        />
      );
      break;
    case 'text':
      control = field.typescript ? (
        <CodeEditor
          id={id}
          label={field.label}
          onChange={onChange}
          value={String(value ?? '')}
        />
      ) : field.multiline ? (
        <textarea
          className={cn(
            fieldControl,
            'min-h-16 resize-y py-1.5',
            field.code && 'min-h-28 font-mono text-xs',
          )}
          id={id}
          onChange={event => onChange(event.currentTarget.value)}
          spellCheck={field.code ? false : undefined}
          placeholder={field.placeholder}
          value={String(value ?? '')}
        />
      ) : (
        <Input
          id={id}
          onChange={event =>
            onChange((event.currentTarget as HTMLInputElement).value)
          }
          placeholder={field.placeholder}
          size="sm"
          value={String(value ?? '')}
        />
      );
      if (field.upload && uploadMedia) {
        control = (
          <div className="flex min-w-0 items-center gap-1">
            {control}
            <UploadButton
              accept={field.upload}
              label={field.label.toLowerCase()}
              onUploaded={onChange}
              upload={uploadMedia}
            />
          </div>
        );
      }
      break;
  }

  const stacked = field.type === 'text' && !!(field.multiline || field.code);
  return (
    <FieldRow htmlFor={id} label={field.label} stacked={stacked}>
      {control}
      {keyframe && (
        <KeyButton
          label={field.label.toLowerCase()}
          onToggle={keyframe.onToggle}
          state={keyframe.state}
        />
      )}
    </FieldRow>
  );
}

/** A titled group of fields in a sidebar. */
export function Section({
  title,
  children,
  collapsible = false,
  defaultOpen = true,
}: {
  title: string;
  children: React.ReactNode;
  collapsible?: boolean;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = usePersistentState(
    `inspector-section:${title}`,
    defaultOpen,
  );
  const contentId = useId();
  const shown = !collapsible || open;
  return (
    <SidebarGroup className="px-0 py-1.5">
      {collapsible ? (
        <SidebarGroupLabel
          render={
            <button
              aria-controls={contentId}
              aria-expanded={open}
              className="w-full cursor-pointer justify-between hover:text-sidebar-foreground"
              onClick={() => setOpen(!open)}
              type="button"
            />
          }
        >
          {title}
          <ChevronDownIcon
            className={cn('transition-transform', !open && '-rotate-90')}
          />
        </SidebarGroupLabel>
      ) : (
        <SidebarGroupLabel>{title}</SidebarGroupLabel>
      )}
      {shown && (
        <SidebarGroupContent
          className="flex flex-col gap-2 px-2"
          id={contentId}
        >
          {children}
        </SidebarGroupContent>
      )}
    </SidebarGroup>
  );
}

export const SCENE_LAYERS: { value: 'front' | 'back'; label: string }[] = [
  { value: 'front', label: 'Over the scene' },
  { value: 'back', label: 'Under the scene' },
];
