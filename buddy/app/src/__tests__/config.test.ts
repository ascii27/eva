import { expect, test } from '@jest/globals';
import app from '../../app.json';
import eas from '../../eas.json';

test('is a separate portrait iPhone app linked to Eva Buddy', () => {
  expect(app.expo.orientation).toBe('portrait');
  expect(app.expo.platforms).toEqual(['ios']);
  expect(app.expo.ios.bundleIdentifier).toBe('dev.galloway.buddy');
  expect(app.expo.ios.supportsTablet).toBe(false);
  expect(app.expo.extra.eas.projectId).toBe('2a8f4027-fd88-4eab-b0ec-ef27fdb0c079');
  expect(app.expo.updates.url).toBe('https://u.expo.dev/2a8f4027-fd88-4eab-b0ec-ef27fdb0c079');
  expect(app.expo.runtimeVersion).toEqual({ policy: 'fingerprint' });
  expect(eas.build.preview).toMatchObject({ distribution: 'internal', channel: 'preview' });
});

test('ships no secrets', () => {
  expect(JSON.stringify(app)).not.toMatch(/sk-|EXPO_PUBLIC/);
});
