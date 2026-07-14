import { apiClient } from './api-client'

export type AuthUser = {
  userId: string
  username: string
}

export type AuthStatus = {
  enabled: boolean
  configured: boolean
  username: string
  authenticated: boolean
  user: AuthUser | null
}

export type LoginInput = {
  username: string
  password: string
}

export type UpdateCredentialsInput = {
  currentPassword?: string
  username: string
  newPassword: string
}

export function getAuthStatus() {
  return apiClient.get<AuthStatus>('/auth/me')
}

export function login(input: LoginInput) {
  return apiClient.post<AuthStatus>('/auth/login', input)
}

export function logout() {
  return apiClient.post<AuthStatus>('/auth/logout')
}

export function updateCredentials(input: UpdateCredentialsInput) {
  return apiClient.put<AuthStatus>('/auth/credentials', input)
}
