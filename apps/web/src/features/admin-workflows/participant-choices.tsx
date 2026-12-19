'use client';

import { type ReactNode, createContext, useContext } from 'react';

/**
 * The people, roles, departments and approval groups a workflow approver can be picked from —
 * 19 Dec 2026 (walkthrough finding H-1).
 *
 * The editor used to take typed identifiers and keys, so `qa-reviewerz` saved and published and
 * failed only when an author submitted a document. A list to pick from removes the typo; the API
 * still refuses at publish an approver that reaches nobody.
 *
 * Each list is `null` when the caller could not read it, in which case the row falls back to the
 * typed field it always had rather than offering an empty menu.
 */
export interface ParticipantChoice {
  readonly value: string;
  readonly label: string;
}

export interface ParticipantChoices {
  readonly people: readonly ParticipantChoice[] | null;
  readonly roles: readonly ParticipantChoice[] | null;
  readonly departments: readonly ParticipantChoice[] | null;
  readonly groups: readonly ParticipantChoice[] | null;
}

const NONE: ParticipantChoices = { people: null, roles: null, departments: null, groups: null };

const ParticipantChoicesContext = createContext<ParticipantChoices>(NONE);

export function ParticipantChoicesProvider({
  value,
  children,
}: {
  readonly value: ParticipantChoices;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <ParticipantChoicesContext.Provider value={value}>
      {children}
    </ParticipantChoicesContext.Provider>
  );
}

export function useParticipantChoices(): ParticipantChoices {
  return useContext(ParticipantChoicesContext);
}
