/* eslint-disable @typescript-eslint/no-unused-vars */
/// <reference types="vite/client" />

// Core is an ES module package, where TypeScript rejects `export =`, so these
// modules use `export default`.

declare module '*?img' {
  const value: Promise<HTMLImageElement>;
  export default value;
}

declare module '*?anim' {
  const value: Promise<HTMLImageElement[]>;
  export default value;
}

declare module '*.csv' {
  const value: unknown;
  export default value;
}

declare module '*.glsl' {
  const value: string;
  export default value;
}

declare module '*?scene' {
  const value: import('./lib/scenes/Scene.js').FullSceneDescription;
  export default value;
}

declare type Callback = (...args: any[]) => void;
