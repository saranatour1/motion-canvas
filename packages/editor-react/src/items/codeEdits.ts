import type { CodeAttribute, CodeElement, CodeValue } from './sceneRunner';

export type CodeValues = Record<string, CodeValue>;

export interface CodeEdit {
  source: string;
  elements: CodeElement[];
}

interface Change {
  start: number;
  end: number;
  text: string;
}

const round = (value: number) => Math.round(value * 100) / 100;

export function attributeText(name: string, value: CodeValue) {
  if (typeof value === 'string') {
    return /["\\\n]/.test(value)
      ? `${name}={${JSON.stringify(value)}}`
      : `${name}="${value}"`;
  }
  const written = Array.isArray(value)
    ? `[${value.map(round).join(', ')}]`
    : String(round(value));
  return `${name}={${written}}`;
}

function shifted(position: number, changes: Change[]) {
  let result = position;
  for (const { start, end, text } of changes) {
    const after = end > start ? position >= end : position > start;
    if (after) result += text.length - (end - start);
  }
  return result;
}

export function attributeOf(element: CodeElement, name: string) {
  return element.attributes.find(attribute => attribute.name === name);
}

export function withValues(
  source: string,
  elements: CodeElement[],
  index: number,
  values: CodeValues,
): CodeEdit {
  const element = elements[index];
  if (!element) return { source, elements };
  const changes: Change[] = [];
  const added: [string, CodeValue][] = [];
  for (const [name, value] of Object.entries(values)) {
    const existing = attributeOf(element, name);
    if (existing) {
      changes.push({
        start: existing.start,
        end: existing.end,
        text: attributeText(name, value),
      });
    } else {
      added.push([name, value]);
    }
  }
  const inserted = added.map(([name, value]) => attributeText(name, value));
  if (inserted.length > 0) {
    changes.push({
      start: element.at,
      end: element.at,
      text: ` ${inserted.join(' ')}`,
    });
  }
  let next = source;
  for (const { start, end, text } of [...changes].sort(
    (a, b) => b.start - a.start,
  )) {
    next = next.slice(0, start) + text + next.slice(end);
  }
  let at =
    shifted(
      element.at,
      changes.filter(({ start, end }) => end > start),
    ) + 1;
  const fresh: CodeAttribute[] = added.map(([name, value], place) => {
    const start = at;
    at += inserted[place].length + 1;
    return { name, start, end: start + inserted[place].length, value };
  });
  return {
    source: next,
    elements: elements.map((other, position) => ({
      ...other,
      at: position === index ? at - 1 : shifted(other.at, changes),
      attributes: [
        ...other.attributes.map(attribute => ({
          ...attribute,
          start: shifted(attribute.start, changes),
          end: shifted(attribute.end, changes),
          value:
            position === index && attribute.name in values
              ? values[attribute.name]
              : attribute.value,
        })),
        ...(position === index ? fresh : []),
      ],
    })),
  };
}

function numberOf(element: CodeElement, name: string) {
  const attribute = attributeOf(element, name);
  if (!attribute) return 0;
  return typeof attribute.value === 'number' ? attribute.value : null;
}

export function movedValues(
  element: CodeElement,
  dx: number,
  dy: number,
): CodeValues | null {
  const position = attributeOf(element, 'position');
  if (position) {
    const value = position.value;
    if (typeof value === 'number') {
      return { position: [value + dx, value + dy] };
    }
    return Array.isArray(value) && value.length === 2
      ? { position: [value[0] + dx, value[1] + dy] }
      : null;
  }
  const x = numberOf(element, 'x');
  const y = numberOf(element, 'y');
  if (x === null || y === null) return null;
  const values: CodeValues = {};
  if (attributeOf(element, 'x') || round(dx) !== 0) values.x = x + dx;
  if (attributeOf(element, 'y') || round(dy) !== 0) values.y = y + dy;
  return values;
}

export function canResize(element: CodeElement) {
  return (
    !attributeOf(element, 'size') &&
    numberOf(element, 'width') !== null &&
    numberOf(element, 'height') !== null
  );
}
