import { EventEmitter } from 'node:events';

// Lightweight in-process bus for SSE live updates on registrations & check-ins.
export const liveBus = new EventEmitter();
liveBus.setMaxListeners(200);
