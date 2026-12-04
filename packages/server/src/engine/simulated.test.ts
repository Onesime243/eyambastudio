import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SimulatedEngine } from './simulated.js';
import { PRESET_SCENES, guessPreset, type EngineEvent } from './types.js';

describe('SimulatedEngine', () => {
  it('connexion, scènes du cahier, changement de programme et take', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eyamba-sim-'));
    const e = new SimulatedEngine(dir); const events: EngineEvent[] = []; e.on((ev) => events.push(ev));
    expect(e.status().connected).toBe(false); expect(e.status().simulated).toBe(true);
    await e.connect();
    expect(e.status().connected).toBe(true); expect(e.status().engine).toBe('simulated');
    const scenes = await e.listScenes();
    expect(scenes.map((s) => s.name)).toEqual(PRESET_SCENES.map((s) => s.name));
    await e.setProgramScene('Prédicateur');
    expect(e.status().programScene).toBe('Prédicateur');
    expect(events.some((ev) => ev.type === 'sceneChanged' && ev.program === 'Prédicateur')).toBe(true);
    await e.setPreviewScene('Chorale'); await e.transition('cut', 0, true);
    expect(e.status().programScene).toBe('Chorale'); expect(e.status().previewScene).toBe('Prédicateur');
    await expect(e.setProgramScene('Inexistante')).rejects.toThrow(/inconnue/);
    await e.disconnect(); fs.rmSync(dir, { recursive: true, force: true });
  });
  it('audio : mute, gain, vumètres en dB', async () => {
    const e = new SimulatedEngine(os.tmpdir()); await e.connect();
    const inputs = await e.listInputs(); expect(inputs.length).toBe(3);
    await e.setInputMute('Micro ambiance', true); await e.setInputVolume('Micro ambiance', -20);
    const after = await e.listInputs(); const mic = after.find((i) => i.name === 'Micro ambiance')!;
    expect(mic.muted).toBe(true); expect(mic.volumeDb).toBe(-20);
    const levels = await new Promise<Record<string, number>>((res) => { const off = e.onVolumeMeters((l) => { off(); res(l); }); });
    expect(levels['Micro ambiance']).toBe(-60); // muet → plancher
    expect(levels['Console de mixage']).toBeLessThanOrEqual(0); expect(levels['Console de mixage']).toBeGreaterThanOrEqual(-60);
    await e.disconnect();
  });
  it('enregistrement : fichier .mkv factice créé puis grossissant, chemin renvoyé à l\'arrêt', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eyamba-sim-rec-')); const e = new SimulatedEngine(dir); await e.connect();
    await e.startRecord({ filenameBase: 'Culte_2026-01-01_1000' });
    const p = path.join(dir, 'Culte_2026-01-01_1000.mkv');
    expect(fs.existsSync(p)).toBe(true); const s0 = fs.statSync(p).size; expect(e.status().recording).toBe(true);
    await new Promise((r) => setTimeout(r, 2200));
    expect(fs.statSync(p).size).toBeGreaterThan(s0);
    const r = await e.stopRecord(); expect(r.outputPath).toBe(p); expect(e.status().recording).toBe(false);
    await e.disconnect(); fs.rmSync(dir, { recursive: true, force: true });
  });
  it('sources d\'incrustation créées une seule fois', async () => {
    const e = new SimulatedEngine(os.tmpdir()); await e.connect();
    const r1 = await e.ensureOverlaySources('http://127.0.0.1:8750', [{ id: 'cam1', label: 'Chœur' }]);
    expect(r1.created).toContain('Eyamba – Paroles'); expect(r1.created).toContain('Eyamba – Caméra Chœur');
    const r2 = await e.ensureOverlaySources('http://127.0.0.1:8750', [{ id: 'cam1', label: 'Chœur' }]);
    expect(r2.created).toEqual([]); expect(r2.existing.length).toBe(4);
    expect(e.browserSources().find((b) => b.name === 'Eyamba – Paroles')?.url).toBe('http://127.0.0.1:8750/#/overlay/lyrics');
    expect(e.browserSources().find((b) => b.name === 'Eyamba – Caméra Chœur')?.url).toBe('http://127.0.0.1:8750/#/camfeed/cam1');
    await e.disconnect();
  });
  it('devine le préréglage d\'après le nom', () => {
    expect(guessPreset('PLAN LARGE')).toBe('wide'); expect(guessPreset('Predicateur')).toBe('preacher'); expect(guessPreset('Scène libre')).toBeNull();
  });
});
