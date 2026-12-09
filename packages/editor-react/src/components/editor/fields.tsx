import type React from 'react';
import {useEffect, useId, useRef, useState} from 'react';
import type {ItemField, ItemValue} from '../../items/types';
import {cn} from '../../lib/utils';
import {Input} from '../ui/input';
import {Switch} from '../ui/switch';

const fieldControl =
  'w-full rounded-lg border border-input bg-background not-dark:bg-clip-padding px-[calc(--spacing(2.5)-1px)] text-base shadow-xs/5 outline-none transition-shadow focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/24 sm:text-sm dark:bg-input/32';

/** A label and a control on one row. */
export function FieldRow({
  label,
  htmlFor,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'grid grid-cols-[minmax(4.5rem,38%)_1fr] items-center gap-2',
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
}: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  id?: string;
}) {
  const [text, setText] = useState(format(value));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(format(value));
  }, [value]);

  return (
    <Input
      id={id}
      inputMode="decimal"
      max={max}
      min={min}
      onBlur={() => {
        focused.current = false;
        setText(format(value));
      }}
      onChange={event => {
        const input = event.currentTarget as HTMLInputElement;
        setText(input.value);
        const number = input.valueAsNumber;
        if (!Number.isFinite(number)) return;
        onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, number)));
      }}
      onFocus={() => {
        focused.current = true;
      }}
      size="sm"
      step={step}
      type="number"
      value={text}
    />
  );
}

function format(value: number) {
  return Number.isFinite(value) ? String(Math.round(value * 1000) / 1000) : '';
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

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
        value={HEX_COLOR.test(value) ? value : '#000000'}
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

export function Select<T extends string>({
  value,
  onChange,
  options,
  id,
}: {
  value: T;
  onChange: (value: T) => void;
  options: {value: T; label: string}[];
  id?: string;
}) {
  return (
    <select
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

/** The control for one of an item's fields. */
export function FieldControl({
  field,
  value,
  onChange,
}: {
  field: ItemField;
  value: ItemValue | undefined;
  onChange: (value: ItemValue) => void;
}) {
  const id = useId();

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
    case 'text':
      control = field.multiline ? (
        <textarea
          className={cn(fieldControl, 'min-h-16 resize-y py-1.5')}
          id={id}
          onChange={event => onChange(event.currentTarget.value)}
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
      break;
  }

  return (
    <FieldRow htmlFor={id} label={field.label}>
      {control}
    </FieldRow>
  );
}
