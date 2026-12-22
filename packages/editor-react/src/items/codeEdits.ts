import type {
  CodeAttribute,
  CodeElement,
  CodeTween,
  CodeValue,
} from './sceneRunner';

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

function numberText(value: number | number[]) {
  return Array.isArray(value)
    ? `[${value.map(round).join(', ')}]`
    : String(round(value));
}

export function attributeText(name: string, value: CodeValue) {
  if (typeof value === 'string') {
    return /["\\\n]/.test(value)
      ? `${name}={${JSON.stringify(value)}}`
      : `${name}="${value}"`;
  }
  return `${name}={${numberText(value)}}`;
}

function argumentText(value: CodeValue, quote: string) {
  if (typeof value !== 'string') return numberText(value);
  return quote === "'" && !/['\\\n]/.test(value)
    ? `'${value}'`
    : JSON.stringify(value);
}

function shifted(position: number, changes: Change[]) {
  let result = position;
  for (const { start, end, text } of changes) {
    const after = end > start ? position >= end : position > start;
    if (after) result += text.length - (end - start);
  }
  return result;
}

function shiftedRange<T extends { start: number; end: number }>(
  range: T,
  changes: Change[],
): T {
  return {
    ...range,
    start: shifted(range.start, changes),
    end: shifted(range.end, changes),
  };
}

function shiftedTween(tween: CodeTween, changes: Change[]): CodeTween {
  return {
    ...tween,
    value: shiftedRange(tween.value, changes),
    seconds: tween.seconds && shiftedRange(tween.seconds, changes),
  };
}

function applied(source: string, changes: Change[]) {
  let next = source;
  for (const { start, end, text } of [...changes].sort(
    (a, b) => b.start - a.start,
  )) {
    next = next.slice(0, start) + text + next.slice(end);
  }
  return next;
}

function shiftedElements(elements: CodeElement[], changes: Change[]) {
  return elements.map(element => ({
    ...element,
    start: shifted(element.start, changes),
    at: shifted(element.at, changes),
    attributes: element.attributes.map(attribute =>
      shiftedRange(attribute, changes),
    ),
    tweens: element.tweens.map(tween => shiftedTween(tween, changes)),
  }));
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
    source: applied(source, changes),
    elements: shiftedElements(elements, changes).map((other, position) =>
      position === index
        ? {
            ...other,
            at: at - 1,
            attributes: [
              ...other.attributes.map(attribute =>
                attribute.name in values
                  ? { ...attribute, value: values[attribute.name] }
                  : attribute,
              ),
              ...fresh,
            ],
          }
        : other,
    ),
  };
}

export type TweenPart = 'value' | 'seconds';

export function withTweenValue(
  source: string,
  elements: CodeElement[],
  index: number,
  tween: number,
  part: TweenPart,
  value: CodeValue,
): CodeEdit {
  const argument = elements[index]?.tweens[tween]?.[part];
  if (!argument) return { source, elements };
  const changes = [
    {
      start: argument.start,
      end: argument.end,
      text: argumentText(value, source[argument.start]),
    },
  ];
  return {
    source: applied(source, changes),
    elements: shiftedElements(elements, changes).map((other, position) =>
      position === index
        ? {
            ...other,
            tweens: other.tweens.map((written, place) => {
              const changed = place === tween && written[part];
              return changed
                ? { ...written, [part]: { ...changed, value } }
                : written;
            }),
          }
        : other,
    ),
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
  const size = attributeOf(element, 'size');
  if (size) {
    return (
      typeof size.value === 'number' ||
      (Array.isArray(size.value) && size.value.length === 2)
    );
  }
  return (
    numberOf(element, 'width') !== null && numberOf(element, 'height') !== null
  );
}

export function sizedValues(
  element: CodeElement,
  width: number,
  height: number,
): CodeValues {
  const size = attributeOf(element, 'size');
  if (!size) return { width, height };
  return typeof size.value === 'number' && width === height
    ? { size: width }
    : { size: [width, height] };
}
