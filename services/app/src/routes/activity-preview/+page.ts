// The workspace and its same-origin preview share sessionStorage. Only the
// workspace should run the SvelteKit router and maintain its history entries.
export const csr = false;
