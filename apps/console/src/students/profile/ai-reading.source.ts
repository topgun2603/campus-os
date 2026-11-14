import type { ApiClient, components } from '@campus-os/api-client';
import { ProfileError } from './profile.source.js';
import { apiReadingDecider, type ReadingDecider } from '../../readings/reading-review.source.js';

/**
 * The AI reading of a pupil (S4-AI-11), as the profile's card reads it.
 *
 * Its own source rather than two more methods on ProfileSource: the card is
 * handed to the profile through its `aiReading` slot, and the profile itself
 * neither knows nor decides whether there is one.
 */
export type PupilReadings = components['schemas']['PupilReadings'];
export type PupilReadingView = components['schemas']['PupilReadingView'];

/**
 * With the three decisions on a draft (S4-WEB-96) - approve, edit then
 * approve, drop - for a person the server says may decide (`canDecide`).
 */
export interface AiReadingSource extends ReadingDecider {
  /** The latest readings, drafts included, with the consent and add-on as they stand. */
  list(studentId: string): Promise<PupilReadings>;
  /** Read again: one reading now, filed as a draft. */
  readNow(studentId: string): Promise<PupilReadingView>;
}

type Answer<T> = { data?: T; response: Response };

async function read<T>(call: () => Promise<Answer<T>>): Promise<T> {
  let answer: Answer<T>;
  try {
    answer = await call();
  } catch {
    throw new ProfileError(0);
  }
  if (!answer.response.ok || answer.data === undefined) throw new ProfileError(answer.response.status);
  return answer.data;
}

export function apiAiReadingSource(client: ApiClient): AiReadingSource {
  const at = (id: string) => ({ params: { path: { id } } });
  return {
    ...apiReadingDecider(client),
    list: (id) =>
      read(() => client.GET('/v1/students/{id}/ai-readings', at(id)) as Promise<Answer<PupilReadings>>),
    readNow: (id) =>
      read(() => client.POST('/v1/students/{id}/ai-readings', at(id)) as Promise<Answer<PupilReadingView>>),
  };
}
