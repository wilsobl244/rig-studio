import test from 'node:test';
import assert from 'node:assert/strict';
import { readPSD } from '../src/psd.mjs';
import { rigPSD, detectOrder } from '../src/rig.mjs';
import { decodePNG, encodePNG } from '../src/png.mjs';
import { writePSD, ellipse } from './helpers/psd-writer.mjs';

// A tiny character, listed TOP-FIRST.
const character = () => [
  { group: 'Head', children: [
    { name: 'Eye_ViewLeft_Iris', x: 30, y: 40, w: 10, h: 10, rgba: ellipse(10, 10, [40, 60, 200]), clipping: true },
    { name: 'Eye_ViewLeft_White', x: 28, y: 38, w: 14, h: 14, rgba: ellipse(14, 14, [255, 255, 255]) },
    { name: 'Mouth_Open_Alt', x: 40, y: 70, w: 12, h: 6, color: [120, 0, 0, 255], hidden: true },
    { name: 'Face_Base', x: 20, y: 20, w: 60, h: 70, rgba: ellipse(60, 70, [250, 220, 200]), opacity: .8 },
  ] },
  { name: 'Body', x: 25, y: 85, w: 50, h: 40, color: [90, 90, 120, 255] },
  { name: 'Empty layer', x: 0, y: 0, w: 4, h: 4, color: [0, 0, 0, 0] },
];

for (const order of ['bottom-first', 'top-first']) test('imports a ' + order + ' PSD with groups, clipping, hidden layers and opacity', () => {
  const psd = readPSD(writePSD({ width: 100, height: 130, order, layers: character() }));
  assert.equal(psd.fileOrder, order, 'order detected from group dividers');
  const { model, records, orderInfo } = rigPSD(psd, 'auto', { autoRig: false });
  assert.equal(orderInfo.order, order);
  assert.deepEqual(model.layers.map(l => l.name), ['Body', 'Face_Base', 'Mouth_Open_Alt', 'Eye_ViewLeft_White', 'Eye_ViewLeft_Iris'], 'draw order back-to-front');
  const L = n => model.layers.find(l => l.name === n);
  assert.deepEqual(L('Eye_ViewLeft_Iris').clip, [L('Eye_ViewLeft_White').id], 'PSD clipping becomes a clip mask');
  assert.equal(L('Mouth_Open_Alt').hidden, true, 'hidden alternate art kept, still hidden');
  assert.ok(Math.abs(L('Face_Base').opacity - .8) < .01);
  assert.deepEqual(L('Face_Base').sourceGroups, ['Head']);
  assert.deepEqual([L('Eye_ViewLeft_Iris').x, L('Eye_ViewLeft_Iris').y, L('Eye_ViewLeft_Iris').w, L('Eye_ViewLeft_Iris').h], [30, 40, 10, 10], 'canvas position preserved');
  assert.ok(psd.skipped.some(s => s.name === 'Empty layer'), 'empty layer reported, not silently dropped');
  // Pixels are preserved exactly.
  const iris = records.find(r => r.name === 'Eye_ViewLeft_Iris'), ref = ellipse(10, 10, [40, 60, 200]);
  assert.deepEqual(Buffer.from(iris.rgba), Buffer.from(ref));
});

test('16-bit and grayscale documents import', () => {
  const p16 = readPSD(writePSD({ width: 20, height: 20, depth: 16, layers: [{ name: 'A', x: 2, y: 2, w: 5, h: 5, color: [255, 128, 0, 255] }] }));
  assert.equal(p16.depth, 16); assert.deepEqual([...p16.layers[0].rgba.slice(0, 4)], [255, 128, 0, 255]);
  const g = readPSD(writePSD({ width: 20, height: 20, mode: 'gray', layers: [{ name: 'G', x: 0, y: 0, w: 3, h: 3, color: [77, 77, 77, 255] }] }));
  assert.deepEqual([...g.layers[0].rgba.slice(0, 4)], [77, 77, 77, 255]);
});

test('layer masks apply in document coordinates', () => {
  const data = new Uint8Array(4 * 4).fill(255); data[0] = 0; // mask hides the top-left pixel of the layer
  const psd = readPSD(writePSD({ width: 20, height: 20, layers: [{ name: 'M', x: 5, y: 5, w: 4, h: 4, color: [10, 20, 30, 255], mask: { x: 5, y: 5, w: 4, h: 4, data, background: 255 } }] }));
  const a = i => psd.layers[0].rgba[i * 4 + 3];
  assert.equal(a(0), 0); assert.equal(a(1), 255);
});

test('order falls back to layer-name evidence without groups', () => {
  const layers = [{ name: 'Hair_Front', x: 0, y: 0, w: 4, h: 4, color: [1, 1, 1, 255] }, { name: 'Face_Base', x: 0, y: 0, w: 4, h: 4, color: [2, 2, 2, 255] }, { name: 'Hair_Back', x: 0, y: 0, w: 4, h: 4, color: [3, 3, 3, 255] }];
  for (const order of ['bottom-first', 'top-first']) assert.equal(detectOrder(readPSD(writePSD({ width: 10, height: 10, order, layers }))).order, order);
});

test('clear errors for flattened and unsupported files', () => {
  assert.throws(() => readPSD(Buffer.from('nope')), /Not a PSD/);
  const flat = writePSD({ width: 4, height: 4, layers: [] });
  assert.throws(() => readPSD(flat), /flattened|no layers/i);
});

test('PNG round trip', () => {
  const rgba = ellipse(7, 5, [1, 2, 3, 200]);
  const back = decodePNG(encodePNG(rgba, 7, 5));
  assert.equal(back.width, 7); assert.deepEqual(Buffer.from(back.rgba), Buffer.from(rgba));
});
