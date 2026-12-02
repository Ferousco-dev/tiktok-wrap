import { useMemo, useSyncExternalStore } from 'react';
import { parseInWorker, pipelineOptionsFromConfig } from '../engine/client';
import { createSession, type ScrollbackSession, type SessionState } from './session';

let shared: ScrollbackSession | undefined;

export function getSession(): ScrollbackSession {
  shared ??= createSession({ parse: parseInWorker, pipeline: pipelineOptionsFromConfig() });
  return shared;
}

export function useScrollback(session: ScrollbackSession = getSession()): SessionState & { session: ScrollbackSession } {
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);
  return useMemo(() => ({ ...state, session }), [state, session]);
}
