import { apiClient } from '@/api/client';
import type { Role, TeamUser } from '@/types';

export async function listUsers(): Promise<TeamUser[]> {
  const { data } = await apiClient.get<TeamUser[]>('/users');
  return data;
}

export async function createUser(input: {
  name: string;
  email: string;
  password: string;
  role: Role;
}): Promise<TeamUser> {
  const { data } = await apiClient.post<TeamUser>('/users', input);
  return data;
}

/** Role, name, or (de)activating the account. */
export async function updateUser(id: string, input: { name?: string; role?: Role; isActive?: boolean }): Promise<TeamUser> {
  const { data } = await apiClient.patch<TeamUser>(`/users/${id}`, input);
  return data;
}

export async function deleteUser(id: string): Promise<void> {
  await apiClient.delete(`/users/${id}`);
}
