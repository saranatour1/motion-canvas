import { DependencyContext } from '@saranatour1/core';
import { describe, expect, it } from 'vite-plus/test';
import { Html } from './Html.js';
import { mockScene2D } from './__tests__/mockScene2D.js';

const stages = () =>
  document.querySelectorAll('canvas[content="drawable"]').length;

const html = () =>
  (
    <Html width={200} height={100} html={'<p>Hello</p>'} css={'p{margin:0}'} />
  ) as Html;

describe('Html', () => {
  mockScene2D();

  it('paints once, then waits for nothing', async () => {
    const node = html();
    await node.toPromise();
    node.time(1);
    (node as any).collectAsyncResources();
    expect(DependencyContext.hasPromises()).toBe(false);
    node.dispose();
  });

  it('paints again when the HTML changes', async () => {
    const node = html();
    await node.toPromise();
    node.html('<p>Changed</p>');
    (node as any).collectAsyncResources();
    expect(DependencyContext.hasPromises()).toBe(true);
    await node.toPromise();
    node.dispose();
  });

  it('frees its canvas while it is hidden', async () => {
    const node = html();
    await node.toPromise();
    const before = stages();
    const context = document.createElement('canvas').getContext('2d')!;
    node.opacity(0);
    node.render(context);
    expect(stages()).toBeLessThanOrEqual(Math.max(0, before - 1));
    node.opacity(1);
    await node.toPromise();
    node.render(context);
    expect(stages()).toBe(before);
    node.dispose();
  });
});
