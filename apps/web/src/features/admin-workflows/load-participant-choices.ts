import 'server-only';

import type {
  ApprovalGroup,
  Collection,
  DepartmentOption,
  PersonOption,
  Role,
} from '@edms/contracts';

import { adminRead } from '../../lib/admin/api';
import type { ParticipantChoices } from './participant-choices';

const PAGE = 'page=1&pageSize=100&sortDirection=asc';

/**
 * The four pick lists, each optional: a refused read leaves that kind typed by hand, and never
 * takes the editor down with it.
 */
export async function loadParticipantChoices(): Promise<ParticipantChoices> {
  const [people, roles, departments, groups] = await Promise.all([
    adminRead<Collection<PersonOption>>(`/directory/people?${PAGE}&sortBy=displayName`),
    adminRead<Collection<Role>>(`/admin/roles?${PAGE}&sortBy=name&deleted=live`),
    adminRead<Collection<DepartmentOption>>(`/directory/departments?${PAGE}&sortBy=name`),
    adminRead<Collection<ApprovalGroup>>(`/admin/approval-groups?${PAGE}&sortBy=name&deleted=live`),
  ]);
  return {
    people: people.ok
      ? people.value.data.map((person) => ({ value: person.id, label: person.displayName }))
      : null,
    roles: roles.ok
      ? roles.value.data.map((role) => ({ value: role.key, label: `${role.name} (${role.key})` }))
      : null,
    departments: departments.ok
      ? departments.value.data.map((d) => ({ value: d.id, label: `${d.name} (${d.code})` }))
      : null,
    groups: groups.ok
      ? groups.value.data
          .filter((group) => group.isActive)
          .map((group) => ({ value: group.key, label: `${group.name} (${group.key})` }))
      : null,
  };
}
