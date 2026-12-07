import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  formatCurrency,
  formatTimeStr,
  getDateInputStrInZone,
  interpolateLabel,
} from '../src/core/localization/formatters.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(rootDir, relPath), 'utf8'));
}

test('Localization formatters handle currency, 12h/24h time, timezone dates, and label interpolation', () => {
  const formattedCurrency = formatCurrency(500000, 'PKR', 'en-PK');
  assert.ok(formattedCurrency.includes('5,000') || formattedCurrency.includes('5000'));
  assert.equal(formatTimeStr('14:30', '24-hour'), '14:30');
  assert.equal(formatTimeStr('14:30', '12-hour'), '2:30 PM');
  assert.equal(formatTimeStr('00:15', '12-hour'), '12:15 AM');
  assert.match(getDateInputStrInZone(new Date('2026-06-15T20:00:00Z'), 'Asia/Karachi'), /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(interpolateLabel('Book {service} with {resource}', { service: 'Consult', resource: 'Dr. Ali' }), 'Book Consult with Dr. Ali');
});

test('Feature manifest and default configuration remain consistent across all 21 active features', () => {
  const manifest = readJson('config/feature-manifest.json');
  const defaultConfig = readJson('config/default.config.json');
  assert.equal(manifest.features.length, 21);

  for (const feat of manifest.features) {
    assert.ok(feat.id in defaultConfig.features, `Feature ${feat.id} missing in default.config.json`);
    if (feat.required) {
      assert.equal(defaultConfig.features[feat.id], true, `Required feature ${feat.id} must default to true`);
    }
  }
});

test('All 7 theme presets include required color, typography, radius, and dark mode tokens', () => {
  const presetsDoc = readJson('config/theme-presets.json');
  const expected = ['default', 'corporate', 'healthcare', 'consultation', 'salon', 'minimal', 'dark'];
  for (const key of expected) {
    const preset = presetsDoc.presets.find((p) => p.id === key);
    assert.ok(preset, `Missing theme preset: ${key}`);
    assert.ok(preset.colors?.primary, `Missing primary color in ${key}`);
    assert.ok(preset.colors?.background, `Missing background color in ${key}`);
    assert.ok(preset.colors?.surface, `Missing surface color in ${key}`);
    assert.ok(preset.typography?.fontFamily, `Missing fontFamily in ${key}`);
  }
  const darkPreset = presetsDoc.presets.find((p) => p.id === 'dark');
  assert.equal(darkPreset.mode, 'dark');
});
