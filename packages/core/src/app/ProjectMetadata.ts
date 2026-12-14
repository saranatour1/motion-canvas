import { ColorMetaField } from '../meta/ColorMetaField.js';
import { EnumMetaField } from '../meta/EnumMetaField.js';
import { ExporterMetaField } from '../meta/ExporterMetaFile.js';
import { MetaField } from '../meta/MetaField.js';
import { NumberMetaField } from '../meta/NumberMetaField.js';
import { ObjectMetaField } from '../meta/ObjectMetaField.js';
import { RangeMetaField } from '../meta/RangeMetaField.js';
import { Vector2MetaField } from '../meta/Vector2MetaField.js';
import { CanvasColorSpace } from '../types/Canvas.js';
import { Color } from '../types/Color.js';
import { Vector2 } from '../types/Vector.js';
import type { Project } from './Project.js';
import { ColorSpaces, FrameRates, Scales } from './presets.js';

function createProjectMetadata(project: Project) {
  const meta = {
    version: new MetaField('version', 1),
    shared: new ObjectMetaField('General', {
      background: new ColorMetaField('background', null),
      range: new RangeMetaField('range', [0, Infinity]),
      size: new Vector2MetaField('resolution', new Vector2(1920, 1080)),
      audioOffset: new NumberMetaField('audio offset', 0)
        .setPrecision(4)
        .setStep(0.1),
    }),
    preview: new ObjectMetaField('Preview', {
      fps: new NumberMetaField('frame rate', 30)
        .setPresets(FrameRates)
        .setRange(1),
      resolutionScale: new EnumMetaField('scale', Scales, 1),
    }),
    rendering: new ObjectMetaField('Rendering', {
      fps: new NumberMetaField('frame rate', 60)
        .setPresets(FrameRates)
        .setRange(1),
      resolutionScale: new EnumMetaField('scale', Scales, 1),
      colorSpace: new EnumMetaField('color space', ColorSpaces),
      exporter: new ExporterMetaField('exporter', project),
    }),
  };

  meta.shared.audioOffset.disable(!project.audio);

  return meta;
}

export class ProjectMetadata extends ObjectMetaField<
  ReturnType<typeof createProjectMetadata>
> {
  public constructor(project: Project) {
    super('project', createProjectMetadata(project));
  }

  public getFullPreviewSettings(): {
    fps: number;
    resolutionScale: number;
    background: Color | null;
    range: [number, number];
    size: Vector2;
    audioOffset: number;
  } {
    return {
      ...this.shared.get(),
      ...this.preview.get(),
    };
  }

  public getFullRenderingSettings(): {
    fps: number;
    resolutionScale: number;
    colorSpace: CanvasColorSpace;
    background: Color | null;
    range: [number, number];
    size: Vector2;
    audioOffset: number;
    exporter: {
      name: string;
      options: unknown;
    };
  } {
    return {
      ...this.shared.get(),
      ...this.rendering.get(),
    };
  }
}
