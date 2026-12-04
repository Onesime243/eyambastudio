import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';
import type { WsHub } from '../ws/hub.js';

export interface ModuleRegistrar { name: string; register(ctx: AppContext, app: FastifyInstance, hub: WsHub): void | Promise<void>; shutdown?(): Promise<void> | void }

// Chaque module vit dans son propre dossier et expose `register`. L'ordre compte peu ; les dépendances passent par ctx.
import { servicesModule } from './services/index.js';
import { biblesModule } from './bibles/index.js';
import { songsModule } from './songs/index.js';
import { mediaModule } from './media/index.js';
import { displaysModule } from './displays/index.js';
import { projectionModule } from './projection/index.js';
import { camerasModule } from './cameras/index.js';
import { engineModule } from './engine/index.js';
import { recordingsModule } from './recordings/index.js';
import { broadcastsModule } from './broadcasts/index.js';

export const MODULES: ModuleRegistrar[] = [servicesModule, biblesModule, songsModule, mediaModule, displaysModule, projectionModule, camerasModule, engineModule, recordingsModule, broadcastsModule];
