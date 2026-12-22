import { createContext, use, useId } from 'react';
import {
  type CodeEdit,
  type TweenPart,
  withTweenValue,
  withValues,
} from '../../items/codeEdits';
import { addableProps, isColorProp } from '../../items/codeProps';
import {
  knowCodeElements,
  knownCodeElements,
  pickedCodeElement,
  useCodeElements,
} from '../../items/codeShapes';
import type { CodeAttribute, CodeValue } from '../../items/sceneRunner';
import { Input } from '../ui/input';
import { revealInCode } from './CodeEditor';
import { ColorInput, FieldRow, NumberInput, Section, Select } from './fields';

const HEX = /^#[0-9a-f]{3,8}$/i;

const OpenCode = createContext<() => void>(() => undefined);

function CodeLink({ at, children }: { at: number; children: string }) {
  const open = use(OpenCode);
  return (
    <button
      className="w-fit text-left text-muted-foreground text-xs underline-offset-2 hover:text-foreground hover:underline"
      onClick={() => {
        open();
        revealInCode(at);
      }}
      type="button"
    >
      {children}
    </button>
  );
}

function ValueInput({
  id,
  name,
  value,
  onChange,
}: {
  id: string;
  name: string;
  value: CodeValue;
  onChange: (value: CodeValue) => void;
}) {
  if (Array.isArray(value)) {
    return value.map((part, place) => (
      <NumberInput
        id={place === 0 ? id : undefined}
        key={place}
        onChange={next =>
          onChange(value.map((old, at) => (at === place ? next : old)))
        }
        value={part}
      />
    ));
  }
  if (typeof value === 'number') {
    return <NumberInput id={id} onChange={onChange} value={value} />;
  }
  if (isColorProp(name.split('.')[0]) || HEX.test(value)) {
    return <ColorInput id={id} onChange={onChange} value={value} />;
  }
  return (
    <Input
      id={id}
      onChange={event =>
        onChange((event.currentTarget as HTMLInputElement).value)
      }
      size="sm"
      spellCheck={false}
      value={value}
    />
  );
}

function AttributeRow({
  attribute,
  onChange,
}: {
  attribute: CodeAttribute;
  onChange: (value: CodeValue) => void;
}) {
  const id = useId();
  const { name, value } = attribute;
  return (
    <FieldRow htmlFor={id} label={name}>
      {value === null ? (
        <CodeLink at={attribute.start}>Set in code</CodeLink>
      ) : (
        <ValueInput id={id} name={name} onChange={onChange} value={value} />
      )}
    </FieldRow>
  );
}

function TweenRow({
  value,
  seconds,
  line,
  onChange,
}: {
  value: CodeAttribute;
  seconds: CodeAttribute | null;
  line: number;
  onChange: (part: TweenPart, value: CodeValue) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <CodeLink at={value.start}>{`${value.name} on line ${line}`}</CodeLink>
      <div className="flex min-w-0 items-center gap-1.5">
        {value.value === null ? (
          <CodeLink at={value.start}>Set in code</CodeLink>
        ) : (
          <ValueInput
            id={id}
            name={value.name}
            onChange={next => onChange('value', next)}
            value={value.value}
          />
        )}
        {typeof seconds?.value === 'number' && (
          <>
            <span className="text-muted-foreground text-xs">over</span>
            <div className="w-16 shrink-0">
              <NumberInput
                min={0}
                onChange={next => onChange('seconds', next)}
                step={0.1}
                value={seconds.value}
              />
            </div>
            <span className="text-muted-foreground text-xs">s</span>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * The shape picked on the canvas from the item's scene code: its props, the
 * props it could have, and the animations that change it, all written into the
 * code as they are changed.
 */
export function CodeElementSection({
  id,
  source,
  onSource,
  onOpenCode,
}: {
  id: string;
  source: string;
  onSource: (source: string) => void;
  onOpenCode: () => void;
}) {
  const codes = useCodeElements();
  const index = pickedCodeElement(codes, id);
  const elements = knownCodeElements(codes, id, source);
  const element = index === null ? undefined : elements?.[index];
  if (index === null || !elements || !element) return null;
  const write = (edit: CodeEdit) => {
    knowCodeElements(id, edit.source, edit.elements);
    onSource(edit.source);
  };
  const set = (name: string, value: CodeValue) =>
    write(withValues(source, elements, index, { [name]: value }));
  const addable = addableProps(element);
  return (
    <OpenCode value={onOpenCode}>
      <Section collapsible title="Picked shape">
        <CodeLink at={element.at}>
          {`<${element.tag}> on line ${element.line}`}
        </CodeLink>
        {element.attributes.map(attribute => (
          <AttributeRow
            attribute={attribute}
            key={attribute.name}
            onChange={value => set(attribute.name, value)}
          />
        ))}
        {addable.length > 0 && (
          <Select
            onChange={name => {
              const prop = addable.find(([other]) => other === name);
              if (prop) set(...prop);
            }}
            options={[
              { value: '', label: 'Add a prop' },
              ...addable.map(([name]) => ({ value: name, label: name })),
            ]}
            value=""
          />
        )}
      </Section>
      {element.tweens.length > 0 && (
        <Section collapsible title="Picked shape's animations">
          {element.tweens.map((tween, place) => (
            <TweenRow
              key={place}
              line={tween.line}
              onChange={(part, value) =>
                write(
                  withTweenValue(source, elements, index, place, part, value),
                )
              }
              seconds={tween.seconds}
              value={tween.value}
            />
          ))}
        </Section>
      )}
    </OpenCode>
  );
}
