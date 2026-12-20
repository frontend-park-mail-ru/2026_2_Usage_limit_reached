import { Dispatcher } from './dispatcher.ts';
import type { AppAction } from './appDispatcher.types.ts';

export const appDispatcher = new Dispatcher<AppAction>();
