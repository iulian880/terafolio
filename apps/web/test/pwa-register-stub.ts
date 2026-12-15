// Test-only stand-in for vite-plugin-pwa's virtual module, which exists only in a Vite build.
// Tests replace it with vi.mock('virtual:pwa-register/react', ...).
export function useRegisterSW(): never {
  throw new Error('useRegisterSW must be mocked in tests');
}
