import { describe, expect, test } from 'vite-plus/test';
import { appOrigin } from '../lib/appUrl';

describe('appOrigin', () => {
  test('serves a public host over https, as the browser reaches it', () => {
    expect(appOrigin(' http://editor.example.com/editor ')).toBe(
      'https://editor.example.com',
    );
    expect(appOrigin('https://editor.example.com/')).toBe(
      'https://editor.example.com',
    );
  });

  test('keeps http on the local machine', () => {
    expect(appOrigin('http://localhost:4173')).toBe('http://localhost:4173');
    expect(appOrigin('http://127.0.0.1:4173')).toBe('http://127.0.0.1:4173');
    expect(appOrigin('http://app.localhost')).toBe('http://app.localhost');
  });
});
