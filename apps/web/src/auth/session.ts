export type OwnerSession = { email: string; token: () => Promise<string> }
