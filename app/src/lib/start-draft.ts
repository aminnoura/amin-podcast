import { router } from 'expo-router';

import { newDraft, type Draft } from './device';

export function startDraft(from?: Partial<Draft>) {
  router.push({ pathname: '/new', params: { draft: newDraft(from) } });
}
