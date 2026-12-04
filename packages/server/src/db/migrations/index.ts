import { m001 } from './001_core.js';
import { m002 } from './002_services.js';
import { m003 } from './003_bibles.js';
import { m004 } from './004_songs.js';
import { m005 } from './005_media_displays.js';
import { m006 } from './006_cameras_scenes.js';
import { m007 } from './007_recordings_broadcasts.js';
export interface Migration { id: string; sql: string }
export const MIGRATIONS: Migration[] = [m001, m002, m003, m004, m005, m006, m007];
