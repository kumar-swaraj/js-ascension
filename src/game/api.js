async function call(path, method = 'GET', data, options) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: method === 'GET' ? undefined : { 'Content-Type': 'application/json' },
    body: data && JSON.stringify(data),
    ...options,
  });
  const json = await res.json().catch(() => ({ error: 'The game server is not reachable' }));
  if (!res.ok || json.error) throw Object.assign(new Error(json.error ?? `Request failed (${res.status})`), { status: res.status });
  return json;
}

export const me = () => call('/me');
export const login = (username, password) => call('/login', 'POST', { username, password });
export const logout = (userId) => call('/logout', 'POST', { userId });
export const putSave = (userId, save, options) => call('/save', 'PUT', { userId, save }, options);
