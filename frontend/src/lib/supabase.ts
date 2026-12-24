// Legacy shim: the data layer moved to ./feed (static feed.json +
// localStorage, no backend). This file only re-exports it so any
// stale import keeps working; new code should import from './feed'.
export * from './feed';
